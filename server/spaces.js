'use strict';
// სივრცეები: საჯარო ჯგუფები როლებით (შემქმნელი, მოდერატორი, ადმინი), აღწერა და წესები,
// მოწვევის ლინკი, დაპინული შეტყობინება, გამოკითხვა და საჩივარი.
const crypto = require('node:crypto');
const path = require('node:path');

const KINDS = ['travel', 'sport', 'film', 'study', 'music', 'games', 'food', 'other'];
const REASONS = ['spam', 'abuse', 'content', 'other'];
const MAX = 200; // წევრი ერთ სივრცეში
const MODS_MAX = 10;
const MEMBER = 1;
const MOD = 2;
const OWNER = 3;
const ADMIN = 4;

module.exports = ({ db, q, Fail, limit, push, send, readJson, readBody, safety, memberIds, addMember, removeMember, destroyRoom, groupChanged, getMessage, broadcast, saveMessage, saveFile, removeFile, imageType, sendFile, photos }) => {
  const column = (table, name, type) => {
    if (!q(`PRAGMA table_info(${table})`).all().some((c) => c.name === name)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${type}`);
  };
  // cover: სივრცის სურათი (messages.photo-სგან განსასხვავებლად სხვა სახელი).
  column('rooms', 'cover', 'TEXT');
  column('rooms', 'about', 'TEXT');
  column('rooms', 'rules', 'TEXT');
  column('rooms', 'invite', 'TEXT');
  column('rooms', 'pinned', 'INTEGER');
  db.exec(`CREATE TABLE IF NOT EXISTS space_mods(room_id INTEGER NOT NULL, user_id INTEGER NOT NULL, PRIMARY KEY(room_id, user_id));
    CREATE TABLE IF NOT EXISTS polls(message_id INTEGER PRIMARY KEY, options TEXT NOT NULL, closed INTEGER);
    CREATE TABLE IF NOT EXISTS poll_votes(message_id INTEGER NOT NULL, user_id INTEGER NOT NULL, choice INTEGER NOT NULL, PRIMARY KEY(message_id, user_id));
    CREATE TABLE IF NOT EXISTS space_reports(id INTEGER PRIMARY KEY AUTOINCREMENT, room_id INTEGER NOT NULL, reporter INTEGER NOT NULL,
      reason TEXT NOT NULL, created INTEGER NOT NULL, done INTEGER);`);

  const isAdmin = (id) => !!q('SELECT 1 FROM users WHERE id = ? AND admin IS NOT NULL').get(id);
  const isMember = (roomId, id) => !!q('SELECT 1 FROM members WHERE room_id = ? AND user_id = ?').get(roomId, id);
  const isMod = (roomId, id) => !!q('SELECT 1 FROM space_mods WHERE room_id = ? AND user_id = ?').get(roomId, id);
  const isBanned = (roomId, id) => !!q('SELECT 1 FROM bans WHERE room_id = ? AND user_id = ?').get(roomId, id);
  // ადმინი ყველა სივრცეს მართავს, წევრიც რომ არ იყოს.
  const rank = (r, id) => (isAdmin(id) ? ADMIN : r.owner === id ? OWNER : isMod(r.id, id) ? MOD : isMember(r.id, id) ? MEMBER : 0);

  const SPACE = 'SELECT id, name, owner, space AS kind, cover, about, rules, invite, pinned FROM rooms WHERE space IS NOT NULL';
  // სივრცე, რომელიც ამ ადამიანს შეუძლია ნახოს: საჯაროა ყველასთვის, გაგდებულის გარდა.
  function find(id, me) {
    const r = Number.isSafeInteger(Number(id)) && q(`${SPACE} AND id = ?`).get(Number(id));
    if (!r || (isBanned(r.id, me.id) && !isAdmin(me.id))) throw new Fail(404, 'სივრცე ვერ მოიძებნა');
    return r;
  }
  function need(r, me, level) {
    const mine = rank(r, me.id);
    if (mine < level) throw new Fail(403, 'ამის უფლება არ გაქვს');
    return mine;
  }
  const changed = (r, extra = []) => groupChanged(r.id, [...new Set([...memberIds(r.id), ...extra])]);

  const text = (value, max, message) => {
    const s = String(value ?? '').replace(/\r/g, '').trim();
    if (s.length > max) throw new Fail(400, message);
    return s;
  };
  function cleanName(value) {
    const name = String(value || '').trim();
    if (!name || name.length > 40) throw new Fail(400, 'ჩაწერე სივრცის სახელი (მაქს. 40 სიმბოლო)');
    return name;
  }
  const newCode = () => crypto.randomBytes(9).toString('base64url');
  function inviteCode(r) {
    if (r.invite) return r.invite;
    const code = newCode();
    q('UPDATE rooms SET invite = ? WHERE id = ?').run(code, r.id);
    return code;
  }
  // დამბლოკავს დაბლოკილის წერილი ზოლშიც არ უჩანს.
  function pinned(roomId, viewer) {
    const id = q('SELECT pinned FROM rooms WHERE id = ? AND space IS NOT NULL').get(roomId)?.pinned;
    const m = id && getMessage(id);
    if (!m || m.deleted || safety.hasBlocked(viewer, m.sender)) return null;
    const kind = m.photo ? 'photo' : m.voice ? 'voice' : m.file ? (m.file.endsWith('.bin') ? 'file' : 'video') : 'text';
    return { id: m.id, name: m.sender_name, kind, body: kind === 'file' ? m.file_name : m.body.slice(0, 160) };
  }
  // ჩატისთვის: ჩემი დონე, ვის რა დონე აქვს და დაპინული.
  function info(r, viewer) {
    const staff = {};
    // Nubo-ს არხში მხოლოდ ადმინებია „პერსონალი“; ათასობით წევრის გადათვლა არ გვინდა.
    for (const m of q(`SELECT u.id, u.admin FROM members x JOIN users u ON u.id = x.user_id WHERE x.room_id = ?${r.official ? ' AND u.admin IS NOT NULL' : ''}`).all(r.id)) {
      const level = rank(r, m.id);
      if (level > MEMBER) staff[m.id] = level;
    }
    return { role: rank(r, viewer), staff, pinned: pinned(r.id, viewer) };
  }

  function poll(messageId, viewer) {
    const p = q('SELECT options, closed FROM polls WHERE message_id = ?').get(messageId);
    if (!p) return null;
    const votes = q('SELECT user_id, choice FROM poll_votes WHERE message_id = ?').all(messageId);
    return {
      closed: !!p.closed,
      total: votes.length,
      mine: votes.find((v) => v.user_id === viewer)?.choice ?? null,
      options: JSON.parse(p.options).map((label, i) => ({ label, votes: votes.filter((v) => v.choice === i).length })),
    };
  }
  const isPoll = (messageId) => !!q('SELECT 1 FROM polls WHERE message_id = ?').get(messageId);

  // წერილი წაიშალა: გამოკითხვა და დაპინვაც ქრება.
  function wiped(msg) {
    q('DELETE FROM polls WHERE message_id = ?').run(msg.id);
    q('DELETE FROM poll_votes WHERE message_id = ?').run(msg.id);
    if (msg.group_id && q('UPDATE rooms SET pinned = NULL WHERE id = ? AND pinned = ?').run(msg.group_id, msg.id).changes) groupChanged(msg.group_id, memberIds(msg.group_id));
  }
  // ოთახი მთლიანად იშლება (წერილები ჯერ კიდევ ბაზაშია).
  function destroyed(roomId) {
    for (const table of ['polls', 'poll_votes']) q(`DELETE FROM ${table} WHERE message_id IN (SELECT id FROM messages WHERE group_id = ?)`).run(roomId);
    for (const table of ['space_mods', 'space_reports']) q(`DELETE FROM ${table} WHERE room_id = ?`).run(roomId);
    removeFile(q('SELECT cover FROM rooms WHERE id = ?').get(roomId)?.cover);
  }
  const forget = (userId) => q('DELETE FROM poll_votes WHERE user_id = ?').run(userId);

  // გაგდება: ვერც დაბრუნდება, ვერც წაიკითხავს. მხოლოდ დაბალი დონის ადამიანზე.
  function kick(r, me, userId) {
    const mine = need(r, me, MOD);
    if (userId === me.id || !Number.isSafeInteger(userId) || rank(r, userId) >= mine) throw new Fail(403, 'ამის უფლება არ გაქვს');
    if (!isMember(r.id, userId)) throw new Fail(404, 'მომხმარებელი ჯგუფში არ არის');
    const ids = memberIds(r.id);
    removeMember(r, userId);
    if (q('SELECT 1 FROM rooms WHERE id = ?').get(r.id)) q('INSERT OR IGNORE INTO bans(room_id, user_id) VALUES(?,?)').run(r.id, userId);
    groupChanged(r.id, ids);
  }

  async function handle(route, req, res, url, me) {
    const cover = req.method === 'GET' && /^\/api\/spaces\/photos\/([a-f0-9]{32}\.(jpg|png))$/.exec(url.pathname);
    if (cover) {
      if (!q('SELECT 1 FROM rooms WHERE cover = ?').get(cover[1])) throw new Fail(404, 'ვერ მოიძებნა');
      return sendFile(req, res, path.join(photos, cover[1]));
    }

    if (route === 'GET /api/spaces') {
      const term = String(url.searchParams.get('q') || '').trim().slice(0, 40).toLowerCase();
      return send(res, 200, { spaces: list(me, term, url.searchParams.get('kind')).slice(0, 100) });
    }

    if (route === 'GET /api/spaces/view') {
      const code = url.searchParams.get('code');
      const id = code ? q(`${SPACE} AND invite = ?`).get(String(code).slice(0, 20))?.id : url.searchParams.get('id');
      const r = find(id, me);
      const role = rank(r, me.id);
      const joined = isMember(r.id, me.id);
      const space = { id: r.id, name: r.name, kind: r.kind, cover: r.cover, about: r.about || '', rules: r.rules || '', owner: r.owner,
        count: memberIds(r.id).length, role, joined };
      const out = { space };
      if (joined || role === ADMIN) {
        space.invite = inviteCode(r);
        out.members = q(`SELECT u.id, u.username, u.name, u.avatar FROM members m JOIN users u ON u.id = m.user_id
          WHERE m.room_id = ? ORDER BY m.added, m.rowid`).all(r.id).map((u) => ({ ...u, role: rank(r, u.id) }));
        out.muted = !!q('SELECT 1 FROM chat_prefs WHERE user_id = ? AND chat = ? AND muted IS NOT NULL').get(me.id, `g${r.id}`);
      }
      if (role >= OWNER) {
        out.bans = q(`SELECT u.id, u.username, u.name, u.avatar FROM bans b JOIN users u ON u.id = b.user_id
          WHERE b.room_id = ? AND u.deleted IS NULL ORDER BY b.rowid DESC`).all(r.id);
      }
      return send(res, 200, out);
    }

    if (req.method !== 'POST' || !url.pathname.startsWith('/api/spaces')) return false;

    // ---- სურათი (ნედლი ფაილი, ამიტომ JSON-ის წაკითხვამდე) ----
    if (route === 'POST /api/spaces/photo' || route === 'POST /api/spaces/photo/remove') {
      const r = find(url.searchParams.get('id'), me);
      need(r, me, OWNER);
      limit(`cover:${me.id}`, 20, 600000);
      let name = null;
      if (route === 'POST /api/spaces/photo') {
        const file = await readBody(req, 1024 * 1024);
        const ext = imageType(file);
        if (!ext) throw new Fail(400, 'მხოლოდ JPG ან PNG ფოტო');
        name = saveFile(file, ext);
      }
      const old = q('SELECT cover FROM rooms WHERE id = ?').get(r.id);
      if (!old) { removeFile(name); throw new Fail(404, 'სივრცე ვერ მოიძებნა'); }
      q('UPDATE rooms SET cover = ? WHERE id = ?').run(name, r.id);
      removeFile(old.cover);
      changed(r);
      return send(res, 200, { cover: name });
    }

    const b = await readJson(req);

    if (route === 'POST /api/spaces') {
      const name = cleanName(b.name);
      const kind = KINDS.includes(b.kind) ? b.kind : 'other';
      const about = text(b.about, 300, 'აღწერა მაქს. 300 სიმბოლოა');
      const rules = text(b.rules, 1000, 'წესები მაქს. 1000 სიმბოლოა');
      limit(`space:${me.id}`, 5, 3600000);
      const id = Number(q('INSERT INTO rooms(name, owner, created, space, about, rules) VALUES(?,?,?,?,?,?)')
        .run(name, me.id, Date.now(), kind, about || null, rules || null).lastInsertRowid);
      addMember(id, me.id, true);
      groupChanged(id, [me.id]);
      return send(res, 200, { group: { id, name, owner: me.id, space: kind } });
    }

    if (route === 'POST /api/spaces/join') {
      const r = find(b.id, me);
      limit(`join:${me.id}`, 30, 600000);
      const ids = memberIds(r.id);
      if (!ids.includes(me.id)) {
        if (ids.length >= MAX && !isAdmin(me.id) && !q('SELECT official FROM rooms WHERE id = ?').get(r.id).official) throw new Fail(400, 'სივრცე სავსეა');
        addMember(r.id, me.id, true);
        changed(r);
      }
      return send(res, 200, {});
    }

    if (route === 'POST /api/spaces/vote' || route === 'POST /api/spaces/poll/close') {
      const msg = Number.isSafeInteger(Number(b.message)) && getMessage(Number(b.message));
      const p = msg && !msg.deleted && q('SELECT options, closed FROM polls WHERE message_id = ?').get(msg.id);
      if (!p) throw new Fail(404, 'გამოკითხვა ვერ მოიძებნა');
      const r = find(msg.group_id, me);
      if (!isMember(r.id, me.id)) throw new Fail(404, 'გამოკითხვა ვერ მოიძებნა');
      limit(`vote:${me.id}`, 60, 60000);
      if (route === 'POST /api/spaces/poll/close') {
        if (msg.sender !== me.id) need(r, me, MOD);
        q('UPDATE polls SET closed = 1 WHERE message_id = ?').run(msg.id);
      } else {
        if (p.closed) throw new Fail(400, 'გამოკითხვა დასრულებულია');
        const choice = Number(b.choice);
        if (choice === -1) q('DELETE FROM poll_votes WHERE message_id = ? AND user_id = ?').run(msg.id, me.id);
        else {
          if (!Number.isInteger(choice) || choice < 0 || choice >= JSON.parse(p.options).length) throw new Fail(400, 'არასწორი მოთხოვნა');
          q('INSERT OR REPLACE INTO poll_votes(message_id, user_id, choice) VALUES(?,?,?)').run(msg.id, me.id, choice);
        }
      }
      broadcast('update', msg);
      return send(res, 200, { poll: poll(msg.id, me.id) });
    }

    // დანარჩენი მოქმედებები კონკრეტულ სივრცეს ეხება.
    const r = find(b.id, me);
    limit(`manage:${me.id}`, 120, 60000);

    if (route === 'POST /api/spaces/poll') {
      if (!isMember(r.id, me.id)) throw new Fail(403, 'ამის უფლება არ გაქვს');
      const question = text(b.question, 200, 'კითხვა მაქს. 200 სიმბოლოა');
      const options = (Array.isArray(b.options) ? b.options : []).map((o) => String(o).trim()).filter(Boolean);
      if (!question || options.length < 2 || options.length > 6 || options.some((o) => o.length > 80) || new Set(options).size !== options.length) {
        throw new Fail(400, 'ჩაწერე კითხვა და 2-დან 6-მდე განსხვავებული პასუხი');
      }
      limit(`poll:${me.id}`, 10, 600000);
      const message = saveMessage(me, { room: { id: r.id, since_id: 0 } }, { body: question,
        attach: (id) => q('INSERT INTO polls(message_id, options) VALUES(?,?)').run(id, JSON.stringify(options)) });
      return send(res, 200, { message });
    }
    if (route === 'POST /api/spaces/report') {
      if (rank(r, me.id) >= OWNER) throw new Fail(400, 'არასწორი მოთხოვნა');
      if (!REASONS.includes(b.reason)) throw new Fail(400, 'არასწორი მოთხოვნა');
      limit(`space-report:${me.id}`, 10, 86400000);
      if (!q('SELECT 1 FROM space_reports WHERE room_id = ? AND reporter = ? AND done IS NULL').get(r.id, me.id)) {
        q('INSERT INTO space_reports(room_id, reporter, reason, created) VALUES(?,?,?,?)').run(r.id, me.id, b.reason, Date.now());
      }
      return send(res, 200, {});
    }
    if (route === 'POST /api/spaces/pin') {
      need(r, me, MOD);
      const id = Number(b.message) || null;
      if (id) {
        const msg = getMessage(id);
        if (!msg || msg.deleted || msg.group_id !== r.id) throw new Fail(404, 'შეტყობინება ვერ მოიძებნა');
      }
      q('UPDATE rooms SET pinned = ? WHERE id = ?').run(id, r.id);
      changed(r);
      return send(res, 200, {});
    }
    if (route === 'POST /api/spaces/kick') { kick(r, me, Number(b.user)); return send(res, 200, {}); }

    // ---- ქვემოთ ყველაფერი მხოლოდ შემქმნელს და ადმინს ----
    const mine = need(r, me, OWNER);
    if (route === 'POST /api/spaces/edit') {
      const name = cleanName(b.name);
      const kind = KINDS.includes(b.kind) ? b.kind : r.kind;
      const about = text(b.about, 300, 'აღწერა მაქს. 300 სიმბოლოა');
      const rules = text(b.rules, 1000, 'წესები მაქს. 1000 სიმბოლოა');
      q('UPDATE rooms SET name = ?, space = ?, about = ?, rules = ? WHERE id = ?').run(name, kind, about || null, rules || null, r.id);
      changed(r);
      return send(res, 200, {});
    }
    if (route === 'POST /api/spaces/invite') { // ძველი ლინკი უქმდება
      const code = newCode();
      q('UPDATE rooms SET invite = ? WHERE id = ?').run(code, r.id);
      return send(res, 200, { invite: code });
    }
    if (route === 'POST /api/spaces/unban') {
      q('DELETE FROM bans WHERE room_id = ? AND user_id = ?').run(r.id, Number(b.user) || 0);
      return send(res, 200, {});
    }
    if (route === 'POST /api/spaces/mod' || route === 'POST /api/spaces/owner') {
      const userId = Number(b.user);
      if (!Number.isSafeInteger(userId) || !isMember(r.id, userId) || userId === r.owner) throw new Fail(404, 'მომხმარებელი ჯგუფში არ არის');
      if (rank(r, userId) >= mine && route === 'POST /api/spaces/mod') throw new Fail(403, 'ამის უფლება არ გაქვს');
      if (route === 'POST /api/spaces/owner') {
        q('DELETE FROM space_mods WHERE room_id = ? AND user_id = ?').run(r.id, userId);
        if (isMember(r.id, r.owner)) q('INSERT OR IGNORE INTO space_mods(room_id, user_id) VALUES(?,?)').run(r.id, r.owner);
        q('UPDATE rooms SET owner = ? WHERE id = ?').run(userId, r.id);
      } else if (b.on) {
        if (!isMod(r.id, userId) && q('SELECT COUNT(*) AS n FROM space_mods WHERE room_id = ?').get(r.id).n >= MODS_MAX) throw new Fail(400, 'მაქსიმუმ 10 მოდერატორი შეიძლება');
        q('INSERT OR IGNORE INTO space_mods(room_id, user_id) VALUES(?,?)').run(r.id, userId);
      } else q('DELETE FROM space_mods WHERE room_id = ? AND user_id = ?').run(r.id, userId);
      changed(r);
      return send(res, 200, {});
    }
    if (route === 'POST /api/spaces/delete') {
      const ids = memberIds(r.id);
      destroyRoom(r.id);
      for (const id of ids) push(id, 'group', { id: r.id });
      return send(res, 200, {});
    }
    return false;
  }

  // ღია სივრცეები სიისა და გლობალური ძიებისთვის.
  function list(me, term, kind) {
    // SQLite-ის lower() მხოლოდ ლათინურს ცვლის, ამიტომ ფილტრი JS-შია.
    return q(`SELECT r.id, r.name, r.space AS kind, r.cover, COUNT(m.user_id) AS members, MAX(m.user_id = ?1) AS joined
      FROM rooms r JOIN members m ON m.room_id = r.id
      WHERE r.space IS NOT NULL AND r.official IS NULL AND r.id NOT IN (SELECT room_id FROM bans WHERE user_id = ?1)
      GROUP BY r.id ORDER BY members DESC, r.id DESC`).all(me.id)
      .filter((s) => (!KINDS.includes(kind) || s.kind === kind) && (!term || s.name.toLowerCase().includes(term)));
  }

  return { handle, info, poll, isPoll, wiped, destroyed, forget, kick, rank, isMod, MOD, list };
};
