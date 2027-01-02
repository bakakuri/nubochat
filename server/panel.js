'use strict';
// ადმინ პანელი აპის შიგნით. ადმინი ინიშნება მხოლოდ სერვერიდან: ./admin.sh admin <მომხმარებელი>.
// პირადი წერილები აქ არ ჩანს — მხოლოდ ის ტექსტი, რაზეც ვინმემ იჩივლა.
const crypto = require('node:crypto');
const fs = require('node:fs');

// საიტის დიზაინი: ერთია ყველასთვის, ადმინი ცვლის.
const DESIGN = { snow: false, snowLevel: 2, newyear: false, orbs: true, clouds: true, bubbles: true, plane: true, transitions: true, chat: true, details: true };

module.exports = ({ db, q, Fail, limit, push, streams, send, readJson, scrypt, data, getMessage, wipeMessage, erase, onBan, alerts }) => {
  db.exec('CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value TEXT NOT NULL)');
  function design() {
    let saved = {};
    try { saved = JSON.parse(q("SELECT value FROM settings WHERE key = 'design'").get()?.value || '{}'); } catch { /* ნაგულისხმევი */ }
    return { ...DESIGN, ...saved };
  }
  function changeDesign(patch) {
    const next = design();
    for (const [key, value] of Object.entries(patch)) {
      const valid = key === 'snowLevel' ? [1, 2, 3].includes(value) : Object.hasOwn(DESIGN, key) && typeof value === 'boolean';
      if (!valid) throw new Fail(400, 'არასწორი მოთხოვნა');
      next[key] = value;
    }
    q("INSERT INTO settings(key, value) VALUES('design', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(JSON.stringify(next));
    for (const id of streams.keys()) push(id, 'design', next); // ღია აპებში მაშინვე შეიცვლება
    return next;
  }
  const DAY = 86400000;
  const online = (id) => [...(streams.get(id) || [])].some((s) => s.visible);
  const count = (sql, ...args) => q(sql).get(...args).n;

  // სამიზნე: არსებული ანგარიში, რომელიც არც მე ვარ და არც სხვა ადმინი.
  function target(id, me) {
    const u = Number.isSafeInteger(id) && q('SELECT id, admin FROM users WHERE id = ? AND deleted IS NULL').get(id);
    if (!u) throw new Fail(404, 'მომხმარებელი ვერ მოიძებნა');
    if (u.id === me.id || u.admin) throw new Fail(403, 'ადმინის ანგარიშზე ეს არ შეიძლება');
    return u;
  }

  function stats() {
    const now = Date.now();
    let free = null;
    try { const d = fs.statfsSync(data); free = d.bavail * d.bsize; } catch { /* უცნობია */ }
    return {
      users: count('SELECT COUNT(*) AS n FROM users WHERE deleted IS NULL'),
      newWeek: count('SELECT COUNT(*) AS n FROM users WHERE deleted IS NULL AND created > ?', now - 7 * DAY),
      online: [...streams.keys()].filter(online).length,
      messages: count('SELECT COUNT(*) AS n FROM messages WHERE deleted IS NULL'),
      today: count('SELECT COUNT(*) AS n FROM messages WHERE created > ?', now - DAY),
      groups: count('SELECT COUNT(*) AS n FROM rooms WHERE space IS NULL'),
      spaces: count('SELECT COUNT(*) AS n FROM rooms WHERE space IS NOT NULL AND official IS NULL'),
      banned: count('SELECT COUNT(*) AS n FROM users WHERE banned IS NOT NULL AND deleted IS NULL'),
      reports: count('SELECT COUNT(*) AS n FROM reports WHERE done IS NULL') + count('SELECT COUNT(*) AS n FROM space_reports WHERE done IS NULL') + count('SELECT COUNT(*) AS n FROM video_reports WHERE done IS NULL'),
      files: count('SELECT COALESCE(SUM(file_size), 0) AS n FROM messages WHERE file IS NOT NULL'),
      free,
      alerts: alerts(),
    };
  }

  async function handle(route, req, res, url, me) {
    if (!url.pathname.startsWith('/api/admin/')) return false;
    if (!me.admin) throw new Fail(404, 'ვერ მოიძებნა'); // სხვებისთვის ეს მისამართი „არ არსებობს“

    if (route === 'GET /api/admin/stats') return send(res, 200, stats());
    if (route === 'GET /api/admin/reports') {
      const reports = q(`SELECT r.id, r.reason, r.body, r.created, r.target, a.username AS reporter, b.username, b.name, b.banned, b.admin,
        m.id IS NOT NULL AS hasMessage FROM reports r JOIN users a ON a.id = r.reporter JOIN users b ON b.id = r.target
        LEFT JOIN messages m ON m.id = r.message_id AND m.deleted IS NULL WHERE r.done IS NULL ORDER BY r.id DESC LIMIT 100`).all();
      const spaces = q(`SELECT r.id, r.reason, r.created, r.room_id AS room, x.name, x.space AS kind, x.cover, a.username AS reporter
        FROM space_reports r JOIN rooms x ON x.id = r.room_id JOIN users a ON a.id = r.reporter WHERE r.done IS NULL ORDER BY r.id DESC LIMIT 100`).all();
      return send(res, 200, { reports, spaces });
    }
    if (route === 'GET /api/admin/spaces') {
      const term = String(url.searchParams.get('q') || '').trim().slice(0, 40).toLowerCase();
      const spaces = q(`SELECT r.id, r.name, r.space AS kind, r.cover, u.username AS owner,
        (SELECT COUNT(*) FROM members m WHERE m.room_id = r.id) AS members,
        (SELECT COUNT(*) FROM space_reports s WHERE s.room_id = r.id AND s.done IS NULL) AS reports
        FROM rooms r JOIN users u ON u.id = r.owner WHERE r.space IS NOT NULL AND r.official IS NULL ORDER BY reports DESC, r.id DESC`).all()
        .filter((s) => !term || s.name.toLowerCase().includes(term)).slice(0, 100);
      return send(res, 200, { spaces });
    }
    if (route === 'GET /api/admin/users') {
      const term = String(url.searchParams.get('q') || '').trim().replace(/^@/, '').slice(0, 40);
      const like = `%${term.replace(/[\\%_]/g, '\\$&')}%`;
      const users = q(`SELECT id, username, name, avatar, created, banned, admin FROM users
        WHERE deleted IS NULL AND (username LIKE ?1 ESCAPE '\\' OR name LIKE ?1 ESCAPE '\\') ORDER BY created DESC LIMIT 50`).all(like);
      return send(res, 200, { users: users.map((u) => ({ ...u, online: online(u.id) })) });
    }

    if (req.method !== 'POST') return false;
    const b = await readJson(req);
    limit(`admin:${me.id}`, 120, 60000);

    if (route === 'POST /api/admin/design') return send(res, 200, changeDesign(b));
    if (route === 'POST /api/admin/space-report') {
      const r = q('UPDATE space_reports SET done = ? WHERE id = ? AND done IS NULL').run(Date.now(), Number(b.id) || 0);
      if (!r.changes) throw new Fail(404, 'საჩივარი ვერ მოიძებნა');
      return send(res, 200, {});
    }
    if (route === 'POST /api/admin/report') { // done: დახურვა; remove: წერილის წაშლა და დახურვა
      const r = q('SELECT id, message_id, target FROM reports WHERE id = ? AND done IS NULL').get(Number(b.id) || 0);
      if (!r) throw new Fail(404, 'საჩივარი ვერ მოიძებნა');
      if (b.remove) {
        const msg = r.message_id && getMessage(r.message_id);
        if (msg && !msg.deleted && msg.sender === r.target) wipeMessage(msg, me.id);
      }
      q('UPDATE reports SET done = ? WHERE id = ?').run(Date.now(), r.id);
      return send(res, 200, {});
    }
    if (route === 'POST /api/admin/ban') {
      const u = target(Number(b.user), me);
      if (b.on) {
        q('UPDATE users SET banned = ? WHERE id = ?').run(Date.now(), u.id);
        onBan(u.id); // ზარი და მდებარეობა
        for (const table of ['sessions', 'push_tokens']) q(`DELETE FROM ${table} WHERE user_id = ?`).run(u.id);
        q('UPDATE reports SET done = ? WHERE target = ? AND done IS NULL').run(Date.now(), u.id);
        for (const s of streams.get(u.id) || []) s.res.end();
      } else q('UPDATE users SET banned = NULL WHERE id = ?').run(u.id);
      return send(res, 200, {});
    }
    if (route === 'POST /api/admin/delete') { // სამუდამო წაშლა: ადმინის პაროლით
      const u = target(Number(b.user), me);
      limit(`admin-delete:${me.id}`, 8, 600000);
      const mine = q('SELECT salt, hash FROM users WHERE id = ?').get(me.id);
      const hash = await scrypt(String(b.password || '').slice(0, 100), mine.salt, 64);
      if (!crypto.timingSafeEqual(hash, mine.hash)) throw new Fail(403, 'პაროლი არასწორია');
      erase(u.id);
      return send(res, 200, {});
    }
    return false;
  }

  return { handle, design };
};
