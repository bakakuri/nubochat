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

// ---- რუკა (ხატავს citymap.js) ----
const RAD = Math.PI / 180;
const VIEW_KEY = 'nubo-mapview'; // ბოლოს ნანახი ადგილი, მხოლოდ ამ მოწყობილობაზე

const distance = (a, b) => {
  const h = Math.sin((b.lat - a.lat) * RAD / 2) ** 2 + Math.cos(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.sin((b.lon - a.lon) * RAD / 2) ** 2;
  return 12742000 * Math.asin(Math.min(1, Math.sqrt(h)));
};
const far = (m) => (m < 1000 ? `${Math.max(10, Math.round(m / 10) * 10)} ${t('მ')}` : `${m < 10000 ? (m / 1000).toFixed(1) : Math.round(m / 1000)} ${t('კმ')}`);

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
  const map = cityMap({ lang, onError: () => toast(t('რუკა ვერ ჩაიტვირთა. შეამოწმე ინტერნეტი.')) });
  try {
    const saved = JSON.parse(localStorage.getItem(VIEW_KEY));
    if (Number.isFinite(saved?.lat) && Number.isFinite(saved?.lon)) map.go(saved.lat, saved.lon, saved.zoom || 17);
  } catch { /* პირველი გახსნა */ }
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
  const step = (label, by, text) => el('button', { type: 'button', className: 'tool', 'aria-label': t(label), onclick: () => map.zoomBy(by) }, text);
  const home = el('button', { type: 'button', className: 'tool', 'aria-label': t('ჩემი ადგილი'), onclick: async () => { if (await locate()) goHome(); } }, icon('target'));
  const sos = el('button', { type: 'button', className: 'sosbtn', 'aria-label': 'SOS', onclick: () => sosPressed((point) => {
    if (point) { here = point; goHome(); }
    load().catch(() => {});
  }) }, 'SOS');
  const chips = SERVICES.map(([kind, mark, label]) => el('button', { type: 'button', 'aria-pressed': 'false', onclick: () => choose(kind) }, el('i', { 'aria-hidden': 'true' }, mark), t(label)));
  const bar = el('div', { className: 'servicebar', role: 'group', 'aria-label': t('ახლომახლო სერვისები') }, ...chips,
    el('a', { className: 'emergency', href: 'tel:112' }, el('i', { 'aria-hidden': 'true' }, '📞'), '112'));
  const whereami = el('button', { type: 'button', className: 'whereami', onclick: () => locate().then((ok) => ok && goHome()) }, el('span', { className: 'drop' }), el('small', {}, t('სად ვარ?')));
  app.replaceChildren(appbar(found), el('div', { className: 'mapview' }, map.box, whereami, bar, sos,
    el('div', { className: 'maptools' }, step('გადიდება', 0.6, '+'), step('დაპატარავება', -0.6, '−'), home),
    strip, card, panel), nav('map'));

  const metres = (p) => (here ? distance(here, p) : null);
  const about = (p) => (here ? `${far(metres(p))} · ${ago(p.updated)}` : ago(p.updated));
  const sorted = () => [...data.people].sort((a, b) => (here ? metres(a) - metres(b) : b.updated - a.updated));
  // ჩემი ადგილი შუაში; ახლოს მყოფი ხალხი და ნაპოვნი ადგილებიც ეკრანზე.
  function goHome(bottom = 170) {
    const near = (p) => !here || distance(here, p) < 5000;
    const points = [...data.people.filter(near), ...(service ? service.list.slice(0, 6) : [])];
    const center = here || points[0];
    if (center) map.fit(center, points, { bottom });
  }
  function show(p) {
    map.go(p.lat, p.lon, Math.max(map.view().zoom, 16.6));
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

    const people = sorted();
    const pins = people.map((p) => ({ lat: p.lat, lon: p.lon, node: el('button', { type: 'button', className: 'pin', 'aria-label': `${p.name}, ${about(p)}`, onclick: () => personSheet(p) },
      el('span', { className: 'drop' }, avatar(p)), el('small', {}, p.name), here ? el('em', {}, far(metres(p))) : null) }));
    if (service && here) {
      const mark = SERVICES.find((x) => x[0] === service.kind)[1];
      for (const place of service.list) {
        pins.push({ lat: place.lat, lon: place.lon, node: el('button', { type: 'button', className: 'place', 'aria-label': `${place.name || t('უსახელო')}, ${far(distance(here, place))}`, onclick: () => placeSheet(place) },
          el('span', {}, mark), el('em', {}, far(distance(here, place)))) });
      }
    }
    whereami.hidden = !!here;
    if (here) pins.push({ lat: here.lat, lon: here.lon, node: el('span', { className: 'me-dot', role: 'img', 'aria-label': t('ჩემი ადგილი') }, el('span', { className: 'drop' }, avatar(me))) });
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
      goHome(panel.offsetHeight + 10);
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
    if (who !== known && !service) goHome();
    known = who;
    // რუკა ნახა — ახალი გაზიარების მრიცხველი იშლება.
    if (!document.hidden) await api('/api/location/seen', { method: 'POST' }).then(refreshBadge);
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
        goHome();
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

  const resize = () => { map.draw(); map.refresh(); };
  addEventListener('resize', resize);
  const clock = setInterval(() => load().catch(() => {}), 60000);
  view = { refresh: () => { map.refresh(); return load(); }, onLocation: load, leave: () => {
    removeEventListener('resize', resize);
    clearInterval(clock);
    try { localStorage.setItem(VIEW_KEY, JSON.stringify(map.view())); } catch { /* კერძო რეჟიმი */ }
    map.destroy();
  } };
  map.draw();
  await load();
  // ნებართვა უკვე თუ არის, ჩემს ადგილს ჩუმად ვიგებ; თუ არა — კითხვას არ ვაჩენ.
  const granted = await navigator.permissions?.query({ name: 'geolocation' }).then((p) => p.state === 'granted', () => false);
  if ((granted || data.mine) && await locate(true)) goHome();
}
