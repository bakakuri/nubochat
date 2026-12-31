'use strict';
// ---- სივრცეები: საჯარო ჯგუფები ----
const SPACE_KINDS = { travel: 'მოგზაურობა', sport: 'სპორტი', film: 'კინო', study: 'სწავლა', music: 'მუსიკა', games: 'თამაშები', food: 'სამზარეულო', other: 'სხვა' };
const kindOf = (kind) => (Object.hasOwn(SPACE_KINDS, kind) ? kind : 'other');
const spaceTile = (kind) => el('span', { className: `tile k-${kindOf(kind)}`, 'aria-hidden': 'true' }, icon(`k_${kindOf(kind)}`));

function newSpace() {
  let kind = 'other';
  const name = el('input', { className: 'field', placeholder: t('სივრცის სახელი'), 'aria-label': t('სივრცის სახელი'), maxLength: 40, required: true });
  const chips = Object.entries(SPACE_KINDS).map(([key, label]) => el('button', { type: 'button', 'aria-pressed': String(key === kind), onclick: () => {
    kind = key;
    chips.forEach((c, i) => c.setAttribute('aria-pressed', String(Object.keys(SPACE_KINDS)[i] === key)));
  } }, t(label)));
  const submit = el('button', { className: 'gradient', type: 'submit' }, t('სივრცის შექმნა'));
  const shade = el('div', { className: 'shade', onclick: (e) => { if (e.target === shade) shade.remove(); } },
    el('form', { className: 'sheet glass', onsubmit: async (e) => {
      e.preventDefault();
      submit.disabled = true;
      try {
        const { group } = await api('/api/spaces', { method: 'POST', body: { name: name.value, kind } });
        shade.remove();
        location.hash = `#/group/${group.id}`;
      } catch (err) { toast(err.message); }
      submit.disabled = false;
    } }, el('p', { className: 'ask' }, t('სივრცე საჯაროა: ნებისმიერს შეუძლია შესვლა და წერილების ნახვა.')), name,
      el('div', { className: 'kinds' }, ...chips), submit, el('button', { type: 'button', onclick: () => shade.remove() }, t('გაუქმება'))));
  document.body.append(shade);
  name.focus();
}

async function spacesScreen(id) {
  let timer;
  let seq = 0;
  const grid = el('div', { className: 'spaces' });
  const input = el('input', { placeholder: t('მოძებნე სივრცე'), 'aria-label': t('მოძებნე სივრცე'), maxLength: 40, oninput: () => {
    clearTimeout(timer);
    timer = setTimeout(() => load().catch((e) => toast(e.message)), 250);
  } });
  app.replaceChildren(appbar(el('button', { type: 'button', className: 'tool accent', 'aria-label': t('ახალი სივრცე'), onclick: newSpace }, icon('plus'))), el('div', { className: 'top' }, el('h1', {}, t('სივრცეები'))),
    searchbox(input), el('div', { className: 'scroll' }, grid), nav('spaces'));

  const open = (s) => {
    if (s.joined) return (location.hash = `#/group/${s.id}`);
    sheet([[t('სივრცეში შესვლა'), async () => {
      try {
        await api('/api/spaces/join', { method: 'POST', body: { id: s.id } });
        location.hash = `#/group/${s.id}`;
      } catch (e) { toast(e.message); }
    }]], `${s.name} — ${t('შესვლის შემდეგ შენს სახელს ყველა წევრი დაინახავს.')}`);
  };
  async function load() {
    const n = ++seq;
    const term = input.value.trim();
    const { spaces } = await api(`/api/spaces?q=${encodeURIComponent(term)}`);
    if (id !== renderId || n !== seq) return;
    if (!spaces.length) {
      grid.replaceChildren(el('div', { className: 'empty' }, el('p', {}, term ? t('ვერაფერი მოიძებნა') : t('სივრცე ჯერ არ არის.')),
        term ? null : el('button', { type: 'button', className: 'primary pill', onclick: newSpace }, t('პირველი სივრცის შექმნა'))));
      return;
    }
    grid.replaceChildren(...spaces.map((s) => el('button', { type: 'button', className: `space k-${kindOf(s.kind)}`, onclick: () => open(s) },
      spaceTile(s.kind), el('span', {}, el('b', {}, s.name), el('small', {}, t('წევრები ({n})', { n: s.members }) + (s.joined ? ' ✓' : ''))))));
  }
  view = { onGroup: load, refresh: load };
  await load();
}
