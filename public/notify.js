'use strict';
// ---- შეტყობინებების შემოწმება (#/notify): რა აკლია ტელეფონს, რომ შეტყობინება და ზარი მოვიდეს ----
// აპი (NuboNative.status) ამბობს, რა არის ჩართული; სერვერი — მიიღო თუ არა ტელეფონის მისამართი.
function phoneStatus() {
  try { return JSON.parse(window.NuboNative?.status?.() || 'null'); } catch { return null; }
}
const needsSetup = () => {
  const s = phoneStatus();
  return !!s && !(s.notify && s.messages && s.calls && s.battery);
};

async function notifyScreen(id) {
  const list = el('div', { className: 'settings' });
  const note = el('p', { className: 'hint', role: 'status' });
  const tests = el('div', { className: 'notifytests' });
  app.replaceChildren(appbar(), el('div', { className: 'scroll' }, el('div', { className: 'profile notify' },
    el('h2', {}, t('შეტყობინებები და ზარები')), note, list, tests)), nav('profile'));

  const line = (ok, label, fix) => el(fix ? 'button' : 'div', { ...(fix ? { type: 'button', onclick: fix } : {}), className: 'setting' },
    el('span', { className: `state ${ok === null ? 'ask' : ok ? 'good' : 'bad'}` }, ok === null ? '!' : ok ? '✓' : '✕'),
    el('span', { className: 'name' }, t(label)), fix ? icon('next') : null);
  const open = (which) => () => window.NuboNative.openSettings(which);
  const test = (call) => async () => {
    try {
      await api('/api/push/test', { method: 'POST', body: { call, later: true } });
      toast(t('10 წამში მოვა. ახლა დახურე აპი ან ჩააქვრე ეკრანი.'));
    } catch (e) { toast(e.message); }
  };

  async function paint() {
    const phone = phoneStatus();
    if (!phone) {
      note.textContent = window.NuboNative ? t('ეს ფუნქცია ახალ აპშია. გადმოწერე და დააყენე ახალი ვერსია.')
        : t('შეტყობინებები და ზარები დახურულ აპზე მუშაობს მხოლოდ Android აპში.');
      list.hidden = true;
      return tests.replaceChildren(el('a', { className: 'primary pill', href: APK }, t('Android აპის ჩამოტვირთვა')));
    }
    const server = await api('/api/push/status');
    if (id !== renderId) return;
    const maker = String(phone.maker || '').toLowerCase();
    note.textContent = t('ყველა სტრიქონზე უნდა იყოს ✓. ✕-ზე დააჭირე და ტელეფონში ჩართე.');
    list.replaceChildren(
      line(phone.notify && phone.messages, 'შეტყობინების ნებართვა', open('notify')),
      line(phone.calls, 'ზარის ხმა და ბანერი', open('notify')),
      line(phone.battery, 'ბატარეის შეზღუდვა მოხსნილია', open('battery')),
      // ავტოგაშვებას აპი ვერ ამოწმებს, ამიტომ ყოველთვის „!“-ით ჩანს.
      /xiaomi|redmi|poco|oppo|realme|oneplus|vivo|huawei|honor/.test(maker) ? line(null, 'ავტოგაშვება (Autostart) ჩართე', open('autostart')) : null,
      /xiaomi|redmi|poco/.test(maker) ? line(null, '„სხვა ნებართვები“: დაბლოკილ ეკრანზე ჩვენება', open('miui')) : null,
      line(phone.fullscreen, 'ზარი მთელ ეკრანზე', open('fullscreen')),
      line(phone.media, 'მიკროფონი და კამერა', open('media')),
      line((server.configured || phone.direct) && server.registered && server.level >= 2, 'სერვერი ამ ტელეფონს იცნობს', async () => { enablePush(); if (phoneStatus()?.error) await useDirect(); setTimeout(() => paint().catch(() => {}), 2000); }));
    list.hidden = false;
    const problem = !server.configured ? t('სერვერზე შეტყობინებები გამორთულია.') : phone.error || server.error;
    if (phone.direct && server.registered) note.textContent = t('Google-თან კავშირი არ არის, ამიტომ შეტყობინებები Nubo-დან პირდაპირ მოდის. ჩართე ავტოგაშვებაც.');
    else if (problem) note.textContent = `${t('შეცდომა')}: ${problem}`;
    tests.replaceChildren(
      el('button', { type: 'button', className: 'primary pill', onclick: test(false) }, t('სატესტო შეტყობინება')),
      el('button', { type: 'button', className: 'primary pill', onclick: test(true) }, t('სატესტო ზარი')));
  }
  view = { refresh: paint };
  await paint();
}
