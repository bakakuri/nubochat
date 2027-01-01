'use strict';
// ---- QR კოდი (ბაიტის რეჟიმი, დონე M, ვერსიები 1–6) და მეგობრის დამატება ----
// [მონაცემის ბაიტები, შემოწმების ბაიტები ბლოკზე, ბლოკები]
const QR_TABLE = [[16, 10, 1], [28, 16, 1], [44, 26, 1], [64, 18, 2], [86, 24, 2], [108, 16, 4]];

function qrMatrix(text) {
  const bytes = new TextEncoder().encode(text);
  const version = QR_TABLE.findIndex(([data]) => bytes.length + 2 <= data) + 1;
  if (!version) throw new Error('QR: text too long');
  const [capacity, ecLength, blocks] = QR_TABLE[version - 1];
  // რეჟიმი 0100, სიგრძე, ბაიტები, დასასრული, შევსება.
  let bits = '0100' + bytes.length.toString(2).padStart(8, '0') + [...bytes].map((b) => b.toString(2).padStart(8, '0')).join('') + '0000';
  const data = [];
  for (let i = 0; i < bits.length; i += 8) data.push(parseInt(bits.slice(i, i + 8), 2));
  for (let pad = 0; data.length < capacity; pad++) data.push(pad % 2 ? 0x11 : 0xEC);

  // რიდ-სოლომონის კოდი GF(256)-ზე.
  const exp = [], log = [];
  for (let i = 0, x = 1; i < 255; i++) { exp[i] = x; log[x] = i; x <<= 1; if (x > 255) x ^= 0x11D; }
  const mul = (a, b) => (a && b ? exp[(log[a] + log[b]) % 255] : 0);
  let gen = [1];
  for (let i = 0; i < ecLength; i++) {
    const next = [...gen, 0];
    for (let j = 0; j < gen.length; j++) next[j + 1] ^= mul(gen[j], exp[i]);
    gen = next;
  }
  const size = capacity / blocks;
  const parts = Array.from({ length: blocks }, (_, b) => data.slice(b * size, (b + 1) * size));
  const checks = parts.map((part) => {
    const rest = new Array(ecLength).fill(0);
    for (const byte of part) {
      const f = byte ^ rest.shift();
      rest.push(0);
      for (let j = 0; j < ecLength; j++) rest[j] ^= mul(gen[j + 1], f);
    }
    return rest;
  });
  const words = [];
  for (let i = 0; i < size; i++) for (const p of parts) words.push(p[i]);
  for (let i = 0; i < ecLength; i++) for (const c of checks) words.push(c[i]);

  const n = version * 4 + 17;
  const grid = Array.from({ length: n }, () => new Array(n).fill(null)); // null = მონაცემის ადგილი
  const set = (r, c, v) => { if (r >= 0 && c >= 0 && r < n && c < n) grid[r][c] = v ? 1 : 0; };
  for (const [top, left] of [[0, 0], [0, n - 7], [n - 7, 0]]) {
    for (let r = -1; r <= 7; r++) for (let c = -1; c <= 7; c++) {
      const d = Math.max(Math.abs(r - 3), Math.abs(c - 3));
      set(top + r, left + c, d !== 2 && d !== 4);
    }
  }
  if (version > 1) {
    const at = n - 7;
    for (let r = -2; r <= 2; r++) for (let c = -2; c <= 2; c++) set(at + r, at + c, Math.max(Math.abs(r), Math.abs(c)) !== 1);
  }
  for (let i = 8; i < n - 8; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
  // ფორმატის ინფორმაციის ადგილები.
  const formatCells = [
    [[8, 0], [8, 1], [8, 2], [8, 3], [8, 4], [8, 5], [8, 7], [8, 8], [7, 8], [5, 8], [4, 8], [3, 8], [2, 8], [1, 8], [0, 8]],
    [[n - 1, 8], [n - 2, 8], [n - 3, 8], [n - 4, 8], [n - 5, 8], [n - 6, 8], [n - 7, 8], [8, n - 8], [8, n - 7], [8, n - 6], [8, n - 5], [8, n - 4], [8, n - 3], [8, n - 2], [8, n - 1]],
  ];
  for (const cells of formatCells) for (const [r, c] of cells) set(r, c, 0);
  set(n - 8, 8, 1);

  const free = [];
  for (let right = n - 1, up = true; right > 0; right -= 2, up = !up) {
    if (right === 6) right = 5;
    for (let i = 0; i < n; i++) {
      const r = up ? n - 1 - i : i;
      for (const c of [right, right - 1]) if (grid[r][c] === null) free.push([r, c]);
    }
  }
  const stream = words.map((w) => w.toString(2).padStart(8, '0')).join('');

  const MASKS = [(r, c) => (r + c) % 2 === 0, (r) => r % 2 === 0, (r, c) => c % 3 === 0, (r, c) => (r + c) % 3 === 0,
    (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0, (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0,
    (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0, (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0];
  function build(mask) {
    const m = grid.map((row) => row.slice());
    free.forEach(([r, c], i) => { m[r][c] = (stream[i] === '1') !== MASKS[mask](r, c) ? 1 : 0; });
    // დონე M = 00, შემდეგ ნიღაბი; BCH(15,5) და საერთო ნიღაბი.
    let rem = mask << 10;
    for (let i = 14; i >= 10; i--) if (rem & (1 << i)) rem ^= 0x537 << (i - 10);
    const format = ((mask << 10) | rem) ^ 0x5412;
    for (const cells of formatCells) cells.forEach(([r, c], i) => { m[r][c] = (format >> (14 - i)) & 1; });
    return m;
  }
  // რაც ნაკლები „ჯარიმაა“, მით ადვილად იკითხება.
  function penalty(m) {
    let score = 0, dark = 0;
    const lines = [...m, ...m.map((_, c) => m.map((row) => row[c]))];
    for (const line of lines) {
      for (let i = 0, run = 1; i < n; i++, run++) {
        if (i === n - 1 || line[i] !== line[i + 1]) { if (run >= 5) score += run - 2; run = 0; }
      }
      const s = line.join('');
      for (const pattern of ['10111010000', '00001011101']) for (let i = s.indexOf(pattern); i >= 0; i = s.indexOf(pattern, i + 1)) score += 40;
    }
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
      dark += m[r][c];
      if (r && c && m[r][c] === m[r - 1][c] && m[r][c] === m[r][c - 1] && m[r][c] === m[r - 1][c - 1]) score += 3;
    }
    return score + Math.floor(Math.abs((dark * 20) / (n * n) - 10)) * 10;
  }
  return MASKS.map((_, i) => build(i)).map((m) => [penalty(m), m]).sort((a, b) => a[0] - b[0])[0][1];
}

function qrCanvas(text, label) {
  const m = qrMatrix(text);
  const unit = 10, quiet = 4, n = m.length + quiet * 2;
  const canvas = el('canvas', { width: n * unit, height: n * unit, className: 'qr', role: 'img', 'aria-label': label });
  const g = canvas.getContext('2d');
  g.fillStyle = '#fff';
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.fillStyle = '#15142B';
  m.forEach((row, r) => row.forEach((v, c) => { if (v) g.fillRect((c + quiet) * unit, (r + quiet) * unit, unit, unit); }));
  return canvas;
}

const addLink = (username) => `${location.origin}/#/add/${username}`;

function qrScreen() {
  const link = addLink(me.username);
  const share = async () => {
    try {
      if (navigator.share) return await navigator.share({ title: 'Nubo', text: t('დამამატე Nubo-ში'), url: link });
      await navigator.clipboard.writeText(link);
      toast(t('დაკოპირდა'));
    } catch (e) { if (e.name !== 'AbortError') toast(t('ვერ დაკოპირდა')); }
  };
  app.replaceChildren(subhead('#/settings', t('ჩემი QR კოდი')), el('div', { className: 'scroll' }, el('div', { className: 'qrbox' },
    qrCanvas(link, t('ჩემი QR კოდი')), el('b', {}, me.name), el('span', {}, `@${me.username}`),
    el('p', {}, t('მეგობარმა ტელეფონის კამერით დაასკანეროს, ან ლინკი გაუგზავნე.')),
    el('p', { className: 'link' }, link),
    el('button', { type: 'button', className: 'gradient', onclick: share }, t('ლინკის გაზიარება'))), illo('qr', 'center')));
}

// ლინკიდან შემოსვლა: შესვლამდე ვიმახსოვრებთ, შესვლის შემდეგ ვხსნით საუბარს.
const pendingAdd = {
  get: () => { try { return sessionStorage.getItem('nubo-add'); } catch { return null; } },
  set: (v) => { try { if (v) sessionStorage.setItem('nubo-add', v); else sessionStorage.removeItem('nubo-add'); } catch { /* კერძო რეჟიმი */ } },
};
async function addScreen(id, username) {
  pendingAdd.set(null);
  const { users } = await api(`/api/users?q=${encodeURIComponent(username)}`);
  if (id !== renderId) return;
  const found = users.find((u) => u.username === username);
  if (!found) toast(username === me.username ? t('ეს შენი კოდია') : t('მომხმარებელი ვერ მოიძებნა'));
  history.replaceState(null, '', found ? `#/chat/${found.id}` : '#/');
  render();
}
