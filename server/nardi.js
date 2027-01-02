'use strict';
// ---- ონლაინ ნარდი ----
// კამათელს სერვერი აგორებს და ყოველ სვლას იგივე წესებით ამოწმებს, რითაც ეკრანი მუშაობს.
const crypto = require('node:crypto');
const R = require('../public/nardirules.js');

const KEEP = 30 * 86400000;
const HERE = 45000; // ამდენ ხანში თუ არ გამოჩნდა, ტელეფონზე შევატყობინებთ
const EMOTES = ['👏', '😂', '😎', '😡', '😭', '🔥', '🍀', '🤝'];

module.exports = ({ db, q, Fail, limit, push, send, readJson, safety, open, notify, random = () => crypto.randomInt(1, 7) }) => {
  db.exec(`CREATE TABLE IF NOT EXISTS nardi_games(
    code TEXT PRIMARY KEY, u0 INTEGER NOT NULL, u1 INTEGER, data TEXT NOT NULL, updated INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS nardi_players ON nardi_games(u0, u1);`);
  const seen = new Map(); // "code:user" -> ბოლოს როდის იყო დაფასთან
  const pinged = new Map();

  const person = (id) => (id ? q('SELECT id, name, username, avatar FROM users WHERE id = ?').get(id) || null : null);
  const save = (g) => {
    g.seq++;
    q('UPDATE nardi_games SET u1 = ?, data = ?, updated = ? WHERE code = ?').run(g.u1, JSON.stringify({ state: g.state, score: g.score, seq: g.seq, last: g.last, again: g.again, round: g.round }), Date.now(), g.code);
  };
  function load(code, me) {
    const row = /^[A-Za-z0-9_-]{8,20}$/.test(code || '') && q('SELECT * FROM nardi_games WHERE code = ?').get(code);
    if (!row || (row.u1 && safety.between(row.u0, row.u1)) || (!row.u1 && row.u0 !== me.id && safety.between(row.u0, me.id))) throw new Fail(404, 'თამაში ვერ მოიძებნა');
    return { code: row.code, u0: row.u0, u1: row.u1, ...JSON.parse(row.data) };
  }
  const seat = (g, id) => (g.u0 === id ? 0 : g.u1 === id ? 1 : -1);
  const here = (code, id) => Date.now() - (seen.get(`${code}:${id}`) || 0) < HERE;
  const view = (g, id) => ({
    code: g.code, you: seat(g, id), players: [person(g.u0), person(g.u1)], state: g.state, score: g.score,
    seq: g.seq, last: g.last, again: g.again, round: g.round, online: [here(g.code, g.u0), here(g.code, g.u1)],
  });
  const other = (g, id) => (g.u0 === id ? g.u1 : g.u0);
  function tell(g, from) {
    const to = other(g, from);
    if (to) push(to, 'nardi', view(g, to));
    return view(g, from);
  }
  // დაფასთან თუ არ ზის, ტელეფონზე მიუვა (ხუთ წუთში ერთხელ).
  function ping(g, from, kind) {
    const to = other(g, from);
    const key = `${g.code}:${to}:${kind}`;
    if (!to || here(g.code, to) || Date.now() - (pinged.get(key) || 0) < 300000) return;
    pinged.set(key, Date.now());
    notify(person(from), to, kind, g.code);
  }

  // ახალი პარტია: ვინ იწყებს. მოკლეში გამხსნელი ორი კამათელი თვითონვე თამაშდება.
  function deal(kind, starter) {
    let a = random();
    let b = random();
    for (let i = 0; a === b && i < 100; i++) b = random();
    if (a === b) b = (a % 6) + 1;
    let state = R.fresh(kind);
    state.turn = starter ?? (a > b ? 0 : 1);
    if (kind === 'short' && starter === undefined) state = R.roll(state, a, b);
    return { state, last: { type: 'start', dice: starter === undefined ? [a, b] : null } };
  }

  async function handle(route, req, res, url, me) {
    if (route === 'GET /api/nardi') {
      const games = q('SELECT * FROM nardi_games WHERE (u0 = ? OR u1 = ?) ORDER BY updated DESC LIMIT 20').all(me.id, me.id)
        .filter((r) => !(r.u1 && safety.between(r.u0, r.u1)))
        .map((r) => {
          const d = JSON.parse(r.data);
          const mine = r.u0 === me.id ? 0 : 1;
          return { code: r.code, kind: d.state.kind, foe: person(mine === 0 ? r.u1 : r.u0), score: [d.score[mine], d.score[1 - mine]], myTurn: !!r.u1 && d.state.winner === null && d.state.turn === mine, over: d.state.winner !== null, updated: r.updated };
        });
      send(res, 200, { games });
      return true;
    }
    if (!route.startsWith('POST /api/nardi/')) return false;
    open('games', me); // ადმინს სივრცე დახურული თუ აქვს
    const b = await readJson(req);
    if (route === 'POST /api/nardi/new') {
      limit(`nardi:${me.id}`, 30, 3600000);
      q('DELETE FROM nardi_games WHERE updated < ? OR (u0 = ? AND u1 IS NULL AND updated < ?)').run(Date.now() - KEEP, me.id, Date.now() - 3600000);
      const code = crypto.randomBytes(9).toString('base64url');
      const kind = b.kind === 'long' ? 'long' : 'short';
      const g = { state: R.fresh(kind), score: [0, 0], seq: 1, last: null, again: [false, false], round: 1 };
      q('INSERT INTO nardi_games(code, u0, data, updated) VALUES(?,?,?,?)').run(code, me.id, JSON.stringify(g), Date.now());
      seen.set(`${code}:${me.id}`, Date.now());
      return send(res, 200, view({ code, u0: me.id, u1: null, ...g }, me.id));
    }
    const g = load(b.code, me);
    seen.set(`${g.code}:${me.id}`, Date.now());
    let mine = seat(g, me.id);
    if (route === 'POST /api/nardi/join') {
      if (mine < 0) {
        if (g.u1) throw new Fail(409, 'მაგიდა უკვე დაკავებულია');
        limit(`nardijoin:${me.id}`, 60, 3600000);
        g.u1 = me.id;
        Object.assign(g, deal(g.state.kind));
        save(g);
        ping(g, me.id, 'join');
        return send(res, 200, tell(g, me.id));
      }
      const foe = other(g, me.id);
      if (foe) push(foe, 'nardi', view(g, foe)); // რომ მეორემ დაინახოს: დაფასთან ვარ
      return send(res, 200, view(g, me.id));
    }
    if (mine < 0) throw new Fail(404, 'თამაში ვერ მოიძებნა');
    if (route === 'POST /api/nardi/here') return send(res, 200, view(g, me.id));
    if (route === 'POST /api/nardi/emote') {
      if (!EMOTES.includes(b.e)) throw new Fail(400, 'ვერ მოიძებნა');
      limit(`nardiemote:${me.id}`, 20, 60000);
      if (other(g, me.id)) push(other(g, me.id), 'nardi-emote', { code: g.code, e: b.e });
      return send(res, 200, {});
    }
    if (!g.u1) throw new Fail(400, 'მეორე მოთამაშე ჯერ არ შემოსულა');
    const s = g.state;
    if (route === 'POST /api/nardi/again') {
      if (s.winner === null) throw new Fail(400, 'პარტია ჯერ არ დამთავრებულა');
      g.again[mine] = true;
      if (g.again[0] && g.again[1]) {
        // გრძელში გამარჯვებული იწყებს; მოკლეში ისევ გამხსნელი გაგორება.
        Object.assign(g, deal(s.kind, s.kind === 'long' ? s.winner : undefined));
        g.again = [false, false];
        g.round++;
      } else {
        g.last = { type: 'again', by: mine };
        ping(g, me.id, 'again');
      }
      save(g);
      return send(res, 200, tell(g, me.id));
    }
    if (s.winner !== null) throw new Fail(400, 'პარტია დამთავრებულია');
    if (route === 'POST /api/nardi/resign') {
      const winner = 1 - mine;
      s.winner = winner;
      // მარსის თავიდან ასაცილებლად დანებება არ გამოგადგება.
      s.points = !s.p[mine].off && s.p[winner].off ? 2 : 1;
      s.left = [];
      g.score[winner] += s.points;
      g.last = { type: 'resign', by: mine };
      save(g);
      return send(res, 200, tell(g, me.id));
    }
    if (s.turn !== mine) throw new Fail(409, 'ახლა შენი სვლა არ არის');
    if (route === 'POST /api/nardi/roll') {
      if (s.dice) throw new Fail(409, 'კამათელი უკვე გაგორებულია');
      g.state = R.roll(s, random(), random());
      g.last = { type: 'roll', by: mine, dice: g.state.dice };
      save(g);
      return send(res, 200, tell(g, me.id));
    }
    if (route === 'POST /api/nardi/play') {
      if (!s.dice) throw new Fail(409, 'ჯერ გააგორე კამათელი');
      const wanted = Array.isArray(b.moves) ? b.moves.slice(0, 4) : [];
      let state = s;
      const played = [];
      for (const w of wanted) {
        const move = R.legal(state).find((m) => m.from === Number(w?.from) && m.die === Number(w?.die));
        if (!move) throw new Fail(400, 'ასეთი სვლა არ შეიძლება');
        state = R.apply(state, move);
        played.push(move);
      }
      if (R.legal(state).length) throw new Fail(400, 'სვლა ბოლომდე არ არის გათამაშებული');
      const dice = s.dice;
      if (state.winner === null) state = R.endTurn(state);
      else g.score[state.winner] += state.points;
      g.state = state;
      g.last = { type: 'play', by: mine, dice, moves: played };
      save(g);
      ping(g, me.id, state.winner === null ? 'turn' : 'over');
      return send(res, 200, tell(g, me.id));
    }
    throw new Fail(404, 'ვერ მოიძებნა');
  }

  function forget(userId) {
    q('DELETE FROM nardi_games WHERE u0 = ? OR u1 = ?').run(userId, userId);
  }

  return { handle, forget };
};
