'use strict';
// ---- Nubo-ს საკუთარი სივრცეები: ვიდეო, ფილმები, მუსიკა, უცხო ენები, საერთო ჩატი, თამაშები ----
const NUBO_SPACES = [['video', '🎬', 'ვიდეოები'], ['cinema', '🍿', 'ფილმები'], ['music', '🎵', 'მუსიკა'], ['lang', '🌍', 'უცხო ენები'], ['lounge', '💬', 'საერთო ჩატი'], ['games', '🎲', 'თამაშები']];
const nuboPost = (path, body) => api(`/api/nubo/${path}`, { method: 'POST', body });
const nuboRun = (fn) => async () => { try { await fn(); } catch (e) { toast(e.message); } };
const openChannel = async (channelId) => {
  const { id } = await nuboPost('channels/open', { id: channelId });
  location.hash = `#/group/${id}`;
};

// ---- სივრცეების თავზე მოძრავი კვადრატები ----
// რა ჩანს, ადმინი წყვეტს; ბოლო პასუხს ვიმახსოვრებთ, რომ ზოლი არ აციმციმდეს.
let nuboConfig = { hidden: [], uploads: false, unread: 0, admin: false };
function nuboStrip() {
  const tile = ([key, mark, label], copy) => el('a', { className: `nubotile n-${key}`, href: `#/nubo/${key}`, ...(copy ? { 'aria-hidden': 'true', tabIndex: -1 } : {}) },
    el('b', { className: 'nbmark' }, 'Nubo'), el('i', { 'aria-hidden': 'true' }, mark), el('span', {}, t(label)),
    key === 'lounge' && nuboConfig.unread ? el('em', { className: 'count' }, nuboConfig.unread > 99 ? '99+' : String(nuboConfig.unread)) : null);
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const row = el('div', { className: 'nubostrip', role: 'group', 'aria-label': 'Nubo' });
  let shown = [];
  function fill() {
    shown = NUBO_SPACES.filter(([key]) => nuboConfig.admin || !nuboConfig.hidden.includes(key));
    // მარყუჟისთვის სია სამჯერ მეორდება (ორი კვადრატი ისედაც ეტევა).
    row.replaceChildren(...(still || shown.length < 3 ? [0] : [0, 1, 2]).flatMap((n) => shown.map((s) => tile(s, n > 0))));
    row.hidden = !shown.length;
  }
  fill();
  api('/api/nubo/spaces').then((next) => {
    if (JSON.stringify(next) === JSON.stringify(nuboConfig)) return;
    nuboConfig = next;
    fill();
  }).catch(() => {});
  if (still) return row;
  let at = 0;
  let last = 0;
  let rest = 0; // ხელით გადაადგილების მერე ცოტა ხანს ისვენებს
  let seen = false;
  const hold = () => (rest = performance.now() + 3000);
  for (const name of ['pointerdown', 'touchstart', 'touchmove', 'wheel', 'focusin']) row.addEventListener(name, hold, { passive: true });
  const step = (now) => {
    if (row.isConnected) seen = true;
    else if (seen) return; // ეკრანი დაიხურა
    const loop = row.children.length > shown.length ? row.children[shown.length].offsetLeft - row.children[0].offsetLeft : 0;
    if (now < rest || !last) at = row.scrollLeft;
    else if (loop) {
      at += Math.min(64, now - last) * 0.025;
      if (at >= loop) at -= loop;
      row.scrollLeft = at;
    }
    last = now;
    requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
  return row;
}

async function nuboScreen(id, section, arg) {
  // ადმინის დამალული სივრცე ბმულითაც აღარ იხსნება.
  const key = { film: 'cinema', collection: 'cinema' }[section] || section;
  if (nuboConfig.hidden.includes(key) && !nuboConfig.admin) { location.hash = '#/spaces'; return; }
  if (section === 'video') return videoScreen(id, Number(arg) || null);
  if (section === 'cinema') return cinemaScreen(id);
  if (section === 'film') return filmScreen(id, Number(arg));
  if (section === 'collection') return collectionScreen(id, Number(arg));
  if (section === 'lounge') return loungeScreen(id);
  if (section === 'games') return gamesScreen();
  return arg ? topicScreen(id, arg) : langScreen(id);
}

// ---- თამაშები: ნარდი იხსნება, დანარჩენი მალე ----
const BOARD_GAMES = [
  ['♟️', 'ჭადრაკი'], ['⚫', 'შაში'], ['🎲', 'ნარდი'], ['⚅', 'დომინო'], ['❌', 'იქს-ნოლი'], ['🔴', 'ოთხი ზედიზედ'],
  ['⚪', 'გო'], ['🟢', 'რევერსი'], ['⭕', 'ხუთი ზედიზედ'], ['🎯', 'ლუდო'], ['🚢', 'ზღვის ბრძოლა'], ['🐍', 'კიბეები და გველები'],
  ['🕳️', 'მანკალა'], ['🀄', 'მაჯონგი'], ['🃏', 'ჯოკერი'], ['♠️', 'ბურა'], ['🔤', 'სიტყვების თამაში'], ['🕵️', 'მაფია'],
  ['❓', 'ვიქტორინა'], ['🎨', 'დახატე და გამოიცანი'], ['🏯', 'შოგი'], ['🐘', 'სიანცი'], ['🔢', 'სუდოკუ დუელი'], ['🧠', 'მეხსიერების ბარათები'],
];
function gamesScreen() {
  app.replaceChildren(subhead('#/spaces', t('თამაშები')), el('div', { className: 'scroll' },
    el('p', { className: 'hint' }, t('სამაგიდო თამაშები მეგობრებთან — სათითაოდ დაემატება.')),
    el('a', { className: 'gamehero', href: '#/nardi' }, el('i', { 'aria-hidden': 'true' }, '🎲'),
      el('span', {}, el('b', {}, t('ნარდი')), el('small', {}, t('მეგობართან, კომპიუტერთან ან ერთ ტელეფონზე'))), el('em', {}, t('თამაში'))),
    el('div', { className: 'games' }, ...BOARD_GAMES.filter(([, name]) => name !== 'ნარდი').map(([mark, name]) => el('div', { className: 'game', 'aria-disabled': 'true' },
      el('i', { 'aria-hidden': 'true' }, mark), el('b', {}, t(name)), el('span', { className: 'soon' }, t('მალე დაემატება')))))), nav('spaces'));
  view = {};
}

// ---- საერთო ჩატი ----
async function loungeScreen(id) {
  const list = el('div', { className: 'channels' });
  const head = subhead('#/spaces', t('საერთო ჩატი'));
  app.replaceChildren(head, el('div', { className: 'scroll' }, list), nav('spaces'));
  let admin = false;
  const remove = (c) => sheet([[t('არხის წაშლა'), nuboRun(async () => { await nuboPost('channels/delete', { id: c.id }); await load(); }), true]],
    t('„{name}“ წერილებთან ერთად სამუდამოდ წაიშლება.', { name: t(c.name) }));
  const add = () => {
    const emoji = el('input', { className: 'field', placeholder: t('ემოჯი (მაგ. 🎨)'), 'aria-label': t('ემოჯი (მაგ. 🎨)'), maxLength: 8 });
    const name = el('input', { className: 'field', placeholder: t('არხის სახელი'), 'aria-label': t('არხის სახელი'), maxLength: 40, required: true });
    const about = el('input', { className: 'field', placeholder: t('აღწერა'), 'aria-label': t('აღწერა'), maxLength: 120 });
    formSheet([el('p', { className: 'ask' }, t('ახალი არხი')), emoji, name, about], [t('დამატება'), async () => {
      await nuboPost('channels', { emoji: emoji.value, name: name.value, about: about.value });
      await load();
    }]);
    name.focus();
  };
  const preview = (m) => (!m ? null : `${m.name}: ${m.kind === 'text' ? m.body : quoteText({ kind: m.kind === 'deleted' ? 'deleted' : m.kind, body: t('ფაილი') })}`);
  async function load() {
    const data = await api('/api/nubo/channels?group=c');
    if (id !== renderId) return;
    if (data.admin && !admin) head.append(el('button', { type: 'button', className: 'tool accent', 'aria-label': t('ახალი არხი'), onclick: add }, icon('plus')));
    admin = data.admin;
    list.replaceChildren(...data.channels.map((c) => {
      const row = el('button', { type: 'button', className: `channel${c.unread ? ' unread' : ''}`, onclick: nuboRun(() => openChannel(c.id)) },
        el('i', { 'aria-hidden': 'true' }, c.emoji),
        el('span', { className: 'mid' }, el('b', {}, t(c.name)), el('small', {}, preview(c.last) || (c.about ? t(c.about) : ''))),
        el('span', { className: 'side' }, el('small', {}, c.last ? when(c.last.created) : t('წევრები ({n})', { n: c.members })),
          c.unread ? el('span', { className: 'badge' }, c.unread > 99 ? '99+' : String(c.unread)) : null));
      if (admin) hold(row, () => remove(c));
      return row;
    }));
  }
  view = { onMessage: load, onGroup: load, refresh: load };
  await load();
}

// ---- კინო: ფილმები და სერიალები (შიგთავსს მხოლოდ ადმინი მართავს) ----
const filmImage = (name) => (name ? `/api/nubo/poster/${name}` : null);
const filmThumb = (f) => (f.source === 'youtube' ? `https://i.ytimg.com/vi/${f.ref}/hqdefault.jpg` : f.source === 'archive' ? `https://archive.org/services/img/${f.ref}` : null);
// ბარათს ვერტიკალური პოსტერი სჭირდება, სლაიდერს და ფილმის გვერდს — განიერი კადრი.
const poster = (f) => filmImage(f.poster) || filmThumb(f) || filmImage(f.wide);
const backdrop = (f) => filmImage(f.wide) || filmThumb(f) || filmImage(f.poster);
const artwork = (f, className, src = poster(f)) => el('span', { className }, el('i', { 'aria-hidden': 'true' }, f.kind === 'series' ? '📺' : '🎬'),
  src ? el('img', { src, alt: '', loading: 'lazy', referrerPolicy: 'no-referrer', onerror: (e) => e.target.remove() }) : null);
const filmHref = (f) => `#/nubo/film/${f.id}`;
const kindName = (f) => t(f.kind === 'series' ? 'სერიალი' : 'ფილმი');
const runtime = (m) => (!m ? null : m < 60 ? t('{m} წთ', { m }) : t('{h} სთ {m} წთ', { h: Math.floor(m / 60), m: m % 60 }));
const filmLength = (f) => (f.kind === 'series' ? t('{n} სერია', { n: f.episodes }) : runtime(f.minutes));
const filmMeta = (f) => [f.year, f.genre, filmLength(f)].filter(Boolean).join(' · ');
const episodeName = (e) => t('სეზონი {s} · სერია {n}', { s: e.season, n: e.number });
const filmCard = (f, sub) => el('a', { className: 'film', href: filmHref(f) },
  artwork(f, 'fposter'), el('b', {}, f.title), el('small', {}, sub || [f.year, f.genre || kindName(f)].filter(Boolean).join(' · ')));
// ბოლოს ნანახი: განიერი ბარათი „დაკვრის“ ნიშნით.
const wideCard = (f, sub) => el('a', { className: 'film wide', href: filmHref(f) },
  el('span', { className: 'widepic' }, artwork(f, 'fposter', backdrop(f)), el('span', { className: 'playdot', 'aria-hidden': 'true' }, '▶')),
  el('b', {}, f.title), el('small', {}, sub || kindName(f)));
const rankCard = (f, i) => el('a', { className: 'ranked', href: filmHref(f), 'aria-label': `${i + 1}. ${f.title}` },
  el('span', { className: 'num', 'aria-hidden': 'true' }, String(i + 1)), artwork(f, 'fposter'));
const cineRow = (title, cards, action) => el('section', { className: 'cinerow' },
  el('div', { className: 'cinehead' }, el('h2', {}, title), action || null), el('div', { className: 'reel' }, ...cards));
const shuffled = (list) => {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [out[i], out[j]] = [out[j], out[i]]; }
  return out;
};
let autoplayFilm = 0; // სლაიდერის „ყურება“ ფილმს პირდაპირ უშვებს
// ზედა დიდი სლაიდერი: თავისით ცვლის, თითითაც გადაიწევა.
function hero(films) {
  const track = el('div', { className: 'heroreel' }, ...films.map((f) => el('div', { className: 'slide' },
    el('a', { className: 'slideart', href: filmHref(f), tabIndex: -1, 'aria-hidden': 'true' }, artwork(f, 'back', backdrop(f)), el('span', { className: 'shadefx' })),
    el('div', { className: 'slidetext' }, el('em', {}, `${f.top ? '★ ' : ''}${kindName(f)}`), el('b', {}, f.title),
      filmMeta(f) ? el('small', {}, filmMeta(f)) : null,
      el('span', { className: 'slidebtns' },
        el('a', { className: 'playpill', href: filmHref(f), onclick: () => { autoplayFilm = f.id; } }, `▶ ${t('ყურება')}`),
        el('a', { className: 'morepill', href: filmHref(f) }, t('აღწერა')))))));
  const dots = films.map((f, i) => el('button', { type: 'button', 'aria-label': f.title, onclick: () => go(i) }));
  let at = 0;
  let rest = 0;
  const go = (i) => { rest = Date.now() + 8000; track.scrollTo({ left: i * track.clientWidth, behavior: 'smooth' }); };
  const mark = () => {
    at = Math.round(track.scrollLeft / (track.clientWidth || 1));
    dots.forEach((d, i) => d.classList.toggle('on', i === at));
  };
  track.addEventListener('scroll', mark, { passive: true });
  track.addEventListener('pointerdown', () => { rest = Date.now() + 8000; });
  mark();
  let seen = false;
  const timer = setInterval(() => {
    if (track.isConnected) seen = true;
    else if (seen) return clearInterval(timer);
    if (films.length < 2 || Date.now() < rest || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    track.scrollTo({ left: ((at + 1) % films.length) * track.clientWidth, behavior: 'smooth' });
  }, 5000);
  return el('div', { className: 'hero-slider' }, track, films.length > 1 ? el('div', { className: 'herodots' }, ...dots) : null);
}
const manageLink = () => el('a', { className: 'tool accent', href: '#/admin', onclick: () => { adminTab = 'nubo'; }, 'aria-label': t('კონტენტის მართვა'), title: t('კონტენტის მართვა') }, icon('plus'));
function cinemaShell(title, to, tools, ...nodes) {
  app.replaceChildren(el('div', { className: 'subhead cinehdr' }, back(to), el('h1', {}, title), ...tools.filter(Boolean)),
    el('div', { className: 'scroll cinema' }, ...nodes), nav('spaces'));
}

async function cinemaScreen(id) {
  // არჩეული ფილტრი განახლებისასაც რჩება.
  const pick = { genre: '', kind: '', text: '', search: false };
  async function load() {
    const data = await api('/api/nubo/films');
    if (id !== renderId) return;
    const { films, episodes, recent, collections, admin } = data;
    const byId = new Map(films.map((f) => [f.id, f]));
    const movies = films.filter((f) => f.kind !== 'series');
    const series = films.filter((f) => f.kind === 'series');
    const top = films.filter((f) => f.top);
    const seen = recent.filter((w) => byId.has(w.film));
    const genres = [...new Set(films.map((f) => f.genre).filter(Boolean))];
    if (!genres.includes(pick.genre)) pick.genre = '';

    const slider = films.length ? hero([...top].sort((a, b) => b.top - a.top).concat(top.length ? [] : films).slice(0, 8)) : null;
    const found = el('div', { className: 'films' });
    const home = el('div', {});
    const chips = el('div', { className: 'genres', role: 'group', 'aria-label': t('ჟანრი') });
    const input = el('input', { type: 'search', placeholder: t('ფილმის ძებნა'), 'aria-label': t('ფილმის ძებნა'), value: pick.text, maxLength: 60, oninput: () => { pick.text = input.value; draw(); } });
    const search = searchbox(input);
    const chip = (label, on, fn) => el('button', { type: 'button', className: on ? 'on' : '', 'aria-pressed': String(on), onclick: fn }, label);
    const choose = (genre, kind = '') => { pick.genre = genre; pick.kind = kind; draw(); };
    const all = (kind) => el('button', { type: 'button', onclick: () => { choose('', kind); chips.scrollIntoView({ block: 'start', behavior: 'smooth' }); } }, t('ყველა'));

    const random = el('div', { className: 'reel' });
    const roll = () => random.replaceChildren(...shuffled(films).slice(0, 10).map((f) => filmCard(f)));
    roll();
    home.append(...[
      top.length ? cineRow(t('ტოპ 10'), [...top].sort((a, b) => a.top - b.top).slice(0, 10).map(rankCard)) : null,
      movies.length ? cineRow(t('ახალი ფილმები'), movies.slice(0, 14).map((f) => filmCard(f)), all('film')) : null,
      seen.length ? cineRow(t('ბოლოს ნანახი'), seen.map((w) => wideCard(byId.get(w.film), w.season ? episodeName(w) : null)),
        el('button', { type: 'button', onclick: () => sheet([[t('ისტორიის გასუფთავება'), nuboRun(async () => { await nuboPost('watched/clear', {}); await load(); }), true]]) }, t('გასუფთავება'))) : null,
      series.length ? cineRow(t('ახალი სერიალები'), series.slice(0, 14).map((f) => filmCard(f)), all('series')) : null,
      episodes.length ? cineRow(t('ახალი ეპიზოდები'), episodes.filter((e) => byId.has(e.film)).map((e) => filmCard(byId.get(e.film), episodeName(e)))) : null,
      collections.some((c) => c.films.length) ? cineRow(t('კოლექციები'), collections.filter((c) => c.films.length).map((c) => el('a', { className: 'collection', href: `#/nubo/collection/${c.id}` },
        el('span', { className: 'stack3' }, ...c.films.slice(0, 3).map((f) => artwork(byId.get(f) || {}, 'fposter'))),
        el('b', {}, c.name), el('small', {}, t('{n} სათაური', { n: c.films.length }))))) : null,
      el('section', { className: 'cinerow' }, el('div', { className: 'cinehead' }, el('h2', {}, t('შემთხვევითი')),
        el('button', { type: 'button', onclick: roll }, `🎲 ${t('აურიე')}`)), random),
    ].filter(Boolean));

    // ჟანრის ან ძებნის დროს რიგების ნაცვლად ნაპოვნი ფილმების ბადე ჩანს.
    function draw() {
      const text = pick.search ? pick.text.trim().toLowerCase() : '';
      const filtering = Boolean(text || pick.genre || pick.kind);
      chips.replaceChildren(chip(t('ყველა'), !pick.genre && !pick.kind, () => choose('')),
        ...genres.map((g) => chip(g, g === pick.genre, () => choose(g))));
      search.hidden = !pick.search;
      if (slider) slider.hidden = Boolean(text);
      home.hidden = filtering;
      found.hidden = !filtering;
      if (!filtering) return;
      const list = films.filter((f) => (!pick.genre || f.genre === pick.genre) && (!pick.kind || (f.kind === 'series' ? 'series' : 'film') === pick.kind)
        && (!text || f.title.toLowerCase().includes(text)));
      found.replaceChildren(...(list.length ? list.map((f) => filmCard(f)) : [el('p', { className: 'hint' }, t('ვერაფერი მოიძებნა'))]));
    }
    draw();
    const lens = !films.length ? null : el('button', { type: 'button', className: 'findfilm', 'aria-label': t('ძებნა'), 'aria-expanded': String(pick.search),
      onclick: () => {
        pick.search = !pick.search;
        lens.setAttribute('aria-expanded', String(pick.search));
        draw();
        if (pick.search) { input.closest('.scroll').scrollTo({ top: 0 }); input.focus(); }
      } }, icon('search'));
    cinemaShell(t('კინო'), '#/spaces', [lens, admin ? manageLink() : null],
      ...(films.length ? [search, slider, chips, home, found] : [el('p', { className: 'hint' }, t('ფილმი ჯერ არ არის.'))]));
  }
  view = { refresh: load };
  await load();
}

async function collectionScreen(id, collectionId) {
  const data = await api('/api/nubo/films');
  if (id !== renderId) return;
  const found = data.collections.find((c) => c.id === collectionId);
  if (!found) { location.hash = '#/nubo/cinema'; return; }
  const byId = new Map(data.films.map((f) => [f.id, f]));
  cinemaShell(found.name, '#/nubo/cinema', [data.admin ? manageLink() : null],
    el('div', { className: 'films' }, ...found.films.map((f) => byId.get(f)).filter(Boolean).map((f) => filmCard(f))));
}

async function filmScreen(id, filmId) {
  let data;
  let catalog;
  try {
    [data, catalog] = await Promise.all([api(`/api/nubo/film?id=${filmId}`), api('/api/nubo/films')]);
  } catch (e) { toast(e.message); location.hash = '#/nubo/cinema'; return; }
  if (id !== renderId) return;
  const { film, episodes } = data;
  const series = film.kind === 'series';
  const stage = el('div', { className: 'stage' });
  let current = episodes.find((e) => e.id === data.watched) || episodes[0] || null;
  // ფლეიერი მხოლოდ „ყურებაზე“ დაჭერის მერე ჩნდება.
  const play = (episode) => {
    const what = series ? episode : film;
    if (!what) return;
    if (series) current = episode;
    const src = what.source === 'youtube' ? `https://www.youtube-nocookie.com/embed/${what.ref}?playsinline=1&rel=0&autoplay=1` : `https://archive.org/embed/${what.ref}`;
    // YouTube-ს სჭირდება Referer (მხოლოდ დომენი), თორემ ვიდეოს არ აჩვენებს.
    stage.replaceChildren(el('div', { className: 'player' }, el('iframe', { title: film.title, allow: 'autoplay; fullscreen; encrypted-media; picture-in-picture', allowFullscreen: true,
      referrerPolicy: 'strict-origin-when-cross-origin', src })));
    stage.closest('.scroll')?.scrollTo({ top: 0, behavior: 'smooth' });
    nuboPost('watched', { film: film.id, episode: series ? episode.id : 0 }).catch(() => {});
    mark();
  };
  // განიერი კადრი თუ არ არის და მხოლოდ პოსტერია, ფონი იბინდება და პოსტერი შუაში დგება.
  const wide = filmImage(film.wide) || filmThumb(film);
  stage.replaceChildren(wide ? el('div', { className: 'billboard sharp' }, artwork(film, 'back', wide), el('span', { className: 'shadefx' }))
    : el('div', { className: 'billboard' }, artwork(film, 'back'), el('span', { className: 'shadefx' }), artwork(film, 'fposter')));

  const list = el('div', { className: 'eplist' });
  const seasons = [...new Set(episodes.map((e) => e.season))];
  let season = current?.season || seasons[0];
  const chips = el('div', { className: 'seasons', role: 'group' });
  function mark() {
    chips.replaceChildren(...(seasons.length > 1 ? seasons.map((s) => el('button', { type: 'button', className: s === season ? 'on' : '', 'aria-pressed': String(s === season),
      onclick: () => { season = s; mark(); } }, t('სეზონი {s}', { s }))) : []));
    list.replaceChildren(...episodes.filter((e) => e.season === season).map((e) => el('button', { type: 'button', className: e.id === current?.id ? 'episode on' : 'episode', onclick: () => play(e) },
      el('i', { 'aria-hidden': 'true' }, '▶'), el('span', {}, el('b', {}, t('სერია {n}', { n: e.number })), el('small', {}, e.title || episodeName(e))))));
  }
  mark();
  const talk = nuboConfig.hidden.includes('lounge') && !data.admin ? null : el('button', { type: 'button', className: 'talk', onclick: nuboRun(async () => {
    const { channels } = await api('/api/nubo/channels?group=c');
    const room = channels.find((c) => c.key === 'c:film') || channels[0];
    if (room) await openChannel(room.id);
  }) }, t('განხილვა ჩატში'));
  // მსგავსი: ჯერ იმავე ჟანრის, მერე იმავე სახის ფილმები.
  const closeness = (f) => (film.genre && f.genre === film.genre ? 2 : 0) + (f.kind === film.kind ? 1 : 0);
  const similar = catalog.films.filter((f) => f.id !== film.id).sort((a, b) => closeness(b) - closeness(a)).slice(0, 10);
  const facts = [kindName(film), film.year, film.genre, filmLength({ ...film, episodes: episodes.length }), film.age].filter(Boolean);
  cinemaShell(film.title, '#/nubo/cinema', [data.admin ? manageLink() : null], stage,
    el('div', { className: 'filminfo' }, el('h2', {}, film.title), el('p', { className: 'facts' }, ...facts.map((x) => el('span', {}, String(x)))),
      series && !episodes.length ? el('p', {}, t('სერიები ჯერ არ არის დამატებული.')) : el('button', { type: 'button', className: 'watch', onclick: () => play(current) },
        `▶ ${t('ყურება')}${series && current ? ` · ${episodeName(current)}` : ''}`),
      series && !episodes.length ? null : el('button', { type: 'button', className: 'talk', onclick: () => Watch.start(film.id, series ? current.id : 0) }, t('👥 ერთად ყურება')),
      film.about ? el('p', {}, film.about) : null, series && episodes.length ? chips : null, series ? list : null, talk),
    similar.length ? cineRow(t('მსგავსი ფილმები'), similar.map((f) => filmCard(f))) : null);
  if (autoplayFilm === film.id) { autoplayFilm = 0; play(current); }
}

// ---- უცხო ენები ----
const LANGUAGE_NAMES = { en: ['🇬🇧', 'ინგლისური', 'en-GB'], de: ['🇩🇪', 'გერმანული', 'de-DE'], ru: ['🇷🇺', 'რუსული', 'ru-RU'], ka: ['🇬🇪', 'ქართული', 'ka-GE'] };
const LATIN = { ა: 'a', ბ: 'b', გ: 'g', დ: 'd', ე: 'e', ვ: 'v', ზ: 'z', თ: 't', ი: 'i', კ: 'k’', ლ: 'l', მ: 'm', ნ: 'n', ო: 'o', პ: 'p’', ჟ: 'zh', რ: 'r', ს: 's', ტ: 't’', უ: 'u',
  ფ: 'p', ქ: 'k', ღ: 'gh', ყ: 'q’', შ: 'sh', ჩ: 'ch', ც: 'ts', ძ: 'dz', წ: 'ts’', ჭ: 'ch’', ხ: 'kh', ჯ: 'j', ჰ: 'h' };
// რომელ ენას ვსწავლობ: საიტის ენის გარდა ნებისმიერი.
const learnable = () => Object.keys(LANGUAGE_NAMES).filter((k) => k !== lang);
function learning() {
  let saved = null;
  try { saved = localStorage.getItem('nubo-learn'); } catch { /* კერძო რეჟიმი */ }
  return learnable().includes(saved) ? saved : learnable()[0];
}
// წასაკითხი: ქართულ ინტერფეისზე ქართული ასოებით; ქართულის სწავლისას ლათინურით.
const reading = (w, to) => (to === 'ka' ? [...w.ka].map((c) => LATIN[c] ?? c).join('') : lang === 'ka' ? w.say[to] : '');
const learnedWords = async (to) => new Set((await api(`/api/nubo/learned?lang=${to}`)).words);
const markWord = (to, word, on) => nuboPost('learned', { lang: to, word, on });

async function langScreen(id) {
  const chips = el('div', { className: 'kindbar', role: 'group', 'aria-label': t('რომელ ენას სწავლობ?') });
  const grid = el('div', { className: 'topics' });
  const practice = el('button', { type: 'button', className: 'gradient', onclick: nuboRun(async () => {
    const { channels } = await api('/api/nubo/channels?group=l');
    const room = channels.find((c) => c.key === `l:${learning()}`);
    if (room) await openChannel(room.id);
  }) }, t('სავარჯიშო ჩატი'));
  app.replaceChildren(subhead('#/spaces', t('უცხო ენები')), chips, el('div', { className: 'scroll' }, grid, el('div', { className: 'spacejoin' }, practice)), nav('spaces'));
  let seq = 0;
  async function load() {
    const n = ++seq;
    const to = learning();
    chips.replaceChildren(...learnable().map((k) => el('button', { type: 'button', 'aria-pressed': String(k === to), onclick: () => {
      try { localStorage.setItem('nubo-learn', k); } catch { /* კერძო რეჟიმი */ }
      load().catch((e) => toast(e.message));
    } }, `${LANGUAGE_NAMES[k][0]} ${t(LANGUAGE_NAMES[k][1])}`)));
    const known = await learnedWords(to);
    if (id !== renderId || n !== seq) return;
    grid.replaceChildren(...NUBO_LESSONS.map((l) => {
      const done = l.words.filter((w) => known.has(w.id)).length;
      const bar = el('i');
      bar.style.width = `${(done / l.words.length) * 100}%`;
      return el('a', { className: 'topic', href: `#/nubo/lang/${l.key}` }, el('span', { 'aria-hidden': 'true' }, l.emoji), el('b', {}, t(l.title)),
        el('small', {}, `${done}/${l.words.length}`), el('em', {}, bar));
    }));
  }
  await load();
}

async function topicScreen(id, key) {
  const lesson = NUBO_LESSONS.find((l) => l.key === key);
  if (!lesson) { location.hash = '#/nubo/lang'; return; }
  const to = learning();
  const known = await learnedWords(to);
  if (id !== renderId) return;
  const box = el('div', { className: 'scroll' });
  app.replaceChildren(subhead('#/nubo/lang', `${lesson.emoji} ${t(lesson.title)}`), box, nav('spaces'));
  // ხმა: ბრაუზერში არის, Android აპის WebView-ში — არა.
  const speak = window.speechSynthesis && ((text) => {
    const u = new SpeechSynthesisUtterance(text.replace('…', ''));
    u.lang = LANGUAGE_NAMES[to][2];
    u.rate = 0.85;
    speechSynthesis.cancel();
    speechSynthesis.speak(u);
  });
  const meaning = (w) => w[lang];
  const card = (w) => {
    const check = el('button', { type: 'button', className: 'check', 'aria-label': t('ვისწავლე'), 'aria-pressed': String(known.has(w.id)), onclick: nuboRun(async () => {
      const on = !known.has(w.id);
      await markWord(to, w.id, on);
      if (on) known.add(w.id); else known.delete(w.id);
      check.setAttribute('aria-pressed', String(on));
    }) }, '✓');
    const say = reading(w, to);
    return el('div', { className: 'word' }, el('div', {}, el('b', { lang: to }, w[to]), say ? el('em', {}, `[${say}]`) : null, el('small', {}, meaning(w))),
      speak ? el('button', { type: 'button', className: 'say', 'aria-label': t('მოსმენა'), onclick: () => speak(w[to]) }, '🔊') : null, check);
  };
  const list = () => box.replaceChildren(el('div', { className: 'words' }, ...lesson.words.map(card)),
    el('div', { className: 'spacejoin' }, el('button', { type: 'button', className: 'gradient', onclick: quiz }, t('ტესტი'))));

  const mix = (a) => a.map((x) => [Math.random(), x]).sort((p, q) => p[0] - q[0]).map((p) => p[1]);
  function quiz() {
    const questions = mix(lesson.words).slice(0, 8);
    let n = 0;
    let right = 0;
    const ask = () => {
      if (n >= questions.length) {
        box.replaceChildren(el('div', { className: 'quizend' }, el('span', { 'aria-hidden': 'true' }, right === questions.length ? '🏆' : '👏'),
          el('h2', {}, t('სწორი პასუხი: {n} / {m}', { n: right, m: questions.length })),
          el('button', { type: 'button', className: 'gradient', onclick: quiz }, t('თავიდან ცდა')),
          el('button', { type: 'button', className: 'spacelink', onclick: list }, t('სიტყვებზე დაბრუნება'))));
        return;
      }
      const w = questions[n];
      const options = mix([w, ...mix(lesson.words.filter((x) => x !== w)).slice(0, 3)]);
      let answered = false;
      const buttons = options.map((o) => el('button', { type: 'button', onclick: () => {
        if (answered) return;
        answered = true;
        buttons[options.indexOf(w)].classList.add('right');
        if (o === w) {
          right++;
          if (!known.has(w.id)) { known.add(w.id); markWord(to, w.id, true).catch(() => {}); }
        } else buttons[options.indexOf(o)].classList.add('wrong');
        setTimeout(() => { if (id !== renderId) return; n++; ask(); }, o === w ? 600 : 1500);
      } }, meaning(o)));
      box.replaceChildren(el('div', { className: 'quiz' }, el('small', {}, `${n + 1} / ${questions.length}`), el('h2', { lang: to }, w[to]), ...buttons));
      box.scrollTop = 0;
    };
    ask();
  }
  view = { leave: () => window.speechSynthesis?.cancel() };
  list();
}

// ---- ვიდეოები ----
let nuboSound = false; // ხმა ერთხელ ჩართული რჩება
async function videoScreen(id, only) {
  const feed = el('div', { className: 'feed' });
  const picker = el('input', { type: 'file', accept: 'video/mp4,video/webm,video/*', hidden: true, onchange: () => {
    const f = picker.files[0];
    picker.value = '';
    if (f) publish(f);
  } });
  const add = el('button', { type: 'button', className: 'tool accent', hidden: true, 'aria-label': t('ვიდეოს ატვირთვა'), onclick: () => picker.click() }, icon('plus'));
  app.replaceChildren(el('div', { className: 'videoview' }, feed,
    el('div', { className: 'videobar' }, back(only ? '#/nubo/video' : '#/spaces'), el('b', {}, t('ვიდეოები')), add), picker));
  let admin = false;
  let more = false;
  let loading = false;
  let oldest = 0;
  const posts = new Set();
  const watcher = new IntersectionObserver((entries) => {
    for (const e of entries) {
      const video = e.target.querySelector('video');
      if (e.intersectionRatio >= 0.6) {
        video.muted = !nuboSound;
        video.play().catch(() => { video.muted = true; video.play().catch(() => {}); });
        if (more && !loading && !e.target.nextElementSibling?.nextElementSibling) load().catch((err) => toast(err.message));
      } else video.pause();
    }
  }, { root: feed, threshold: [0, 0.6] });
  view = { leave: () => { watcher.disconnect(); for (const v of feed.querySelectorAll('video')) { v.pause(); v.removeAttribute('src'); v.load(); } } };

  function publish(f) {
    if (f.size > 40 * 1024 * 1024) return toast(t('ვიდეო 40 MB-ზე დიდია'));
    const caption = el('textarea', { className: 'field', rows: 3, placeholder: t('აღწერა'), 'aria-label': t('აღწერა'), maxLength: 300 });
    const progress = el('p', { className: 'hint' }, `${f.name} · ${sizeLabel(f.size)}`);
    formSheet([el('p', { className: 'ask' }, t('ვიდეოს ყველა Nubo-ს მომხმარებელი ნახავს. ატვირთე მხოლოდ შენი ვიდეო.')), caption, progress], [t('გამოქვეყნება'), async () => {
      // ფანჯარა იხურება, ატვირთვა ქოვერზე გრძელდება.
      upJob(f, { label: t('ვიდეო'), go: '#/nubo/video' }).send(`/api/nubo/videos?caption=${encodeURIComponent(caption.value)}`, f).then((data) => {
        if (!data) return;
        toast(t('ვიდეო გამოქვეყნდა'));
        // მხოლოდ მაშინ ვაახლებთ, თუ ისევ ვიდეოებში ხარ; ერთი ვიდეოს გვერდიდან ფიდზე ვბრუნდებით.
        if (!location.hash.startsWith('#/nubo/video') || document.querySelector('.shade')) return;
        if (only) location.hash = '#/nubo/video'; else render();
      }).catch(() => {});
    }]);
  }

  function commentsSheet(v, counter) {
    const list = el('div', { className: 'comments' });
    const input = el('input', { placeholder: t('კომენტარი'), 'aria-label': t('კომენტარი'), maxLength: 500, autocomplete: 'off' });
    const shade = el('div', { className: 'shade', onclick: (e) => { if (e.target === shade) shade.remove(); } });
    const fill = async () => {
      const { comments } = await api(`/api/nubo/videos/comments?id=${v.id}`);
      counter.textContent = String(comments.length);
      list.replaceChildren(...(comments.length ? comments.map((c) => el('div', { className: 'comment' }, profileLink(c.user_id, avatar({ id: c.user_id, name: c.name, avatar: c.avatar })),
        el('div', {}, el('b', {}, c.name), el('p', {}, c.body)),
        c.user_id === me.id || v.user_id === me.id || admin ? el('button', { type: 'button', 'aria-label': t('წაშლა'), onclick: nuboRun(async () => {
          await nuboPost('videos/comment/delete', { id: c.id });
          await fill();
        }) }, icon('close')) : null)) : [el('p', { className: 'hint' }, t('ჯერ კომენტარი არ არის.'))]));
    };
    const form = el('form', { className: 'commentform', onsubmit: async (e) => {
      e.preventDefault();
      const body = input.value.trim();
      if (!body) return;
      try {
        await nuboPost('videos/comment', { id: v.id, body });
        input.value = '';
        await fill();
        list.scrollTop = list.scrollHeight;
      } catch (err) { toast(err.message); }
    } }, input, el('button', { type: 'submit', className: 'round', 'aria-label': t('გაგზავნა') }, icon('send')));
    shade.append(el('div', { className: 'sheet glass tall' }, el('p', { className: 'ask' }, t('კომენტარები')), list, form,
      el('button', { type: 'button', onclick: () => shade.remove() }, t('დახურვა'))));
    document.body.append(shade);
    fill().catch((e) => toast(e.message));
  }

  function post(v) {
    const video = el('video', { src: `/api/nubo/media/${v.file}`, loop: true, playsInline: true, preload: 'metadata', muted: true });
    const side = (mark, label, count, fn) => el('button', { type: 'button', 'aria-label': t(label), onclick: fn }, el('i', { 'aria-hidden': 'true' }, mark), count);
    const likes = el('small', {}, String(v.likes));
    const comments = el('small', {}, String(v.comments));
    let liked = !!v.liked;
    const heart = side(liked ? '❤️' : '🤍', 'მოწონება', likes, nuboRun(async () => {
      const r = await nuboPost('videos/like', { id: v.id, on: !liked });
      liked = !liked;
      likes.textContent = String(r.likes);
      heart.firstChild.textContent = liked ? '❤️' : '🤍';
      heart.setAttribute('aria-pressed', String(liked));
    }));
    heart.setAttribute('aria-pressed', String(liked));
    const soundLabel = () => (nuboSound ? '🔊' : '🔇');
    const sound = side(soundLabel(), 'ხმა', null, () => {
      nuboSound = !nuboSound;
      video.muted = !nuboSound;
      feed.querySelectorAll('.sound i').forEach((i) => (i.textContent = soundLabel()));
    });
    sound.className = 'sound';
    const share = side('↗️', 'გაზიარება', null, async () => {
      const link = `${location.origin}/#/nubo/video/${v.id}`;
      try {
        if (navigator.share) return await navigator.share({ title: 'Nubo', url: link });
        await navigator.clipboard.writeText(link);
        toast(t('დაკოპირდა'));
      } catch (e) { if (e.name !== 'AbortError') toast(t('ვერ დაკოპირდა')); }
    });
    const remove = () => sheet([[t('დიახ, წაიშალოს'), nuboRun(async () => {
      await nuboPost('videos/delete', { id: v.id });
      if (only) location.hash = '#/nubo/video'; else node.remove();
    }), true]], t('ვიდეო სამუდამოდ წაიშლება.'));
    const author = { id: v.user_id, name: v.name, username: v.username, avatar: v.avatar };
    const menu = () => sheet([
      ...(v.user_id === me.id || admin ? [[t('წაშლა'), remove, true]] : []),
      ...(v.user_id === me.id ? [] : [
        [t('საჩივარი'), () => sheet(REPORT_REASONS.map(([reason, label]) => [t(label), nuboRun(async () => {
          await nuboPost('videos/report', { id: v.id, reason });
          toast(t('საჩივარი გაიგზავნა'));
        })]), t('საჩივარი')), true],
        [t('დაბლოკვა'), () => confirmBlock(author, () => load(true).catch((e) => toast(e.message))), true]]),
    ]);
    const node = el('section', { className: 'post' }, video,
      el('button', { type: 'button', className: 'tap', 'aria-label': t('დაკვრა ან პაუზა'), onclick: () => (video.paused ? video.play().catch(() => {}) : video.pause()) }),
      el('div', { className: 'side' }, heart, side('💬', 'კომენტარები', comments, () => commentsSheet(v, comments)), share, sound, side('⋯', 'მენიუ', null, menu)),
      el('div', { className: 'caption' }, el('div', {}, profileLink(v.user_id, avatar(author)), el('b', {}, v.name)), v.caption ? el('p', {}, v.caption) : null));
    return node;
  }

  async function load(fresh) {
    loading = true;
    try {
      const data = await api(only ? `/api/nubo/videos?id=${only}` : `/api/nubo/videos?before=${fresh ? '' : oldest || ''}`);
      if (id !== renderId) return;
      admin = data.admin;
      add.hidden = !data.upload;
      more = data.more;
      if (fresh) { watcher.disconnect(); posts.clear(); oldest = 0; feed.replaceChildren(); feed.scrollTop = 0; }
      feed.querySelector('.nothing')?.remove();
      for (const v of data.videos) {
        if (posts.has(v.id)) continue;
        posts.add(v.id);
        oldest = v.id;
        const node = post(v);
        feed.append(node);
        watcher.observe(node);
      }
      if (!feed.children.length) feed.append(el('div', { className: 'nothing' }, el('span', { 'aria-hidden': 'true' }, '🎬'), el('p', {}, t(data.upload ? 'ვიდეო ჯერ არ არის. ატვირთე პირველი!' : 'ვიდეო ჯერ არ არის.')),
        data.upload ? el('button', { type: 'button', className: 'gradient', onclick: () => picker.click() }, t('ვიდეოს ატვირთვა')) : null));
    } finally { loading = false; }
  }
  await load();
}
