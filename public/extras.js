'use strict';
// პასუხი, რეაქციები, ფაილები და ვიდეო, ჩათის მენიუ, მუქი რეჟიმი.
const REACTIONS = ['❤️', '👍', '😂', '😮', '😢', '🙏'];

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
  : r.kind === 'video' ? t('ვიდეო') : r.kind === 'round' ? t('ვიდეო შეტყობინება') : r.kind === 'location' ? t('მდებარეობა') : Nardi.preview(Watch.preview(Music.preview(r.body))));
const msgKind = (m) => (m.deleted ? 'deleted' : m.photo ? 'photo' : m.voice ? 'voice' : m.round ? 'round' : m.lat != null ? 'location' : m.file ? (isVideo(m.file) ? 'video' : 'file') : 'text');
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
      else reject(Object.assign(new Error(t(data.error || 'შეცდომა')), { status: xhr.status }));
    };
    xhr.onerror = () => reject(new Error(t('ინტერნეტთან კავშირი არ არის')));
    xhr.onabort = () => resolve(null);
    xhr.send(f);
  });
  return { done, cancel: () => xhr.abort() };
}

// ---- ჩათის დაპინვა და ხმის გათიშვა ----
const chatPrefs = (target, change) => api('/api/chat-prefs', { method: 'POST', body: { ...target, ...change } });
const chatTarget = (c) => (c.grp ? { group: c.id } : { with: c.id });
const changeChat = (c, change, done) => chatPrefs(chatTarget(c), change).then(done).catch((e) => toast(e.message));
// რამდენ ხანს დადუმდეს ჩატი.
function muteSheet(c, done) {
  const pick = (hours) => () => changeChat(c, { muted: true, hours }, () => { toast(t('ხმა გათიშულია')); done(); });
  const end = c.mutedUntil && new Date(c.mutedUntil);
  const until = end ? t('დადუმებულია {when}-მდე', { when: `${end.toDateString() === new Date().toDateString() ? '' : `${two(end.getDate())}.${two(end.getMonth() + 1)} `}${time(c.mutedUntil)}` }) : c.name;
  sheet([
    ...(c.muted ? [[t('ხმის ჩართვა'), () => changeChat(c, { muted: false }, done)]] : []),
    [t('1 საათით'), pick(1)], [t('8 საათით'), pick(8)], [t('1 კვირით'), pick(168)], [t('სამუდამოდ'), pick(0)],
  ], c.muted ? until : t('დადუმება: {name}', { name: c.name }));
}
function archiveChat(c, done) {
  changeChat(c, { archived: !c.archived }, () => {
    done();
    const undo = el('button', { type: 'button', onclick: () => { box.remove(); changeChat(c, { archived: c.archived }, done); } }, t('გაუქმება'));
    const box = el('div', { className: 'toast undo', role: 'status' }, el('span', {}, c.archived ? t('არქივიდან ამოღებულია') : t('დაარქივდა')), undo);
    document.body.append(box);
    setTimeout(() => box.remove(), 4000);
  });
}
function chatMenu(c, done) {
  sheet([
    ...(c.archived ? [] : [[c.pinned ? t('პინის მოხსნა') : t('დაპინვა'), () => changeChat(c, { pinned: !c.pinned }, done)]]),
    [c.muted ? t('ხმის ჩართვა') : t('დადუმება'), () => (c.muted ? changeChat(c, { muted: false }, done) : muteSheet(c, done))],
    [c.archived ? t('არქივიდან ამოღება') : t('დაარქივება'), () => archiveChat(c, done)],
  ], c.name);
}
// ჩატის რიგი გაწევით: მარჯვნივ — დადუმება, მარცხნივ — არქივი (არქივში — ამოღება).
function swipeRow(c, node, done) {
  const wrap = el('div', { className: `swiperow${c.archived ? ' stored' : ''}` },
    el('span', { className: 'under mute', 'aria-hidden': 'true' }, icon('quiet')),
    el('span', { className: 'under box', 'aria-hidden': 'true' }, icon('archive')), node);
  let x, y, dx = 0, state = 0, swiped = false;
  const reset = () => { state = 0; wrap.classList.remove('swiping', 'goright', 'goleft', 'armed'); node.style.transform = ''; };
  node.addEventListener('pointerdown', (e) => { swiped = false; dx = 0; state = e.pointerType !== 'mouse' ? 1 : 0; x = e.clientX; y = e.clientY; });
  node.addEventListener('pointermove', (e) => {
    if (!state) return;
    const mx = e.clientX - x, my = e.clientY - y;
    if (state === 1) {
      if (Math.abs(my) > 12 && Math.abs(my) > Math.abs(mx)) { state = 0; return; }
      if (Math.abs(mx) < 14 || Math.abs(mx) < Math.abs(my) * 1.5) return;
      state = 2; swiped = true; wrap.classList.add('swiping');
    }
    dx = Math.max(-130, Math.min(130, mx));
    node.style.transform = `translateX(${dx}px) rotateY(${dx / 22}deg)`;
    wrap.classList.toggle('goright', dx > 0);
    wrap.classList.toggle('goleft', dx < 0);
    wrap.classList.toggle('armed', Math.abs(dx) > 84);
  });
  node.addEventListener('pointerup', () => {
    const end = state === 2 ? dx : 0;
    reset();
    if (end > 84) muteSheet(c, done); else if (end < -84) archiveChat(c, done);
  });
  node.addEventListener('pointercancel', reset);
  node.addEventListener('click', (e) => { if (swiped) { swiped = false; e.preventDefault(); e.stopPropagation(); } }, true);
  node.addEventListener('dragstart', (e) => e.preventDefault());
  return wrap;
}
// სიის თავში ქვემოთ ჩამოქაჩვა: აჩენს დამალულ არქივს.
function pullDown(scroller, hint, reveal, ready) {
  const HOLD = 2000; // ამდენ ხანს უნდა გეჭიროს ჩამოქაჩული
  let from = null, timer = 0;
  const stop = () => { clearTimeout(timer); timer = 0; hint.classList.remove('loading'); };
  const reset = () => { stop(); from = null; hint.style.height = ''; };
  const wait = () => {
    if (timer) return;
    hint.classList.add('loading');
    timer = setTimeout(() => { reset(); navigator.vibrate?.(30); reveal(); }, HOLD);
  };
  scroller.addEventListener('touchstart', (e) => { stop(); from = ready() && scroller.scrollTop <= 0 && e.touches.length === 1 ? e.touches[0].clientY : null; }, { passive: true });
  scroller.addEventListener('touchmove', (e) => {
    if (from === null) return;
    const dist = e.touches[0].clientY - from;
    if (dist <= 0 || scroller.scrollTop > 0) { stop(); hint.style.height = ''; return; }
    e.preventDefault();
    hint.style.height = `${Math.min(62, dist * 0.6)}px`;
    if (dist > 70) wait(); else if (dist < 55) stop();
  }, { passive: false });
  scroller.addEventListener('touchend', reset);
  scroller.addEventListener('touchcancel', reset);
  // კომპიუტერზე: სიის თავში ბორბლით ზემოთ; ქვემოთ დატრიალება აუქმებს.
  scroller.addEventListener('wheel', (e) => {
    if (e.deltaY > 0) return reset();
    if (ready() && scroller.scrollTop <= 0 && e.deltaY < -20) { hint.style.height = '62px'; wait(); }
  }, { passive: true });
}
// „იტვირთება“ რგოლი, რომელიც 2 წამში ივსება.
function pullRing() {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 36 36');
  svg.setAttribute('class', 'pullring');
  for (const name of ['base', 'fill']) {
    const circle = document.createElementNS(ns, 'circle');
    for (const [k, v] of [['cx', 18], ['cy', 18], ['r', 15], ['class', name]]) circle.setAttribute(k, v);
    svg.append(circle);
  }
  return svg;
}

// ჩატი ბოლო წერილთან რჩება: კლავიატურა იხსნება თუ იკეტება, ფოტო იტვირთება, პასუხის ზოლი ჩნდება.
// მხოლოდ ძველ წერილებზე ასულს არ ვაწუხებთ, სანამ ახალი არ მოვა ან ველს არ შეეხება.
function keepBottom(scroller, content, input) {
  let stuck = true;
  let height = 0;
  const down = () => { stuck = true; scroller.scrollTop = scroller.scrollHeight; };
  // ზომის ცვლილების დროს მოსული „scroll“ ადამიანის მოძრაობა არ არის.
  scroller.addEventListener('scroll', () => {
    if (scroller.clientHeight === height) stuck = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 80;
  });
  const watch = new ResizeObserver(() => {
    height = scroller.clientHeight;
    if (stuck) scroller.scrollTop = scroller.scrollHeight;
  });
  watch.observe(scroller);
  watch.observe(content);
  input.addEventListener('focus', down);
  input.addEventListener('click', down);
  return { down, release: () => (stuck = false), get stuck() { return stuck; } };
}

// ---- მრგვალი ვიდეო-შეტყობინება ----
// რგოლი, რომელიც მწვანედ ივსება (0-დან 1-მდე).
function ringNode() {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 100 100');
  svg.setAttribute('class', 'notering');
  svg.setAttribute('aria-hidden', 'true');
  const LENGTH = 2 * Math.PI * 48;
  const [base, fill] = ['base', 'fill'].map((name) => {
    const circle = document.createElementNS(ns, 'circle');
    for (const [k, v] of [['cx', 50], ['cy', 50], ['r', 48], ['class', name]]) circle.setAttribute(k, v);
    svg.append(circle);
    return circle;
  });
  fill.style.strokeDasharray = String(LENGTH);
  const set = (part) => { fill.style.strokeDashoffset = String(LENGTH * (1 - Math.max(0, Math.min(1, part)))); fill.style.opacity = part > 0 ? '1' : '0'; };
  set(0);
  return { node: svg, set, base };
}
function roundNode(m, ready) {
  const ring = ringNode();
  const video = el('video', { src: `/api/files/${m.file}#t=0.05`, preload: 'metadata', onloadeddata: ready });
  video.playsInline = true;
  const label = el('span', { className: 'notetime' }, duration(m.dur || 0));
  const box = el('button', { type: 'button', className: 'note-video', 'aria-label': t('ვიდეო შეტყობინება'), onclick: () => {
    if (!video.paused) return video.pause();
    stopPlayer();
    for (const other of document.querySelectorAll('.note-video video')) if (other !== video) other.pause();
    video.play().catch(() => toast(t('ვიდეო ვერ დაიკრა')));
  } }, video, ring.node, el('span', { className: 'noteplay', 'aria-hidden': 'true' }, icon('play')), label);
  // ჩაწერილ webm-ს ხანგრძლივობა არ უწერია, ამიტომ სერვერის dur-ს ვიყენებთ.
  let frame = 0;
  const paint = () => {
    ring.set(video.currentTime / (m.dur || 1));
    label.textContent = duration(video.currentTime);
    if (!video.paused) frame = requestAnimationFrame(paint);
  };
  video.addEventListener('play', () => { box.classList.add('playing'); paint(); });
  const rest = () => { box.classList.remove('playing'); cancelAnimationFrame(frame); };
  video.addEventListener('pause', rest);
  video.addEventListener('ended', () => { rest(); video.currentTime = 0; ring.set(0); label.textContent = duration(m.dur || 0); });
  return box;
}
function locationNode(m) {
  return el('div', { className: 'loccard' },
    el('div', { className: 'locmap', 'aria-hidden': 'true' }, el('i'), icon('location')),
    el('b', {}, t('მდებარეობა')), el('small', {}, `${m.lat.toFixed(5)}, ${m.lng.toFixed(5)}`),
    el('a', { href: `https://www.google.com/maps/search/?api=1&query=${m.lat},${m.lng}`, target: '_blank', rel: 'noopener noreferrer' }, t('რუკაზე ნახვა')));
}

// ---- ბოლოს როდის იყო ----
function seenLabel(ts) {
  const day = (d) => new Date(d).setHours(0, 0, 0, 0);
  const days = Math.round((day(Date.now()) - day(ts)) / 86400000);
  return days <= 0 ? time(ts) : days === 1 ? `${t('გუშინ')} ${time(ts)}` : when(ts);
}
