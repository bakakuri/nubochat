'use strict';
// ---- Nubo-ს საკუთარი სივრცეები: ვიდეო, ფილმები, უცხო ენები, საერთო ჩატი ----
const NUBO_SPACES = [['video', '🎬', 'ვიდეოები'], ['cinema', '🍿', 'ფილმები'], ['lang', '🌍', 'უცხო ენები'], ['lounge', '💬', 'საერთო ჩატი']];
const nuboPost = (path, body) => api(`/api/nubo/${path}`, { method: 'POST', body });
const nuboRun = (fn) => async () => { try { await fn(); } catch (e) { toast(e.message); } };
const openChannel = async (channelId) => {
  const { id } = await nuboPost('channels/open', { id: channelId });
  location.hash = `#/group/${id}`;
};

// ---- სივრცეების თავზე მოძრავი კვადრატები ----
function nuboStrip() {
  const tile = ([key, mark, label], copy) => el('a', { className: `nubotile n-${key}`, href: `#/nubo/${key}`, ...(copy ? { 'aria-hidden': 'true', tabIndex: -1 } : {}) },
    el('b', { className: 'nbmark' }, 'Nubo'), el('i', { 'aria-hidden': 'true' }, mark), el('span', {}, t(label)));
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  // მარყუჟისთვის სია სამჯერ მეორდება.
  const row = el('div', { className: 'nubostrip', role: 'group', 'aria-label': 'Nubo' },
    ...(still ? [0] : [0, 1, 2]).flatMap((n) => NUBO_SPACES.map((s) => tile(s, n > 0))));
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
    const loop = row.children.length ? row.children[NUBO_SPACES.length].offsetLeft - row.children[0].offsetLeft : 0;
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
  if (section === 'video') return videoScreen(id, Number(arg) || null);
  if (section === 'cinema') return cinemaScreen(id);
  if (section === 'film') return filmScreen(id, Number(arg));
  if (section === 'lounge') return loungeScreen(id);
  return arg ? topicScreen(id, arg) : langScreen(id);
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

// ---- ფილმები ----
const poster = (f) => (f.source === 'youtube' ? `https://i.ytimg.com/vi/${f.ref}/hqdefault.jpg` : `https://archive.org/services/img/${f.ref}`);
async function cinemaScreen(id) {
  const grid = el('div', { className: 'films' });
  const head = subhead('#/spaces', t('ფილმები'));
  app.replaceChildren(head, el('div', { className: 'scroll' }, grid), nav('spaces'));
  let added = false;
  const add = () => {
    const title = el('input', { className: 'field', placeholder: t('ფილმის სახელი'), 'aria-label': t('ფილმის სახელი'), maxLength: 80, required: true });
    const link = el('input', { className: 'field', type: 'url', placeholder: t('YouTube ან archive.org ბმული'), 'aria-label': t('YouTube ან archive.org ბმული'), required: true });
    const about = el('textarea', { className: 'field', rows: 3, placeholder: t('აღწერა'), 'aria-label': t('აღწერა'), maxLength: 500 });
    formSheet([el('p', { className: 'ask' }, t('დაამატე მხოლოდ ისეთი ფილმი, რომლის ჩვენებაც ნებადართულია.')), title, link, about], [t('დამატება'), async () => {
      await nuboPost('films', { title: title.value, link: link.value, about: about.value });
      await load();
    }]);
    title.focus();
  };
  async function load() {
    const data = await api('/api/nubo/films');
    if (id !== renderId) return;
    if (data.admin && !added) { added = true; head.append(el('button', { type: 'button', className: 'tool accent', 'aria-label': t('ფილმის დამატება'), onclick: add }, icon('plus'))); }
    grid.replaceChildren(...(data.films.length ? data.films.map((f) => el('a', { className: 'film', href: `#/nubo/film/${f.id}` },
      el('span', {}, el('i', { 'aria-hidden': 'true' }, '🎬'), el('img', { src: poster(f), alt: '', loading: 'lazy', referrerPolicy: 'no-referrer', onerror: (e) => e.target.remove() })),
      el('b', {}, f.title), f.year ? el('small', {}, f.year) : null))
      : [el('p', { className: 'hint' }, t('ფილმი ჯერ არ არის.'))]));
  }
  view = { refresh: load };
  await load();
}
async function filmScreen(id, filmId) {
  const data = await api('/api/nubo/films');
  if (id !== renderId) return;
  const film = data.films.find((f) => f.id === filmId);
  if (!film) { location.hash = '#/nubo/cinema'; return; }
  const src = film.source === 'youtube' ? `https://www.youtube-nocookie.com/embed/${film.ref}?playsinline=1&rel=0` : `https://archive.org/embed/${film.ref}`;
  // YouTube-ს სჭირდება Referer (მხოლოდ დომენი), თორემ ვიდეოს არ აჩვენებს.
  const frame = el('iframe', { title: film.title, allow: 'autoplay; fullscreen; encrypted-media; picture-in-picture', allowFullscreen: true,
    referrerPolicy: 'strict-origin-when-cross-origin', src });
  const talk = el('button', { type: 'button', className: 'gradient', onclick: nuboRun(async () => {
    const { channels } = await api('/api/nubo/channels?group=c');
    const room = channels.find((c) => c.key === 'c:film') || channels[0];
    if (room) await openChannel(room.id);
  }) }, t('განხილვა ჩატში'));
  app.replaceChildren(subhead('#/nubo/cinema', film.title), el('div', { className: 'scroll' },
    el('div', { className: 'player' }, frame),
    el('div', { className: 'filminfo' }, el('h2', {}, film.title), film.about ? el('p', {}, film.about) : null, talk,
      data.admin ? el('button', { type: 'button', className: 'spacelink danger', onclick: () => sheet([[t('დიახ, წაიშალოს'), nuboRun(async () => {
        await nuboPost('films/delete', { id: film.id });
        location.hash = '#/nubo/cinema';
      }), true]], film.title) }, t('ფილმის წაშლა')) : null)), nav('spaces'));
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
  app.replaceChildren(el('div', { className: 'videoview' }, feed,
    el('div', { className: 'videobar' }, back(only ? '#/nubo/video' : '#/spaces'), el('b', {}, t('ვიდეოები')),
      el('button', { type: 'button', className: 'tool accent', 'aria-label': t('ვიდეოს ატვირთვა'), onclick: () => picker.click() }, icon('plus'))), picker));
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
    const progress = el('p', { className: 'hint', role: 'status' }, `${f.name} · ${sizeLabel(f.size)}`);
    formSheet([el('p', { className: 'ask' }, t('ვიდეოს ყველა Nubo-ს მომხმარებელი ნახავს. ატვირთე მხოლოდ შენი ვიდეო.')), caption, progress], [t('გამოქვეყნება'), async () => {
      const job = uploadFile(`/api/nubo/videos?caption=${encodeURIComponent(caption.value)}`, f, (p) => {
        progress.textContent = `${t('იტვირთება')} ${p}%`;
        if (!progress.isConnected) job.cancel(); // ფანჯარა დაიხურა
      });
      if (!(await job.done)) return;
      toast(t('ვიდეო გამოქვეყნდა'));
      if (only) location.hash = '#/nubo/video'; else await load(true);
    }]);
  }

  function commentsSheet(v, counter) {
    const list = el('div', { className: 'comments' });
    const input = el('input', { placeholder: t('კომენტარი'), 'aria-label': t('კომენტარი'), maxLength: 500, autocomplete: 'off' });
    const shade = el('div', { className: 'shade', onclick: (e) => { if (e.target === shade) shade.remove(); } });
    const fill = async () => {
      const { comments } = await api(`/api/nubo/videos/comments?id=${v.id}`);
      counter.textContent = String(comments.length);
      list.replaceChildren(...(comments.length ? comments.map((c) => el('div', { className: 'comment' }, avatar({ id: c.user_id, name: c.name, avatar: c.avatar }),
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
      el('div', { className: 'caption' }, el('div', {}, avatar(author), el('b', {}, v.name)), v.caption ? el('p', {}, v.caption) : null));
    return node;
  }

  async function load(fresh) {
    loading = true;
    try {
      const data = await api(only ? `/api/nubo/videos?id=${only}` : `/api/nubo/videos?before=${fresh ? '' : oldest || ''}`);
      if (id !== renderId) return;
      admin = data.admin;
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
      if (!feed.children.length) feed.append(el('div', { className: 'nothing' }, el('span', { 'aria-hidden': 'true' }, '🎬'), el('p', {}, t('ვიდეო ჯერ არ არის. ატვირთე პირველი!')),
        el('button', { type: 'button', className: 'gradient', onclick: () => picker.click() }, t('ვიდეოს ატვირთვა'))));
    } finally { loading = false; }
  }
  await load();
}
