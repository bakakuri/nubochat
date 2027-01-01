'use strict';
// ---- SOS ----
async function sosContacts(then) {
  let chats, chosen;
  try {
    [{ chats }, { contacts: chosen }] = await Promise.all([api('/api/chats'), api('/api/sos')]);
  } catch (e) { return toast(e.message); }
  const people = chats.filter((c) => !c.grp);
  const picked = new Set(chosen.map((u) => u.id));
  const rows = people.map((u) => {
    const row = el('button', { type: 'button', className: 'person', 'aria-pressed': String(picked.has(u.id)), onclick: () => {
      if (!picked.has(u.id) && picked.size >= 5) return toast(t('მაქსიმუმ 5 ადამიანი'));
      picked.has(u.id) ? picked.delete(u.id) : picked.add(u.id);
      row.setAttribute('aria-pressed', String(picked.has(u.id)));
    } }, avatar(u), el('b', {}, u.name), el('span', { className: 'check' }, icon('check')));
    return row;
  });
  const save = el('button', { type: 'button', className: 'gradient', onclick: async () => {
    save.disabled = true;
    try {
      const { contacts } = await api('/api/sos/contacts', { method: 'POST', body: { ids: [...picked] } });
      shade.remove();
      // თუ შემდეგ დადასტურება იხსნება, შეტყობინება ღილაკს დაფარავდა.
      if (contacts.length && then) then(); else toast(t('შენახულია'));
    } catch (e) { toast(e.message); save.disabled = false; }
  } }, t('შენახვა'));
  const shade = el('div', { className: 'shade', onclick: (e) => { if (e.target === shade) shade.remove(); } },
    el('div', { className: 'sheet glass' }, illo('sos', 'small center'),
      el('p', { className: 'ask' }, people.length ? t('ვინ მიიღოს შენი SOS? (მაქს. 5)') : t('ჯერ ვინმეს მიწერე — SOS კონტაქტი მიმოწერის შემდეგ ემატება.')),
      el('div', { className: 'picklist' }, ...rows), people.length ? save : null,
      el('button', { type: 'button', onclick: () => shade.remove() }, t('გაუქმება'))));
  document.body.append(shade);
}

async function sendSos(done) {
  toast(t('SOS იგზავნება…'));
  // მდებარეობა თუ ვერ დადგინდა, წერილი მაინც უნდა წავიდეს.
  let point = null;
  try { point = await Promise.race([geo(), new Promise((resolve) => setTimeout(resolve, 8000, null))]); } catch { point = null; }
  try {
    const { sent, until } = await api('/api/sos', { method: 'POST', body: { lang, ...(point || {}) } });
    if (until) { const end = Math.max(until, shareStore.get()); shareStore.set(end); watchPosition(end); }
    toast(t('SOS გაიგზავნა: {n}', { n: sent }));
    done?.(point);
  } catch (e) { toast(e.message); }
}

async function sosPressed(done) {
  let contacts;
  try { ({ contacts } = await api('/api/sos')); } catch (e) { return toast(e.message); }
  if (!contacts.length) return sosContacts(() => sosPressed(done));
  sheet([[t('კი, გაგზავნე SOS'), () => sendSos(done), true], [t('კონტაქტების შეცვლა'), () => sosContacts()]],
    t('SOS და შენი მდებარეობა გაეგზავნება: {names}. საშიშროებისას დარეკე 112-ზე.', { names: contacts.map((u) => u.name).join(', ') }));
}
