'use strict';
// ანგარიშის წაშლა: იშლება წერილები, ფაილები და ყველა პირადი ჩანაწერი.
const crypto = require('node:crypto');

module.exports = ({ db, q, Fail, limit, push, streams, send, readJson, scrypt, removeFile, removeMember, groupChanged, memberIds, onDelete, cookie, extras }) => {
  function erase(userId) {
    const user = q('SELECT avatar FROM users WHERE id = ?').get(userId);
    onDelete(userId); // ზარები და მდებარეობა
    const files = q(`SELECT photo, voice, file FROM messages WHERE sender = ?1 OR (group_id IS NULL AND recipient = ?1)`).all(userId);
    const peers = q(`SELECT DISTINCT CASE WHEN sender = ?1 THEN recipient ELSE sender END AS id FROM messages
      WHERE group_id IS NULL AND (sender = ?1 OR recipient = ?1)`).all(userId).map((r) => r.id);
    const rooms = q(`SELECT r.id, r.owner FROM rooms r JOIN members m ON m.room_id = r.id WHERE m.user_id = ?`).all(userId);
    db.exec('BEGIN');
    try {
      // საუბარი ორივე მხარეს ქრება; ჯგუფებში მხოლოდ ამ ადამიანის წერილები.
      q('DELETE FROM messages WHERE sender = ?1 OR (group_id IS NULL AND recipient = ?1)').run(userId);
      for (const r of rooms) removeMember(r, userId);
      for (const sql of ['DELETE FROM sessions WHERE user_id = ?1', 'DELETE FROM push_tokens WHERE user_id = ?1', 'DELETE FROM web_push WHERE user_id = ?1', 'DELETE FROM push_reports WHERE user_id = ?1',
        'DELETE FROM bans WHERE user_id = ?1', 'DELETE FROM blocks WHERE user_id = ?1 OR blocked_id = ?1',
        'DELETE FROM reports WHERE reporter = ?1 OR target = ?1', 'DELETE FROM sos WHERE user_id = ?1 OR contact_id = ?1',
        'DELETE FROM calls WHERE caller = ?1 OR callee = ?1', 'DELETE FROM reactions WHERE user_id = ?1',
        "DELETE FROM chat_prefs WHERE user_id = ?1 OR chat = CAST(?1 AS TEXT)"]) q(sql).run(userId);
      extras.prune();
      // რიგი ცარიელი რჩება, რომ იგივე ნომერი ახალ ადამიანს არ შეხვდეს.
      q("UPDATE users SET username = '#' || id, name = '', avatar = NULL, salt = ?, hash = ?, recovery = NULL, created = 0, deleted = ? WHERE id = ?")
        .run(crypto.randomBytes(16), crypto.randomBytes(64), Date.now(), userId);
      db.exec('COMMIT');
    } catch (e) { db.exec('ROLLBACK'); throw e; }
    for (const f of files) { removeFile(f.photo); removeFile(f.voice); extras.removeAttachment(f.file); }
    removeFile(user.avatar);
    for (const r of rooms) groupChanged(r.id, memberIds(r.id));
    for (const id of peers) push(id, 'group', { id: 0 });
    for (const s of streams.get(userId) || []) s.res.end();
  }

  async function handle(route, req, res, url, me) {
    if (route !== 'POST /api/account/delete') return false;
    const b = await readJson(req);
    limit(`delete:${me.id}`, 8, 600000);
    const u = q('SELECT salt, hash FROM users WHERE id = ?').get(me.id);
    const hash = await scrypt(String(b.password || '').slice(0, 100), u.salt, 64);
    if (!crypto.timingSafeEqual(hash, u.hash)) throw new Fail(403, 'პაროლი არასწორია');
    erase(me.id);
    return send(res, 200, {}, { 'Set-Cookie': cookie(req, '', 0) });
  }

  return { handle, erase };
};
