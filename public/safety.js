'use strict';
// ---- დაბლოკვა, საჩივარი, ანგარიშის წაშლა ----
const REPORT_REASONS = [['spam', 'სპამი'], ['abuse', 'შეურაცხყოფა ან მუქარა'], ['content', 'შეუფერებელი შიგთავსი'], ['other', 'სხვა']];

async function setBlocked(user, on) {
  await api(on ? '/api/block' : '/api/unblock', { method: 'POST', body: { user: user.id } });
  toast(on ? t('{name} დაიბლოკა', { name: user.name }) : t('{name} განიბლოკა', { name: user.name }));
}
// დაბლოკვა დადასტურების შემდეგ; done იძახება წარმატებისას.
function confirmBlock(user, done) {
  sheet([[t('დაბლოკვა'), async () => {
    try { await setBlocked(user, true); done?.(); } catch (e) { toast(e.message); }
  }, true]], t('{name} ვეღარ მოგწერს, დაგირეკავს და მდებარეობას ვეღარ ნახავს. ჯგუფში მის წერილებს ვეღარ დაინახავ.', { name: user.name }));
}
function reportSheet(user, message, done) {
  sheet(REPORT_REASONS.map(([reason, label]) => [t(label), async () => {
    try {
      await api('/api/report', { method: 'POST', body: { user: user.id, message, reason } });
      sheet([[t('დაბლოკვა'), async () => {
        try { await setBlocked(user, true); done?.(); } catch (e) { toast(e.message); }
      }, true]], t('საჩივარი გაიგზავნა. გინდა, ეს ადამიანი დაბლოკო?'));
    } catch (e) { toast(e.message); }
  }]), t('რატომ ჩივი?'));
}
// ადამიანის მენიუ: საუბრის თავში და ჯგუფის წევრებთან.
function userMenu(user, blocked, done, extra = []) {
  const page = `#/u/${user.id}`;
  sheet([...extra,
    ...(location.hash === page ? [] : [[t('პროფილის ნახვა'), () => { location.hash = page; }]]),
    blocked ? [t('განბლოკვა'), async () => { try { await setBlocked(user, false); done?.(); } catch (e) { toast(e.message); } }]
      : [t('დაბლოკვა'), () => confirmBlock(user, done), true],
    [t('საჩივარი'), () => reportSheet(user, undefined, done), true],
  ], `${user.name} · @${user.username}`);
}

async function blockedScreen(id) {
  const list = el('div', { className: 'people' });
  app.replaceChildren(subhead('#/settings', t('დაბლოკილები')), el('div', { className: 'scroll' }, list));
  async function load() {
    const { users } = await api('/api/blocks');
    if (id !== renderId) return;
    list.replaceChildren(...(users.length ? users.map((u) => person(u, {}, el('button', { type: 'button', className: 'mini', onclick: async () => {
      try { await setBlocked(u, false); await load(); } catch (e) { toast(e.message); }
    } }, t('განბლოკვა')))) : [el('div', { className: 'empty' }, illo('blocked'), el('p', {}, t('არავინ გყავს დაბლოკილი.')))]));
  }
  view = { refresh: load };
  await load();
}

function deleteAccount() {
  const password = passwordField('პაროლი', 'პაროლი', 'current-password');
  const error = el('div', { className: 'error', role: 'alert' });
  const submit = el('button', { className: 'gradient danger-fill', type: 'submit' }, t('სამუდამოდ წაშლა'));
  const shade = el('div', { className: 'shade', onclick: (e) => { if (e.target === shade) shade.remove(); } },
    el('form', { className: 'sheet glass', onsubmit: async (e) => {
      e.preventDefault();
      submit.disabled = true;
      error.textContent = '';
      try {
        await api('/api/account/delete', { method: 'POST', body: { password: password.input.value } });
        aiHistory.clear();
        shade.remove();
        signedOut();
        toast(t('ანგარიში წაიშალა'));
      } catch (err) { error.textContent = err.message; submit.disabled = false; }
    } }, el('p', { className: 'ask' }, t('წაიშლება შენი ანგარიში, წერილები, ფოტოები და შენთან საუბრები ორივე მხარეს. უკან ვეღარ დააბრუნებ.')),
      password.box, error, submit, el('button', { type: 'button', onclick: () => shade.remove() }, t('გაუქმება'))));
  document.body.append(shade);
  password.input.focus();
}
