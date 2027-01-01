'use strict';
// SOS: წინასწარ არჩეულ ადამიანებს ეგზავნება წერილი და 1 საათით მდებარეობა.
const MAX = 5;
const TEXT = {
  ka: ['🆘 SOS! მჭირდება დახმარება.', 'ჩემს მდებარეობას რუკაზე ნახავ (1 საათის განმავლობაში).', 'მდებარეობა ვერ დადგინდა.'],
  en: ['🆘 SOS! I need help.', 'You can see my location on the map (for 1 hour).', 'My location could not be determined.'],
  ru: ['🆘 SOS! Мне нужна помощь.', 'Моё местоположение видно на карте (в течение 1 часа).', 'Местоположение определить не удалось.'],
  de: ['🆘 SOS! Ich brauche Hilfe.', 'Meinen Standort siehst du auf der Karte (1 Stunde lang).', 'Standort konnte nicht ermittelt werden.'],
};

module.exports = ({ db, q, Fail, limit, send, readJson, peer, safety, places, saveMessage }) => {
  db.exec('CREATE TABLE IF NOT EXISTS sos(user_id INTEGER NOT NULL, contact_id INTEGER NOT NULL, PRIMARY KEY(user_id, contact_id))');
  const contacts = (userId) => q(`SELECT u.id, u.username, u.name, u.avatar FROM sos s JOIN users u ON u.id = s.contact_id
    WHERE s.user_id = ? ORDER BY u.name`).all(userId);

  async function handle(route, req, res, url, me) {
    if (route === 'GET /api/sos') return send(res, 200, { contacts: contacts(me.id) });
    if (route === 'POST /api/sos/contacts') {
      const b = await readJson(req);
      if (!Array.isArray(b.ids)) throw new Fail(400, 'არასწორი მოთხოვნა');
      const ids = [...new Set(b.ids.map(Number))];
      if (ids.length > MAX) throw new Fail(400, 'მაქსიმუმ 5 ადამიანი');
      for (const id of ids) {
        peer(id, me.id);
        safety.allow(me.id, id);
        if (!places.talked(me.id, id)) throw new Fail(403, 'გაზიარება შეიძლება მხოლოდ იმასთან, ვისთანაც მიმოწერა გაქვს');
      }
      limit(`soslist:${me.id}`, 30, 600000);
      q('DELETE FROM sos WHERE user_id = ?').run(me.id);
      for (const id of ids) q('INSERT INTO sos(user_id, contact_id) VALUES(?,?)').run(me.id, id);
      return send(res, 200, { contacts: contacts(me.id) });
    }
    if (route === 'POST /api/sos') {
      const b = await readJson(req);
      const to = contacts(me.id);
      if (!to.length) throw new Fail(400, 'ჯერ აირჩიე SOS კონტაქტები');
      limit(`sos:${me.id}`, 3, 600000);
      const text = TEXT[Object.hasOwn(TEXT, b.lang) ? b.lang : 'ka'];
      let point = null;
      if (typeof b.lat === 'number' && typeof b.lon === 'number') {
        try { point = places.point(b); } catch { /* წერილი მაინც უნდა წავიდეს */ }
      }
      const until = point ? places.start(me.id, to.map((u) => u.id), 60, point) : null;
      const body = [text[0], point ? `${text[1]}\n${point[0].toFixed(5)}, ${point[1].toFixed(5)}` : text[2]].join(' ');
      for (const u of to) saveMessage(me, { user: u }, { body, urgent: true });
      return send(res, 200, { sent: to.length, until });
    }
    return false;
  }

  return { handle };
};
