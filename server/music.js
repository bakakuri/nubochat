'use strict';
// ---- Nubo მუსიკა: სიმღერები (მხოლოდ ადმინი ტვირთავს), მოწონებები, პლეილისტები და „ერთად მოსმენა“ ----
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const AUDIO_MAX = 60 * 1024 * 1024;
const AUDIO_TOTAL = 20 * 1024 * 1024 * 1024; // ყველა სიმღერა ერთად
const DISK_RESERVE = 1024 * 1024 * 1024;
const ROOM_LIFE = 6 * 3600 * 1000; // ამდენ ხანს უძლებს უმოქმედო „ერთად მოსმენა“
const ROOM_SIZE = 10;
const TYPES = { mp3: 'audio/mpeg', m4a: 'audio/mp4', ogg: 'audio/ogg', flac: 'audio/flac' };

// ფორმატს ფაილის თავით ვცნობთ, არა სახელით.
function audioKind(head) {
  const at = (from, to) => head.subarray(from, to).toString('latin1');
  if (at(0, 3) === 'ID3' || (head[0] === 0xff && (head[1] & 0xe6) === 0xe2)) return 'mp3';
  if (at(4, 8) === 'ftyp') return 'm4a';
  if (at(0, 4) === 'OggS') return 'ogg';
  if (at(0, 4) === 'fLaC') return 'flac';
  return null;
}

module.exports = ({ db, q, Fail, limit, push, send, readJson, readBody, data, safety, receive, sendFile, imageType, saveFile, removeFile, photos,
  isAdmin, needAdmin, needOpen }) => {
  const MUSIC = path.join(data, 'music');
  fs.mkdirSync(MUSIC, { recursive: true });
  for (const f of fs.readdirSync(MUSIC)) if (f.endsWith('.part')) fs.rmSync(path.join(MUSIC, f), { force: true });
  db.exec(`CREATE TABLE IF NOT EXISTS tracks(id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, artist TEXT NOT NULL DEFAULT '',
      album TEXT NOT NULL DEFAULT '', genre TEXT NOT NULL DEFAULT '', file TEXT NOT NULL, cover TEXT, size INTEGER NOT NULL,
      dur INTEGER NOT NULL DEFAULT 0, featured INTEGER, plays INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS music_likes(user_id INTEGER NOT NULL, track_id INTEGER NOT NULL, at INTEGER NOT NULL, PRIMARY KEY(user_id, track_id));
    CREATE TABLE IF NOT EXISTS music_recent(user_id INTEGER NOT NULL, track_id INTEGER NOT NULL, at INTEGER NOT NULL, PRIMARY KEY(user_id, track_id));
    CREATE TABLE IF NOT EXISTS playlists(id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, name TEXT NOT NULL, created INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS playlist_tracks(playlist_id INTEGER NOT NULL, track_id INTEGER NOT NULL, at INTEGER NOT NULL, PRIMARY KEY(playlist_id, track_id));`);

  const line = (v, max) => String(v || '').replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]+/g, ' ').trim().slice(0, max);
  const TRACK = 'SELECT id, title, artist, album, genre, file, cover, dur, featured, plays, created FROM tracks';
  const track = (id) => {
    const r = Number.isSafeInteger(Number(id)) && q(`${TRACK} WHERE id = ?`).get(Number(id));
    if (!r) throw new Fail(404, 'სიმღერა ვერ მოიძებნა');
    return r;
  };
  // ყდა შეიძლება მთელ ალბომს ეკუთვნოდეს: ფაილი იშლება, მხოლოდ თუ სხვა აღარ იყენებს.
  const dropCover = (name) => { if (name && !q('SELECT 1 FROM tracks WHERE cover = ?').get(name)) removeFile(name); };

  function catalog(me) {
    const ids = (sql) => q(sql).all(me.id).map((r) => r.id);
    const inside = q('SELECT track_id AS id FROM playlist_tracks WHERE playlist_id = ? ORDER BY at, rowid');
    return {
      tracks: q(`${TRACK} ORDER BY id DESC LIMIT 3000`).all(),
      likes: ids('SELECT track_id AS id FROM music_likes WHERE user_id = ? ORDER BY at DESC'),
      recent: ids('SELECT track_id AS id FROM music_recent WHERE user_id = ? ORDER BY at DESC LIMIT 30'),
      playlists: q('SELECT id, name FROM playlists WHERE user_id = ? ORDER BY id DESC').all(me.id)
        .map((p) => ({ ...p, tracks: inside.all(p.id).map((r) => r.id) })),
      admin: isAdmin(me.id),
    };
  }

  async function upload(req, res, url, me) {
    needAdmin(me);
    const p = url.searchParams;
    const title = line(p.get('title'), 120);
    if (!title) throw new Fail(400, 'ჩაწერე სიმღერის სახელი');
    const declared = Number(req.headers['content-length']) || 0;
    if (declared > AUDIO_MAX) throw new Fail(413, 'სიმღერა 60 MB-ზე დიდია');
    const used = q('SELECT COALESCE(SUM(size), 0) AS n FROM tracks').get().n;
    const disk = fs.statfsSync(MUSIC);
    if (used + declared > AUDIO_TOTAL || disk.bavail * disk.bsize < DISK_RESERVE + declared) throw new Fail(507, 'სერვერზე ადგილი აღარ არის');
    const temp = path.join(MUSIC, `${crypto.randomBytes(16).toString('hex')}.part`);
    const { size, head } = await receive(req, temp, AUDIO_MAX, 'სიმღერა 60 MB-ზე დიდია');
    const kind = audioKind(head);
    if (!kind) { fs.rmSync(temp, { force: true }); throw new Fail(400, 'მხოლოდ MP3, M4A, OGG ან FLAC'); }
    const file = `${crypto.randomBytes(16).toString('hex')}.${kind}`;
    fs.renameSync(temp, path.join(MUSIC, file));
    const album = line(p.get('album'), 120);
    const artist = line(p.get('artist'), 120);
    // იმავე ალბომის ყდა ახალ სიმღერასაც ერგება.
    const cover = album ? q('SELECT cover FROM tracks WHERE album = ? AND cover IS NOT NULL').get(album)?.cover || null : null;
    const id = Number(q('INSERT INTO tracks(title, artist, album, genre, file, cover, size, dur, created) VALUES(?,?,?,?,?,?,?,?,?)')
      .run(title, artist, album, line(p.get('genre'), 40), file, cover, size, Math.min(86400, Math.max(0, Math.round(Number(p.get('dur')) || 0))), Date.now()).lastInsertRowid);
    return send(res, 200, { track: track(id) });
  }

  // ---- ერთად მოსმენა: მეხსიერებაში; ბმულის კოდი ვისაც აქვს, ის უერთდება ----
  const rooms = new Map(); // code -> { host, members:Set, state:{track, playing, pos, at}, used }
  const name = (id) => q('SELECT name FROM users WHERE id = ?').get(id)?.name || '';
  const view = (code, r) => {
    const s = r.state;
    // ადგილი გაგზავნის მომენტზეა გადათვლილი, რომ საათების სხვაობამ არ შეუშალოს.
    const pos = s.playing ? s.pos + (Date.now() - s.at) / 1000 : s.pos;
    return { code, host: r.host, state: { track: s.track, playing: s.playing, pos }, members: [...r.members].map((id) => ({ id, name: name(id) })) };
  };
  const tell = (code, r, except) => { for (const id of r.members) if (id !== except) push(id, 'together', view(code, r)); };
  const state = (b) => ({ track: track(b.track).id, playing: !!b.playing, pos: Math.min(86400, Math.max(0, Number(b.pos) || 0)), at: Date.now() });
  function roomFor(code, me) {
    const r = rooms.get(String(code || ''));
    if (!r || Date.now() - r.used > ROOM_LIFE || safety.hasBlocked(r.host, me.id) || safety.hasBlocked(me.id, r.host)) throw new Fail(404, 'ერთად მოსმენა დასრულდა');
    r.used = Date.now();
    return r;
  }
  function leave(userId, code) {
    for (const [key, r] of rooms) {
      if (code && key !== code) continue;
      if (!r.members.delete(userId)) continue;
      if (!r.members.size) rooms.delete(key);
      else {
        if (r.host === userId) [r.host] = r.members;
        tell(key, r);
      }
    }
  }

  async function handle(route, req, res, url, me) {
    needOpen('music', me);
    const audio = req.method === 'GET' && /^\/api\/nubo\/music\/audio\/([a-f0-9]{32}\.(mp3|m4a|ogg|flac))$/.exec(url.pathname);
    if (audio) {
      if (!q('SELECT 1 FROM tracks WHERE file = ?').get(audio[1])) throw new Fail(404, 'ვერ მოიძებნა');
      return sendFile(req, res, path.join(MUSIC, audio[1]), { 'Content-Type': TYPES[audio[2]], 'Content-Security-Policy': "sandbox; default-src 'none'" });
    }
    const art = req.method === 'GET' && /^\/api\/nubo\/music\/cover\/([a-f0-9]{32}\.(jpg|png))$/.exec(url.pathname);
    if (art) {
      if (!q('SELECT 1 FROM tracks WHERE cover = ?').get(art[1])) throw new Fail(404, 'ვერ მოიძებნა');
      return sendFile(req, res, path.join(photos, art[1]));
    }
    if (route === 'GET /api/nubo/music') return send(res, 200, catalog(me));
    if (req.method !== 'POST') throw new Fail(404, 'ვერ მოიძებნა');
    if (route === 'POST /api/nubo/music/tracks') return upload(req, res, url, me);
    if (route === 'POST /api/nubo/music/tracks/cover') {
      needAdmin(me);
      const t = track(url.searchParams.get('id'));
      const raw = await readBody(req, 1024 * 1024);
      const ext = imageType(raw);
      if (!ext) throw new Fail(400, 'მხოლოდ JPG ან PNG ფოტო');
      const saved = saveFile(raw, ext);
      q('UPDATE tracks SET cover = ? WHERE id = ?').run(saved, t.id);
      // ალბომის უყდო სიმღერებსაც იგივე ყდა ეძლევა (და ძველი ყდის მქონეებს).
      if (t.album) q('UPDATE tracks SET cover = ? WHERE album = ? AND (cover IS NULL OR cover = ?)').run(saved, t.album, t.cover);
      dropCover(t.cover);
      return send(res, 200, { cover: saved });
    }

    const b = await readJson(req);
    limit(`music:${me.id}`, 240, 60000);
    if (route === 'POST /api/nubo/music/tracks/edit') {
      needAdmin(me);
      const t = track(b.id);
      const title = b.title === undefined ? t.title : line(b.title, 120);
      if (!title) throw new Fail(400, 'ჩაწერე სიმღერის სახელი');
      const keep = (key, max) => (b[key] === undefined ? t[key] : line(b[key], max));
      const featured = b.featured === undefined ? t.featured : b.featured ? Date.now() : null;
      q('UPDATE tracks SET title = ?, artist = ?, album = ?, genre = ?, featured = ? WHERE id = ?')
        .run(title, keep('artist', 120), keep('album', 120), keep('genre', 40), featured, t.id);
      return send(res, 200, { track: track(t.id) });
    }
    if (route === 'POST /api/nubo/music/tracks/delete') {
      needAdmin(me);
      const t = q('SELECT id, file, cover FROM tracks WHERE id = ?').get(Number(b.id) || 0);
      if (!t) throw new Fail(404, 'სიმღერა ვერ მოიძებნა');
      for (const table of ['music_likes', 'music_recent', 'playlist_tracks']) q(`DELETE FROM ${table} WHERE track_id = ?`).run(t.id);
      q('DELETE FROM tracks WHERE id = ?').run(t.id);
      dropCover(t.cover);
      fs.rm(path.join(MUSIC, t.file), { force: true }, () => {});
      return send(res, 200, {});
    }
    if (route === 'POST /api/nubo/music/like') {
      const t = track(b.id);
      if (b.on) q('INSERT OR IGNORE INTO music_likes(user_id, track_id, at) VALUES(?,?,?)').run(me.id, t.id, Date.now());
      else q('DELETE FROM music_likes WHERE user_id = ? AND track_id = ?').run(me.id, t.id);
      return send(res, 200, {});
    }
    if (route === 'POST /api/nubo/music/played') {
      const t = track(b.id);
      const last = q('SELECT at FROM music_recent WHERE user_id = ? AND track_id = ?').get(me.id, t.id)?.at || 0;
      // „პოპულარული“ ერთი ადამიანის გამეორებებით არ უნდა იბერებოდეს.
      if (Date.now() - last > 600000) q('UPDATE tracks SET plays = plays + 1 WHERE id = ?').run(t.id);
      q('INSERT OR REPLACE INTO music_recent(user_id, track_id, at) VALUES(?,?,?)').run(me.id, t.id, Date.now());
      return send(res, 200, {});
    }
    if (route === 'POST /api/nubo/music/playlists') {
      let id = Number(b.id) || 0;
      const title = line(b.name, 40);
      if (!title) throw new Fail(400, 'ჩაწერე პლეილისტის სახელი');
      if (id) {
        if (!q('UPDATE playlists SET name = ? WHERE id = ? AND user_id = ?').run(title, id, me.id).changes) throw new Fail(404, 'ვერ მოიძებნა');
      } else {
        if (q('SELECT COUNT(*) AS n FROM playlists WHERE user_id = ?').get(me.id).n >= 50) throw new Fail(400, 'მეტი პლეილისტი აღარ შეიძლება');
        id = Number(q('INSERT INTO playlists(user_id, name, created) VALUES(?,?,?)').run(me.id, title, Date.now()).lastInsertRowid);
      }
      return send(res, 200, { id });
    }
    const own = (id) => {
      const p = q('SELECT id FROM playlists WHERE id = ? AND user_id = ?').get(Number(id) || 0, me.id);
      if (!p) throw new Fail(404, 'ვერ მოიძებნა');
      return p.id;
    };
    if (route === 'POST /api/nubo/music/playlists/delete') {
      const id = own(b.id);
      q('DELETE FROM playlist_tracks WHERE playlist_id = ?').run(id);
      q('DELETE FROM playlists WHERE id = ?').run(id);
      return send(res, 200, {});
    }
    if (route === 'POST /api/nubo/music/playlists/track') {
      const id = own(b.id);
      if (!b.on) q('DELETE FROM playlist_tracks WHERE playlist_id = ? AND track_id = ?').run(id, Number(b.track) || 0);
      else {
        if (q('SELECT COUNT(*) AS n FROM playlist_tracks WHERE playlist_id = ?').get(id).n >= 500) throw new Fail(400, 'პლეილისტი სავსეა');
        q('INSERT OR IGNORE INTO playlist_tracks(playlist_id, track_id, at) VALUES(?,?,?)').run(id, track(b.track).id, Date.now());
      }
      return send(res, 200, {});
    }
    if (route === 'POST /api/nubo/music/together/new') {
      limit(`together:${me.id}`, 20, 3600000);
      for (const [key, r] of rooms) if (Date.now() - r.used > ROOM_LIFE) rooms.delete(key);
      leave(me.id);
      const code = crypto.randomBytes(9).toString('base64url');
      rooms.set(code, { host: me.id, members: new Set([me.id]), state: state(b), used: Date.now() });
      return send(res, 200, view(code, rooms.get(code)));
    }
    if (route === 'POST /api/nubo/music/together/join') {
      const r = roomFor(b.code, me);
      if (!r.members.has(me.id)) {
        if (r.members.size >= ROOM_SIZE) throw new Fail(400, 'ადგილი აღარ არის');
        leave(me.id);
        r.members.add(me.id);
        tell(b.code, r, me.id);
      }
      return send(res, 200, view(b.code, r));
    }
    if (route === 'POST /api/nubo/music/together/state') {
      const r = roomFor(b.code, me);
      if (!r.members.has(me.id)) throw new Fail(404, 'ერთად მოსმენა დასრულდა');
      r.state = state(b);
      tell(b.code, r, me.id);
      return send(res, 200, {});
    }
    if (route === 'POST /api/nubo/music/together/leave') {
      leave(me.id, String(b.code || ''));
      return send(res, 200, {});
    }
    throw new Fail(404, 'ვერ მოიძებნა');
  }

  function forget(userId) {
    leave(userId);
    for (const p of q('SELECT id FROM playlists WHERE user_id = ?').all(userId)) q('DELETE FROM playlist_tracks WHERE playlist_id = ?').run(p.id);
    for (const table of ['playlists', 'music_likes', 'music_recent']) q(`DELETE FROM ${table} WHERE user_id = ?`).run(userId);
  }

  return { handle, forget };
};
module.exports.audioKind = audioKind;
