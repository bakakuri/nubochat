'use strict';
// ---- ადმინი: „ნუბოს სივრცეები“ — კინო, კოლექციები, ჩატის არხები, ვიდეოები, რა ჩანს ----
let nuboTab = 'films';

async function nuboAdmin(body, alive) {
  const TABS = [['films', 'კინო'], ['music', 'მუსიკა'], ['collections', 'კოლექციები'], ['channels', 'არხები'], ['videos', 'ვიდეოები'], ['shown', 'რა ჩანს']];
  const content = el('div', { className: 'nuboadmin' });
  const tabs = TABS.map(([key, label]) => el('button', { type: 'button', onclick: () => { nuboTab = key; show().catch((e) => toast(e.message)); } }, t(label)));
  body.replaceChildren(el('div', { className: 'subtabs', role: 'group' }, ...tabs), content);
  let openSeries = 0; // რომელი სერიალის სერიებს ვმართავ

  const act = async (path, data) => { await nuboPost(path, data); await show(); };
  const run = (fn) => () => Promise.resolve(fn()).catch((e) => toast(e.message));
  const remove = (name, fn) => sheet([[t('დიახ, წაიშალოს'), run(fn), true]], t('„{name}“ სამუდამოდ წაიშლება.', { name }));
  const field = (label, props = {}) => el('input', { className: 'field', placeholder: t(label), 'aria-label': t(label), ...props });
  const area = (label, value) => el('textarea', { className: 'field', rows: 3, placeholder: t(label), 'aria-label': t(label), maxLength: 500, value });
  const addButton = (label, fn) => el('button', { type: 'button', className: 'abtn', onclick: fn }, `＋ ${t(label)}`);
  const row = (pic, title, sub, onclick) => el('button', { type: 'button', className: 'adrow', onclick },
    pic, el('span', { className: 'mid' }, el('b', {}, title), el('small', {}, sub)), icon('next'));
  const none = (text) => el('p', { className: 'nothing' }, t(text));
  const emoji = (mark) => el('i', { className: 'admark', 'aria-hidden': 'true' }, mark);

  // ---- ფილმები და სერიალები ----
  function filmForm(kind, old) {
    const title = field(kind === 'series' ? 'სერიალის სახელი' : 'ფილმის სახელი', { maxLength: 80, required: true, value: old?.title || '' });
    const link = kind === 'series' ? null : field('YouTube ან archive.org ბმული', { type: 'url', required: !old, value: '' });
    const year = field('წელი', { inputMode: 'numeric', maxLength: 4, value: old?.year || '' });
    const genre = field('ჟანრი', { maxLength: 30, value: old?.genre || '' });
    const about = area('აღწერა', old?.about || '');
    const minutes = kind === 'series' ? null : field('ხანგრძლივობა (წუთი)', { inputMode: 'numeric', maxLength: 3, value: old?.minutes || '' });
    const age = field('ასაკი (მაგ. 12+)', { maxLength: 3, value: old?.age || '' });
    formSheet([el('p', { className: 'ask' }, t(old ? 'რედაქტირება' : 'დაამატე მხოლოდ ისეთი ფილმი, რომლის ჩვენებაც ნებადართულია.')), title, link,
      old && link ? el('p', { className: 'hint' }, t('ბმული ცარიელი დატოვე, თუ არ იცვლება.')) : null, year, genre, minutes, age, about].filter(Boolean),
    [t(old ? 'შენახვა' : 'დამატება'), async () => {
      const { id } = await nuboPost('films', { id: old?.id, kind, title: title.value, link: link?.value, year: year.value, genre: genre.value, about: about.value, minutes: minutes?.value, age: age.value });
      if (kind === 'series' && !old) openSeries = id;
      await show();
    }]);
    title.focus();
  }
  function filmMenu(f) {
    const upload = (what) => async (blob) => { if (await upJob(blob, { label: f.title }).send(`/api/nubo/films/${what}?id=${f.id}`, blob)) await show(); };
    const picker = pickImage(upload('poster'));
    const widePicker = pickImage(upload('wide'), 1280);
    sheet([
      ...(f.kind === 'series' ? [[t('სერიები'), () => { openSeries = f.id; show().catch((e) => toast(e.message)); }]] : []),
      [t(f.top ? 'ტოპიდან მოხსნა' : 'ტოპში დამატება'), run(() => act('films/top', { id: f.id, on: !f.top }))],
      [t('პოსტერის ატვირთვა'), () => picker.click()],
      ...(f.poster ? [[t('პოსტერის წაშლა'), run(() => act('films/poster/remove', { id: f.id }))]] : []),
      [t('განიერი კადრის ატვირთვა (სლაიდერი)'), () => widePicker.click()],
      ...(f.wide ? [[t('განიერი კადრის წაშლა'), run(() => act('films/wide/remove', { id: f.id }))]] : []),
      [t('რედაქტირება'), () => filmForm(f.kind, f)],
      [t('ნახვა'), () => { location.hash = `#/nubo/film/${f.id}`; }],
      [t('წაშლა'), () => remove(f.title, () => act('films/delete', { id: f.id })), true],
    ], f.title);
  }
  function episodeForm(f, episodes) {
    const last = episodes[episodes.length - 1];
    const season = field('სეზონი', { type: 'number', min: 1, max: 999, required: true, value: last?.season || 1 });
    const number = field('სერიის ნომერი', { type: 'number', min: 1, max: 999, required: true, value: (last?.number || 0) + 1 });
    const title = field('სერიის სახელი', { maxLength: 80 });
    const link = field('YouTube ან archive.org ბმული', { type: 'url', required: true });
    formSheet([el('p', { className: 'ask' }, f.title), season, number, title, link], [t('დამატება'), async () => {
      await nuboPost('episodes', { film: f.id, season: Number(season.value), number: Number(number.value), title: title.value, link: link.value });
      await show();
    }]);
    link.focus();
  }
  async function episodes() {
    const data = await api(`/api/nubo/film?id=${openSeries}`);
    const f = data.film;
    return [el('button', { type: 'button', className: 'abtn', onclick: () => { openSeries = 0; show().catch((e) => toast(e.message)); } }, `← ${t('უკან')}`),
      el('p', { className: 'section' }, f.title), addButton('სერიის დამატება', () => episodeForm(f, data.episodes)),
      ...(data.episodes.length ? data.episodes.map((e) => row(emoji('▶️'), t('სეზონი {s} · სერია {n}', { s: e.season, n: e.number }), e.title || '',
        () => remove(e.title || t('სერია {n}', { n: e.number }), () => act('episodes/delete', { id: e.id })))) : [none('სერიები ჯერ არ არის დამატებული.')])];
  }
  async function films() {
    if (openSeries) return episodes();
    const data = await api('/api/nubo/films');
    return [el('div', { className: 'adadd' }, addButton('ფილმი', () => filmForm('film')), addButton('სერიალი', () => filmForm('series'))),
      ...(data.films.length ? data.films.map((f) => row(artwork(f, 'adthumb'), `${f.top ? '★ ' : ''}${f.title}`, `${kindName(f)}${filmMeta(f) ? ` · ${filmMeta(f)}` : ''}`,
        () => filmMenu(f))) : [none('ფილმი ჯერ არ არის.')])];
  }

  // ---- მუსიკა ----
  const GENRES = ['ქართული', 'მშვიდი', 'ცოცხალი', 'პოპი', 'როკი', 'ჯაზი', 'კლასიკა', 'ფოლკი', 'ჰიპ-ჰოპი', 'ელექტრო'];
  const genreField = (value) => {
    const input = field('ჟანრი ან განწყობა', { maxLength: 40, value: value || '' });
    input.setAttribute('list', 'genres');
    return [input, el('datalist', { id: 'genres' }, ...GENRES.map((g) => el('option', { value: g })))];
  };
  // ხანგრძლივობას ბრაუზერი თვითონ კითხულობს ფაილიდან.
  const seconds = (file) => new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const probe = new Audio();
    const done = (n) => { URL.revokeObjectURL(url); resolve(Number.isFinite(n) ? Math.round(n) : 0); };
    probe.onloadedmetadata = () => done(probe.duration);
    probe.onerror = () => done(0);
    probe.preload = 'metadata';
    probe.src = url;
  });
  async function sendSongs(files, info, cover) {
    const picture = cover ? await shrink(cover, 800) : null;
    for (const file of files) {
      let title = file.name.replace(/\.[a-z0-9]{2,5}$/i, '').replace(/_+/g, ' ').trim() || t('უსახელო');
      let { artist } = info;
      // „არტისტი - სიმღერა.mp3“ თავისით იყოფა.
      const split = !artist && /^(.+?)\s+[-–—]\s+(.+)$/.exec(title);
      if (split) [, artist, title] = split;
      const job = upJob(file, { label: title, mark: 'music' });
      try {
        const query = new URLSearchParams({ title, artist, album: info.album, genre: info.genre, dur: String(await seconds(file)) });
        const data = await job.send(`/api/nubo/music/tracks?${query}`, file);
        if (data && picture && !data.track.cover) await api(`/api/nubo/music/tracks/cover?id=${data.track.id}`, { method: 'POST', raw: picture });
      } catch (e) { toast(e.message); }
    }
  }
  function songsForm() {
    const files = el('input', { type: 'file', className: 'field', accept: 'audio/*,.mp3,.m4a,.ogg,.flac', multiple: true, required: true, 'aria-label': t('სიმღერის ფაილები') });
    const artist = field('არტისტი', { maxLength: 120 });
    const album = field('ალბომი', { maxLength: 120 });
    const [genre, list] = genreField();
    const cover = el('input', { type: 'file', className: 'field', accept: 'image/*', 'aria-label': t('ყდა (სურათი)') });
    formSheet([el('p', { className: 'ask' }, t('ატვირთე მხოლოდ შენი, ავტორის ნებართვით ან თავისუფალი ლიცენზიის მუსიკა.')),
      el('label', { className: 'filelabel' }, t('სიმღერის ფაილები'), files), artist, album, genre, list,
      el('label', { className: 'filelabel' }, t('ყდა (სურათი)'), cover)], [t('ატვირთვა'), async () => {
      const chosen = [...files.files];
      if (!chosen.length) throw new Error(t('აირჩიე ფაილი'));
      // ფანჯარა იხურება, ატვირთვა კუთხეში გრძელდება.
      sendSongs(chosen, { artist: artist.value.trim(), album: album.value.trim(), genre: genre.value.trim() }, cover.files[0])
        .then(() => { if (alive()) show(); }).catch((e) => toast(e.message));
    }]);
  }
  function songForm(song) {
    const title = field('სიმღერის სახელი', { maxLength: 120, required: true, value: song.title });
    const artist = field('არტისტი', { maxLength: 120, value: song.artist });
    const album = field('ალბომი', { maxLength: 120, value: song.album });
    const [genre, list] = genreField(song.genre);
    formSheet([el('p', { className: 'ask' }, t('რედაქტირება')), title, artist, album, genre, list], [t('შენახვა'), async () => {
      await nuboPost('music/tracks/edit', { id: song.id, title: title.value, artist: artist.value, album: album.value, genre: genre.value });
      await show();
    }]);
  }
  function songMenu(song) {
    const picker = pickImage(async (blob) => { await api(`/api/nubo/music/tracks/cover?id=${song.id}`, { method: 'POST', raw: blob }); await show(); });
    sheet([
      [t('რედაქტირება'), () => songForm(song)],
      [t('ყდის ატვირთვა'), () => picker.click()],
      [t(song.featured ? 'დღის რჩევიდან მოხსნა' : 'დღის რჩევად დაყენება'), run(() => act('music/tracks/edit', { id: song.id, featured: !song.featured }))],
      [t('მოსმენა'), () => { location.hash = `#/nubo/music/t/${song.id}`; }],
      [t('წაშლა'), () => remove(song.title, () => act('music/tracks/delete', { id: song.id })), true],
    ], song.title);
  }
  async function music() {
    const data = await api('/api/nubo/music');
    return [addButton('სიმღერების ატვირთვა', songsForm),
      ...(data.tracks.length ? data.tracks.map((s) => row(s.cover ? el('img', { className: 'adthumb', src: `/api/nubo/music/cover/${s.cover}`, alt: '' }) : emoji('🎵'),
        `${s.featured ? '★ ' : ''}${s.title}`, [s.artist, s.album, s.genre && t(s.genre)].filter(Boolean).join(' · '), () => songMenu(s))) : [none('სიმღერა ჯერ არ არის.')])];
  }

  // ---- კოლექციები ----
  function collectionName(old) {
    const name = field('კოლექციის სახელი', { maxLength: 40, required: true, value: old?.name || '' });
    formSheet([el('p', { className: 'ask' }, t(old ? 'რედაქტირება' : 'ახალი კოლექცია')), name], [t(old ? 'შენახვა' : 'დამატება'), async () => {
      await nuboPost('collections', { id: old?.id, name: name.value });
      await show();
    }]);
    name.focus();
  }
  function collectionFilms(c, all) {
    const picks = all.map((f) => {
      const box = el('input', { type: 'checkbox', checked: c.films.includes(f.id), value: String(f.id) });
      return { box, node: el('label', { className: 'pickrow' }, box, el('span', {}, f.title), el('small', {}, kindName(f))) };
    });
    formSheet([el('p', { className: 'ask' }, c.name), el('div', { className: 'picklist' }, ...(picks.length ? picks.map((p) => p.node) : [none('ფილმი ჯერ არ არის.')]))],
      [t('შენახვა'), async () => {
        await nuboPost('collections', { id: c.id, films: picks.filter((p) => p.box.checked).map((p) => Number(p.box.value)) });
        await show();
      }]);
  }
  async function collections() {
    const data = await api('/api/nubo/films');
    return [addButton('ახალი კოლექცია', () => collectionName()),
      ...(data.collections.length ? data.collections.map((c) => row(emoji('🗂️'), c.name, t('{n} სათაური', { n: c.films.length }), () => sheet([
        [t('ფილმების არჩევა'), () => collectionFilms(c, data.films)],
        [t('სახელის შეცვლა'), () => collectionName(c)],
        [t('წაშლა'), () => remove(c.name, () => act('collections/delete', { id: c.id })), true],
      ], c.name))) : [none('კოლექცია ჯერ არ არის.')])];
  }

  // ---- ჩატის არხები ----
  function channelForm() {
    const mark = field('ემოჯი (მაგ. 🎨)', { maxLength: 8 });
    const name = field('არხის სახელი', { maxLength: 40, required: true });
    const about = field('აღწერა', { maxLength: 120 });
    formSheet([el('p', { className: 'ask' }, t('ახალი არხი')), mark, name, about], [t('დამატება'), async () => {
      await nuboPost('channels', { emoji: mark.value, name: name.value, about: about.value });
      await show();
    }]);
    name.focus();
  }
  async function channels() {
    const data = await api('/api/nubo/channels?group=c');
    return [addButton('ახალი არხი', channelForm),
      ...data.channels.map((c) => row(emoji(c.emoji), t(c.name), t('წევრები ({n})', { n: c.members }), () => sheet([
        [t('არხის გახსნა'), run(() => openChannel(c.id))],
        [t('არხის წაშლა'), () => sheet([[t('დიახ, წაიშალოს'), run(() => act('channels/delete', { id: c.id })), true]], t('„{name}“ წერილებთან ერთად სამუდამოდ წაიშლება.', { name: t(c.name) })), true],
      ], t(c.name))))];
  }

  // ---- ვიდეოები ----
  async function videos() {
    const list = [];
    let before = '';
    for (let page = 0; page < 5; page++) {
      const data = await api(`/api/nubo/videos?before=${before}`);
      list.push(...data.videos);
      if (!data.more) break;
      before = data.videos[data.videos.length - 1].id;
    }
    return list.length ? list.map((v) => row(emoji('🎬'), v.caption || t('ვიდეო'), `@${v.username} · ${when(v.created)}`, () => sheet([
      [t('ნახვა'), () => { location.hash = `#/nubo/video/${v.id}`; }],
      [t('ვიდეოს წაშლა'), () => remove(v.caption || t('ვიდეო'), () => act('videos/delete', { id: v.id })), true],
    ], v.caption || t('ვიდეო')))) : [none('ვიდეო ჯერ არ არის.')];
  }

  // ---- რა ჩანს მომხმარებლებთან ----
  async function shown() {
    const state = await api('/api/nubo/spaces');
    const toggle = (label, on, change) => el('div', { className: 'setting' }, el('span', { className: 'name' }, label), toggleSwitch(on, label, change));
    const save = async (patch) => { Object.assign(nuboConfig, await nuboPost('settings', patch)); };
    return [el('p', { className: 'hint' }, t('ცვლილება ყველა მომხმარებელს მაშინვე ეხება.')),
      el('div', { className: 'settings' }, ...NUBO_SPACES.map(([key, mark, label]) => toggle(`${mark} ${t(label)}`, !state.hidden.includes(key), (on) => save({ space: key, shown: on })))),
      el('div', { className: 'settings' }, toggle(t('ვიდეოს ატვირთვა ყველას შეუძლია'), state.uploads, (on) => save({ uploads: on })))];
  }

  async function show() {
    const tab = nuboTab;
    tabs.forEach((b, i) => { const on = TABS[i][0] === tab; b.className = on ? 'on' : ''; b.setAttribute('aria-pressed', String(on)); });
    const nodes = await { films, music, collections, channels, videos, shown }[tab]();
    if (alive() && tab === nuboTab) content.replaceChildren(...nodes);
  }
  await show();
}
