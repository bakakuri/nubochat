'use strict';
// გლობალური ძიება ცალკე გვერდზე (#/search): ერთი ველი, კატეგორიების ზოლი და შედეგები.
const SEARCH_CATS = [['all', 'ყველა', 'spark'], ['people', 'ადამიანები', 'user'], ['chats', 'ჩატები', 'chat'],
  ['spaces', 'სივრცეები', 'grid'], ['messages', 'შეტყობინებები', 'mail'], ['films', 'ფილმები', 'video']];
let lastSearch = null; // შედეგიდან უკან დაბრუნებისას ძიება რჩება; ძებნის ღილაკი ასუფთავებს

// ნაპოვნი ნაწილი გამოკვეთილია.
function marked(text, term) {
  const at = term ? text.toLowerCase().indexOf(term) : -1;
  return at < 0 ? [text] : [text.slice(0, at), el('mark', {}, text.slice(at, at + term.length)), text.slice(at + term.length)];
}
const hitRow = (tag, props, pic, name, info) => el(tag, { ...(tag === 'button' ? { type: 'button' } : {}), ...props, className: 'person' },
  pic, el('div', { className: 'mid' }, el('b', {}, name), el('span', {}, info)), icon('next'));

async function findScreen(id) {
  let term = (lastSearch?.term || '').trim().toLowerCase();
  let cat = lastSearch?.cat || 'all';
  let chats = [];
  let data = null;
  let seq = 0;
  let timer;
  const keep = () => { lastSearch = { term: input.value, cat }; };
  const input = el('input', { className: 'find', type: 'search', maxLength: 40, autocomplete: 'off', value: lastSearch?.term || '',
    placeholder: t('მოძებნე ყველაფერში'), 'aria-label': t('მოძებნე ყველაფერში'), oninput: () => { term = input.value.trim().toLowerCase(); keep(); paint(); later(); } });
  const strip = el('div', { className: 'cats', role: 'group', 'aria-label': t('კატეგორიები') },
    ...SEARCH_CATS.filter(([key]) => key !== 'films' || nuboConfig.admin || !nuboConfig.hidden.includes('cinema'))
      .map(([key, label, mark]) => el('button', { type: 'button', 'data-cat': key, 'aria-pressed': String(key === cat), onclick: () => choose(key) }, icon(mark), t(label))));
  const results = el('div', { className: 'results' });
  const chatCard = (c) => { const node = chatRow(c); hold(node, () => chatMenu(c, loadChats)); return swipeRow(c, node, loadChats); };

  function choose(key) {
    cat = key;
    keep();
    for (const b of strip.children) b.setAttribute('aria-pressed', String(b.dataset.cat === key));
    strip.querySelector(`[data-cat="${key}"]`)?.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' });
    paint();
  }
  // ჩატები ცალკე იტვირთება, ამიტომ სახელით მაშინვე იფილტრება. დაარქივებული ძებნაში არ ჩანს.
  async function loadChats() {
    const found = await api('/api/chats');
    if (id !== renderId) return;
    chats = found.chats.filter((c) => !c.archived);
    paint();
  }
  async function fetchNow() {
    const n = ++seq;
    const asked = term;
    try {
      const found = await api(`/api/search?q=${encodeURIComponent(asked)}`);
      if (id !== renderId || n !== seq) return;
      data = { ...found, term: asked };
      paint();
    } catch (e) { toast(e.message); }
  }
  const later = () => { clearTimeout(timer); timer = setTimeout(fetchNow, 220); };

  const messageRow = (m) => {
    const title = m.official ? t(m.title) : m.title;
    const who = m.sender === me.id ? t('შენ: ') : m.grp ? `${m.sender_name}: ` : '';
    return el('a', { className: 'hit', href: m.grp ? `#/group/${m.chat}` : `#/chat/${m.chat}`, onclick: () => { jumpTo = { chat: m.chat, grp: m.grp, id: m.id }; } },
      el('div', { className: 'mid' }, el('b', {}, title), el('span', {}, who, ...marked(m.body, data.term))), el('small', {}, when(m.created)));
  };
  function sections() {
    const d = data || { people: [], spaces: [], channels: [], films: [], messages: [] };
    return [
      ['people', 'ადამიანები', d.people.map((u) => () => person(u, { href: `#/chat/${u.id}` }, icon('next')))],
      ['chats', 'ჩატები', chats.filter((c) => !term || c.name.toLowerCase().includes(term)).map((c) => () => chatCard(c))],
      ['spaces', 'სივრცეები', [
        ...d.channels.map((c) => () => hitRow('button', { onclick: nuboRun(() => openChannel(c.id)) }, el('i', { className: 'chanpic', 'aria-hidden': 'true' }, c.emoji), t(c.name), t('საერთო ჩატი'))),
        ...d.spaces.map((s) => () => hitRow('a', { href: s.joined ? `#/group/${s.id}` : `#/space/${s.id}` }, spaceTile(s.kind, s.cover), s.name, t('წევრები ({n})', { n: s.members }))),
      ]],
      ['messages', 'შეტყობინებები', d.messages.map((m) => () => messageRow(m))],
      ['films', 'ფილმები', d.films.map((f) => () => hitRow('a', { href: `#/nubo/film/${f.id}` }, artwork(f, 'filmpic'), f.title, [f.year, f.genre].filter(Boolean).join(' · ')))],
    ];
  }
  function paint() {
    const out = [];
    for (const [key, label, rows] of sections()) {
      if (!rows.length || (cat !== 'all' && cat !== key)) continue;
      // „ყველაში“ თითო ჯგუფიდან რამდენიმე ჩანს.
      const few = cat === 'all' ? rows.slice(0, 4) : rows;
      out.push(el('p', { className: 'label' }, t(label)), ...few.map((make) => make()));
      if (few.length < rows.length) out.push(el('button', { type: 'button', className: 'seeall', onclick: () => choose(key) }, t('ყველას ნახვა ({n})', { n: rows.length })));
    }
    if (!out.length && data?.term === term) {
      const short = cat === 'messages' && term.length < 2;
      out.push(el('div', { className: 'empty' }, short ? null : illo('search'), el('p', {}, short ? t('ჩაწერე მინიმუმ 2 ასო') : t('ვერაფერი მოიძებნა'))));
    }
    results.replaceChildren(...out);
  }

  app.replaceChildren(subhead('#/', t('ძებნა')), input, strip, el('div', { className: 'scroll' }, results), nav('chats'));
  const refresh = () => Promise.all([loadChats(), fetchNow()]);
  view = { onMessage: refresh, onUpdate: refresh, onRead: loadChats, onGroup: refresh, refresh, leave: () => clearTimeout(timer) };
  if (!input.value) input.focus();
  choose(cat);
  await refresh();
}
