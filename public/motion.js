'use strict';
// მშვიდი ანიმაციები: ცურავი ფონი, გვერდების გადასვლა, წერილის გაჩენა, რეაქციების აფრენა.
const Motion = (() => {
  const root = document.documentElement;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let on = true;
  try { on = localStorage.getItem('nubo-motion') !== 'off'; } catch { /* ჩართული */ }
  root.classList.toggle('still', !on);
  const active = () => on && !reduced.matches && !document.hidden;
  function set(value) {
    on = value;
    root.classList.toggle('still', !on);
    try { localStorage.setItem('nubo-motion', on ? 'on' : 'off'); } catch { /* მხოლოდ ამ გახსნაზე */ }
  }
  // ფონზე აპი არ უნდა ხარჯავდეს ბატარეას.
  document.addEventListener('visibilitychange', () => root.classList.toggle('away', document.hidden));

  // ---- ფონი: ფერადი ნათებები, ღრუბლები, ბუშტები და ქაღალდის თვითმფრინავი ----
  const layer = el('div', { className: 'sky-layer', 'aria-hidden': 'true' },
    ...[1, 2, 3].map((n) => el('i', { className: `orb o${n}` })),
    ...[1, 2].map((n) => el('img', { className: `drift d${n}`, src: '/cloud.webp', alt: '' })),
    ...Array.from({ length: 12 }, (_, i) => el('i', { className: `mote m${i + 1}` })),
    el('img', { className: 'flyer', src: '/plane.webp', alt: '' }));

  // ---- გვერდის გაჩენა ----
  let shown = null;
  let timer = 0;
  function enter() {
    clearTimeout(timer);
    app.classList.remove('entering');
    void app.offsetWidth; // ანიმაცია თავიდან რომ დაიწყოს
    app.classList.add('entering');
    timer = setTimeout(() => app.classList.remove('entering'), 1200);
  }
  new MutationObserver(() => {
    const screen = [...app.children].some((c) => c !== layer);
    if (!screen) return;
    if (layer.parentNode !== app) app.append(layer);
    const route = location.hash.replace(/^#\/?$/, '') + (app.classList.contains('sky') ? '*' : '');
    if (route !== shown) { shown = route; enter(); }
  }).observe(app, { childList: true });

  // ---- ახალი წერილი ----
  function pop(node, mine) {
    const names = ['pop', mine ? 'pop-mine' : 'pop-theirs'];
    node.classList.add(...names);
    setTimeout(() => node.classList.remove(...names), 700);
  }
  // ---- რეაქცია: პატარა ემოჯები მაღლა მიფრინავს ----
  function burst(from, emoji) {
    if (!active() || !from) return;
    const r = from.getBoundingClientRect();
    if (!r.width) return;
    for (let i = 1; i <= 7; i++) {
      const bit = el('span', { className: `burst b${i}`, 'aria-hidden': 'true' }, emoji);
      bit.style.left = `${r.left + Math.min(r.width / 2, 24)}px`;
      bit.style.top = `${r.top}px`;
      document.body.append(bit);
      setTimeout(() => bit.remove(), 2000);
    }
  }
  // ---- გაგზავნა: თვითმფრინავი აფრინდება ----
  function sent(from) {
    if (!active() || !from) return;
    const r = from.getBoundingClientRect();
    const plane = el('img', { className: 'sentplane', src: '/plane.webp', alt: '', 'aria-hidden': 'true' });
    plane.style.left = `${r.right - 66}px`;
    plane.style.top = `${r.top - 6}px`;
    document.body.append(plane);
    setTimeout(() => plane.remove(), 1400);
  }
  return { get on() { return on; }, set, pop, burst, sent };
})();
