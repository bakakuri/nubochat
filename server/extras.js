'use strict';
// პასუხი, რეაქციები, „ონლაინ / წერს…“, ფაილები და ვიდეო, ჩათის დაპინვა და დადუმება.
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { scrubPlace } = require('./scrub');

const REACTIONS = ['❤️', '👍', '😂', '😮', '😢', '🙏'];
// ჩატში ფაილის ზომა შეზღუდული არ არის — მხოლოდ დისკზე თავისუფალი ადგილით.
const DISK_RESERVE = 1024 * 1024 * 1024; // ამდენი ყოველთვის თავისუფალი რჩება
const PIN_MAX = 5;
const MUTE_HOURS = [1, 8, 168];
const NOTE_MAX_SEC = 60; // მრგვალი ვიდეო-შეტყობინება

module.exports = ({ db, q, Fail, limit, push, streams, send, readJson, data, safety, target, room, getMessage, memberIds, broadcast, saveMessage, view, sendFile, photos, quota }) => {
  const FILES = path.join(data, 'files');
  fs.mkdirSync(FILES, { recursive: true });
  for (const f of fs.readdirSync(FILES)) if (f.endsWith('.part')) fs.rmSync(path.join(FILES, f), { force: true });

  const column = (table, name, type) => {
    if (!q(`PRAGMA table_info(${table})`).all().some((c) => c.name === name)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${type}`);
  };
  column('messages', 'reply_to', 'INTEGER');
  column('messages', 'file', 'TEXT');
  column('messages', 'file_name', 'TEXT');
  column('messages', 'file_size', 'INTEGER');
  column('messages', 'round', 'INTEGER');
  column('messages', 'lat', 'REAL');
  column('messages', 'lng', 'REAL');
  column('users', 'seen', 'INTEGER');
  column('users', 'hide_status', 'INTEGER');
  db.exec(`CREATE TABLE IF NOT EXISTS reactions(message_id INTEGER NOT NULL, user_id INTEGER NOT NULL, emoji TEXT NOT NULL,
      created INTEGER NOT NULL, PRIMARY KEY(message_id, user_id));
    CREATE TABLE IF NOT EXISTS chat_prefs(user_id INTEGER NOT NULL, chat TEXT NOT NULL, pinned INTEGER, muted INTEGER, PRIMARY KEY(user_id, chat));
    CREATE INDEX IF NOT EXISTS msg_file ON messages(file);`);
  column('chat_prefs', 'muted_until', 'INTEGER'); // NULL — სამუდამოდ
  column('chat_prefs', 'archived', 'INTEGER');

  const removeAttachment = (name) => { if (name) fs.rm(path.join(FILES, name), { force: true }, () => {}); };
  // წაშლილი წერილების და ჩატების ნარჩენები.
  const prune = () => {
    q('DELETE FROM reactions WHERE message_id NOT IN (SELECT id FROM messages)').run();
    q('DELETE FROM hidden_messages WHERE message_id NOT IN (SELECT id FROM messages)').run();
    q(`DELETE FROM chat_prefs WHERE chat LIKE 'g%' AND NOT EXISTS(SELECT 1 FROM members m WHERE m.user_id = chat_prefs.user_id AND 'g' || m.room_id = chat_prefs.chat)`).run();
  };

  // ---- ონლაინ სტატუსი ----
  const online = (id) => [...(streams.get(id) || [])].some((s) => s.visible);
  const shown = new Map(); // ბოლოს რაც გავაგზავნეთ
  const timers = new Map();
  // სტატუსს ხედავს მხოლოდ ის, ვისაც ამ ადამიანმა პირადად მისწერა.
  const watchers = (id) => q('SELECT DISTINCT recipient AS id FROM messages WHERE sender = ? AND group_id IS NULL').all(id)
    .map((r) => r.id).filter((w) => !safety.between(id, w));
  function status(id, viewer) {
    const u = q('SELECT seen, hide_status FROM users WHERE id = ? AND deleted IS NULL').get(id);
    if (!u || u.hide_status || safety.between(viewer, id)) return null;
    if (!q('SELECT 1 FROM messages WHERE sender = ? AND recipient = ? AND group_id IS NULL LIMIT 1').get(id, viewer)) return null;
    return online(id) ? { online: true } : { online: false, seen: u.seen };
  }
  function settle(id) {
    timers.delete(id);
    const now = online(id);
    if (now === (shown.get(id) || false)) return;
    const seen = Date.now();
    if (now) shown.set(id, true); else { shown.delete(id); q('UPDATE users SET seen = ? WHERE id = ?').run(seen, id); }
    if (q('SELECT 1 FROM users WHERE id = ? AND hide_status IS NULL AND deleted IS NULL').get(id)) {
      for (const w of watchers(id)) push(w, 'presence', { id, online: now, seen });
    }
  }
  // გასვლას ცოტა ვაცდით: გვერდის განახლება „გავიდა-შემოვიდა“ არ უნდა გამოჩნდეს.
  function presence(id) {
    clearTimeout(timers.get(id));
    if (online(id)) settle(id);
    else timers.set(id, setTimeout(() => settle(id), 4000).unref());
  }

  // ---- ჩათის პარამეტრები ----
  // ვადაგასული დადუმება აღარ ითვლება.
  const live = (p) => (p && p.muted && p.muted_until && p.muted_until <= Date.now() ? { ...p, muted: null, muted_until: null } : p);
  const READ = 'SELECT chat, pinned, muted, muted_until, archived FROM chat_prefs WHERE user_id = ?';
  const prefs = (userId) => new Map(q(READ).all(userId).map((p) => [p.chat, live(p)]));
  const pref = (userId, chat) => live(q(`${READ} AND chat = ?`).get(userId, chat));
  const isMuted = (userId, chat) => !!pref(userId, chat)?.muted;
  const isArchived = (userId, chat) => !!pref(userId, chat)?.archived;
  const freeBytes = () => { const disk = fs.statfsSync(FILES); return Math.max(0, disk.bavail * disk.bsize - DISK_RESERVE); };

  // რამდენის მიღება შეიძლება და რა ვუთხრათ, თუ გადააჭარბა: მომხმარებლის ლიმიტი ან დისკი.
  const fit = (left) => { const free = freeBytes(); return left < free ? [left, quota.FULL] : [free, 'სერვერზე ადგილი აღარ არის']; };

  // ---- ფაილის ატვირთვა: პირდაპირ დისკზე ----
  function receive(req, temp, max = freeBytes(), tooBig = 'სერვერზე ადგილი აღარ არის') {
    return new Promise((resolve, reject) => {
      const out = fs.createWriteStream(temp);
      // დიდ ფაილს დრო სჭირდება; წყდება მხოლოდ მაშინ, თუ 2 წუთი აღარაფერი მოდის.
      req.setTimeout(120000, () => req.destroy());
      let size = 0;
      const head = [];
      const fail = (e) => { req.unpipe?.(); out.destroy(); fs.rm(temp, { force: true }, () => {}); reject(e); };
      req.on('data', (chunk) => {
        if (out.destroyed) return;
        if (size < 12) head.push(chunk.subarray(0, 12));
        size += chunk.length;
        if (size > max) return fail(new Fail(413, tooBig));
        if (!out.write(chunk)) { req.pause(); out.once('drain', () => req.resume()); }
      });
      req.on('end', () => { req.socket?.setTimeout(0); if (!out.destroyed) out.end(() => resolve({ size, head: Buffer.concat(head) })); });
      req.on('aborted', () => fail(new Fail(400, 'ატვირთვა შეწყდა')));
      req.on('error', fail);
      out.on('error', fail);
    });
  }
  function videoType(name, head) {
    if (/\.(mp4|m4v|mov)$/i.test(name) && head.subarray(4, 8).toString() === 'ftyp') return 'mp4';
    if (/\.webm$/i.test(name) && head.subarray(0, 4).toString('hex') === '1a45dfa3') return 'webm';
    return 'bin';
  }

  async function handle(route, req, res, url, me) {
    if (route === 'POST /api/react') {
      const b = await readJson(req);
      const msg = Number.isSafeInteger(Number(b.id)) && getMessage(Number(b.id));
      if (!msg || msg.deleted) throw new Fail(404, 'შეტყობინება ვერ მოიძებნა');
      if (msg.group_id) {
        if (room(msg.group_id, me.id).since_id >= msg.id) throw new Fail(404, 'შეტყობინება ვერ მოიძებნა');
      } else {
        if (![msg.sender, msg.recipient].includes(me.id)) throw new Fail(404, 'შეტყობინება ვერ მოიძებნა');
        safety.allow(me.id, msg.sender === me.id ? msg.recipient : msg.sender);
      }
      const emoji = String(b.emoji || '');
      if (emoji && !REACTIONS.includes(emoji)) throw new Fail(400, 'არასწორი მოთხოვნა');
      limit(`react:${me.id}`, 30, 10000);
      if (emoji) q('INSERT OR REPLACE INTO reactions(message_id, user_id, emoji, created) VALUES(?,?,?,?)').run(msg.id, me.id, emoji, Date.now());
      else q('DELETE FROM reactions WHERE message_id = ? AND user_id = ?').run(msg.id, me.id);
      broadcast('update', msg);
      return send(res, 200, { message: view(msg, me.id) });
    }

    if (route === 'POST /api/messages/forward') {
      const b = await readJson(req);
      const msg = Number.isSafeInteger(Number(b.id)) && getMessage(Number(b.id));
      // გადაიგზავნება მხოლოდ ის, რასაც ახლა ვხედავ (გამოკითხვა არა).
      const seen = msg && !view(msg, me.id).deleted && (msg.group_id ? room(msg.group_id, me.id).since_id < msg.id : [msg.sender, msg.recipient].includes(me.id));
      if (!seen) throw new Fail(404, 'შეტყობინება ვერ მოიძებნა');
      if (view(msg, me.id).poll) throw new Fail(400, 'არასწორი მოთხოვნა');
      const to = target(me, b.to, b.group);
      if (to.user) safety.allow(me.id, to.user.id);
      limit(`msg:${me.id}`, 30, 10000);
      // მყარი ბმული: ადგილს არ იკავებს, ორიგინალის წაშლა კი გადაგზავნილს არ აფუჭებს.
      const copy = (dir, name) => {
        if (!name) return null;
        const next = `${crypto.randomBytes(16).toString('hex')}${path.extname(name)}`;
        fs.linkSync(path.join(dir, name), path.join(dir, next));
        return next;
      };
      return send(res, 200, { message: saveMessage(me, to, { body: msg.body, photo: copy(photos, msg.photo), voice: copy(photos, msg.voice), dur: msg.dur,
        file: copy(FILES, msg.file), file_name: msg.file_name, file_size: msg.file_size, round: msg.round, lat: msg.lat, lng: msg.lng, forwarded: 1 }) });
    }

    if (route === 'POST /api/typing') {
      const b = await readJson(req);
      const to = target(me, b.to, b.group);
      limit(`typing:${me.id}`, 60, 60000);
      if (to.user) {
        safety.allow(me.id, to.user.id);
        push(to.user.id, 'typing', { from: me.id, name: me.name });
      } else {
        for (const id of memberIds(to.room.id)) if (id !== me.id && !safety.hasBlocked(id, me.id)) push(id, 'typing', { from: me.id, name: me.name, group: to.room.id });
      }
      return send(res, 200, {});
    }

    if (route === 'POST /api/presence') { // აპი ეკრანზეა თუ ფონში
      const b = await readJson(req);
      for (const s of streams.get(me.id) || []) if (s.id === b.stream) { s.visible = !!b.visible; s.at = Date.now(); }
      presence(me.id);
      return send(res, 200, {});
    }
    if (route === 'POST /api/status') { // ჩემი ონლაინ სტატუსის ჩვენება
      const hide = (await readJson(req)).show ? null : 1;
      limit(`status:${me.id}`, 20, 600000);
      q('UPDATE users SET hide_status = ? WHERE id = ?').run(hide, me.id);
      for (const w of watchers(me.id)) push(w, 'presence', { id: me.id, online: !hide && online(me.id), seen: null });
      return send(res, 200, {});
    }

    if (route === 'POST /api/chat-prefs') {
      const b = await readJson(req);
      const to = target(me, b.with, b.group);
      const chat = to.room ? `g${to.room.id}` : String(to.user.id);
      limit(`prefs:${me.id}`, 60, 60000);
      const old = pref(me.id, chat) || {};
      const next = (key) => (b[key] === undefined ? old[key] ?? null : b[key] ? old[key] ?? Date.now() : null);
      const archived = next('archived');
      const pinned = archived ? null : next('pinned'); // დაარქივებული ჩატი დაპინული ვერ იქნება
      const muted = next('muted');
      let until = muted ? old.muted_until ?? null : null;
      if (b.muted !== undefined && muted) until = MUTE_HOURS.includes(b.hours) ? Date.now() + b.hours * 3600000 : null;
      if (pinned && !old.pinned && q('SELECT COUNT(*) AS n FROM chat_prefs WHERE user_id = ? AND pinned IS NOT NULL').get(me.id).n >= PIN_MAX) {
        throw new Fail(400, 'მაქსიმუმ 5 ჩათის დაპინვა შეიძლება');
      }
      if (pinned || muted || archived) {
        q('INSERT OR REPLACE INTO chat_prefs(user_id, chat, pinned, muted, muted_until, archived) VALUES(?,?,?,?,?,?)').run(me.id, chat, pinned, muted, until, archived);
      } else q('DELETE FROM chat_prefs WHERE user_id = ? AND chat = ?').run(me.id, chat);
      push(me.id, 'group', { id: 0 }); // სიები განახლდეს
      return send(res, 200, { pinned: !!pinned, muted: !!muted, until, archived: !!archived });
    }

    if (route === 'POST /api/files') {
      const to = target(me, url.searchParams.get('to'), url.searchParams.get('group'));
      if (to.user) safety.allow(me.id, to.user.id);
      limit(`file:${me.id}`, 100, 600000);
      const declared = Number(req.headers['content-length']) || 0;
      if (declared > freeBytes()) throw new Fail(507, 'სერვერზე ადგილი აღარ არის');
      const name = String(url.searchParams.get('name') || '').replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069/\\]+/g, ' ').trim().slice(-100) || 'file';
      const temp = path.join(FILES, `${crypto.randomBytes(16).toString('hex')}.part`);
      const space = quota.hold(me, declared);
      const { size, head } = await receive(req, temp, ...fit(space.left)).finally(space.release);
      if (!size) { fs.rmSync(temp, { force: true }); throw new Fail(400, 'ფაილი ცარიელია'); }
      const kind = videoType(name, head);
      const round = url.searchParams.get('round') === '1' ? 1 : null;
      if (round && kind === 'bin') { fs.rmSync(temp, { force: true }); throw new Fail(400, 'ვიდეოს ფორმატი ვერ ვიცანი'); }
      const dur = round ? Math.min(NOTE_MAX_SEC, Math.max(1, Math.round(Number(url.searchParams.get('dur')) || 1))) : null;
      const file = `${crypto.randomBytes(16).toString('hex')}.${kind}`;
      await scrubPlace(temp); // ვიდეო და ფოტო ფაილად: გადაღების ადგილი არ მიჰყვება
      fs.renameSync(temp, path.join(FILES, file));
      const reply = url.searchParams.get('reply');
      return send(res, 200, { message: saveMessage(me, to, { file, file_name: name, file_size: size, round, dur, reply }) });
    }

    const media = req.method === 'GET' && /^\/api\/files\/([a-f0-9]{32}\.(mp4|webm|bin))$/.exec(url.pathname);
    if (media) {
      const found = q(`SELECT m.file_name FROM messages m WHERE m.file = ?1 AND (
        (m.group_id IS NULL AND (m.sender = ?2 OR m.recipient = ?2)) OR
        EXISTS(SELECT 1 FROM members x WHERE x.room_id = m.group_id AND x.user_id = ?2 AND x.since_id < m.id))`).get(media[1], me.id);
      if (!found) throw new Fail(404, 'ვერ მოიძებნა');
      // უცხო ფაილი ბრაუზერში არასდროს იხსნება: მხოლოდ ვიდეო იკვრება, დანარჩენი იწერება.
      const download = media[2] === 'bin' || url.searchParams.has('dl');
      const headers = { 'Content-Type': download ? 'application/octet-stream' : `video/${media[2]}`, 'Content-Security-Policy': "sandbox; default-src 'none'" };
      if (download) headers['Content-Disposition'] = `attachment; filename="file"; filename*=UTF-8''${encodeURIComponent(found.file_name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16)}`)}`;
      return sendFile(req, res, path.join(FILES, media[1]), headers);
    }
    return false;
  }

  return { handle, receive, fit, presence, status, prefs, isMuted, isArchived, removeAttachment, prune, REACTIONS };
};
