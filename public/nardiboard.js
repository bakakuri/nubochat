'use strict';
// ---- ნარდის დაფა (canvas): ქვები, კამათელი, ეფექტები, ხმა ----
const NardiFx = (() => {
  // ხმები თავად ბრაუზერში იქმნება, ფაილები არ სჭირდება.
  let audio = null;
  const muted = () => { try { return localStorage.getItem('nubo-nardi-mute') === '1'; } catch { return false; } };
  const setMuted = (on) => { try { localStorage.setItem('nubo-nardi-mute', on ? '1' : '0'); } catch { /* პირადი რეჟიმი */ } };
  function unlock() {
    try {
      audio ||= new (window.AudioContext || window.webkitAudioContext)();
      if (audio.state === 'suspended') audio.resume();
    } catch { audio = null; }
  }
  function tone(freq, length, type = 'sine', volume = 0.2, delay = 0, to = freq) {
    if (!audio || muted()) return;
    const at = audio.currentTime + delay;
    const osc = audio.createOscillator();
    const gain = audio.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, at);
    osc.frequency.exponentialRampToValueAtTime(Math.max(30, to), at + length);
    gain.gain.setValueAtTime(volume, at);
    gain.gain.exponentialRampToValueAtTime(0.001, at + length);
    osc.connect(gain).connect(audio.destination);
    osc.start(at);
    osc.stop(at + length);
  }
  function noise(length, volume = 0.25, delay = 0, freq = 2000) {
    if (!audio || muted()) return;
    const buffer = audio.createBuffer(1, Math.ceil(audio.sampleRate * length), audio.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length) ** 2;
    const src = audio.createBufferSource();
    const filter = audio.createBiquadFilter();
    const gain = audio.createGain();
    src.buffer = buffer;
    filter.type = 'bandpass';
    filter.frequency.value = freq;
    gain.gain.value = volume;
    src.connect(filter).connect(gain).connect(audio.destination);
    src.start(audio.currentTime + delay);
  }
  const sounds = {
    dice() { for (let i = 0; i < 7; i++) noise(0.05, 0.5 - i * 0.04, i * 0.09 + Math.random() * 0.03, 2500 + Math.random() * 1500); },
    step() { tone(330, 0.09, 'triangle', 0.25, 0, 150); noise(0.04, 0.25, 0, 1200); },
    pick() { tone(520, 0.07, 'sine', 0.12, 0, 760); },
    hit() { noise(0.25, 0.7, 0, 500); tone(160, 0.35, 'sawtooth', 0.22, 0, 45); },
    off() { tone(660, 0.12, 'square', 0.08); tone(990, 0.18, 'square', 0.08, 0.08); },
    turn() { tone(587, 0.12, 'sine', 0.15); tone(880, 0.2, 'sine', 0.15, 0.1); },
    double() { [523, 659, 784].forEach((f, i) => tone(f, 0.12, 'square', 0.09, i * 0.07)); },
    win() { [523, 659, 784, 1047, 784, 1047].forEach((f, i) => tone(f, 0.22, 'square', 0.1, i * 0.12)); },
    lose() { [392, 330, 262, 196].forEach((f, i) => tone(f, 0.3, 'triangle', 0.18, i * 0.18)); },
    no() { tone(200, 0.12, 'square', 0.08, 0, 150); },
  };
  const play = (name) => { sounds[name]?.(); if (name === 'hit') navigator.vibrate?.([60, 40, 90]); };
  return { unlock, play, muted, setMuted };
})();

const NardiBoard = (() => {
  const R = NardiRules;
  const THEMES = {
    neon: {
      back: ['#2A1B5E', '#0C0A24'], frame: ['#7A5CFF', '#21D4FD'], field: 'rgba(8,6,28,.55)', bar: 'rgba(122,92,255,.25)', tray: 'rgba(0,0,0,.35)',
      points: [['#21D4FD', 'rgba(33,212,253,.04)'], ['#FF4FD8', 'rgba(255,79,216,.04)']],
      pieces: [['#FFFFFF', '#9BEBFF', '#2AA9E0'], ['#FFD1A6', '#FF5E7E', '#A3124A']], glow: '#7CFFB2', die: [['#FFFFFF', '#1B1B3A'], ['#FF5E7E', '#FFFFFF']],
    },
    wood: {
      back: ['#8A5528', '#4A2A10'], frame: ['#C98C4B', '#6B3A16'], field: '#D9AE72', bar: '#7A4A20', tray: 'rgba(60,30,8,.45)',
      points: [['#5C2E0E', '#8A4B1E'], ['#F4DDB5', '#E2BD86']],
      pieces: [['#FFFDF6', '#F0E2C2', '#B8A176'], ['#7A6A5E', '#33251D', '#0E0906']], glow: '#2BE58A', die: [['#FFF8EA', '#2B1A0C'], ['#2B1A0C', '#FFF8EA']],
    },
  };
  const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const ease = (x) => 1 - (1 - x) ** 3;
  const both = (x) => (x < 0.5 ? 4 * x ** 3 : 1 - (-2 * x + 2) ** 3 / 2);

  // ---- კამათელი: ნამდვილი კუბი, დატრიალებით ----
  const mul = (a, b) => a.map((row) => [0, 1, 2].map((j) => row[0] * b[0][j] + row[1] * b[1][j] + row[2] * b[2][j]));
  const turn = (m, v) => m.map((row) => row[0] * v[0] + row[1] * v[1] + row[2] * v[2]);
  function around([x, y, z], a) {
    const c = Math.cos(a);
    const s = Math.sin(a);
    const k = 1 - c;
    return [[c + x * x * k, x * y * k - z * s, x * z * k + y * s], [y * x * k + z * s, c + y * y * k, y * z * k - x * s], [z * x * k - y * s, z * y * k + x * s, c + z * z * k]];
  }
  // წახნაგი: ნორმალი და ორი ღერძი; მოპირდაპირე წახნაგების ჯამი 7-ია.
  const FACES = {
    1: [[0, 0, 1], [1, 0, 0], [0, 1, 0]], 6: [[0, 0, -1], [-1, 0, 0], [0, 1, 0]], 2: [[1, 0, 0], [0, 0, -1], [0, 1, 0]],
    5: [[-1, 0, 0], [0, 0, 1], [0, 1, 0]], 3: [[0, -1, 0], [1, 0, 0], [0, 0, 1]], 4: [[0, 1, 0], [1, 0, 0], [0, 0, -1]],
  };
  const PIPS = { 1: [[0, 0]], 2: [[-1, -1], [1, 1]], 3: [[-1, -1], [0, 0], [1, 1]], 4: [[-1, -1], [1, -1], [-1, 1], [1, 1]], 5: [[-1, -1], [1, -1], [0, 0], [-1, 1], [1, 1]], 6: [[-1, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [1, 1]] };
  // რომელი მობრუნებით მოდის საჭირო რიცხვი ჩვენკენ.
  const FRONT = { 1: around([0, 1, 0], 0), 6: around([0, 1, 0], Math.PI), 2: around([0, 1, 0], -Math.PI / 2), 5: around([0, 1, 0], Math.PI / 2), 3: around([1, 0, 0], -Math.PI / 2), 4: around([1, 0, 0], Math.PI / 2) };
  const TILT = mul(around([1, 0, 0], -0.32), around([0, 1, 0], 0.3));

  function drawDie(ctx, x, y, size, m, colors, alpha) {
    const h = size / 2;
    const project = (v) => { const p = turn(m, v); const k = 6 / (6 - p[2]); return [x + p[0] * h * k, y + p[1] * h * k]; };
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.lineJoin = 'round';
    const faces = Object.entries(FACES).map(([value, [n, u, v]]) => ({ value, n, u, v, z: turn(m, n)[2] })).filter((f) => f.z > 0.02).sort((a, b) => a.z - b.z);
    for (const face of faces) {
      const at = (a, b) => project([0, 1, 2].map((i) => face.n[i] + face.u[i] * a + face.v[i] * b));
      const corners = [at(-1, -1), at(1, -1), at(1, 1), at(-1, 1)];
      ctx.beginPath();
      corners.forEach(([px, py], i) => (i ? ctx.lineTo(px, py) : ctx.moveTo(px, py)));
      ctx.closePath();
      ctx.fillStyle = colors[0];
      ctx.strokeStyle = colors[0];
      ctx.lineWidth = size * 0.12;
      ctx.stroke();
      ctx.fill();
      // გვერდითი წახნაგი უფრო მუქია.
      ctx.fillStyle = `rgba(0,0,30,${Math.max(0, 0.42 - face.z * 0.44)})`;
      ctx.fill();
      ctx.fillStyle = colors[1];
      for (const [pu, pv] of PIPS[face.value]) {
        ctx.beginPath();
        for (let i = 0; i <= 12; i++) {
          const a = (i / 12) * Math.PI * 2;
          const [px, py] = at(pu * 0.52 + Math.cos(a) * 0.19, pv * 0.52 + Math.sin(a) * 0.19);
          if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py);
        }
        ctx.fill();
      }
    }
    ctx.restore();
  }

  function create(canvas, { onDown, onMove, onUp }) {
    const ctx = canvas.getContext('2d');
    let theme = 'neon';
    let W = 300;
    let H = 500;
    let geo = null;
    let back = null;
    let sprites = [];
    let scene = { state: R.fresh('short'), viewer: 0, mover: 0, movable: new Set(), selected: null, targets: new Set(), hide: [] };
    let dice = []; // { v, owner, used, x, y, m, from, spin, axis, start, length }
    let diceBadge = '';
    const flying = [];
    let dragged = null;
    let parts = [];
    let shakeUntil = 0;
    let dirty = true;
    let frame = 0;
    let dead = false;

    function layout() {
      const pad = 9;
      const tray = Math.max(22, H * 0.05);
      const top = pad + tray;
      const bottom = H - pad - tray;
      const barH = Math.max(18, (bottom - top) * 0.055);
      const rh = (bottom - top - barH) / 12;
      const left = pad;
      const right = W - pad;
      const len = (right - left) * 0.405;
      const r = Math.min(rh * 0.485, len / 9.2);
      geo = { pad, tray, top, bottom, barH, rh, left, right, len, r, mid: (top + bottom) / 2 };
    }
    // d: 0..23 მაყურებლის თვალით (0 = ქვემოთ მარცხნივ, საკუთარი სახლის კუთხე).
    function rowOf(d) {
      const leftSide = d < 12;
      const k = leftSide ? d : 23 - d; // ქვემოდან მერამდენე
      const y = k < 6 ? geo.bottom - (k + 0.5) * geo.rh : geo.bottom - (k + 0.5) * geo.rh - geo.barH;
      return { leftSide, y };
    }
    const disp = (board) => 23 - R.posOf(scene.state.kind, scene.viewer, board);
    const dOf = (player, pos) => disp(R.boardOf(scene.state.kind, player, pos));
    function slot(d, index, count) {
      const { leftSide, y } = rowOf(d);
      const step = count > 1 ? Math.min(geo.r * 2, (geo.len - geo.r * 2) / (count - 1)) : 0;
      const dist = geo.r + index * step;
      return [leftSide ? geo.left + dist : geo.right - dist, y];
    }
    function barSlot(player, index) {
      const mine = player === scene.viewer;
      return [W / 2 + (mine ? -1 : 1) * (geo.r * 3.4 + index * geo.r * 0.7), geo.mid];
    }
    function offSlot(player, index) {
      const y = player === scene.viewer ? geo.bottom + geo.tray / 2 : geo.top - geo.tray / 2;
      return [geo.left + 8 + index * ((geo.right - geo.left - 16) / 15), y];
    }
    // ქვის ადგილი: სად დგას (ან სად დადგება შემდეგი).
    function place(state, player, pos, next = false) {
      const side = state.p[player];
      if (pos === R.BAR) return barSlot(player, Math.max(0, side.bar - (next ? 0 : 1)));
      if (pos === R.OFF) return offSlot(player, Math.max(0, side.off - (next ? 0 : 1)));
      const n = side.at[pos] + (next ? 1 : 0);
      return slot(dOf(player, pos), Math.max(0, n - 1), n);
    }

    function sprite(player) {
      const size = Math.ceil(geo.r * 2 * devicePixelRatio * 1.3);
      const c = document.createElement('canvas');
      c.width = c.height = size;
      const g = c.getContext('2d');
      g.scale(devicePixelRatio * 1.3, devicePixelRatio * 1.3);
      const r = geo.r;
      const [hi, mid, low] = THEMES[theme].pieces[player];
      const disc = (radius, fill) => { g.beginPath(); g.arc(r, r, radius, 0, Math.PI * 2); g.fillStyle = fill; g.fill(); };
      disc(r - 0.5, low);
      const grad = g.createRadialGradient(r * 0.65, r * 0.55, r * 0.05, r, r, r);
      grad.addColorStop(0, hi);
      grad.addColorStop(0.55, mid);
      grad.addColorStop(1, low);
      disc(r * 0.9, grad);
      g.lineWidth = r * 0.09;
      g.strokeStyle = low;
      g.beginPath(); g.arc(r, r, r * 0.6, 0, Math.PI * 2); g.stroke();
      // შუაში ვარსკვლავი
      g.beginPath();
      for (let i = 0; i < 10; i++) {
        const a = -Math.PI / 2 + (i * Math.PI) / 5;
        const rr = i % 2 ? r * 0.17 : r * 0.4;
        g[i ? 'lineTo' : 'moveTo'](r + Math.cos(a) * rr, r + Math.sin(a) * rr);
      }
      g.closePath();
      g.fillStyle = hi;
      g.globalAlpha = 0.85;
      g.fill();
      g.globalAlpha = 0.55;
      g.beginPath(); g.ellipse(r * 0.72, r * 0.5, r * 0.42, r * 0.22, -0.5, 0, Math.PI * 2); g.fillStyle = '#fff'; g.fill();
      return c;
    }
    function checker(x, y, player, lift = 0, scale = 1) {
      const r = geo.r * scale;
      ctx.fillStyle = 'rgba(0,0,0,.38)';
      ctx.beginPath(); ctx.ellipse(x + 1 + lift * 0.3, y + 3 + lift * 0.6, r * 0.96, r * 0.9, 0, 0, Math.PI * 2); ctx.fill();
      ctx.drawImage(sprites[player], x - r, y - lift - r, r * 2, r * 2);
    }

    function paintBack() {
      back = document.createElement('canvas');
      back.width = canvas.width;
      back.height = canvas.height;
      const g = back.getContext('2d');
      g.scale(devicePixelRatio, devicePixelRatio);
      const t_ = THEMES[theme];
      const rect = (x, y, w, h, radius, fill) => { g.beginPath(); g.roundRect(x, y, w, h, radius); g.fillStyle = fill; g.fill(); };
      const frameFill = g.createLinearGradient(0, 0, W, H);
      frameFill.addColorStop(0, t_.frame[0]);
      frameFill.addColorStop(1, t_.frame[1]);
      rect(0, 0, W, H, 20, frameFill);
      const inside = g.createRadialGradient(W / 2, H / 2, 20, W / 2, H / 2, H * 0.65);
      inside.addColorStop(0, t_.back[0]);
      inside.addColorStop(1, t_.back[1]);
      rect(4, 4, W - 8, H - 8, 17, inside);
      rect(geo.left, geo.top, geo.right - geo.left, geo.bottom - geo.top, 8, t_.field);
      rect(geo.left, geo.mid - geo.barH / 2, geo.right - geo.left, geo.barH, 6, t_.bar);
      rect(geo.left, geo.pad - 3, geo.right - geo.left, geo.tray, 8, t_.tray);
      rect(geo.left, geo.bottom + 3, geo.right - geo.left, geo.tray, 8, t_.tray);
      if (theme === 'wood') { // ხის ძარღვები
        g.strokeStyle = 'rgba(90,45,10,.14)';
        for (let i = 0; i < 40; i++) {
          const y = geo.top + ((geo.bottom - geo.top) * i) / 40;
          g.beginPath(); g.moveTo(geo.left, y); g.bezierCurveTo(W * 0.3, y + 5 * Math.sin(i), W * 0.7, y - 6 * Math.cos(i * 2), geo.right, y + 2); g.stroke();
        }
      } else { // ვარსკვლავები
        for (let i = 0; i < 70; i++) {
          const x = (i * 97.13) % W;
          const y = (i * 53.71 + i * i * 7.7) % H;
          rect(x, y, i % 5 ? 1 : 2, i % 5 ? 1 : 2, 1, `rgba(255,255,255,${0.12 + (i % 4) * 0.1})`);
        }
      }
      for (let d = 0; d < 24; d++) {
        const { leftSide, y } = rowOf(d);
        const x0 = leftSide ? geo.left : geo.right;
        const x1 = leftSide ? geo.left + geo.len : geo.right - geo.len;
        const [from, to] = t_.points[d % 2];
        const grad = g.createLinearGradient(x0, y, x1, y);
        grad.addColorStop(0, from);
        grad.addColorStop(1, to);
        g.beginPath();
        g.moveTo(x0, y - geo.rh * 0.44);
        g.lineTo(x1, y);
        g.lineTo(x0, y + geo.rh * 0.44);
        g.closePath();
        g.fillStyle = grad;
        g.globalAlpha = theme === 'neon' ? 0.72 : 0.95;
        g.fill();
        g.globalAlpha = 1;
        if (theme === 'neon') { g.strokeStyle = from; g.lineWidth = 1; g.stroke(); }
      }
    }

    function resize() {
      const box = canvas.parentElement.getBoundingClientRect();
      if (!box.width || !box.height) return;
      W = Math.min(box.width, 520);
      H = Math.min(box.height, W * 2);
      canvas.width = Math.round(W * devicePixelRatio);
      canvas.height = Math.round(H * devicePixelRatio);
      canvas.style.width = `${W}px`;
      canvas.style.height = `${H}px`;
      layout();
      sprites = [sprite(0), sprite(1)];
      paintBack();
      placeDice();
      dirty = true;
    }

    function ring(x, y, color, radius, width, glow = 14) {
      ctx.save();
      ctx.strokeStyle = color;
      ctx.shadowColor = color;
      ctx.shadowBlur = glow;
      ctx.lineWidth = width;
      ctx.beginPath(); ctx.arc(x, y, radius, 0, Math.PI * 2); ctx.stroke();
      ctx.restore();
    }
    function draw(now) {
      const { state, movable, selected, targets, mover, hide } = scene;
      const color = THEMES[theme].glow;
      const pulse = 0.5 + 0.5 * Math.sin(now / 220);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      const shake = now < shakeUntil ? (shakeUntil - now) / 60 : 0;
      ctx.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, Math.sin(now / 17) * shake * devicePixelRatio, Math.cos(now / 23) * shake * devicePixelRatio);
      ctx.drawImage(back, 0, 0, W, H);

      const hidden = (player, pos) => hide.filter((h) => h[0] === player && h[1] === pos).length + (dragged && mover === player && dragged.from === pos ? 1 : 0);
      for (let player = 0; player < 2; player++) {
        const side = state.p[player];
        side.at.forEach((total, pos) => {
          const n = total - hidden(player, pos);
          if (n <= 0) return;
          const d = dOf(player, pos);
          for (let i = 0; i < n; i++) {
            const [x, y] = slot(d, i, total);
            checker(x, y, player);
          }
          const [x, y] = slot(d, n - 1, total);
          if (total > 5) {
            ctx.fillStyle = theme === 'wood' && player === 1 ? '#fff' : '#17102E';
            ctx.font = `800 ${geo.r * 0.95}px system-ui`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.beginPath(); ctx.arc(x, y, geo.r * 0.62, 0, Math.PI * 2);
            ctx.save(); ctx.fillStyle = THEMES[theme].pieces[player][0]; ctx.fill(); ctx.restore();
            ctx.fillText(String(total), x, y + 1);
          }
          if (player === mover && movable.has(pos)) ring(x, y, color, geo.r * (pos === selected ? 1.08 : 1), pos === selected ? 3.5 : 1.5 + pulse, pos === selected ? 18 : 6 + pulse * 8);
        });
        for (let i = 0; i < side.bar - hidden(player, R.BAR); i++) {
          const [x, y] = barSlot(player, i);
          checker(x, y, player);
          if (player === mover && movable.has(R.BAR)) ring(x, y, color, geo.r, 2 + pulse, 14);
        }
        for (let i = 0; i < side.off - hidden(player, R.OFF); i++) {
          const [x, y] = offSlot(player, i);
          ctx.fillStyle = THEMES[theme].pieces[player][1];
          ctx.strokeStyle = THEMES[theme].pieces[player][2];
          ctx.beginPath(); ctx.roundRect(x, y - geo.tray * 0.36, (geo.right - geo.left - 16) / 15 - 3, geo.tray * 0.72, 3); ctx.fill(); ctx.stroke();
        }
      }
      for (const to of targets) {
        if (to === R.OFF) {
          const y = mover === scene.viewer ? geo.bottom + 3 : geo.pad - 3;
          ctx.save();
          ctx.strokeStyle = color; ctx.shadowColor = color; ctx.shadowBlur = 10 + pulse * 10; ctx.lineWidth = 3;
          ctx.beginPath(); ctx.roundRect(geo.left + 1, y + 1, geo.right - geo.left - 2, geo.tray - 2, 8); ctx.stroke();
          ctx.restore();
          continue;
        }
        const [x, y] = place(state, mover, to, true);
        const foeHere = state.kind === 'short' && state.p[1 - mover].at[R.posOf(state.kind, 1 - mover, R.boardOf(state.kind, mover, to))] === 1;
        ctx.save();
        ctx.globalAlpha = 0.25 + pulse * 0.2;
        ctx.fillStyle = foeHere ? '#FF3B5C' : color;
        ctx.beginPath(); ctx.arc(x, y, geo.r, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
        ring(x, y, foeHere ? '#FF3B5C' : color, geo.r * (0.85 + pulse * 0.2), 2.5);
      }

      for (const die of dice) {
        const p = die.length ? Math.min(1, (now - die.start) / die.length) : 1;
        if (p < 0) continue;
        const move = ease(p);
        const x = die.from[0] + (die.x - die.from[0]) * move;
        const y = die.from[1] + (die.y - die.from[1]) * move - Math.abs(Math.sin(p * Math.PI * 3)) * (1 - p) * 60;
        const size = dieSize();
        const m = p < 1 ? mul(TILT, mul(around(die.axis, (1 - move) * die.spin), FRONT[die.v])) : mul(TILT, FRONT[die.v]);
        ctx.fillStyle = 'rgba(0,0,0,.4)';
        ctx.beginPath(); ctx.ellipse(x + 4, die.y - (die.y - die.from[1]) * (1 - move) + size * 0.52, size * 0.55, size * 0.18, 0, 0, Math.PI * 2); ctx.fill();
        drawDie(ctx, x, y, size * 0.9, m, THEMES[theme].die[die.owner], die.used ? 0.32 : 1);
      }
      if (diceBadge && dice.length) {
        const last = dice[dice.length - 1];
        ctx.font = '900 15px system-ui'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillStyle = '#FFD54A'; ctx.strokeStyle = 'rgba(0,0,0,.6)'; ctx.lineWidth = 3;
        const badgeY = last.y - dieSize() * 1.05;
        ctx.strokeText(diceBadge, last.x, badgeY); ctx.fillText(diceBadge, last.x, badgeY);
      }

      for (const f of flying) {
        const p = Math.min(1, (now - f.start) / f.length);
        const k = both(p);
        checker(f.from[0] + (f.to[0] - f.from[0]) * k, f.from[1] + (f.to[1] - f.from[1]) * k, f.player, Math.sin(p * Math.PI) * f.arc, 1 + Math.sin(p * Math.PI) * 0.25);
      }
      if (dragged?.xy) checker(dragged.xy[0], dragged.xy[1], mover, 14, 1.3);

      for (const s of parts) {
        const age = (now - s.born) / 1000;
        if (age < 0) continue;
        const alpha = Math.max(0, 1 - age / s.life);
        const x = s.x + s.vx * age;
        const y = s.y + s.vy * age + (s.gravity * age * age) / 2;
        ctx.globalAlpha = alpha;
        ctx.fillStyle = s.color;
        if (s.flat) { ctx.save(); ctx.translate(x, y); ctx.rotate(age * s.spin); ctx.fillRect(-s.size, -s.size / 2, s.size * 2, s.size); ctx.restore(); }
        else { ctx.beginPath(); ctx.arc(x, y, s.size * alpha + 0.5, 0, Math.PI * 2); ctx.fill(); }
        ctx.globalAlpha = 1;
      }
    }

    function loop(now) {
      if (dead) return;
      for (let i = flying.length - 1; i >= 0; i--) if (now - flying[i].start >= flying[i].length) flying.splice(i, 1)[0].done();
      parts = parts.filter((s) => (now - s.born) / 1000 < s.life);
      const moving = flying.length || parts.length || dragged || now < shakeUntil
        || dice.some((d) => d.length && now - d.start < d.length + 80) || scene.movable.size || scene.targets.size;
      if (back && (moving || dirty)) { draw(now); dirty = false; }
      frame = requestAnimationFrame(loop);
    }

    function burst(x, y, colors, count = 24, power = 150) {
      if (still()) return;
      for (let i = 0; i < count; i++) {
        const a = Math.random() * Math.PI * 2;
        const v = power * (0.35 + Math.random() * 0.65);
        parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, gravity: 220, born: performance.now(), life: 0.45 + Math.random() * 0.5, size: 2 + Math.random() * 3, color: colors[i % colors.length] });
      }
    }
    function confetti() {
      if (still()) return;
      const colors = ['#FFD54A', '#21D4FD', '#FF4FD8', '#7CFFB2', '#FF5E7E', '#FFFFFF'];
      for (let i = 0; i < 160; i++) {
        parts.push({ x: Math.random() * W, y: -20, vx: -50 + Math.random() * 100, vy: 40 + Math.random() * 120, gravity: 130, born: performance.now() + Math.random() * 700, life: 2.2 + Math.random(), size: 3 + Math.random() * 3, color: colors[i % colors.length], flat: true, spin: -8 + Math.random() * 16 });
      }
      for (let i = 0; i < 4; i++) setTimeout(() => !dead && burst(W * (0.2 + Math.random() * 0.6), H * (0.2 + Math.random() * 0.4), colors, 40, 220), i * 350);
    }
    const fly = (player, from, to) => new Promise((done) => {
      const dist = Math.hypot(to[0] - from[0], to[1] - from[1]);
      flying.push({ player, from, to, start: performance.now(), length: still() ? 1 : Math.min(520, 240 + dist * 0.6), arc: 20 + dist * 0.08, done });
    });

    // სვლის ანიმაცია; state სვლამდე მდგომარეობაა.
    async function move(state, player, m) {
      const from = place(state, player, m.from);
      const after = R.apply({ ...state, turn: player, left: [m.die] }, m);
      const to = place(after, player, m.to);
      const foePos = m.hit ? R.posOf(state.kind, 1 - player, R.boardOf(state.kind, player, m.to)) : null;
      scene.hide = [[player, m.from]];
      dirty = true;
      await fly(player, from, to);
      if (m.hit) {
        NardiFx.play('hit');
        shakeUntil = performance.now() + 380;
        burst(to[0], to[1], [THEMES[theme].pieces[1 - player][1], '#FFD54A', '#fff'], 34, 210);
        // მოკლული ბარზე მიფრინავს
        scene = { ...scene, state: after, hide: [[1 - player, R.BAR]] };
        await fly(1 - player, place({ ...state, p: state.p }, 1 - player, foePos), barSlot(1 - player, after.p[1 - player].bar - 1));
      } else if (m.to === R.OFF) {
        NardiFx.play('off');
        burst(to[0], to[1], [THEMES[theme].glow, '#FFD54A'], 18, 110);
      } else {
        NardiFx.play('step');
        burst(to[0], to[1] + geo.r * 0.6, ['rgba(255,255,255,.7)'], 8, 60);
      }
      scene = { ...scene, state: after, hide: [] };
      dirty = true;
    }

    const dieSize = () => Math.max(32, Math.min(46, W * 0.115));
    function placeDice() {
      dice.forEach((die, i) => {
        die.x = W / 2;
        die.y = geo.mid + (dice.length > 1 ? (0.5 - i) * dieSize() * 1.35 : 0);
        if (!die.length) die.from = [die.x, die.y];
      });
    }
    // კამათლის გაგორება; owners: ვისი ფერისაა თითო კამათელი.
    function rollDice(values, owners, animate = true) {
      const quick = !animate || still();
      dice = values.map((v, i) => {
        const a = Math.random() * Math.PI * 2;
        const axis = [Math.cos(a), Math.sin(a), 0.4].map((x) => x / Math.hypot(1, 0.4));
        return { v, owner: owners[i], used: false, axis, spin: Math.PI * (4 + Math.random() * 3), start: performance.now() + i * 70, length: quick ? 0 : 900, from: [owners[i] === scene.viewer ? W * 0.1 : W * 0.9, owners[i] === scene.viewer ? H * 0.9 : H * 0.1] };
      });
      diceBadge = '';
      placeDice();
      dirty = true;
      if (quick) return Promise.resolve();
      NardiFx.play('dice');
      return new Promise((done) => setTimeout(() => {
        if (dead) return done();
        dice.forEach((d) => burst(d.x, d.y + 14, ['rgba(255,255,255,.8)', THEMES[theme].glow], 10, 90));
        done();
      }, 1050));
    }
    // რომელი კამათელი უკვე გათამაშდა.
    function spent(all, left) {
      if (!dice.length || !all) return;
      if (all[0] === all[1]) {
        dice.forEach((d, i) => { d.used = left.length <= (1 - i) * 2; });
        diceBadge = left.length ? `×${left.length}` : '';
      } else dice.forEach((d) => { d.used = !left.includes(d.v); });
      dirty = true;
    }

    // რაზე მოხვდა თითი: { d } წერტილი, { bar }, { off: ვისი }.
    function hit(x, y) {
      if (y < geo.top) return { off: 1 - scene.viewer };
      if (y > geo.bottom) return { off: scene.viewer };
      if (Math.abs(y - geo.mid) <= geo.barH / 2 + 4) return { bar: true };
      const leftSide = x < W / 2;
      const k = y > geo.mid ? Math.floor((geo.bottom - y) / geo.rh) : Math.floor((geo.bottom - geo.barH - y) / geo.rh);
      const row = Math.max(0, Math.min(11, k));
      return { d: leftSide ? row : 23 - row };
    }
    const point = (e) => { const box = canvas.getBoundingClientRect(); return [e.clientX - box.left, e.clientY - box.top]; };
    canvas.addEventListener('pointerdown', (e) => { e.preventDefault(); NardiFx.unlock(); canvas.setPointerCapture?.(e.pointerId); onDown(point(e)); });
    canvas.addEventListener('pointermove', (e) => onMove(point(e)));
    canvas.addEventListener('pointerup', (e) => onUp(point(e)));
    canvas.addEventListener('pointercancel', () => onUp(null));

    const watcher = new ResizeObserver(resize);
    watcher.observe(canvas.parentElement);
    resize(); // მაშინვე: პირველი გაგორება ზომებს ელოდება
    frame = requestAnimationFrame(loop);

    return {
      move, rollDice, spent, confetti, hit, burst,
      clearDice() { dice = []; diceBadge = ''; dirty = true; },
      show(next) { scene = { ...scene, movable: new Set(), selected: null, targets: new Set(), hide: [], ...next }; dirty = true; },
      drag(from, xy) { dragged = from === null ? null : { from, xy }; dirty = true; },
      setTheme(name) { theme = THEMES[name] ? name : 'neon'; if (geo) { sprites = [sprite(0), sprite(1)]; paintBack(); dirty = true; } },
      // ტესტისთვის და მითითებისთვის: სად დგას წერტილი ეკრანზე.
      where(player, pos) { return place(scene.state, player, pos, pos !== R.BAR && pos !== R.OFF && !scene.state.p[player].at[pos]); },
      get state() { return scene.state; },
      stop() { dead = true; cancelAnimationFrame(frame); watcher.disconnect(); },
    };
  }
  return { create, themes: Object.keys(THEMES) };
})();
