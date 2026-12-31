'use strict';
// პასუხი, რეაქციები, ფაილები და ვიდეო, ჩათის მენიუ, მუქი რეჟიმი.
const REACTIONS = ['❤️', '👍', '😂', '😮', '😢', '🙏'];
const FILE_MAX = 25 * 1024 * 1024;

// ---- მუქი რეჟიმი ----
function setTheme(dark) {
  try { localStorage.setItem('nubo-theme', dark ? 'dark' : 'light'); } catch { /* მხოლოდ ამ გახსნაზე */ }
  if (document.body.childElementCount && !document.documentElement.classList.contains('still')) {
    document.documentElement.classList.add('fading'); // რბილი გადასვლა ღიასა და მუქს შორის
    setTimeout(() => document.documentElement.classList.remove('fading'), 700);
  }
  document.documentElement.classList.toggle('dark', dark);
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', dark ? '#12121F' : '#F3F3FA');
}
const isDark = () => document.documentElement.classList.contains('dark');
try { if (localStorage.getItem('nubo-theme') === 'dark') setTheme(true); } catch { /* ღია */ }

function toggleSwitch(on, label, change) {
  const button = el('button', { type: 'button', className: 'switch', role: 'switch', 'aria-checked': String(on), 'aria-label': label }, el('i'));
  button.addEventListener('click', () => {
    const next = button.getAttribute('aria-checked') !== 'true';
    button.setAttribute('aria-checked', String(next));
    Promise.resolve(change(next)).catch((e) => { button.setAttribute('aria-checked', String(!next)); toast(e.message); });
  });
  return button;
}

// ---- წერილის ტიპი და ციტატა ----
const isVideo = (name) => !!name && !name.endsWith('.bin');
const sizeLabel = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
const quoteText = (r) => (r.kind === 'deleted' ? t('წაშლილი შეტყობინება') : r.kind === 'photo' ? t('ფოტო') : r.kind === 'voice' ? t('ხმოვანი')
  : r.kind === 'video' ? t('ვიდეო') : r.body);
const msgKind = (m) => (m.deleted ? 'deleted' : m.photo ? 'photo' : m.voice ? 'voice' : m.file ? (isVideo(m.file) ? 'video' : 'file') : 'text');
function quoteNode(m, jump) {
  if (!m.reply || m.deleted) return null;
  return el('button', { type: 'button', className: 'quote', onclick: () => jump(m.reply.id) },
    m.reply.name ? el('b', {}, m.reply.sender === me.id ? t('შენ') : m.reply.name) : null, el('span', {}, quoteText(m.reply)));
}
function reactionsNode(m, react) {
  if (!m.reactions?.length || m.deleted) return null;
  return el('div', { className: 'reacts' }, ...m.reactions.map((r) => {
    const mine = r.users.includes(me.id);
    return el('button', { type: 'button', className: mine ? 'chip mine' : 'chip', 'aria-pressed': String(mine), onclick: () => react(m.id, mine ? '' : r.e) },
      r.users.length > 1 ? `${r.e} ${r.users.length}` : r.e);
  }));
}
// მენიუს თავში ემოჯების რიგი.
function reactionRow(m, react) {
  const current = m.reactions?.find((r) => r.users.includes(me.id))?.e;
  return (close) => el('div', { className: 'emojis' }, ...REACTIONS.map((e) =>
    el('button', { type: 'button', className: e === current ? 'on' : '', 'aria-label': e, 'aria-pressed': String(e === current),
      onclick: () => { close(); react(m.id, e === current ? '' : e); } }, e)));
}

// ---- ფაილი და ვიდეო ----
function download(m) {
  const url = `/api/files/${m.file}?dl=1`;
  if (window.NuboNative?.download) return window.NuboNative.download(url, m.file_name);
  if (inApp()) return toast(t('ჩამოსატვირთად განაახლე აპი'));
  const a = el('a', { href: url, download: m.file_name });
  document.body.append(a);
  a.click();
  a.remove();
}
function fileNode(m, loaded) {
  const info = el('button', { type: 'button', className: 'filerow', 'aria-label': `${t('ჩამოტვირთვა')}: ${m.file_name}`, onclick: () => download(m) },
    el('i', {}, icon('down')), el('span', {}, el('b', {}, m.file_name), el('small', {}, sizeLabel(m.file_size))));
  if (!isVideo(m.file)) return info;
  const video = el('video', { src: `/api/files/${m.file}`, controls: true, preload: 'metadata', playsInline: true, onloadedmetadata: loaded });
  return el('div', { className: 'clip' }, video, info);
}
// ატვირთვა პროცენტებით და გაუქმებით. აბრუნებს { done, cancel }.
function uploadFile(url, f, progress) {
  const xhr = new XMLHttpRequest();
  const done = new Promise((resolve, reject) => {
    xhr.open('POST', url);
    xhr.setRequestHeader('X-Nubo', '1');
    xhr.setRequestHeader('Content-Type', 'application/octet-stream');
    xhr.upload.onprogress = (e) => { if (e.lengthComputable) progress(Math.round((e.loaded / e.total) * 100)); };
    xhr.onload = () => {
      let data = {};
      try { data = JSON.parse(xhr.responseText); } catch { /* ცარიელი პასუხი */ }
      if (xhr.status === 200) resolve(data);
      else reject(new Error(t(data.error || 'შეცდომა')));
    };
    xhr.onerror = () => reject(new Error(t('ინტერნეტთან კავშირი არ არის')));
    xhr.onabort = () => resolve(null);
    xhr.send(f);
  });
  return { done, cancel: () => xhr.abort() };
}

// ---- ჩათის დაპინვა და ხმის გათიშვა ----
const chatPrefs = (target, change) => api('/api/chat-prefs', { method: 'POST', body: { ...target, ...change } });
function chatMenu(c, done) {
  const target = c.grp ? { group: c.id } : { with: c.id };
  const run = (change) => () => chatPrefs(target, change).then(done).catch((e) => toast(e.message));
  sheet([
    [c.pinned ? t('პინის მოხსნა') : t('დაპინვა'), run({ pinned: !c.pinned })],
    [c.muted ? t('ხმის ჩართვა') : t('ხმის გათიშვა'), run({ muted: !c.muted })],
  ], c.name);
}

// ---- ბოლოს როდის იყო ----
function seenLabel(ts) {
  const day = (d) => new Date(d).setHours(0, 0, 0, 0);
  const days = Math.round((day(Date.now()) - day(ts)) / 86400000);
  return days <= 0 ? time(ts) : days === 1 ? `${t('გუშინ')} ${time(ts)}` : when(ts);
}
