'use strict';
// Nubo სერვერი: რეგისტრაცია, პირადი და ჯგუფური ჩატი, ფოტო, ხმოვანი. გარე ბიბლიოთეკების გარეშე.
const http = require('node:http');
const { pipeline } = require('node:stream');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { promisify } = require('node:util');
const { DatabaseSync } = require('node:sqlite');
const fcm = require('./push');
const webPushModule = require('./webpush');
const direct = require('./direct');
const callsModule = require('./calls');
const locationModule = require('./location');
const aiModule = require('./ai');
const quotaModule = require('./quota');
const alertsModule = require('./alerts');
const release = require('./release');
const vanishModule = require('./vanish');
const groupCallModule = require('./groupcall');
const watchModule = require('./watch');
const nardiModule = require('./nardi');
const safetyModule = require('./safety');
const accountModule = require('./account');
const sosModule = require('./sos');
const nearbyModule = require('./nearby');
const peopleModule = require('./people');
const nuboModule = require('./nubo');
const extrasModule = require('./extras');
const spacesModule = require('./spaces');
const searchModule = require('./search');
const panelModule = require('./panel');

const PORT = Number(process.env.PORT || 3000);
const DATA = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
const PHOTOS = path.join(DATA, 'photos');
const PUBLIC = path.join(__dirname, '..', 'public');
const DAY = 86400000;
const SESSION_DAYS = 30;
const GROUP_MAX = 50;
const VOICE_MAX_SEC = 3600;
fs.mkdirSync(PHOTOS, { recursive: true });
const webPush = webPushModule(DATA);

const db = new DatabaseSync(path.join(DATA, 'nubo.db'));
db.exec(`
PRAGMA journal_mode = WAL;
PRAGMA busy_timeout = 5000;
CREATE TABLE IF NOT EXISTS users(
  id INTEGER PRIMARY KEY, username TEXT NOT NULL UNIQUE, name TEXT NOT NULL,
  salt BLOB NOT NULL, hash BLOB NOT NULL, created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS sessions(
  token TEXT PRIMARY KEY, user_id INTEGER NOT NULL, expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS messages(
  id INTEGER PRIMARY KEY AUTOINCREMENT, sender INTEGER NOT NULL, recipient INTEGER NOT NULL,
  body TEXT NOT NULL DEFAULT '', photo TEXT, created INTEGER NOT NULL, read_at INTEGER);
CREATE INDEX IF NOT EXISTS msg_pair ON messages(sender, recipient, id);
CREATE INDEX IF NOT EXISTS msg_to ON messages(recipient, sender, id);
CREATE INDEX IF NOT EXISTS msg_photo ON messages(photo);
CREATE TABLE IF NOT EXISTS push_tokens(
  token TEXT PRIMARY KEY, user_id INTEGER NOT NULL, session TEXT NOT NULL, created INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS push_user ON push_tokens(user_id);
CREATE TABLE IF NOT EXISTS push_reports(user_id INTEGER PRIMARY KEY, data TEXT NOT NULL, at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS web_push(
  endpoint TEXT PRIMARY KEY, user_id INTEGER NOT NULL, session TEXT NOT NULL, p256dh TEXT NOT NULL, auth TEXT NOT NULL, lang TEXT, created INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS web_push_user ON web_push(user_id);
CREATE TABLE IF NOT EXISTS rooms(
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, owner INTEGER NOT NULL, created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS members(
  room_id INTEGER NOT NULL, user_id INTEGER NOT NULL, added INTEGER NOT NULL,
  since_id INTEGER NOT NULL DEFAULT 0, last_read INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(room_id, user_id));
CREATE INDEX IF NOT EXISTS member_user ON members(user_id);
`);
const q = (sql) => db.prepare(sql);

// ---- ძველი ბაზის განახლება (მონაცემები რჩება) ----
if (db.prepare('PRAGMA user_version').get().user_version < 2) {
  const backup = path.join(DATA, 'nubo-before-v2.db');
  if (q('SELECT 1 FROM users LIMIT 1').get() && !fs.existsSync(backup)) db.exec(`VACUUM INTO '${backup.replace(/'/g, "''")}'`);
  const add = (table, column, type) => {
    if (!q(`PRAGMA table_info(${table})`).all().some((c) => c.name === column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
  };
  add('users', 'avatar', 'TEXT');
  add('messages', 'group_id', 'INTEGER');
  add('messages', 'voice', 'TEXT');
  add('messages', 'dur', 'INTEGER');
  add('messages', 'edited', 'INTEGER');
  add('messages', 'deleted', 'INTEGER');
  db.exec('PRAGMA user_version = 2');
}
if (!q('PRAGMA table_info(users)').all().some((c) => c.name === 'recovery')) db.exec('ALTER TABLE users ADD COLUMN recovery TEXT');
if (!q('PRAGMA table_info(push_tokens)').all().some((c) => c.name === 'lang')) db.exec('ALTER TABLE push_tokens ADD COLUMN lang TEXT');
if (!q('PRAGMA table_info(push_tokens)').all().some((c) => c.name === 'actions')) db.exec('ALTER TABLE push_tokens ADD COLUMN actions INTEGER');
if (!q('PRAGMA table_info(push_tokens)').all().some((c) => c.name === 'seen')) db.exec('ALTER TABLE push_tokens ADD COLUMN seen INTEGER');
db.exec(`
CREATE INDEX IF NOT EXISTS msg_group ON messages(group_id, id);
CREATE INDEX IF NOT EXISTS msg_voice ON messages(voice);
`);
// სივრცე ჩვეულებრივი ჯგუფია, რომელსაც space სვეტში თემა უწერია; გაგდებული ვეღარ შედის.
if (!q('PRAGMA table_info(rooms)').all().some((c) => c.name === 'space')) db.exec('ALTER TABLE rooms ADD COLUMN space TEXT');
db.exec('CREATE TABLE IF NOT EXISTS bans(room_id INTEGER NOT NULL, user_id INTEGER NOT NULL, PRIMARY KEY(room_id, user_id))');
// „მხოლოდ ჩემთან“ წაშლილი წერილები; deleted_by — ვინ წაშალა ყველასთვის.
db.exec('CREATE TABLE IF NOT EXISTS hidden_messages(user_id INTEGER NOT NULL, message_id INTEGER NOT NULL, created INTEGER NOT NULL, PRIMARY KEY(user_id, message_id))');
for (const column of ['deleted_by', 'forwarded']) {
  if (!q('PRAGMA table_info(messages)').all().some((c) => c.name === column)) db.exec(`ALTER TABLE messages ADD COLUMN ${column} INTEGER`);
}
// deleted: წაშლილი ანგარიში (ცარიელი რიგი); banned: ადმინისტრატორის დაბლოკილი.
for (const column of ['deleted', 'banned', 'admin']) {
  if (!q('PRAGMA table_info(users)').all().some((c) => c.name === column)) db.exec(`ALTER TABLE users ADD COLUMN ${column} INTEGER`);
}
const scrypt = promisify(crypto.scrypt);
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');

// აღდგენის კოდი: 16 შემთხვევითი ნიშანი (მსგავსების გარეშე: 0/O, 1/I/L). ბაზაში მხოლოდ ანაბეჭდი ინახება.
const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const newCode = () => Array.from({ length: 16 }, () => CODE_CHARS[crypto.randomInt(CODE_CHARS.length)]).join('').replace(/(.{4})(?=.)/g, '$1-');
const codeHash = (code) => sha(String(code).slice(0, 100).toUpperCase().replace(/[^A-Z0-9]/g, ''));
const validPassword = (p) => { if (p.length < 8 || p.length > 100) throw new Fail(400, 'პაროლი მინიმუმ 8 სიმბოლო'); };

class Fail extends Error { constructor(status, message) { super(message); this.status = status; } }

// ---- შეზღუდვები (მეხსიერებაში) ----
const hits = new Map();
function limit(key, max, windowMs) {
  const now = Date.now();
  let h = hits.get(key);
  if (!h || h.reset < now) hits.set(key, (h = { n: 0, reset: now + windowMs }));
  if (++h.n > max) throw new Fail(429, 'ძალიან ბევრი მცდელობაა. ცოტა ხანში სცადე.');
}
setInterval(() => {
  const now = Date.now();
  for (const [k, h] of hits) if (h.reset < now) hits.delete(k);
  for (const [k, until] of revealed) if (until < now) revealed.delete(k);
  q('DELETE FROM sessions WHERE expires < ?').run(now);
  q('DELETE FROM push_tokens WHERE session NOT IN (SELECT token FROM sessions)').run();
  q('DELETE FROM web_push WHERE session NOT IN (SELECT token FROM sessions)').run();
}, 600000).unref();

// ---- პირდაპირი განახლებები (Server-Sent Events) ----
const streams = new Map(); // userId -> Set<{res, token}>
function push(userId, event, data) {
  // დახურულ კავშირში ჩაწერა (გასვლა ნელ ინტერნეტზე) მთელ სერვერს აჩერებდა.
  for (const s of streams.get(userId) || []) if (!s.res.writableEnded) s.res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}
// გაუქმებული სესიის (მაგ. ადმინისტრატორის დაბლოკვა) კავშირი იხურება.
setInterval(() => {
  const alive = q('SELECT 1 FROM sessions WHERE token = ?');
  for (const set of streams.values()) for (const s of set) { if (s.res.writableEnded) continue; if (alive.get(s.token)) s.res.write(': ping\n\n'); else s.res.end(); }
}, 25000).unref();

// ---- დამხმარეები ----
function send(res, status, data, headers = {}) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers });
  res.end(JSON.stringify(data));
}
function readBody(req, max) {
  return new Promise((resolve, reject) => {
    const parts = [];
    let size = 0;
    let over = false;
    const slow = setTimeout(() => req.destroy(), 300000); // გაჭედილი ატვირთვა არ რჩება სამუდამოდ
    req.on('end', () => clearTimeout(slow));
    req.on('close', () => clearTimeout(slow));
    req.on('data', (c) => {
      size += c.length;
      if (size > max) over = true; else parts.push(c);
    });
    req.on('end', () => (over ? reject(new Fail(413, 'ფაილი ან ტექსტი ძალიან დიდია')) : resolve(Buffer.concat(parts))));
    req.on('error', reject);
  });
}
async function readJson(req, max = 16 * 1024) {
  const raw = await readBody(req, max);
  try { const v = JSON.parse(raw.toString('utf8') || '{}'); if (v && typeof v === 'object') return v; } catch {}
  throw new Fail(400, 'არასწორი მოთხოვნა');
}
const clientIp = (req) => String(req.headers['x-forwarded-for'] || req.socket.remoteAddress).split(',').pop().trim();
const cookieToken = (req) => /(?:^|;\s*)sid=([a-f0-9]{64})/.exec(req.headers.cookie || '')?.[1];
function cookie(req, value, maxAge) {
  const secure = req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '';
  return `sid=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`;
}
function currentUser(req) {
  const t = cookieToken(req);
  if (!t) return null;
  return q(`SELECT u.id, u.username, u.name, u.avatar, u.recovery IS NOT NULL AS hasCode, u.admin IS NOT NULL AS admin FROM sessions s JOIN users u ON u.id = s.user_id
            WHERE s.token = ? AND s.expires > ? AND u.banned IS NULL AND u.deleted IS NULL`).get(sha(t), Date.now()) || null;
}
function startSession(req, res, user, extra = {}) {
  const token = crypto.randomBytes(32).toString('hex');
  q('INSERT INTO sessions(token, user_id, expires) VALUES(?,?,?)').run(sha(token), user.id, Date.now() + SESSION_DAYS * DAY);
  send(res, 200, { user, ...extra }, { 'Set-Cookie': cookie(req, token, SESSION_DAYS * 86400) });
}
// ---- დახურული პროფილი ----
// უცხოს ის ID-ით არ ეხსნება. ნაცნობია: მიმოწერა, საერთო ჯგუფი, ზარი, ჩემთვის გაზიარება ან SOS — და ადმინი.
const revealed = new Map(); // „ვინ:ვინ“ -> ვადა: ზუსტი სახელით ნაპოვნი (შეუძლია მისწეროს, ფოტოს ვერ ხედავს)
const known = (meId, id) => !!q(`SELECT 1 WHERE EXISTS(SELECT 1 FROM users WHERE id = ?1 AND admin IS NOT NULL)
  OR EXISTS(SELECT 1 FROM messages WHERE group_id IS NULL AND ((sender = ?1 AND recipient = ?2) OR (sender = ?2 AND recipient = ?1)))
  OR EXISTS(SELECT 1 FROM members a JOIN members b ON b.room_id = a.room_id WHERE a.user_id = ?1 AND b.user_id = ?2)
  OR EXISTS(SELECT 1 FROM calls WHERE (caller = ?1 AND callee = ?2) OR (caller = ?2 AND callee = ?1))
  OR EXISTS(SELECT 1 FROM shares WHERE user_id = ?2 AND viewer_id = ?1)
  OR EXISTS(SELECT 1 FROM sos WHERE user_id = ?2 AND contact_id = ?1)`).get(meId, id);
// 0 — არ ჩანს, 1 — მხოლოდ სახელი, 2 — ჩვეულებრივად.
function sight(meId, u) {
  if (!u.closed || u.id === meId || known(meId, u.id)) return 2;
  return revealed.get(`${meId}:${u.id}`) > Date.now() ? 1 : 0;
}
// სახელით ძებნის შედეგი: დახურული უცხო ჩანს მხოლოდ ზუსტი სახელის ჩაწერისას.
function discover(me, users, term) {
  return users.flatMap(({ closed, ...u }) => {
    if (!closed || known(me.id, u.id)) return [u];
    if (u.username !== term) return [];
    revealed.set(`${me.id}:${u.id}`, Date.now() + DAY);
    return [{ ...u, avatar: null }];
  });
}
function peer(id, meId) {
  const u = Number.isSafeInteger(id) && id !== meId && q('SELECT id, username, name, avatar, closed FROM users WHERE id = ? AND deleted IS NULL').get(id);
  const level = u ? sight(meId, u) : 0;
  if (!level) throw new Fail(404, 'მომხმარებელი ვერ მოიძებნა');
  return { id: u.id, username: u.username, name: u.name, avatar: level > 1 ? u.avatar : null };
}
// ჯგუფი ჩანს მხოლოდ წევრისთვის.
function room(id, meId) {
  const r = Number.isSafeInteger(id) && q(`SELECT r.id, r.name, r.owner, r.space, r.cover, r.official, r.emoji, m.since_id FROM rooms r
    JOIN members m ON m.room_id = r.id WHERE r.id = ? AND m.user_id = ?`).get(id, meId);
  if (!r) throw new Fail(404, 'ჯგუფი ვერ მოიძებნა');
  return r;
}
// ვის ვწერთ: ადამიანს (to) თუ ჯგუფს (group).
const target = (me, to, group) => (Number(group) ? { room: room(Number(group), me.id) } : { user: peer(Number(to), me.id) });

const MSG = `SELECT m.id, m.sender, m.recipient, m.group_id, m.body, m.photo, m.voice, m.dur, m.created, m.read_at,
  m.round, m.lat, m.lng, m.edited, m.deleted, m.deleted_by, m.forwarded, m.expires, (SELECT name FROM users WHERE id = m.deleted_by) AS deleted_name, m.reply_to, m.file, m.file_name, m.file_size, u.name AS sender_name FROM messages m JOIN users u ON u.id = m.sender`;
const getMessage = (id) => q(`${MSG} WHERE m.id = ?`).get(id);
const memberIds = (roomId) => q('SELECT user_id FROM members WHERE room_id = ?').all(roomId).map((r) => r.user_id);
function audience(msg) {
  if (!msg.group_id) return [msg.sender, msg.recipient];
  // ჯგუფში დაბლოკილის წერილი დამბლოკავს არ მისდის.
  return q(`SELECT user_id FROM members WHERE room_id = ?1 AND since_id < ?2
    AND user_id NOT IN (SELECT user_id FROM blocks WHERE blocked_id = ?3)`).all(msg.group_id, msg.id, msg.sender).map((r) => r.user_id);
}
// რას ხედავს კონკრეტული ადამიანი: ციტატა და რეაქციები დამბლოკავის და ახალი წევრის გათვალისწინებით.
const hiddenAt = (id, viewer) => q('SELECT created FROM hidden_messages WHERE user_id = ? AND message_id = ?').get(viewer, id)?.created;
const BLANK = { body: '', photo: null, voice: null, dur: null, file: null, file_name: null, file_size: null, round: null, lat: null, lng: null, edited: null, forwarded: null };
function view(msg, viewer) {
  const { reply_to, deleted_by, deleted_name, ...out } = msg;
  out.reply = null;
  out.reactions = [];
  if (msg.deleted) { out.by = deleted_by ? { id: deleted_by, name: deleted_name || '' } : null; return out; }
  // მნახველმა თავისთან წაშალა: მას ცარიელი ადგილი რჩება, სხვებს წერილი არ ეცვლებათ.
  const hidden = hiddenAt(msg.id, viewer);
  if (hidden) return Object.assign(out, BLANK, { deleted: hidden, local: true, by: { id: viewer, name: q('SELECT name FROM users WHERE id = ?').get(viewer).name } });
  if (msg.group_id) { const poll = spaces.poll(msg.id, viewer); if (poll) out.poll = poll; }
  if (reply_to) {
    const r = getMessage(reply_to);
    if (!r || r.deleted || hiddenAt(r.id, viewer)) out.reply = { id: reply_to, kind: 'deleted' };
    else {
      const hidden = msg.group_id && (safety.hasBlocked(viewer, r.sender)
        || q('SELECT 1 FROM members WHERE room_id = ? AND user_id = ? AND since_id >= ?').get(msg.group_id, viewer, r.id));
      const kind = r.photo ? 'photo' : r.voice ? 'voice' : r.round ? 'round' : r.lat !== null ? 'location' : r.file ? (r.file.endsWith('.bin') ? 'file' : 'video') : 'text';
      if (!hidden) out.reply = { id: r.id, sender: r.sender, name: r.sender_name, kind, body: kind === 'file' ? r.file_name : r.body.slice(0, 120) };
    }
  }
  for (const r of q('SELECT user_id, emoji FROM reactions WHERE message_id = ? ORDER BY created, rowid').all(msg.id)) {
    if (safety.hasBlocked(viewer, r.user_id)) continue;
    const same = out.reactions.find((x) => x.e === r.emoji);
    if (same) same.users.push(r.user_id); else out.reactions.push({ e: r.emoji, users: [r.user_id] });
  }
  return out;
}
const broadcast = (event, msg) => audience(msg).forEach((id) => push(id, event, view(msg, id)));

// ციტირება მხოლოდ იმავე საუბრის ხილული წერილისა.
function quoted(me, to, id) {
  const m = Number.isSafeInteger(Number(id)) && Number(id) > 0 && getMessage(Number(id));
  if (!m || m.deleted) return null;
  const same = to.room ? m.group_id === to.room.id && m.id > to.room.since_id
    : !m.group_id && ((m.sender === me.id && m.recipient === to.user.id) || (m.sender === to.user.id && m.recipient === me.id));
  return same ? m.id : null;
}

function saveMessage(me, to, { body = '', photo = null, voice = null, dur = null, file = null, file_name = null, file_size = null, reply = null, forwarded = null, round = null, lat = null, lng = null, urgent = false, attach = null }) {
  const r = q('INSERT INTO messages(sender, recipient, group_id, body, photo, voice, dur, file, file_name, file_size, reply_to, forwarded, round, lat, lng, created) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
    .run(me.id, to.user ? to.user.id : 0, to.room ? to.room.id : null, body, photo, voice, dur, file, file_name, file_size, quoted(me, to, reply), forwarded, round, lat, lng, Date.now());
  const expires = vanish.stamp(me, to);
  if (expires) q('UPDATE messages SET expires = ? WHERE id = ?').run(expires, r.lastInsertRowid);
  const msg = getMessage(r.lastInsertRowid);
  attach?.(msg.id); // დამატებითი მონაცემი (გამოკითხვა) გაგზავნამდე
  broadcast('message', msg);
  notify(me, to, msg, urgent).catch((e) => console.error('შეტყობინება ვერ გაიგზავნა:', e.message));
  return view(msg, me.id);
}

// ტელეფონის შეტყობინება. ტექსტი განზრახ არ იგზავნება Google-ის გავლით.
const NOTES = { // [ფოტო, ხმოვანი, ტექსტი, ზარი, ვიდეო, ფაილი, ვიდეო-შეტყობინება, მდებარეობა]
  ka: ['ახალი ფოტო', 'ხმოვანი შეტყობინება', 'ახალი შეტყობინება', 'შემომავალი ზარი', 'ახალი ვიდეო', 'ახალი ფაილი', 'ვიდეო შეტყობინება', 'მდებარეობა'],
  en: ['New photo', 'Voice message', 'New message', 'Incoming call', 'New video', 'New file', 'Video message', 'Location'],
  ru: ['Новое фото', 'Голосовое сообщение', 'Новое сообщение', 'Входящий звонок', 'Новое видео', 'Новый файл', 'Видеосообщение', 'Геопозиция'],
  de: ['Neues Foto', 'Sprachnachricht', 'Neue Nachricht', 'Eingehender Anruf', 'Neues Video', 'Neue Datei', 'Videonachricht', 'Standort'],
};
// ზარის ეკრანი: [პასუხი, უარყოფა, ხმის ზარი, ვიდეოზარი, გამოტოვებული ზარი]
const CALLS = {
  ka: ['პასუხი', 'უარყოფა', 'შემომავალი ზარი', 'შემომავალი ვიდეოზარი', 'გამოტოვებული ზარი'],
  en: ['Answer', 'Decline', 'Incoming call', 'Incoming video call', 'Missed call'],
  ru: ['Ответить', 'Отклонить', 'Входящий звонок', 'Входящий видеозвонок', 'Пропущенный звонок'],
  de: ['Annehmen', 'Ablehnen', 'Eingehender Anruf', 'Eingehender Videoanruf', 'Verpasster Anruf'],
};
// ტელეფონის შეტყობინების ღილაკები: [პასუხი, წაკითხულად, დადუმება, ველის წარწერა, ვერ გაიგზავნა]
const BUTTONS = {
  ka: ['პასუხი', 'წაკითხულად', 'დადუმება 8 სთ', 'დაწერე პასუხი', 'ვერ გაიგზავნა'],
  en: ['Reply', 'Mark as read', 'Mute 8 h', 'Type a reply', 'Not sent'],
  ru: ['Ответить', 'Прочитано', 'Без звука 8 ч', 'Введите ответ', 'Не отправлено'],
  de: ['Antworten', 'Gelesen', '8 Std. stumm', 'Antwort schreiben', 'Nicht gesendet'],
};
// თითო ტელეფონს თავის ენაზე; level: 0 ძველი აპი, 1 ღილაკები, 2 ღილაკები და ზარის ეკრანი.
// make თუ null-ს აბრუნებს, იმ აპს არაფერი ეგზავნება. აბრუნებს, რამდენ ტელეფონზე გაიგზავნა.
async function deliver(userId, make, session = null) {
  const rows = q(`SELECT p.token, p.lang, p.actions FROM push_tokens p JOIN sessions s ON s.token = p.session
                  WHERE p.user_id = ?1 AND s.expires > ?2 AND (?3 IS NULL OR p.session = ?3)`).all(userId, Date.now(), session);
  let sent = 0;
  for (const lang of Object.keys(NOTES)) {
    for (const level of [0, 1, 2]) {
      const tokens = rows.filter((r) => (NOTES[r.lang] ? r.lang : 'ka') === lang && Math.min(r.actions || 0, 2) === level).map((r) => r.token);
      const note = tokens.length ? make(lang, level) : null;
      if (!note) continue;
      const dead = await fcm.send(tokens, note);
      sent += tokens.length - dead.length;
      for (const t of dead) q('DELETE FROM push_tokens WHERE token = ?').run(t);
    }
  }
  return sent + await deliverWeb(userId, make, session);
}
// აიფონი და ბრაუზერი. ვისაც აპი ახლა ეკრანზე აქვს, არ ვაწუხებთ (გარდა სატესტოსი, როცა session მითითებულია).
const WEB_SEEN = 25000; // ღია აპი ყოველ 15 წამში გვეხმიანება
async function deliverWeb(userId, make, session) {
  const rows = q(`SELECT p.endpoint, p.p256dh, p.auth, p.lang, p.session FROM web_push p JOIN sessions s ON s.token = p.session
                  WHERE p.user_id = ?1 AND s.expires > ?2 AND (?3 IS NULL OR p.session = ?3)`).all(userId, Date.now(), session);
  const onScreen = (token) => [...streams.get(userId) || []].some((s) => s.token === token && s.visible && Date.now() - (s.at || 0) < WEB_SEEN);
  const results = await Promise.all(rows.filter((r) => session || !onScreen(r.session)).map(async (r) => {
    const note = make(NOTES[r.lang] ? r.lang : 'ka', 0);
    if (!note) return 'skipped';
    const result = await webPush.send(r, { title: note.title, body: note.body, chat: note.chat }, note.ttl ? parseInt(note.ttl, 10) : undefined);
    if (result === 'gone') q('DELETE FROM web_push WHERE endpoint = ?').run(r.endpoint);
    return result;
  }));
  return results.filter((r) => r === 'ok').length;
}
async function notify(from, to, msg, urgent = false) {
  // Nubo-ს არხებში ტელეფონის შეტყობინება არ მიდის: ხალხი ბევრია.
  if (to.room && q('SELECT official FROM rooms WHERE id = ?').get(to.room.id)?.official) return;
  const kind = msg.photo ? 0 : msg.voice ? 1 : msg.round ? 6 : msg.lat !== null ? 7 : msg.file ? (msg.file.endsWith('.bin') ? 5 : 4) : 2;
  const chat = to.room ? `g${to.room.id}` : String(from.id);
  for (const userId of audience(msg)) {
    // დადუმებული და დაარქივებული ჩატი ტელეფონს არ აწუხებს; SOS მაინც მიდის.
    if (userId === from.id || (!urgent && (extras.isMuted(userId, chat) || extras.isArchived(userId, chat)))) continue;
    await deliver(userId, (lang, level) => {
      const what = NOTES[lang][kind];
      const note = { title: to.room ? to.room.name : from.name, body: to.room ? `${from.name}: ${what}` : what, chat };
      if (!level) return note;
      const [reply, read, mute, hint, failed] = BUTTONS[lang];
      return { ...note, app: { id: String(msg.id), sender: from.name, generic: what, reply, read, mute, hint, failed } };
    });
  }
}

// ზარის ეკრანის მონაცემები (level 2): აპი თვითონ რეკავს.
function callNote(lang, from, callId, video) {
  const [answer, decline, voiceCall, videoCall] = CALLS[lang];
  const body = video ? videoCall : voiceCall;
  return { title: from.name, body, chat: String(from.id), ttl: '45s',
    app: { type: 'call', call: String(callId), video: video ? '1' : '0', answer, decline } };
}
// შემომავალი ზარის შეტყობინება ტელეფონზე (თუ Firebase ჩართულია).
async function ring(from, userId, callId, video) {
  if (extras.isArchived(userId, String(from.id))) return;
  await deliver(userId, (lang, level) => (level === 2 ? callNote(lang, from, callId, video)
    : { title: from.name, body: NOTES[lang][3], chat: String(from.id), ttl: '45s' }));
}
// ზარი დასრულდა ან სხვაგან უპასუხეს: ტელეფონმა რეკვა უნდა შეწყვიტოს.
async function ringEnd(from, userId, callId, reason) {
  if (extras.isArchived(userId, String(from.id))) return;
  const missed = reason === 'cancelled' || reason === 'missed' || reason === 'lost';
  await deliver(userId, (lang, level) => (level < 2 ? null
    : { title: from.name, body: CALLS[lang][4], chat: String(from.id), app: { type: 'call-end', call: String(callId), missed: missed ? '1' : '0' } }));
}

// ჯგუფური ზარი დაიწყო: ჩვეულებრივი შეტყობინება, რომელზე შეხებაც ჯგუფს ხსნის.
const GROUP_CALL = { ka: 'ჯგუფური ზარი დაიწყო', en: 'Group call started', ru: 'Начался групповой звонок', de: 'Gruppenanruf gestartet' };
async function groupRing(from, r, ids, video) {
  const chat = `g${r.id}`;
  for (const userId of ids) {
    if (extras.isMuted(userId, chat) || extras.isArchived(userId, chat)) continue;
    await deliver(userId, (lang, level) => {
      const note = { title: r.name, body: `${video ? '📹' : '📞'} ${from.name}: ${GROUP_CALL[lang]}`, chat };
      return level ? { ...note, app: { type: 'gcall' } } : note;
    });
  }
}

// ნარდი: მოწინააღმდეგე დაფასთან თუ არ ზის, ტელეფონზე მიუვა. შეხებაზე პირადი ჩატი იხსნება, სადაც მოწვევაა.
const NARDI = {
  ka: { join: 'ნარდის მაგიდასთან დაჯდა', turn: 'ნარდში შენი სვლაა', over: 'ნარდის პარტია დამთავრდა', again: 'ნარდის კიდევ ერთი პარტია უნდა' },
  en: { join: 'joined your backgammon table', turn: 'Your turn in backgammon', over: 'The backgammon game is over', again: 'wants another game of backgammon' },
  ru: { join: 'садится за нарды', turn: 'Ваш ход в нардах', over: 'Партия в нарды окончена', again: 'хочет ещё партию в нарды' },
  de: { join: 'sitzt am Backgammon-Tisch', turn: 'Du bist beim Backgammon dran', over: 'Die Backgammon-Partie ist vorbei', again: 'will noch eine Partie Backgammon' },
};
async function nardiNote(from, userId, kind) {
  const chat = String(from.id);
  if (extras.isMuted(userId, chat) || extras.isArchived(userId, chat)) return;
  await deliver(userId, (lang) => ({ title: from.name, body: `🎲 ${NARDI[lang][kind]}`, chat }));
}

// ---- ფაილები ----
const MIME = { jpg: 'image/jpeg', png: 'image/png', webm: 'audio/webm', ogg: 'audio/ogg', m4a: 'audio/mp4' };
const startsWith = (data, hex, at = 0) => data.subarray(at, at + hex.length / 2).equals(Buffer.from(hex, 'hex'));
const imageType = (d) => (startsWith(d, 'ffd8ff') ? 'jpg' : startsWith(d, '89504e470d0a1a0a') ? 'png' : null);
const audioType = (d) => (startsWith(d, '1a45dfa3') ? 'webm' : startsWith(d, '4f676753') ? 'ogg' : startsWith(d, '66747970', 4) ? 'm4a' : null);
function saveFile(data, ext) {
  const name = `${crypto.randomBytes(16).toString('hex')}.${ext}`;
  fs.writeFileSync(path.join(PHOTOS, name), data);
  return name;
}
const removeFile = (name) => { if (name) fs.rm(path.join(PHOTOS, name), { force: true }, () => {}); };
// Range საჭიროა, რომ iPhone-მა ხმოვანი დაუკრას (და ვიდეო გადახვიო).
function sendFile(req, res, file, extra = {}) {
  let size;
  try { size = fs.statSync(file).size; } catch { throw new Fail(404, 'ვერ მოიძებნა'); }
  const headers = { 'Content-Type': MIME[path.extname(file).slice(1)], 'Cache-Control': 'private, max-age=31536000', 'Accept-Ranges': 'bytes', ...extra };
  const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
  let start = 0;
  let end = size - 1;
  if (range && (range[1] || range[2])) {
    if (range[1]) { start = Number(range[1]); if (range[2]) end = Math.min(end, Number(range[2])); }
    else start = Math.max(0, size - Number(range[2]));
    if (start > end) { res.writeHead(416, { 'Content-Range': `bytes */${size}` }); return res.end(); }
    res.writeHead(206, { ...headers, 'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': end - start + 1 });
  } else res.writeHead(200, { ...headers, 'Content-Length': size });
  // pipeline ხურავს ფაილს მაშინაც, როცა გადმოწერა შუაში გაწყდება (pipe ღიად ტოვებდა).
  return pipeline(fs.createReadStream(file, { start, end }), res, () => {});
}

// წერილის წაშლა ყველასთვის (ავტორი, სივრცის მოდერატორი ან ადმინი).
function wipeMessage(msg, by = msg.sender) {
  // file_size რჩება: დღიური ლიმიტი წაშლით არ უნდა განულდეს.
  q("UPDATE messages SET body = '', photo = NULL, voice = NULL, dur = NULL, file = NULL, file_name = NULL, reply_to = NULL, forwarded = NULL, round = NULL, lat = NULL, lng = NULL, deleted = ?, deleted_by = ? WHERE id = ?").run(Date.now(), by, msg.id);
  q('DELETE FROM reactions WHERE message_id = ?').run(msg.id);
  spaces.wiped(msg);
  removeFile(msg.photo);
  removeFile(msg.voice);
  extras.removeAttachment(msg.file);
  broadcast('update', getMessage(msg.id));
}

// ---- ჯგუფები ----
function addMember(roomId, userId, history = false) {
  const last = q('SELECT COALESCE(MAX(id), 0) AS id FROM messages').get().id;
  q('INSERT OR IGNORE INTO members(room_id, user_id, added, since_id, last_read) VALUES(?,?,?,?,?)').run(roomId, userId, Date.now(), history ? 0 : last, last);
}
// ოთახი წერილებთან, ფაილებთან და ყველა ჩანაწერთან ერთად.
function destroyRoom(id) {
  spaces.destroyed(id);
  vanish.destroyed(id);
  for (const userId of memberIds(id)) groupCalls.cut(userId, id);
  for (const m of q('SELECT photo, voice, file FROM messages WHERE group_id = ?').all(id)) { removeFile(m.photo); removeFile(m.voice); extras.removeAttachment(m.file); }
  q('DELETE FROM messages WHERE group_id = ?').run(id);
  for (const table of ['members', 'bans']) q(`DELETE FROM ${table} WHERE room_id = ?`).run(id);
  q('DELETE FROM rooms WHERE id = ?').run(id);
  extras.prune();
}
function removeMember(r, userId) {
  q('DELETE FROM members WHERE room_id = ? AND user_id = ?').run(r.id, userId);
  groupCalls.cut(userId, r.id);
  q('DELETE FROM space_mods WHERE room_id = ? AND user_id = ?').run(r.id, userId);
  if (q('SELECT official FROM rooms WHERE id = ?').get(r.id)?.official) return; // Nubo-ს არხი რჩება
  // შემქმნელის წასვლისას სივრცე ჯერ მოდერატორს გადაეცემა.
  const next = q(`SELECT user_id FROM members WHERE room_id = ?1 ORDER BY
    user_id IN (SELECT user_id FROM space_mods WHERE room_id = ?1) DESC, added, rowid LIMIT 1`).get(r.id);
  if (!next) return destroyRoom(r.id);
  if (r.owner === userId) {
    q('UPDATE rooms SET owner = ? WHERE id = ?').run(next.user_id, r.id);
    q('DELETE FROM space_mods WHERE room_id = ? AND user_id = ?').run(r.id, next.user_id);
  }
  extras.prune();
}
const groupChanged = (roomId, ids) => ids.forEach((id) => push(id, 'group', { id: roomId }));

// ჩატების სია: პირადი და ჯგუფური, ბოლო წერილის ან ზარის მიხედვით.
function chatList(me) {
  const direct = q(`
    WITH mine AS (
      SELECT CASE WHEN sender = ?1 THEN recipient ELSE sender END AS peer, MAX(id) AS last
      FROM messages WHERE group_id IS NULL AND (sender = ?1 OR recipient = ?1) GROUP BY peer)
    SELECT u.id, u.username, u.name, u.avatar, m.id AS last, m.body, m.photo, m.voice, m.dur, m.file, m.file_name, m.round, m.lat, m.deleted, m.created, m.sender,
      (SELECT COUNT(*) FROM messages x WHERE x.sender = u.id AND x.recipient = ?1 AND x.group_id IS NULL
        AND x.read_at IS NULL AND x.deleted IS NULL) AS unread
    FROM mine JOIN users u ON u.id = mine.peer JOIN messages m ON m.id = mine.last`).all(me.id);
  const groups = q(`
    SELECT r.id, r.name, r.space, r.cover, 1 AS grp, COALESCE(m.id, 0) AS last, m.body, m.photo, m.voice, m.dur, m.file, m.file_name, m.round, m.lat, m.deleted,
      COALESCE(m.created, mb.added) AS created, m.sender, u.name AS sender_name,
      (SELECT COUNT(*) FROM messages x WHERE x.group_id = r.id AND x.id > mb.last_read AND x.sender != ?1 AND x.deleted IS NULL
        AND x.sender NOT IN (SELECT blocked_id FROM blocks WHERE user_id = ?1)) AS unread
    FROM members mb JOIN rooms r ON r.id = mb.room_id
      LEFT JOIN messages m ON m.id = (SELECT MAX(id) FROM messages WHERE group_id = r.id AND id > mb.since_id
        AND sender NOT IN (SELECT blocked_id FROM blocks WHERE user_id = ?1))
      LEFT JOIN users u ON u.id = m.sender
    WHERE mb.user_id = ?1 AND r.official IS NULL`).all(me.id);
  // ჯგუფის ხატულისთვის ორი წევრის სახე
  const faces = q(`SELECT u.id, u.name, u.avatar FROM members x JOIN users u ON u.id = x.user_id
    WHERE x.room_id = ? AND x.user_id != ? ORDER BY x.added, x.rowid LIMIT 2`);
  for (const g of groups) g.faces = faces.all(g.id, me.id);
  for (const c of [...direct, ...groups]) {
    if (c.last && !c.deleted && hiddenAt(c.last, me.id)) Object.assign(c, { deleted: 1, body: '', photo: null, voice: null, file: null, file_name: null, round: null, lat: null });
  }
  const mine = extras.prefs(me.id);
  // ბოლო ზარიც „საუბარია“: ჩატს სიის თავში სწევს.
  const lastCall = q('SELECT video, created, callee, answered FROM calls WHERE (caller = ?1 AND callee = ?2) OR (caller = ?2 AND callee = ?1) ORDER BY id DESC LIMIT 1');
  for (const c of direct) {
    c.online = !!extras.status(c.id, me.id)?.online;
    const call = lastCall.get(me.id, c.id);
    if (call && call.created > c.created) {
      c.created = call.created;
      c.call = { video: !!call.video, missed: !call.answered && call.callee === me.id };
    }
  }
  const chats = [...direct, ...groups];
  for (const c of chats) {
    const p = mine.get(c.grp ? `g${c.id}` : String(c.id));
    c.pinned = !!p?.pinned;
    c.muted = !!p?.muted;
    c.mutedUntil = p?.muted_until || null;
    c.archived = !!p?.archived;
  }
  chats.sort((a, b) => b.pinned - a.pinned || b.created - a.created || b.last - a.last);
  return chats;
}

// ---- API ----
async function api(req, res, url) {
  const route = `${req.method} ${url.pathname}`;
  if (route === 'GET /api/health') return send(res, 200, { ok: true, push: !!fcm.clientConfig(), version: 2 });
  // სხვა საიტიდან მოთხოვნის გაგზავნა ამ სათაურის გარეშე ვერ მოხერხდება (CSRF).
  if (req.method !== 'GET' && req.headers['x-nubo'] !== '1') throw new Fail(403, 'აკრძალულია');
  const ip = clientIp(req);

  if (route === 'POST /api/register') {
    const b = await readJson(req);
    const username = String(b.username || '').trim().toLowerCase();
    const name = String(b.name || '').trim();
    const password = String(b.password || '');
    if (!/^[a-z0-9_]{3,24}$/.test(username)) throw new Fail(400, 'მომხმარებლის სახელი: 3–24 ლათინური ასო, ციფრი ან _');
    if (!name || name.length > 40) throw new Fail(400, 'ჩაწერე სახელი (მაქს. 40 სიმბოლო)');
    validPassword(password);
    limit(`reg:${ip}`, 10, 3600000);
    const salt = crypto.randomBytes(16);
    const hash = await scrypt(password, salt, 64);
    const code = newCode();
    let id;
    try {
      id = Number(q('INSERT INTO users(username, name, salt, hash, created, recovery) VALUES(?,?,?,?,?,?)').run(username, name, salt, hash, Date.now(), codeHash(code)).lastInsertRowid);
    } catch (e) {
      if (/UNIQUE/.test(e.message)) throw new Fail(409, 'ეს სახელი დაკავებულია');
      throw e;
    }
    return startSession(req, res, { id, username, name, avatar: null, hasCode: 1 }, { code });
  }

  if (route === 'POST /api/login') {
    const b = await readJson(req);
    const username = String(b.username || '').trim().toLowerCase();
    limit(`login:${ip}`, 20, 600000);
    limit(`login:${ip}:${username}`, 8, 600000);
    // ბევრი IP-დან გამოცნობა: ერთ ანგარიშზე საათში 50 წარუმატებელი ცდა.
    const wrong = hits.get(`wrong:${username}`);
    if (wrong && wrong.reset > Date.now() && wrong.n >= 50) throw new Fail(429, 'ძალიან ბევრი მცდელობაა. ცოტა ხანში სცადე.');
    const u = q('SELECT * FROM users WHERE username = ?').get(username);
    const hash = await scrypt(String(b.password || '').slice(0, 100), u ? u.salt : 'nubo', 64);
    if (!u || !crypto.timingSafeEqual(hash, u.hash)) {
      limit(`wrong:${username}`, Infinity, 3600000);
      throw new Fail(401, 'სახელი ან პაროლი არასწორია');
    }
    if (u.banned) throw new Fail(403, 'ანგარიში დაბლოკილია');
    return startSession(req, res, { id: u.id, username: u.username, name: u.name, avatar: u.avatar, hasCode: u.recovery ? 1 : 0, admin: u.admin ? 1 : 0 });
  }

  // პაროლის აღდგენა კოდით. კოდი ერთჯერადია: გამოყენების მერე ახალი გაიცემა და ყველა მოწყობილობა გამოდის.
  if (route === 'POST /api/recover') {
    const b = await readJson(req);
    const username = String(b.username || '').trim().toLowerCase();
    const password = String(b.password || '');
    validPassword(password);
    limit(`recover:${ip}`, 10, 600000);
    limit(`recover:${ip}:${username}`, 5, 3600000);
    const u = q('SELECT * FROM users WHERE username = ?').get(username);
    const given = codeHash(b.code || '');
    if (!u?.recovery || !crypto.timingSafeEqual(Buffer.from(given), Buffer.from(u.recovery))) throw new Fail(401, 'სახელი ან კოდი არასწორია');
    if (u.banned) throw new Fail(403, 'ანგარიში დაბლოკილია');
    const salt = crypto.randomBytes(16);
    const hash = await scrypt(password, salt, 64);
    const code = newCode();
    const r = q('UPDATE users SET salt = ?, hash = ?, recovery = ? WHERE id = ? AND recovery = ?').run(salt, hash, codeHash(code), u.id, u.recovery);
    if (!r.changes) throw new Fail(401, 'სახელი ან კოდი არასწორია');
    q('DELETE FROM sessions WHERE user_id = ?').run(u.id);
    q('DELETE FROM push_tokens WHERE user_id = ?').run(u.id);
    for (const s of streams.get(u.id) || []) s.res.end();
    return startSession(req, res, { id: u.id, username: u.username, name: u.name, avatar: u.avatar, hasCode: 1, admin: u.admin ? 1 : 0 }, { code });
  }

  if (route === 'GET /api/design') return send(res, 200, panel.design()); // შესვლის გარეშეც ჩანს

  const me = currentUser(req);
  if (!me) throw new Fail(401, 'საჭიროა შესვლა');

  if (route === 'POST /api/logout') {
    places.stop(me.id); // გასვლისას მდებარეობის გაზიარება ჩერდება
    const t = sha(cookieToken(req));
    q('DELETE FROM sessions WHERE token = ?').run(t);
    q('DELETE FROM push_tokens WHERE session = ?').run(t);
    direct.close(direct.PREFIX + t.slice(0, 40));
    for (const s of streams.get(me.id) || []) if (s.token === t) s.res.end();
    return send(res, 200, {}, { 'Set-Cookie': cookie(req, '', 0) });
  }
  if (route === 'GET /api/me') {
    const mine = q('SELECT hide_status, closed FROM users WHERE id = ?').get(me.id);
    return send(res, 200, { user: me, showStatus: !mine.hide_status, closed: !!mine.closed });
  }
  if (route === 'POST /api/recovery-code') { // ახალი კოდი პროფილიდან: საჭიროა მიმდინარე პაროლი
    const b = await readJson(req);
    limit(`code:${me.id}`, 8, 600000);
    const u = q('SELECT salt, hash FROM users WHERE id = ?').get(me.id);
    const hash = await scrypt(String(b.password || '').slice(0, 100), u.salt, 64);
    if (!crypto.timingSafeEqual(hash, u.hash)) throw new Fail(403, 'პაროლი არასწორია');
    const code = newCode();
    q('UPDATE users SET recovery = ? WHERE id = ?').run(codeHash(code), me.id);
    return send(res, 200, { code });
  }
  if (route === 'GET /api/push-config') return send(res, 200, { config: fcm.clientConfig() });
  if (route === 'GET /api/webpush/key') return send(res, 200, { key: webPush.publicKey });
  if (route === 'POST /api/webpush') {
    const b = await readJson(req);
    limit(`webpush:${me.id}`, 60, 600000);
    const endpoint = String(b.endpoint || '');
    const key = String(b.keys?.p256dh || '');
    const auth = String(b.keys?.auth || '');
    const valid = endpoint.length <= 2000 && webPush.allowed(endpoint) && /^[A-Za-z0-9_-]{87}=?$/.test(key) && /^[A-Za-z0-9_-]{22}(==)?$/.test(auth);
    let point = false;
    try { if (valid) { const ecdh = crypto.createECDH('prime256v1'); ecdh.generateKeys(); ecdh.computeSecret(Buffer.from(key, 'base64url')); point = true; } } catch { /* არასწორი გასაღები */ }
    if (!point) throw new Fail(400, 'არასწორი მოთხოვნა');
    q('INSERT OR REPLACE INTO web_push(endpoint, user_id, session, p256dh, auth, lang, created) VALUES(?,?,?,?,?,?,?)')
      .run(endpoint, me.id, sha(cookieToken(req)), key, auth, Object.hasOwn(NOTES, b.lang) ? b.lang : 'ka', Date.now());
    q(`DELETE FROM web_push WHERE user_id = ?1 AND endpoint NOT IN
       (SELECT endpoint FROM web_push WHERE user_id = ?1 ORDER BY created DESC, rowid DESC LIMIT 10)`).run(me.id);
    return send(res, 200, {});
  }
  if (route === 'POST /api/webpush/off') {
    const b = await readJson(req);
    q('DELETE FROM web_push WHERE endpoint = ? AND user_id = ?').run(String(b.endpoint || ''), me.id);
    return send(res, 200, {});
  }
  // შეტყობინებების შემოწმება: რა აკლია და რას პასუხობს Google.
  if (route === 'GET /api/push/status') {
    const mine = q('SELECT actions FROM push_tokens WHERE user_id = ? AND session = ? ORDER BY created DESC LIMIT 1').get(me.id, sha(cookieToken(req)));
    return send(res, 200, { configured: !!fcm.clientConfig(), registered: !!mine, level: mine?.actions || 0, error: fcm.lastError()?.text || null });
  }
  // Google-ის გარეშე: აპი ამ ნაკადს ღიად ტოვებს და შეტყობინებებს აქედან იღებს.
  if (route === 'POST /api/push/direct') {
    const b = await readJson(req);
    limit(`pushdirect:${me.id}`, 30, 600000);
    const session = sha(cookieToken(req));
    q('INSERT OR REPLACE INTO push_tokens(token, user_id, session, created, lang, actions) VALUES(?,?,?,?,?,2)')
      .run(direct.PREFIX + session.slice(0, 40), me.id, session, Date.now(), Object.hasOwn(NOTES, b.lang) ? b.lang : 'ka');
    return send(res, 200, {});
  }
  if (route === 'GET /api/push/stream') {
    const token = direct.PREFIX + sha(cookieToken(req)).slice(0, 40);
    // Google-ის მისამართი უკვე გვაქვს ან აპი გამოსულია — კავშირი აღარ სჭირდება.
    if (!q('SELECT 1 FROM push_tokens WHERE token = ? AND user_id = ?').get(token, me.id)) throw new Fail(410, 'არ მოიძებნა');
    const last = Number(new URL(req.url, 'http://x').searchParams.get('last')) || 0;
    return direct.listen(token, req, res, last, () => q('UPDATE push_tokens SET seen = ? WHERE token = ?').run(Date.now(), token));
  }
  // აპი გვატყობინებს ტელეფონის მდგომარეობას, რომ „./admin.sh push“-მა მიზეზი თქვას.
  if (route === 'POST /api/push/report') {
    const b = await readJson(req);
    limit(`pushreport:${me.id}`, 30, 600000);
    const s = b.status && typeof b.status === 'object' ? b.status : null;
    const data = { app: Number(b.app) || 0, status: s && {
      ...Object.fromEntries(['notify', 'messages', 'calls', 'battery', 'fullscreen', 'media', 'direct'].map((k) => [k, !!s[k]])),
      maker: String(s.maker || '').slice(0, 40), error: s.error ? String(s.error).slice(0, 300) : null } };
    q('INSERT OR REPLACE INTO push_reports(user_id, data, at) VALUES(?,?,?)').run(me.id, JSON.stringify(data), Date.now());
    return send(res, 200, {});
  }
  if (route === 'POST /api/push/test') {
    const b = await readJson(req);
    limit(`pushtest:${me.id}`, 12, 600000);
    const session = sha(cookieToken(req));
    const make = (l, level) => {
      if (b.call) return level === 2 ? callNote(l, { id: me.id, name: 'Nubo' }, 0, false) : null;
      const note = { title: 'Nubo', body: NOTES[l][2], chat: String(me.id) };
      if (!level) return note;
      const [reply, read, mute, hint, failed] = BUTTONS[l];
      return { ...note, app: { id: '0', test: '1', sender: 'Nubo', generic: NOTES[l][2], reply, read, mute, hint, failed } };
    };
    const run = () => deliver(me.id, make, session).catch((e) => { console.error('შეტყობინება ვერ გაიგზავნა:', e.message); return 0; });
    if (b.later) { setTimeout(run, 10000).unref(); return send(res, 200, { later: true }); }
    const sent = await run();
    return send(res, 200, { sent, error: sent ? null : webPush.lastError()?.text || fcm.lastError()?.text || null });
  }
  if (route === 'POST /api/push-token') {
    const b = await readJson(req);
    const token = String(b.token || '');
    if (!/^[A-Za-z0-9_:-]{20,4096}$/.test(token) || direct.is(token)) throw new Fail(400, 'არასწორი მოთხოვნა');
    limit(`push:${me.id}`, 30, 600000);
    // Google-მა მისამართი მისცა: პირდაპირი კავშირი აღარ სჭირდება (თორემ ორჯერ მოუვა).
    const own = direct.PREFIX + sha(cookieToken(req)).slice(0, 40);
    q('DELETE FROM push_tokens WHERE token = ?').run(own);
    direct.close(own);
    q('INSERT OR REPLACE INTO push_tokens(token, user_id, session, created, lang, actions) VALUES(?,?,?,?,?,?)')
      .run(token, me.id, sha(cookieToken(req)), Date.now(), Object.hasOwn(NOTES, b.lang) ? b.lang : 'ka', [1, 2].includes(Number(b.actions)) ? Number(b.actions) : null);
    q(`DELETE FROM push_tokens WHERE user_id = ?1 AND token NOT IN
       (SELECT token FROM push_tokens WHERE user_id = ?1 ORDER BY created DESC, rowid DESC LIMIT 10)`).run(me.id);
    return send(res, 200, {});
  }

  if (route === 'GET /api/users') {
    const term = String(url.searchParams.get('q') || '').trim().toLowerCase().replace(/^@/, '');
    if (!/^[a-z0-9_]{2,24}$/.test(term)) return send(res, 200, { users: [] });
    limit(`find:${me.id}`, 60, 60000);
    // ზუსტი სახელი პირველია, რომ ლიმიტმა არ მოაჭრას.
    const users = q(`SELECT id, username, name, avatar, closed FROM users WHERE username LIKE ?1 ESCAPE '\\' AND id != ?2 AND deleted IS NULL AND banned IS NULL
      AND id NOT IN (SELECT user_id FROM blocks WHERE blocked_id = ?2) ORDER BY username = ?3 DESC, username LIMIT 60`)
      .all(term.replace(/_/g, '\\_') + '%', me.id, term);
    return send(res, 200, { users: discover(me, users, term).slice(0, 20) });
  }
  if (route === 'GET /api/user') {
    const user = peer(Number(url.searchParams.get('id')), me.id);
    return send(res, 200, { user, blocked: safety.hasBlocked(me.id, user.id), status: extras.status(user.id, me.id), muted: extras.isMuted(me.id, String(user.id)) });
  }

  if (route === 'GET /api/chats') return send(res, 200, { chats: chatList(me) });
  if (route === 'GET /api/app') return send(res, 200, { app: await release.latest() });

  // ნავიგაციის მრიცხველები: რა არის ჯერ სანახავი.
  if (route === 'GET /api/badges') {
    const muted = extras.prefs(me.id);
    const admin = !!q('SELECT 1 FROM users WHERE id = ? AND admin IS NOT NULL').get(me.id);
    return send(res, 200, {
      chats: chatList(me).reduce((sum, c) => sum + (c.muted || c.archived ? 0 : c.unread), 0),
      calls: calls.unseen(me.id),
      spaces: nubo.unread(me, (id) => !!muted.get(`g${id}`)?.muted),
      map: places.unseen(me.id),
      profile: admin ? q(`SELECT (SELECT COUNT(*) FROM reports WHERE done IS NULL) + (SELECT COUNT(*) FROM video_reports WHERE done IS NULL)
        + (SELECT COUNT(*) FROM space_reports WHERE done IS NULL) AS n`).get().n + alerts.problems().length : 0,
    });
  }

  if (route === 'GET /api/messages') {
    const to = target(me, url.searchParams.get('with'), url.searchParams.get('group'));
    const before = Number(url.searchParams.get('before')) || Number.MAX_SAFE_INTEGER;
    const rows = to.room
      ? q(`${MSG} WHERE m.group_id = ?1 AND m.id > ?2 AND m.id < ?3 AND m.sender NOT IN (SELECT blocked_id FROM blocks WHERE user_id = ?4)
           ORDER BY m.id DESC LIMIT 50`).all(to.room.id, to.room.since_id, before, me.id)
      : q(`${MSG} WHERE m.group_id IS NULL AND ((m.sender = ?1 AND m.recipient = ?2) OR (m.sender = ?2 AND m.recipient = ?1))
           AND m.id < ?3 ORDER BY m.id DESC LIMIT 50`).all(me.id, to.user.id, before);
    return send(res, 200, { messages: rows.reverse().map((m) => view(m, me.id)), more: rows.length === 50 });
  }

  if (route === 'POST /api/messages') {
    const b = await readJson(req);
    const to = target(me, b.to, b.group);
    if (to.user) safety.allow(me.id, to.user.id);
    limit(`msg:${me.id}`, 30, 10000);
    if (b.location) { // მდებარეობის გაგზავნა
      const { lat, lng } = b.location;
      if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) throw new Fail(400, 'არასწორი მოთხოვნა');
      return send(res, 200, { message: saveMessage(me, to, { lat, lng, reply: b.reply }) });
    }
    const body = String(b.body || '').trim();
    if (!body || body.length > 4000) throw new Fail(400, 'შეტყობინება ცარიელია ან ძალიან გრძელია');
    return send(res, 200, { message: saveMessage(me, to, { body, reply: b.reply }) });
  }

  if (route === 'POST /api/messages/edit' || route === 'POST /api/messages/delete') {
    const b = await readJson(req);
    const msg = Number.isSafeInteger(Number(b.id)) && getMessage(Number(b.id));
    if (!msg || msg.deleted) throw new Fail(404, 'შეტყობინება ვერ მოიძებნა');
    const r = msg.group_id ? room(msg.group_id, me.id) : null;
    // „მხოლოდ ჩემთან“: ნებისმიერი წერილი, რომელსაც ვხედავ.
    if (route.endsWith('/delete') && b.scope === 'me') {
      if (r ? msg.id <= r.since_id : ![msg.sender, msg.recipient].includes(me.id)) throw new Fail(404, 'შეტყობინება ვერ მოიძებნა');
      limit(`change:${me.id}`, 30, 10000);
      q('INSERT OR IGNORE INTO hidden_messages(user_id, message_id, created) VALUES(?,?,?)').run(me.id, msg.id, Date.now());
      const mine = view(msg, me.id);
      push(me.id, 'update', mine); // ჩემი სხვა მოწყობილობები
      return send(res, 200, { message: mine });
    }
    // მოდერატორი, შემქმნელი და ადმინი შლიან მხოლოდ მათზე დაბალი დონის ადამიანის წერილს.
    const level = r?.space ? spaces.rank(r, me.id) : 0;
    const moderator = route.endsWith('/delete') && level >= spaces.MOD && level > spaces.rank(r, msg.sender) && msg.id > r.since_id;
    if (msg.sender !== me.id && !moderator) throw new Fail(404, 'შეტყობინება ვერ მოიძებნა');
    limit(`change:${me.id}`, 30, 10000);
    if (route.endsWith('/edit')) {
      if (!msg.group_id) safety.allow(me.id, msg.recipient);
      const body = String(b.body || '').trim();
      if (msg.photo || msg.voice || msg.round || msg.lat !== null || spaces.isPoll(msg.id)) throw new Fail(400, 'მხოლოდ ტექსტის რედაქტირება შეიძლება');
      if (!body || body.length > 4000) throw new Fail(400, 'შეტყობინება ცარიელია ან ძალიან გრძელია');
      if (body !== msg.body) q('UPDATE messages SET body = ?, edited = ? WHERE id = ?').run(body, Date.now(), msg.id);
    } else {
      wipeMessage(msg, me.id);
      return send(res, 200, { message: view(getMessage(msg.id), me.id) });
    }
    const changed = getMessage(msg.id);
    broadcast('update', changed);
    return send(res, 200, { message: view(changed, me.id) });
  }

  if (route === 'POST /api/read') {
    const b = await readJson(req);
    const to = target(me, b.with, b.group);
    if (to.room) {
      const r = q(`UPDATE members SET last_read = (SELECT COALESCE(MAX(id), 0) FROM messages WHERE group_id = ?1)
        WHERE room_id = ?1 AND user_id = ?2 AND last_read < (SELECT COALESCE(MAX(id), 0) FROM messages WHERE group_id = ?1)`).run(to.room.id, me.id);
      if (r.changes) push(me.id, 'read', { by: me.id, group: to.room.id });
    } else {
      const r = q('UPDATE messages SET read_at = ? WHERE sender = ? AND recipient = ? AND group_id IS NULL AND read_at IS NULL')
        .run(Date.now(), to.user.id, me.id);
      if (r.changes) { push(to.user.id, 'read', { by: me.id }); push(me.id, 'read', { by: me.id }); }
    }
    return send(res, 200, {});
  }

  if (route === 'POST /api/photos') {
    const to = target(me, url.searchParams.get('to'), url.searchParams.get('group'));
    if (to.user) safety.allow(me.id, to.user.id);
    limit(`photo:${me.id}`, 100, 600000);
    const data = await readBody(req, 3 * 1024 * 1024);
    const ext = imageType(data);
    if (!ext) throw new Fail(400, 'მხოლოდ JPG ან PNG ფოტო');
    quota.check(me, data.length);
    return send(res, 200, { message: saveMessage(me, to, { photo: saveFile(data, ext), reply: url.searchParams.get('reply') }) });
  }

  if (route === 'POST /api/voice') {
    const to = target(me, url.searchParams.get('to'), url.searchParams.get('group'));
    if (to.user) safety.allow(me.id, to.user.id);
    limit(`voice:${me.id}`, 30, 600000);
    const data = await readBody(req, 32 * 1024 * 1024); // ერთ საათზე მეტი ხმოვანი
    const ext = audioType(data);
    if (!ext) throw new Fail(400, 'ხმოვანის ფორმატი ვერ ვიცანი');
    quota.check(me, data.length);
    const dur = Math.min(VOICE_MAX_SEC, Math.max(1, Math.round(Number(url.searchParams.get('dur')) || 1)));
    return send(res, 200, { message: saveMessage(me, to, { voice: saveFile(data, ext), dur, reply: url.searchParams.get('reply') }) });
  }

  const media = req.method === 'GET' && /^\/api\/(photos|voice)\/([a-f0-9]{32}\.(jpg|png|webm|ogg|m4a))$/.exec(url.pathname);
  if (media) {
    const column = media[1] === 'voice' ? 'voice' : 'photo';
    const visible = q(`SELECT 1 FROM messages m WHERE m.${column} = ?1 AND (
      (m.group_id IS NULL AND (m.sender = ?2 OR m.recipient = ?2)) OR
      EXISTS(SELECT 1 FROM members x WHERE x.room_id = m.group_id AND x.user_id = ?2 AND x.since_id < m.id))`).get(media[2], me.id);
    if (!visible) throw new Fail(404, 'ვერ მოიძებნა');
    return sendFile(req, res, path.join(PHOTOS, media[2]));
  }

  // ---- პროფილის ფოტო ----
  if (route === 'POST /api/avatar' || route === 'POST /api/avatar/remove') {
    limit(`avatar:${me.id}`, 10, 600000);
    let name = null;
    if (route === 'POST /api/avatar') {
      const data = await readBody(req, 1024 * 1024);
      const ext = imageType(data);
      if (!ext) throw new Fail(400, 'მხოლოდ JPG ან PNG ფოტო');
      name = saveFile(data, ext);
    }
    const old = q('SELECT avatar FROM users WHERE id = ?').get(me.id).avatar;
    q('UPDATE users SET avatar = ? WHERE id = ?').run(name, me.id);
    removeFile(old);
    return send(res, 200, { user: { ...me, avatar: name } });
  }
  const face = req.method === 'GET' && /^\/api\/avatars\/([a-f0-9]{32}\.(jpg|png))$/.exec(url.pathname);
  if (face) {
    if (!q('SELECT 1 FROM users WHERE avatar = ?').get(face[1])) throw new Fail(404, 'ვერ მოიძებნა');
    return sendFile(req, res, path.join(PHOTOS, face[1]));
  }

  // ---- ჯგუფები ----
  if (route === 'POST /api/groups') {
    const b = await readJson(req);
    const name = String(b.name || '').trim();
    if (!name || name.length > 40) throw new Fail(400, 'ჩაწერე ჯგუფის სახელი (მაქს. 40 სიმბოლო)');
    const ids = [...new Set((Array.isArray(b.members) ? b.members : []).map(Number))].filter((id) => id !== me.id);
    if (!ids.length || ids.length >= GROUP_MAX) throw new Fail(400, `აირჩიე 1-დან ${GROUP_MAX - 1}-მდე წევრი`);
    ids.forEach((id) => { peer(id, me.id); safety.allow(me.id, id); });
    limit(`group:${me.id}`, 10, 3600000);
    const id = Number(q('INSERT INTO rooms(name, owner, created) VALUES(?,?,?)').run(name, me.id, Date.now()).lastInsertRowid);
    [me.id, ...ids].forEach((u) => addMember(id, u));
    groupChanged(id, [me.id, ...ids]);
    return send(res, 200, { group: { id, name, owner: me.id } });
  }
  if (route === 'GET /api/group') {
    const r = room(Number(url.searchParams.get('id')), me.id);
    const members = q(`SELECT u.id, u.username, u.name, u.avatar FROM members m JOIN users u ON u.id = m.user_id
      WHERE m.room_id = ? ORDER BY m.added, m.rowid`).all(r.id);
    return send(res, 200, { group: { id: r.id, name: r.name, owner: r.owner, space: r.space, cover: r.cover, official: r.official, emoji: r.emoji }, members, muted: extras.isMuted(me.id, `g${r.id}`), ...(r.space ? spaces.info(r, me.id) : {}) });
  }
  if (route === 'POST /api/group/add') {
    const b = await readJson(req);
    const r = room(Number(b.group), me.id);
    if (r.owner !== me.id) throw new Fail(403, 'წევრის დამატება მხოლოდ ჯგუფის შემქმნელს შეუძლია');
    if (r.space) throw new Fail(400, 'სივრცეში თითოეული თვითონ შედის');
    const user = peer(Number(b.user), me.id);
    safety.allow(me.id, user.id);
    if (memberIds(r.id).length >= GROUP_MAX) throw new Fail(400, 'ჯგუფი სავსეა');
    limit(`member:${me.id}`, 60, 600000);
    addMember(r.id, user.id);
    groupChanged(r.id, memberIds(r.id));
    return send(res, 200, {});
  }
  if (route === 'POST /api/group/remove') {
    const b = await readJson(req);
    const r = room(Number(b.group), me.id);
    const userId = Number(b.user);
    if (r.space && userId !== me.id) { spaces.kick(r, me, userId); return send(res, 200, {}); }
    if (userId !== me.id && r.owner !== me.id) throw new Fail(403, 'წევრის წაშლა მხოლოდ ჯგუფის შემქმნელს შეუძლია');
    const ids = memberIds(r.id);
    if (!ids.includes(userId)) throw new Fail(404, 'მომხმარებელი ჯგუფში არ არის');
    removeMember(r, userId);
    groupChanged(r.id, ids);
    return send(res, 200, {});
  }


  if (route === 'GET /api/events') {
    const set = streams.get(me.id) || new Set();
    if (set.size >= 10) throw new Fail(429, 'ძალიან ბევრი კავშირი');
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', 'X-Accel-Buffering': 'no' });
    res.write('retry: 3000\n\n');
    const s = { res, token: sha(cookieToken(req)), id: crypto.randomBytes(8).toString('hex'), visible: true };
    streams.set(me.id, set.add(s));
    res.on('close', () => { set.delete(s); if (!set.size && streams.get(me.id) === set) streams.delete(me.id); calls.left(me.id); groupCalls.left(me.id); extras.presence(me.id); });
    res.write(`event: hello\ndata: ${JSON.stringify({ id: s.id })}\n\n`);
    extras.presence(me.id);
    calls.replay(me.id, s);
    return;
  }
  if (await calls.handle(route, req, res, url, me) !== false) return;
  if (await groupCalls.handle(route, req, res, url, me) !== false) return;
  if (await vanish.handle(route, req, res, url, me) !== false) return;
  if (await watch.handle(route, req, res, url, me) !== false) return;
  if (await nardi.handle(route, req, res, url, me) !== false) return;
  if (await places.handle(route, req, res, url, me) !== false) return;
  if (await assistant.handle(route, req, res, url, me) !== false) return;
  if (await safety.handle(route, req, res, url, me) !== false) return;
  if (await account.handle(route, req, res, url, me) !== false) return;
  if (await sos.handle(route, req, res, url, me) !== false) return;
  if (await nearby.handle(route, req, res, url, me) !== false) return;
  if (await spaces.handle(route, req, res, url, me) !== false) return;
  if (await nubo.handle(route, req, res, url, me) !== false) return;
  if (await extras.handle(route, req, res, url, me) !== false) return;
  if (await search.handle(route, req, res, url, me) !== false) return;
  if (await people.handle(route, req, res, url, me) !== false) return;
  if (await panel.handle(route, req, res, url, me) !== false) return;
  throw new Fail(404, 'ვერ მოიძებნა');
}

// დაბლოკვისას წყდება ზარი, მდებარეობის გაზიარება და SOS კავშირი.
const safety = safetyModule({ db, q, Fail, limit, push, send, readJson, peer, onBlock: (a, b) => {
  calls.cut(a, b);
  places.cut(a, b);
  q('DELETE FROM sos WHERE (user_id = ?1 AND contact_id = ?2) OR (user_id = ?2 AND contact_id = ?1)').run(a, b);
} });

const calls = callsModule({ db, q, Fail, limit, push, streams, send, readJson, peer, ring, ringEnd, safety,
  secretsDir: process.env.SECRETS_DIR || path.join(__dirname, '..', 'secrets'), turnHost: process.env.TURN_HOST,
  inGroup: (id) => groupCalls.inCall(id) });

const places = locationModule({ db, q, Fail, limit, push, send, readJson, peer, safety });

const quota = quotaModule({ q, Fail, data: DATA, limitGB: process.env.USER_QUOTA_GB });
const alerts = alertsModule({ q, data: DATA, deliver, freeLimitGB: process.env.DISK_ALERT_GB, everyMs: Number(process.env.ALERT_EVERY_MS) || 0 });

const extras = extrasModule({ db, q, Fail, limit, push, streams, send, readJson, data: DATA, safety, target, room, getMessage, memberIds, broadcast, saveMessage, view, sendFile, photos: PHOTOS, quota });

const spaces = spacesModule({ db, q, Fail, limit, push, send, readJson, readBody, safety, memberIds, addMember, removeMember, destroyRoom, groupChanged, getMessage, broadcast, saveMessage, saveFile, removeFile, imageType, sendFile, photos: PHOTOS });

const nubo = nuboModule({ db, q, Fail, limit, push, send, readJson, data: DATA, safety, receive: extras.receive, sendFile, addMember, memberIds, destroyRoom, groupChanged,
  readBody, imageType, saveFile, removeFile, photos: PHOTOS, quota });

const account = accountModule({ db, q, Fail, limit, push, streams, send, readJson, scrypt, removeFile, removeMember, groupChanged, memberIds, cookie, extras,
  onDelete: (userId) => { calls.cut(userId); groupCalls.cut(userId); watch.forget(userId); nardi.forget(userId); places.forget(userId); spaces.forget(userId); nubo.forget(userId); people.forget(userId); } });

const people = peopleModule({ db, q, Fail, limit, send, readJson, safety, extras, data: DATA, photos: PHOTOS, imageType, sendFile, quota, sight });
const vanish = vanishModule({ db, q, Fail, limit, push, send, readJson, safety, target, audience, spaces,
  drop: (m) => { removeFile(m.photo); removeFile(m.voice); extras.removeAttachment(m.file); }, prune: () => extras.prune(), everyMs: Number(process.env.VANISH_EVERY_MS) || 0 });
const groupCalls = groupCallModule({ q, Fail, limit, push, streams, send, readJson, room, memberIds, safety, iceServers: calls.iceServers,
  busy: calls.isBusy, notify: (from, r, ids, video) => { groupRing(from, r, ids, video).catch((e) => console.error('შეტყობინება ვერ გაიგზავნა:', e.message)); } });
const watch = watchModule({ q, Fail, limit, push, send, readJson, safety, film: nubo.watchable, endpoint: process.env.ARCHIVE_URL });
const nardi = nardiModule({ db, q, Fail, limit, push, send, readJson, safety, open: nubo.open,
  notify: (from, userId, kind) => { nardiNote(from, userId, kind).catch((e) => console.error('შეტყობინება ვერ გაიგზავნა:', e.message)); } });
const search = searchModule({ q, Fail, limit, send, chatList, spaces, nubo, discover });
const panel = panelModule({ db, q, Fail, limit, push, streams, send, readJson, scrypt, data: DATA, getMessage, wipeMessage,
  erase: account.erase, alerts: alerts.problems, onBan: (userId) => { calls.cut(userId); groupCalls.cut(userId); places.forget(userId); } });

const nearby = nearbyModule({ Fail, limit, send, endpoint: process.env.OVERPASS_URL });
const sos = sosModule({ db, q, Fail, limit, send, readJson, peer, safety, places, saveMessage });

const assistant = aiModule({ Fail, limit, send, readJson, url: process.env.AI_URL,
  secretsDir: process.env.SECRETS_DIR || path.join(__dirname, '..', 'secrets') });

// ---- სტატიკური ფაილები: მხოლოდ public საქაღალდის სია ----
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.webp': 'image/webp', '.webmanifest': 'application/manifest+json' };
const files = new Map(fs.readdirSync(PUBLIC).filter((f) => TYPES[path.extname(f)])
  .map((f) => [`/${f}`, { type: TYPES[path.extname(f)], data: fs.readFileSync(path.join(PUBLIC, f)) }]));
files.set('/', files.get('/index.html'));

const server = http.createServer(async (req, res) => {
  res.on('error', () => {}); // გაწყვეტილი კავშირი სერვერს არ უნდა აჩერებდეს
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Strict-Transport-Security', 'max-age=31536000'); // მხოლოდ HTTPS
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('Content-Security-Policy', "default-src 'self'; connect-src 'self' https://tiles.openfreemap.org; img-src 'self' data: blob: https://i.ytimg.com https://archive.org https://*.archive.org; media-src 'self' blob: https://archive.org https://*.archive.org; frame-src https://www.youtube-nocookie.com https://archive.org; style-src 'self' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; object-src 'none'; base-uri 'none'; frame-ancestors 'none'");
  try {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname.startsWith('/api/')) return await api(req, res, url);
    const file = req.method === 'GET' && files.get(url.pathname);
    if (!file) throw new Fail(404, 'ვერ მოიძებნა');
    res.writeHead(200, { 'Content-Type': file.type, 'Cache-Control': file.type.startsWith('image/') ? 'public, max-age=86400' : 'no-cache' });
    res.end(file.data);
  } catch (e) {
    if (!(e instanceof Fail)) console.error(e);
    if (res.headersSent) return res.destroy();
    if (!req.complete) req.resume(); // დარჩენილი ატვირთვა იყრება, რომ პასუხი მივიდეს
    send(res, e instanceof Fail ? e.status : 500, { error: e instanceof Fail ? e.message : 'სერვერის შეცდომა' });
  }
});
// დიდი ფაილის ატვირთვა 5 წუთზე მეტხანს შეიძლება გაგრძელდეს; დროის ზღვარი თითო წამკითხველს აქვს.
server.requestTimeout = 0;
server.listen(PORT, () => console.log(`Nubo: http://localhost:${PORT}`));
process.on('SIGTERM', () => { db.close(); process.exit(0); });
