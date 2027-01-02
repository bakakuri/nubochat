'use strict';
// ---- ნარდის წესები: მოკლე (მოკვლით) და გრძელი ----
// ერთი და იგივე ფაილი ბრაუზერშიც მუშაობს და სერვერზეც (სერვერი ყოველ სვლას ამოწმებს).
// თითო მოთამაშის ქვები „საკუთარ გზაზე“ ითვლება: 0 სასტარტო წერტილია, 23 ბოლო, 24 გატანილი, -1 ბარი.
const NardiRules = (() => {
  const OFF = 24;
  const BAR = -1;
  // დაფის ნომერი 0..23 (0 = პირველი მოთამაშის „1“ წერტილი).
  const boardOf = (kind, player, pos) => (player === 0 ? 23 - pos : kind === 'short' ? pos : (35 - pos) % 24);
  const posOf = (kind, player, board) => (player === 0 ? 23 - board : kind === 'short' ? board : (35 - board) % 24);

  function fresh(kind) {
    const side = () => {
      const at = Array(24).fill(0);
      if (kind === 'long') at[0] = 15;
      else { at[0] = 2; at[11] = 5; at[16] = 3; at[18] = 5; }
      return { at, bar: 0, off: 0 };
    };
    return { kind: kind === 'long' ? 'long' : 'short', p: [side(), side()], turn: 0, dice: null, left: [], head: 0, turns: [0, 0], winner: null, points: 0 };
  }
  const copy = (s) => ({ ...s, p: s.p.map((x) => ({ at: x.at.slice(), bar: x.bar, off: x.off })), left: s.left.slice() });

  function roll(state, a, b) {
    const s = copy(state);
    s.dice = [a, b];
    s.left = a === b ? [a, a, a, a] : [a, b];
    s.head = 0;
    return s;
  }
  const foeAt = (s, me, pos) => s.p[1 - me].at[posOf(s.kind, 1 - me, boardOf(s.kind, me, pos))];
  const allHome = (side) => !side.bar && side.at.slice(0, 18).every((n) => !n);
  // გრძელ ნარდში თავიდან სვლაზე ერთი ქვა იხსნება; პირველ სვლაზე 3-3, 4-4, 6-6 ორის უფლებას იძლევა.
  const headMax = (s) => (s.turns[s.turn] === 0 && s.dice && s.dice[0] === s.dice[1] && [3, 4, 6].includes(s.dice[0]) ? 2 : 1);

  // გრძელი ნარდი: ექვსი ზედიზედ დაკავებული წერტილი აკრძალულია, თუ მოწინააღმდეგის არცერთი ქვა არ არის კედლის წინ.
  function wall(s, me) {
    const foe = s.p[1 - me];
    if (foe.off) return false;
    const taken = Array(24).fill(false);
    s.p[me].at.forEach((n, pos) => { if (n) taken[boardOf(s.kind, me, pos)] = true; });
    for (let start = 0; start < 24; start++) {
      let last = -1;
      let i = 0;
      for (; i < 6; i++) {
        const b = (start + i) % 24;
        if (!taken[b]) break;
        last = Math.max(last, posOf(s.kind, 1 - me, b));
      }
      if (i === 6 && !foe.at.some((n, pos) => n && pos > last)) return true;
    }
    return false;
  }

  function apply(state, move) {
    const s = copy(state);
    const me = s.turn;
    const side = s.p[me];
    if (move.from === BAR) side.bar--; else side.at[move.from]--;
    if (move.to === OFF) side.off++; else side.at[move.to]++;
    if (move.hit) {
      const foe = s.p[1 - me];
      foe.at[posOf(s.kind, 1 - me, boardOf(s.kind, me, move.to))]--;
      foe.bar++;
    }
    if (s.kind === 'long' && move.from === 0) s.head++;
    s.left.splice(s.left.indexOf(move.die), 1);
    if (side.off === 15) { s.winner = me; s.points = s.p[1 - me].off ? 1 : 2; }
    return s;
  }

  // ერთი კამათლით შესაძლო სვლები (ბოლომდე გათამაშების შემოწმების გარეშე).
  function singles(s, die) {
    const me = s.turn;
    const side = s.p[me];
    const found = [];
    const head = s.kind === 'long' ? headMax(s) : 0;
    const from = side.bar ? [BAR] : side.at.map((n, pos) => (n ? pos : null)).filter((pos) => pos !== null);
    for (const pos of from) {
      let to = pos === BAR ? die - 1 : pos + die;
      if (s.kind === 'long' && pos === 0 && s.head >= head) continue;
      if (to >= OFF) {
        if (!allHome(side)) continue;
        // ზედმეტი ქულით მხოლოდ ყველაზე უკანა ქვა გადის.
        if (to > OFF && side.at.slice(18, pos).some(Boolean)) continue;
        found.push({ from: pos, to: OFF, die, hit: false });
        continue;
      }
      const foe = foeAt(s, me, to);
      if (foe >= (s.kind === 'short' ? 2 : 1)) continue;
      const move = { from: pos, to, die, hit: foe === 1 };
      if (s.kind === 'long' && wall(apply(s, move), me)) continue;
      found.push(move);
    }
    return found;
  }
  const key = (s) => `${s.p[0].at}|${s.p[0].bar}|${s.p[1].at}|${s.p[1].bar}|${s.left}|${s.head}`;
  // მაქსიმუმ რამდენი კამათლის გათამაშება შეიძლება აქედან.
  function depth(s, memo) {
    if (s.winner !== null) return s.left.length; // თამაში დამთავრდა: დანარჩენი აღარ სჭირდება
    if (!s.left.length) return 0;
    const k = key(s);
    if (memo.has(k)) return memo.get(k);
    let best = 0;
    for (const die of new Set(s.left)) {
      for (const move of singles(s, die)) {
        best = Math.max(best, 1 + depth(apply(s, move), memo));
        if (best === s.left.length) break;
      }
      if (best === s.left.length) break;
    }
    memo.set(k, best);
    return best;
  }

  // დაშვებული სვლები: რაც შეიძლება მეტი კამათელი უნდა გათამაშდეს; ერთი თუ გამოდის, დიდი.
  function legal(s, memo = new Map()) {
    if (s.winner !== null || !s.left.length) return [];
    const best = depth(s, memo);
    if (!best) return [];
    let moves = [];
    for (const die of new Set(s.left)) {
      for (const move of singles(s, die)) if (1 + depth(apply(s, move), memo) >= best) moves.push(move);
    }
    if (best === 1 && new Set(s.left).size === 2) {
      const big = Math.max(...s.left);
      if (moves.some((m) => m.die === big)) moves = moves.filter((m) => m.die === big);
    }
    return moves;
  }

  function endTurn(state) {
    const s = copy(state);
    s.turns = s.turns.slice();
    s.turns[s.turn]++;
    s.turn = 1 - s.turn;
    s.dice = null;
    s.left = [];
    s.head = 0;
    return s;
  }

  // მთელი სვლის ყველა შესაძლო დასასრული (კომპიუტერის მოწინააღმდეგისთვის).
  function plays(state) {
    const memo = new Map();
    const seen = new Set();
    const out = [];
    (function walk(s, moves) {
      const next = legal(s, memo);
      if (!next.length) { out.push({ state: s, moves }); return; }
      for (const move of next) {
        const after = apply(s, move);
        const k = key(after);
        if (seen.has(k)) continue;
        seen.add(k);
        walk(after, [...moves, move]);
      }
    })(state, []);
    return out;
  }

  // ---- კომპიუტერი ----
  function score(s, me) {
    const mine = s.p[me];
    const foe = s.p[1 - me];
    if (s.winner === me) return 1e6 + s.points;
    let v = mine.off * 32 + mine.at.reduce((sum, n, pos) => sum + n * pos, 0);
    // მოწინააღმდეგის ყველაზე უკანა ქვა ჩემს გზაზე რომელ ადგილამდეა: იქით აღარაფერი მემუქრება.
    const foes = [];
    foe.at.forEach((n, pos) => { if (n) foes.push(posOf(s.kind, me, boardOf(s.kind, 1 - me, pos))); });
    if (foe.bar && s.kind === 'short') foes.push(24); // ბარიდან ჩემი სახლიდან შემოდის
    if (s.kind === 'short') {
      const back = foes.length ? Math.max(...foes) : -1;
      mine.at.forEach((n, pos) => {
        if (n >= 2) v += pos >= 12 ? 9 + (pos >= 18 ? 4 : 0) + (foe.bar ? 6 : 0) : 5;
        if (n > 3) v -= (n - 3) * 3;
        if (n !== 1 || pos > back) return;
        let shots = 0;
        for (const at of foes) { const d = at - pos; if (d > 0) shots += d <= 6 ? 2 : d <= 12 ? 0.7 : 0.15; }
        v -= Math.min(shots, 5) * (4 + pos * 0.45);
      });
      v += foe.bar * 22;
      for (let pos = 0, run = 0; pos < 24; pos++) { run = mine.at[pos] >= 2 ? run + 1 : 0; if (run > 1) v += run * 3; }
    } else {
      mine.at.forEach((n, pos) => {
        if (!n) return;
        v += pos === 0 ? 0 : 8; // რაც მეტ წერტილს ვიკავებ, მით უკეთესი
        if (n > 2 && pos) v -= (n - 2) * 3;
        // მოწინააღმდეგის ქვებს წინ ვუდგავარ: მათ გზას ვკეტავ.
        const b = boardOf(s.kind, me, pos);
        foe.at.forEach((k, at) => { const d = posOf(s.kind, 1 - me, b) - at; if (k && d > 0 && d <= 6) v += Math.min(k, 3) * 1.5; });
      });
      v -= mine.at[0] * mine.at[0] * 0.5; // თავზე დიდხანს დარჩენა ცუდია
      const taken = Array(24).fill(false);
      mine.at.forEach((n, pos) => { if (n && pos) taken[pos] = true; });
      for (let pos = 1, run = 0; pos < 24; pos++) { run = taken[pos] ? run + 1 : 0; if (run > 1) v += run * 2.5; }
    }
    return v;
  }
  // level: 1 ადვილი, 2 ძლიერი
  function think(state, level, random = Math.random) {
    const all = plays(state);
    if (all.length === 1) return all[0].moves;
    const me = state.turn;
    const noise = level === 2 ? 2 : 140;
    let best = null;
    let top = -Infinity;
    for (const one of all) {
      const v = score(one.state, me) + random() * noise;
      if (v > top) { top = v; best = one; }
    }
    return best.moves;
  }

  return { OFF, BAR, boardOf, posOf, fresh, copy, roll, legal, apply, endTurn, plays, think };
})();
if (typeof module !== 'undefined') module.exports = NardiRules;
