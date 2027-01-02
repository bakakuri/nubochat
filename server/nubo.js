'use strict';
// Nubo-ს საკუთარი სივრცეები: ვიდეოები, ფილმები, უცხო ენები და საერთო ჩატის არხები.
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { scrubPlace } = require('./scrub');
const musicModule = require('./music');

const VIDEO_MAX = 40 * 1024 * 1024;
const VIDEOS_TOTAL = 5 * 1024 * 1024 * 1024; // ყველა ვიდეო ერთად
const DISK_RESERVE = 1024 * 1024 * 1024;
const REASONS = ['spam', 'abuse', 'content', 'other'];
const LANGS = ['ka', 'en', 'de', 'ru'];
const CHANNELS = [['c:general', '💬', 'საერთო', 'ყველაფერზე სალაპარაკოდ'], ['c:meet', '🤝', 'გაცნობა', 'გაგვაცანი თავი'],
  ['c:music', '🎵', 'მუსიკა', 'რას უსმენ ახლა?'], ['c:sport', '⚽', 'სპორტი', 'მატჩები, ვარჯიში, შედეგები'], ['c:games', '🎮', 'თამაშები', 'რას თამაშობ?'],
  ['c:tech', '💻', 'ტექნოლოგია', 'ტელეფონები, პროგრამები, ინტერნეტი'], ['c:film', '🍿', 'კინო', 'ფილმები და სერიალები'], ['c:travel', '✈️', 'მოგზაურობა', 'სად იყავი და სად მიდიხარ']];
const PRACTICE = [['l:en', '🇬🇧', 'ინგლისურის პრაქტიკა'], ['l:de', '🇩🇪', 'გერმანულის პრაქტიკა'], ['l:ru', '🇷🇺', 'რუსულის პრაქტიკა'], ['l:ka', '🇬🇪', 'ქართულის პრაქტიკა']];
// Blender Foundation-ის ღია ფილმები (Creative Commons Attribution).
const FILMS = [['YE7VzlLtp-4', 'Big Buck Bunny', '2008'], ['eRsGyueVLvQ', 'Sintel', '2010'], ['R6MlUcmOul8', 'Tears of Steel', '2012']];

// YouTube-ის ან Internet Archive-ის ბმულიდან მხოლოდ იდენტიფიკატორს ვიღებთ.
function parseFilm(link) {
  let u;
  try { u = new URL(String(link || '').trim()); } catch { return null; }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
  const host = u.hostname.replace(/^(www|m)\./, '');
  const parts = u.pathname.split('/').filter(Boolean);
  if (host === 'youtu.be' || host === 'youtube.com') {
    const id = host === 'youtu.be' ? parts[0] : u.searchParams.get('v') || (['embed', 'shorts', 'live'].includes(parts[0]) ? parts[1] : null);
    return /^[\w-]{11}$/.test(id || '') ? { source: 'youtube', ref: id } : null;
  }
  if (host === 'archive.org' && ['details', 'embed'].includes(parts[0])) {
    return /^[\w.-]{1,100}$/.test(parts[1] || '') && !/^\.+$/.test(parts[1]) ? { source: 'archive', ref: parts[1] } : null;
  }
  return null;
}
const videoType = (head) => (head.subarray(4, 8).toString() === 'ftyp' ? 'mp4' : head.subarray(0, 4).toString('hex') === '1a45dfa3' ? 'webm' : null);

module.exports = ({ db, q, Fail, limit, push, send, readJson, data, safety, receive, sendFile, addMember, memberIds, destroyRoom, groupChanged,
  readBody, imageType, saveFile, removeFile, photos, quota }) => {
  const VIDEOS = path.join(data, 'videos');
  fs.mkdirSync(VIDEOS, { recursive: true });
  for (const f of fs.readdirSync(VIDEOS)) if (f.endsWith('.part')) fs.rmSync(path.join(VIDEOS, f), { force: true });

  const column = (table, name, type) => {
    if (!q(`PRAGMA table_info(${table})`).all().some((c) => c.name === name)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${type}`);
  };
  column('rooms', 'official', 'TEXT');
  column('rooms', 'emoji', 'TEXT');
  const fresh = !q("SELECT 1 FROM sqlite_master WHERE name = 'films'").get();
  db.exec(`CREATE TABLE IF NOT EXISTS videos(id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, file TEXT NOT NULL,
      size INTEGER NOT NULL, caption TEXT NOT NULL DEFAULT '', created INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS video_likes(video_id INTEGER NOT NULL, user_id INTEGER NOT NULL, PRIMARY KEY(video_id, user_id));
    CREATE TABLE IF NOT EXISTS video_comments(id INTEGER PRIMARY KEY AUTOINCREMENT, video_id INTEGER NOT NULL, user_id INTEGER NOT NULL,
      body TEXT NOT NULL, created INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS comment_video ON video_comments(video_id, id);
    CREATE TABLE IF NOT EXISTS video_reports(id INTEGER PRIMARY KEY AUTOINCREMENT, video_id INTEGER NOT NULL, reporter INTEGER NOT NULL,
      reason TEXT NOT NULL, created INTEGER NOT NULL, done INTEGER);
    CREATE TABLE IF NOT EXISTS films(id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, about TEXT, year TEXT,
      source TEXT NOT NULL, ref TEXT NOT NULL, created INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS learned(user_id INTEGER NOT NULL, lang TEXT NOT NULL, word TEXT NOT NULL, PRIMARY KEY(user_id, lang, word));
    CREATE TABLE IF NOT EXISTS episodes(id INTEGER PRIMARY KEY AUTOINCREMENT, film_id INTEGER NOT NULL, season INTEGER NOT NULL, number INTEGER NOT NULL,
      title TEXT NOT NULL DEFAULT '', source TEXT NOT NULL, ref TEXT NOT NULL, created INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS episode_film ON episodes(film_id, season, number);
    CREATE TABLE IF NOT EXISTS collections(id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, created INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS collection_films(collection_id INTEGER NOT NULL, film_id INTEGER NOT NULL, PRIMARY KEY(collection_id, film_id));
    CREATE TABLE IF NOT EXISTS watched(user_id INTEGER NOT NULL, film_id INTEGER NOT NULL, episode_id INTEGER NOT NULL DEFAULT 0, at INTEGER NOT NULL,
      PRIMARY KEY(user_id, film_id));
    CREATE TABLE IF NOT EXISTS nubo_settings(key TEXT PRIMARY KEY, value TEXT NOT NULL);`);
  column('films', 'kind', "TEXT NOT NULL DEFAULT 'film'"); // film | series
  column('films', 'genre', 'TEXT');
  column('films', 'top', 'INTEGER');
  column('films', 'poster', 'TEXT'); // ვერტიკალური პოსტერი
  column('films', 'wide', 'TEXT'); // განიერი კადრი სლაიდერისთვის
  column('films', 'minutes', 'INTEGER');
  column('films', 'age', 'TEXT');

  const isAdmin = (id) => !!q('SELECT 1 FROM users WHERE id = ? AND admin IS NOT NULL').get(id);
  const needAdmin = (me) => { if (!isAdmin(me.id)) throw new Fail(403, 'ამის უფლება არ გაქვს'); };
  // არხი ჩვეულებრივი სივრცეა official ნიშნით: არავის ეკუთვნის და ცარიელიც არ იშლება.
  const createChannel = (key, emoji, name, about) => Number(q(`INSERT INTO rooms(name, owner, created, space, about, official, emoji)
    VALUES(?,0,?,'other',?,?,?)`).run(name, Date.now(), about || null, key, emoji).lastInsertRowid);
  // საწყისი არხები ერთხელ იქმნება (ადმინის წაშლილი აღარ ბრუნდება); საპრაქტიკო ყოველთვის არსებობს.
  if (fresh) {
    for (const c of CHANNELS) createChannel(...c);
    for (const [ref, title, year] of FILMS) {
      q("INSERT INTO films(title, about, year, source, ref, created) VALUES(?,?,?,'youtube',?,?)")
        .run(title, 'Blender Foundation · Creative Commons', year, ref, Date.now());
    }
  }
  for (const c of PRACTICE) if (!q('SELECT 1 FROM rooms WHERE official = ?').get(c[0])) createChannel(...c);

  // ---- რა ჩანს: ადმინი მართავს ----
  const SPACES = ['video', 'cinema', 'music', 'lang', 'lounge', 'games'];
  const setting = (key) => q('SELECT value FROM nubo_settings WHERE key = ?').get(key)?.value;
  const hidden = () => SPACES.filter((s) => setting(`hide:${s}`) === '1');
  const uploadsOpen = () => setting('uploads') === '1'; // ნაგულისხმევად ვიდეოს მხოლოდ ადმინი ტვირთავს
  // დახურული სივრცე ჩვეულებრივ მომხმარებელს არ ეხსნება.
  const needOpen = (space, me) => { if (setting(`hide:${space}`) === '1' && !isAdmin(me.id)) throw new Fail(403, 'ეს სივრცე დროებით დახურულია'); };

  // ---- ფილმები და სერიალები ----
  const FILM = `SELECT f.id, f.title, f.about, f.year, f.genre, f.kind, f.top, f.poster, f.wide, f.minutes, f.age, f.source, f.ref, f.created,
    (SELECT COUNT(*) FROM episodes e WHERE e.film_id = f.id) AS episodes FROM films f`;
  const film = (id) => {
    const f = Number.isSafeInteger(Number(id)) && q(`${FILM} WHERE f.id = ?`).get(Number(id));
    if (!f) throw new Fail(404, 'ფილმი ვერ მოიძებნა');
    return f;
  };
  const line = (v, max) => String(v || '').replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]+/g, ' ').trim().slice(0, max);
  const link = (value) => {
    const found = parseFilm(value);
    if (!found) throw new Fail(400, 'ჩასვი YouTube-ის ან Internet Archive-ის ბმული');
    return found;
  };
  function removeFilm(f) {
    for (const table of ['episodes', 'collection_films', 'watched']) q(`DELETE FROM ${table} WHERE film_id = ?`).run(f.id);
    q('DELETE FROM films WHERE id = ?').run(f.id);
    for (const name of [f.poster, f.wide]) if (name) removeFile(name);
  }
  function catalog(me) {
    const films = q(`${FILM} ORDER BY f.id DESC LIMIT 600`).all();
    const episodes = q(`SELECT e.id, e.film_id AS film, e.season, e.number, e.title, e.created FROM episodes e ORDER BY e.created DESC, e.id DESC LIMIT 24`).all();
    const recent = q(`SELECT w.film_id AS film, w.episode_id AS episode, e.season, e.number FROM watched w
      LEFT JOIN episodes e ON e.id = w.episode_id WHERE w.user_id = ? ORDER BY w.at DESC LIMIT 20`).all(me.id);
    const inside = q('SELECT film_id FROM collection_films WHERE collection_id = ? ORDER BY film_id DESC');
    const collections = q('SELECT id, name FROM collections ORDER BY id DESC LIMIT 100').all()
      .map((c) => ({ ...c, films: inside.all(c.id).map((r) => r.film_id) }));
    return { films, episodes, recent, collections, admin: isAdmin(me.id) };
  }

  // ---- ვიდეო ----
  const VIDEO = `SELECT v.id, v.file, v.caption, v.created, v.user_id, u.username, u.name, u.avatar,
    (SELECT COUNT(*) FROM video_likes l WHERE l.video_id = v.id) AS likes,
    EXISTS(SELECT 1 FROM video_likes l WHERE l.video_id = v.id AND l.user_id = ?1) AS liked,
    (SELECT COUNT(*) FROM video_comments c JOIN users cu ON cu.id = c.user_id WHERE c.video_id = v.id AND cu.banned IS NULL
      AND c.user_id NOT IN (SELECT blocked_id FROM blocks WHERE user_id = ?1)) AS comments
    FROM videos v JOIN users u ON u.id = v.user_id
    WHERE u.banned IS NULL AND u.deleted IS NULL
      AND v.user_id NOT IN (SELECT blocked_id FROM blocks WHERE user_id = ?1)
      AND v.user_id NOT IN (SELECT user_id FROM blocks WHERE blocked_id = ?1)`;
  function video(id, me) {
    const v = Number.isSafeInteger(Number(id)) && q(`${VIDEO} AND v.id = ?2`).get(me.id, Number(id));
    if (!v) throw new Fail(404, 'ვიდეო ვერ მოიძებნა');
    return v;
  }
  function removeVideo(v) {
    for (const table of ['video_likes', 'video_comments', 'video_reports']) q(`DELETE FROM ${table} WHERE video_id = ?`).run(v.id);
    q('DELETE FROM videos WHERE id = ?').run(v.id);
    fs.rm(path.join(VIDEOS, v.file), { force: true }, () => {});
  }

  async function upload(req, res, url, me) {
    needOpen('video', me);
    if (!uploadsOpen() && !isAdmin(me.id)) throw new Fail(403, 'ვიდეოს ატვირთვა ახლა მხოლოდ ადმინს შეუძლია');
    limit(`video:${me.id}`, 10, 86400000);
    const declared = Number(req.headers['content-length']) || 0;
    if (declared > VIDEO_MAX) throw new Fail(413, 'ვიდეო 40 MB-ზე დიდია');
    const used = q('SELECT COALESCE(SUM(size), 0) AS n FROM videos').get().n;
    const disk = fs.statfsSync(VIDEOS);
    if (used + declared > VIDEOS_TOTAL || disk.bavail * disk.bsize < DISK_RESERVE + declared) throw new Fail(507, 'სერვერზე ადგილი აღარ არის');
    const caption = String(url.searchParams.get('caption') || '').replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]+/g, ' ').trim().slice(0, 300);
    const temp = path.join(VIDEOS, `${crypto.randomBytes(16).toString('hex')}.part`);
    const space = quota.hold(me, declared);
    const { size, head } = await receive(req, temp, Math.min(VIDEO_MAX, space.left), space.left < VIDEO_MAX ? quota.FULL : 'ვიდეო 40 MB-ზე დიდია').finally(space.release);
    const type = videoType(head);
    if (!type) { fs.rmSync(temp, { force: true }); throw new Fail(400, 'მხოლოდ MP4 ან WebM ვიდეო'); }
    const file = `${crypto.randomBytes(16).toString('hex')}.${type}`;
    await scrubPlace(temp);
    fs.renameSync(temp, path.join(VIDEOS, file));
    const id = Number(q('INSERT INTO videos(user_id, file, size, caption, created) VALUES(?,?,?,?,?)').run(me.id, file, size, caption, Date.now()).lastInsertRowid);
    return send(res, 200, { video: video(id, me) });
  }

  // ---- არხები ----
  function channels(prefix, me) {
    const rows = q(`SELECT r.id, r.official AS key, r.name, r.emoji, r.about,
        (SELECT COUNT(*) FROM members WHERE room_id = r.id) AS members, mb.user_id IS NOT NULL AS joined,
        m.body, m.photo, m.voice, m.file, m.deleted, m.created, u.name AS sender_name,
        CASE WHEN mb.user_id IS NULL THEN 0 ELSE (SELECT COUNT(*) FROM messages x WHERE x.group_id = r.id AND x.id > mb.last_read AND x.sender != ?1
          AND x.deleted IS NULL AND x.sender NOT IN (SELECT blocked_id FROM blocks WHERE user_id = ?1)) END AS unread
      FROM rooms r LEFT JOIN members mb ON mb.room_id = r.id AND mb.user_id = ?1
        LEFT JOIN messages m ON m.id = (SELECT MAX(id) FROM messages WHERE group_id = r.id AND sender NOT IN (SELECT blocked_id FROM blocks WHERE user_id = ?1))
        LEFT JOIN users u ON u.id = m.sender
      WHERE r.official LIKE ?2 AND r.id NOT IN (SELECT room_id FROM bans WHERE user_id = ?1) ORDER BY r.id`).all(me.id, `${prefix}:%`);
    return rows.map(({ body, photo, voice, file, deleted, created, sender_name, ...c }) => ({ ...c,
      last: created ? { name: sender_name, created, kind: deleted ? 'deleted' : photo ? 'photo' : voice ? 'voice' : file ? 'file' : 'text',
        body: deleted ? '' : String(body || '').slice(0, 80) } : null }));
  }
  const channel = (id) => {
    const r = Number.isSafeInteger(Number(id)) && q('SELECT id, official FROM rooms WHERE id = ? AND official IS NOT NULL').get(Number(id));
    if (!r) throw new Fail(404, 'არხი ვერ მოიძებნა');
    return r;
  };

  const music = musicModule({ db, q, Fail, limit, push, send, readJson, readBody, data, safety, receive, sendFile, imageType, saveFile, removeFile, photos,
    isAdmin, needAdmin, needOpen });

  async function handle(route, req, res, url, me) {
    if (!url.pathname.startsWith('/api/nubo/')) return false;
    if (url.pathname === '/api/nubo/music' || url.pathname.startsWith('/api/nubo/music/')) return music.handle(route, req, res, url, me);
    const media = req.method === 'GET' && /^\/api\/nubo\/media\/([a-f0-9]{32}\.(mp4|webm))$/.exec(url.pathname);
    if (media) {
      if (!q('SELECT 1 FROM videos WHERE file = ?').get(media[1])) throw new Fail(404, 'ვერ მოიძებნა');
      return sendFile(req, res, path.join(VIDEOS, media[1]), { 'Content-Type': `video/${media[2]}`, 'Content-Security-Policy': "sandbox; default-src 'none'" });
    }
    const art = req.method === 'GET' && /^\/api\/nubo\/poster\/([a-f0-9]{32}\.(jpg|png))$/.exec(url.pathname);
    if (art) {
      if (!q('SELECT 1 FROM films WHERE poster = ? OR wide = ?').get(art[1], art[1])) throw new Fail(404, 'ვერ მოიძებნა');
      return sendFile(req, res, path.join(photos, art[1]));
    }
    if (route === 'GET /api/nubo/spaces') {
      return send(res, 200, { hidden: hidden(), uploads: uploadsOpen(), unread: unread(me), admin: isAdmin(me.id) });
    }
    if (route === 'GET /api/nubo/channels') {
      const group = url.searchParams.get('group') === 'l' ? 'l' : 'c';
      needOpen(group === 'l' ? 'lang' : 'lounge', me);
      return send(res, 200, { channels: channels(group, me), admin: isAdmin(me.id) });
    }
    if (route === 'GET /api/nubo/videos') {
      needOpen('video', me);
      const flags = { admin: isAdmin(me.id), upload: uploadsOpen() || isAdmin(me.id) };
      const one = url.searchParams.get('id');
      if (one) return send(res, 200, { videos: [video(one, me)], more: false, ...flags });
      const before = Number(url.searchParams.get('before')) || Number.MAX_SAFE_INTEGER;
      const videos = q(`${VIDEO} AND v.id < ?2 ORDER BY v.id DESC LIMIT 8`).all(me.id, before);
      return send(res, 200, { videos, more: videos.length === 8, ...flags });
    }
    if (route === 'GET /api/nubo/videos/comments') {
      const v = video(url.searchParams.get('id'), me);
      const comments = q(`SELECT c.id, c.body, c.created, c.user_id, u.username, u.name, u.avatar FROM video_comments c JOIN users u ON u.id = c.user_id
        WHERE c.video_id = ?1 AND u.banned IS NULL AND c.user_id NOT IN (SELECT blocked_id FROM blocks WHERE user_id = ?2)
        ORDER BY c.id DESC LIMIT 100`).all(v.id, me.id);
      return send(res, 200, { comments: comments.reverse() });
    }
    if (route === 'GET /api/nubo/films') {
      needOpen('cinema', me);
      return send(res, 200, catalog(me));
    }
    if (route === 'GET /api/nubo/film') {
      needOpen('cinema', me);
      const f = film(url.searchParams.get('id'));
      const episodes = q('SELECT id, season, number, title, source, ref FROM episodes WHERE film_id = ? ORDER BY season, number, id').all(f.id);
      const watched = q('SELECT episode_id FROM watched WHERE user_id = ? AND film_id = ?').get(me.id, f.id);
      return send(res, 200, { film: f, episodes, watched: watched ? watched.episode_id : null, admin: isAdmin(me.id) });
    }
    if (route === 'GET /api/nubo/learned') {
      const lang = url.searchParams.get('lang');
      return send(res, 200, { words: q('SELECT word FROM learned WHERE user_id = ? AND lang = ?').all(me.id, String(lang)).map((w) => w.word) });
    }
    if (route === 'GET /api/nubo/reports') {
      needAdmin(me);
      const reports = q(`SELECT r.id, r.reason, r.created, r.video_id AS video, v.caption, a.username AS reporter, u.username AS author
        FROM video_reports r JOIN videos v ON v.id = r.video_id JOIN users a ON a.id = r.reporter JOIN users u ON u.id = v.user_id
        WHERE r.done IS NULL ORDER BY r.id DESC LIMIT 100`).all();
      return send(res, 200, { reports });
    }
    if (req.method !== 'POST') return false;
    if (route === 'POST /api/nubo/videos') return upload(req, res, url, me);
    // პოსტერი და განიერი კადრი ნედლი ფაილებია, ამიტომ JSON-ის წაკითხვამდე.
    const picture = /^POST \/api\/nubo\/films\/(poster|wide)$/.exec(route);
    if (picture) {
      needAdmin(me);
      const column = picture[1]; // მხოლოდ 'poster' ან 'wide'
      const f = film(url.searchParams.get('id'));
      const raw = await readBody(req, 1024 * 1024);
      const ext = imageType(raw);
      if (!ext) throw new Fail(400, 'მხოლოდ JPG ან PNG ფოტო');
      const name = saveFile(raw, ext);
      q(`UPDATE films SET ${column} = ? WHERE id = ?`).run(name, f.id);
      if (f[column]) removeFile(f[column]);
      return send(res, 200, { [column]: name });
    }

    const b = await readJson(req);
    limit(`nubo:${me.id}`, 120, 60000);

    if (route === 'POST /api/nubo/channels/open') {
      const r = channel(b.id);
      if (q('SELECT 1 FROM bans WHERE room_id = ? AND user_id = ?').get(r.id, me.id)) throw new Fail(404, 'არხი ვერ მოიძებნა');
      if (!q('SELECT 1 FROM members WHERE room_id = ? AND user_id = ?').get(r.id, me.id)) {
        addMember(r.id, me.id, true);
        groupChanged(r.id, [me.id]);
      }
      return send(res, 200, { id: r.id });
    }
    if (route === 'POST /api/nubo/channels') {
      needAdmin(me);
      const name = String(b.name || '').trim();
      const about = String(b.about || '').trim();
      const emoji = [...new Intl.Segmenter().segment(String(b.emoji || '').trim())][0]?.segment || '💬';
      if (!name || name.length > 40) throw new Fail(400, 'ჩაწერე არხის სახელი (მაქს. 40 სიმბოლო)');
      if (about.length > 120) throw new Fail(400, 'აღწერა მაქს. 120 სიმბოლოა');
      return send(res, 200, { id: createChannel(`c:${crypto.randomBytes(6).toString('hex')}`, emoji.slice(0, 16), name, about) });
    }
    if (route === 'POST /api/nubo/channels/delete') {
      needAdmin(me);
      const r = channel(b.id);
      if (!r.official.startsWith('c:')) throw new Fail(400, 'არასწორი მოთხოვნა');
      const ids = memberIds(r.id);
      destroyRoom(r.id);
      for (const id of ids) push(id, 'group', { id: r.id });
      return send(res, 200, {});
    }
    if (route === 'POST /api/nubo/videos/like') {
      const v = video(b.id, me);
      if (b.on) q('INSERT OR IGNORE INTO video_likes(video_id, user_id) VALUES(?,?)').run(v.id, me.id);
      else q('DELETE FROM video_likes WHERE video_id = ? AND user_id = ?').run(v.id, me.id);
      return send(res, 200, { likes: video(v.id, me).likes });
    }
    if (route === 'POST /api/nubo/videos/comment') {
      const v = video(b.id, me);
      if (safety.hasBlocked(v.user_id, me.id)) throw new Fail(403, 'ამის უფლება არ გაქვს');
      const body = String(b.body || '').trim();
      if (!body || body.length > 500) throw new Fail(400, 'კომენტარი ცარიელია ან ძალიან გრძელია');
      limit(`comment:${me.id}`, 10, 60000);
      q('INSERT INTO video_comments(video_id, user_id, body, created) VALUES(?,?,?,?)').run(v.id, me.id, body, Date.now());
      return send(res, 200, {});
    }
    if (route === 'POST /api/nubo/videos/comment/delete') {
      // კომენტარს შლის ავტორი, ვიდეოს პატრონი ან ადმინი.
      const c = q('SELECT c.id, c.user_id, v.user_id AS owner FROM video_comments c JOIN videos v ON v.id = c.video_id WHERE c.id = ?').get(Number(b.id) || 0);
      if (!c || (c.user_id !== me.id && c.owner !== me.id && !isAdmin(me.id))) throw new Fail(404, 'ვერ მოიძებნა');
      q('DELETE FROM video_comments WHERE id = ?').run(c.id);
      return send(res, 200, {});
    }
    if (route === 'POST /api/nubo/videos/delete') {
      const v = q('SELECT id, file, user_id FROM videos WHERE id = ?').get(Number(b.id) || 0);
      if (!v || (v.user_id !== me.id && !isAdmin(me.id))) throw new Fail(404, 'ვიდეო ვერ მოიძებნა');
      removeVideo(v);
      return send(res, 200, {});
    }
    if (route === 'POST /api/nubo/videos/report') {
      const v = video(b.id, me);
      if (!REASONS.includes(b.reason) || v.user_id === me.id) throw new Fail(400, 'არასწორი მოთხოვნა');
      limit(`video-report:${me.id}`, 10, 86400000);
      if (!q('SELECT 1 FROM video_reports WHERE video_id = ? AND reporter = ? AND done IS NULL').get(v.id, me.id)) {
        q('INSERT INTO video_reports(video_id, reporter, reason, created) VALUES(?,?,?,?)').run(v.id, me.id, b.reason, Date.now());
      }
      return send(res, 200, {});
    }
    if (route === 'POST /api/nubo/reports/done') {
      needAdmin(me);
      q('UPDATE video_reports SET done = ? WHERE id = ? AND done IS NULL').run(Date.now(), Number(b.id) || 0);
      return send(res, 200, {});
    }
    // ფილმი ან სერიალი: id-ით რედაქტირება, უიმისოდ ახლის დამატება.
    if (route === 'POST /api/nubo/films') {
      needAdmin(me);
      const old = b.id ? film(b.id) : null;
      const kind = old ? old.kind : b.kind === 'series' ? 'series' : 'film';
      const title = line(b.title, 200);
      const about = String(b.about || '').trim();
      if (!title || title.length > 80) throw new Fail(400, 'ჩაწერე ფილმის სახელი (მაქს. 80 სიმბოლო)');
      if (about.length > 500) throw new Fail(400, 'აღწერა მაქს. 500 სიმბოლოა');
      const year = /^(19|20)\d\d$/.test(String(b.year || '').trim()) ? String(b.year).trim() : null;
      // სერიალს თავისი ბმული არ აქვს: ბმულები ეპიზოდებზეა.
      const where = kind === 'series' ? { source: '', ref: '' } : old && !b.link ? old : link(b.link);
      const minutes = Math.floor(Number(b.minutes)) || 0;
      const age = /^\d{1,2}\+$/.test(String(b.age || '').trim()) ? String(b.age).trim() : null;
      const values = [title, about || null, year, line(b.genre, 30) || null, where.source, where.ref, minutes > 0 && minutes < 1000 ? minutes : null, age];
      if (old) {
        q('UPDATE films SET title = ?, about = ?, year = ?, genre = ?, source = ?, ref = ?, minutes = ?, age = ? WHERE id = ?').run(...values, old.id);
        return send(res, 200, { id: old.id });
      }
      const added = q('INSERT INTO films(title, about, year, genre, source, ref, minutes, age, kind, created) VALUES(?,?,?,?,?,?,?,?,?,?)').run(...values, kind, Date.now());
      return send(res, 200, { id: Number(added.lastInsertRowid) });
    }
    if (route === 'POST /api/nubo/films/top') {
      needAdmin(me);
      q('UPDATE films SET top = ? WHERE id = ?').run(b.on ? Date.now() : null, film(b.id).id);
      return send(res, 200, {});
    }
    const unpicture = /^POST \/api\/nubo\/films\/(poster|wide)\/remove$/.exec(route);
    if (unpicture) {
      needAdmin(me);
      const column = unpicture[1];
      const f = film(b.id);
      q(`UPDATE films SET ${column} = NULL WHERE id = ?`).run(f.id);
      if (f[column]) removeFile(f[column]);
      return send(res, 200, {});
    }
    if (route === 'POST /api/nubo/films/delete') {
      needAdmin(me);
      removeFilm(film(b.id));
      return send(res, 200, {});
    }
    if (route === 'POST /api/nubo/episodes') {
      needAdmin(me);
      const f = film(b.film);
      if (f.kind !== 'series') throw new Fail(400, 'არასწორი მოთხოვნა');
      const season = Number(b.season);
      const number = Number(b.number);
      if (![season, number].every((n) => Number.isInteger(n) && n >= 1 && n <= 999)) throw new Fail(400, 'ჩაწერე სეზონი და სერიის ნომერი');
      if (q('SELECT 1 FROM episodes WHERE film_id = ? AND season = ? AND number = ?').get(f.id, season, number)) throw new Fail(409, 'ეს სერია უკვე დამატებულია');
      const where = link(b.link);
      q('INSERT INTO episodes(film_id, season, number, title, source, ref, created) VALUES(?,?,?,?,?,?,?)')
        .run(f.id, season, number, line(b.title, 80), where.source, where.ref, Date.now());
      return send(res, 200, {});
    }
    if (route === 'POST /api/nubo/episodes/delete') {
      needAdmin(me);
      q('DELETE FROM episodes WHERE id = ?').run(Number(b.id) || 0);
      q('UPDATE watched SET episode_id = 0 WHERE episode_id = ?').run(Number(b.id) || 0);
      return send(res, 200, {});
    }
    if (route === 'POST /api/nubo/collections') {
      needAdmin(me);
      let id = Number(b.id) || 0;
      if (b.name !== undefined || !id) {
        const name = line(b.name, 200);
        if (!name || name.length > 40) throw new Fail(400, 'ჩაწერე კოლექციის სახელი (მაქს. 40 სიმბოლო)');
        if (id) q('UPDATE collections SET name = ? WHERE id = ?').run(name, id);
        else id = Number(q('INSERT INTO collections(name, created) VALUES(?,?)').run(name, Date.now()).lastInsertRowid);
      }
      if (!q('SELECT 1 FROM collections WHERE id = ?').get(id)) throw new Fail(404, 'ვერ მოიძებნა');
      if (Array.isArray(b.films)) {
        q('DELETE FROM collection_films WHERE collection_id = ?').run(id);
        const add = q('INSERT OR IGNORE INTO collection_films(collection_id, film_id) SELECT ?, id FROM films WHERE id = ?');
        for (const f of b.films.slice(0, 600)) add.run(id, Number(f) || 0);
      }
      return send(res, 200, { id });
    }
    if (route === 'POST /api/nubo/collections/delete') {
      needAdmin(me);
      q('DELETE FROM collection_films WHERE collection_id = ?').run(Number(b.id) || 0);
      q('DELETE FROM collections WHERE id = ?').run(Number(b.id) || 0);
      return send(res, 200, {});
    }
    if (route === 'POST /api/nubo/watched') {
      needOpen('cinema', me);
      const f = film(b.film);
      const episode = b.episode ? q('SELECT id FROM episodes WHERE id = ? AND film_id = ?').get(Number(b.episode) || 0, f.id)?.id || 0 : 0;
      q('INSERT OR REPLACE INTO watched(user_id, film_id, episode_id, at) VALUES(?,?,?,?)').run(me.id, f.id, episode, Date.now());
      return send(res, 200, {});
    }
    if (route === 'POST /api/nubo/watched/clear') {
      q('DELETE FROM watched WHERE user_id = ?').run(me.id);
      return send(res, 200, {});
    }
    if (route === 'POST /api/nubo/settings') {
      needAdmin(me);
      const set = (key, on) => q('INSERT OR REPLACE INTO nubo_settings(key, value) VALUES(?,?)').run(key, on ? '1' : '0');
      if (SPACES.includes(b.space)) set(`hide:${b.space}`, !b.shown);
      if (typeof b.uploads === 'boolean') set('uploads', b.uploads);
      return send(res, 200, { hidden: hidden(), uploads: uploadsOpen() });
    }
    if (route === 'POST /api/nubo/learned') {
      const word = String(b.word || '');
      if (!LANGS.includes(b.lang) || !/^[a-z]{1,12}\.\d{1,3}$/.test(word)) throw new Fail(400, 'არასწორი მოთხოვნა');
      if (b.on) q('INSERT OR IGNORE INTO learned(user_id, lang, word) VALUES(?,?,?)').run(me.id, b.lang, word);
      else q('DELETE FROM learned WHERE user_id = ? AND lang = ? AND word = ?').run(me.id, b.lang, word);
      return send(res, 200, {});
    }
    return false;
  }

  // ანგარიშის წაშლა: ვიდეოები, მოწონებები, კომენტარები და სწავლის პროგრესი.
  function forget(userId) {
    music.forget(userId);
    for (const v of q('SELECT id, file FROM videos WHERE user_id = ?').all(userId)) removeVideo(v);
    for (const table of ['video_likes', 'video_comments', 'learned', 'watched']) q(`DELETE FROM ${table} WHERE user_id = ?`).run(userId);
    q('DELETE FROM video_reports WHERE reporter = ?').run(userId);
  }

  // Nubo-ს არხების წაუკითხავი (დადუმებული არ ითვლება) — ნავიგაციის მრიცხველისთვის.
  function unread(me, muted = () => false) {
    if (setting('hide:lounge') === '1') return 0;
    return [...channels('c', me), ...channels('l', me)].reduce((sum, c) => sum + (muted(c.id) ? 0 : c.unread), 0);
  }

  // გლობალური ძიება: Nubo-ს არხები და ფილმები (დამალული სივრცე არ ჩანს).
  function search(me, term) {
    const open = (key) => isAdmin(me.id) || setting(`hide:${key}`) !== '1';
    const has = (text) => !term || String(text || '').toLowerCase().includes(term);
    return {
      channels: open('lounge') ? channels('c', me).filter((c) => has(c.name)).map((c) => ({ id: c.id, name: c.name, emoji: c.emoji })) : [],
      films: open('cinema') ? q('SELECT id, title, year, genre, kind, source, ref, poster, wide FROM films ORDER BY id DESC').all()
        .filter((f) => has(f.title) || (term && has(f.genre))).slice(0, 30) : [],
    };
  }

  // ერთად ყურებისთვის: რას ვუყურებთ (ფილმი ან სერია).
  function watchable(me, filmId, episodeId) {
    needOpen('cinema', me);
    const f = film(filmId);
    if (f.kind !== 'series') return { source: f.source, ref: f.ref, title: f.title };
    const e = q('SELECT season, number, source, ref FROM episodes WHERE film_id = ? AND id = ?').get(f.id, episodeId);
    if (!e) throw new Fail(404, 'ფილმი ვერ მოიძებნა');
    return { source: e.source, ref: e.ref, title: `${f.title} · ${e.season}×${e.number}` };
  }

  return { handle, forget, unread, search, watchable, open: needOpen };
};
module.exports.parseFilm = parseFilm;
