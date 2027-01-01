'use strict';
// ---- Nubo მუსიკა: პლეერი (ერთი მთელი აპისთვის), გვერდები, შენახვა უინტერნეტოდ და „ერთად მოსმენა“ ----
Object.assign(ICONS, {
  chevron: 'M6 9l6 6 6-6',
  heart: 'M12 20s-8-5-8-11a4.500 4.500 0 018-2.800A4.500 4.500 0 0120 9c0 6-8 11-8 11z',
  shuffle: 'M4 7h3c5 0 5 10 10 10h3M4 17h3c2 0 3-1.500 4-3M13 10c1-1.500 2-3 4-3h3M17.500 4.500L20 7l-2.500 2.500M17.500 14.500L20 17l-2.500 2.500',
  repeat: 'M5 11V9a3 3 0 013-3h11M16 3l3 3-3 3M19 13v2a3 3 0 01-3 3H5M8 21l-3-3 3-3',
  prev: 'M18 6l-9 6 9 6zM6 5v14', skip: 'M6 6l9 6-9 6zM18 5v14',
  queue: 'M4 7h11M4 12h11M4 17h7M18 10v8M18 18a2 2 0 11-2-2h2',
  timer: 'M12 21a8 8 0 100-16 8 8 0 000 16zM12 9v4l3 2M9 2h6',
  ears: 'M4 15v-3a8 8 0 0116 0v3M4 14h3v6H6a2 2 0 01-2-2zM20 14h-3v6h1a2 2 0 002-2z',
});

const Music = (() => {
  const audio = new Audio();
  let lib = { tracks: [], likes: [], recent: [], playlists: [], admin: false };
  let loaded = false;
  const known = new Map(); // id -> სიმღერა (ბიბლიოთეკიდან ან შენახულებიდან)
  const saved = new Map(); // id -> { meta, art } — ამ მოწყობილობაზე შენახული
  const saving = new Set();
  let current = null;
  let queue = [];
  let base = []; // რიგი არევამდე
  let shuffled = false;
  let repeat = 'off'; // off | all | one
  let reported = false;
  let sleep = null; // { at } ან { end: true }
  let sleepTimer = 0;
  let room = null; // ერთად მოსმენა
  let offline = false;
  let tick = null; // გახსნილი გვერდის განახლება
  let source = ''; // ამჟამინდელი blob მისამართი
  let turn = 0;

  // ---- შენახვა ტელეფონში (IndexedDB) ----
  const store = new Promise((resolve) => {
    let open;
    try { open = indexedDB.open('nubo-music', 1); } catch { resolve(null); return; }
    open.onupgradeneeded = () => open.result.createObjectStore('tracks', { keyPath: 'id' });
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => resolve(null);
  });
  async function idb(mode, run) {
    const db = await store;
    if (!db) throw new Error(t('ამ მოწყობილობაზე შენახვა არ მუშაობს'));
    return new Promise((resolve, reject) => {
      const tx = db.transaction('tracks', mode);
      const request = run(tx.objectStore('tracks'));
      tx.oncomplete = () => resolve(request?.result);
      tx.onerror = tx.onabort = () => reject(new Error(t('ტელეფონში ადგილი არ არის')));
    });
  }
  const remember = (row) => {
    saved.set(row.id, { meta: row.meta, art: row.cover ? URL.createObjectURL(row.cover) : null });
    if (!known.has(row.id)) known.set(row.id, row.meta);
  };
  const ready = idb('readonly', (s) => s.getAll()).then((rows) => rows.forEach(remember)).catch(() => {});
  // აპის ფაილებიც უნდა გაიხსნას უინტერნეტოდ.
  async function keepShell() {
    if (!('serviceWorker' in navigator) || !window.caches) return;
    await navigator.serviceWorker.register('/sw.js').catch(() => {});
    const urls = ['/', ...[...document.scripts].map((s) => s.src), ...[...document.querySelectorAll('link[rel=stylesheet], link[rel=manifest]')].map((l) => l.href),
      '/art-music.webp', '/nav-chats.webp', '/nav-spaces.webp', '/nav-map.webp', '/nav-calls.webp', '/motion.css'].filter((u) => u && new URL(u, location.href).origin === location.origin);
    const cache = await caches.open('nubo-shell');
    await Promise.all(urls.map((u) => cache.add(u).catch(() => {})));
  }
  async function save(track) {
    if (saved.has(track.id) || saving.has(track.id)) return;
    saving.add(track.id);
    toast(t('ინახება…'));
    try {
      const res = await fetch(audioUrl(track));
      if (!res.ok) throw new Error(t('ინტერნეტთან კავშირი არ არის'));
      const blob = await res.blob();
      const art = track.cover ? await fetch(`/api/nubo/music/cover/${track.cover}`).then((r) => (r.ok ? r.blob() : null)).catch(() => null) : null;
      const row = { id: track.id, meta: track, blob, cover: art };
      await idb('readwrite', (s) => s.put(row));
      remember(row);
      navigator.storage?.persist?.().catch(() => {});
      await keepShell();
      toast(t('შენახულია — ინტერნეტის გარეშეც მოისმენ'));
    } finally {
      saving.delete(track.id);
      repaint();
    }
  }
  async function unsave(id) {
    await idb('readwrite', (s) => s.delete(id));
    const old = saved.get(id);
    if (old?.art) URL.revokeObjectURL(old.art);
    saved.delete(id);
    repaint();
  }

  // ---- ბიბლიოთეკა ----
  const audioUrl = (track) => `/api/nubo/music/audio/${track.file}`;
  const coverUrl = (track) => saved.get(track.id)?.art || (track.cover && !offline ? `/api/nubo/music/cover/${track.cover}` : null);
  function art(track, className = 'mart') {
    const url = track && coverUrl(track);
    return el('span', { className: `${className} m${(track?.id || 0) % 5}` }, el('i', { 'aria-hidden': 'true' }, '🎵'),
      url ? el('img', { src: url, alt: '', loading: 'lazy', onerror: (e) => e.target.remove() }) : null);
  }
  async function load() {
    const [data] = await Promise.all([api('/api/nubo/music'), ready]);
    lib = data;
    loaded = true;
    known.clear();
    for (const [id, row] of saved) known.set(id, row.meta);
    for (const track of lib.tracks) known.set(track.id, track);
    if (current) current = known.get(current.id) || current;
  }
  const many = (ids) => ids.map((id) => known.get(id)).filter(Boolean);
  const artistName = (track) => track.artist || t('უცნობი არტისტი');
  const liked = (id) => lib.likes.includes(id);
  async function like(id) {
    const on = !liked(id);
    await nuboPost('music/like', { id, on });
    lib.likes = on ? [id, ...lib.likes] : lib.likes.filter((x) => x !== id);
    repaint();
  }

  // ---- დაკვრა ----
  const playing = () => !!current && !audio.paused;
  const position = () => audio.currentTime || 0;
  const length = () => (Number.isFinite(audio.duration) && audio.duration) || current?.dur || 0;
  const start = () => audio.play().catch((e) => { if (e.name === 'NotAllowedError') toast(t('დააჭირე ▶-ს, რომ ჩაირთოს')); });

  async function open(id, play = true) {
    const track = known.get(id);
    if (!track) return;
    const n = ++turn;
    current = track;
    reported = false;
    let url = audioUrl(track);
    if (saved.has(id)) {
      const row = await idb('readonly', (s) => s.get(id)).catch(() => null);
      if (n !== turn) return;
      if (row) url = URL.createObjectURL(row.blob);
    }
    if (source) URL.revokeObjectURL(source);
    source = url.startsWith('blob:') ? url : '';
    audio.src = url;
    if (play) { stopPlayer(); start(); }
    announce(true);
    repaint();
  }
  const mixed = (ids, first) => {
    const rest = ids.filter((id) => id !== first);
    for (let i = rest.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [rest[i], rest[j]] = [rest[j], rest[i]];
    }
    return [first, ...rest];
  };
  // მომხმარებლის მოქმედებები: „ერთად მოსმენისას“ სხვებთანაც მიდის.
  async function playList(ids, id, shuffle = shuffled) {
    if (!ids.length) return;
    const first = id ?? ids[shuffle ? Math.floor(Math.random() * ids.length) : 0];
    shuffled = shuffle;
    base = [...ids];
    queue = shuffle ? mixed(ids, first) : [...ids];
    await open(first);
    share();
  }
  function toggle() {
    if (!current) return;
    if (audio.paused) { stopPlayer(); if (audio.ended) audio.currentTime = 0; start(); } else audio.pause();
    share();
  }
  function seek(to) {
    if (!current) return;
    audio.currentTime = Math.min(Math.max(0, to), length() || to);
    share();
  }
  async function step(by, auto = false) {
    if (!current) return;
    if (by < 0 && position() > 4) return seek(0);
    if (!queue.length) queue = [current.id];
    let at = queue.indexOf(current.id) + by;
    if (at >= queue.length) {
      if (auto && repeat === 'off') return repaint();
      at = 0;
    }
    if (at < 0) at = queue.length - 1;
    await open(queue[at]);
    share();
  }
  function reorder() {
    shuffled = !shuffled;
    if (current) queue = shuffled ? mixed(queue, current.id) : base.filter((id) => known.has(id));
    repaint();
  }
  function cycle() {
    repeat = repeat === 'off' ? 'all' : repeat === 'all' ? 'one' : 'off';
    repaint();
  }
  function enqueue(id, next) {
    if (!current) return void playList([id], id, false);
    if (!queue.length) { queue = [current.id]; base = [current.id]; }
    if (id === current.id) return;
    for (const list of [queue, base]) {
      const old = list.indexOf(id);
      if (old >= 0) list.splice(old, 1);
      if (next) list.splice(list.indexOf(current.id) + 1, 0, id); else list.push(id);
    }
    toast(t(next ? 'შემდეგად დაიკვრება' : 'რიგში დაემატა'));
    repaint();
  }
  const pause = () => { if (current && !audio.paused) audio.pause(); };
  function stop() {
    if (room) leaveRoom();
    turn++;
    audio.pause();
    audio.removeAttribute('src');
    current = null;
    queue = [];
    base = [];
    setSleep(null);
    announce(true);
    repaint();
  }

  // ---- ძილის ტაიმერი ----
  function setSleep(value) {
    clearTimeout(sleepTimer);
    sleep = value;
    // ფონში ტაიმერი შეიძლება დაგვიანდეს, ამიტომ დაკვრისასაც ვამოწმებთ.
    if (value?.at) sleepTimer = setTimeout(checkSleep, value.at - Date.now());
    repaint();
  }
  function checkSleep() {
    if (!sleep?.at || Date.now() < sleep.at) return;
    audio.pause();
    setSleep(null);
  }
  function sleepSheet() {
    const pick = (min) => [t('{n} წუთში', { n: min }), () => setSleep({ at: Date.now() + min * 60000 })];
    sheet([pick(15), pick(30), pick(45), pick(60), [t('ამ სიმღერის ბოლოს'), () => setSleep({ end: true })],
      ...(sleep ? [[t('ტაიმერის გამორთვა'), () => setSleep(null), true]] : [])], t('მუსიკა თავისით გაჩერდება'));
  }

  // ---- ტელეფონის შეტყობინება და ბლოკირებული ეკრანი ----
  let told = '';
  let picture = { id: 0, data: '' };
  function announce(force) {
    const key = current ? `${current.id}:${playing()}` : '';
    if (!force && key === told) return;
    told = key;
    const native = window.NuboNative?.music;
    if (native) {
      if (!current) window.NuboNative.music('');
      else {
        window.NuboNative.music(JSON.stringify({ title: current.title, artist: artistName(current), playing: playing(), cover: picture.id === current.id ? picture.data : '' }));
        if (picture.id !== current.id) shrinkCover(current);
      }
    }
    if ('mediaSession' in navigator) {
      navigator.mediaSession.metadata = current ? new MediaMetadata({ title: current.title, artist: artistName(current), album: current.album || 'Nubo',
        artwork: coverUrl(current) ? [{ src: coverUrl(current) }] : [{ src: '/icon-192.png' }] }) : null;
      navigator.mediaSession.playbackState = !current ? 'none' : playing() ? 'playing' : 'paused';
    }
  }
  function shrinkCover(track) {
    picture = { id: track.id, data: '' };
    const url = coverUrl(track);
    if (!url) return;
    const img = new Image();
    img.onload = () => {
      if (picture.id !== track.id) return;
      const canvas = el('canvas', { width: 256, height: 256 });
      const side = Math.min(img.width, img.height);
      canvas.getContext('2d').drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, 256, 256);
      picture.data = canvas.toDataURL('image/jpeg', 0.8).split(',')[1];
      announce(true);
    };
    img.src = url;
  }
  function command(name) {
    if (!current) return;
    if (name === 'play' && audio.paused) toggle();
    else if (name === 'pause' && !audio.paused) toggle();
    else if (name === 'toggle') toggle();
    else if (name === 'next') step(1);
    else if (name === 'prev') step(-1);
    else if (name === 'noisy') pause();
    else if (name === 'stop') stop();
  }
  if ('mediaSession' in navigator) {
    for (const [action, name] of [['play', 'play'], ['pause', 'pause'], ['nexttrack', 'next'], ['previoustrack', 'prev'], ['stop', 'stop']]) {
      try { navigator.mediaSession.setActionHandler(action, () => command(name)); } catch { /* ზოგ ბრაუზერში არ არის */ }
    }
  }

  audio.addEventListener('play', () => { announce(); repaint(); });
  audio.addEventListener('pause', () => { announce(); repaint(); });
  audio.addEventListener('loadedmetadata', () => repaint());
  audio.addEventListener('timeupdate', () => {
    checkSleep();
    if (!reported && current && !offline && position() > Math.min(20, (length() || 40) / 2)) {
      reported = true;
      const { id } = current;
      lib.recent = [id, ...lib.recent.filter((x) => x !== id)].slice(0, 30);
      nuboPost('music/played', { id }).catch(() => {});
    }
    progress();
  });
  audio.addEventListener('ended', () => {
    if (sleep?.end) { setSleep(null); return; }
    if (repeat === 'one') { audio.currentTime = 0; start(); share(); return; }
    // ერთად მოსმენისას შემდეგ სიმღერას ორგანიზატორი ირჩევს.
    if (room && room.host !== me?.id) return;
    step(1, true);
  });
  audio.addEventListener('error', () => { if (current && audio.getAttribute('src')) toast(t('სიმღერა ვერ დაიკრა')); });

  // ზარი, ხმოვანის ჩაწერა ან ვიდეო: მუსიკა ჩერდება.
  const media = navigator.mediaDevices;
  if (media?.getUserMedia) {
    const original = media.getUserMedia.bind(media);
    media.getUserMedia = (constraints) => { if (constraints?.audio) pause(); return original(constraints); };
  }
  new MutationObserver((changes) => {
    if (changes.some((c) => [...c.addedNodes].some((n) => n.classList?.contains('callui')))) pause();
  }).observe(document.body, { childList: true });
  for (const type of ['play', 'volumechange']) {
    document.addEventListener(type, (e) => { if (e.target.tagName === 'VIDEO' && !e.target.muted && !e.target.paused) pause(); }, true);
  }

  // ---- პატარა პლეერი: ყველა გვერდზე ----
  const miniArt = el('span', { className: 'miniart' });
  const miniTitle = el('b');
  const miniArtist = el('small');
  const miniFill = el('i', { className: 'minifill' });
  const miniButton = el('button', { type: 'button', className: 'minibtn', onclick: () => toggle() });
  const mini = el('div', { className: 'miniplayer' },
    el('button', { type: 'button', className: 'miniopen', onclick: () => (location.hash = '#/nubo/music/now') }, miniArt, el('span', {}, miniTitle, miniArtist)),
    miniButton,
    el('button', { type: 'button', className: 'minibtn', onclick: () => step(1) }, icon('skip')),
    el('button', { type: 'button', className: 'minibtn', onclick: () => stop() }, icon('close')), miniFill);
  let miniFor = '';
  function dock() {
    if (!current || (!me && !offline) || location.hash === '#/nubo/music/now') return mini.remove();
    const bottom = app.querySelector(':scope > nav');
    const head = app.querySelector(':scope > .chathead');
    if (bottom) { if (bottom.previousSibling !== mini) app.insertBefore(mini, bottom); }
    else if (head) { if (head.nextSibling !== mini) head.after(mini); }
    else if (app.lastChild !== mini) app.append(mini);
  }
  new MutationObserver(dock).observe(app, { childList: true });
  function progress() {
    const done = length() ? (position() / length()) * 100 : 0;
    miniFill.style.width = `${done}%`;
    tick?.(false);
  }
  function repaint() {
    if (current) {
      const key = `${current.id}:${coverUrl(current)}`;
      if (key !== miniFor) { miniFor = key; miniArt.replaceChildren(art(current)); }
      miniTitle.textContent = current.title;
      miniArtist.textContent = artistName(current);
      miniButton.replaceChildren(icon(playing() ? 'pause' : 'play'));
      miniButton.setAttribute('aria-label', t(playing() ? 'პაუზა' : 'დაკვრა'));
      mini.children[2].setAttribute('aria-label', t('შემდეგი'));
      mini.children[3].setAttribute('aria-label', t('პლეერის დახურვა'));
    }
    for (const row of document.querySelectorAll('.trow[data-track]')) row.classList.toggle('playing', Number(row.dataset.track) === current?.id);
    dock();
    progress();
    tick?.(true);
  }

  // ---- ერთად მოსმენა ----
  let lastShare = Promise.resolve();
  function share() {
    if (!room || !current) return;
    const body = { code: room.code, track: current.id, playing: !audio.paused, pos: position() };
    lastShare = lastShare.then(() => nuboPost('music/together/state', body)).catch((e) => { if (e.status === 404) ended(e.message); });
  }
  function ended(message) {
    room = null;
    toast(message);
    repaint();
  }
  async function apply(state) {
    if (!known.has(state.track)) await load().catch(() => {});
    if (!known.has(state.track)) return;
    if (current?.id !== state.track) {
      if (!queue.includes(state.track)) { base = lib.tracks.map((x) => x.id); queue = [...base]; }
      await open(state.track, false);
      audio.currentTime = state.pos;
    } else if (Math.abs(position() - state.pos) > 2.5) audio.currentTime = state.pos;
    if (state.playing && audio.paused) { stopPlayer(); start(); }
    if (!state.playing && !audio.paused) audio.pause();
  }
  function update(data) {
    if (!room || data.code !== room.code) return;
    room = data;
    apply(data.state);
    repaint();
  }
  async function join(code) {
    await load();
    const data = await nuboPost('music/together/join', { code });
    room = data;
    await apply(data.state);
    repaint();
  }
  function leaveRoom() {
    const { code } = room;
    room = null;
    nuboPost('music/together/leave', { code }).catch(() => {});
    repaint();
  }
  setInterval(() => { if (room && room.host === me?.id && playing()) share(); }, 15000);

  // ---- ჩატში გაგზავნა ----
  const LINK = /^(🎵|🎧) ([^\n]*)\n#\/nubo\/music\/(t|with)\/([A-Za-z0-9_-]+)$/u;
  async function pickChat(body, done) {
    const { chats } = await api('/api/chats');
    const list = chats.filter((c) => !c.archived && !c.official && !c.blocked);
    if (!list.length) { toast(t('ჯერ ჩატი არ გაქვს')); return; }
    const send = (c) => nuboRun(async () => {
      await api('/api/messages', { method: 'POST', body: { ...(c.grp ? { group: c.id } : { to: c.id }), body } });
      toast(t('გაიგზავნა'));
      done?.();
    });
    sheet(list.slice(0, 30).map((c) => [c.name, send(c)]), t('ვის გავუგზავნოთ?'));
  }
  const sendTrack = (track) => pickChat(`🎵 ${track.title} · ${artistName(track)}\n#/nubo/music/t/${track.id}`).catch((e) => toast(e.message));
  async function together() {
    if (!current) return;
    if (!room) room = await nuboPost('music/together/new', { track: current.id, playing: !audio.paused, pos: position() });
    const invite = `🎧 ${t('ერთად მოვუსმინოთ')}: ${current.title}\n#/nubo/music/with/${room.code}`;
    repaint();
    const names = room.members.filter((m) => m.id !== me.id).map((m) => m.name);
    sheet([
      [t('მეგობრის მოწვევა'), () => pickChat(invite).catch((e) => toast(e.message))],
      [t('ერთად მოსმენის დასრულება'), () => leaveRoom(), true],
    ], names.length ? t('ერთად უსმენთ: {names}', { names: names.join(', ') }) : t('გაუგზავნე მოწვევა — რასაც შენ დაუკრავ, ისიც იმას მოისმენს.'));
  }
  // ჩატის ბუშტში ბმულის მაგივრად ბარათი.
  function card(body) {
    const found = LINK.exec(body || '');
    if (!found) return null;
    const [, mark, title, kind, value] = found;
    return el('a', { className: 'musiccard', href: `#/nubo/music/${kind}/${value}` }, el('i', { 'aria-hidden': 'true' }, mark),
      el('span', {}, el('b', {}, title), el('small', {}, `Nubo ${t('მუსიკა')} · ${t(kind === 'with' ? 'შეერთება' : 'მოსმენა')}`)));
  }
  const preview = (body) => (/^(🎵|🎧) [^\n]*\n#\/n/u.test(body || '') ? body.split('\n')[0] : body);

  // ---- სიმღერის მენიუ ----
  function playlistSheet(id) {
    const add = (p) => [p.name, nuboRun(async () => {
      await nuboPost('music/playlists/track', { id: p.id, track: id, on: true });
      if (!p.tracks.includes(id)) p.tracks.push(id);
      toast(t('დაემატა'));
    })];
    sheet([[`＋ ${t('ახალი პლეილისტი')}`, () => playlistName(null, id)], ...lib.playlists.map(add)], t('რომელ პლეილისტში?'));
  }
  function playlistName(old, withTrack, done) {
    const name = el('input', { className: 'field', placeholder: t('პლეილისტის სახელი'), 'aria-label': t('პლეილისტის სახელი'), maxLength: 40, required: true, value: old?.name || '' });
    formSheet([el('p', { className: 'ask' }, t(old ? 'სახელის შეცვლა' : 'ახალი პლეილისტი')), name], [t(old ? 'შენახვა' : 'დამატება'), async () => {
      const { id } = await nuboPost('music/playlists', { id: old?.id, name: name.value });
      if (withTrack) await nuboPost('music/playlists/track', { id, track: withTrack, on: true });
      await load();
      done?.();
    }]);
    name.focus();
  }
  function menu(track, playlist, reload) {
    const safely = (fn) => () => Promise.resolve(fn()).catch((e) => toast(e.message));
    sheet([
      [t('შემდეგად დაკვრა'), () => enqueue(track.id, true)],
      [t('რიგში დამატება'), () => enqueue(track.id, false)],
      ...(offline ? [] : [
        [t(liked(track.id) ? 'მოწონების მოხსნა' : 'მომწონს'), safely(() => like(track.id))],
        [t('პლეილისტში დამატება'), () => playlistSheet(track.id)],
        [t('ჩატში გაგზავნა'), () => sendTrack(track)],
      ]),
      saved.has(track.id) ? [t('ტელეფონიდან წაშლა'), safely(async () => { await unsave(track.id); reload?.(); })]
        : [t('ინტერნეტის გარეშე შენახვა'), safely(async () => { await save(track); reload?.(); })],
      ...(track.artist && !offline ? [[t('არტისტის გვერდი'), () => { location.hash = `#/nubo/music/artist/${encodeURIComponent(track.artist)}`; }]] : []),
      ...(playlist ? [[t('პლეილისტიდან ამოღება'), safely(async () => {
        await nuboPost('music/playlists/track', { id: playlist.id, track: track.id, on: false });
        await load();
        reload?.();
      }), true]] : []),
    ], `${track.title} · ${artistName(track)}`);
  }
  function trackRow(track, ids, { number, playlist, reload } = {}) {
    const row = el('div', { className: `trow${current?.id === track.id ? ' playing' : ''}`, 'data-track': String(track.id) },
      el('button', { type: 'button', className: 'tmain', onclick: () => (current?.id === track.id ? toggle() : playList(ids, track.id)) },
        number ? el('span', { className: 'tnum' }, String(number)) : art(track),
        el('span', { className: 'mid' }, el('b', {}, track.title), el('small', {}, `${saved.has(track.id) ? '⤓ ' : ''}${artistName(track)}`)),
        el('small', { className: 'tdur' }, track.dur ? duration(track.dur) : '')),
      el('button', { type: 'button', className: 'tmore', 'aria-label': `${t('მენიუ')}: ${track.title}`, onclick: () => menu(track, playlist, reload) }, icon('more')));
    hold(row, () => menu(track, playlist, reload));
    return row;
  }

  // ---- მთავარი გვერდი ----
  const toAdmin = () => { adminTab = 'nubo'; nuboTab = 'music'; };
  let find = { term: '', genre: '', open: false };
  const square = (title, sub, cover, href, onclick) => el(href ? 'a' : 'button', { ...(href ? { href } : { type: 'button', onclick }), className: 'msquare' },
    cover, el('b', {}, title), el('small', {}, sub));
  const section = (title, more, ...kids) => [el('div', { className: 'msection' }, el('h2', {}, title), more ? el('a', { href: more }, t('ყველა')) : null), ...kids];
  const albumKey = (track) => encodeURIComponent(track.album);
  const albumArtist = (tracks) => (tracks.every((x) => x.artist === tracks[0].artist) ? artistName(tracks[0]) : t('სხვადასხვა არტისტი'));
  function groups(key) {
    const map = new Map();
    for (const track of lib.tracks) {
      const k = key(track);
      if (k === null) continue;
      if (!map.has(k)) map.set(k, []);
      map.get(k).push(track);
    }
    return [...map.values()];
  }
  function hero() {
    const picks = lib.tracks.filter((x) => x.featured).sort((a, b) => b.featured - a.featured);
    // ადმინმა თუ არაფერი აარჩია, ყოველდღე სხვა სიმღერაა.
    const track = picks[0] || lib.tracks[Math.floor(Date.now() / 86400000) % lib.tracks.length];
    return el('div', { className: 'mhero' }, el('img', { src: '/art-music.webp', alt: '' }),
      el('small', {}, t('დღის რჩევა')), el('b', {}, track.title), el('span', {}, artistName(track)),
      el('button', { type: 'button', onclick: () => playList([track.id, ...lib.tracks.filter((x) => x.id !== track.id).map((x) => x.id)], track.id, false) }, icon('play'), t('მოსმენა')));
  }
  async function home(id) {
    const body = el('div', { className: 'scroll music' }, el('p', { className: 'hint' }, t('იტვირთება…')));
    const search = el('input', { className: 'find', type: 'search', maxLength: 40, autocomplete: 'off', value: find.term, hidden: !find.open,
      placeholder: t('სიმღერა, არტისტი, ალბომი'), 'aria-label': t('ძებნა'), oninput: () => { find.term = search.value; paint(); } });
    const head = el('div', { className: 'subhead mushead' }, back('#/spaces'), el('h1', {}, t('მუსიკა')),
      el('button', { type: 'button', className: 'tool', 'aria-label': t('ძებნა'), onclick: () => {
        find.open = !find.open;
        search.hidden = !find.open;
        if (find.open) search.focus(); else { find.term = search.value = ''; paint(); }
      } }, icon('search')));
    app.replaceChildren(head, search, body, nav('spaces'));
    const box = el('div');
    const chips = el('div', { className: 'mchips', role: 'group', 'aria-label': t('ჟანრი') });
    function paint() {
      const term = find.term.trim().toLowerCase();
      const genres = [...new Set(lib.tracks.map((x) => x.genre).filter(Boolean))].slice(0, 20);
      if (!genres.includes(find.genre)) find.genre = '';
      chips.replaceChildren(...['', ...genres].map((g) => el('button', { type: 'button', 'aria-pressed': String(g === find.genre),
        onclick: () => { find.genre = g; paint(); } }, g ? t(g) : t('ყველა'))));
      chips.hidden = !genres.length;
      if (!lib.tracks.length) {
        box.replaceChildren(el('div', { className: 'mempty' }, el('img', { src: '/art-music.webp', alt: '' }),
          el('p', {}, t('სიმღერები ჯერ არ არის.')),
          lib.admin ? el('a', { className: 'abtn', href: '#/admin', onclick: toAdmin }, `＋ ${t('სიმღერის ატვირთვა')}`) : null));
        return repaint();
      }
      if (term || find.genre) {
        const found = lib.tracks.filter((x) => (!find.genre || x.genre === find.genre)
          && (!term || [x.title, x.artist, x.album, x.genre].some((v) => v.toLowerCase().includes(term))));
        const ids = found.map((x) => x.id);
        box.replaceChildren(...(found.length ? found.slice(0, 200).map((x) => trackRow(x, ids)) : [el('p', { className: 'hint' }, t('ვერაფერი მოიძებნა'))]));
        return repaint();
      }
      const all = lib.tracks.map((x) => x.id);
      const popular = [...lib.tracks].filter((x) => x.plays).sort((a, b) => b.plays - a.plays).slice(0, 5);
      const recent = many(lib.recent).slice(0, 4);
      const artists = groups((x) => x.artist || null);
      const albums = groups((x) => x.album || null);
      const mine = (href, mark, name, count) => el('a', { className: 'mlink', href }, el('i', { 'aria-hidden': 'true' }, mark), el('b', {}, name), el('small', {}, String(count)), icon('next'));
      box.replaceChildren(...[
        hero(),
        section(t('ახალი დამატებული'), '#/nubo/music/all', el('div', { className: 'mrail' },
          ...lib.tracks.slice(0, 12).map((x) => square(x.title, artistName(x), art(x, 'mcover'), null, () => playList(all, x.id))))),
        popular.length ? section(t('პოპულარული'), '#/nubo/music/popular', ...popular.map((x) => trackRow(x, popular.map((p) => p.id)))) : null,
        recent.length ? section(t('ბოლოს მოსმენილი'), '#/nubo/music/recent', ...recent.map((x) => trackRow(x, recent.map((p) => p.id)))) : null,
        artists.length ? section(t('არტისტები'), null, el('div', { className: 'mrail artists' },
          ...artists.map((list) => square(list[0].artist, t('{n} სიმღერა', { n: list.length }), art(list.find((x) => x.cover) || list[0], 'mcover'), `#/nubo/music/artist/${encodeURIComponent(list[0].artist)}`)))) : null,
        albums.length ? section(t('ალბომები'), null, el('div', { className: 'mrail' },
          ...albums.map((list) => square(list[0].album, albumArtist(list), art(list.find((x) => x.cover) || list[0], 'mcover'), `#/nubo/music/album/${albumKey(list[0])}`)))) : null,
        section(t('ჩემი მუსიკა'), null,
          mine('#/nubo/music/likes', '❤️', t('მოწონებული'), many(lib.likes).length),
          mine('#/nubo/music/saved', '⤓', t('ტელეფონში შენახული'), saved.size),
          ...lib.playlists.map((p) => mine(`#/nubo/music/pl/${p.id}`, '🎶', p.name, many(p.tracks).length)),
          el('button', { type: 'button', className: 'abtn', onclick: () => playlistName(null, null, paint) }, `＋ ${t('ახალი პლეილისტი')}`)),
        el('p', { className: 'hint' }, ''),
      ].flat().filter(Boolean));
      repaint();
    }
    await load();
    if (id !== renderId) return;
    if (lib.admin) head.append(el('a', { className: 'tool accent', href: '#/admin', 'aria-label': t('სიმღერის ატვირთვა'), onclick: toAdmin }, icon('plus')));
    body.replaceChildren(chips, box);
    paint();
    view = { refresh: async () => { await load(); paint(); } };
  }

  // ---- სია: ალბომი, არტისტი, პლეილისტი, მოწონებული… ----
  function listOf(kind, value) {
    const by = (test) => lib.tracks.filter(test);
    if (kind === 'album') {
      let name;
      try { name = decodeURIComponent(value); } catch { return null; }
      const tracks = by((x) => x.album === name).sort((a, b) => a.id - b.id);
      return tracks.length ? { title: name, sub: albumArtist(tracks), tracks, numbered: true } : null;
    }
    if (kind === 'artist') {
      let name;
      try { name = decodeURIComponent(value); } catch { return null; }
      return { title: name, sub: t('არტისტი'), tracks: by((x) => x.artist === name) };
    }
    if (kind === 'pl') {
      const playlist = lib.playlists.find((p) => p.id === Number(value));
      return playlist && { title: playlist.name, sub: t('პლეილისტი'), tracks: many(playlist.tracks), playlist };
    }
    if (kind === 'likes') return { title: t('მოწონებული'), sub: '❤️', tracks: many(lib.likes) };
    if (kind === 'recent') return { title: t('ბოლოს მოსმენილი'), sub: '', tracks: many(lib.recent) };
    if (kind === 'popular') return { title: t('პოპულარული'), sub: '', tracks: by((x) => x.plays).sort((a, b) => b.plays - a.plays).slice(0, 50) };
    if (kind === 'saved') return { title: t('ტელეფონში შენახული'), sub: t('ინტერნეტის გარეშეც იკვრება'), tracks: [...saved.values()].map((s) => s.meta) };
    if (kind === 'all') return { title: t('ყველა სიმღერა'), sub: '', tracks: lib.tracks };
    return null;
  }
  async function listScreen(id, kind, value) {
    const body = el('div', { className: 'scroll music' }, el('p', { className: 'hint' }, t('იტვირთება…')));
    app.replaceChildren(subhead('#/nubo/music', t('მუსიკა')), body, nav('spaces'));
    await load();
    if (id !== renderId) return;
    const paint = () => {
      const list = listOf(kind, value);
      if (!list) { location.hash = '#/nubo/music'; return; }
      const ids = list.tracks.map((x) => x.id);
      body.replaceChildren(
        el('div', { className: 'mtop' }, art(list.tracks.find((x) => x.cover) || list.tracks[0], 'mbig'), el('div', {}, el('h2', {}, list.title),
          el('small', {}, [list.sub, t('{n} სიმღერა', { n: list.tracks.length })].filter(Boolean).join(' · ')))),
        el('div', { className: 'mactions' },
          el('button', { type: 'button', className: 'gradient', disabled: !ids.length, onclick: () => playList(ids, ids[0], false) }, icon('play'), t('დაკვრა')),
          el('button', { type: 'button', className: 'mghost', disabled: !ids.length, onclick: () => playList(ids, undefined, true) }, icon('shuffle'), t('არეული')),
          list.playlist ? el('button', { type: 'button', className: 'tool', 'aria-label': t('პლეილისტის მენიუ'), onclick: () => sheet([
            [t('სახელის შეცვლა'), () => playlistName(list.playlist, null, paint)],
            [t('პლეილისტის წაშლა'), nuboRun(async () => { await nuboPost('music/playlists/delete', { id: list.playlist.id }); location.hash = '#/nubo/music'; }), true],
          ], list.playlist.name) }, icon('more')) : null),
        ...(list.tracks.length ? list.tracks.map((x, i) => trackRow(x, ids, { number: list.numbered ? i + 1 : 0, playlist: list.playlist, reload: paint }))
          : [el('p', { className: 'hint' }, t('აქ ჯერ სიმღერა არ არის.'))]));
      repaint();
    };
    paint();
  }

  // ---- დიდი პლეერი ----
  function nowScreen() {
    if (!current) { location.hash = offline ? '#/' : '#/nubo/music'; return; }
    const cover = el('div', { className: 'nowart' });
    const title = el('h2');
    const artist = el('p');
    const heart = el('button', { type: 'button', className: 'nowheart', 'aria-label': t('მომწონს'), onclick: nuboRun(() => like(current.id)) }, icon('heart'));
    const bar = el('input', { type: 'range', className: 'nowbar', min: 0, max: 1000, value: 0, 'aria-label': t('გადახვევა') });
    let dragging = false;
    bar.addEventListener('input', () => { dragging = true; bar.style.setProperty('--done', `${bar.value / 10}%`); });
    bar.addEventListener('change', () => { dragging = false; seek((bar.value / 1000) * length()); });
    const at = el('small');
    const total = el('small');
    const control = (name, label, fn, className = '') => el('button', { type: 'button', className, 'aria-label': t(label), onclick: fn }, icon(name));
    const shuffleButton = control('shuffle', 'არეული', reorder);
    const repeatButton = control('repeat', 'გამეორება', cycle);
    const playButton = control('play', 'დაკვრა', toggle, 'nowplay');
    const tool = (name, label, fn) => el('button', { type: 'button', onclick: fn }, icon(name), el('span', {}, t(label)));
    const timerButton = tool('timer', 'ტაიმერი', sleepSheet);
    const togetherButton = tool('ears', 'ერთად', () => together().catch((e) => toast(e.message)));
    const banner = el('p', { className: 'nowwith' });
    const next = el('div', { className: 'nownext' });
    const queueSheet = () => {
      const list = many(queue);
      const from = Math.max(0, queue.indexOf(current.id));
      sheet([...list.slice(from), ...list.slice(0, from)].slice(0, 40).map((x) => [
        `${x.id === current.id ? '▶ ' : ''}${x.title} · ${artistName(x)}`, () => { open(x.id).then(share); }]), t('რიგი'));
    };
    const screen = el('div', { className: 'nowscreen' },
      el('div', { className: 'nowhead' }, control('chevron', 'უკან', () => (history.length > 1 ? history.back() : (location.hash = '#/nubo/music'))),
        el('b', {}, t('ახლა უკრავს')), control('more', 'მენიუ', () => menu(current, null, () => tick?.(true)))),
      banner, cover,
      el('div', { className: 'nowname' }, el('div', {}, title, artist), offline ? null : heart),
      bar, el('div', { className: 'nowtimes' }, at, total),
      el('div', { className: 'nowctl' }, shuffleButton, control('prev', 'წინა', () => step(-1)), playButton, control('skip', 'შემდეგი', () => step(1)), repeatButton),
      el('div', { className: 'nowtools' }, tool('queue', 'რიგი', queueSheet), offline ? null : tool('send', 'ჩატში', () => sendTrack(current)), offline ? null : togetherButton, timerButton),
      next);
    let shown = '';
    tick = (full) => {
      if (!screen.isConnected) { tick = null; return; }
      if (!current) { location.hash = offline ? '#/' : '#/nubo/music'; return; }
      const done = length() ? (position() / length()) * 1000 : 0;
      if (!dragging) { bar.value = done; bar.style.setProperty('--done', `${done / 10}%`); }
      at.textContent = duration(position());
      total.textContent = duration(length());
      if (!full) return;
      const key = `${current.id}:${coverUrl(current)}`;
      if (key !== shown) { shown = key; cover.replaceChildren(art(current, 'mhuge')); }
      title.textContent = current.title;
      artist.textContent = artistName(current);
      heart.classList.toggle('on', liked(current.id));
      heart.setAttribute('aria-pressed', String(liked(current.id)));
      playButton.replaceChildren(icon(playing() ? 'pause' : 'play'));
      playButton.setAttribute('aria-label', t(playing() ? 'პაუზა' : 'დაკვრა'));
      shuffleButton.classList.toggle('on', shuffled);
      shuffleButton.setAttribute('aria-pressed', String(shuffled));
      repeatButton.classList.toggle('on', repeat !== 'off');
      repeatButton.classList.toggle('one', repeat === 'one');
      repeatButton.setAttribute('aria-pressed', String(repeat !== 'off'));
      timerButton.classList.toggle('on', !!sleep);
      timerButton.lastChild.textContent = sleep?.at ? t('{n} წთ', { n: Math.max(1, Math.round((sleep.at - Date.now()) / 60000)) }) : t('ტაიმერი');
      togetherButton.classList.toggle('on', !!room);
      const others = room ? room.members.filter((m) => m.id !== me?.id).map((m) => m.name) : [];
      banner.hidden = !room;
      banner.textContent = others.length ? t('ერთად უსმენთ: {names}', { names: others.join(', ') }) : t('ველოდებით მეგობარს…');
      const coming = known.get(queue[(queue.indexOf(current.id) + 1) % (queue.length || 1)]);
      next.replaceChildren(...(coming && coming.id !== current.id ? [el('small', {}, t('შემდეგია')), trackRow(coming, queue)] : []));
    };
    app.replaceChildren(screen);
    tick(true);
  }

  // ---- მისამართები: #/nubo/music[/now|all|…|album/…|t/5|with/კოდი] ----
  async function screen(id, path) {
    view = {};
    const [kind, ...rest] = path.split('/');
    const value = rest.join('/');
    if (nuboConfig.hidden.includes('music') && !nuboConfig.admin) { location.hash = '#/spaces'; return; }
    if (kind === 'now') {
      if (!loaded) await load().catch(() => {});
      if (id === renderId) nowScreen();
      return;
    }
    if (kind === 't' || kind === 'with') {
      // ჩატიდან გახსნილი ბმული: უკან ისევ ჩატში დაბრუნდეს.
      try {
        if (kind === 'with') await join(value);
        else {
          await load();
          if (!known.has(Number(value))) throw new Error(t('სიმღერა ვერ მოიძებნა'));
          if (current?.id !== Number(value)) await playList(lib.tracks.map((x) => x.id), Number(value), false);
        }
        history.replaceState(null, '', '#/nubo/music/now');
        if (id === renderId) nowScreen();
      } catch (e) {
        toast(e.message);
        history.replaceState(null, '', '#/nubo/music');
        if (id === renderId) await home(id);
      }
      return;
    }
    if (kind) return listScreen(id, kind, value);
    return home(id);
  }

  // ---- ინტერნეტის გარეშე გახსნილი აპი ----
  async function goOffline() {
    await ready;
    if (!saved.size) return false;
    offline = true;
    loaded = true;
    for (const [id, row] of saved) known.set(id, row.meta);
    addEventListener('online', () => location.reload(), { once: true });
    return true;
  }
  function offlineScreen() {
    if (location.hash === '#/nubo/music/now' && current) return nowScreen();
    const tracks = [...saved.values()].map((s) => s.meta);
    const ids = tracks.map((x) => x.id);
    app.replaceChildren(el('div', { className: 'subhead mushead' }, el('h1', {}, t('მუსიკა')),
      el('button', { type: 'button', className: 'abtn', onclick: () => location.reload() }, t('თავიდან ცდა'))),
    el('div', { className: 'scroll music' }, el('p', { className: 'hint' }, t('ინტერნეტი არ არის. აქ ტელეფონში შენახული სიმღერებია.')),
      ...tracks.map((x) => trackRow(x, ids, { reload: offlineScreen }))));
    repaint();
  }

  ready.then(() => { if (saved.size) keepShell(); });
  return { screen, stop, pause, command, together: update, card, preview, offline: goOffline, isOffline: () => offline, offlineScreen };
})();
// ანდროიდის შეტყობინების ღილაკები.
window.nuboMusic = (name) => Music.command(name);
