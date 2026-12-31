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

// ---- პატარა რუკა OpenStreetMap-ის ფილებით ----
function miniMap() {
  const layer = el('div', { className: 'tiles' });
  const marks = el('div', { className: 'marks' });
  const box = el('div', { className: 'map' }, layer, marks);
  const tiles = new Map();
  const map = { box, z: 7, x: 0, y: 0, pins: [] };
  const size = () => 256 * 2 ** map.z;
  const project = (lat, lon) => {
    const s = Math.sin(Math.max(-85, Math.min(85, lat)) * Math.PI / 180);
    return [(lon + 180) / 360 * size(), (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * size()];
  };
  map.draw = () => {
    const w = box.clientWidth;
    const h = box.clientHeight;
    if (!w || !h) return;
    map.y = Math.max(0, Math.min(size(), map.y));
    const left = map.x - w / 2;
    const top = map.y - h / 2;
    const count = 2 ** map.z;
    const wanted = new Set();
    for (let tx = Math.floor(left / 256); tx * 256 < left + w; tx++) {
      for (let ty = Math.max(0, Math.floor(top / 256)); ty * 256 < top + h && ty < count; ty++) {
        const key = `${map.z}/${tx}/${ty}`;
        wanted.add(key);
        let img = tiles.get(key);
        if (!img) {
          img = el('img', { alt: '', draggable: false, referrerPolicy: 'origin', src: `https://tile.openstreetmap.org/${map.z}/${((tx % count) + count) % count}/${ty}.png` });
          tiles.set(key, img);
          layer.append(img);
        }
        img.style.transform = `translate(${Math.round(tx * 256 - left)}px,${Math.round(ty * 256 - top)}px)`;
      }
    }
    for (const [key, img] of tiles) if (!wanted.has(key)) { img.remove(); tiles.delete(key); }
    for (const pin of map.pins) {
      const [px, py] = project(pin.lat, pin.lon);
      pin.node.style.transform = `translate(${Math.round(px - left)}px,${Math.round(py - top)}px)`;
    }
  };
  map.center = (lat, lon, z = map.z) => {
    map.z = z;
    [map.x, map.y] = project(lat, lon);
    map.draw();
  };
  map.zoom = (step, at) => {
    const z = Math.max(3, Math.min(18, map.z + step));
    if (z === map.z) return;
    const k = 2 ** (z - map.z);
    const dx = at ? at[0] - box.clientWidth / 2 : 0;
    const dy = at ? at[1] - box.clientHeight / 2 : 0;
    map.x = (map.x + dx) * k - dx;
    map.y = (map.y + dy) * k - dy;
    map.z = z;
    map.draw();
  };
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
      map.x -= e.clientX - last[0];
      map.y -= e.clientY - last[1];
      map.draw();
    } else if (fingers.size === 2 && spread) {
      const now = gap();
      if (now > spread * 1.6 || now < spread / 1.6) {
        map.zoom(now > spread ? 1 : -1);
        spread = now;
      }
    }
  });
  for (const name of ['pointerup', 'pointercancel']) box.addEventListener(name, (e) => { fingers.delete(e.pointerId); spread = 0; });
  let wheeled = 0;
  box.addEventListener('wheel', (e) => {
    e.preventDefault();
    if (Date.now() - wheeled < 250) return;
    wheeled = Date.now();
    const r = box.getBoundingClientRect();
    map.zoom(e.deltaY < 0 ? 1 : -1, [e.clientX - r.left, e.clientY - r.top]);
  }, { passive: false });
  return map;
}

const ago = (when) => {
  const m = Math.floor((Date.now() - when) / 60000);
  return m < 1 ? t('ახლა') : m < 60 ? t('{n} წთ წინ', { n: m }) : t('{n} სთ წინ', { n: Math.floor(m / 60) });
};

async function mapScreen(id) {
  const map = miniMap();
  let data = { mine: null, people: [] };
  let here = null; // საკუთარი წერტილი ამ ეკრანზე
  let placed = false;
  const title = el('b', {});
  const sub = el('small', {});
  const toggle = el('button', { type: 'button', className: 'switch', role: 'switch', 'aria-label': t('მდებარეობის გაზიარება'), onclick: () => (data.mine ? stopShare() : openShare()) }, el('i', {}));
  const mine = el('div', { className: 'mapcard bottomcard' }, el('div', {}, title, sub), toggle);
  const found = el('button', { type: 'button', className: 'tool', 'aria-label': t('ვინ გაზიარებს'), onclick: () => {
    if (!data.people.length) return toast(t('ჯერ არავინ გიზიარებს მდებარეობას.'));
    sheet(data.people.map((p) => [`${p.name} · ${ago(p.updated)}`, () => map.center(p.lat, p.lon, Math.max(map.z, 15))]));
  } }, icon('search'));
  const locate = el('button', { type: 'button', className: 'tool', 'aria-label': t('ჩემი ადგილი'), onclick: async () => {
    try {
      here = await geo();
      paint();
      map.center(here.lat, here.lon, Math.max(map.z, 15));
    } catch (e) { toast(e.message); }
  } }, icon('target'));
  const step = (label, n, text) => el('button', { type: 'button', className: 'tool', 'aria-label': t(label), onclick: () => map.zoom(n) }, text);
  const sos = el('button', { type: 'button', className: 'sosbtn', 'aria-label': 'SOS', onclick: () => sosPressed((point) => {
    if (point) { here = point; map.center(point.lat, point.lon, 15); }
    load().catch(() => {});
  }) }, 'SOS');
  app.replaceChildren(el('div', { className: 'mapview' }, map.box, sos,
    el('div', { className: 'mapcard topcard' }, el('h1', {}, t('რუკა')), found),
    el('div', { className: 'maptools' }, step('გადიდება', 1, '+'), step('დაპატარავება', -1, '−'), locate),
    el('a', { className: 'osm', href: 'https://www.openstreetmap.org/copyright', target: '_blank', rel: 'noopener' }, '© OpenStreetMap contributors'),
    mine), nav('map'));

  function paint() {
    title.textContent = data.mine ? t('მდებარეობას უზიარებ: {n}', { n: data.mine.viewers.length }) : t('შენი მდებარეობა დამალულია');
    sub.textContent = data.mine ? `${data.mine.viewers.map((u) => u.name).join(', ')} · ${t('{time}-მდე', { time: time(data.mine.until) })}` : t('ჩართავ მხოლოდ მაშინ, როცა გინდა');
    toggle.setAttribute('aria-checked', String(!!data.mine));
    const pins = data.people.map((p) => ({ lat: p.lat, lon: p.lon, node: el('button', { type: 'button', className: 'pin', 'aria-label': `${p.name}, ${ago(p.updated)}`, onclick: () =>
      sheet([[t('საუბარი'), () => (location.hash = `#/chat/${p.id}`)]], `${p.name} · ${ago(p.updated)} · ±${p.acc} ${t('მ')}`) },
      el('span', { className: 'ring' }, avatar(p)), el('small', {}, p.name)) }));
    if (here) pins.push({ lat: here.lat, lon: here.lon, node: el('span', { className: 'me-dot', role: 'img', 'aria-label': t('ჩემი ადგილი') }) });
    map.setPins(pins);
  }
  async function load() {
    const next = await api('/api/location');
    if (id !== renderId) return;
    data = next;
    if (!data.mine) { stopWatching(); shareStore.set(0); }
    paint();
    if (!placed) {
      placed = true;
      const first = data.people[0];
      first ? map.center(first.lat, first.lon, 13) : map.center(42.1, 43.5, 7); // საქართველო
    }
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
        map.center(point.lat, point.lon, 15);
      } catch (e) { toast(e.message); submit.disabled = false; }
    } }, t('გაზიარება'));
    const shade = el('div', { className: 'shade', onclick: (e) => { if (e.target === shade) shade.remove(); } },
      el('div', { className: 'sheet glass' },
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
}
