'use strict';
// ---- რუკა: მდებარეობის გაზიარება არჩეულ ადამიანებთან ----
const SHARE_KEY = 'nubo-sharing'; // მხოლოდ ის მოწყობილობა აგზავნის, საიდანაც ჩაირთო
let watcher = null;

const geo = () => new Promise((resolve, reject) => {
  const fail = () => reject(new Error(t('მდებარეობა ვერ მივიღე. ჩართე GPS და მიეცი ნებართვა (აპში: განაახლე აპი).')));
  if (!navigator.geolocation) return fail();
  navigator.geolocation.getCurrentPosition((p) => resolve({ lat: p.coords.latitude, lon: p.coords.longitude, acc: p.coords.accuracy }), fail, { enableHighAccuracy: true, timeout: 20000, maximumAge: 10000 });
});

const shareStore = {
  get: () => { try { return Number(localStorage.getItem(SHARE_KEY)) || 0; } catch { return 0; } },
  set: (until) => { try { until ? localStorage.setItem(SHARE_KEY, until) : localStorage.removeItem(SHARE_KEY); } catch { /* კერძო რეჟიმი */ } },
};
function stopWatching() {
  if (!watcher) return;
  navigator.geolocation.clearWatch(watcher.id);
  clearTimeout(watcher.timer);
  clearTimeout(watcher.next);
  watcher = null;
}
// სანამ აპი ღიაა, ახალი წერტილი იგზავნება არაუმეტეს 15 წამში ერთხელ; ბოლო წერტილი არ იკარგება.
function watchPosition(until) {
  stopWatching();
  if (!navigator.geolocation || until <= Date.now()) return shareStore.set(0);
  const w = { sent: 0, point: null, next: 0 };
  const flush = async () => {
    w.next = 0;
    if (watcher !== w) return;
    w.sent = Date.now();
    try {
      const { sharing } = await api('/api/location', { method: 'POST', body: w.point });
      if (!sharing && watcher === w) { stopWatching(); shareStore.set(0); }
    } catch { /* შემდეგ წერტილზე ისევ ვცდით */ }
  };
  w.id = navigator.geolocation.watchPosition((p) => {
    w.point = { lat: p.coords.latitude, lon: p.coords.longitude, acc: p.coords.accuracy };
    if (!w.next) w.next = setTimeout(flush, Math.max(0, w.sent + 15000 - Date.now()));
  }, () => {}, { enableHighAccuracy: true, maximumAge: 10000 });
  w.timer = setTimeout(() => { stopWatching(); shareStore.set(0); view.refresh?.()?.catch(() => {}); }, until - Date.now());
  watcher = w;
}
// გვერდის თავიდან გახსნისას გაზიარება გრძელდება.
function resumeSharing() {
  const until = shareStore.get();
  if (until > Date.now() && !watcher) watchPosition(until);
}

// ---- ილუსტრირებული ქალაქი ----
// ეს სანავიგაციო რუკა არაა: ფონი ნახატია, ხოლო ხალხი და ადგილები
// შენგან ნამდვილი მიმართულებითა და (შეკუმშული) მანძილით დგანან.
const CITY = { w: 1600, h: 2000, x: 800, y: 1000 };
const RAD = Math.PI / 180;

const distance = (a, b) => {
  const h = Math.sin((b.lat - a.lat) * RAD / 2) ** 2 + Math.cos(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.sin((b.lon - a.lon) * RAD / 2) ** 2;
  return 12742000 * Math.asin(Math.min(1, Math.sqrt(h)));
};
const bearing = (a, b) => Math.atan2(
  Math.sin((b.lon - a.lon) * RAD) * Math.cos(b.lat * RAD),
  Math.cos(a.lat * RAD) * Math.sin(b.lat * RAD) - Math.sin(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.cos((b.lon - a.lon) * RAD));
const far = (m) => (m < 1000 ? `${Math.max(10, Math.round(m / 10) * 10)} ${t('მ')}` : `${m < 10000 ? (m / 1000).toFixed(1) : Math.round(m / 1000)} ${t('კმ')}`);

// წერტილის ადგილი ქალაქში; დაკავებულ ადგილს გვერდს უვლის.
function placeAt(angle, radius, taken) {
  let a = angle;
  let r = radius;
  let spot;
  for (let i = 0; i < 24; i++) {
    spot = { x: CITY.x + r * Math.sin(a), y: CITY.y - r * Math.cos(a) * 0.85 };
    if (!taken.some((p) => Math.abs(p.x - spot.x) < 74 && Math.abs(p.y - spot.y) < 88)) break;
    a += 0.45;
    r += 9;
  }
  taken.push(spot);
  return spot;
}
const ring = (metres) => Math.min(460, 105 + 110 * Math.log10(Math.max(40, metres) / 40));

function cityMap() {
  const art = el('img', { className: 'city', src: '/map-city.webp', alt: '', draggable: false });
  const marks = el('div', { className: 'marks' });
  const box = el('div', { className: 'map' }, art, marks);
  const map = { box, x: CITY.x, y: CITY.y, s: 1, pins: [] };
  const clamp = (v, min, max) => (min > max ? (min + max) / 2 : Math.max(min, Math.min(max, v)));
  const least = () => Math.max(0.45, box.clientWidth / CITY.w, box.clientHeight / CITY.h);
  map.draw = () => {
    const w = box.clientWidth;
    const h = box.clientHeight;
    if (!w || !h) return;
    map.s = clamp(map.s, least(), 1.8);
    map.x = clamp(map.x, w / 2 / map.s, CITY.w - w / 2 / map.s);
    map.y = clamp(map.y, h / 2 / map.s, CITY.h - h / 2 / map.s);
    art.style.transform = `translate(${w / 2 - map.x * map.s}px,${h / 2 - map.y * map.s}px) scale(${map.s})`;
    for (const pin of map.pins) pin.node.style.transform = `translate(${Math.round((pin.x - map.x) * map.s + w / 2)}px,${Math.round((pin.y - map.y) * map.s + h / 2)}px)`;
  };
  map.go = (x, y) => { map.x = x; map.y = y; map.draw(); };
  // ჩემთან ბრუნდება ისე, რომ ხალხი და ადგილები ეკრანზე მოხვდეს; bottom — ქვედა პანელის სიმაღლე.
  map.home = (bottom = 170) => {
    const top = 60; // სერვისების ზოლი
    const w = box.clientWidth;
    const h = box.clientHeight - top - bottom;
    let s = 0.82;
    for (const p of map.pins) {
      const dx = Math.abs(p.x - CITY.x);
      const dy = Math.abs(p.y - CITY.y);
      if (dx) s = Math.min(s, (w / 2 - 44) / dx);
      if (dy) s = Math.min(s, Math.max(40, h / 2 - 40) / dy);
    }
    map.s = Math.max(0.5, s, least());
    map.go(CITY.x, CITY.y + (bottom - top) / 2 / map.s);
  };
  map.zoom = (factor) => { map.s *= factor; map.draw(); };
  map.setPins = (pins) => {
    map.pins = pins;
    marks.replaceChildren(...pins.map((p) => p.node));
    map.draw();
  };

  // გადაადგილება ერთი თითით, მასშტაბი ორი თითით ან გორგოლაჭით.
  const fingers = new Map();
  let spread = 0;
  const gap = () => { const [a, b] = [...fingers.values()]; return Math.hypot(a[0] - b[0], a[1] - b[1]); };
  box.addEventListener('pointerdown', (e) => {
    if (e.target.closest('button')) return;
    box.setPointerCapture(e.pointerId);
    fingers.set(e.pointerId, [e.clientX, e.clientY]);
    if (fingers.size === 2) spread = gap();
  });
  box.addEventListener('pointermove', (e) => {
    const last = fingers.get(e.pointerId);
    if (!last) return;
    fingers.set(e.pointerId, [e.clientX, e.clientY]);
    if (fingers.size === 1) {
      map.x -= (e.clientX - last[0]) / map.s;
      map.y -= (e.clientY - last[1]) / map.s;
      map.draw();
    } else if (fingers.size === 2 && spread) {
      const now = gap();
      map.zoom(now / spread);
      spread = now;
    }
  });
  for (const name of ['pointerup', 'pointercancel']) box.addEventListener(name, (e) => { fingers.delete(e.pointerId); spread = 0; });
  box.addEventListener('wheel', (e) => { e.preventDefault(); map.zoom(e.deltaY < 0 ? 1.15 : 1 / 1.15); }, { passive: false });
  return map;
}

// ახლომახლო სერვისები (OpenStreetMap-ის მონაცემები ჩვენი სერვერის გავლით).
const SERVICES = [['pharmacy', '💊', 'აფთიაქი'], ['hospital', '🏥', 'ექიმი'], ['police', '👮', 'პოლიცია'], ['atm', '🏧', 'ბანკომატი'],
  ['fuel', '⛽', 'საწვავი'], ['food', '🍽️', 'კვება'], ['shop', '🛒', 'მაღაზია']];
const directions = (p) => window.open(`https://www.google.com/maps/dir/?api=1&destination=${p.lat},${p.lon}`, '_blank', 'noopener');
// მეგობარი, რომელზეც „ახლოსაა“ უკვე ითქვა.
const nearTold = new Set();

const ago = (when) => {
  const m = Math.floor((Date.now() - when) / 60000);
  return m < 1 ? t('ახლა') : m < 60 ? t('{n} წთ წინ', { n: m }) : t('{n} სთ წინ', { n: Math.floor(m / 60) });
};

async function mapScreen(id) {
  const map = cityMap();
  let data = { mine: null, people: [] };
  let here = null; // საკუთარი წერტილი; სერვერზე მხოლოდ გაზიარებისას იგზავნება
  let service = null; // { kind, list }
  let seq = 0;
  let known = '';
  const title = el('b', {});
  const sub = el('small', {});
  const toggle = el('button', { type: 'button', className: 'switch', role: 'switch', 'aria-label': t('მდებარეობის გაზიარება'), onclick: () => (data.mine ? stopShare() : openShare()) }, el('i', {}));
  const card = el('div', { className: 'mapcard bottomcard' }, el('div', {}, title, sub), toggle);
  const strip = el('div', { className: 'whostrip' });
  const panel = el('div', { className: 'placespanel', hidden: true });
  const found = el('button', { type: 'button', className: 'tool', 'aria-label': t('ვინ გაზიარებს'), onclick: () => {
    if (!data.people.length) return toast(t('ჯერ არავინ გიზიარებს მდებარეობას.'));
    sheet(sorted().map((p) => [`${p.name} · ${about(p)}`, () => show(p)]));
  } }, icon('search'));

  async function locate(quiet) {
    try {
      here = await geo();
      if (id !== renderId) return null;
      paint();
      return here;
    } catch (e) {
      if (!quiet) toast(e.message);
      return null;
    }
  }
  const step = (label, factor, text) => el('button', { type: 'button', className: 'tool', 'aria-label': t(label), onclick: () => map.zoom(factor) }, text);
  const home = el('button', { type: 'button', className: 'tool', 'aria-label': t('ჩემი ადგილი'), onclick: async () => { if (await locate()) map.home(); } }, icon('target'));
  const sos = el('button', { type: 'button', className: 'sosbtn', 'aria-label': 'SOS', onclick: () => sosPressed((point) => {
    if (point) { here = point; map.home(); }
    load().catch(() => {});
  }) }, 'SOS');
  const chips = SERVICES.map(([kind, mark, label]) => el('button', { type: 'button', 'aria-pressed': 'false', onclick: () => choose(kind) }, el('i', { 'aria-hidden': 'true' }, mark), t(label)));
  const bar = el('div', { className: 'servicebar', role: 'group', 'aria-label': t('ახლომახლო სერვისები') }, ...chips,
    el('a', { className: 'emergency', href: 'tel:112' }, el('i', { 'aria-hidden': 'true' }, '📞'), '112'));
  app.replaceChildren(appbar(found), el('div', { className: 'mapview' }, map.box, bar, sos,
    el('div', { className: 'maptools' }, step('გადიდება', 1.25, '+'), step('დაპატარავება', 0.8, '−'), home),
    strip, card, panel), nav('map'));

  const metres = (p) => (here ? distance(here, p) : null);
  const about = (p) => (here ? `${far(metres(p))} · ${ago(p.updated)}` : ago(p.updated));
  const sorted = () => [...data.people].sort((a, b) => (here ? metres(a) - metres(b) : b.updated - a.updated));
  function show(p) {
    const pin = map.pins.find((x) => x.user === p.id);
    if (pin) map.go(pin.x, pin.y);
    personSheet(p);
  }
  function personSheet(p) {
    const hello = async () => {
      try {
        await api('/api/messages', { method: 'POST', body: { to: p.id, body: t('👋 ახლოს ხარ? შევხვდეთ?') } });
        toast(t('გაიგზავნა'));
      } catch (e) { toast(e.message); }
    };
    sheet([[t('საუბარი'), () => (location.hash = `#/chat/${p.id}`)], [t('ხმის ზარი'), () => startCall(p, false)], [t('ვიდეოზარი'), () => startCall(p, true)],
      [t('👋 მოკითხვა'), hello], [t('გზის ჩვენება (Google Maps)'), () => directions(p)]], `${p.name} · ${about(p)} · ±${p.acc} ${t('მ')}`);
  }

  function paint() {
    title.textContent = data.mine ? t('მდებარეობას უზიარებ: {n}', { n: data.mine.viewers.length }) : t('შენი მდებარეობა დამალულია');
    sub.textContent = data.mine ? `${data.mine.viewers.map((u) => u.name).join(', ')} · ${t('{time}-მდე', { time: time(data.mine.until) })}` : t('ჩართავ მხოლოდ მაშინ, როცა გინდა');
    toggle.setAttribute('aria-checked', String(!!data.mine));

    const taken = [{ x: CITY.x, y: CITY.y }];
    const people = sorted();
    const pins = people.map((p, i) => {
      // საკუთარი წერტილის გარეშე მანძილი უცნობია: წრეზე ვანაწილებთ.
      const spot = here ? placeAt(bearing(here, p), ring(metres(p)), taken) : placeAt(0.9 + i * 2.1, 170, taken);
      return { ...spot, user: p.id, node: el('button', { type: 'button', className: 'pin', 'aria-label': `${p.name}, ${about(p)}`, onclick: () => personSheet(p) },
        el('span', { className: 'drop' }, avatar(p)), el('small', {}, p.name), here ? el('em', {}, far(metres(p))) : null) };
    });
    if (service && here) {
      const mark = SERVICES.find((x) => x[0] === service.kind)[1];
      for (const place of service.list.slice(0, 8)) {
        const spot = placeAt(bearing(here, place), ring(distance(here, place)), taken);
        pins.push({ ...spot, node: el('button', { type: 'button', className: 'place', 'aria-label': `${place.name || t('უსახელო')}, ${far(distance(here, place))}`, onclick: () => placeSheet(place) },
          el('span', {}, mark), el('em', {}, far(distance(here, place)))) });
      }
    }
    // ჩემი ადგილი ყოველთვის მოედანზეა.
    pins.push({ x: CITY.x, y: CITY.y, node: here
      ? el('span', { className: 'me-dot', role: 'img', 'aria-label': t('ჩემი ადგილი') }, el('span', { className: 'drop' }, avatar(me)))
      : el('button', { type: 'button', className: 'whereami', onclick: () => locate().then((ok) => ok && map.home()) }, el('span', { className: 'drop' }), el('small', {}, t('სად ვარ?'))) });
    map.setPins(pins);

    strip.replaceChildren(...people.map((p) => el('button', { type: 'button', onclick: () => show(p) }, avatar(p), el('span', {}, el('b', {}, p.name), el('small', {}, about(p))))));
    if (here) {
      for (const p of people) {
        if (metres(p) > 500) nearTold.delete(p.id);
        else if (!nearTold.has(p.id)) { nearTold.add(p.id); toast(t('{name} ახლოსაა — {far}', { name: p.name, far: far(metres(p)) })); }
      }
    }
  }

  // ---- სერვისები ----
  function placeSheet(place) {
    sheet([[t('გზის ჩვენება (Google Maps)'), () => directions(place)],
      ...(place.phone ? [[`${t('დარეკვა')}: ${place.phone}`, () => (location.href = `tel:${place.phone.replace(/[^+\d]/g, '')}`)]] : [])],
    [place.name || t('უსახელო'), here ? far(distance(here, place)) : '', place.hours].filter(Boolean).join(' · '));
  }
  function closeService() {
    service = null;
    seq++;
    chips.forEach((c) => c.setAttribute('aria-pressed', 'false'));
    panel.hidden = true;
    card.hidden = strip.hidden = false;
    map.box.parentElement.classList.remove('listing');
    paint();
  }
  async function choose(kind) {
    if (service?.kind === kind) return closeService();
    closeService();
    const n = seq;
    const [, mark, label] = SERVICES.find((x) => x[0] === kind);
    chips.forEach((c, i) => c.setAttribute('aria-pressed', String(SERVICES[i][0] === kind)));
    const body = el('div', { className: 'placelist' }, el('p', { className: 'hint' }, t('ვეძებ…')));
    panel.replaceChildren(el('div', { className: 'placehead' }, el('b', {}, `${mark} ${t(label)}`),
      el('button', { type: 'button', 'aria-label': t('დახურვა'), onclick: closeService }, icon('close'))), body,
    el('a', { className: 'osm', href: 'https://www.openstreetmap.org/copyright', target: '_blank', rel: 'noopener' }, '© OpenStreetMap contributors'));
    panel.hidden = false;
    card.hidden = strip.hidden = true;
    map.box.parentElement.classList.add('listing');
    service = { kind, list: [] };
    try {
      if (!here && !(await locate())) throw new Error(t('მდებარეობა ვერ მივიღე. ჩართე GPS და მიეცი ნებართვა (აპში: განაახლე აპი).'));
      // სერვერს მხოლოდ მიახლოებითი წერტილი (≈100 მ) ეგზავნება.
      const { places } = await api(`/api/nearby?kind=${kind}&lat=${here.lat.toFixed(3)}&lon=${here.lon.toFixed(3)}`);
      if (n + 0 !== seq || id !== renderId) return;
      places.sort((a, b) => distance(here, a) - distance(here, b));
      service.list = places;
      body.replaceChildren(...(places.length ? places.map((place) => el('div', { className: 'placerow' },
        el('button', { type: 'button', className: 'placeinfo', onclick: () => placeSheet(place) }, el('b', {}, place.name || t('უსახელო')),
          el('small', {}, [far(distance(here, place)), place.hours].filter(Boolean).join(' · '))),
        el('button', { type: 'button', className: 'go', onclick: () => directions(place) }, t('გზა'))))
        : [el('p', { className: 'hint' }, t('5 კმ-ში ვერაფერი ვიპოვე.'))]));
      paint();
      map.home(panel.offsetHeight);
    } catch (e) {
      if (n === seq) body.replaceChildren(el('p', { className: 'hint' }, e.message));
    }
  }

  async function load() {
    const next = await api('/api/location');
    if (id !== renderId) return;
    data = next;
    if (!data.mine) { stopWatching(); shareStore.set(0); }
    paint();
    // ახალი ადამიანი რომ გამოჩნდება, ხედი ისე სწორდება, რომ ისიც ჩანდეს.
    const who = data.people.map((p) => p.id).sort().join();
    if (who !== known && !service) map.home();
    known = who;
  }
  async function stopShare() {
    stopWatching();
    shareStore.set(0);
    try {
      await api('/api/location/stop', { method: 'POST', body: {} });
      await load();
    } catch (e) { toast(e.message); }
  }
  async function openShare() {
    let chats;
    try { ({ chats } = await api('/api/chats')); } catch (e) { return toast(e.message); }
    const people = chats.filter((c) => !c.grp);
    const picked = new Set();
    let minutes = 60;
    const rows = people.map((u) => {
      const row = el('button', { type: 'button', className: 'person', 'aria-pressed': 'false', onclick: () => {
        picked.has(u.id) ? picked.delete(u.id) : picked.add(u.id);
        row.setAttribute('aria-pressed', String(picked.has(u.id)));
        submit.disabled = !picked.size;
      } }, avatar(u), el('b', {}, u.name), el('span', { className: 'check' }, icon('check')));
      return row;
    });
    const times = [[15, '15 წუთი'], [60, '1 საათი'], [480, '8 საათი']].map(([value, label]) => el('button', { type: 'button', 'aria-pressed': String(value === minutes), onclick: (e) => {
      minutes = value;
      times.forEach((b) => b.setAttribute('aria-pressed', String(b === e.currentTarget)));
    } }, t(label)));
    const submit = el('button', { type: 'button', className: 'gradient', disabled: true, onclick: async () => {
      submit.disabled = true;
      try {
        const point = await geo();
        const { until } = await api('/api/location/share', { method: 'POST', body: { to: [...picked], minutes, ...point } });
        shareStore.set(until);
        watchPosition(until);
        here = point;
        shade.remove();
        await load();
        map.home();
      } catch (e) { toast(e.message); submit.disabled = false; }
    } }, t('გაზიარება'));
    const shade = el('div', { className: 'shade', onclick: (e) => { if (e.target === shade) shade.remove(); } },
      el('div', { className: 'sheet glass' }, illo('map', 'small center'),
        el('p', { className: 'ask' }, people.length ? t('ვინ დაინახოს, სად ხარ?') : t('ჯერ ვინმეს მიწერე — გაზიარება მიმოწერის შემდეგ შეიძლება.')),
        el('div', { className: 'picklist' }, ...rows),
        people.length ? el('div', { className: 'kinds' }, ...times) : null,
        people.length ? el('p', { className: 'hint' }, t('წერტილი ახლდება, სანამ Nubo ღიაა.')) : null,
        people.length ? submit : null,
        el('button', { type: 'button', onclick: () => shade.remove() }, t('გაუქმება'))));
    document.body.append(shade);
  }

  const resize = () => map.draw();
  addEventListener('resize', resize);
  const clock = setInterval(() => load().catch(() => {}), 60000);
  view = { refresh: load, onLocation: load, leave: () => { removeEventListener('resize', resize); clearInterval(clock); } };
  await load();
  map.home();
  // ნებართვა უკვე თუ არის, ჩემს ადგილს ჩუმად ვიგებ; თუ არა — კითხვას არ ვაჩენ.
  const granted = await navigator.permissions?.query({ name: 'geolocation' }).then((p) => p.state === 'granted', () => false);
  if ((granted || data.mine) && await locate(true)) map.home();
}
