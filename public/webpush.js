'use strict';
// ---- აიფონი და ბრაუზერი: „მთავარ ეკრანზე დამატება“ და შეტყობინებები (Web Push) ----
const WebPush = (() => {
  const ios = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const installed = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
  const supported = !inApp() && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  let active = false; // ეს მოწყობილობა გამოწერილია

  const bytes = (key) => Uint8Array.from(atob(key.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
  async function registration() {
    await navigator.serviceWorker.register('/sw.js');
    return navigator.serviceWorker.ready;
  }
  const current = async () => (await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription()) || null;
  async function save(sub) {
    const data = sub.toJSON();
    await api('/api/webpush', { method: 'POST', body: { endpoint: data.endpoint, keys: data.keys, lang } });
    active = true;
    sendPresence();
  }
  // შესვლისას: ადრე ჩართული გამოწერა ახალ სესიას მიებმება.
  async function sync() {
    if (!supported || Notification.permission !== 'granted') return;
    try { const sub = await current(); if (sub) await save(sub); } catch { /* შემდეგ გახსნაზე */ }
  }
  // ღილაკზე დაჭერიდან უნდა გამოიძახო: აიფონი სხვანაირად ნებართვას არ კითხულობს.
  async function enable() {
    if (await Notification.requestPermission() !== 'granted') throw new Error(t('ნებართვა არ არის. ჩართე ტელეფონის პარამეტრებში: შეტყობინებები → Nubo.'));
    const { key } = await api('/api/webpush/key');
    const ready = await registration();
    let sub = await ready.pushManager.getSubscription();
    // სერვერის გასაღები შეიცვალა: ძველი გამოწერა აღარ გამოდგება.
    const old = sub?.options.applicationServerKey;
    if (old && String(new Uint8Array(old)) !== String(bytes(key))) { await sub.unsubscribe(); sub = null; }
    sub ||= await ready.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(key) });
    await save(sub);
  }
  async function disable() {
    const sub = await current();
    if (sub) {
      await api('/api/webpush/off', { method: 'POST', body: { endpoint: sub.endpoint } });
      await sub.unsubscribe();
    }
    active = false;
  }
  // გასვლისას: სხვისი შეტყობინება ამ ტელეფონზე არ უნდა მოვიდეს.
  function forget() {
    active = false;
    if (supported) current().then((sub) => sub?.unsubscribe()).catch(() => {});
  }

  // როგორ დააყენოს აიფონზე.
  const steps = () => el('ol', { className: 'iossteps' },
    el('li', {}, t('გახსენი nubochat.online Safari-ში')),
    el('li', {}, t('დააჭირე „გაზიარების“ ღილაკს (კვადრატი ისრით)')),
    el('li', {}, t('აირჩიე „Add to Home Screen“ (მთავარ ეკრანზე დამატება)')),
    el('li', {}, t('გახსენი Nubo ახალი იკონიდან და შედი ანგარიშში')));
  const howTo = () => sheet([], null, () => el('div', { className: 'iosinstall' }, el('h3', {}, t('Nubo აიფონზე')), steps()));
  // აიფონის ბრაუზერში, სანამ არ დააყენებს.
  const needsInstall = () => ios && !installed && !inApp();
  // დაყენებულ აპში, სანამ შეტყობინებები არ ჩაურთავს.
  const needsEnable = () => supported && installed && Notification.permission === 'default';

  // „შეტყობინებები და ზარები“ გვერდი აიფონზე და ბრაუზერში.
  async function screen(id, note, list, tests) {
    list.hidden = true;
    if (needsInstall()) {
      note.textContent = t('აიფონზე შეტყობინებები მოვა, თუ Nubo-ს მთავარ ეკრანზე დაამატებ.');
      return tests.replaceChildren(steps());
    }
    if (!supported) {
      note.textContent = ios ? t('შეტყობინებებს iOS 16.4 ან უფრო ახალი სჭირდება.') : t('ეს ბრაუზერი შეტყობინებებს ვერ იღებს.');
      return tests.replaceChildren();
    }
    const on = Notification.permission === 'granted' && !!(await current().catch(() => null));
    if (id !== renderId) return;
    note.textContent = on ? t('შეტყობინებები ჩართულია. დახურულ აპზეც მოვა.') : t('ჩართე, რომ ახალი წერილი და ზარი დახურულ აპზეც მოგივიდეს.');
    const again = () => screen(id, note, list, tests);
    const button = (label, run, kind = 'primary pill') => el('button', { type: 'button', className: kind, onclick: () => run().catch((e) => toast(e.message)) }, t(label));
    tests.replaceChildren(...(on ? [
      button('სატესტო შეტყობინება', async () => {
        await api('/api/push/test', { method: 'POST', body: { later: true } });
        toast(t('10 წამში მოვა. ახლა დახურე აპი ან ჩააქვრე ეკრანი.'));
      }),
      button('შეტყობინებების გამორთვა', async () => { await disable(); await again(); }),
    ] : [button('შეტყობინებების ჩართვა', async () => { await enable(); await again(); })]));
  }

  if (ios && !inApp()) {
    // ველში შეხებისას აიფონი გვერდს აღარ ადიდებს; თითებით გადიდება ისევ მუშაობს.
    document.querySelector('meta[name=viewport]').content += ',maximum-scale=1';
    // კლავიატურა აიფონზე გვერდს ფარავს: სიმაღლეს ხილულ ნაწილს ვუთანაბრებთ.
    visualViewport?.addEventListener('resize', () => {
      const covered = window.innerHeight - visualViewport.height > 120;
      app.style.height = covered ? `${visualViewport.height}px` : '';
      if (covered) window.scrollTo(0, 0);
    });
  }
  // ღია აპი სერვერს ეხმიანება, რომ ამ დროს ზედმეტი შეტყობინება არ მოვიდეს.
  setInterval(() => { if (active && !document.hidden) sendPresence(); }, 15000);
  // შეტყობინებაზე შეხება, როცა აპი უკვე ღიაა.
  navigator.serviceWorker?.addEventListener('message', (e) => { if (e.data?.type === 'open' && /^#\/((chat|group)\/\d+)?$/.test(e.data.hash)) location.hash = e.data.hash; });

  return { sync, enable, forget, screen, howTo, needsInstall, needsEnable, ios, installed };
})();
