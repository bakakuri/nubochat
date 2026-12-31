'use strict';
// დაბლოკვა და საჩივარი. საჩივრებს ადმინისტრატორი სერვერზე ნახულობს (./admin.sh).
const REASONS = ['spam', 'abuse', 'content', 'other'];

module.exports = ({ db, q, Fail, limit, push, send, readJson, peer, onBlock }) => {
  db.exec(`CREATE TABLE IF NOT EXISTS blocks(user_id INTEGER NOT NULL, blocked_id INTEGER NOT NULL, created INTEGER NOT NULL, PRIMARY KEY(user_id, blocked_id));
    CREATE INDEX IF NOT EXISTS blocks_other ON blocks(blocked_id);
    CREATE TABLE IF NOT EXISTS reports(id INTEGER PRIMARY KEY AUTOINCREMENT, reporter INTEGER NOT NULL, target INTEGER NOT NULL,
      reason TEXT NOT NULL, message_id INTEGER, body TEXT, created INTEGER NOT NULL, done INTEGER);`);

  const hasBlocked = (a, b) => !!q('SELECT 1 FROM blocks WHERE user_id = ? AND blocked_id = ?').get(a, b);
  const between = (a, b) => hasBlocked(a, b) || hasBlocked(b, a);
  // ორივე მხრისთვის ერთი და იგივე პასუხი: ვინ ვის დაბლოკა, არ ჩანს.
  function allow(a, b) { if (between(a, b)) throw new Fail(403, 'ამ ადამიანთან კავშირი შეუძლებელია'); }

  // საჩივარში მითითებული წერილი მომჩივანს უნდა ენახა და სამიზნეს უნდა გაეგზავნა.
  function seenMessage(id, me, target) {
    const m = Number.isSafeInteger(id) && q('SELECT id, sender, recipient, group_id, body, photo, voice, file FROM messages WHERE id = ? AND deleted IS NULL').get(id);
    const visible = m && m.sender === target && (m.group_id
      ? q('SELECT 1 FROM members WHERE room_id = ? AND user_id = ? AND since_id < ?').get(m.group_id, me, m.id)
      : m.recipient === me);
    if (!visible) throw new Fail(404, 'შეტყობინება ვერ მოიძებნა');
    return m;
  }

  async function handle(route, req, res, url, me) {
    if (route === 'GET /api/blocks') {
      const users = q(`SELECT u.id, u.username, u.name, u.avatar FROM blocks b JOIN users u ON u.id = b.blocked_id
        WHERE b.user_id = ? ORDER BY b.created DESC`).all(me.id);
      return send(res, 200, { users });
    }
    if (route === 'POST /api/block' || route === 'POST /api/unblock') {
      const other = peer(Number((await readJson(req)).user), me.id);
      limit(`block:${me.id}`, 60, 600000);
      if (route === 'POST /api/block') {
        q('INSERT OR IGNORE INTO blocks(user_id, blocked_id, created) VALUES(?,?,?)').run(me.id, other.id, Date.now());
        onBlock(me.id, other.id);
      } else q('DELETE FROM blocks WHERE user_id = ? AND blocked_id = ?').run(me.id, other.id);
      push(me.id, 'group', { id: 0 }); // სიები განახლდეს
      return send(res, 200, {});
    }
    if (route === 'POST /api/report') {
      const b = await readJson(req);
      const other = peer(Number(b.user), me.id);
      if (!REASONS.includes(b.reason)) throw new Fail(400, 'არასწორი მოთხოვნა');
      const msg = b.message ? seenMessage(Number(b.message), me.id, other.id) : null;
      limit(`report:${me.id}`, 20, 86400000);
      const body = msg ? (msg.photo ? '[ფოტო]' : msg.voice ? '[ხმოვანი]' : msg.file ? '[ფაილი]' : msg.body.slice(0, 1000)) : null;
      q('INSERT INTO reports(reporter, target, reason, message_id, body, created) VALUES(?,?,?,?,?,?)').run(me.id, other.id, b.reason, msg?.id ?? null, body, Date.now());
      return send(res, 200, {});
    }
    return false;
  }

  return { handle, between, hasBlocked, allow };
};
