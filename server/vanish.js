'use strict';
// ---- ქრებადი შეტყობინებები ----
// ჩატზე ვადა დგას; ჩართვის მერე გაგზავნილი წერილი ვადის გასვლისას სერვერიდან სულ იშლება (ფაილთან ერთად).
const OPTIONS = [0, 3600, 86400, 604800, 2592000];

module.exports = ({ db, q, Fail, limit, push, send, readJson, safety, target, audience, drop, prune, spaces, everyMs }) => {
  db.exec('CREATE TABLE IF NOT EXISTS chat_timers(chat TEXT PRIMARY KEY, seconds INTEGER NOT NULL, user_id INTEGER NOT NULL)');
  if (!q('PRAGMA table_info(messages)').all().some((c) => c.name === 'expires')) db.exec('ALTER TABLE messages ADD COLUMN expires INTEGER');
  db.exec('CREATE INDEX IF NOT EXISTS msg_expires ON messages(expires) WHERE expires IS NOT NULL');

  const key = (me, to) => (to.room ? `g${to.room.id}` : `d${Math.min(me.id, to.user.id)}-${Math.max(me.id, to.user.id)}`);
  const seconds = (me, to) => q('SELECT seconds FROM chat_timers WHERE chat = ?').get(key(me, to))?.seconds || 0;
  // ახალი წერილის ვადა (NULL — არ ქრება).
  const stamp = (me, to) => { const s = seconds(me, to); return s ? Date.now() + s * 1000 : null; };
  // პირადში ორივეს შეუძლია; ჯგუფში შემქმნელს, სივრცეში მოდერატორსაც; Nubo-ს არხში არავის.
  const allowed = (me, to) => (!to.room ? true : to.room.official ? false : to.room.owner === me.id || (!!to.room.space && spaces.rank(to.room, me.id) >= spaces.MOD));

  function sweep() {
    const due = q(`SELECT id, sender, recipient, group_id, photo, voice, file FROM messages
      WHERE expires IS NOT NULL AND expires <= ? ORDER BY id LIMIT 500`).all(Date.now());
    if (!due.length) return;
    for (const m of due) {
      const ids = audience(m);
      spaces.wiped(m);
      drop(m);
      q('DELETE FROM messages WHERE id = ?').run(m.id);
      for (const id of ids) push(id, 'gone', { id: m.id, group: m.group_id, sender: m.sender, recipient: m.recipient });
    }
    prune();
  }
  const run = () => { try { sweep(); } catch (e) { console.error('ქრებადი წერილები:', e.message); } };
  setImmediate(run);
  setInterval(run, everyMs || 10000).unref();

  async function handle(route, req, res, url, me) {
    if (route === 'GET /api/timer') {
      const to = target(me, url.searchParams.get('to'), url.searchParams.get('group'));
      return send(res, 200, { seconds: seconds(me, to), can: allowed(me, to) });
    }
    if (route === 'POST /api/timer') {
      const b = await readJson(req);
      const to = target(me, b.to, b.group);
      if (to.user) safety.allow(me.id, to.user.id);
      if (!allowed(me, to)) throw new Fail(403, 'ამის უფლება არ გაქვს');
      const value = Number(b.seconds);
      if (!OPTIONS.includes(value)) throw new Fail(400, 'არასწორი მოთხოვნა');
      limit(`timer:${me.id}`, 30, 600000);
      if (value) q('INSERT OR REPLACE INTO chat_timers(chat, seconds, user_id) VALUES(?,?,?)').run(key(me, to), value, me.id);
      else q('DELETE FROM chat_timers WHERE chat = ?').run(key(me, to));
      const ids = to.room ? q('SELECT user_id FROM members WHERE room_id = ?').all(to.room.id).map((r) => r.user_id) : [me.id, to.user.id];
      for (const id of ids) push(id, 'timer', to.room ? { group: to.room.id, seconds: value } : { peer: id === me.id ? to.user.id : me.id, seconds: value });
      return send(res, 200, { seconds: value });
    }
    return false;
  }
  const destroyed = (roomId) => q('DELETE FROM chat_timers WHERE chat = ?').run(`g${roomId}`);

  return { handle, stamp, destroyed, sweep };
};
