'use strict';
const app = document.getElementById('app');
const APK = 'https://github.com/bakakuri/nubochat/releases/download/apk/nubo.apk';
let me = null;
let events = null;
let view = {};      // მიმდინარე ეკრანი: { onMessage, onRead, refresh }
let renderId = 0;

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
  phone: 'M5 4h4l2 5-3 2a11 11 0 005 5l2-3 5 2v4a2 2 0 01-2 2A16 16 0 013 6a2 2 0 012-2z',
  user: 'M12 12a4 4 0 100-8 4 4 0 000 8zM4 21a8 8 0 0116 0', plus: 'M12 5v14M5 12h14', back: 'M15 5l-7 7 7 7',
  photo: 'M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4', send: 'M4 12l16-8-6 16-2-6z',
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
const avatar = (u, small) => el('div', { className: `av c${u.id % 5}${small ? ' small' : ''}` }, [...u.name][0].toUpperCase());
const time = (t) => new Date(t).toLocaleTimeString('ka-GE', { hour: '2-digit', minute: '2-digit' });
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
  } catch { throw new Error('ინტერნეტთან კავშირი არ არის'); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && me) { signedOut(); }
    throw new Error(data.error || 'შეცდომა');
  }
  return data;
}
function nav(active) {
  const item = (href, key, ic, label) => el('a', { href, className: active === key ? 'on' : '' }, icon(ic), label);
  const soon = (ic, label) => el('button', { type: 'button', className: 'soon', onclick: () => toast(`${label}: მალე დაემატება`) }, icon(ic), label);
  return el('nav', { className: 'glass' }, item('#/', 'chats', 'chat', 'ჩატები'), soon('grid', 'სივრცეები'), soon('pin', 'რუკა'), soon('phone', 'ზარები'), item('#/profile', 'profile', 'user', 'პროფილი'));
}
const back = () => el('button', { type: 'button', className: 'round', 'aria-label': 'უკან', onclick: () => (location.hash = '#/') }, icon('back'));

// ---- შესვლა / რეგისტრაცია ----
function authScreen() {
  let mode = 'login';
  const name = el('input', { className: 'field', placeholder: 'სახელი', 'aria-label': 'სახელი', autocomplete: 'name', maxLength: 40, hidden: true });
  const username = el('input', { className: 'field', placeholder: 'მომხმარებლის სახელი (ლათინურად)', 'aria-label': 'მომხმარებლის სახელი', autocomplete: 'username', autocapitalize: 'none', maxLength: 24, required: true });
  const password = el('input', { className: 'field', type: 'password', placeholder: 'პაროლი (მინ. 8 სიმბოლო)', 'aria-label': 'პაროლი', autocomplete: 'current-password', maxLength: 100, required: true });
  const error = el('div', { className: 'error', role: 'alert' });
  const submit = el('button', { className: 'primary', type: 'submit' }, 'შესვლა');
  const tabs = ['login', 'register'].map((m) => el('button', { type: 'button', className: m === mode ? 'on' : '', onclick: () => pick(m) }, m === 'login' ? 'შესვლა' : 'რეგისტრაცია'));
  function pick(m) {
    mode = m;
    tabs.forEach((t, i) => (t.className = ['login', 'register'][i] === m ? 'on' : ''));
    name.hidden = m === 'login';
    password.autocomplete = m === 'login' ? 'current-password' : 'new-password';
    submit.textContent = m === 'login' ? 'შესვლა' : 'ანგარიშის შექმნა';
    error.textContent = '';
  }
  const form = el('form', {
    onsubmit: async (e) => {
      e.preventDefault();
      submit.disabled = true;
      error.textContent = '';
      try {
        const data = await api(`/api/${mode}`, { method: 'POST', body: { name: name.value, username: username.value, password: password.value } });
        signedIn(data.user);
      } catch (err) { error.textContent = err.message; }
      submit.disabled = false;
    },
  }, name, username, password, error, submit);
  app.replaceChildren(el('div', { className: 'scroll' }, el('div', { className: 'auth' },
    el('img', { src: '/welcome.png', alt: '' }), el('h1', {}, 'Nubo'), el('p', { className: 'muted' }, 'შენი ხალხი ერთ ადგილას'),
    el('div', { className: 'tabs glass' }, ...tabs), form)));
}

// ---- ჩატების სია ----
async function chatsScreen(id) {
  const list = el('div', { className: 'scroll' });
  app.replaceChildren(el('div', { className: 'top' }, el('h1', {}, 'Nubo'), el('a', { href: '#/new', className: 'round accent', 'aria-label': 'ახალი ჩატი' }, icon('plus'))), list, nav('chats'));
  async function load() {
    const { chats } = await api('/api/chats');
    if (id !== renderId) return;
    if (!chats.length) {
      list.replaceChildren(el('div', { className: 'empty' }, el('img', { src: '/empty.png', alt: '' }), el('p', {}, 'ჯერ ჩატი არ გაქვს. დააჭირე +-ს და მოძებნე მეგობარი მომხმარებლის სახელით.')));
      return;
    }
    list.replaceChildren(el('div', { className: 'card glass' }, ...chats.map((c) => el('a', { className: 'row', href: `#/chat/${c.id}` },
      avatar(c), el('div', { className: 'mid' },
        el('div', { className: 'line' }, el('b', {}, c.name), el('span', { className: 'muted' }, time(c.created))),
        el('div', { className: 'line' }, el('span', { className: 'muted' }, (c.sender === me.id ? 'შენ: ' : '') + (c.photo ? 'ფოტო' : c.body)), c.unread ? el('span', { className: 'badge' }, String(c.unread)) : null))))));
  }
  view = { onMessage: load, onRead: load, refresh: load };
  await load();
}

// ---- მომხმარებლის ძებნა ----
function searchScreen(id) {
  const results = el('div', { className: 'scroll' });
  let timer;
  let seq = 0;
  const input = el('input', { className: 'search', placeholder: 'მომხმარებლის სახელი, მაგ. nino', 'aria-label': 'მომხმარებლის ძებნა', autocapitalize: 'none', oninput: () => {
    clearTimeout(timer);
    timer = setTimeout(async () => {
      const n = ++seq;
      const term = input.value.trim();
      try {
        const { users } = await api(`/api/users?q=${encodeURIComponent(term)}`);
        if (id !== renderId || n !== seq) return;
        if (!users.length) return results.replaceChildren(el('div', { className: 'empty' }, term.length < 2 ? 'ჩაწერე მინიმუმ 2 ასო' : 'ვერავინ მოიძებნა'));
        results.replaceChildren(el('div', { className: 'card glass' }, ...users.map((u) => el('a', { className: 'row', href: `#/chat/${u.id}` },
          avatar(u), el('div', { className: 'mid' }, el('b', {}, u.name), el('div', { className: 'muted' }, `@${u.username}`))))));
      } catch (e) { toast(e.message); }
    }, 250);
  } });
  app.replaceChildren(el('div', { className: 'top' }, back(), el('h1', {}, 'ახალი ჩატი')), input, results, nav('chats'));
  input.focus();
}

// ---- საუბარი ----
async function shrink(file) {
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
  const c = el('canvas', { width: Math.round(bmp.width * k), height: Math.round(bmp.height * k) });
  const g = c.getContext('2d');
  g.fillStyle = '#fff';
  g.fillRect(0, 0, c.width, c.height);
  g.drawImage(bmp, 0, 0, c.width, c.height);
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('ფოტო ვერ დამუშავდა'))), 'image/jpeg', 0.85));
}
async function chatScreen(id, peerId) {
  const { user } = await api(`/api/user?id=${peerId}`);
  if (id !== renderId) return;
  const box = el('div', { className: 'msgs' });
  const scroller = el('div', { className: 'scroll' }, box);
  const seen = new Map(); // id -> { msg, node }
  const older = el('button', { type: 'button', className: 'older', hidden: true, onclick: () => load(Math.min(...seen.keys())) }, 'ძველი შეტყობინებები');
  box.append(older);
  const toBottom = () => (scroller.scrollTop = scroller.scrollHeight);
  const atBottom = () => scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 80;

  function bubble(m) {
    const mine = m.sender === me.id;
    const content = m.photo
      ? el('a', { href: `/api/photos/${m.photo}`, target: '_blank' }, el('img', { src: `/api/photos/${m.photo}`, alt: 'ფოტო', onload: () => { if (stick) toBottom(); } }))
      : m.body;
    return el('div', { className: mine ? 'bubble me' : 'bubble' }, content,
      el('div', { className: 'time' }, time(m.created) + (mine && m.read_at ? ' · წაკითხულია' : '')));
  }
  let stick = true;
  scroller.addEventListener('scroll', () => (stick = atBottom()));
  function put(m) {
    const node = bubble(m);
    const old = seen.get(m.id);
    if (old) old.node.replaceWith(node);
    else {
      const next = [...seen.keys()].filter((k) => k > m.id).sort((a, b) => a - b)[0];
      next ? seen.get(next).node.before(node) : box.append(node);
    }
    seen.set(m.id, { msg: m, node });
  }
  const markRead = () => { if (!document.hidden) api('/api/read', { method: 'POST', body: { with: peerId } }).catch(() => {}); };
  async function load(before) {
    const first = !seen.size;
    const data = await api(`/api/messages?with=${peerId}${before ? `&before=${before}` : ''}`);
    if (id !== renderId) return;
    const follow = first || (!before && atBottom());
    const height = scroller.scrollHeight;
    data.messages.forEach(put);
    if (before || first) older.hidden = !data.more;
    if (follow) toBottom(); else if (before) scroller.scrollTop += scroller.scrollHeight - height;
    if (!before) markRead();
  }

  const input = el('input', { placeholder: 'შეტყობინება', 'aria-label': 'შეტყობინება', maxLength: 4000, autocomplete: 'off' });
  const file = el('input', { type: 'file', accept: 'image/*', hidden: true, onchange: async () => {
    const f = file.files[0];
    file.value = '';
    if (!f) return;
    pick.disabled = true;
    try { await api(`/api/photos?to=${peerId}`, { method: 'POST', raw: await shrink(f) }); }
    catch (e) { toast(e.message); }
    pick.disabled = false;
  } });
  const pick = el('button', { type: 'button', className: 'round', 'aria-label': 'ფოტოს გაგზავნა', onclick: () => file.click() }, icon('photo'));
  const sendButton = el('button', { type: 'submit', className: 'round accent', 'aria-label': 'გაგზავნა' }, icon('send'));
  const form = el('form', { className: 'composer glass', onsubmit: async (e) => {
    e.preventDefault();
    const body = input.value.trim();
    if (!body || sendButton.disabled) return;
    sendButton.disabled = true;
    try {
      const { message } = await api('/api/messages', { method: 'POST', body: { to: peerId, body } });
      input.value = '';
      if (!seen.has(message.id)) put(message);
      toBottom();
    } catch (err) { toast(err.message); }
    sendButton.disabled = false;
    input.focus();
  } }, pick, file, input, sendButton);

  app.replaceChildren(el('div', { className: 'chathead glass' }, back(), avatar(user, true),
    el('div', {}, el('b', {}, user.name), el('div', { className: 'muted' }, `@${user.username}`))), scroller, form);

  view = {
    onMessage: (m) => {
      if (![m.sender, m.recipient].includes(peerId)) return;
      const follow = m.sender === me.id || atBottom();
      put(m);
      if (follow) toBottom();
      if (m.sender === peerId) markRead();
    },
    onRead: ({ by }) => {
      if (by !== peerId) return;
      for (const { msg } of [...seen.values()]) if (msg.sender === me.id && !msg.read_at) put({ ...msg, read_at: Date.now() });
    },
    refresh: () => load(),
  };
  await load();
}

// ---- პროფილი ----
function profileScreen() {
  const inApp = navigator.userAgent.includes('NuboApp');
  app.replaceChildren(el('div', { className: 'top' }, el('h1', {}, 'პროფილი')), el('div', { className: 'scroll' }, el('div', { className: 'profile' },
    avatar(me), el('h2', {}, me.name), el('p', { className: 'muted' }, `@${me.username}`),
    el('p', { className: 'muted' }, 'მეგობარი ამ სახელით გიპოვის'),
    inApp ? null : el('a', { className: 'primary', href: APK }, 'Android აპის ჩამოტვირთვა'),
    el('button', { type: 'button', className: 'primary ghost', onclick: async () => {
      try { await api('/api/logout', { method: 'POST' }); signedOut(); } catch (e) { toast(e.message); }
    } }, 'გასვლა'))), nav('profile'));
}

// ---- მარშრუტი და სესია ----
async function render() {
  const id = ++renderId;
  view = {};
  if (!me) return authScreen();
  const chat = /^#\/chat\/(\d+)$/.exec(location.hash);
  try {
    if (chat) await chatScreen(id, Number(chat[1]));
    else if (location.hash === '#/new') searchScreen(id);
    else if (location.hash === '#/profile') profileScreen();
    else await chatsScreen(id);
  } catch (e) {
    toast(e.message);
    if (chat && id === renderId) location.hash = '#/';
  }
}
function connect() {
  events?.close();
  events = new EventSource('/api/events');
  let opened = false;
  events.onopen = () => { if (opened) view.refresh?.()?.catch(() => {}); opened = true; };
  events.addEventListener('message', (e) => view.onMessage?.(JSON.parse(e.data))?.catch(() => {}));
  events.addEventListener('read', (e) => view.onRead?.(JSON.parse(e.data))?.catch(() => {}));
}
// შეტყობინებები მუშაობს მხოლოდ Android აპში: აპი გვაძლევს ტოკენს, ჩვენ სერვერს ვუგზავნით.
function enablePush() {
  if (!window.NuboNative) return;
  api('/api/push-config').then(({ config }) => config && window.NuboNative.enablePush(JSON.stringify(config))).catch(() => {});
}
window.nuboPushToken = (token) => { if (me) api('/api/push-token', { method: 'POST', body: { token } }).catch(() => {}); };
function signedIn(user) { me = user; connect(); enablePush(); location.hash = '#/'; render(); }
function signedOut() { me = null; events?.close(); events = null; history.replaceState(null, '', '#/'); render(); }

addEventListener('hashchange', render);
document.addEventListener('visibilitychange', () => {
  if (document.hidden || !me) return;
  if (!events || events.readyState === EventSource.CLOSED) connect();
  view.refresh?.()?.catch(() => {});
});
(async () => {
  try { me = (await api('/api/me')).user; connect(); enablePush(); }
  catch (e) { if (e.message !== 'საჭიროა შესვლა') toast(e.message); }
  render();
})();
