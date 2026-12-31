'use strict';
// ახლომახლო სერვისები OpenStreetMap-იდან (Overpass). კლიენტი მხოლოდ მიახლოებით
// წერტილს აგზავნის; აქაც ვამრგვალებთ, არაფერს ვინახავთ ბაზაში.
const ENDPOINT = 'https://overpass-api.de/api/interpreter';
// ჯერ ახლოს ვეძებ; ცოტა თუ იპოვა — 5 კმ-ში. ქალაქის ცენტრში 5 კმ ათასობით ობიექტია.
const RADII = [1200, 5000];
const KINDS = {
  pharmacy: '["amenity"="pharmacy"]',
  hospital: '["amenity"~"^(hospital|clinic|doctors)$"]',
  police: '["amenity"="police"]',
  atm: '["amenity"~"^(atm|bank)$"]',
  fuel: '["amenity"="fuel"]',
  food: '["amenity"~"^(cafe|restaurant|fast_food)$"]',
  shop: '["shop"~"^(supermarket|convenience)$"]',
};

module.exports = ({ Fail, limit, send, endpoint = ENDPOINT }) => {
  const cache = new Map(); // "kind:lat:lon" -> { at, places }
  const text = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');
  // ჯერ უახლოესები, რომ დიდ ქალაქში სია არ მოიჭრას შემთხვევით.
  const near = (lat, lon) => (p) => (p.lat - lat) ** 2 + ((p.lon - lon) * Math.cos(lat * Math.PI / 180)) ** 2;

  async function around(kind, lat, lon, radius) {
    const query = `[out:json][timeout:10];nwr${KINDS[kind]}(around:${radius},${lat},${lon});out center 1500;`;
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'Nubo/1.0 (https://nubochat.online)' },
      body: new URLSearchParams({ data: query }),
      signal: AbortSignal.timeout(12000),
    });
    if (!res.ok) throw new Error(`Overpass ${res.status}`);
    const { elements = [] } = await res.json();
    const distance = near(lat, lon);
    return elements.map((e) => {
      const tags = e.tags || {};
      return { name: text(tags.name || tags.brand || tags.operator, 80), lat: e.lat ?? e.center?.lat, lon: e.lon ?? e.center?.lon,
        hours: text(tags.opening_hours, 80), phone: text(tags.phone || tags['contact:phone'], 30) };
    }).filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lon)).sort((a, b) => distance(a) - distance(b)).slice(0, 20);
  }

  async function search(kind, lat, lon) {
    const close = await around(kind, lat, lon, RADII[0]);
    return close.length >= 10 ? close : around(kind, lat, lon, RADII[1]);
  }

  async function handle(route, req, res, url, me) {
    if (route !== 'GET /api/nearby') return false;
    const kind = url.searchParams.get('kind');
    const [lat, lon] = ['lat', 'lon'].map((k) => (url.searchParams.get(k) ? Number(url.searchParams.get(k)) : NaN));
    if (!Object.hasOwn(KINDS, kind) || !(Math.abs(lat) <= 90) || !(Math.abs(lon) <= 180)) throw new Fail(400, 'არასწორი მოთხოვნა');
    limit(`nearby:${me.id}`, 30, 600000);
    const at = [lat.toFixed(3), lon.toFixed(3)].map(Number);
    const key = `${kind}:${at}`;
    let hit = cache.get(key);
    if (!hit || Date.now() - hit.at > 3600000) {
      try { hit = { at: Date.now(), places: await search(kind, ...at) }; }
      catch { throw new Fail(502, 'სერვისების ძებნა ვერ მოხერხდა. ცოტა ხანში სცადე.'); }
      cache.set(key, hit);
      if (cache.size > 300) cache.delete(cache.keys().next().value);
    }
    return send(res, 200, { places: hit.places });
  }

  return { handle };
};
