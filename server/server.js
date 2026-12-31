'use strict';
// Nubo სერვერი: რეგისტრაცია, შესვლა, 1-ზე-1 ჩატი. გარე ბიბლიოთეკების გარეშე.
const http = require('node:http');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { promisify } = require('node:util');
const { DatabaseSync } = require('node:sqlite');
const fcm = require('./push');

const PORT = Number(process.env.PORT || 3000);
const DATA = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
const PHOTOS = path.join(DATA, 'photos');
const PUBLIC = path.join(__dirname, '..', 'public');
const DAY = 86400000;
const SESSION_DAYS = 30;
fs.mkdirSync(PHOTOS, { recursive: true });

const db = new DatabaseSync(path.join(DATA, 'nubo.db'));
db.exec(`
PRAGMA journal_mode = WAL;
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
`);
const q = (sql) => db.prepare(sql);
const scrypt = promisify(crypto.scrypt);
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');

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
  q('DELETE FROM sessions WHERE expires < ?').run(now);
  q('DELETE FROM push_tokens WHERE session NOT IN (SELECT token FROM sessions)').run();
}, 600000).unref();

// ---- პირდაპირი განახლებები (Server-Sent Events) ----
const streams = new Map(); // userId -> Set<{res, token}>
function push(userId, event, data) {
  for (const s of streams.get(userId) || []) s.res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}
setInterval(() => { for (const set of streams.values()) for (const s of set) s.res.write(': ping\n\n'); }, 25000).unref();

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
    req.on('data', (c) => {
      size += c.length;
      if (size > max) over = true; else parts.push(c);
    });
    req.on('end', () => (over ? reject(new Fail(413, 'ფაილი ან ტექსტი ძალიან დიდია')) : resolve(Buffer.concat(parts))));
    req.on('error', reject);
  });
}
async function readJson(req) {
  const raw = await readBody(req, 16 * 1024);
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
  return q(`SELECT u.id, u.username, u.name FROM sessions s JOIN users u ON u.id = s.user_id
            WHERE s.token = ? AND s.expires > ?`).get(sha(t), Date.now()) || null;
}
function startSession(req, res, user) {
  const token = crypto.randomBytes(32).toString('hex');
  q('INSERT INTO sessions(token, user_id, expires) VALUES(?,?,?)').run(sha(token), user.id, Date.now() + SESSION_DAYS * DAY);
  send(res, 200, { user }, { 'Set-Cookie': cookie(req, token, SESSION_DAYS * 86400) });
}
function peer(id, meId) {
  const u = Number.isSafeInteger(id) && id !== meId && q('SELECT id, username, name FROM users WHERE id = ?').get(id);
  if (!u) throw new Fail(404, 'მომხმარებელი ვერ მოიძებნა');
  return u;
}
function saveMessage(me, to, body, photo) {
  const r = q('INSERT INTO messages(sender, recipient, body, photo, created) VALUES(?,?,?,?,?)').run(me.id, to.id, body, photo, Date.now());
  const msg = q('SELECT id, sender, recipient, body, photo, created, read_at FROM messages WHERE id = ?').get(r.lastInsertRowid);
  push(to.id, 'message', msg);
  push(me.id, 'message', msg);
  notify(to.id, me, msg).catch((e) => console.error('შეტყობინება ვერ გაიგზავნა:', e.message));
  return msg;
}

// ტელეფონის შეტყობინება. ტექსტი განზრახ არ იგზავნება Google-ის გავლით.
async function notify(userId, from, msg) {
  const tokens = q(`SELECT p.token FROM push_tokens p JOIN sessions s ON s.token = p.session
                    WHERE p.user_id = ? AND s.expires > ?`).all(userId, Date.now()).map((r) => r.token);
  const dead = await fcm.send(tokens, { title: from.name, body: msg.photo ? 'ახალი ფოტო' : 'ახალი შეტყობინება', chat: String(from.id) });
  for (const t of dead) q('DELETE FROM push_tokens WHERE token = ?').run(t);
}

// ---- API ----
async function api(req, res, url) {
  const route = `${req.method} ${url.pathname}`;
  if (route === 'GET /api/health') return send(res, 200, { ok: true, push: !!fcm.clientConfig() });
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
    if (password.length < 8 || password.length > 100) throw new Fail(400, 'პაროლი მინიმუმ 8 სიმბოლო');
    limit(`reg:${ip}`, 10, 3600000);
    const salt = crypto.randomBytes(16);
    const hash = await scrypt(password, salt, 64);
    let id;
    try {
      id = Number(q('INSERT INTO users(username, name, salt, hash, created) VALUES(?,?,?,?,?)').run(username, name, salt, hash, Date.now()).lastInsertRowid);
    } catch (e) {
      if (/UNIQUE/.test(e.message)) throw new Fail(409, 'ეს სახელი დაკავებულია');
      throw e;
    }
    return startSession(req, res, { id, username, name });
  }

  if (route === 'POST /api/login') {
    const b = await readJson(req);
    const username = String(b.username || '').trim().toLowerCase();
    limit(`login:${ip}`, 20, 600000);
    limit(`login:${ip}:${username}`, 8, 600000);
    const u = q('SELECT * FROM users WHERE username = ?').get(username);
    const hash = await scrypt(String(b.password || '').slice(0, 100), u ? u.salt : 'nubo', 64);
    if (!u || !crypto.timingSafeEqual(hash, u.hash)) throw new Fail(401, 'სახელი ან პაროლი არასწორია');
    return startSession(req, res, { id: u.id, username: u.username, name: u.name });
  }

  const me = currentUser(req);
  if (!me) throw new Fail(401, 'საჭიროა შესვლა');

  if (route === 'POST /api/logout') {
    const t = sha(cookieToken(req));
    q('DELETE FROM sessions WHERE token = ?').run(t);
    q('DELETE FROM push_tokens WHERE session = ?').run(t);
    for (const s of streams.get(me.id) || []) if (s.token === t) s.res.end();
    return send(res, 200, {}, { 'Set-Cookie': cookie(req, '', 0) });
  }
  if (route === 'GET /api/me') return send(res, 200, { user: me });
  if (route === 'GET /api/push-config') return send(res, 200, { config: fcm.clientConfig() });
  if (route === 'POST /api/push-token') {
    const token = String((await readJson(req)).token || '');
    if (!/^[A-Za-z0-9_:-]{20,4096}$/.test(token)) throw new Fail(400, 'არასწორი მოთხოვნა');
    limit(`push:${me.id}`, 30, 600000);
    q('INSERT OR REPLACE INTO push_tokens(token, user_id, session, created) VALUES(?,?,?,?)').run(token, me.id, sha(cookieToken(req)), Date.now());
    q(`DELETE FROM push_tokens WHERE user_id = ?1 AND token NOT IN
       (SELECT token FROM push_tokens WHERE user_id = ?1 ORDER BY created DESC, rowid DESC LIMIT 10)`).run(me.id);
    return send(res, 200, {});
  }

  if (route === 'GET /api/users') {
    const term = String(url.searchParams.get('q') || '').trim().toLowerCase().replace(/^@/, '');
    if (!/^[a-z0-9_]{2,24}$/.test(term)) return send(res, 200, { users: [] });
    limit(`find:${me.id}`, 60, 60000);
    const users = q(`SELECT id, username, name FROM users WHERE username LIKE ? ESCAPE '\\' AND id != ? ORDER BY username LIMIT 20`)
      .all(term.replace(/_/g, '\\_') + '%', me.id);
    return send(res, 200, { users });
  }
  if (route === 'GET /api/user') return send(res, 200, { user: peer(Number(url.searchParams.get('id')), me.id) });

  if (route === 'GET /api/chats') {
    const chats = q(`
      WITH mine AS (
        SELECT CASE WHEN sender = ?1 THEN recipient ELSE sender END AS peer, MAX(id) AS last
        FROM messages WHERE sender = ?1 OR recipient = ?1 GROUP BY peer)
      SELECT u.id, u.username, u.name, m.body, m.photo, m.created, m.sender,
        (SELECT COUNT(*) FROM messages x WHERE x.sender = u.id AND x.recipient = ?1 AND x.read_at IS NULL) AS unread
      FROM mine JOIN users u ON u.id = mine.peer JOIN messages m ON m.id = mine.last
      ORDER BY m.id DESC`).all(me.id);
    return send(res, 200, { chats });
  }

  if (route === 'GET /api/messages') {
    const other = peer(Number(url.searchParams.get('with')), me.id);
    const before = Number(url.searchParams.get('before')) || Number.MAX_SAFE_INTEGER;
    const rows = q(`SELECT id, sender, recipient, body, photo, created, read_at FROM messages
      WHERE ((sender = ?1 AND recipient = ?2) OR (sender = ?2 AND recipient = ?1)) AND id < ?3
      ORDER BY id DESC LIMIT 50`).all(me.id, other.id, before);
    return send(res, 200, { messages: rows.reverse(), more: rows.length === 50 });
  }

  if (route === 'POST /api/messages') {
    const b = await readJson(req);
    const to = peer(Number(b.to), me.id);
    const body = String(b.body || '').trim();
    if (!body || body.length > 4000) throw new Fail(400, 'შეტყობინება ცარიელია ან ძალიან გრძელია');
    limit(`msg:${me.id}`, 30, 10000);
    return send(res, 200, { message: saveMessage(me, to, body, null) });
  }

  if (route === 'POST /api/read') {
    const b = await readJson(req);
    const other = peer(Number(b.with), me.id);
    const r = q('UPDATE messages SET read_at = ? WHERE sender = ? AND recipient = ? AND read_at IS NULL').run(Date.now(), other.id, me.id);
    if (r.changes) { push(other.id, 'read', { by: me.id }); push(me.id, 'read', { by: me.id }); }
    return send(res, 200, {});
  }

  if (route === 'POST /api/photos') {
    const to = peer(Number(url.searchParams.get('to')), me.id);
    limit(`photo:${me.id}`, 20, 600000);
    const data = await readBody(req, 3 * 1024 * 1024);
    const ext = data.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff])) ? 'jpg'
      : data.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')) ? 'png' : null;
    if (!ext) throw new Fail(400, 'მხოლოდ JPG ან PNG ფოტო');
    const name = `${crypto.randomBytes(16).toString('hex')}.${ext}`;
    fs.writeFileSync(path.join(PHOTOS, name), data);
    return send(res, 200, { message: saveMessage(me, to, '', name) });
  }

  const photo = req.method === 'GET' && /^\/api\/photos\/([a-f0-9]{32}\.(jpg|png))$/.exec(url.pathname);
  if (photo) {
    if (!q('SELECT 1 FROM messages WHERE photo = ? AND (sender = ? OR recipient = ?)').get(photo[1], me.id, me.id)) throw new Fail(404, 'ვერ მოიძებნა');
    res.writeHead(200, { 'Content-Type': photo[2] === 'jpg' ? 'image/jpeg' : 'image/png', 'Cache-Control': 'private, max-age=31536000' });
    return fs.createReadStream(path.join(PHOTOS, photo[1])).on('error', () => res.destroy()).pipe(res);
  }

  if (route === 'GET /api/events') {
    const set = streams.get(me.id) || new Set();
    if (set.size >= 10) throw new Fail(429, 'ძალიან ბევრი კავშირი');
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', 'X-Accel-Buffering': 'no' });
    res.write('retry: 3000\n\n');
    const s = { res, token: sha(cookieToken(req)) };
    streams.set(me.id, set.add(s));
    res.on('close', () => { set.delete(s); if (!set.size) streams.delete(me.id); });
    return;
  }
  throw new Fail(404, 'ვერ მოიძებნა');
}

// ---- სტატიკური ფაილები: მხოლოდ public საქაღალდის სია ----
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const files = new Map(fs.readdirSync(PUBLIC).filter((f) => TYPES[path.extname(f)])
  .map((f) => [`/${f}`, { type: TYPES[path.extname(f)], data: fs.readFileSync(path.join(PUBLIC, f)) }]));
files.set('/', files.get('/index.html'));

const server = http.createServer(async (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self' data: blob:; style-src 'self' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; object-src 'none'; base-uri 'none'; frame-ancestors 'none'");
  try {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname.startsWith('/api/')) return await api(req, res, url);
    const file = req.method === 'GET' && files.get(url.pathname);
    if (!file) throw new Fail(404, 'ვერ მოიძებნა');
    res.writeHead(200, { 'Content-Type': file.type, 'Cache-Control': file.type === 'image/png' ? 'public, max-age=86400' : 'no-cache' });
    res.end(file.data);
  } catch (e) {
    if (!(e instanceof Fail)) console.error(e);
    if (res.headersSent) return res.destroy();
    send(res, e instanceof Fail ? e.status : 500, { error: e instanceof Fail ? e.message : 'სერვერის შეცდომა' });
  }
});
server.listen(PORT, () => console.log(`Nubo: http://localhost:${PORT}`));
process.on('SIGTERM', () => { db.close(); process.exit(0); });
