'use strict';
// ---- სივრცეები: საჯარო ჯგუფები ----
const SPACE_KINDS = { travel: 'მოგზაურობა', sport: 'სპორტი', film: 'კინო', study: 'სწავლა', music: 'მუსიკა', games: 'თამაშები', food: 'სამზარეულო', other: 'სხვა' };
const kindOf = (kind) => (Object.hasOwn(SPACE_KINDS, kind) ? kind : 'other');
// სურათი: ატვირთული, ან თემის ღრუბლიანი ილუსტრაცია.
const coverUrl = (name, kind) => (name ? `/api/spaces/photos/${name}` : `/art-${kindOf(kind)}.webp`);
const spaceTile = (kind, cover) => el('span', { className: `tile k-${kindOf(kind)}${cover ? ' photo' : ' cloudy'}`, 'aria-hidden': 'true' }, el('img', { src: coverUrl(cover, kind), alt: '' }));
const uploadCover = async (id, blob) => api(`/api/spaces/photo?id=${id}`, { method: 'POST', raw: blob });
function pickImage(done) {
  const input = el('input', { type: 'file', accept: 'image/*', hidden: true, onchange: async () => {
    const f = input.files[0];
    input.value = '';
    if (!f) return;
    try { await done(await shrink(f, 800)); } catch (e) { toast(e.message); }
  } });
  return input;
}
// ჯგუფის ინფოში: შემქმნელის ხატულა კამერის ღილაკით.
function coverEditor(id, cover, tileNode, done) {
  const file = pickImage(async (blob) => { await uploadCover(id, blob); await done(); });
  const remove = async () => { try { await api(`/api/spaces/photo/remove?id=${id}`, { method: 'POST' }); await done(); } catch (e) { toast(e.message); } };
  const change = () => (cover ? sheet([[t('ფოტოს შეცვლა'), () => file.click()], [t('ფოტოს წაშლა'), remove, true]]) : file.click());
  return el('div', { className: 'coveredit' }, tileNode, el('button', { type: 'button', className: 'camera', 'aria-label': cover ? t('ფოტოს შეცვლა') : t('ფოტოს დამატება'), onclick: change }, icon('camera')), file);
}

function newSpace() {
  let kind = 'other';
  const name = el('input', { className: 'field', placeholder: t('სივრცის სახელი'), 'aria-label': t('სივრცის სახელი'), maxLength: 40, required: true });
  let picked = null;
  const preview = el('img', { src: coverUrl(null, kind), alt: '' });
  const chips = Object.entries(SPACE_KINDS).map(([key, label]) => el('button', { type: 'button', 'aria-pressed': String(key === kind), onclick: () => {
    kind = key;
    if (!picked) preview.src = coverUrl(null, kind);
    chips.forEach((c, i) => c.setAttribute('aria-pressed', String(Object.keys(SPACE_KINDS)[i] === key)));
  } }, t(label)));
  const submit = el('button', { className: 'gradient', type: 'submit' }, t('სივრცის შექმნა'));
  const file = pickImage(async (blob) => {
    picked = blob;
    URL.revokeObjectURL(preview.src);
    preview.src = URL.createObjectURL(blob);
    pick.classList.add('chosen');
  });
  const pick = el('button', { type: 'button', className: 'coverpick', onclick: () => file.click() }, preview, el('span', {}, icon('camera'), t('ფოტოს დამატება')));
  const shade = el('div', { className: 'shade', onclick: (e) => { if (e.target === shade) shade.remove(); } },
    el('form', { className: 'sheet glass', onsubmit: async (e) => {
      e.preventDefault();
      submit.disabled = true;
      try {
        const { group } = await api('/api/spaces', { method: 'POST', body: { name: name.value, kind } });
        // სურათი ვერ აიტვირთა — სივრცე მაინც შექმნილია.
        if (picked) await uploadCover(group.id, picked).catch((err) => toast(err.message));
        shade.remove();
        location.hash = `#/group/${group.id}`;
      } catch (err) { toast(err.message); }
      submit.disabled = false;
    } }, el('p', { className: 'ask' }, t('სივრცე საჯაროა: ნებისმიერს შეუძლია შესვლა და წერილების ნახვა.')), pick, file, name,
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
      grid.replaceChildren(el('div', { className: 'empty' }, illo(term ? 'search' : 'spaces'), el('p', {}, term ? t('ვერაფერი მოიძებნა') : t('სივრცე ჯერ არ არის.')),
        term ? null : el('button', { type: 'button', className: 'primary pill', onclick: newSpace }, t('პირველი სივრცის შექმნა'))));
      return;
    }
    grid.replaceChildren(...spaces.map((s) => el('button', { type: 'button', className: `space k-${kindOf(s.kind)} ${s.cover ? 'photo' : 'cloudy'}`, onclick: () => open(s) },
      el('img', { className: 'cover', src: coverUrl(s.cover, s.kind), alt: '' }), el('span', {}, el('b', {}, s.name), el('small', {}, t('წევრები ({n})', { n: s.members }) + (s.joined ? ' ✓' : ''))))));
  }
  view = { onGroup: load, refresh: load };
  await load();
}
