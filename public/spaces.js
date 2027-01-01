'use strict';
// ---- სივრცეები: საჯარო ჯგუფები ----
const SPACE_KINDS = { travel: 'მოგზაურობა', sport: 'სპორტი', film: 'კინო', study: 'სწავლა', music: 'მუსიკა', games: 'თამაშები', food: 'სამზარეულო', other: 'სხვა' };
const ROLE_NAMES = { 4: 'ადმინი', 3: 'შემქმნელი', 2: 'მოდერატორი' };
const kindOf = (kind) => (Object.hasOwn(SPACE_KINDS, kind) ? kind : 'other');
// სურათი: ატვირთული, ან თემის ღრუბლიანი ილუსტრაცია.
const coverUrl = (name, kind) => (name ? `/api/spaces/photos/${name}` : `/art-${kindOf(kind)}.webp`);
const spaceTile = (kind, cover) => el('span', { className: `tile k-${kindOf(kind)}${cover ? ' photo' : ' cloudy'}`, 'aria-hidden': 'true' }, el('img', { src: coverUrl(cover, kind), alt: '' }));
const uploadCover = async (id, blob) => upJob(blob, { label: t('ფოტო') }).send(`/api/spaces/photo?id=${id}`, blob);
const spacePost = (path, body) => api(`/api/spaces/${path}`, { method: 'POST', body });
const spaceLink = (code) => `${location.origin}/#/s/${code}`;

// ლინკიდან შემოსვლა: შესვლამდე ვიმახსოვრებთ.
const pendingSpace = {
  get: () => { try { return sessionStorage.getItem('nubo-space'); } catch { return null; } },
  set: (v) => { try { if (v) sessionStorage.setItem('nubo-space', v); else sessionStorage.removeItem('nubo-space'); } catch { /* კერძო რეჟიმი */ } },
};

function pickImage(done, max = 800) {
  const input = el('input', { type: 'file', accept: 'image/*', hidden: true, onchange: async () => {
    const f = input.files[0];
    input.value = '';
    if (!f) return;
    try { await done(await shrink(f, max)); } catch (e) { toast(e.message); }
  } });
  return input;
}
// ხატულა კამერის ღილაკით (შემქმნელისთვის და ადმინისთვის).
function coverEditor(id, cover, tileNode, done) {
  const file = pickImage(async (blob) => { await uploadCover(id, blob); await done(); });
  const remove = async () => { try { await api(`/api/spaces/photo/remove?id=${id}`, { method: 'POST' }); await done(); } catch (e) { toast(e.message); } };
  const change = () => (cover ? sheet([[t('ფოტოს შეცვლა'), () => file.click()], [t('ფოტოს წაშლა'), remove, true]]) : file.click());
  return el('div', { className: 'coveredit' }, tileNode, el('button', { type: 'button', className: 'camera', 'aria-label': cover ? t('ფოტოს შეცვლა') : t('ფოტოს დამატება'), onclick: change }, icon('camera')), file);
}

// ფანჯარა ფორმით; იხურება ფონზე ან „გაუქმებაზე“ დაჭერით.
function formSheet(nodes, submit) {
  const button = el('button', { className: 'gradient', type: 'submit' }, submit[0]);
  const shade = el('div', { className: 'shade', onclick: (e) => { if (e.target === shade) shade.remove(); } },
    el('form', { className: 'sheet glass tall', onsubmit: async (e) => {
      e.preventDefault();
      button.disabled = true;
      try { await submit[1](); shade.remove(); } catch (err) { toast(err.message); }
      button.disabled = false;
    } }, ...nodes, button, el('button', { type: 'button', onclick: () => shade.remove() }, t('გაუქმება'))));
  document.body.append(shade);
  return shade;
}

// სახელი, აღწერა, წესები და თემა: შექმნისაც და რედაქტირებისაც.
function spaceFields(value, onKind) {
  let kind = value.kind;
  const name = el('input', { className: 'field', value: value.name, placeholder: t('სივრცის სახელი'), 'aria-label': t('სივრცის სახელი'), maxLength: 40, required: true });
  const about = el('textarea', { className: 'field', rows: 2, placeholder: t('რაზეა ეს სივრცე? (არასავალდებულო)'), 'aria-label': t('აღწერა'), maxLength: 300 });
  const rules = el('textarea', { className: 'field', rows: 2, placeholder: t('წესები (არასავალდებულო)'), 'aria-label': t('წესები'), maxLength: 1000 });
  about.value = value.about;
  rules.value = value.rules;
  const chips = Object.entries(SPACE_KINDS).map(([key, label]) => el('button', { type: 'button', 'aria-pressed': String(key === kind), onclick: () => {
    kind = key;
    onKind?.(key);
    chips.forEach((c, i) => c.setAttribute('aria-pressed', String(Object.keys(SPACE_KINDS)[i] === key)));
  } }, t(label)));
  return { nodes: [name, el('div', { className: 'kinds' }, ...chips), about, rules], name,
    read: () => ({ name: name.value, kind, about: about.value, rules: rules.value }) };
}

function newSpace() {
  let picked = null;
  const preview = el('img', { src: coverUrl(null, 'other'), alt: '' });
  const fields = spaceFields({ name: '', kind: 'other', about: '', rules: '' }, (kind) => { if (!picked) preview.src = coverUrl(null, kind); });
  const file = pickImage(async (blob) => {
    picked = blob;
    URL.revokeObjectURL(preview.src);
    preview.src = URL.createObjectURL(blob);
    pick.classList.add('chosen');
  });
  const pick = el('button', { type: 'button', className: 'coverpick', onclick: () => file.click() }, preview, el('span', {}, icon('camera'), t('ფოტოს დამატება')));
  formSheet([el('p', { className: 'ask' }, t('სივრცე საჯაროა: ნებისმიერს შეუძლია შესვლა და წერილების ნახვა.')), pick, file, ...fields.nodes],
    [t('სივრცის შექმნა'), async () => {
      const { group } = await api('/api/spaces', { method: 'POST', body: fields.read() });
      // სურათი ვერ აიტვირთა — სივრცე მაინც შექმნილია.
      if (picked) await uploadCover(group.id, picked).catch((err) => toast(err.message));
      location.hash = `#/group/${group.id}`;
    }]);
  fields.name.focus();
}

let spaceKind = ''; // არჩეული თემის ფილტრი
async function spacesScreen(id) {
  let timer;
  let seq = 0;
  const grid = el('div', { className: 'spaces' });
  const input = el('input', { placeholder: t('მოძებნე სივრცე'), 'aria-label': t('მოძებნე სივრცე'), maxLength: 40, oninput: () => {
    clearTimeout(timer);
    timer = setTimeout(() => load().catch((e) => toast(e.message)), 250);
  } });
  const filters = [['', 'ყველა'], ...Object.entries(SPACE_KINDS)];
  const bar = el('div', { className: 'kindbar', role: 'group', 'aria-label': t('თემა') }, ...filters.map(([key, label]) => el('button', { type: 'button', 'aria-pressed': String(key === spaceKind), onclick: () => {
    spaceKind = key;
    [...bar.children].forEach((c, i) => c.setAttribute('aria-pressed', String(filters[i][0] === key)));
    load().catch((e) => toast(e.message));
  } }, t(label))));
  const strip = nuboStrip();
  app.replaceChildren(appbar(el('button', { type: 'button', className: 'tool accent', 'aria-label': t('ახალი სივრცე'), onclick: newSpace }, icon('plus'))), searchbox(input), bar, el('div', { className: 'scroll' }, strip, grid), nav('spaces'));

  const open = (s) => (location.hash = s.joined ? `#/group/${s.id}` : `#/space/${s.id}`);
  async function load() {
    const n = ++seq;
    const term = input.value.trim();
    strip.hidden = !!term; // ძებნისას ადგილს აღარ იკავებს
    const { spaces } = await api(`/api/spaces?q=${encodeURIComponent(term)}&kind=${spaceKind}`);
    if (id !== renderId || n !== seq) return;
    if (!spaces.length) {
      const nothing = term || spaceKind;
      grid.replaceChildren(el('div', { className: 'empty' }, illo(nothing ? 'search' : 'spaces'), el('p', {}, nothing ? t('ვერაფერი მოიძებნა') : t('სივრცე ჯერ არ არის.')),
        nothing ? null : el('button', { type: 'button', className: 'primary pill', onclick: newSpace }, t('პირველი სივრცის შექმნა'))));
      return;
    }
    grid.replaceChildren(...spaces.map((s) => el('button', { type: 'button', className: `space k-${kindOf(s.kind)} ${s.cover ? 'photo' : 'cloudy'}`, onclick: () => open(s) },
      el('img', { className: 'cover', src: coverUrl(s.cover, s.kind), alt: '' }), el('span', {}, el('b', {}, s.name), el('small', {}, t('წევრები ({n})', { n: s.members }) + (s.joined ? ' ✓' : ''))))));
  }
  view = { onGroup: load, refresh: load };
  await load();
}

// ---- მოწვევა ----
function inviteSheet(space, canReset) {
  const link = spaceLink(space.invite);
  const share = async () => {
    try {
      if (navigator.share) return await navigator.share({ title: 'Nubo', text: t('შემოგვიერთდი სივრცეში „{name}“', { name: space.name }), url: link });
      await navigator.clipboard.writeText(link);
      toast(t('დაკოპირდა'));
    } catch (e) { if (e.name !== 'AbortError') toast(t('ვერ დაკოპირდა')); }
  };
  const shade = el('div', { className: 'shade', onclick: (e) => { if (e.target === shade) shade.remove(); } },
    el('div', { className: 'sheet glass tall invite' },
      el('p', { className: 'ask' }, t('მეგობარმა QR კოდი დაასკანეროს, ან ლინკი გაუგზავნე.')),
      qrCanvas(link, t('სივრცის QR კოდი')), el('p', { className: 'link' }, link),
      el('button', { type: 'button', className: 'gradient', onclick: share }, t('ლინკის გაზიარება')),
      canReset ? el('button', { type: 'button', onclick: async () => {
        try {
          const { invite } = await spacePost('invite', { id: space.id });
          shade.remove();
          inviteSheet({ ...space, invite }, canReset);
          toast(t('ძველი ლინკი გაუქმდა'));
        } catch (e) { toast(e.message); }
      } }, t('ახალი ლინკი (ძველი გაუქმდება)')) : null,
      el('button', { type: 'button', onclick: () => shade.remove() }, t('დახურვა'))));
  document.body.append(shade);
}

// ---- გამოკითხვა ----
function pollSheet(groupId, sent) {
  const question = el('input', { className: 'field', placeholder: t('კითხვა'), 'aria-label': t('კითხვა'), maxLength: 200, required: true });
  const list = el('div', { className: 'pollfields' });
  const more = el('button', { type: 'button', onclick: () => add() }, t('პასუხის დამატება'));
  const add = () => {
    const n = list.children.length + 1;
    list.append(el('input', { className: 'field', placeholder: t('პასუხი {n}', { n }), 'aria-label': t('პასუხი {n}', { n }), maxLength: 80, required: n <= 2 }));
    more.hidden = list.children.length >= 6;
  };
  add();
  add();
  formSheet([el('p', { className: 'ask' }, t('გამოკითხვა')), question, list, more], [t('გაგზავნა'), async () => {
    const { message } = await spacePost('poll', { id: groupId, question: question.value, options: [...list.children].map((i) => i.value) });
    sent(message);
  }]);
  question.focus();
}
function pollNode(poll, vote) {
  return el('div', { className: 'poll' }, ...poll.options.map((o, i) => {
    const share = poll.total ? Math.round((o.votes / poll.total) * 100) : 0;
    const fill = el('i');
    fill.style.width = `${share}%`;
    return el('button', { type: 'button', className: poll.mine === i ? 'on' : '', disabled: poll.closed, 'aria-pressed': String(poll.mine === i),
      onclick: () => vote(poll.mine === i ? -1 : i) }, fill, el('span', {}, o.label), el('b', {}, `${share}%`));
  }), el('small', {}, t('ხმები: {n}', { n: poll.total }) + (poll.closed ? ` · ${t('დასრულებულია')}` : '')));
}

// ---- სივრცის გვერდი: ვის რა უჩანს, დამოკიდებულია მის დონეზე ----
async function spaceScreen(id, by) {
  let spaceId = by.id || null;
  const head = el('div', {});
  const body = el('div', { className: 'scroll' });
  const foot = el('div', { className: 'spacefoot' });
  app.replaceChildren(head, body, foot);
  let seq = 0;

  const run = (fn) => async () => { try { await fn(); } catch (e) { toast(e.message); } };
  const confirm = (label, fn, note) => () => sheet([[label, run(fn), true]], note);

  async function load() {
    const n = ++seq;
    let data;
    try { data = await api(`/api/spaces/view?${spaceId ? `id=${spaceId}` : `code=${encodeURIComponent(by.code)}`}`); }
    catch (e) {
      if (id !== renderId) return;
      if (e.status !== 404) throw e;
      toast(e.message);
      location.hash = '#/spaces';
      return;
    }
    if (id !== renderId || n !== seq) return;
    const { space, members = [], bans = [] } = data;
    spaceId = space.id;
    const mine = space.role;
    const manager = mine >= 3;
    const again = () => load();

    head.replaceChildren(subhead(space.joined ? `#/group/${space.id}` : '#/spaces', t('სივრცე')));

    function memberMenu(u) {
      const items = [];
      const act = (path, extra) => async () => { await spacePost(path, { id: space.id, user: u.id, ...extra }); await again(); };
      if (manager && u.id !== space.owner) {
        if (u.role === 2) items.push([t('მოდერატორობის მოხსნა'), run(act('mod', { on: false }))]);
        else if (u.role < mine) items.push([t('მოდერატორად დანიშვნა'), run(act('mod', { on: true }))]);
        items.push([t('სივრცის გადაცემა'), confirm(t('დიახ, გადაეცეს'), act('owner'), t('{name} გახდება შემქმნელი და მიიღებს სრულ მართვას.', { name: u.name }))]);
      }
      if (mine >= 2 && u.role < mine) {
        items.push([t('{name} — გაგდება', { name: u.name }), confirm(t('დიახ, გავაგდოთ'), async () => { await act('kick')(); toast(t('გაგდებული ვეღარ შემოვა')); }, t('{name} — გაგდება', { name: u.name })), true]);
      }
      userMenu(u, false, again, items);
    }
    const memberRow = (u) => person(u, u.id === me.id ? { name: t('{name} (შენ)', { name: u.name }) } : {},
      ROLE_NAMES[u.role] ? el('span', { className: 'owner' }, t(ROLE_NAMES[u.id === space.owner ? 3 : u.role])) : null,
      u.id === me.id ? null : el('button', { type: 'button', className: 'callmini', 'aria-label': `${u.name} — ${t('მენიუ')}`, onclick: () => memberMenu(u) }, icon('more')));

    const edit = () => {
      const fields = spaceFields(space);
      formSheet([el('p', { className: 'ask' }, t('სივრცის რედაქტირება')), ...fields.nodes], [t('შენახვა'), async () => {
        await spacePost('edit', { id: space.id, ...fields.read() });
        await again();
      }]);
    };
    const join = el('button', { type: 'button', className: 'gradient', onclick: run(async () => {
      await spacePost('join', { id: space.id });
      location.hash = `#/group/${space.id}`;
    }) }, t('სივრცეში შესვლა'));
    const action = (name, label, fn) => el('button', { type: 'button', onclick: fn }, icon(name), el('span', {}, label));
    const info = (title, value) => (value ? el('div', { className: 'spaceinfo' }, el('small', {}, title), el('p', {}, value)) : null);

    const tileNode = spaceTile(space.kind, space.cover);
    body.replaceChildren(...[
      el('div', { className: 'grouphead' }, manager ? coverEditor(space.id, space.cover, tileNode, again) : tileNode,
        el('h2', {}, space.name), el('p', {}, `${t(SPACE_KINDS[kindOf(space.kind)])} · ${t('წევრები ({n})', { n: space.count })}`)),
      info(t('აღწერა'), space.about),
      info(t('წესები'), space.rules),
      space.joined ? null : el('p', { className: 'hint' }, t('შესვლის შემდეგ შენს სახელს ყველა წევრი დაინახავს.')),
      space.joined ? null : el('div', { className: 'spacejoin' }, join),
      el('div', { className: 'spaceacts' },
        space.joined ? action('chat', t('ჩატი'), () => (location.hash = `#/group/${space.id}`)) : null,
        space.invite ? action('qr', t('მოწვევა'), () => inviteSheet(space, manager)) : null,
        manager ? action('users', t('რედაქტირება'), edit) : null),
      members.length ? el('p', { className: 'section' }, t('წევრები')) : null,
      members.length ? el('div', { className: 'people' }, ...members.map(memberRow)) : null,
      bans.length ? el('p', { className: 'section' }, t('გაგდებულები')) : null,
      bans.length ? el('div', { className: 'people' }, ...bans.map((u) => person(u, {}, el('button', { type: 'button', className: 'mini', onclick: run(async () => {
        await spacePost('unban', { id: space.id, user: u.id });
        await again();
      }) }, t('დაბრუნება'))))) : null,
      manager ? null : el('button', { type: 'button', className: 'spacelink', onclick: () => sheet(REPORT_REASONS.map(([reason, label]) => [t(label), run(async () => {
        await spacePost('report', { id: space.id, reason });
        toast(t('საჩივარი გაიგზავნა'));
      })]), t('რატომ ასაჩივრებ სივრცეს?')) }, t('სივრცის გასაჩივრება')),
      manager ? el('button', { type: 'button', className: 'spacelink danger', onclick: confirm(t('დიახ, წაიშალოს'), async () => {
        await spacePost('delete', { id: space.id });
        toast(t('სივრცე წაიშალა'));
        location.hash = '#/spaces';
      }, t('„{name}“ წერილებთან ერთად სამუდამოდ წაიშლება.', { name: space.name })) }, t('სივრცის წაშლა')) : null,
    ].filter(Boolean));

    if (!space.joined) return foot.replaceChildren();
    let muted = !!data.muted;
    const mute = el('button', { type: 'button', className: 'mutebtn', onclick: run(async () => {
      muted = (await chatPrefs({ group: space.id }, { muted: !muted })).muted;
      paintMute();
    }) });
    const paintMute = () => mute.replaceChildren(icon('quiet'), el('span', {}, muted ? t('ხმის ჩართვა') : t('ხმის გათიშვა')));
    paintMute();
    foot.replaceChildren(mute, el('button', { type: 'button', className: 'leave', onclick: confirm(t('სივრციდან გასვლა'), async () => {
      await api('/api/group/remove', { method: 'POST', body: { group: space.id, user: me.id } });
      location.hash = '#/';
    }) }, t('სივრციდან გასვლა')));
  }
  view = { onGroup: (g) => (g.id === spaceId ? load() : null), refresh: load };
  await load();
}
