'use strict';
// ---- ადმინ პანელი (ჩანს მხოლოდ ადმინისთვის; ყველა შემოწმება სერვერზეა) ----
let adminTab = 'stats';

async function adminScreen(id) {
  const body = el('div', { className: 'adminbody' });
  const TABS = [['stats', 'მიმოხილვა'], ['reports', 'საჩივრები'], ['users', 'მომხმარებლები'], ['spaces', 'სივრცეები'], ['nubo', 'ნუბოს სივრცეები'], ['design', 'დიზაინი']];
  const tabs = TABS.map(([key, label]) => el('button', { type: 'button', 'data-tab': key, onclick: () => { adminTab = key; show().catch((e) => toast(e.message)); } }, t(label)));
  app.replaceChildren(subhead('#/settings', t('ადმინ პანელი')), el('div', { className: 'segments admintabs', role: 'group' }, ...tabs), el('div', { className: 'scroll' }, body));
  const paintTabs = () => tabs.forEach((tab, i) => { const on = TABS[i][0] === adminTab; tab.className = on ? 'on' : ''; tab.setAttribute('aria-pressed', String(on)); });

  const act = async (url, options) => { await api(url, { method: 'POST', body: options }); await show(); };
  const button = (label, run, danger) => el('button', { type: 'button', className: danger ? 'abtn danger' : 'abtn', onclick: () => Promise.resolve(run()).catch((e) => toast(e.message)) }, t(label));
  const confirmBan = (u) => sheet([[t('დაბლოკვა'), () => act('/api/admin/ban', { user: u.id, on: true }).catch((e) => toast(e.message)), true]],
    t('@{user} ვეღარ შემოვა, სანამ არ განბლოკავ.', { user: u.username }));

  async function stats() {
    const s = await api('/api/admin/stats');
    const card = (value, label, tone) => el('div', { className: `stat ${tone || ''}` }, el('b', {}, String(value)), el('span', {}, t(label)));
    const warnings = (s.alerts || []).map((a) => el('p', { className: 'warn' }, t(a.key === 'disk' ? 'დისკზე ცოტა ადგილი დარჩა: {n} GB' : 'სარეზერვო ასლი {n} საათია აღარ შექმნილა', { n: a.n })));
    return [...warnings, el('div', { className: 'stats' },
      card(s.users, 'მომხმარებელი'), card(s.online, 'ონლაინ ეხლა', 'live'), card(s.newWeek, 'ახალი 7 დღეში'), card(s.reports, 'ღია საჩივარი', s.reports ? 'alarm' : ''),
      card(s.today, 'წერილი 24 საათში'), card(s.messages, 'სულ წერილი'), card(s.groups, 'ჯგუფები'), card(s.spaces, 'სივრცეები'),
      card(s.banned, 'დაბლოკილი'), card(s.files ? sizeLabel(s.files) : '0', 'ფაილები'), s.free === null ? null : card(`${(s.free / 1073741824).toFixed(1)} GB`, 'თავისუფალი ადგილი', s.free < 2147483648 ? 'alarm' : ''))];
  }
  const reasonName = (reason) => t((REPORT_REASONS.find((x) => x[0] === reason) || REPORT_REASONS[3])[1]);
  const removeSpace = (r) => sheet([[t('დიახ, წაიშალოს'), () => act('/api/spaces/delete', { id: r.room }).catch((e) => toast(e.message)), true]],
    t('„{name}“ წერილებთან ერთად სამუდამოდ წაიშლება.', { name: r.name }));
  async function reports() {
    const { reports: list, spaces: rooms } = await api('/api/admin/reports');
    const { reports: clips } = await api('/api/nubo/reports');
    const videoReports = clips.map((r) => el('div', { className: 'report' },
      el('div', { className: 'rhead' }, el('b', {}, reasonName(r.reason)), el('small', {}, when(r.created))),
      el('p', {}, `@${r.reporter} → ${t('ვიდეო')} · @${r.author}`),
      r.caption ? el('blockquote', {}, r.caption) : null,
      el('div', { className: 'actions' },
        button('დახურვა', () => act('/api/nubo/reports/done', { id: r.id })),
        button('ვიდეოს ნახვა', () => { location.hash = `#/nubo/video/${r.video}`; }),
        button('ვიდეოს წაშლა', () => sheet([[t('დიახ, წაიშალოს'), () => act('/api/nubo/videos/delete', { id: r.video }).catch((e) => toast(e.message)), true]]), true))));
    if (!list.length && !rooms.length && !clips.length) return [el('p', { className: 'nothing' }, t('ახალი საჩივარი არ არის.'))];
    const spaceReports = rooms.map((r) => el('div', { className: 'report' },
      el('div', { className: 'rhead' }, el('b', {}, reasonName(r.reason)), el('small', {}, when(r.created))),
      el('p', {}, `@${r.reporter} → ${t('სივრცე')} „${r.name}“`),
      el('div', { className: 'actions' },
        button('დახურვა', () => act('/api/admin/space-report', { id: r.id })),
        button('სივრცის ნახვა', () => { location.hash = `#/space/${r.room}`; }),
        button('სივრცის წაშლა', () => removeSpace(r), true))));
    return [...videoReports, ...spaceReports, ...list.map((r) => {
      const u = { id: r.target, username: r.username };
      return el('div', { className: 'report' },
        el('div', { className: 'rhead' }, el('b', {}, reasonName(r.reason)), el('small', {}, when(r.created))),
        el('p', {}, `@${r.reporter} → @${r.username} (${r.name})`),
        r.body ? el('blockquote', {}, r.body) : null,
        el('div', { className: 'actions' },
          button('დახურვა', () => act('/api/admin/report', { id: r.id })),
          r.hasMessage ? button('წერილის წაშლა', () => act('/api/admin/report', { id: r.id, remove: true }), true) : null,
          r.admin || r.banned ? null : button('დაბლოკვა', () => confirmBan(u), true)));
    })];
  }

  // ---- ყველა სივრცე: გახსნისას ადმინს სრული მართვა აქვს ----
  const roomList = el('div', { className: 'people' });
  let roomTerm = '';
  let roomTimer = 0;
  let roomSeq = 0;
  const roomSearch = el('input', { className: 'search', type: 'search', placeholder: t('მოძებნე სივრცე'), 'aria-label': t('მოძებნე სივრცე'), oninput: () => {
    roomTerm = roomSearch.value.trim();
    clearTimeout(roomTimer);
    roomTimer = setTimeout(() => loadRooms().catch((e) => toast(e.message)), 250);
  } });
  async function loadRooms() {
    const mine = ++roomSeq;
    const { spaces: rooms } = await api(`/api/admin/spaces?q=${encodeURIComponent(roomTerm)}`);
    if (mine !== roomSeq || id !== renderId) return;
    roomList.replaceChildren(...(rooms.length ? rooms.map((r) => el('a', { className: 'person spacerow', href: `#/space/${r.id}` }, spaceTile(r.kind, r.cover),
      el('div', { className: 'mid' }, el('b', {}, r.name), el('span', {}, `${r.owner ? `@${r.owner} · ` : ''}${t('წევრები ({n})', { n: r.members })}`)),
      r.reports ? el('span', { className: 'owner off', 'aria-label': t('ღია საჩივარი') }, `⚠ ${r.reports}`) : null))
      : [el('p', { className: 'nothing' }, t('ვერაფერი მოიძებნა'))]));
  }

  const results = el('div', { className: 'people' });
  let term = '';
  let timer = 0;
  let seq = 0;
  const search = el('input', { className: 'search', type: 'search', placeholder: t('მოძებნე სახელით'), 'aria-label': t('მოძებნე სახელით'), oninput: () => {
    term = search.value.trim();
    clearTimeout(timer);
    timer = setTimeout(() => loadUsers().catch((e) => toast(e.message)), 250);
  } });
  function userActions(u) {
    sheet([
      u.banned ? [t('განბლოკვა'), () => act('/api/admin/ban', { user: u.id, on: false }).catch((e) => toast(e.message))]
        : [t('დაბლოკვა'), () => confirmBan(u), true],
      [t('ანგარიშის წაშლა'), () => eraseUser(u), true],
    ], `${u.name} · @${u.username}`);
  }
  function eraseUser(u) {
    const password = passwordField('პაროლი', 'პაროლი', 'current-password');
    const error = el('div', { className: 'error', role: 'alert' });
    const submit = el('button', { className: 'gradient danger-fill', type: 'submit' }, t('სამუდამოდ წაშლა'));
    const shade = el('div', { className: 'shade', onclick: (e) => { if (e.target === shade) shade.remove(); } },
      el('form', { className: 'sheet glass', onsubmit: async (e) => {
        e.preventDefault();
        submit.disabled = true;
        error.textContent = '';
        try {
          await api('/api/admin/delete', { method: 'POST', body: { user: u.id, password: password.input.value } });
          shade.remove();
          toast(t('ანგარიში წაიშალა'));
          await show();
        } catch (err) { error.textContent = err.message; submit.disabled = false; }
      } }, el('p', { className: 'ask' }, t('@{user} სამუდამოდ წაიშლება წერილებთან ერთად. ჩაწერე შენი პაროლი.', { user: u.username })),
        password.box, error, submit, el('button', { type: 'button', onclick: () => shade.remove() }, t('გაუქმება'))));
    document.body.append(shade);
    password.input.focus();
  }
  async function loadUsers() {
    const mine = ++seq;
    const { users } = await api(`/api/admin/users?q=${encodeURIComponent(term)}`);
    if (mine !== seq || id !== renderId) return;
    results.replaceChildren(...(users.length ? users.map((u) => person(u, {},
      u.online ? el('i', { className: 'livedot', role: 'img', 'aria-label': t('ონლაინ') }) : null,
      u.admin ? el('span', { className: 'owner' }, t('ადმინი')) : u.banned ? el('span', { className: 'owner off' }, t('დაბლოკილი')) : null,
      u.admin ? null : el('button', { type: 'button', className: 'callmini', 'aria-label': `${u.name} — ${t('მენიუ')}`, onclick: () => userActions(u) }, icon('more'))))
      : [el('p', { className: 'nothing' }, t('ვერაფერი მოიძებნა'))]));
  }

  // ---- დიზაინი და ანიმაციები: ცვლილება ყველა მომხმარებელს ეხება ----
  async function design() {
    const state = await api('/api/design');
    const save = async (patch) => Motion.apply(await api('/api/admin/design', { method: 'POST', body: patch }));
    const toggle = (key, label) => el('div', { className: 'setting' }, el('span', { className: 'name' }, t(label)),
      toggleSwitch(state[key], t(label), async (on) => { await save({ [key]: on }); state[key] = on; }));
    const levels = [[1, 'ცოტა'], [2, 'საშუალო'], [3, 'ბევრი']].map(([level, label]) => el('button', { type: 'button', onclick: () => {
      save({ snowLevel: level }).then(() => { state.snowLevel = level; paint(); }).catch((e) => toast(e.message));
    } }, t(label)));
    const paint = () => levels.forEach((b, i) => { const on = state.snowLevel === i + 1; b.className = on ? 'on' : ''; b.setAttribute('aria-pressed', String(on)); });
    paint();
    const group = (title, ...rows) => [el('p', { className: 'section' }, t(title)), el('div', { className: 'settings' }, ...rows)];
    return [
      el('p', { className: 'hint' }, t('ცვლილება ყველა მომხმარებელს მაშინვე ეხება.')),
      ...group('ზამთარი', toggle('newyear', 'საახალწლო გაფორმება'), toggle('snow', 'თოვლის ცვენა'), el('div', { className: 'segments levels', role: 'group', 'aria-label': t('თოვლის რაოდენობა') }, ...levels)),
      ...group('ფონი', toggle('clouds', 'ცურავი ღრუბლები'), toggle('orbs', 'ფერადი ნათებები'), toggle('bubbles', 'ამომავალი ბუშტები'), toggle('plane', 'ქაღალდის თვითმფრინავი')),
      ...group('ეფექტები', toggle('transitions', 'გვერდის გადასვლა'), toggle('chat', 'ჩათის ეფექტები'), toggle('details', 'წვრილმანი მოძრაობები')),
      Motion.on && !matchMedia('(prefers-reduced-motion: reduce)').matches ? null
        : el('p', { className: 'warn' }, t('ამ ტელეფონზე ანიმაციები გამორთულია, ამიტომ შენ ვერ ნახავ.')),
    ];
  }

  async function show() {
    paintTabs();
    const tab = adminTab;
    if (tab === 'users') {
      body.replaceChildren(searchbox(search), results);
      return loadUsers();
    }
    if (tab === 'spaces') {
      body.replaceChildren(searchbox(roomSearch), roomList);
      return loadRooms();
    }
    if (tab === 'nubo') return nuboAdmin(body, () => id === renderId && tab === adminTab);
    const nodes = await (tab === 'stats' ? stats() : tab === 'design' ? design() : reports());
    if (id === renderId && tab === adminTab) body.replaceChildren(...nodes.filter(Boolean));
  }
  view = { refresh: show };
  await show();
}
