'use strict';
const app = document.getElementById('app');
const APK = 'https://github.com/bakakuri/nubochat/releases/download/apk/nubo.apk';
let me = null;
let events = null;
let view = {};      // მიმდინარე ეკრანი: { onMessage, onUpdate, onRead, onGroup, refresh, leave }
let renderId = 0;
let jumpTo = null;  // ძიებაში არჩეული შეტყობინება: ჩატის გახსნისას მასთან მივდივართ
let newCode = null; // აღდგენის კოდი, რომელიც ერთხელ უნდა ვაჩვენოთ
let streamId = null; // ეს კავშირი სერვერზე (ონლაინ სტატუსისთვის)

// ---- დამხმარეები (ტექსტი ყოველთვის textContent-ით ჩაისმის) ----
function el(tag, props = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (k in n) n[k] = v; else n.setAttribute(k, v);
  }
  n.append(...kids.filter((x) => x != null && x !== false));
  return n;
}
const ICONS = {
  chat: 'M4 5h16v11H9l-5 4z', grid: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
  pin: 'M12 21s7-6 7-12a7 7 0 10-14 0c0 6 7 12 7 12zM12 11.5a2.5 2.5 0 100-5 2.5 2.5 0 000 5z',
  mail: 'M4 5h16a1 1 0 011 1v12a1 1 0 01-1 1H4a1 1 0 01-1-1V6a1 1 0 011-1zM3.5 6.5L12 13l8.5-6.5',
  phone: 'M5 4h4l2 5-3 2a11 11 0 005 5l2-3 5 2v4a2 2 0 01-2 2A16 16 0 013 6a2 2 0 012-2z',
  user: 'M12 12a4 4 0 100-8 4 4 0 000 8zM4 21a8 8 0 0116 0', plus: 'M12 5v14M5 12h14', back: 'M15 5l-7 7 7 7',
  photo: 'M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4', send: 'M4 12l16-8-6 16-2-6z',
  mic: 'M12 3a3 3 0 00-3 3v5a3 3 0 006 0V6a3 3 0 00-3-3zM5 11a7 7 0 0014 0M12 18v3', close: 'M6 6l12 12M18 6L6 18',
  eye: 'M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7zM12 15a3 3 0 100-6 3 3 0 000 6z',
  next: 'M9 5l7 7-7 7',
  ticks: 'M2 13l4 4 8-9M11 16l1 1 9-10',
  users: 'M9 11a3.5 3.5 0 100-7 3.5 3.5 0 000 7zM2.5 20a6.5 6.5 0 0113 0M16 4.5a3.5 3.5 0 010 6.5M18 14.5a6 6 0 013.5 5.5',
  check: 'M5 12l5 5 9-10',
  lock: 'M6 11h12v9H6zM8 11V8a4 4 0 018 0v3',
  download: 'M12 4v11m-5-5l5 5 5-5M5 20h14',
  shield: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z',
  logout: 'M9 5H5v14h4M15 8l4 4-4 4M19 12H9',
  globe: 'M12 3a9 9 0 100 18 9 9 0 000-18zM3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18',
  camera: 'M4 8h4l2-3h4l2 3h4v11H4zM12 16a3 3 0 100-6 3 3 0 000 6z',
  video: 'M3 7a2 2 0 012-2h9a2 2 0 012 2v10a2 2 0 01-2 2H5a2 2 0 01-2-2zM16 10l5-3v10l-5-3',
  hangup: 'M3 15c0-3 4-5 9-5s9 2 9 5l-2 2-4-1.5V13a14 14 0 00-6 0v2.5L5 17z',
  flip: 'M4 9a8 8 0 0114-3l2 2M20 4v4h-4M20 15a8 8 0 01-14 3l-2-2M4 20v-4h4',
  target: 'M12 7a5 5 0 100 10 5 5 0 000-10zM12 2v3M12 19v3M2 12h3M19 12h3',
  qr: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2v2h-2zM18 18h2v2h-2zM18 14h2M14 18v2',
  alert: 'M12 4l9 16H3zM12 10v4M12 17h.01',
  block: 'M12 3a9 9 0 100 18 9 9 0 000-18zM6 6l12 12',
  spark: 'M11 3l2 6 6 2-6 2-2 6-2-6-6-2 6-2zM19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z',
  trash: 'M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3',
  reply: 'M10 8V4l-7 7 7 7v-4c6 0 9 2 11 6 0-8-4-12-11-12z',
  clip: 'M20 11l-8 8a5 5 0 01-7-7l9-9a3.5 3.5 0 015 5l-9 9a2 2 0 01-3-3l8-8',
  down: 'M12 4v11m-5-5l5 5 5-5M5 20h14',
  tack: 'M9 4h6l-1 6 3 3v2H7v-2l3-3zM12 15v6',
  quiet: 'M6 16v-5a6 6 0 019-5M18 10v6l2 2H8M4 4l16 16M10 21h4',
  moon: 'M20 14A8 8 0 1110 4a7 7 0 0010 10z',
  crown: 'M4 18h16M4 18L3 8l5 4 4-7 4 7 5-4-1 10',
  spark: 'M12 3l2.2 6.3L20.5 12l-6.3 2.2L12 20.5l-2.2-6.3L3.5 12l6.3-2.2z',
  edit: 'M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4',
  gear: 'M12 15a3 3 0 100-6 3 3 0 000 6zM10 3h4l.5 2.5 1.8 1 2.4-.9 2 3.5-1.9 1.7v2.4l1.9 1.7-2 3.5-2.4-.9-1.8 1L14 21h-4l-.5-2.5-1.8-1-2.4.9-2-3.5 1.9-1.7v-2.4L3.3 9.1l2-3.5 2.4.9 1.8-1z',
  search: 'M11 4a7 7 0 100 14 7 7 0 000-14zM20 20l-4-4',
  bell: 'M6 16v-5a6 6 0 1112 0v5l2 2H4zM10 21a2 2 0 004 0',
  archive: 'M3 4h18v4H3zM5 8v11a1 1 0 001 1h12a1 1 0 001-1V8M10 12h4',
  location: 'M12 21s7-6 7-12a7 7 0 10-14 0c0 6 7 12 7 12zM12 11.5a2.5 2.5 0 100-5 2.5 2.5 0 000 5z',
  doc: 'M6 3h8l5 5v13H6zM14 3v5h5M9 13h7M9 17h7',
  music: 'M9 18V5l11-2v13M9 18a3 3 0 11-6 0 3 3 0 016 0zM20 16a3 3 0 11-6 0 3 3 0 016 0z',
  poll: 'M5 20V10M12 20V4M19 20v-7',
  clock: 'M12 3a9 9 0 100 18 9 9 0 000-18zM12 7v5l3 2',
  play: 'M7 5l12 7-12 7z', pause: 'M8 5v14M16 5v14', more: 'M12 5h.01M12 12h.01M12 19h.01',
};
function icon(name) {
  const ns = 'http://www.w3.org/2000/svg';
  const s = document.createElementNS(ns, 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS(ns, 'path');
  p.setAttribute('d', ICONS[name]);
  s.append(p);
  return s;
}
// ადამიანის სურათზე შეხება მის პროფილს ხსნის.
const profileLink = (uid, node) => el('a', { href: uid === me.id ? '#/profile' : `#/u/${uid}`, className: 'tolink', 'aria-label': t('პროფილის ნახვა') }, node);
const avatar = (u, small) => el('div', { className: `av c${u.id % 5}${small ? ' small' : ''}` },
  u.avatar ? el('img', { src: `/api/avatars/${u.avatar}`, alt: '' }) : [...u.name][0].toUpperCase());
const duration = (sec) => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;
const preview = (m) => (m.deleted ? t('წაშლილი შეტყობინება') : m.photo ? t('ფოტო') : m.voice ? t('ხმოვანი')
  : m.round ? t('ვიდეო შეტყობინება') : m.lat != null ? t('მდებარეობა') : m.file ? (isVideo(m.file) ? t('ვიდეო') : m.file_name) : Nardi.preview(Watch.preview(Music.preview(m.body))));
// Intl-ს ქართული ყველა მოწყობილობაზე არ აქვს, ამიტომ დროსა და თარიღს თვითონ ვაწყობთ.
const two = (n) => String(n).padStart(2, '0');
const time = (ts) => { const d = new Date(ts); return `${two(d.getHours())}:${two(d.getMinutes())}`; };
function toast(text) {
  const t = el('div', { className: 'toast', role: 'status' }, text);
  document.body.append(t);
  setTimeout(() => t.remove(), 3500);
}
async function api(url, { method = 'GET', body, raw } = {}) {
  const headers = { 'X-Nubo': '1' };
  if (body) headers['Content-Type'] = 'application/json';
  let res;
  try {
    res = await fetch(url, { method, headers, body: raw || (body && JSON.stringify(body)) });
  } catch { throw new Error(t('ინტერნეტთან კავშირი არ არის')); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && me) { signedOut(); }
    throw Object.assign(new Error(t(data.error || 'შეცდომა')), { status: res.status });
  }
  return data;
}
// ქვედა მენიუ: ხატულები სურათებია, პროფილის ადგილას მომხმარებლის ფოტო.
// ნავიგაციის წითელი მრიცხველები: რა არის ჯერ სანახავი.
let badges = {};
let badgeTimer = 0;
const BADGE_LABELS = { chats: 'წაუკითხავი', spaces: 'წაუკითხავი', map: 'ახალი გაზიარება', calls: 'გამოტოვებული ზარი', profile: 'ღია საჩივარი' };
function paintBadge() {
  for (const link of document.querySelectorAll('nav a[data-key]')) {
    const count = badges[link.dataset.key] || 0;
    const badge = link.querySelector('.navbadge');
    badge.textContent = count > 99 ? '99+' : String(count);
    badge.hidden = !count;
    link.classList.toggle('alert', !!count);
    const label = link.querySelector('span').textContent;
    link.setAttribute('aria-label', count ? `${label}, ${t(BADGE_LABELS[link.dataset.key])}: ${count}` : label);
  }
}
function refreshBadge() {
  clearTimeout(badgeTimer);
  badgeTimer = setTimeout(async () => {
    if (!me) return;
    try {
      badges = await api('/api/badges');
      paintBadge();
    } catch { /* შემდეგ ჯერზე */ }
  }, 150);
}
function nav(active) {
  const item = (href, key, pic, label) => el('a', { href, className: active === key ? 'on' : '', 'aria-label': label, 'data-key': key },
    el('i', { className: 'pic', 'aria-hidden': 'true' }, pic, el('b', { className: 'navbadge', hidden: true })), el('span', {}, label));
  const image = (name) => el('img', { src: `/nav-${name}.webp`, alt: '' });
  const bar = el('nav', {}, item('#/', 'chats', image('chats'), t('ჩატები')), item('#/spaces', 'spaces', image('spaces'), t('სივრცეები')),
    item('#/map', 'map', image('map'), t('რუკა')), item('#/calls', 'calls', image('calls'), t('ზარები')), item('#/profile', 'profile', avatar(me), t('პროფილი')));
  queueMicrotask(() => { paintBadge(); refreshBadge(); });
  return bar;
}
const back = (to = '#/') => el('button', { type: 'button', className: 'round', 'aria-label': t('უკან'), onclick: () => (location.hash = to) }, icon('back'));

// ---- ქვემოდან ამოსული არჩევანი ----
function sheet(actions, note, top) {
  const close = () => shade.remove();
  const shade = el('div', { className: 'shade', onclick: (e) => { if (e.target === shade) close(); } },
    el('div', { className: 'sheet glass' }, top ? top(close) : null, note ? el('p', { className: 'ask' }, note) : null, ...actions.map(([label, fn, danger]) => el('button', { type: 'button', className: danger ? 'danger' : '', onclick: () => { close(); fn(); } }, label)),
      el('button', { type: 'button', onclick: close }, t('გაუქმება'))));
  document.body.append(shade);
}

// ---- ხმოვანის დაკვრა (ერთდროულად მხოლოდ ერთი) ----
let player = null; // { audio, name, paint }
function stopPlayer() {
  if (!player) return;
  player.audio.pause();
  const { paint } = player;
  player = null;
  paint(false, 0);
}
// ტალღის ზოლები დეკორატიულია: სიმაღლე ფაილის სახელიდან გამოითვლება, ფერი აჩვენებს სად ვართ.
function wave(seed, bars = 22) {
  let h = 7;
  return el('span', { className: 'wave', 'aria-hidden': 'true' }, ...Array.from({ length: bars }, (_, i) => {
    h = (h * 31 + seed.charCodeAt(i % seed.length) + i) % 997;
    return el('i', { className: `h${h % 6}` });
  }));
}
// გრძელი დაჭერა ან მარჯვენა ღილაკი (iOS-ზე contextmenu არ ჩნდება, ამიტომ დროსაც ვითვლით).
function hold(node, fn) {
  let timer, x, y, fired = false;
  const stop = () => clearTimeout(timer);
  node.addEventListener('pointerdown', (e) => {
    fired = false;
    if (e.button) return;
    x = e.clientX; y = e.clientY;
    timer = setTimeout(() => { fired = true; fn(); }, 500);
  });
  node.addEventListener('pointermove', (e) => { if (Math.abs(e.clientX - x) + Math.abs(e.clientY - y) > 10) stop(); });
  for (const type of ['pointerup', 'pointercancel', 'pointerleave']) node.addEventListener(type, stop);
  node.addEventListener('contextmenu', (e) => { e.preventDefault(); stop(); if (!fired) { fired = true; fn(); } });
  // მენიუს გახსნის შემდეგ თითის აღება ფოტოს ან ხმოვანს აღარ რთავს.
  node.addEventListener('click', (e) => { if (fired && e.detail) { e.preventDefault(); e.stopPropagation(); } fired = false; }, true); // detail 0 = კლავიატურა
}
// შეტყობინების ჟესტები: გაწევა მარჯვნივ — პასუხი, მარცხნივ — წაშლა; ორმაგი შეხება — გული.
function gestures(node, { reply, remove, heart }) {
  let x, y, dx = 0, state = 0, swiped = false, last = 0, opening = 0;
  const reset = () => { state = 0; node.classList.remove('swiping', 'goright', 'goleft', 'armed'); node.style.transform = ''; };
  node.addEventListener('pointerdown', (e) => {
    swiped = false; dx = 0;
    // მაუსით გაწევა არ მუშაობს: იქ მენიუ მარჯვენა ღილაკზეა.
    state = e.pointerType !== 'mouse' && !e.target.closest('video, input') ? 1 : 0;
    x = e.clientX; y = e.clientY;
  });
  node.addEventListener('pointermove', (e) => {
    if (!state) return;
    const mx = e.clientX - x, my = e.clientY - y;
    if (state === 1) {
      if (Math.abs(my) > 12 && Math.abs(my) > Math.abs(mx)) { state = 0; return; } // სიის გადახვევაა
      if (Math.abs(mx) < 14 || Math.abs(mx) < Math.abs(my) * 1.5) return;
      if (mx > 0 && !reply) { state = 0; return; }
      state = 2; swiped = true; node.classList.add('swiping');
    }
    dx = Math.max(-96, Math.min(reply ? 96 : 0, mx));
    node.style.transform = `translateX(${dx}px)`;
    node.classList.toggle('goright', dx > 0);
    node.classList.toggle('goleft', dx < 0);
    node.classList.toggle('armed', Math.abs(dx) > 60);
  });
  node.addEventListener('pointerup', () => {
    const end = state === 2 ? dx : 0;
    reset();
    if (end > 60) reply(); else if (end < -60) remove();
  });
  node.addEventListener('pointercancel', reset);
  node.addEventListener('click', (e) => {
    if (swiped) { swiped = false; e.preventDefault(); e.stopPropagation(); return; }
    // detail 0: კლავიატურა ან ჩვენივე გამეორებული დაჭერა.
    if (!heart || e.defaultPrevented || !e.detail || e.target.closest('button, video, input')) return;
    if (e.timeStamp - last < 350) { clearTimeout(opening); last = 0; e.preventDefault(); heart(); return; }
    last = e.timeStamp;
    // ფოტო ცოტა დაგვიანებით იხსნება, რომ მეორე შეხება მოასწრო.
    const link = e.target.closest('a');
    if (link) { e.preventDefault(); opening = setTimeout(() => link.click(), 360); }
  }, true);
}
function voiceNode(m) {
  const button = el('button', { type: 'button', className: 'play', 'aria-label': t('ხმოვანის მოსმენა') }, icon('play'));
  const label = el('span', {}, duration(m.dur));
  const bars = wave(String(m.voice));
  const paint = (playing, at) => {
    button.replaceChildren(icon(playing ? 'pause' : 'play'));
    const done = Math.round((at / (m.dur || 1)) * bars.children.length);
    [...bars.children].forEach((b, i) => b.classList.toggle('on', i < done));
    bars.classList.toggle('started', at > 0);
    label.textContent = at ? `${duration(at)} / ${duration(m.dur)}` : duration(m.dur);
  };
  button.addEventListener('click', () => {
    if (player?.name === m.voice) {
      player.paint = paint;
      if (player.audio.paused) player.audio.play(); else player.audio.pause();
      return;
    }
    stopPlayer();
    const audio = new Audio(`/api/voice/${m.voice}`);
    Music.pause();
    const mine = player = { audio, name: m.voice, paint };
    const update = () => player === mine && mine.paint(!audio.paused, audio.currentTime);
    audio.addEventListener('timeupdate', update);
    audio.addEventListener('play', update);
    audio.addEventListener('pause', update);
    audio.addEventListener('ended', stopPlayer);
    audio.play().catch(() => { stopPlayer(); toast('ხმოვანი ვერ დაიკრა'); });
  });
  return el('div', { className: 'voice' }, button, bars, label);
}

// ---- ენის გადამრთველი ----
function langSwitch(redraw) {
  return el('div', { className: 'langs glass-light', role: 'group', 'aria-label': t('ენა') }, ...Object.keys(LANGS).map((code) =>
    el('button', { type: 'button', className: code === lang ? 'on' : '', 'aria-label': LANGS[code].name, 'aria-pressed': String(code === lang),
      onclick: () => { setLang(code); enablePush(); if (me) WebPush.sync(); redraw(); } }, code.toUpperCase())));
}
// ღრუბლები ფონზე (მხოლოდ პირველ, შესვლის და კონფიდენციალურობის გვერდზე).
function clouds() {
  return el('div', { className: 'clouds', 'aria-hidden': 'true' },
    ...[1, 2, 3, 4, 5, 6].map((n) => el('img', { src: '/cloud.webp', alt: '', className: `puff${n}` })),
    el('img', { src: '/cloud-bank.webp', alt: '', className: 'bank' }), el('div', { className: 'fade' }));
}
// ჰეადერის „Nubo“ მთავარ გვერდზე აბრუნებს; მთავარზე — სიის თავში ადის.
const toHome = (e) => {
  if (!['', '#', '#/'].includes(location.hash)) return;
  e.preventDefault();
  app.querySelector('.scroll')?.scrollTo({ top: 0, behavior: 'smooth' });
};
const homeLink = (className, ...kids) => el('a', { href: '#/', className, onclick: toHome }, ...kids);
const brand = () => homeLink('brand glass-light', logo(), 'Nubo');
const inApp = () => navigator.userAgent.includes('NuboApp');
// ახალი APK: მხოლოდ აპში და მხოლოდ მაშინ, როცა ახალი ვერსია მუდმივი გასაღებითაა აწყობილი.
let appAsked = null;
function appUpdate() {
  if (!inApp()) return Promise.resolve(null);
  appAsked ||= api('/api/app').then(({ app: latest }) => {
    const mine = window.NuboNative?.version?.() || 0;
    if (!latest?.signed || latest.version <= mine) return null;
    return { version: latest.version, over: !!window.NuboNative?.stable?.() }; // over: ზემოდან დადგება
  }).catch(() => null);
  return appAsked;
}
const updateText = (u) => (u.over ? t('Nubo-ს ახალი ვერსია გამოვიდა') : t('ახალი ვერსია: ჯერ ჩამოტვირთე, მერე ძველი აპი ერთხელ წაშალე და ახალი დააყენე'));
// ღრუბლიანი ილუსტრაცია (art-*.webp).
const illo = (name, extra = '') => el('img', { src: `/art-${name}.webp`, alt: '', className: `illo ${extra}`.trim() });
// მთავარი გვერდების ჰეადერი: ლოგო და ამ გვერდის ღილაკები.
const logo = () => el('span', { className: 'logo' }, el('img', { src: '/icon-192.png', alt: '' }), el('img', { src: '/art-santa-hat.webp', alt: '', className: 'santa' }));
const appbar = (...actions) => el('header', { className: 'appbar' }, homeLink('home', logo(), el('b', {}, 'Nubo')), el('span', { className: 'fill' }), ...actions);
// ჰეადერი ყველა გვერდზეა: თუ ეკრანს თავისი არ აქვს, დაბალ ვარიანტს ვუმატებთ.
new MutationObserver(() => {
  if (!me || newCode || !app.firstElementChild || app.querySelector(':scope > .appbar')) return;
  const bar = appbar();
  bar.classList.add('slim');
  app.prepend(bar);
}).observe(app, { childList: true });

// ---- პირველი გვერდი ----
function welcomeScreen() {
  const feature = (ic, text) => el('li', {}, icon(ic), t(text));
  app.replaceChildren(clouds(), el('div', { className: 'scroll public' }, el('div', { className: 'landing' },
    el('div', { className: 'lhead' }, brand(), langSwitch(welcomeScreen)),
    el('img', { className: 'hero', src: '/welcome.webp', alt: t('სამი მეგობარი ტელეფონებით წერს ერთმანეთს') }),
    el('h1', {}, t('შენი ხალხი\nერთ ადგილას')),
    el('ul', { className: 'features glass-light' }, feature('chat', 'პირადი და ჯგუფური ჩატი'), feature('mic', 'ხმოვანი შეტყობინებები'), feature('photo', 'ფოტოების გაგზავნა')),
    el('div', { className: 'grow' }),
    el('a', { className: 'primary cta', href: '#/register' }, t('ანგარიშის შექმნა')),
    el('a', { className: 'primary glass-light second', href: '#/login' }, t('შესვლა')),
    inApp() || WebPush.installed ? null : WebPush.ios
      ? el('button', { type: 'button', className: 'apk', onclick: () => WebPush.howTo() }, t('აიფონზე დაყენება'))
      : el('a', { className: 'apk', href: APK }, t('Android აპის ჩამოტვირთვა')),
    el('a', { className: 'legal', href: '#/privacy' }, t('კონფიდენციალურობა')))));
}

// ---- შესვლა / რეგისტრაცია / აღდგენა ----
function passwordField(placeholder, label, autocomplete) {
  const input = el('input', { type: 'password', placeholder: t(placeholder), 'aria-label': t(label), autocomplete, maxLength: 100, required: true });
  const eye = el('button', { type: 'button', className: 'eye', 'aria-label': t('პაროლის ჩვენება'), onclick: () => {
    const show = input.type === 'password';
    input.type = show ? 'text' : 'password';
    eye.setAttribute('aria-label', t(show ? 'პაროლის დამალვა' : 'პაროლის ჩვენება'));
    eye.classList.toggle('on', show);
  } }, icon('eye'));
  return { input, box: el('div', { className: 'field withbtn' }, input, eye) };
}
const textField = (placeholder, label, props) => el('input', { className: 'field', placeholder: t(placeholder), 'aria-label': t(label), required: true, ...props });
const art = (src, alt) => el('img', { className: 'art', src, alt: t(alt) });
const footLink = (question, href, label) => el('p', { className: 'foot' }, el('span', {}, t(question)), el('a', { href }, t(label)));

const AUTH = {
  login: { img: '/hello.webp', alt: 'გოგონა ღრუბელზე გესალმება', title: 'კეთილი დაბრუნება!', sub: 'შენი ხალხი გელოდება', button: 'შესვლა', foot: ['ანგარიში არ გაქვს?', '#/register', 'რეგისტრაცია'] },
  register: { img: '/friends.webp', alt: 'სამი მეგობარი ღრუბელზე ერთმანეთს ესალმება', title: 'შემოგვიერთდი', sub: 'ანგარიში ერთ წუთში იქმნება', button: 'ანგარიშის შექმნა', foot: ['უკვე გაქვს ანგარიში?', '#/login', 'შესვლა'] },
  recover: { img: '/key.webp', alt: 'გასაღები და ბოქლომი ღრუბელზე', title: 'პაროლის აღდგენა', sub: 'ჩაწერე შენი აღდგენის კოდი', button: 'პაროლის შეცვლა', foot: ['გაგახსენდა?', '#/login', 'შესვლა'] },
};
function authScreen(mode) {
  const page = AUTH[mode];
  const name = mode === 'register' ? textField('სახელი', 'სახელი', { autocomplete: 'name', maxLength: 40 }) : null;
  const username = textField('მომხმარებელი (a–z, 0–9)', 'მომხმარებლის სახელი', { autocomplete: 'username', autocapitalize: 'none', maxLength: 24 });
  const code = mode === 'recover' ? textField('აღდგენის კოდი', 'აღდგენის კოდი', { autocomplete: 'off', autocapitalize: 'characters', spellcheck: false, maxLength: 40 }) : null;
  const password = mode === 'login' ? passwordField('პაროლი', 'პაროლი', 'current-password')
    : passwordField(mode === 'recover' ? 'ახალი პაროლი' : 'პაროლი (მინ. 8 სიმბოლო)', mode === 'recover' ? 'ახალი პაროლი' : 'პაროლი', 'new-password');
  const error = el('div', { className: 'error', role: 'alert' });
  const submit = el('button', { className: 'primary cta', type: 'submit' }, t(page.button));
  const form = el('form', {
    className: 'auth glass-light',
    onsubmit: async (e) => {
      e.preventDefault();
      submit.disabled = true;
      error.textContent = '';
      try {
        const data = await api(`/api/${mode}`, { method: 'POST', body: { name: name?.value, username: username.value, code: code?.value, password: password.input.value } });
        signedIn(data.user, data.code);
      } catch (err) { error.textContent = err.message; }
      submit.disabled = false;
    },
  }, name, username, code, password.box,
    mode === 'login' ? el('a', { className: 'forgot', href: '#/recover' }, t('დაგავიწყდა პაროლი?')) : null,
    error, submit);
  app.replaceChildren(clouds(), el('div', { className: 'scroll public' }, el('div', { className: 'landing' },
    el('div', { className: 'lhead' }, back(mode === 'recover' ? '#/login' : '#/'), brand()),
    art(page.img, page.alt), el('h1', { className: 'title' }, t(page.title)), el('p', { className: 'sub' }, t(page.sub)),
    form,
    mode === 'register' ? el('p', { className: 'note' }, t('რეგისტრაციის შემდეგ მიიღებ აღდგენის კოდს. შეინახე: პაროლის დავიწყებისას დაგჭირდება.')) : null,
    el('div', { className: 'grow' }), footLink(...page.foot))));
}

// ---- აღდგენის კოდის ჩვენება ----
function codeScreen() {
  const code = el('output', { className: 'code' }, newCode);
  const copy = el('button', { type: 'button', className: 'primary glass-light second', onclick: async () => {
    try { await navigator.clipboard.writeText(newCode); toast(t('დაკოპირდა')); }
    catch { getSelection().selectAllChildren(code); toast(t('დააჭირე კოდს თითით და დააკოპირე')); }
  } }, t('დაკოპირება'));
  app.replaceChildren(clouds(), el('div', { className: 'scroll public' }, el('div', { className: 'landing' },
    el('div', { className: 'lhead' }, brand()),
    art('/key.webp', 'გასაღები და ბოქლომი ღრუბელზე'), el('h1', { className: 'title' }, t('შეინახე აღდგენის კოდი')),
    el('p', { className: 'sub' }, t('პაროლის დავიწყებისას მხოლოდ ამ კოდით აღადგენ. ჩაიწერე: მეორედ აღარ გამოჩნდება.')),
    el('div', { className: 'auth glass-light' }, code, copy),
    el('div', { className: 'grow' }),
    el('button', { type: 'button', className: 'primary cta', onclick: () => { newCode = null; if (location.hash !== '#/settings') history.replaceState(null, '', '#/'); render(); } }, t('შევინახე, გაგრძელება')))));
}
// ახალი კოდი პროფილიდან (ჯერ პაროლს ვკითხულობთ).
function askCode() {
  const password = passwordField('პაროლი', 'პაროლი', 'current-password');
  const error = el('div', { className: 'error', role: 'alert' });
  const submit = el('button', { className: 'primary', type: 'submit' }, t('აღდგენის კოდის მიღება'));
  const shade = el('div', { className: 'shade', onclick: (e) => { if (e.target === shade) shade.remove(); } },
    el('form', { className: 'sheet glass', onsubmit: async (e) => {
      e.preventDefault();
      submit.disabled = true;
      error.textContent = '';
      try {
        const data = await api('/api/recovery-code', { method: 'POST', body: { password: password.input.value } });
        me.hasCode = 1;
        newCode = data.code;
        render();
      } catch (err) { error.textContent = err.message; }
      submit.disabled = false;
    } }, el('p', { className: 'ask' }, `${t('ჩაწერე მიმდინარე პაროლი')}. ${me.hasCode ? t('ძველი კოდი გაუქმდება.') : ''}`),
      password.box, error, submit, el('button', { type: 'button', onclick: () => shade.remove() }, t('გაუქმება'))));
  document.body.append(shade);
  password.input.focus();
}

// ---- კონფიდენციალურობა ----
function privacyScreen() {
  app.replaceChildren(clouds(), el('div', { className: 'scroll public' }, el('div', { className: 'landing' },
    el('div', { className: 'lhead' }, back(me ? '#/settings' : '#/'), me ? null : brand(), langSwitch(privacyScreen)),
    el('h1', {}, t('კონფიდენციალურობა')),
    el('div', { className: 'policy glass-light' }, ...PRIVACY[lang].flatMap(([title, text]) => [el('h2', {}, title), el('p', {}, text)])))));
}

// ---- ჩატების სია ----
const WEEKDAYS = ['კვი', 'ორშ', 'სამ', 'ოთხ', 'ხუთ', 'პარ', 'შაბ'];
function dayLabel(ts) {
  const day = (d) => new Date(d).setHours(0, 0, 0, 0);
  const days = Math.round((day(Date.now()) - day(ts)) / 86400000);
  const d = new Date(ts);
  return days <= 0 ? t('დღეს') : days === 1 ? t('გუშინ') : `${two(d.getDate())}.${two(d.getMonth() + 1)}.${d.getFullYear()}`;
}
// დღეს: საათი; გუშინ; ბოლო კვირა: კვირის დღე; უფრო ძველი: თარიღი.
function when(ts) {
  const day = (d) => new Date(d).setHours(0, 0, 0, 0);
  const days = Math.round((day(Date.now()) - day(ts)) / 86400000);
  if (days <= 0) return time(ts);
  if (days === 1) return t('გუშინ');
  const d = new Date(ts);
  return days < 7 ? t(WEEKDAYS[d.getDay()]) : `${two(d.getDate())}.${two(d.getMonth() + 1)}`;
}
const face = (c) => (c.space ? spaceTile(c.space, c.cover) : c.grp && c.faces?.length > 1 ? el('div', { className: 'pair' }, avatar(c.faces[0]), avatar(c.faces[1])) : avatar(c));
function chatRow(c) {
  const who = c.sender === me.id ? t('შენ: ') : c.grp && c.sender ? `${c.sender_name}: ` : '';
  const mark = c.deleted ? null : c.voice ? 'mic' : c.photo ? 'photo' : c.round ? 'video' : c.lat != null ? 'location' : c.file ? 'clip' : null;
  const text = c.grp && !c.last ? t('ახალი ჯგუფი') : who + preview(c) + (mark === 'mic' && c.dur ? ` · ${duration(c.dur)}` : '');
  const flag = (name, label) => el('span', { className: 'flag', role: 'img', 'aria-label': t(label) }, icon(name));
  // ჯგუფი და სივრცე ჩვეულებრივი ჩატისგან განსხვავებულად ჩანს.
  const kind = c.space ? 'ofspace' : c.grp ? 'ofgroup' : '';
  // ბოლო ზარი თუ წერილზე ახალია, სწორედ ის ჩანს.
  const call = c.call && (c.call.missed ? 'გამოტოვებული ზარი' : c.call.video ? 'ვიდეოზარი' : 'ხმის ზარი');
  return el('a', { className: `chat${kind ? ` many ${kind}` : ''}${c.unread ? ' unread' : ''}${c.muted ? ' muted-chat' : ''}`, href: c.grp ? `#/group/${c.id}` : `#/chat/${c.id}` },
    el('span', { className: 'facewrap' }, face(c), c.online ? el('i', { className: 'dot', role: 'img', 'aria-label': t('ონლაინ') }) : null,
      c.unread ? el('i', { className: 'letter', role: 'img', 'aria-label': t('წაუკითხავი') }, icon('mail')) : null),
    el('div', { className: 'mid' }, el('div', { className: 'title' }, el('b', {}, c.name),
      kind ? el('span', { className: 'kind' }, icon('users'), t(kind === 'ofspace' ? 'სივრცე' : 'ჯგუფი')) : null,
      c.muted ? flag('quiet', 'ხმა გათიშულია') : null),
      el('div', { className: 'prev' }, call ? icon(c.call.video ? 'video' : 'phone') : mark ? icon(mark) : null, el('span', {}, call ? t(call) : text))),
    el('div', { className: 'side' }, el('span', {}, when(c.created)), c.unread ? el('span', { className: 'badge' }, String(c.unread)) : c.pinned ? flag('tack', 'დაპინულია') : null));
}
async function chatsScreen(id) {
  let chats = []; // არქივის გარეშე
  let stored = []; // არქივი: სტანდარტულად არსად ჩანს
  let shelf = false; // ჩამოქაჩვის შემდეგ საქაღალდე ჩანს
  const pull = el('div', { className: 'pullhint', 'aria-hidden': 'true' }, el('span', { className: 'spinwrap' }, pullRing(), icon('archive')),
    el('span', { className: 'idle' }, t('არქივი')), el('span', { className: 'busy' }, t('არქივი იტვირთება…')));
  const folder = el('a', { className: 'folder', href: '#/archive', hidden: true });
  const friends = el('div', { className: 'friends' });
  const list = el('div', { className: 'chatlist' });
  const row = (c) => { const node = chatRow(c); hold(node, () => chatMenu(c, load)); return swipeRow(c, node, load); };
  // ტელეფონი თუ შეტყობინებას ან ზარს არ გაატარებს, ადამიანმა უნდა იცოდეს.
  const setup = (needsSetup() || WebPush.needsEnable() || WebPush.needsInstall()) && !setupHidden() ? el('div', { className: 'setup' },
    el('a', { href: '#/notify' }, t(WebPush.needsInstall() ? 'დაამატე Nubo აიფონის მთავარ ეკრანზე' : 'შეტყობინებები და ზარები რომ მოვიდეს, დაასრულე გამართვა')),
    el('button', { type: 'button', 'aria-label': t('დახურვა'), onclick: () => { setupHidden(true); setup.remove(); } }, '✕')) : null;
  const update = el('div', { className: 'setup', hidden: true });
  appUpdate().then((u) => {
    let closed = 0;
    try { closed = Number(localStorage.getItem('nubo-update')); } catch { /* კერძო რეჟიმი */ }
    if (!u || closed >= u.version) return;
    update.replaceChildren(el('a', { href: APK }, updateText(u)),
      el('button', { type: 'button', 'aria-label': t('დახურვა'), onclick: () => { try { localStorage.setItem('nubo-update', String(u.version)); } catch { /* კერძო რეჟიმი */ } update.remove(); } }, '✕'));
    update.hidden = false;
  });
  const scroller = el('div', { className: 'scroll withfab' }, pull, update, setup || '', friends, folder, list);
  pullDown(scroller, pull, () => { shelf = true; paint(); }, () => !shelf);
  const toggle = el('button', { type: 'button', className: 'tool', 'aria-label': t('ძებნა'), onclick: () => { lastSearch = null; location.hash = '#/search'; } }, icon('search'));
  const empty = el('div', { className: 'empty' }, el('img', { src: '/plane.webp', alt: '' }),
    el('p', {}, t('ჯერ ჩატი არ გაქვს. დააჭირე +-ს და მოძებნე მეგობარი მომხმარებლის სახელით.')), el('a', { className: 'primary pill', href: '#/new' }, t('ახალი ჩატი')));
  app.replaceChildren(
    appbar(toggle, el('a', { href: '#/people', className: 'tool', 'aria-label': t('მომხმარებლები') }, icon('users')), el('a', { href: '#/new', className: 'tool accent', 'aria-label': t('ახალი ჩატი') }, icon('plus'))),
    scroller, aiButton(), nav('chats'));

  function paint() {
    // მეგობრების რიგი: ბოლო პირადი ჩატები, ფერადი რგოლი = წაუკითხავი.
    const people = chats.filter((c) => !c.grp).slice(0, 12);
    friends.hidden = !people.length;
    friends.replaceChildren(...people.map((c) => el('a', { className: c.unread ? 'friend unread' : 'friend', href: `#/chat/${c.id}` },
      el('span', { className: 'facewrap' }, el('span', { className: 'ring' }, avatar(c)), c.online ? el('i', { className: 'dot' }) : null), el('small', {}, c.name.split(' ')[0]))));
    folder.hidden = !shelf;
    folder.replaceChildren(el('span', { className: 'tile' }, icon('archive')),
      el('div', { className: 'mid' }, el('b', {}, t('არქივი')), el('span', {}, t('ჩატები: {n}', { n: stored.length }))), icon('next'));
    // სერვერი უკვე ბოლო წერილის ან ზარის მიხედვით ალაგებს (დაპინული თავშია).
    list.replaceChildren(...(chats.length ? chats.map(row) : stored.length ? [] : [empty]));
  }
  async function load() {
    const data = await api('/api/chats');
    if (id !== renderId) return;
    chats = data.chats.filter((c) => !c.archived);
    stored = data.chats.filter((c) => c.archived);
    paint();
  }
  let pending = 0;
  const soon = () => { clearTimeout(pending); pending = setTimeout(() => load().catch(() => {}), 300); };
  view = { onMessage: load, onUpdate: load, onRead: load, onGroup: load, onPresence: soon, onCallEnd: soon, refresh: load };
  await load();
}

// ---- არქივი ----
async function archiveScreen(id) {
  const list = el('div', { className: 'chatlist' });
  app.replaceChildren(subhead('#/', t('არქივი')), el('div', { className: 'scroll' },
    el('p', { className: 'hint' }, t('აქ არსებული ჩატებიდან ტელეფონზე შეტყობინება არ მოგდის.')), list), nav('chats'));
  async function load() {
    const { chats } = await api('/api/chats');
    if (id !== renderId) return;
    const stored = chats.filter((c) => c.archived);
    list.replaceChildren(...(stored.length ? stored.map((c) => { const node = chatRow(c); hold(node, () => chatMenu(c, load)); return swipeRow(c, node, load); })
      : [el('div', { className: 'empty' }, el('p', {}, t('არქივი ცარიელია')))]));
  }
  view = { onMessage: load, onUpdate: load, onRead: load, onGroup: load, refresh: load };
  await load();
}

// ---- მომხმარებლის ძებნა ----
function userSearch(id, results, row) {
  let timer;
  let seq = 0;
  return el('input', { className: 'search', placeholder: t('მომხმარებლის სახელი, მაგ. nino'), 'aria-label': t('მომხმარებლის ძებნა'), autocapitalize: 'none', oninput: (e) => {
    clearTimeout(timer);
    const term = e.target.value.trim();
    timer = setTimeout(async () => {
      const n = ++seq;
      try {
        const { users } = await api(`/api/users?q=${encodeURIComponent(term)}`);
        if (id !== renderId || n !== seq) return;
        if (!users.length) return results.replaceChildren(el('div', { className: 'empty' }, term.length < 2 ? null : illo('search'), el('p', {}, term.length < 2 ? t('ჩაწერე მინიმუმ 2 ასო') : t('ვერავინ მოიძებნა'))));
        results.replaceChildren(el('p', { className: 'label' }, t('ნაპოვნი')), ...users.map(row));
      } catch (err) { toast(err.message); }
    }, 250);
  } });
}
const person = (u, { photo, ...props }, ...right) => el(props.href ? 'a' : props.onclick ? 'button' : 'div', { ...(props.onclick ? { type: 'button' } : {}), ...props, className: 'person' },
  photo ? profileLink(u.id, avatar(u)) : avatar(u), el('div', { className: 'mid' }, el('b', {}, props.name || u.name), el('span', {}, `@${u.username}`)), ...right);
const subhead = (to, title) => el('div', { className: 'subhead' }, back(to), el('h1', {}, title));
const searchbox = (input) => el('div', { className: 'searchbox' }, icon('search'), input);
const tile = (name) => el('span', { className: 'tile', 'aria-hidden': 'true' }, icon(name));

function searchScreen(id) {
  const results = el('div', { className: 'people' });
  const input = userSearch(id, results, (u) => person(u, { href: `#/chat/${u.id}` }, icon('next')));
  app.replaceChildren(subhead('#/', t('ახალი ჩატი')), searchbox(input),
    el('div', { className: 'scroll' }, el('a', { href: '#/newgroup', className: 'newgroup' }, tile('users'),
      el('div', { className: 'mid' }, el('b', {}, t('ახალი ჯგუფი')), el('span', {}, t('რამდენიმე მეგობარი ერთ ჩატში'))), icon('next')), results));
  input.focus();
}
function newGroupScreen(id) {
  const picked = new Map();
  const results = el('div', { className: 'people' });
  const chips = el('div', { className: 'picked' });
  const name = el('input', { placeholder: t('მაგ. ოჯახი'), 'aria-label': t('ჯგუფის სახელი'), maxLength: 40 });
  const mark = (row) => {
    const on = picked.has(Number(row.dataset.id));
    row.setAttribute('aria-pressed', String(on));
    row.querySelector('.check').replaceChildren(icon(on ? 'check' : 'plus'));
  };
  const flip = (u) => { picked.has(u.id) ? picked.delete(u.id) : picked.set(u.id, u); paint(); };
  function paint() {
    chips.hidden = !picked.size;
    chips.replaceChildren(...[...picked.values()].map((u) => el('button', { type: 'button', 'aria-label': t('{name} — ამოშლა', { name: u.name }), onclick: () => flip(u) },
      el('span', { className: 'face' }, avatar(u), el('span', { className: 'x' }, icon('close'))), el('small', {}, u.name.split(' ')[0]))));
    results.querySelectorAll('.person').forEach(mark);
    create.textContent = picked.size ? `${t('ჯგუფის შექმნა')} · ${picked.size}` : t('ჯგუფის შექმნა');
  }
  const input = userSearch(id, results, (u) => {
    const row = person(u, { onclick: () => flip(u), 'data-id': u.id }, el('span', { className: 'check' }));
    mark(row);
    return row;
  });
  const create = el('button', { type: 'button', className: 'gradient bottom', onclick: async () => {
    create.disabled = true;
    try {
      const { group } = await api('/api/groups', { method: 'POST', body: { name: name.value, members: [...picked.keys()] } });
      location.hash = `#/group/${group.id}`;
    } catch (e) { toast(e.message); }
    create.disabled = false;
  } });
  paint();
  app.replaceChildren(subhead('#/new', t('ახალი ჯგუფი')),
    el('label', { className: 'groupname' }, tile('users'), el('div', {}, el('span', {}, t('ჯგუფის სახელი')), name)),
    chips, searchbox(input), el('div', { className: 'scroll' }, illo('group', 'small center'), results), create);
  name.focus();
}
async function groupInfoScreen(id, groupId) {
  const body = el('div', { className: 'scroll' });
  const leave = el('button', { type: 'button', className: 'leave', onclick: () => sheet([[leave.textContent, () => remove(me.id), true]]) }, t('ჯგუფიდან გასვლა'));
  const head = subhead(`#/group/${groupId}`, t('ჯგუფი'));
  let muted = false;
  const mute = el('button', { type: 'button', className: 'mutebtn', onclick: async () => {
    try { muted = (await chatPrefs({ group: groupId }, { muted: !muted })).muted; paintMute(); } catch (e) { toast(e.message); }
  } });
  const paintMute = () => mute.replaceChildren(icon('quiet'), el('span', {}, muted ? t('ხმის ჩართვა') : t('ხმის გათიშვა')));
  const heading = head.querySelector('h1');
  app.replaceChildren(head, body, el('div', { className: 'spacefoot' }, mute, leave));
  let search = null;
  async function remove(user) {
    try {
      await api('/api/group/remove', { method: 'POST', body: { group: groupId, user } });
      if (user === me.id) location.hash = '#/'; else await load();
    } catch (e) { toast(e.message); }
  }
  async function load() {
    const { group, members, muted: off } = await api(`/api/group?id=${groupId}`);
    if (id !== renderId) return;
    if (group.space) return spaceScreen(id, { id: groupId });
    muted = !!off;
    paintMute();
    const owner = group.owner === me.id;
    heading.textContent = t('ჯგუფი');
    if (owner && !search) {
      const results = el('div', { className: 'people' });
      const input = userSearch(id, results, (u) => person(u, { onclick: async () => {
        try {
          await api('/api/group/add', { method: 'POST', body: { group: groupId, user: u.id } });
          input.value = '';
          results.replaceChildren();
          await load();
        } catch (e) { toast(e.message); }
      } }, el('span', { className: 'check' }, icon('plus'))));
      const panel = el('div', { hidden: true }, searchbox(input), results);
      const add = el('button', { type: 'button', className: 'gradient', 'aria-expanded': 'false', onclick: () => {
        panel.hidden = !panel.hidden;
        add.setAttribute('aria-expanded', String(!panel.hidden));
        if (!panel.hidden) input.focus();
      } }, t('წევრის დამატება'));
      search = el('div', { className: 'adding' }, add, panel);
    }
    const others = members.filter((u) => u.id !== me.id).slice(0, 2);
    body.replaceChildren(
      el('div', { className: 'grouphead' }, face({ id: groupId, name: group.name, grp: true, faces: others }), el('h2', {}, group.name), el('p', {}, t('წევრები ({n})', { n: members.length }))),
      search || el('span'),
      el('div', { className: 'people' }, ...members.map((u) => person(u, u.id === me.id ? { photo: true, name: t('{name} (შენ)', { name: u.name }) } : { photo: true },
        u.id === group.owner ? el('span', { className: 'owner' }, t('შემქმნელი'))
          : null, u.id === me.id ? null : el('button', { type: 'button', className: 'callmini', 'aria-label': `${u.name} — ${t('მენიუ')}`, onclick: () =>
          userMenu(u, false, () => load(), owner ? [[t('{name} — ჯგუფიდან წაშლა', { name: u.name }), () => remove(u.id), true]] : []) }, icon('more'))))));
  }
  view = { onGroup: (g) => (g.id === groupId ? load() : null), refresh: load };
  await load();
}


// ---- საუბარი ----
async function shrink(file, max = 1600) {
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const c = el('canvas', { width: Math.round(bmp.width * k), height: Math.round(bmp.height * k) });
  const g = c.getContext('2d');
  g.fillStyle = '#fff';
  g.fillRect(0, 0, c.width, c.height);
  g.drawImage(bmp, 0, 0, c.width, c.height);
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error(t('ფოტო ვერ დამუშავდა')))), 'image/jpeg', 0.85));
}
async function chatScreen(id, peerId, isGroup) {
  const info = await api(isGroup ? `/api/group?id=${peerId}` : `/api/user?id=${peerId}`);
  if (id !== renderId) return;
  const to = isGroup ? { group: peerId } : { to: peerId };
  const toQuery = isGroup ? `group=${peerId}` : `to=${peerId}`;
  const box = el('div', { className: 'msgs', hidden: true });
  const hi = el('div', { className: 'empty hi', hidden: true }, el('img', { src: '/bubble.webp', alt: '' }), el('p', {}, t('ჯერ წერილი არ არის. მიესალმე!')));
  const scroller = el('div', { className: 'scroll' }, box, hi);
  const people = new Map(); // ჯგუფის წევრები სურათებისთვის
  // სივრცეში: ჩემი დონე (1 წევრი, 2 მოდერატორი, 3 შემქმნელი, 4 ადმინი) და სხვების.
  let space = false;
  let myRole = 0;
  let staff = {};
  let pinned = null;
  const moderates = (m) => myRole >= 2 && myRole > (staff[m.sender] || 1);
  const pinLabel = el('span', {});
  const unpin = el('button', { type: 'button', className: 'unpin', 'aria-label': t('დაპინვის მოხსნა'), onclick: () => pin(0) }, icon('close'));
  const pinBar = el('div', { className: 'pinbar', hidden: true },
    el('button', { type: 'button', className: 'pinned', onclick: () => jump(pinned.id) }, icon('tack'), pinLabel), unpin);
  async function pin(messageId) {
    try {
      await spacePost('pin', { id: peerId, message: messageId });
      await refreshHead();
    } catch (e) { toast(e.message); }
  }
  async function vote(messageId, choice) {
    try {
      const { poll } = await spacePost('vote', { message: messageId, choice });
      const m = seen.get(messageId)?.msg;
      if (m) put({ ...m, poll });
    } catch (e) { toast(e.message); }
  }
  const pollFor = (m) => pollNode(m.poll, (choice) => vote(m.id, choice));
  const seen = new Map(); // id -> { msg, node }
  const older = el('button', { type: 'button', className: 'older', hidden: true, onclick: () => load(Math.min(...seen.keys())) }, t('ძველი შეტყობინებები'));
  box.append(older);
  let bottom = null; // keepBottom; ველი ქვემოთ იქმნება
  const toBottom = () => (bottom ? bottom.down() : (scroller.scrollTop = scroller.scrollHeight));
  const atBottom = () => scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 80;

  function meta(m) {
    const mine = m.sender === me.id;
    const text = (m.forwarded && !m.deleted ? `${t('გადაგზავნილი')} · ` : '') + (m.edited && !m.deleted ? `${t('რედაქტირებული')} · ` : '') + time(m.created);
    const read = mine && !isGroup && m.read_at && !m.deleted;
    return el('div', { className: 'time' }, text,
      m.expires && !m.deleted ? el('span', { className: 'fades', role: 'img', 'aria-label': t('ქრებადი'), title: t('ქრებადი') }, icon('clock')) : null,
      read ? el('span', { className: 'read', role: 'img', 'aria-label': t('წაკითხულია'), title: t('წაკითხულია') }, icon('ticks')) : null,
      mine && !m.deleted ? el('button', { type: 'button', className: 'more', 'aria-label': t('შეტყობინების მენიუ'), onclick: () => actions(m.id) }, icon('more')) : null);
  }
  function bubble(m) {
    const mine = m.sender === me.id;
    const content = m.deleted ? el('i', { className: 'gone' }, icon('trash'), el('span', {},
      t('შეტყობინება წაიშალა') + (m.by ? ` · ${t('წაშალა: {name}', { name: m.by.name })}` : '') + (m.local ? ` (${t('მხოლოდ შენთან')})` : '')))
      : m.photo ? el('a', { href: `/api/photos/${m.photo}`, target: '_blank' }, el('img', { src: `/api/photos/${m.photo}`, alt: t('ფოტო'), onload: () => { if (bottom.stuck) toBottom(); } }))
      : m.voice ? voiceNode(m)
      : m.round ? roundNode(m, () => { if (bottom.stuck) toBottom(); })
      : m.lat != null ? locationNode(m)
      : m.file ? fileNode(m, () => { if (bottom.stuck) toBottom(); })
      : m.poll ? el('div', { className: 'pollbox' }, el('b', {}, `📊 ${m.body}`), pollFor(m))
      : Music.card(m.body) || Watch.card(m.body) || Nardi.card(m.body) || m.body;
    const media = !m.deleted && (m.photo || m.lat != null || (m.file && isVideo(m.file)));
    const card = el('div', { className: `bubble${mine ? ' me' : ''}${media ? ' media' : ''}${!m.deleted && m.round ? ' rounded' : ''}` },
      isGroup && !mine ? el('div', { className: `who t${m.sender % 5}` }, m.sender_name) : null,
      quoteNode(m, jump), content, reactionsNode(m, react), meta(m));
    if (!m.deleted || (m.local && mine)) hold(card, () => actions(m.id));
    if (!m.deleted) {
      gestures(card, { reply: info.blocked ? null : () => startReply(seen.get(m.id).msg), remove: () => removeSheet(m.id),
        heart: info.blocked ? null : () => heart(m.id, card) });
    }
    if (!isGroup || mine) return card;
    return el('div', { className: 'from' }, profileLink(m.sender, avatar(people.get(m.sender) || { id: m.sender, name: m.sender_name }, true)), card);
  }
  // დღეების გამყოფები ყოველ ცვლილებაზე თავიდან ისმება.
  function paintDays() {
    box.querySelectorAll('.day').forEach((n) => n.remove());
    let last = '';
    for (const key of [...seen.keys()].sort((a, b) => a - b)) {
      const { msg, node } = seen.get(key);
      const label = dayLabel(msg.created);
      if (label !== last) node.before(el('div', { className: 'day' }, label));
      last = label;
    }
  }
  let live = false; // პირველი ჩატვირთვის შემდეგ მოსული წერილები „ამოხტება“
  function put(m) {
    const old = seen.get(m.id);
    if (old) {
      // შიგთავსი თუ არ შეცვლილა, მხოლოდ დროის ხაზი ახლდება (ხმოვანი და ფოტო არ ითიშება).
      if (['body', 'photo', 'voice', 'file', 'deleted'].every((k) => old.msg[k] === m[k])) patch(old.node, m);
      else {
        if (player && old.msg.voice === player.name) stopPlayer();
        const node = bubble(m);
        old.node.replaceWith(node);
        old.node = node;
      }
      for (const r of live && !m.deleted ? m.reactions || [] : []) {
        const before = old.msg.reactions?.find((x) => x.e === r.e)?.users.length || 0;
        if (r.users.length > before) Motion.burst(old.node.querySelector('.reacts'), r.e);
      }
      const changed = old.msg.body !== m.body || old.msg.deleted !== m.deleted;
      old.msg = m;
      // ციტატები, რომლებიც ამ წერილს იმეორებს.
      if (changed) {
        for (const { msg } of [...seen.values()]) {
          if (msg.reply?.id === m.id) put({ ...msg, reply: { ...msg.reply, kind: msgKind(m), body: m.body.slice(0, 120) } });
        }
        if (replying === m.id && m.deleted) stopReply();
      }
      return;
    }
    const node = bubble(m);
    const next = [...seen.keys()].filter((k) => k > m.id).sort((a, b) => a - b)[0];
    if (live && !next) Motion.pop(node, m.sender === me.id);
    next ? seen.get(next).node.before(node) : box.append(node);
    seen.set(m.id, { msg: m, node });
    paintDays();
    greet();
  }
  // ციტატა, რეაქციები და დროის ხაზი ახლდება ისე, რომ ხმოვანი და ვიდეო არ გაითიშოს.
  function patch(node, m) {
    const card = node.matches('.bubble') ? node : node.querySelector('.bubble');
    const follow = atBottom();
    card.querySelector('.quote')?.remove();
    card.querySelector('.reacts')?.remove();
    const quote = quoteNode(m, jump);
    if (quote) { const who = card.querySelector('.who'); if (who) who.after(quote); else card.prepend(quote); }
    if (m.poll) card.querySelector('.poll')?.replaceWith(pollFor(m));
    const time = card.querySelector('.time');
    time.replaceWith(meta(m));
    const reacts = reactionsNode(m, react);
    if (reacts) card.querySelector('.time').before(reacts);
    if (follow) toBottom();
  }
  function jump(messageId) {
    const found = seen.get(messageId);
    if (!found) return toast(t('ეს ძველი წერილია, ჯერ ჩატვირთე'));
    bottom.release();
    found.node.scrollIntoView({ block: 'center' });
    found.node.classList.add('flash');
    setTimeout(() => found.node.classList.remove('flash'), 1400);
  }
  async function react(messageId, emoji) {
    try { put((await api('/api/react', { method: 'POST', body: { id: messageId, emoji } })).message); }
    catch (e) { toast(e.message); }
  }
  // ორმაგი შეხება: გული (მოხსნა ნიშნაკზე დაჭერით ხდება).
  function heart(messageId, card) {
    const big = el('span', { className: 'bigheart', 'aria-hidden': 'true' }, '❤️');
    card.append(big);
    setTimeout(() => big.remove(), 800);
    const m = seen.get(messageId)?.msg;
    if (m && !m.reactions?.some((r) => r.e === '❤️' && r.users.includes(me.id))) react(messageId, '❤️');
  }
  // ცარიელ საუბარს მისალმების სურათი ხვდება.
  function greet() {
    hi.hidden = seen.size > 0;
    box.hidden = !seen.size;
  }
  const markRead = () => {
    if (document.hidden) return;
    window.NuboNative?.read?.(isGroup ? `g${peerId}` : String(peerId)); // ტელეფონის შეტყობინებაც ქრება
    api('/api/read', { method: 'POST', body: isGroup ? { group: peerId } : { with: peerId } }).catch(() => {});
  };
  async function load(before) {
    const first = !seen.size;
    const data = await api(`/api/messages?${isGroup ? 'group' : 'with'}=${peerId}${before ? `&before=${before}` : ''}`);
    if (id !== renderId) return;
    // აპში დაბრუნებისას მოსული ახალი წერილიც ჩანს.
    const follow = first || (!before && (atBottom() || data.messages.some((m) => !seen.has(m.id))));
    const height = scroller.scrollHeight;
    data.messages.forEach(put);
    greet();
    if (before || first) older.hidden = !data.more;
    if (follow) toBottom(); else if (before) scroller.scrollTop += scroller.scrollHeight - height;
    if (!before) markRead();
  }

  // ---- პასუხი ----
  let replying = null;
  const replyName = el('b', {});
  const replyBody = el('span', {});
  const replyBar = el('div', { className: 'replybar', hidden: true }, icon('reply'), el('div', {}, replyName, replyBody),
    el('button', { type: 'button', 'aria-label': t('პასუხის გაუქმება'), onclick: () => stopReply() }, icon('close')));
  function startReply(m) {
    if (editing !== null) stopEdit();
    replying = m.id;
    replyName.textContent = m.sender === me.id ? t('შენ') : m.sender_name;
    replyBody.textContent = quoteText({ kind: msgKind(m), body: m.file && !isVideo(m.file) ? m.file_name : m.body });
    replyBar.hidden = false;
    input.focus();
  }
  function stopReply() { replying = null; replyBar.hidden = true; }
  // გაგზავნილ წერილს მიჰყვება არჩეული ციტატა.
  const replyQuery = () => (replying ? `&reply=${replying}` : '');

  // ---- რედაქტირება და წაშლა ----
  let editing = null;
  const editBar = el('div', { className: 'editbar glass', hidden: true }, el('span', {}, t('რედაქტირება')),
    el('button', { type: 'button', className: 'mini', onclick: () => stopEdit() }, t('გაუქმება')));
  function startEdit(m) {
    stopReply();
    editing = m.id;
    editBar.hidden = false;
    input.value = m.body;
    toggle();
    input.focus();
  }
  function stopEdit() {
    editing = null;
    editBar.hidden = true;
    input.value = '';
    toggle();
  }
  async function remove(messageId, scope = 'all') {
    try {
      const { message } = await api('/api/messages/delete', { method: 'POST', body: { id: messageId, scope } });
      if (editing === messageId) stopEdit();
      put(message);
    } catch (e) { toast(e.message); }
  }
  async function copy(text) {
    try { await navigator.clipboard.writeText(text); toast(t('დაკოპირდა')); }
    catch { toast(t('ვერ დაკოპირდა')); }
  }
  const hideItem = (messageId) => [t('წაშლა მხოლოდ ჩემთან'), () => remove(messageId, 'me'), true];
  // მარცხნივ გაწევა: სად წაიშალოს. ყველასთან — მხოლოდ საკუთარი (ან მოდერატორის უფლებით).
  function removeSheet(messageId) {
    const m = seen.get(messageId)?.msg;
    if (!m || m.deleted) return;
    sheet([...(m.sender === me.id || moderates(m) ? [[t('წაშლა ყველასთვის'), () => remove(messageId), true]] : []), hideItem(messageId)], t('შეტყობინების წაშლა'));
  }
  async function forwardSheet(messageId) {
    let chats;
    try { ({ chats } = await api('/api/chats')); } catch (e) { return toast(e.message); }
    sheet(chats.filter((c) => !c.archived).slice(0, 50).map((c) => [el('span', { className: 'fwd' }, face(c), el('b', {}, c.name)), async () => {
      try {
        await api('/api/messages/forward', { method: 'POST', body: { id: messageId, ...(c.grp ? { group: c.id } : { to: c.id }) } });
        toast(t('გადაიგზავნა'));
      } catch (e) { toast(e.message); }
    }]), t('ვის გადავუგზავნო?'));
  }
  function actions(messageId) {
    const m = seen.get(messageId)?.msg;
    if (!m) return;
    // მხოლოდ ჩემთან წაშლილი საკუთარი წერილი ჯერ კიდევ შეიძლება ყველასთან წაიშალოს.
    if (m.deleted) {
      if (m.local && m.sender === me.id) sheet([[t('წაშლა ყველასთვის'), () => remove(messageId), true]]);
      return;
    }
    const open = !info.blocked; // დაბლოკილთან პასუხი და რეაქცია არ იგზავნება
    const answer = open ? [[t('პასუხი'), () => startReply(m)]] : [];
    const save = m.file ? [[t('ჩამოტვირთვა'), () => download(m)]] : [];
    if (!m.poll) save.push([t('გადაგზავნა'), () => forwardSheet(messageId)]);
    const top = open ? reactionRow(m, react) : null;
    const manage = [
      ...(space && myRole >= 2 ? [pinned?.id === m.id ? [t('დაპინვის მოხსნა'), () => pin(0)] : [t('დაპინვა'), () => pin(m.id)]] : []),
      ...(m.poll && !m.poll.closed && (m.sender === me.id || myRole >= 2) ? [[t('გამოკითხვის დასრულება'), () => spacePost('poll/close', { message: m.id }).then(({ poll }) => put({ ...m, poll })).catch((e) => toast(e.message))]] : []),
    ];
    if (m.sender !== me.id) {
      const author = people.get(m.sender) || info.user || { id: m.sender, name: m.sender_name, username: '' };
      // დაბლოკვის შემდეგ საუბარი თავიდან იხატება, რომ მისი წერილები გაქრეს.
      const after = () => render();
      return sheet([
        ...answer, ...save, ...manage,
        ...(m.body ? [[t('კოპირება'), () => copy(m.body)]] : []),
        ...(moderates(m) ? [[t('წაშლა ყველასთვის'), () => sheet([[t('ნამდვილად წაშალო?'), () => remove(messageId), true]]), true]] : []),
        hideItem(messageId),
        [t('საჩივარი'), () => reportSheet(author, m.id, after), true],
        [t('დაბლოკვა'), () => confirmBlock(author, after), true],
      ], null, top);
    }
    sheet([
      ...answer, ...save, ...manage,
      ...(m.body ? [...(m.poll ? [] : [[t('რედაქტირება'), () => startEdit(m)]]), [t('კოპირება'), () => copy(m.body)]] : []),
      hideItem(messageId),
      [t('წაშლა ყველასთვის'), () => sheet([[t('ნამდვილად წაშალო?'), () => remove(messageId), true]]), true],
    ], null, top);
  }

  // ---- ტექსტი და ფოტო ----
  let lastTyping = 0;
  const input = el('input', { placeholder: t('შეტყობინება'), 'aria-label': t('შეტყობინება'), maxLength: 4000, autocomplete: 'off', oninput: () => {
    toggle();
    if (editing === null && input.value.trim() && Date.now() - lastTyping > 3000) {
      lastTyping = Date.now();
      api('/api/typing', { method: 'POST', body: to }).catch(() => {});
    }
  } });
  const shown = (message) => { if (id !== renderId) return; if (!seen.has(message.id)) put(message); toBottom(); };
  bottom = keepBottom(scroller, box, input);
  // ერთი ფაილი: პროცენტი და გაუქმება ატვირთვის ქოვერზეა. ფოტო პატარავდება;
  // ანიმაციური და ვერ შემცირებადი სურათი უცვლელი, ფაილად მიდის.
  // აბრუნებს: true გაიგზავნა, null ეს ვერ გაიგზავნა, false დანარჩენიც აღარ გაიგზავნოს.
  async function sendOne(f, asPhoto, count, reply) {
    if (!f.size) { toast(t('ფაილი ცარიელია')); return null; }
    const photo = asPhoto && !/^image\/(gif|svg)/.test(f.type);
    const job = upJob(f, { label: count + (photo ? t('ფოტო') : f.name) });
    let body = f;
    let url = `/api/files?${toQuery}&name=${encodeURIComponent(f.name)}${reply}`;
    if (photo) try { body = await shrink(f); url = `/api/photos?${toQuery}${reply}`; } catch { /* ფაილად მიდის */ }
    try {
      const data = await job.send(url, body);
      if (!data) return false; // გაუქმდა
      shown(data.message);
      return true;
    } catch (e) {
      return e.status === 429 || e.status === 507 ? false : null; // შეცდომა ქოვერზე ჩანს
    }
  }
  // რამდენიმე ფაილი რიგრიგობით მიდის; პასუხი მხოლოდ პირველს ეკუთვნის.
  async function sendFiles(input, asPhoto = false) {
    const files = [...input.files];
    input.value = '';
    if (!files.length) return;
    let reply = replyQuery();
    let failed = 0;
    stopReply();
    for (const [i, f] of files.entries()) {
      const sent = await sendOne(f, asPhoto, files.length > 1 ? `${i + 1}/${files.length} · ` : '', reply);
      if (sent) reply = '';
      failed = sent === null ? failed + 1 : 0;
      // ორჯერ ზედიზედ შეცდომა (მაგ. ადგილი ამოიწურა): დანარჩენს აღარ ვცდით.
      if (sent === false || failed === 2) {
        const left = files.length - i - 1;
        if (left) toast(t('დანარჩენი {n} ფაილი არ გაიგზავნა', { n: left }));
        return;
      }
    }
  }
  const file = el('input', { type: 'file', accept: 'image/*', multiple: true, hidden: true, onchange: () => sendFiles(file, true) });
  const bigInput = (accept) => {
    const picker = el('input', { type: 'file', multiple: true, hidden: true, onchange: () => sendFiles(picker) });
    if (accept) picker.accept = accept;
    return picker;
  };
  const videoInput = bigInput('video/*');
  const anyInput = bigInput('');
  const audioInput = bigInput('audio/*');
  async function sendLocation() {
    if (!navigator.geolocation) return toast(t('მდებარეობა აქ არ მუშაობს'));
    toast(t('ვეძებ შენს მდებარეობას…'));
    navigator.geolocation.getCurrentPosition(({ coords }) => {
      if (id !== renderId) return;
      sheet([[t('გაგზავნა'), async () => {
        try {
          shown((await api('/api/messages', { method: 'POST', body: { ...to, location: { lat: coords.latitude, lng: coords.longitude }, reply: replying || undefined } })).message);
          stopReply();
        } catch (e) { toast(e.message); }
      }]], t('გავაგზავნო შენი ახლანდელი მდებარეობა? (სიზუსტე ±{n} მ)', { n: Math.round(coords.accuracy) }));
    }, () => toast(t('მდებარეობაზე წვდომა არ არის. აპში მიეცი ნებართვა.')), { enableHighAccuracy: true, timeout: 15000 });
  }
  const attachGrid = (close) => el('div', { className: 'attach' }, ...[
    ['photo', 'ფოტო', () => file.click()], ['video', 'ვიდეო', () => videoInput.click()], ['doc', 'დოკუმენტი', () => anyInput.click()],
    ['music', 'აუდიო', () => audioInput.click()], ['location', 'მდებარეობა', sendLocation],
    ...(space ? [['poll', 'გამოკითხვა', () => pollSheet(peerId, shown)]] : []),
  ].map(([mark, label, fn]) => el('button', { type: 'button', className: `a-${mark}`, onclick: () => { close(); fn(); } }, el('i', {}, icon(mark)), el('span', {}, t(label)))));
  const pick = el('button', { type: 'button', className: 'round', 'aria-label': t('მიმაგრება'), onclick: () => sheet([], null, attachGrid) }, icon('clip'));
  const sendButton = el('button', { type: 'submit', className: 'round accent', 'aria-label': t('გაგზავნა'), hidden: true }, icon('send'));
  const micButton = el('button', { type: 'button', className: 'round accent recbtn' }); // ხმა ან ვიდეო
  const holdHint = el('div', { className: 'holdhint' });
  function toggle() {
    const text = !!input.value.trim() || editing !== null;
    sendButton.hidden = !text;
    micButton.hidden = text;
  }
  const form = el('form', { className: 'composer', onsubmit: async (e) => {
    e.preventDefault();
    const body = input.value.trim();
    if (!body || sendButton.disabled) return;
    sendButton.disabled = true;
    try {
      if (editing !== null) {
        const { message } = await api('/api/messages/edit', { method: 'POST', body: { id: editing, body } });
        stopEdit();
        put(message);
      } else {
        const { message } = await api('/api/messages', { method: 'POST', body: { ...to, body, reply: replying || undefined } });
        Motion.sent(form);
        stopReply();
        lastTyping = 0;
        input.value = '';
        toggle();
        if (!seen.has(message.id)) put(message);
        toBottom();
      }
    } catch (err) { toast(err.message); }
    sendButton.disabled = false;
    input.focus();
  } }, pick, file, videoInput, anyInput, audioInput, input, micButton, sendButton, holdHint);

  // ---- ხმოვანის და მრგვალი ვიდეოს ჩაწერა ----
  // ერთი შეხება: იწერება „გაგზავნამდე“. დაჭერით: იწერება აშვებამდე. გვერდზე გადასმა: ხმა ⇄ ვიდეო.
  const NOTE_SEC = 60;
  let rec = null;
  let asking = false;
  const recTime = el('span', { className: 'rectime' });
  const recSend = el('button', { type: 'button', className: 'round accent', 'aria-label': t('ხმოვანის გაგზავნა'), onclick: () => finish(true) }, icon('send'));
  const recCancel = el('button', { type: 'button', className: 'round', 'aria-label': t('ჩაწერის გაუქმება'), onclick: () => finish(false) }, icon('close'));
  const recWave = wave('nubo-recording', 14);
  const recBar = el('div', { className: 'composer', hidden: true }, recCancel, el('div', { className: 'recmid' }, recTime, recWave), recSend);
  const preview = el('video', { muted: true, autoplay: true });
  preview.muted = true;
  preview.playsInline = true;
  const camRing = ringNode();
  const cam = el('div', { className: 'notecam', hidden: true }, el('div', { className: 'camwrap' }, preview, camRing.node));
  const holdTime = el('span', { className: 'holdtime' });
  holdHint.replaceChildren(holdTime, el('span', {}, t('‹ გასაუქმებლად გადაწიე · აუშვი გასაგზავნად')));

  let recMode = 'voice';
  try { if (localStorage.getItem('nubo-rec') === 'video') recMode = 'video'; } catch { /* ხმა */ }
  function paintMic() {
    micButton.replaceChildren(icon(recMode === 'video' ? 'video' : 'mic'));
    micButton.setAttribute('aria-label', recMode === 'video' ? t('ვიდეო შეტყობინების ჩაწერა') : t('ხმოვანის ჩაწერა'));
  }
  function switchMode() {
    recMode = recMode === 'voice' ? 'video' : 'voice';
    try { localStorage.setItem('nubo-rec', recMode); } catch { /* მხოლოდ ამ გახსნაზე */ }
    paintMic();
    micButton.classList.remove('flip');
    void micButton.offsetWidth; // ანიმაცია თავიდან
    micButton.classList.add('flip');
    toast(recMode === 'video' ? t('ვიდეო შეტყობინების რეჟიმი') : t('ხმოვანის რეჟიმი'));
  }
  paintMic();

  let press = null; // { x, state: 'wait' | 'hold' | 'done', timer }
  micButton.addEventListener('pointerdown', (e) => {
    if (e.button) return;
    e.preventDefault();
    try { micButton.setPointerCapture(e.pointerId); } catch { /* ზოგ ბრაუზერში არ სჭირდება */ }
    const p = press = { x: e.clientX, state: 'wait' };
    p.timer = setTimeout(() => { p.state = 'hold'; record(true); }, 300);
  });
  micButton.addEventListener('pointermove', (e) => {
    if (!press || press.state === 'done') return;
    const moved = Math.abs(e.clientX - press.x);
    if (press.state === 'wait' && moved > 28) { clearTimeout(press.timer); press.state = 'done'; switchMode(); }
    else if (press.state === 'hold' && moved > 90) { press.state = 'done'; finish(false); toast(t('ჩაწერა გაუქმდა')); }
  });
  micButton.addEventListener('pointerup', () => {
    if (!press) return;
    const p = press;
    press = null;
    clearTimeout(p.timer);
    if (p.state === 'wait') record(false);
    else if (p.state === 'hold') {
      if (rec) finish(true); else if (asking) asking = 'released';
    }
  });
  micButton.addEventListener('pointercancel', () => { // მაგ. ნებართვის ფანჯარა: ჩაწერა „გაგზავნამდე“ გრძელდება
    if (!press) return;
    clearTimeout(press.timer);
    press = null;
    if (rec) lock();
  });
  micButton.addEventListener('contextmenu', (e) => e.preventDefault());
  micButton.addEventListener('click', (e) => { if (!e.detail) record(false); }); // კლავიატურა

  function lock() {
    if (!rec) return;
    rec.held = false;
    form.classList.remove('holding');
    form.hidden = true;
    recBar.hidden = false;
  }
  async function record(held) {
    if (rec || asking) return;
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) return toast('ხმოვანის ჩაწერა აქ არ მუშაობს');
    const video = recMode === 'video';
    asking = true;
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: video ? { facingMode: 'user', width: { ideal: 480 }, height: { ideal: 480 } } : false });
    } catch {
      asking = false;
      return toast(video ? t('კამერაზე ან მიკროფონზე წვდომა არ არის. აპში მიეცი ნებართვა.') : 'მიკროფონზე წვდომა არ არის. აპში: განაახლე აპი და მიეცი ნებართვა.');
    }
    const released = asking === 'released';
    asking = false;
    const drop = () => stream.getTracks().forEach((track) => track.stop());
    if (id !== renderId) return drop();
    if (released) { drop(); return toast(t('ძალიან მოკლეა: დააჭირე და გეჭიროს')); }
    stopPlayer();
    const types = video ? ['video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4'] : ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus'];
    const type = types.find((x) => MediaRecorder.isTypeSupported(x));
    const recorder = new MediaRecorder(stream, { ...(type ? { mimeType: type } : {}), audioBitsPerSecond: video ? 64000 : 32000, ...(video ? { videoBitsPerSecond: 800000 } : {}) });
    const chunks = [];
    const started = Date.now();
    const r = rec = { recorder, chunks, stream, dur: 0, video, held };
    r.done = new Promise((resolve) => (recorder.onstop = resolve));
    recorder.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
    const halt = () => {
      if (recorder.state === 'inactive') return;
      r.dur = (Date.now() - started) / 1000;
      recorder.stop();
      drop();
      clearInterval(r.timer);
    };
    r.halt = halt;
    const show = (text) => { recTime.textContent = text; holdTime.textContent = text; };
    const limit = video ? NOTE_SEC : 3600;
    r.timer = setInterval(() => {
      const sec = (Date.now() - started) / 1000;
      show(t('● იწერება {t}', { t: duration(sec) }));
      if (video) camRing.set(sec / NOTE_SEC);
      if (sec >= limit) { halt(); recWave.hidden = true; show(t('მაქსიმუმი {t}. გააგზავნე ან გააუქმე.', { t: duration(limit) })); }
    }, 100);
    show(t('● იწერება {t}', { t: '0:00' }));
    recorder.start(1000);
    recWave.hidden = false;
    recSend.setAttribute('aria-label', video ? t('ვიდეოს გაგზავნა') : t('ხმოვანის გაგზავნა'));
    if (video) { preview.srcObject = stream; preview.play().catch(() => {}); camRing.set(0); cam.hidden = false; }
    if (held) form.classList.add('holding'); else lock();
  }
  function closeRecorder() {
    rec = null;
    recBar.hidden = true;
    form.hidden = false;
    form.classList.remove('holding');
    cam.hidden = true;
    preview.srcObject = null;
  }
  async function finish(send) {
    const r = rec;
    if (!r || r.sending) return;
    r.halt();
    if (send && r.held && r.dur < 0.8) { closeRecorder(); return toast(t('ძალიან მოკლეა: დააჭირე და გეჭიროს')); }
    if (!send) return closeRecorder();
    r.sending = true;
    recSend.disabled = recCancel.disabled = true;
    await r.done;
    try {
      const blob = new Blob(r.chunks, { type: r.recorder.mimeType });
      const dur = Math.max(1, Math.round(r.dur));
      const url = r.video ? `/api/files?${toQuery}&name=video-note.${blob.type.includes('mp4') ? 'mp4' : 'webm'}&round=1&dur=${dur}${replyQuery()}`
        : `/api/voice?${toQuery}&dur=${dur}${replyQuery()}`;
      const data = await upJob(blob, { label: r.video ? t('ვიდეო შეტყობინება') : t('ხმოვანი'), keepError: false }).send(url, blob);
      if (data) {
        stopReply();
        if (!seen.has(data.message.id)) put(data.message);
        toBottom();
      }
      closeRecorder();
    } catch (e) {
      r.sending = false;
      lock(); // ჩანაწერი რჩება, თავიდან გაგზავნა შეიძლება
      toast(e.message);
    }
    recSend.disabled = recCancel.disabled = false;
  }

  const title = el('b', {});
  const sub = el('div', { className: 'muted' });
  const pic = el('div', {});
  let status = info.status || null;
  let plain = ''; // ჩვეულებრივი ქვესათაური
  let asked = false;
  const typing = new Map(); // ვინ წერს -> { name, timer }
  function paintSub() {
    const writers = [...typing.values()];
    sub.textContent = writers.length ? (isGroup ? t('{name} წერს…', { name: writers.map((w) => w.name).join(', ') }) : t('წერს…'))
      : status?.online ? t('ონლაინ') : status?.seen ? t('ბოლოს იყო {when}', { when: seenLabel(status.seen) }) : plain;
    sub.classList.toggle('live', writers.length > 0 || !!status?.online);
    sub.classList.toggle('typingnow', writers.length > 0);
    if (writers.length) sub.textContent = sub.textContent.replace('…', ''); // წერტილები მოძრაობს
  }
  function stopTyping(from) {
    clearTimeout(typing.get(from)?.timer);
    if (typing.delete(from)) paintSub();
  }
  function head(data) {
    if (isGroup) {
      for (const u of data.members) people.set(u.id, u);
      space = !!data.group.space;
      myRole = data.role || 0;
      staff = data.staff || {};
      pinned = data.pinned || null;
      pinBar.hidden = !pinned;
      unpin.hidden = myRole < 2;
      if (pinned) pinLabel.replaceChildren(el('b', {}, pinned.name), ` ${quoteText({ kind: pinned.kind, body: pinned.body })}`);
      pic.replaceChildren(face({ id: peerId, name: data.group.name, grp: true, space: data.group.space, cover: data.group.cover, faces: data.members.filter((u) => u.id !== me.id).slice(0, 2) }));
      if (data.group.official) {
        pic.replaceChildren(el('span', { className: 'chanpic', 'aria-hidden': 'true' }, data.group.emoji));
        title.textContent = t(data.group.name);
        plain = t('წევრები ({n})', { n: data.members.length });
      } else {
        title.textContent = data.group.name;
        plain = t('წევრები: {n} · ინფორმაცია', { n: data.members.length });
      }
    } else {
      pic.replaceChildren(profileLink(data.user.id, avatar(data.user)));
      title.textContent = data.user.name;
      plain = `@${data.user.username}`;
    }
    paintSub();
  }
  async function refreshHead() {
    try {
      const data = await api(`/api/group?id=${peerId}`);
      if (id === renderId) head(data);
    } catch (e) { toast(e.message); location.hash = '#/'; }
  }
  let timer = { seconds: 0, can: false };
  const timerBar = el('button', { type: 'button', className: 'timerbar', hidden: true, onclick: () => (timer.can ? pickTimer() : null) });
  const timerButton = el('button', { type: 'button', className: 'callmini', 'aria-label': t('ქრებადი შეტყობინებები'), title: t('ქრებადი შეტყობინებები'), hidden: true, onclick: () => pickTimer() }, icon('clock'));
  function paintTimer() {
    timerBar.hidden = !timer.seconds;
    timerBar.textContent = timer.seconds ? Vanish.text(timer.seconds) : '';
    timerButton.hidden = !(isGroup && timer.can);
  }
  const pickTimer = () => Vanish.pick(to, timer.seconds, (seconds) => { timer.seconds = seconds; paintTimer(); });
  api(`/api/timer?${toQuery}`).then((data) => { timer = data; paintTimer(); }).catch(() => {});
  // ჯგუფური ზარის ზოლი: ვინმე თუ საუბრობს, აქედან შეუერთდები.
  let talking = false; // ვიდეოზარია თუ არა
  const gcallBar = el('button', { type: 'button', className: 'gbar', hidden: true, onclick: () => joinGroupCall(peerId, talking) });
  function paintGcall(state) {
    talking = state.video;
    gcallBar.hidden = !state.count;
    gcallBar.replaceChildren(icon(state.video ? 'video' : 'phone'), el('span', {}, t('ჯგუფური ზარი მიმდინარეობს · {n}', { n: state.count })), el('b', {}, t('შეერთება')));
  }
  const groupCallable = isGroup && !info.group.official;
  if (groupCallable) api(`/api/gcall?group=${peerId}`).then(paintGcall).catch(() => {});
  const groupButtons = groupCallable ? [['phone', 'ჯგუფური ზარი', false], ['video', 'ჯგუფური ვიდეოზარი', true]].map(([ic, label, video]) =>
    el('button', { type: 'button', className: 'callmini', 'aria-label': t(label), title: t(label), onclick: () => joinGroupCall(peerId, video) }, icon(ic))) : [];
  let muted = !!info.muted;
  const muteItem = () => [[muted ? t('ხმის ჩართვა') : t('დადუმება'), () => (muted ? chatPrefs({ with: peerId }, { muted: false }).then((p) => { muted = p.muted; }).catch((e) => toast(e.message))
    : muteSheet({ id: peerId, name: info.user.name }, () => { muted = true; }))]];
  head(info);
  // Nubo-ს არხს ინფო გვერდი არ აქვს და უკან თავის სივრცეში ბრუნდება.
  const official = isGroup ? info.group.official : null;
  const linked = isGroup && !official;
  app.replaceChildren(el('div', { className: 'chathead' }, back(official ? (official.startsWith('l:') ? '#/nubo/lang' : '#/nubo/lounge') : '#/'), pic,
    el(linked || !isGroup ? 'a' : 'div', { className: 'whois', ...(linked ? { href: `#/groupinfo/${peerId}` } : isGroup ? {} : { href: `#/u/${peerId}` }) }, el('div', {}, title, sub), linked ? icon('next') : null),
    ...(isGroup || info.blocked ? [] : callButtons(info.user)), ...groupButtons, timerButton,
    ...(isGroup ? [] : [el('button', { type: 'button', className: 'callmini', 'aria-label': t('მენიუ'), onclick: () => userMenu(info.user, info.blocked, () => render(),
      [...muteItem(), ...(info.blocked ? [] : [[t('ქრებადი შეტყობინებები'), pickTimer]])]) }, icon('more'))])),
  pinBar, gcallBar, timerBar, scroller, cam, replyBar, editBar, ...(info.blocked ? [el('div', { className: 'blockbar' }, el('span', {}, t('ეს ადამიანი დაბლოკილი გყავს.')),
    el('button', { type: 'button', onclick: async () => { try { await setBlocked(info.user, false); render(); } catch (e) { toast(e.message); } } }, t('განბლოკვა')))] : [form, recBar]));

  const here = (m) => (isGroup ? m.group_id === peerId : !m.group_id && [m.sender, m.recipient].includes(peerId));
  view = {
    onMessage: (m) => {
      if (!here(m)) return;
      const follow = !seen.has(m.id) || atBottom(); // ახალი წერილი ყოველთვის ჩანს
      stopTyping(m.sender);
      // სტატუსი მხოლოდ მაშინ ჩანს, როცა თანამოსაუბრემ მოგწერა — პირველ პასუხზე ხელახლა ვკითხულობთ.
      if (!isGroup && !asked && !status && m.sender === peerId) {
        asked = true;
        api(`/api/user?id=${peerId}`).then((d) => { status = d.status; paintSub(); }).catch(() => {});
      }
      put(m);
      if (follow) toBottom();
      if (m.sender !== me.id) markRead();
    },
    onUpdate: (m) => { if (here(m) && seen.has(m.id)) put(m); },
    onGone: ({ id: gone }) => {
      const old = seen.get(gone);
      if (!old) return;
      if (player && old.msg.voice === player.name) stopPlayer();
      old.node.remove();
      seen.delete(gone);
    },
    onTimer: ({ group, peer: other, seconds }) => {
      if (isGroup ? group !== peerId : other !== peerId) return;
      timer.seconds = seconds;
      paintTimer();
    },
    onGcall: (state) => { if (isGroup && state.group === peerId) paintGcall(state); },
    onRead: ({ by, group }) => {
      if (isGroup || group || by !== peerId) return;
      for (const { msg } of [...seen.values()]) if (msg.sender === me.id && !msg.read_at) put({ ...msg, read_at: Date.now() });
    },
    onGroup: (g) => (isGroup && g.id === peerId ? refreshHead() : null),
    onTyping: async ({ from, name, group }) => {
      if (isGroup ? group !== peerId : group || from !== peerId) return;
      clearTimeout(typing.get(from)?.timer);
      typing.set(from, { name, timer: setTimeout(() => stopTyping(from), 5000) });
      paintSub();
    },
    onPresence: async (p) => {
      if (isGroup || p.id !== peerId) return;
      status = p.online ? { online: true } : p.seen ? { online: false, seen: p.seen } : null;
      paintSub();
    },
    refresh: async () => {
      if (!isGroup) { status = (await api(`/api/user?id=${peerId}`)).status; paintSub(); }
      await load();
    },
    leave: () => { finish(false); stopPlayer(); for (const w of typing.values()) clearTimeout(w.timer); },
  };
  await load();
  live = true;
  // ძიებიდან მოსული: ძველი წერილი ჯერ უნდა ჩაიტვირთოს.
  if (jumpTo && jumpTo.chat === peerId && jumpTo.grp === !!isGroup) {
    const wanted = jumpTo.id;
    jumpTo = null;
    for (let page = 0; page < 80 && id === renderId && !seen.has(wanted) && !older.hidden; page++) await load(Math.min(...seen.keys()));
    if (id === renderId && seen.has(wanted)) setTimeout(() => jump(wanted), 60);
  }
}

// ---- პროფილი ----
// „პარამეტრების“ ღილაკის უკან: ყველაფერი, რაც თვითონ პროფილი არ არის.
function settingsScreen() {
  const setting = (ic, label, props = {}, extra) => el(props.href ? 'a' : props.onclick ? 'button' : 'div', { ...(props.onclick ? { type: 'button' } : {}), ...props, className: `setting ${props.className || ''}` },
    tile(ic), el('span', { className: 'name' }, label), extra === undefined ? icon('next') : extra);
  // აპში: ახალი ვერსია თუ არის, აქაც ჩანს (ბანერის დახურვის მერეც).
  const updateRow = el('a', { className: 'setting', href: APK, hidden: true });
  appUpdate().then((u) => {
    if (!u) return;
    updateRow.replaceChildren(tile('download'), el('span', { className: 'name' }, t('აპის განახლება'), el('small', {}, updateText(u))), el('span', { className: 'badge' }, '!'));
    updateRow.hidden = false;
  });
  const logout = async () => { try { await api('/api/logout', { method: 'POST' }); signedOut(); } catch (e) { toast(e.message); } };
  const statusSwitch = toggleSwitch(me.showStatus !== false, t('ონლაინ სტატუსის ჩვენება'), async (show) => {
    await api('/api/status', { method: 'POST', body: { show } });
    me.showStatus = show;
  });
  const shutSwitch = closedSwitch(false);
  const screen = renderId;
  api('/api/me').then((data) => {
    me.showStatus = data.showStatus;
    statusSwitch.setAttribute('aria-checked', String(data.showStatus));
    shutSwitch.setAttribute('aria-checked', String(!!data.closed));
    // ადმინად დანიშვნა ან მოხსნა აპის გადატვირთვის გარეშეც ჩანს.
    if (screen === renderId && !!data.user.admin !== !!me.admin) { me.admin = data.user.admin; settingsScreen(); }
  }).catch(() => {});
  app.replaceChildren(subhead('#/profile', t('პარამეტრები')), el('div', { className: 'scroll' }, el('div', { className: 'profile' },
    me.hasCode ? null : el('p', { className: 'warn' }, t('აღდგენის კოდი ჯერ არ გაქვს. აიღე, რომ პაროლი არ დაგეკარგოს.')),
    el('div', { className: 'settings' },
      me.admin ? setting('crown', t('ადმინ პანელი'), { href: '#/admin' }) : null,
      setting('globe', t('ენა'), {}, langSwitch(settingsScreen)),
      setting('bell', t('შეტყობინებები და ზარები'), { href: '#/notify' }, needsSetup() ? el('span', { className: 'badge' }, '!') : undefined),
      setting('lock', me.hasCode ? t('ახალი აღდგენის კოდი') : t('აღდგენის კოდის მიღება'), { onclick: askCode }),
      inApp() || (WebPush.ios && WebPush.installed) ? null : WebPush.ios
        ? setting('download', t('აიფონზე დაყენება'), { onclick: () => WebPush.howTo() })
        : setting('download', t('Android აპის ჩამოტვირთვა'), { href: APK }),
      inApp() ? updateRow : null,
      setting('shield', t('კონფიდენციალურობა'), { href: '#/privacy' })),
    el('div', { className: 'settings' },
      setting('moon', t('მუქი რეჟიმი'), {}, toggleSwitch(isDark(), t('მუქი რეჟიმი'), setTheme)),
      setting('spark', t('ანიმაციები'), {}, toggleSwitch(Motion.on, t('ანიმაციები'), Motion.set)),
      setting('eye', t('ონლაინ სტატუსის ჩვენება'), {}, statusSwitch),
      setting('lock', el('span', {}, t('დახურული პროფილი'), el('small', {}, t('სიაში არ გამოჩნდები, უცხო მხოლოდ ზუსტი სახელით გიპოვის და ანკეტა-ალბომს ვერავინ ნახავს. ადმინისტრატორი ხედავს.'))), {}, shutSwitch)),
    el('div', { className: 'settings' },
      setting('alert', t('SOS კონტაქტები'), { onclick: () => sosContacts() }),
      setting('block', t('დაბლოკილები'), { href: '#/blocked' }),
      setting('shield', t('აპის ჩაკეტვა'), { onclick: () => Lock.settings() })),
    el('div', { className: 'settings' }, setting('logout', t('გასვლა'), { onclick: logout, className: 'out' }, null),
      setting('trash', t('ანგარიშის წაშლა'), { onclick: deleteAccount, className: 'out' }, null)))), nav('profile'));
}

// ---- მარშრუტი და სესია ----
async function render() {
  const id = ++renderId;
  view.leave?.();
  view = {};
  document.querySelector('.shade')?.remove();
  if (!me) { hangUp(); leaveGroupCall(); stopWatching(); shareStore.set(0); Music.stop(); }
  app.classList.toggle('sky', !me || !!newCode || location.hash === '#/privacy');
  app.classList.toggle('aurora', !!me && !newCode && (['', '#', '#/', '#/profile', '#/archive', '#/search', '#/new', '#/newgroup', '#/spaces', '#/calls', '#/map', '#/ai', '#/qr', '#/blocked', '#/admin', '#/notify', '#/people', '#/anketa', '#/settings'].includes(location.hash) || /^#\/u\/\d+$/.test(location.hash) || /^#\/(chat|group|groupinfo|space)\/\d+$/.test(location.hash) || /^#\/s\//.test(location.hash) || /^#\/(watch|nardi|nubo\/(lang|lounge|cinema|film|collection|games|music))/.test(location.hash)));
  // უინტერნეტოდ გახსნილ აპში მხოლოდ შენახული მუსიკაა.
  if (!me && Music.isOffline()) return Music.offlineScreen();
  if (me && newCode) return codeScreen();
  if (location.hash === '#/privacy') return privacyScreen();
  const added = /^#\/add\/([a-z0-9_]{3,24})$/.exec(location.hash);
  if (added) pendingAdd.set(added[1]);
  const invited = /^#\/s\/([A-Za-z0-9_-]{8,20})$/.exec(location.hash);
  if (invited) pendingSpace.set(invited[1]);
  if (!me) {
    const form = /^#\/(login|register|recover)$/.exec(location.hash);
    return form ? authScreen(form[1]) : welcomeScreen();
  }
  // სერვერის გაფრთხილებაზე შეხება (შეტყობინება „ჩატი 0“-ით მოდის).
  if (location.hash === '#/chat/0') history.replaceState(null, '', me.admin ? '#/admin' : '#/');
  const route = /^#\/(chat|group|groupinfo)\/(\d+)$/.exec(location.hash);
  const waiting = added ? added[1] : ['', '#', '#/'].includes(location.hash) ? pendingAdd.get() : null;
  const spacePage = /^#\/space\/(\d+)$/.exec(location.hash);
  const userPage = /^#\/u\/(\d+)$/.exec(location.hash);
  const seeing = /^#\/watch\/([A-Za-z0-9_-]{8,20})$/.exec(location.hash);
  const playing = /^#\/nardi(?:\/([A-Za-z0-9_-]{8,20}))?$/.exec(location.hash);
  const own = /^#\/nubo\/(video|cinema|film|collection|lang|lounge|games)(?:\/([a-z0-9]+))?$/.exec(location.hash);
  const tune = /^#\/nubo\/music(?:\/(.*))?$/.exec(location.hash);
  const code = invited ? invited[1] : ['', '#', '#/'].includes(location.hash) ? pendingSpace.get() : null;
  try {
    if (waiting) return await addScreen(id, waiting);
    if (code) { pendingSpace.set(null); return await spaceScreen(id, { code }); }
    if (spacePage) return await spaceScreen(id, { id: Number(spacePage[1]) });
    if (route?.[1] === 'groupinfo') await groupInfoScreen(id, Number(route[2]));
    else if (route) await chatScreen(id, Number(route[2]), route[1] === 'group');
    else if (seeing) await Watch.screen(id, seeing[1]);
    else if (playing && nuboConfig.hidden.includes('games') && !nuboConfig.admin) location.hash = '#/spaces';
    else if (playing) await Nardi.screen(id, playing[1]);
    else if (location.hash === '#/new') searchScreen(id);
    else if (location.hash === '#/search') await findScreen(id);
    else if (location.hash === '#/archive') await archiveScreen(id);
    else if (location.hash === '#/newgroup') newGroupScreen(id);
    else if (location.hash === '#/spaces') await spacesScreen(id);
    else if (tune) await Music.screen(id, tune[1] || '');
    else if (own) await nuboScreen(id, own[1], own[2]);
    else if (location.hash === '#/calls') await callsScreen(id);
    else if (location.hash === '#/notify') await notifyScreen(id);
    else if (location.hash === '#/map') await mapScreen(id);
    else if (location.hash === '#/ai') aiScreen();
    else if (location.hash === '#/qr') qrScreen();
    else if (location.hash === '#/blocked') await blockedScreen(id);
    else if (location.hash === '#/admin' && me.admin) await adminScreen(id);
    else if (location.hash === '#/profile') await userScreen(id, me.id);
    else if (location.hash === '#/settings') settingsScreen();
    else if (location.hash === '#/people') await peopleScreen(id);
    else if (location.hash === '#/anketa') await anketaScreen(id);
    else if (userPage) await userScreen(id, Number(userPage[1]));
    else await chatsScreen(id);
  } catch (e) {
    toast(e.message);
    if ((route || userPage) && id === renderId) location.hash = '#/';
  }
}
const sendPresence = () => {
  if (me && streamId) api('/api/presence', { method: 'POST', body: { stream: streamId, visible: !document.hidden } }).catch(() => {});
};
// მთავარ გვერდზე შეხსენება ერთხელ იმალება და მერე აღარ ჩანს.
function setupHidden(hide) {
  try {
    if (hide) localStorage.setItem('nubo-setup', '1');
    return !!localStorage.getItem('nubo-setup');
  } catch { return !!hide; }
}
function connect() {
  events?.close();
  streamId = null;
  events = new EventSource('/api/events');
  let opened = false;
  events.onopen = () => { if (opened) { view.refresh?.()?.catch(() => {}); Motion.load(); } opened = true; };
  events.addEventListener('design', (e) => Motion.apply(JSON.parse(e.data)));
  events.addEventListener('together', (e) => Music.together(JSON.parse(e.data)));
  events.addEventListener('watch', (e) => view.onWatch?.(JSON.parse(e.data)));
  events.addEventListener('nardi', (e) => view.onNardi?.(JSON.parse(e.data)));
  events.addEventListener('nardi-emote', (e) => view.onEmote?.(JSON.parse(e.data)));
  events.addEventListener('timer', (e) => view.onTimer?.(JSON.parse(e.data)));
  events.addEventListener('gcall', (e) => onGroupCall(JSON.parse(e.data)));
  events.addEventListener('gone', (e) => { (view.onGone || view.onUpdate)?.(JSON.parse(e.data))?.catch(() => {}); refreshBadge(); });
  for (const [name, handler] of [['message', 'onMessage'], ['update', 'onUpdate'], ['read', 'onRead'], ['group', 'onGroup'], ['location', 'onLocation'], ['typing', 'onTyping'], ['presence', 'onPresence']]) {
    events.addEventListener(name, (e) => view[handler]?.(JSON.parse(e.data))?.catch(() => {}));
  }
  events.addEventListener('call', (e) => { const data = JSON.parse(e.data); onCall(data); if (data.type === 'end') refreshBadge(); });
  events.addEventListener('location', refreshBadge);
  events.addEventListener('hello', (e) => { streamId = JSON.parse(e.data).id; sendPresence(); });
  for (const name of ['message', 'update', 'read', 'group']) events.addEventListener(name, refreshBadge);
  resumeSharing();
}
// შეტყობინებები მუშაობს მხოლოდ Android აპში: აპი გვაძლევს ტოკენს, ჩვენ სერვერს ვუგზავნით.
function enablePush() {
  if (!window.NuboNative) return;
  api('/api/push-config').then(({ config }) => config && window.NuboNative.enablePush(JSON.stringify(config))).catch(() => {});
  // ცოტა ხანში სერვერს ვატყობინებთ, რა არის ჩართული ტელეფონში.
  setTimeout(() => { if (me) api('/api/push/report', { method: 'POST', body: { app: window.NuboNative.actions?.() || 0, status: phoneStatus() } }).catch(() => {}); }, 6000);
  clearTimeout(pushRetry);
  pushRetry = setTimeout(retryPush, 30000);
}
// Google-მა მისამართი ვერ გასცა (მაგ. SERVICE_NOT_AVAILABLE): თვითონვე ვცდით ხელახლა,
// სულ უფრო იშვიათად. ნებართვის გარეშე არ ვცდით, რომ ფანჯარა თავიდან არ ამოხტეს.
let pushRetry = 0;
let pushTries = 0;
function retryPush() {
  const phone = phoneStatus();
  if (!me || !phone?.error || !phone.notify) { pushTries = 0; return; }
  useDirect();
  if (pushTries >= 6) return;
  pushRetry = setTimeout(enablePush, 15000 * 2 ** pushTries++);
}
// Google-თან კავშირი არ არის: აპი სერვერს პირდაპირ უკავშირდება (ახალი APK).
async function useDirect() {
  if (!window.NuboNative?.direct) return;
  try {
    await api('/api/push/direct', { method: 'POST', body: { lang } });
    window.NuboNative.direct(true);
  } catch { /* შემდეგ ცდაზე */ }
}
window.nuboPushFailed = () => { if (me && phoneStatus()?.notify) useDirect(); };
window.nuboPushToken = (token) => {
  window.NuboNative?.direct?.(false);
  clearTimeout(pushRetry); // მისამართი უკვე გვაქვს
  // actions: აპს შეუძლია ღილაკებიანი შეტყობინების აწყობა.
  if (me) api('/api/push-token', { method: 'POST', body: { token, lang, actions: window.NuboNative?.actions?.() || 0 } }).catch(() => {});
};
function signedIn(user, code) { me = user; newCode = code || null; connect(); enablePush(); WebPush.sync(); history.replaceState(null, '', '#/'); render(); }
function signedOut() { leaveGroupCall(); Lock.clear(); window.NuboNative?.direct?.(false); WebPush.forget(); cancelUploads(); me = null; newCode = null; badges = {}; events?.close(); events = null; history.replaceState(null, '', '#/'); render(); }

addEventListener('hashchange', render);
document.addEventListener('visibilitychange', () => {
  sendPresence();
  if (document.hidden || !me) return;
  if (!events || events.readyState === EventSource.CLOSED) connect();
  if (phoneStatus()?.error) { pushTries = 0; enablePush(); }
  view.refresh?.()?.catch(() => {});
});
// სხვა ფაილები (სივრცეები, ზარები, რუკა) ჯერ ჩაიტვირთოს.
addEventListener('DOMContentLoaded', async () => {
  try { me = (await api('/api/me')).user; Lock.check(me.id); connect(); enablePush(); WebPush.sync(); }
  catch (e) { if (e.status === 401) Lock.clear(); if (!e.status && await Music.offline()) toast(t('ინტერნეტთან კავშირი არ არის')); else if (e.status !== 401) toast(e.message); }
  await render();
  answerFromPhone(window.NuboNative?.pending?.()); // აპი ზარზე პასუხისთვის გაიხსნა
});
