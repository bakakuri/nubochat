'use strict';
// მომხმარებლების სია, პროფილის გვერდი, ანკეტა და ალბომი.

const MONTHS = ['იანვარი', 'თებერვალი', 'მარტი', 'აპრილი', 'მაისი', 'ივნისი', 'ივლისი', 'აგვისტო', 'სექტემბერი', 'ოქტომბერი', 'ნოემბერი', 'დეკემბერი'];
const distanceLabel = (km) => t('~{n} კმ', { n: km });

// მიახლოებითი ადგილი (≈1 კმ): ზუსტი წერტილი სერვერზე არ იგზავნება.
function sendPlace() {
  return new Promise((resolve, reject) => {
    const fail = () => reject(new Error(t('მდებარეობა ვერ მივიღე. ჩართე ტელეფონზე და დართე ნება.')));
    if (!navigator.geolocation) return fail();
    navigator.geolocation.getCurrentPosition(({ coords }) => {
      const near = (v) => Math.round(v * 100) / 100;
      api('/api/profile/location', { method: 'POST', body: { lat: near(coords.latitude), lon: near(coords.longitude) } }).then(resolve, reject);
    }, fail, { enableHighAccuracy: false, timeout: 15000, maximumAge: 600000 });
  });
}
let placeFresh = false; // ერთ გახსნაზე ერთხელ ვაახლებთ

async function peopleScreen(id) {
  const list = el('div', { className: 'people' });
  const place = el('div', { className: 'placebar' });
  const more = el('button', { type: 'button', className: 'older', hidden: true, onclick: () => load(true).catch((e) => toast(e.message)) }, t('მეტის ჩვენება'));
  let term = '';
  let shown = 0;
  let seq = 0;
  let timer;
  const input = el('input', { className: 'search', type: 'search', placeholder: t('სახელით ძებნა'), 'aria-label': t('მომხმარებლის ძებნა'), autocapitalize: 'none',
    oninput: () => { clearTimeout(timer); timer = setTimeout(() => { term = input.value.trim(); load().catch((e) => toast(e.message)); }, 250); } });

  const row = (u) => el('a', { className: 'person', href: `#/u/${u.id}` }, avatar(u),
    el('div', { className: 'mid' }, el('b', {}, u.name), el('span', {}, u.bio || `@${u.username}`)),
    u.km === null ? null : el('small', { className: 'far' }, distanceLabel(u.km)),
    u.closed ? el('i', { className: 'shut', title: t('დახურული პროფილი') }, icon('lock')) : null);

  function placeRow(on) {
    const toggle = el('button', { type: 'button', className: on ? 'placeoff' : 'placeon', onclick: async () => {
      toggle.disabled = true;
      try {
        if (on) await api('/api/profile/location', { method: 'POST', body: { off: true } });
        else await sendPlace();
        placeFresh = true;
        await load();
      } catch (e) { toast(e.message); toggle.disabled = false; }
    } }, icon('location'), on ? t('გამორთვა') : t('ახლოს მყოფების დალაგება'));
    place.replaceChildren(el('p', {}, on ? t('დალაგებულია მანძილით. სხვები ხედავენ მხოლოდ დაახლოებით მანძილს.') : t('ჩართე მდებარეობა, რომ ახლოს მყოფები თავში იყვნენ. სხვები ხედავენ მხოლოდ დაახლოებით მანძილს.')), toggle);
  }

  async function load(next) {
    const n = ++seq;
    const from = next ? shown : 0;
    const { people, total, located } = await api(`/api/people?from=${from}&q=${encodeURIComponent(term)}`);
    if (id !== renderId || n !== seq) return;
    if (!next) list.replaceChildren();
    list.append(...people.map(row));
    shown = from + people.length;
    more.hidden = shown >= total;
    if (!total) list.replaceChildren(el('div', { className: 'empty' }, illo('search'), el('p', {}, t('ვერავინ მოიძებნა'))));
    placeRow(located);
    // თუ უკვე ჩართულია, ადგილს ვაახლებთ და სიას თავიდან ვალაგებთ.
    if (located && !placeFresh) {
      placeFresh = true;
      sendPlace().then(() => { if (id === renderId) load(); }).catch(() => {});
    }
  }
  app.replaceChildren(subhead('#/', t('მომხმარებლები')), searchbox(input),
    el('div', { className: 'scroll' }, place, list, more), nav('chats'));
  await load();
}

// ---- ალბომის ელემენტის გახსნა ----
function albumViewer(item, removable, done) {
  const url = `/api/album/${item.file}`;
  const media = item.kind === 'video' ? el('video', { src: url, controls: true, autoplay: true, playsInline: true }) : el('img', { src: url, alt: t('ფოტო') });
  const shade = el('div', { className: 'shade viewer', onclick: (e) => { if (e.target === shade) shade.remove(); } },
    el('div', { className: 'viewbar' },
      removable ? el('button', { type: 'button', className: 'round', 'aria-label': t('წაშლა'), onclick: () => sheet([[t('წაშლა'), async () => {
        try { await api('/api/album/delete', { method: 'POST', body: { id: item.id } }); shade.remove(); done(); }
        catch (e) { toast(e.message); }
      }, true]], t('წაიშალოს ალბომიდან?')) }, icon('trash')) : el('span', {}),
      el('button', { type: 'button', className: 'round', 'aria-label': t('დახურვა'), onclick: () => shade.remove() }, icon('close'))),
    media);
  document.body.append(shade);
}

let albumTab = 'photo'; // ატვირთვის დამთავრებისას გვერდი იხატება თავიდან; ჩანართი არ უნდა შეიცვალოს
// საკუთარ გვერდს ვაახლებთ მხოლოდ თუ ისევ იქ ხარ და ზემოდან არაფერია გახსნილი.
const refreshMine = () => { if (me && location.hash === '#/profile' && !document.querySelector('.shade')) render(); };
async function addToAlbum(files, isPhoto) {
  for (const [i, f] of files.entries()) {
    const what = t(isPhoto ? 'ფოტო' : 'ვიდეო');
    const job = upJob(f, { label: files.length > 1 ? `${what} ${i + 1}/${files.length}` : what, go: '#/profile' });
    let body = f;
    // ფოტო პატარავდება და შიგ ჩაწერილი მდებარეობა და სხვა მონაცემები იშლება.
    if (isPhoto) try { body = await shrink(f, 1600); } catch { job.fail(t('ფოტო ვერ დამუშავდა')); continue; }
    try { if (await job.send('/api/album', body)) refreshMine(); } catch { /* შეცდომა ქოვერზე ჩანს */ }
  }
}

function albumSection(data, self, reload) {
  let kind = albumTab;
  const grid = el('div', { className: 'albumgrid' });
  const picker = (accept, isPhoto) => {
    // Android აპი რამდენიმე ფაილის არჩევას ვერ კითხულობს (არჩევანი იკარგება), ამიტომ იქ სათითაოდ.
    const input = el('input', { type: 'file', accept, multiple: !inApp(), hidden: true, onchange: () => { const files = [...input.files]; input.value = ''; addToAlbum(files, isPhoto); } });
    return input;
  };
  const photos = picker('image/*', true);
  const videos = picker('video/*', false);
  const tabs = el('div', { className: 'albumtabs' });
  function paint() {
    const count = (k) => data.album.filter((x) => x.kind === k).length;
    tabs.replaceChildren(...[['photo', 'ფოტოები'], ['video', 'ვიდეოები']].map(([k, label]) =>
      el('button', { type: 'button', className: k === kind ? 'on' : '', 'aria-pressed': String(k === kind), onclick: () => { kind = albumTab = k; paint(); } }, `${t(label)} · ${count(k)}`)));
    const items = data.album.filter((x) => x.kind === kind);
    const add = self ? el('button', { type: 'button', className: 'albumadd', 'aria-label': kind === 'photo' ? t('ფოტოს დამატება') : t('ვიდეოს დამატება'), onclick: () => (kind === 'photo' ? photos : videos).click() }, icon('plus')) : null;
    grid.replaceChildren(...(add ? [add] : []), ...items.map((item) => el('button', { type: 'button', className: `shot ${item.kind}`, 'aria-label': item.kind === 'video' ? t('ვიდეო') : t('ფოტო'),
      onclick: () => albumViewer(item, self || me.admin, reload) },
      item.kind === 'video' ? el('video', { src: `/api/album/${item.file}#t=0.1`, muted: true, preload: 'metadata', playsInline: true }) : el('img', { src: `/api/album/${item.file}`, alt: '', loading: 'lazy' }),
      item.kind === 'video' ? el('i', {}, icon('play')) : null)));
    if (!items.length && !self) grid.replaceChildren(el('p', { className: 'albumempty' }, t('აქ ჯერ არაფერია.')));
  }
  paint();
  return el('div', { className: 'album' }, tabs, grid, photos, videos);
}

function profileInfo(p) {
  const line = (ic, label, value, href) => (value ? el(href ? 'a' : 'div', { className: 'setting', ...(href ? { href } : {}) }, tile(ic),
    el('span', { className: 'name' }, el('small', {}, t(label)), value)) : null);
  const [y, m, d] = (p.birth || '').split('-').map(Number);
  const rows = [line('doc', 'ბიო', p.bio),
    line('phone', 'ნომერი', p.phone, p.phone && `tel:${p.phone.replace(/[^+\d]/g, '')}`),
    line('mail', 'მეილი', p.email, p.email && `mailto:${p.email}`),
    line('spark', 'დაბადების თარიღი', y ? `${d} ${t(MONTHS[m - 1])} ${y}` : '')].filter(Boolean);
  return rows.length ? el('div', { className: 'settings info' }, ...rows) : null;
}

async function userScreen(id, userId) {
  const data = await api(`/api/profile?id=${userId}`);
  if (id !== renderId) return;
  const u = data.user;
  const self = u.id === me.id;
  const reload = () => { if (id === renderId) render(); };
  const status = data.status?.online ? t('ონლაინ') : data.status?.seen ? t('ბოლოს იყო {when}', { when: seenLabel(data.status.seen) }) : '';
  const goBack = el('button', { type: 'button', className: 'round', 'aria-label': t('უკან'), onclick: () => (history.length > 1 ? history.back() : (location.hash = '#/people')) }, icon('back'));

  const head = el('div', { className: 'me' },
    el('div', { className: 'ring' }, el('div', {}, avatar(self ? me : u)),
      self ? el('button', { type: 'button', className: 'camera', 'aria-label': me.avatar ? t('ფოტოს შეცვლა') : t('პროფილის ფოტოს დამატება'), onclick: changePhoto }, icon('camera')) : null),
    el('h2', {}, u.name), el('p', {}, `@${u.username}`),
    self ? el('small', {}, t('მეგობარი ამ სახელით გიპოვის')) : null,
    self && data.closed ? el('small', { className: 'far' }, t('დახურული პროფილი')) : null,
    status ? el('small', {}, status) : null,
    data.km === null ? null : el('small', { className: 'far' }, t('შენგან {d}', { d: distanceLabel(data.km) })));
  const file = self ? avatarPicker() : null;
  function changePhoto() {
    if (!me.avatar) return file.click();
    sheet([[t('ფოტოს შეცვლა'), () => file.click()], [t('ფოტოს წაშლა'), removeAvatar, true]]);
  }

  const actions = self ? el('div', { className: 'myacts' },
    el('a', { className: 'primary pill', href: '#/anketa' }, icon('edit'), el('span', {}, t('ანკეტის შევსება'))),
    el('a', { className: 'pill qrgo', href: '#/qr', 'aria-label': t('ჩემი QR კოდი'), title: t('ჩემი QR კოდი') }, icon('qr')),
    el('a', { className: 'pill gear', href: '#/settings' }, icon('gear'), el('span', {}, t('პარამეტრები')),
      needsSetup() || !me.hasCode ? el('b', { className: 'dot' }) : null))
    : el('div', { className: 'useracts' }, el('a', { className: 'primary pill', href: `#/chat/${u.id}` }, t('მიწერა')),
      ...(data.blocked ? [] : callButtons(u)),
      el('button', { type: 'button', className: 'callmini', 'aria-label': t('მენიუ'), onclick: () => userMenu(u, data.blocked, reload) }, icon('more')));

  let body;
  if (!data.open) {
    body = [el('div', { className: 'empty shutnote' }, tile('lock'), el('p', {}, t('პროფილი დახურულია.')))];
  } else {
    const info = profileInfo(data.profile);
    body = [
      data.closed && !self ? el('p', { className: 'albumempty' }, t('ეს პროფილი დახურულია: შენ ადმინისტრატორი ხარ და ამიტომ ხედავ.')) : null,
      info || el('p', { className: 'albumempty' }, self ? t('ანკეტა ცარიელია.') : t('ინფორმაცია არ არის დამატებული.')),
      albumSection(data, self, reload),
    ];
  }
  const page = el('div', { className: 'scroll' }, el('div', { className: 'profile userpage' }, head, actions, ...body.filter(Boolean), file));
  // საკუთარი პროფილი ნავიგაციიდან იხსნება; სხვისი გვერდიდან უკან ბრუნდები.
  if (self) app.replaceChildren(appbar(), page, nav('profile'));
  else app.replaceChildren(el('div', { className: 'subhead' }, goBack, el('h1', {}, t('პროფილი'))), page, nav('chats'));
}

// ---- პროფილის ფოტო ----
async function removeAvatar() {
  try {
    me = { ...me, ...(await api('/api/avatar/remove', { method: 'POST' })).user };
    render();
  } catch (e) { toast(e.message); }
}
function avatarPicker() {
  const file = el('input', { type: 'file', accept: 'image/*', hidden: true, className: 'avatarfile', onchange: async () => {
    const f = file.files[0];
    file.value = '';
    if (!f) return;
    const job = upJob(f, { label: t('პროფილის ფოტო'), go: '#/profile' });
    let body;
    try { body = await shrink(f, 512); } catch { return job.fail(t('ფოტო ვერ დამუშავდა')); }
    try {
      const data = await job.send('/api/avatar', body);
      if (data && me) { me = { ...me, ...data.user }; refreshMine(); }
    } catch { /* შეცდომა ქოვერზე ჩანს */ }
  } });
  return file;
}

// „დახურული პროფილის“ გადამრთველი (საკუთარ გვერდზეც და პარამეტრებშიც).
function closedSwitch(on) {
  return toggleSwitch(on, t('დახურული პროფილი'), async (closed) => {
    await api('/api/profile/closed', { method: 'POST', body: { closed } });
    toast(closed ? t('პროფილი დაიხურა') : t('პროფილი გაიხსნა'));
  });
}

async function anketaScreen(id) {
  const { profile } = await api(`/api/profile?id=${me.id}`);
  if (id !== renderId) return;
  const back2 = '#/profile';
  const field = (label, input) => el('label', { className: 'anketafield' }, el('span', {}, t(label)), input);
  const phone = el('input', { className: 'field', type: 'tel', value: profile.phone, maxLength: 30, autocomplete: 'tel', placeholder: '+995 5XX XX XX XX' });
  const email = el('input', { className: 'field', type: 'email', value: profile.email, maxLength: 100, autocomplete: 'email', placeholder: 'name@example.com' });
  const bio = el('textarea', { className: 'field', rows: 4, maxLength: 500, placeholder: t('მოკლედ შენ შესახებ') });
  bio.value = profile.bio;
  const [by, bm, bd] = profile.birth ? profile.birth.split('-').map(Number) : [0, 0, 0];
  const pick = (label, options, value) => {
    const s = el('select', { className: 'field', 'aria-label': t(label) }, el('option', { value: '' }, t(label)), ...options.map(([v, text]) => el('option', { value: String(v) }, String(text))));
    s.value = value ? String(value) : '';
    return s;
  };
  const day = pick('რიცხვი', Array.from({ length: 31 }, (_, i) => [i + 1, i + 1]), bd);
  const month = pick('თვე', MONTHS.map((m, i) => [i + 1, t(m)]), bm);
  const now = new Date().getFullYear();
  const year = pick('წელი', Array.from({ length: now - 1899 }, (_, i) => [now - i, now - i]), by);
  const error = el('div', { className: 'error', role: 'alert' });
  const submit = el('button', { type: 'submit', className: 'gradient' }, t('შენახვა'));
  const form = el('form', { className: 'anketa', noValidate: true, onsubmit: async (e) => {
    e.preventDefault();
    error.textContent = '';
    const parts = [year.value, month.value, day.value];
    if (parts.some(Boolean) && !parts.every(Boolean)) { error.textContent = t('დაბადების თარიღი სრულად აირჩიე'); return; }
    const birth = parts[0] ? `${parts[0]}-${parts[1].padStart(2, '0')}-${parts[2].padStart(2, '0')}` : '';
    submit.disabled = true;
    try {
      await api('/api/profile', { method: 'POST', body: { phone: phone.value, email: email.value, birth, bio: bio.value } });
      toast(t('ანკეტა შენახულია'));
      location.hash = back2;
    } catch (err) { error.textContent = err.message; submit.disabled = false; }
  } },
  el('p', { className: 'albumempty' }, t('ყველა ველი არასავალდებულოა. რასაც შეავსებ, ყველა მომხმარებელი დაინახავს, თუ პროფილი ღია გაქვს.')),
  field('ნომერი', phone), field('მეილი', email),
  el('div', { className: 'anketafield' }, el('span', {}, t('დაბადების თარიღი')), el('div', { className: 'birth' }, day, month, year)),
  field('ბიო', bio), error, submit);
  app.replaceChildren(subhead(back2, t('ანკეტა')), el('div', { className: 'scroll' }, form));
}
