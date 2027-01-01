'use strict';
// მდებარეობის გაზიარება: ნაგულისხმევად გამორთული. ადამიანი თვითონ ირჩევს, ვინ დაინახოს
// (არჩეულებმა, მეგობრებმა თუ ყველამ) და რამდენ ხანს. ინახება მხოლოდ ბოლო წერტილი.
const MINUTES = [15, 60, 480, 0]; // 0: უვადო, სანამ თვითონ არ გამორთავს
const FOREVER = 4102444800000;
const AUDIENCES = ['picked', 'friends', 'all'];

module.exports = ({ db, q, Fail, limit, push, send, readJson, peer, safety }) => {
  db.exec(`CREATE TABLE IF NOT EXISTS shares(user_id INTEGER NOT NULL, viewer_id INTEGER NOT NULL, until INTEGER NOT NULL, PRIMARY KEY(user_id, viewer_id));
    CREATE TABLE IF NOT EXISTS positions(user_id INTEGER PRIMARY KEY, lat REAL NOT NULL, lon REAL NOT NULL, acc INTEGER NOT NULL, updated INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS beacons(user_id INTEGER PRIMARY KEY, mode TEXT NOT NULL, until INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS beacon_seen(user_id INTEGER NOT NULL, viewer_id INTEGER NOT NULL, PRIMARY KEY(user_id, viewer_id));`);
  // seen: ნახა თუ არა მიმღებმა რუკაზე ახალი გაზიარება.
  if (!q('PRAGMA table_info(shares)').all().some((c) => c.name === 'seen')) db.exec('ALTER TABLE shares ADD COLUMN seen INTEGER');

  // მეგობარი: ვისთანაც ორივემ მიწერეთ ერთმანეთს. ცალმხრივი წერილი საკმარისი არ არის,
  // თორემ უცნობი ერთი შეტყობინებით დაინახავდა, სად ხარ.
  const wrote = (a, b) => !!q('SELECT 1 FROM messages WHERE group_id IS NULL AND sender = ? AND recipient = ? LIMIT 1').get(a, b);
  const mutual = (a, b) => wrote(a, b) && wrote(b, a);
  const friendsOf = (userId) => q(`SELECT DISTINCT m.recipient AS id FROM messages m JOIN users u ON u.id = m.recipient
    WHERE m.group_id IS NULL AND m.sender = ?1 AND m.recipient != ?1 AND u.deleted IS NULL AND u.banned IS NULL
    AND EXISTS(SELECT 1 FROM messages r WHERE r.group_id IS NULL AND r.sender = m.recipient AND r.recipient = ?1)`)
    .all(userId).map((r) => r.id).filter((id) => !safety.between(userId, id));

  const beacon = (userId) => q('SELECT mode, until FROM beacons WHERE user_id = ? AND until > ?').get(userId, Date.now());
  // „ყველას“ და „მეგობრებს“ გაზიარებები, რომლებსაც ეს ადამიანი ხედავს.
  const beaconsFor = (me) => q(`SELECT u.id, u.username, u.name, u.avatar, p.lat, p.lon, p.acc, p.updated, b.until, b.mode FROM beacons b
    JOIN users u ON u.id = b.user_id JOIN positions p ON p.user_id = b.user_id
    WHERE b.user_id != ? AND b.until > ? AND u.banned IS NULL AND u.deleted IS NULL ORDER BY p.updated DESC LIMIT 500`)
    .all(me, Date.now()).filter((b) => !safety.between(b.id, me) && (b.mode === 'all' || mutual(b.id, me)));
  function unseen(userId) {
    const ids = new Set(q('SELECT user_id FROM shares WHERE viewer_id = ? AND seen IS NULL AND until > ?').all(userId, Date.now()).map((r) => r.user_id));
    // „ყველას“ გაზიარებაზე მრიცხველი არ ინთება, მეგობრისაზე — კი.
    for (const b of beaconsFor(userId)) {
      if (b.mode === 'friends' && !q('SELECT 1 FROM beacon_seen WHERE user_id = ? AND viewer_id = ?').get(b.id, userId)) ids.add(b.id);
    }
    return ids.size;
  }

  const viewers = (userId) => q('SELECT viewer_id FROM shares WHERE user_id = ? AND until > ?').all(userId, Date.now()).map((r) => r.viewer_id);
  // ვის ეცნობოს. „ყველას“ შემთხვევაში წერტილის ყოველ განახლებაზე არ ვაცნობებთ (რუკა თვითონ კითხულობს წუთში ერთხელ).
  function audience(userId, everyone) {
    const b = beacon(userId);
    const ids = new Set(viewers(userId));
    if (b?.mode === 'friends') friendsOf(userId).forEach((id) => ids.add(id));
    if (b?.mode === 'all' && everyone) q('SELECT id FROM users WHERE id != ?').all(userId).forEach((r) => ids.add(r.id));
    return [...ids];
  }
  const changed = (ids) => ids.forEach((id) => push(id, 'location', {}));
  // წერტილი რჩება მხოლოდ მანამ, სანამ ვინმეს უზიარებ.
  const prune = () => db.exec('DELETE FROM positions WHERE user_id NOT IN (SELECT user_id FROM shares) AND user_id NOT IN (SELECT user_id FROM beacons)');
  function clear(userId) {
    const ids = audience(userId, true);
    q('DELETE FROM shares WHERE user_id = ?').run(userId);
    q('DELETE FROM beacons WHERE user_id = ?').run(userId);
    q('DELETE FROM beacon_seen WHERE user_id = ?').run(userId);
    return ids;
  }
  function stop(userId) {
    const ids = clear(userId);
    q('DELETE FROM positions WHERE user_id = ?').run(userId);
    if (ids.length) changed([...ids, userId]);
  }
  function sweep() {
    const now = Date.now();
    const gone = q('SELECT user_id, viewer_id FROM shares WHERE until <= ?').all(now);
    const over = q('SELECT user_id FROM beacons WHERE until <= ?').all(now);
    if (!gone.length && !over.length) return;
    const ids = new Set(gone.flatMap((r) => [r.user_id, r.viewer_id]));
    for (const { user_id } of over) [user_id, ...audience(user_id, true)].forEach((id) => ids.add(id));
    q('DELETE FROM shares WHERE until <= ?').run(now);
    q('DELETE FROM beacons WHERE until <= ?').run(now);
    db.exec('DELETE FROM beacon_seen WHERE user_id NOT IN (SELECT user_id FROM beacons)');
    prune();
    changed([...ids]);
  }
  sweep();
  setInterval(sweep, 30000).unref();

  function point(b) {
    const lat = Number(b.lat);
    const lon = Number(b.lon);
    if (typeof b.lat !== 'number' || typeof b.lon !== 'number' || !(Math.abs(lat) <= 90) || !(Math.abs(lon) <= 180)) throw new Fail(400, 'არასწორი მოთხოვნა');
    return [lat, lon, Math.min(100000, Math.max(0, Math.round(Number(b.acc) || 0)))];
  }
  // მხოლოდ ისინი, ვისთანაც პირადი მიმოწერა გაქვს (SOS-ისთვის).
  const talked = (a, b) => wrote(a, b) || wrote(b, a);
  const endsAt = (minutes) => (minutes ? Date.now() + minutes * 60000 : FOREVER);
  function add(userId, ids, until) {
    for (const id of ids) {
      q('INSERT INTO shares(user_id, viewer_id, until) VALUES(?,?,?) ON CONFLICT(user_id, viewer_id) DO UPDATE SET until = max(until, excluded.until)').run(userId, id, until);
    }
  }
  // SOS: არსებულ გაზიარებას არ წყვეტს, მხოლოდ ამატებს.
  function start(userId, ids, minutes, p) {
    const until = endsAt(minutes);
    save(userId, p);
    add(userId, ids, until);
    changed([...ids, userId]);
    return until;
  }
  function cut(a, b) {
    q('DELETE FROM shares WHERE (user_id = ?1 AND viewer_id = ?2) OR (user_id = ?2 AND viewer_id = ?1)').run(a, b);
    q('DELETE FROM beacon_seen WHERE (user_id = ?1 AND viewer_id = ?2) OR (user_id = ?2 AND viewer_id = ?1)').run(a, b);
    prune();
    changed([a, b]);
  }
  function forget(userId) {
    stop(userId);
    const from = q('SELECT user_id FROM shares WHERE viewer_id = ?').all(userId).map((r) => r.user_id);
    q('DELETE FROM shares WHERE viewer_id = ?').run(userId);
    q('DELETE FROM beacon_seen WHERE viewer_id = ?').run(userId);
    prune();
    changed(from);
  }
  const save = (userId, [lat, lon, acc]) => q('INSERT OR REPLACE INTO positions(user_id, lat, lon, acc, updated) VALUES(?,?,?,?,?)').run(userId, lat, lon, acc, Date.now());

  async function handle(route, req, res, url, me) {
    if (route === 'GET /api/location') {
      sweep();
      const now = Date.now();
      const to = q(`SELECT u.id, u.username, u.name, u.avatar, s.until FROM shares s JOIN users u ON u.id = s.viewer_id WHERE s.user_id = ? AND s.until > ?`).all(me.id, now);
      const own = beacon(me.id);
      const mine = own || to.length ? {
        mode: own?.mode || 'picked',
        until: Math.max(own?.until || 0, ...to.map((u) => u.until)),
        viewers: to.map(({ until, ...u }) => u),
      } : null;
      const people = new Map();
      const direct = q(`SELECT u.id, u.username, u.name, u.avatar, p.lat, p.lon, p.acc, p.updated, s.until FROM shares s
        JOIN users u ON u.id = s.user_id JOIN positions p ON p.user_id = s.user_id WHERE s.viewer_id = ? AND s.until > ?`).all(me.id, now);
      for (const { mode, ...p } of beaconsFor(me.id)) people.set(p.id, p);
      for (const p of direct) people.set(p.id, { ...p, until: Math.max(p.until, people.get(p.id)?.until || 0) });
      return send(res, 200, { mine, people: [...people.values()], friends: friendsOf(me.id).length });
    }
    if (route === 'POST /api/location/seen') {
      q('UPDATE shares SET seen = 1 WHERE viewer_id = ?').run(me.id);
      for (const b of beaconsFor(me.id)) q('INSERT OR IGNORE INTO beacon_seen(user_id, viewer_id) VALUES(?,?)').run(b.id, me.id);
      return send(res, 200, {});
    }
    if (route === 'POST /api/location/share') {
      const b = await readJson(req);
      const mode = b.audience || 'picked';
      if (!MINUTES.includes(b.minutes) || !AUDIENCES.includes(mode)) throw new Fail(400, 'არასწორი მოთხოვნა');
      let ids = [];
      if (mode === 'picked') {
        if (!Array.isArray(b.to)) throw new Fail(400, 'არასწორი მოთხოვნა');
        ids = [...new Set(b.to.map(Number))];
        if (!ids.length || ids.length > 20) throw new Fail(400, 'აირჩიე 1-დან 20 ადამიანამდე');
        for (const id of ids) {
          if (id === me.id) throw new Fail(400, 'არასწორი მოთხოვნა');
          peer(id, me.id);
          safety.allow(me.id, id);
        }
      } else if (mode === 'friends' && !friendsOf(me.id).length) {
        throw new Fail(400, 'ჯერ მეგობარი არ გყავს: მიწერე ვინმეს და დაელოდე პასუხს');
      }
      const p = point(b);
      limit(`share:${me.id}`, 20, 600000);
      const before = clear(me.id); // ახალი არჩევანი ძველს ცვლის
      const until = endsAt(b.minutes);
      save(me.id, p);
      if (mode === 'picked') add(me.id, ids, until);
      else q('INSERT INTO beacons(user_id, mode, until) VALUES(?,?,?)').run(me.id, mode, until);
      changed([...new Set([...before, ...audience(me.id, true), me.id])]);
      return send(res, 200, { until });
    }
    if (route === 'POST /api/location') {
      const p = point(await readJson(req));
      limit(`pos:${me.id}`, 30, 60000);
      sweep();
      if (!beacon(me.id) && !viewers(me.id).length) return send(res, 200, { sharing: false });
      save(me.id, p);
      changed(audience(me.id, false));
      return send(res, 200, { sharing: true });
    }
    if (route === 'POST /api/location/stop') {
      stop(me.id);
      return send(res, 200, {});
    }
    return false;
  }

  return { handle, stop, start, point, talked, cut, forget, unseen };
};
