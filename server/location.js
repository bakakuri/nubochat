'use strict';
// მდებარეობის გაზიარება: ნაგულისხმევად გამორთული, მხოლოდ არჩეულ ადამიანებთან და ვადით.
// ინახება მხოლოდ ბოლო წერტილი; გაზიარების დასრულებისას ისიც იშლება.
const MINUTES = [15, 60, 480];

module.exports = ({ db, q, Fail, limit, push, send, readJson, peer, safety }) => {
  db.exec(`CREATE TABLE IF NOT EXISTS shares(user_id INTEGER NOT NULL, viewer_id INTEGER NOT NULL, until INTEGER NOT NULL, PRIMARY KEY(user_id, viewer_id));
    CREATE TABLE IF NOT EXISTS positions(user_id INTEGER PRIMARY KEY, lat REAL NOT NULL, lon REAL NOT NULL, acc INTEGER NOT NULL, updated INTEGER NOT NULL);`);
  // seen: ნახა თუ არა მიმღებმა რუკაზე ახალი გაზიარება.
  if (!q('PRAGMA table_info(shares)').all().some((c) => c.name === 'seen')) db.exec('ALTER TABLE shares ADD COLUMN seen INTEGER');
  const unseen = (userId) => q('SELECT COUNT(*) AS n FROM shares WHERE viewer_id = ? AND seen IS NULL AND until > ?').get(userId, Date.now()).n;

  const viewers = (userId) => q('SELECT viewer_id FROM shares WHERE user_id = ? AND until > ?').all(userId, Date.now()).map((r) => r.viewer_id);
  const changed = (ids) => ids.forEach((id) => push(id, 'location', {}));
  function stop(userId) {
    const ids = q('SELECT viewer_id FROM shares WHERE user_id = ?').all(userId).map((r) => r.viewer_id);
    q('DELETE FROM shares WHERE user_id = ?').run(userId);
    q('DELETE FROM positions WHERE user_id = ?').run(userId);
    if (ids.length) changed([...ids, userId]);
  }
  function sweep() {
    for (const { user_id } of q('SELECT DISTINCT user_id FROM shares WHERE until <= ?').all(Date.now())) stop(user_id);
  }
  sweep();
  setInterval(sweep, 30000).unref();

  function point(b) {
    const lat = Number(b.lat);
    const lon = Number(b.lon);
    if (typeof b.lat !== 'number' || typeof b.lon !== 'number' || !(Math.abs(lat) <= 90) || !(Math.abs(lon) <= 180)) throw new Fail(400, 'არასწორი მოთხოვნა');
    return [lat, lon, Math.min(100000, Math.max(0, Math.round(Number(b.acc) || 0)))];
  }
  // მხოლოდ ისინი, ვისთანაც პირადი მიმოწერა გაქვს.
  const talked = (a, b) => !!q('SELECT 1 FROM messages WHERE group_id IS NULL AND ((sender = ?1 AND recipient = ?2) OR (sender = ?2 AND recipient = ?1)) LIMIT 1').get(a, b);
  function start(userId, ids, minutes, p) {
    stop(userId);
    const until = Date.now() + minutes * 60000;
    save(userId, p);
    for (const id of ids) q('INSERT INTO shares(user_id, viewer_id, until) VALUES(?,?,?)').run(userId, id, until);
    changed([...ids, userId]);
    return until;
  }
  function cut(a, b) {
    q('DELETE FROM shares WHERE (user_id = ?1 AND viewer_id = ?2) OR (user_id = ?2 AND viewer_id = ?1)').run(a, b);
    q('DELETE FROM positions WHERE user_id IN (?, ?) AND user_id NOT IN (SELECT user_id FROM shares)').run(a, b);
    changed([a, b]);
  }
  function forget(userId) {
    stop(userId);
    const from = q('SELECT user_id FROM shares WHERE viewer_id = ?').all(userId).map((r) => r.user_id);
    q('DELETE FROM shares WHERE viewer_id = ?').run(userId);
    q('DELETE FROM positions WHERE user_id NOT IN (SELECT user_id FROM shares)').run();
    changed(from);
  }
  const save = (userId, [lat, lon, acc]) => q('INSERT OR REPLACE INTO positions(user_id, lat, lon, acc, updated) VALUES(?,?,?,?,?)').run(userId, lat, lon, acc, Date.now());

  async function handle(route, req, res, url, me) {
    if (route === 'GET /api/location') {
      sweep();
      const now = Date.now();
      const to = q(`SELECT u.id, u.username, u.name, u.avatar, s.until FROM shares s JOIN users u ON u.id = s.viewer_id WHERE s.user_id = ? AND s.until > ?`).all(me.id, now);
      const people = q(`SELECT u.id, u.username, u.name, u.avatar, p.lat, p.lon, p.acc, p.updated, s.until FROM shares s
        JOIN users u ON u.id = s.user_id JOIN positions p ON p.user_id = s.user_id WHERE s.viewer_id = ? AND s.until > ?`).all(me.id, now);
      return send(res, 200, { mine: to.length ? { until: to[0].until, viewers: to.map(({ until, ...u }) => u) } : null, people });
    }
    if (route === 'POST /api/location/seen') {
      q('UPDATE shares SET seen = 1 WHERE viewer_id = ?').run(me.id);
      return send(res, 200, {});
    }
    if (route === 'POST /api/location/share') {
      const b = await readJson(req);
      if (!MINUTES.includes(b.minutes) || !Array.isArray(b.to)) throw new Fail(400, 'არასწორი მოთხოვნა');
      const ids = [...new Set(b.to.map(Number))];
      if (!ids.length || ids.length > 20) throw new Fail(400, 'აირჩიე 1-დან 20 ადამიანამდე');
      for (const id of ids) {
        peer(id, me.id);
        safety.allow(me.id, id);
        if (!talked(me.id, id)) {
          throw new Fail(403, 'გაზიარება შეიძლება მხოლოდ იმასთან, ვისთანაც მიმოწერა გაქვს');
        }
      }
      const p = point(b);
      limit(`share:${me.id}`, 20, 600000);
      return send(res, 200, { until: start(me.id, ids, b.minutes, p) });
    }
    if (route === 'POST /api/location') {
      const p = point(await readJson(req));
      limit(`pos:${me.id}`, 30, 60000);
      sweep();
      const ids = viewers(me.id);
      if (!ids.length) return send(res, 200, { sharing: false });
      save(me.id, p);
      changed(ids);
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
