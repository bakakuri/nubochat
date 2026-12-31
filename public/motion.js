'use strict';
// მშვიდი ანიმაციები: ცურავი ფონი, გვერდების გადასვლა, წერილის გაჩენა, რეაქციების აფრენა.
const Motion = (() => {
  const root = document.documentElement;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let on = true;
  try { on = localStorage.getItem('nubo-motion') !== 'off'; } catch { /* ჩართული */ }
  root.classList.toggle('still', !on);
  // რა არის ჩართული საიტზე (ადმინი ცვლის).
  let design = { snow: false, snowLevel: 2, newyear: false, orbs: true, clouds: true, bubbles: true, plane: true, transitions: true, chat: true, details: true };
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

  // ---- საახალწლო: ნაძვი, თოვლის კაცი, საჩუქრები და ფოიერვერკი (ადმინიდან) ----
  const holiday = el('div', { className: 'holiday', 'aria-hidden': 'true' },
    ...['tree', 'gifts', 'snowman'].map((n) => el('img', { className: n, src: `/art-${n}.webp`, alt: '' })),
    ...[1, 2, 3].map((n) => el('img', { className: `firework f${n}`, src: '/art-fireworks.webp', alt: '' })));
  function paintHoliday() {
    root.classList.toggle('newyear', !!design.newyear);
    if (!design.newyear) holiday.remove();
    else if (holiday.parentNode !== app && app.childElementCount) app.append(holiday);
  }

  // ---- გვერდის გაჩენა ----
  let shown = null;
  let timer = 0;
  function enter() {
    clearTimeout(timer);
    app.classList.remove('entering');
    if (!design.transitions) return;
    void app.offsetWidth; // ანიმაცია თავიდან რომ დაიწყოს
    app.classList.add('entering');
    timer = setTimeout(() => app.classList.remove('entering'), 1200);
  }
  new MutationObserver(() => {
    const screen = [...app.children].some((c) => c !== layer && c !== holiday);
    if (!screen) return;
    if (layer.parentNode !== app) app.append(layer);
    paintHoliday();
    const route = location.hash.replace(/^#\/?$/, '') + (app.classList.contains('sky') ? '*' : '');
    if (route !== shown) { shown = route; enter(); }
  }).observe(app, { childList: true });

  // ---- ახალი წერილი ----
  function pop(node, mine) {
    if (!design.chat) return;
    const names = ['pop', mine ? 'pop-mine' : 'pop-theirs'];
    node.classList.add(...names);
    setTimeout(() => node.classList.remove(...names), 700);
  }
  // ---- რეაქცია: პატარა ემოჯები მაღლა მიფრინავს ----
  function burst(from, emoji) {
    if (!active() || !design.chat || !from) return;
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
    if (!active() || !design.chat || !from) return;
    const r = from.getBoundingClientRect();
    const plane = el('img', { className: 'sentplane', src: '/plane.webp', alt: '', 'aria-hidden': 'true' });
    plane.style.left = `${r.right - 66}px`;
    plane.style.top = `${r.top - 6}px`;
    document.body.append(plane);
    setTimeout(() => plane.remove(), 1400);
  }
  // ---- თოვლი: ფიფქები აპის ზემოდან ცვივა, შეხებას ხელს არ უშლის ----
  const snow = el('div', { className: 'snow', 'aria-hidden': 'true' });
  const FLAKES = [26, 50, 85];
  const rand = (from, to) => from + Math.random() * (to - from);
  function flake(i) {
    const star = i % 4 === 0; // მეოთხედი ნამდვილი ფიფქია, დანარჩენი წერტილი
    const node = el('i', { className: star ? 'flake star' : 'flake' }, star ? '❄' : null);
    const size = star ? rand(10, 18) : rand(4, 9);
    const fall = rand(9, 19);
    const set = (k, v) => node.style.setProperty(k, v);
    set('--x', `${rand(0, 100).toFixed(1)}%`);
    set('--size', `${size.toFixed(1)}px`);
    set('--fall', `${fall.toFixed(1)}s`);
    set('--delay', `${-rand(0, fall).toFixed(1)}s`); // ეკრანი თავიდანვე სავსეა
    set('--sway', `${rand(12, 46).toFixed(0)}px`);
    set('--turn', `${rand(2.5, 5.5).toFixed(1)}s`);
    set('--alpha', rand(0.55, 0.95).toFixed(2));
    return node;
  }
  function paintSnow() {
    const count = design.snow ? FLAKES[design.snowLevel - 1] : 0;
    if (!count) return snow.remove();
    if (snow.childElementCount !== count) snow.replaceChildren(...Array.from({ length: count }, (_, i) => flake(i)));
    if (!snow.isConnected) document.body.append(snow);
  }

  // ---- დიზაინის პარამეტრები ადმინიდან ----
  const SWITCHES = ['orbs', 'clouds', 'bubbles', 'plane', 'transitions', 'chat', 'details'];
  function apply(next) {
    design = { ...design, ...next };
    for (const key of SWITCHES) root.classList.toggle(`no-${key}`, !design[key]);
    paintSnow();
    paintHoliday();
    try { localStorage.setItem('nubo-design', JSON.stringify(design)); } catch { /* შემდეგ გახსნაზე სერვერიდან */ }
  }
  const load = () => api('/api/design').then(apply).catch(() => {});
  try { apply(JSON.parse(localStorage.getItem('nubo-design')) || {}); } catch { /* ნაგულისხმევი */ }
  load();

  return { get on() { return on; }, get design() { return design; }, set, pop, burst, sent, apply, load };
})();
