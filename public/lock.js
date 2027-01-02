'use strict';
// ---- აპის ჩაკეტვა PIN-ით (და Android აპში თითის ანაბეჭდით) ----
// ეს ეკრანის საკეტია ამ მოწყობილობაზე: PIN-ის მხოლოდ ანაბეჭდი ინახება, სერვერზე არაფერი მიდის.
const Lock = (() => {
  const KEY = 'nubo-lock';
  const DELAYS = [[0, 'მაშინვე'], [60, '1 წუთში'], [300, '5 წუთში']];
  let screen = null;
  let hiddenAt = 0;
  let picking = 0; // ფაილის ასარჩევად გასვლა აპს არ კეტავს
  let frozen = [];

  const read = () => { try { return JSON.parse(localStorage.getItem(KEY)); } catch { return null; } };
  const write = (value) => {
    try { if (value) localStorage.setItem(KEY, JSON.stringify(value)); else localStorage.removeItem(KEY); } catch { toast(t('ამ ბრაუზერში ჩაკეტვა ვერ შეინახა')); }
    window.NuboNative?.lockState?.(!!value);
  };
  const hex = (bytes) => Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, '0')).join('');
  async function digest(pin, salt) {
    const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits']);
    return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: new TextEncoder().encode(salt), iterations: 150000 }, base, 256));
  }
  const canFinger = () => !!window.NuboNative?.canBiometric?.();

  // ციფრების კლავიატურა; done(pin) აბრუნებს შეცდომის ტექსტს ან null-ს.
  function pad(title, { done, cancel, finger, footer }) {
    let pin = '';
    let busy = false;
    const dots = el('div', { className: 'lockdots', 'aria-live': 'polite' });
    const note = el('p', { className: 'locknote', role: 'alert' });
    const paint = () => { dots.textContent = pin.length ? '●'.repeat(pin.length) : '○○○○'; };
    const submit = async () => {
      if (busy || pin.length < 4) { if (!busy) note.textContent = t('PIN მინიმუმ 4 ციფრია'); return; }
      busy = true;
      const error = await done(pin);
      busy = false;
      pin = '';
      paint();
      note.textContent = error || '';
    };
    const press = (d) => { if (!busy && pin.length < 8) { pin += d; note.textContent = ''; paint(); } };
    const erase = () => { pin = pin.slice(0, -1); paint(); };
    const key = (label, onclick, name) => el('button', { type: 'button', className: 'lockkey', onclick, ...(name ? { 'aria-label': t(name) } : {}) }, label);
    const node = el('div', { className: 'lockscreen', role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
      el('img', { src: '/icon-192.png', alt: '' }), el('h2', {}, title), dots, note,
      el('div', { className: 'lockpad' }, ...['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => key(d, () => press(d))),
        finger ? key('☝', finger, 'თითის ანაბეჭდი') : el('span'), key('0', () => press('0')), key('⌫', erase, 'წაშლა')),
      el('button', { type: 'button', className: 'lockok', onclick: submit }, t('დადასტურება')),
      cancel ? el('button', { type: 'button', className: 'lockmore', onclick: cancel }, t('გაუქმება')) : null, footer || null);
    node.keys = (e) => {
      if (/^\d$/.test(e.key)) press(e.key); else if (e.key === 'Backspace') erase(); else if (e.key === 'Enter') submit(); else return;
      e.preventDefault();
    };
    paint();
    return node;
  }
  function show(node) {
    close();
    screen = node;
    // დანარჩენი გვერდი უმოქმედოა; მიმდინარე ზარი ზემოდან რჩება.
    frozen = [...document.body.children].filter((n) => n.tagName !== 'SCRIPT' && !n.classList.contains('callui'));
    for (const n of frozen) n.inert = true;
    document.activeElement?.blur?.();
    document.body.append(node);
  }
  function close() {
    screen?.remove();
    screen = null;
    for (const n of frozen) n.inert = false;
    frozen = [];
  }
  addEventListener('keydown', (e) => { if (screen) screen.keys(e); });

  const finger = () => window.NuboNative?.biometric?.();
  window.nuboBiometric = (ok) => { if (ok && screen?.dataset.locked && read()?.finger) close(); };

  function lock() {
    const saved = read();
    if (!saved || screen?.dataset.locked) return;
    const useFinger = saved.finger && canFinger();
    const node = pad(t('Nubo ჩაკეტილია'), {
      finger: useFinger ? finger : null,
      done: async (pin) => {
        const now = read();
        if (!now) { close(); return null; }
        const wait = Math.ceil(((now.until || 0) - Date.now()) / 1000);
        if (wait > 0) return t('სცადე {n} წამში', { n: wait });
        if (await digest(pin, now.salt) === now.hash) { write({ ...now, fails: 0, until: 0 }); close(); return null; }
        const fails = (now.fails || 0) + 1;
        // ყოველი მეხუთე შეცდომის მერე ცდა იყინება, სულ უფრო დიდხანს.
        write({ ...now, fails, until: fails % 5 ? 0 : Date.now() + 30000 * (fails / 5) });
        return t('PIN არასწორია');
      },
      footer: el('button', { type: 'button', className: 'lockmore', onclick: () => sheetOver() }, t('PIN დამავიწყდა')),
    });
    node.dataset.locked = '1';
    show(node);
    if (useFinger && !document.hidden) finger();
  }
  // დავიწყებული PIN: ანგარიშიდან გასვლა; შესვლას ისევ პაროლი დასჭირდება.
  function sheetOver() {
    const box = el('div', { className: 'lockask' }, el('p', {}, t('გახვალ ანგარიშიდან და თავიდან პაროლით შეხვალ.')),
      el('button', { type: 'button', className: 'lockok', onclick: async () => {
        try { await api('/api/logout', { method: 'POST' }); clear(); signedOut(); } catch (e) { toast(e.message); }
      } }, t('გასვლა')),
      el('button', { type: 'button', className: 'lockmore', onclick: () => box.remove() }, t('გაუქმება')));
    screen?.append(box);
  }
  function clear() {
    if (read()) write(null);
    if (screen) close();
  }
  // სხვა ანგარიში შევიდა ამ მოწყობილობაზე — ძველი საკეტი მას არ ეხება.
  function check(userId) {
    const saved = read();
    if (saved && saved.user !== userId) clear();
    else window.NuboNative?.lockState?.(!!saved);
  }

  // ---- პარამეტრები ----
  function newPin(done) {
    let first = '';
    const ask = (title) => show(pad(title, {
      cancel: close,
      done: async (pin) => {
        if (!first) { first = pin; ask(t('გაიმეორე PIN')); return null; }
        if (pin !== first) { first = ''; ask(t('ახალი PIN')); toast(t('PIN არ დაემთხვა')); return null; }
        const salt = hex(crypto.getRandomValues(new Uint8Array(16)));
        const hash = await digest(pin, salt);
        close();
        done({ salt, hash });
        return null;
      },
    }));
    ask(t('ახალი PIN'));
  }
  function confirmPin(title, done) {
    show(pad(title, {
      cancel: close,
      done: async (pin) => {
        const now = read();
        if (await digest(pin, now.salt) !== now.hash) return t('PIN არასწორია');
        close();
        done();
        return null;
      },
    }));
  }
  function settings() {
    const saved = read();
    if (!saved) {
      return sheet([[t('PIN-ის დაყენება'), () => newPin((pin) => {
        write({ user: me.id, ...pin, delay: 60, finger: canFinger() });
        toast(t('აპის ჩაკეტვა ჩაირთო'));
      })]], t('აპის გახსნისას PIN დაგჭირდება (Android აპში თითის ანაბეჭდიც). შეტყობინებებში ტექსტი აღარ გამოჩნდება.'));
    }
    const change = (next) => () => { write({ ...read(), ...next }); settings(); };
    sheet([
      ...DELAYS.map(([seconds, label]) => [`${saved.delay === seconds ? '✓ ' : ''}${t('ჩაკეტვა: {when}', { when: t(label) })}`, change({ delay: seconds })]),
      ...(canFinger() ? [[`${saved.finger ? '✓ ' : ''}${t('თითის ანაბეჭდი')}`, change({ finger: !saved.finger })]] : []),
      [t('PIN-ის შეცვლა'), () => confirmPin(t('ძველი PIN'), () => newPin((pin) => { write({ ...read(), ...pin, fails: 0, until: 0 }); toast(t('PIN შეიცვალა')); }))],
      [t('ჩაკეტვის გამორთვა'), () => confirmPin(t('შეიყვანე PIN'), () => { write(null); toast(t('აპის ჩაკეტვა გამოირთო')); }), true],
    ], t('აპის ჩაკეტვა ჩართულია'));
  }

  addEventListener('click', (e) => { if (e.target.type === 'file') picking = Date.now(); }, true);
  document.addEventListener('visibilitychange', () => {
    const saved = read();
    if (!saved) return;
    const skip = picking && Date.now() - picking < 300000;
    if (document.hidden) {
      hiddenAt = Date.now();
      // „მაშინვე“: ბოლო აპების სიაშიც საკეტი ჩანს.
      if (saved.delay === 0 && !skip) lock();
      return;
    }
    picking = 0;
    if (screen?.dataset.locked) { if (saved.finger && canFinger()) finger(); return; }
    if (!skip && hiddenAt && Date.now() - hiddenAt >= saved.delay * 1000) lock();
    hiddenAt = 0;
  });

  lock(); // გახსნისთანავე, სანამ რამე გამოჩნდება
  return { settings, check, clear, active: () => !!read() };
})();
