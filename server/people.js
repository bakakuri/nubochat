'use strict';
// მომხმარებლების სია, პროფილის გვერდი, ანკეტა და ალბომი.
// დახურულ პროფილს ხედავს მხოლოდ თვითონ და ადმინი: არ ჩანს სიაში, ანკეტა და ალბომი იმალება.
// მდებარეობა: მხოლოდ თვითონ თუ ჩართავს; ინახება დამრგვალებული (~1 კმ), სხვას მხოლოდ მანძილი ჩანს.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const PAGE = 40;
const ALBUM_MAX = 200;
const PHOTO_MAX = 12 * 1024 * 1024;

// ტელეფონი ვიდეოში გადაღების ადგილს წერს („+41.7151+044.8271/“). ციფრებს ვანულებთ;
// ფაილის ზომა და აგებულება არ იცვლება.
async function scrubPlace(file) {
  const fd = await fs.promises.open(file, 'r+');
  try {
    const buffer = Buffer.alloc(1 << 20);
    const keep = 64; // ნაწილების საზღვარზე გაყოფილი ჩანაწერისთვის
    for (let at = 0; ;) {
      const { bytesRead } = await fd.read(buffer, 0, buffer.length, at);
      for (const m of buffer.toString('latin1', 0, bytesRead).matchAll(/[+-]\d\d\.\d{2,8}[+-]\d{3}\.\d{2,8}/g)) {
        await fd.write(Buffer.from(m[0].replace(/\d/g, '0'), 'latin1'), 0, m[0].length, at + m.index);
      }
      if (bytesRead < buffer.length) break;
      at += bytesRead - keep;
    }
  } finally { await fd.close(); }
}

module.exports = ({ db, q, Fail, limit, send, readJson, safety, extras, data, photos: DIR, imageType, sendFile }) => {
  db.exec(`CREATE TABLE IF NOT EXISTS profiles(user_id INTEGER PRIMARY KEY, phone TEXT, email TEXT, birth TEXT, bio TEXT, lat REAL, lon REAL);
    CREATE TABLE IF NOT EXISTS album(id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, file TEXT NOT NULL, kind TEXT NOT NULL, created INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS album_user ON album(user_id, id);
    CREATE INDEX IF NOT EXISTS album_file ON album(file)`);
  if (!q('PRAGMA table_info(users)').all().some((c) => c.name === 'closed')) db.exec('ALTER TABLE users ADD COLUMN closed INTEGER');
  // ფოტოები სარეზერვო ასლში შედის, ვიდეოები — არა (დისკს მალე გაავსებდა), ამიტომ ცალკე საქაღალდეშია.
  const VIDEOS = path.join(data, 'album');
  fs.mkdirSync(VIDEOS, { recursive: true });
  for (const f of fs.readdirSync(VIDEOS)) if (f.endsWith('.part')) fs.rmSync(path.join(VIDEOS, f), { force: true });
  const where = (file) => path.join(/\.(mp4|webm)$/.test(file) ? VIDEOS : DIR, file);
  const drop = (file) => fs.rm(where(file), { force: true }, () => {});

  const row = (id) => q('SELECT lat, lon, phone, email, birth, bio FROM profiles WHERE user_id = ?').get(id);
  const ensure = (id) => q('INSERT OR IGNORE INTO profiles(user_id) VALUES(?)').run(id);
  // შეუძლია თუ არა viewer-ს owner-ის ანკეტის და ალბომის ნახვა.
  const may = (viewer, ownerId) => {
    if (viewer.id === ownerId || viewer.admin) return true;
    const owner = q('SELECT closed FROM users WHERE id = ? AND deleted IS NULL AND banned IS NULL').get(ownerId);
    return !!owner && !owner.closed && !safety.between(viewer.id, ownerId);
  };
  // მანძილი კილომეტრებში (ჰავერსინი).
  function km(a, b) {
    if (a?.lat == null || b?.lat == null) return null;
    const rad = Math.PI / 180;
    const h = Math.sin(((b.lat - a.lat) * rad) / 2) ** 2
      + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lon - a.lon) * rad) / 2) ** 2;
    return 12742 * Math.asin(Math.min(1, Math.sqrt(h)));
  }
  // გარეთ მხოლოდ დამრგვალებული მანძილი გადის.
  const rough = (d) => (d === null ? null : d < 1.5 ? 1 : d < 20 ? Math.round(d) : d < 100 ? Math.round(d / 5) * 5 : Math.round(d / 50) * 50);

  function list(me, term) {
    const like = `%${term.replace(/[\\%_]/g, '\\$&')}%`;
    const people = q(`SELECT u.id, u.username, u.name, u.avatar, u.closed, u.seen, p.lat, p.lon, p.bio FROM users u
      LEFT JOIN profiles p ON p.user_id = u.id
      WHERE u.id != ?1 AND u.deleted IS NULL AND u.banned IS NULL AND (?2 = 1 OR u.closed IS NULL)
        AND (?3 = '' OR u.username LIKE ?4 ESCAPE '\\' OR u.name LIKE ?4 ESCAPE '\\')`).all(me.id, me.admin ? 1 : 0, term, like);
    const mine = row(me.id);
    return people.filter((u) => me.admin || !safety.between(me.id, u.id))
      .map((u) => ({ u, d: km(mine, u) }))
      // ახლოს მყოფები თავში; ვისი ადგილიც უცნობია — ბოლოს, ახალი აქტიურობით.
      .sort((a, b) => (a.d ?? Infinity) - (b.d ?? Infinity) || (b.u.seen || 0) - (a.u.seen || 0) || b.u.id - a.u.id)
      .map(({ u, d }) => ({ id: u.id, username: u.username, name: u.name, avatar: u.avatar, km: rough(d),
        closed: u.closed ? 1 : 0, bio: u.closed && !me.admin ? '' : (u.bio || '').slice(0, 80) }));
  }

  const items = (userId) => q('SELECT id, file, kind FROM album WHERE user_id = ? ORDER BY id DESC').all(userId);

  function page(me, id) {
    const u = Number.isSafeInteger(id) && q('SELECT id, username, name, avatar, closed FROM users WHERE id = ? AND deleted IS NULL AND (banned IS NULL OR ?2 = 1)').get(id, me.admin ? 1 : 0);
    if (!u) throw new Fail(404, 'მომხმარებელი ვერ მოიძებნა');
    const self = u.id === me.id;
    const open = may(me, u.id);
    const info = row(u.id);
    const out = { user: { id: u.id, username: u.username, name: u.name, avatar: u.avatar }, closed: u.closed ? 1 : 0, open,
      blocked: !self && safety.hasBlocked(me.id, u.id), km: null, profile: null, album: [], located: self && info?.lat != null };
    if (!self) out.status = extras.status(u.id, me.id);
    if (!open) return out;
    out.km = self ? null : rough(km(row(me.id), info));
    out.profile = { phone: info?.phone || '', email: info?.email || '', birth: info?.birth || '', bio: info?.bio || '' };
    out.album = items(u.id);
    return out;
  }

  function clean(b) {
    const text = (v, max) => String(v ?? '').replace(/[\u0000-\u0009\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069]+/g, ' ').trim().slice(0, max);
    const phone = text(b.phone, 30);
    const email = text(b.email, 100);
    const birth = text(b.birth, 10);
    if (phone && !/^\+?[0-9 ()-]{5,25}$/.test(phone)) throw new Fail(400, 'ტელეფონის ნომერი არასწორია');
    if (email && !/^[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"']{2,}$/.test(email)) throw new Fail(400, 'მეილი არასწორია');
    if (birth) {
      const day = new Date(`${birth}T00:00:00Z`);
      if (!/^\d{4}-\d\d-\d\d$/.test(birth) || Number.isNaN(day.getTime()) || day.toISOString().slice(0, 10) !== birth
        || birth < '1900-01-01' || day.getTime() > Date.now()) throw new Fail(400, 'დაბადების თარიღი არასწორია');
    }
    return { phone, email, birth, bio: text(b.bio, 500) };
  }

  // ---- ალბომში ატვირთვა: პირდაპირ დისკზე, ტიპი შიგთავსით მოწმდება ----
  async function upload(req, me) {
    limit(`album:${me.id}`, 60, 600000);
    if (q('SELECT COUNT(*) AS n FROM album WHERE user_id = ?').get(me.id).n >= ALBUM_MAX) throw new Fail(400, 'ალბომი სავსეა');
    const temp = path.join(VIDEOS, `${crypto.randomBytes(16).toString('hex')}.part`);
    const { size, head } = await extras.receive(req, temp);
    let ext = imageType(head);
    if (!ext && head.subarray(4, 8).toString() === 'ftyp') ext = 'mp4';
    if (!ext && head.subarray(0, 4).toString('hex') === '1a45dfa3') ext = 'webm';
    const photo = ext === 'jpg' || ext === 'png';
    if (!size || !ext || (photo && size > PHOTO_MAX)) {
      fs.rmSync(temp, { force: true });
      throw new Fail(400, 'მხოლოდ ფოტო ან ვიდეო (JPG, PNG, MP4, WEBM)');
    }
    const file = `${crypto.randomBytes(16).toString('hex')}.${ext}`;
    if (!photo) await scrubPlace(temp);
    if (photo) { fs.copyFileSync(temp, where(file)); fs.rmSync(temp, { force: true }); }
    else fs.renameSync(temp, where(file));
    const r = q('INSERT INTO album(user_id, file, kind, created) VALUES(?,?,?,?)').run(me.id, file, photo ? 'photo' : 'video', Date.now());
    return { id: Number(r.lastInsertRowid), file, kind: photo ? 'photo' : 'video' };
  }

  function forget(userId) {
    for (const { file } of q('SELECT file FROM album WHERE user_id = ?').all(userId)) drop(file);
    q('DELETE FROM album WHERE user_id = ?').run(userId);
    q('DELETE FROM profiles WHERE user_id = ?').run(userId);
    q('UPDATE users SET closed = NULL WHERE id = ?').run(userId);
  }

  async function handle(route, req, res, url, me) {
    if (route === 'GET /api/people') {
      limit(`people:${me.id}`, 120, 60000);
      const term = String(url.searchParams.get('q') || '').trim().replace(/^@/, '').slice(0, 30);
      const from = Math.max(0, Number(url.searchParams.get('from')) || 0);
      const all = list(me, term);
      return send(res, 200, { people: all.slice(from, from + PAGE), total: all.length, located: row(me.id)?.lat != null });
    }
    if (route === 'GET /api/profile') return send(res, 200, page(me, Number(url.searchParams.get('id')) || me.id));
    if (route === 'POST /api/profile') {
      const p = clean(await readJson(req));
      limit(`profile:${me.id}`, 30, 600000);
      ensure(me.id);
      q('UPDATE profiles SET phone = ?, email = ?, birth = ?, bio = ? WHERE user_id = ?').run(p.phone, p.email, p.birth, p.bio, me.id);
      return send(res, 200, {});
    }
    if (route === 'POST /api/profile/closed') {
      const b = await readJson(req);
      q('UPDATE users SET closed = ? WHERE id = ?').run(b.closed ? 1 : null, me.id);
      return send(res, 200, { closed: !!b.closed });
    }
    if (route === 'POST /api/profile/location') {
      const b = await readJson(req);
      limit(`where:${me.id}`, 30, 600000);
      ensure(me.id);
      if (b.off) q('UPDATE profiles SET lat = NULL, lon = NULL WHERE user_id = ?').run(me.id);
      else {
        if (typeof b.lat !== 'number' || typeof b.lon !== 'number' || !(Math.abs(b.lat) <= 90) || !(Math.abs(b.lon) <= 180)) throw new Fail(400, 'არასწორი მოთხოვნა');
        q('UPDATE profiles SET lat = ?, lon = ? WHERE user_id = ?').run(Math.round(b.lat * 100) / 100, Math.round(b.lon * 100) / 100, me.id);
      }
      return send(res, 200, {});
    }
    if (route === 'POST /api/album') return send(res, 200, { item: await upload(req, me) });
    if (route === 'POST /api/album/delete') {
      const b = await readJson(req);
      const item = q('SELECT id, user_id, file FROM album WHERE id = ?').get(Number(b.id) || 0);
      if (!item || (item.user_id !== me.id && !me.admin)) throw new Fail(404, 'ვერ მოიძებნა');
      q('DELETE FROM album WHERE id = ?').run(item.id);
      drop(item.file);
      return send(res, 200, {});
    }
    const media = req.method === 'GET' && /^\/api\/album\/([a-f0-9]{32}\.(jpg|png|mp4|webm))$/.exec(url.pathname);
    if (media) {
      const item = q('SELECT user_id FROM album WHERE file = ?').get(media[1]);
      if (!item || !may(me, item.user_id)) throw new Fail(404, 'ვერ მოიძებნა');
      const types = { jpg: 'image/jpeg', png: 'image/png', mp4: 'video/mp4', webm: 'video/webm' };
      // დახურვის შემდეგ ძველი ასლი ბრაუზერში დიდხანს არ უნდა დარჩეს.
      return sendFile(req, res, where(media[1]), { 'Content-Type': types[media[2]], 'Cache-Control': 'private, max-age=600', 'Content-Security-Policy': "sandbox; default-src 'none'" });
    }
    return false;
  }

  return { handle, forget };
};
