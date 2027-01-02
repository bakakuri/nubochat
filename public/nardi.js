'use strict';
// ---- ნარდი: მაგიდები, თამაში მეგობართან, კომპიუტერთან და ერთ ტელეფონზე ----
const Nardi = (() => {
  const R = NardiRules;
  const LINK = /^🎲 ([^\n]*)\n#\/nardi\/([A-Za-z0-9_-]{8,20})$/u;
  const KINDS = { short: ['მოკლე', 'მოკვლით: მარტო მდგომ ქვას კლავ'], long: ['გრძელი', 'მოკვლის გარეშე: გზა გადაკეტე'] };
  const EMOTES = ['👏', '😂', '😎', '😡', '😭', '🔥', '🍀', '🤝'];

  function card(body) {
    const found = LINK.exec(body || '');
    if (!found) return null;
    return el('a', { className: 'musiccard', href: `#/nardi/${found[2]}` }, el('i', { 'aria-hidden': 'true' }, '🎲'),
      el('span', {}, el('b', {}, found[1]), el('small', {}, `Nubo · ${t('დაჯექი მაგიდასთან')}`)));
  }
  const preview = (body) => (LINK.test(body || '') ? body.split('\n')[0] : body);

  const stored = (key, value) => {
    try {
      if (value === undefined) return JSON.parse(localStorage.getItem(`nubo-nardi-${key}`));
      localStorage.setItem(`nubo-nardi-${key}`, JSON.stringify(value));
    } catch { /* პირადი რეჟიმი */ }
    return null;
  };
  const die = () => { const box = new Uint8Array(1); do crypto.getRandomValues(box); while (box[0] >= 252); return 1 + (box[0] % 6); };
  const wait = (ms) => new Promise((done) => setTimeout(done, ms));
  const kindName = (kind) => t(KINDS[kind][0]);

  // ---- მთავარი გვერდი: სახეობა და მოწინააღმდეგე ----
  async function lobby(id) {
    let kind = stored('kind') === 'long' ? 'long' : 'short';
    const about = el('p', { className: 'nabout' });
    const tabs = el('div', { className: 'nkinds', role: 'group' }, ...Object.keys(KINDS).map((key) => el('button', { type: 'button', 'data-kind': key, onclick: () => pick(key) }, kindName(key))));
    function pick(next) {
      kind = next;
      stored('kind', kind);
      about.textContent = t(KINDS[kind][1]);
      for (const b of tabs.children) b.setAttribute('aria-pressed', String(b.dataset.kind === kind));
    }
    const mode = (mark, title, text, onclick) => el('button', { type: 'button', className: 'nmode', onclick },
      el('i', { 'aria-hidden': 'true' }, mark), el('span', {}, el('b', {}, t(title)), el('small', {}, t(text))), el('em', { 'aria-hidden': 'true' }, '▶'));
    const online = async () => {
      try {
        const table = await api('/api/nardi/new', { method: 'POST', body: { kind } });
        location.hash = `#/nardi/${table.code}`;
      } catch (e) { toast(e.message); }
    };
    const vsBot = () => sheet([
      [t('ადვილი'), () => { stored('level', 1); location.hash = `#/nardi/bot-${kind}`; }],
      [t('ძლიერი'), () => { stored('level', 2); location.hash = `#/nardi/bot-${kind}`; }],
    ], t('რამდენად ძლიერი იყოს?'));
    const mine = el('div', { className: 'ntables' });
    app.replaceChildren(subhead('#/nubo/games', t('ნარდი')), el('div', { className: 'scroll' }, el('div', { className: 'nlobby' },
      el('div', { className: 'nhero' }, el('span', { 'aria-hidden': 'true' }, '🎲'), el('h2', {}, t('ნარდი')), el('span', { 'aria-hidden': 'true' }, '🎲')),
      tabs, about,
      mode('👥', 'მეგობართან', 'გაუგზავნე მოწვევა და ითამაშეთ ონლაინ', online),
      mode('🤖', 'კომპიუტერთან', 'ადვილი ან ძლიერი', vsBot),
      mode('📱', 'ერთ ტელეფონზე', 'ორნი, რიგრიგობით', () => { location.hash = `#/nardi/local-${kind}`; }),
      mine)), nav('spaces'));
    pick(kind);
    view = {};
    const { games } = await api('/api/nardi').catch(() => ({ games: [] }));
    if (id !== renderId || !games.length) return;
    mine.replaceChildren(el('h3', {}, t('ჩემი მაგიდები')), ...games.map((g) => el('a', { className: `ntable ${g.myTurn ? 'go' : ''}`, href: `#/nardi/${g.code}` },
      g.foe ? avatar(g.foe, true) : el('i', { 'aria-hidden': 'true' }, '⏳'),
      el('span', {}, el('b', {}, g.foe ? g.foe.name : t('ელოდება მეგობარს')), el('small', {}, `${kindName(g.kind)} · ${g.score[0]} : ${g.score[1]}`)),
      g.myTurn ? el('em', {}, t('შენი სვლაა')) : null)));
  }

  async function invite(code, kind) {
    const { chats } = await api('/api/chats');
    const list = chats.filter((c) => !c.grp && !c.archived && !c.official && !c.blocked);
    if (!list.length) return toast(t('ჯერ ჩატი არ გაქვს'));
    const body = `🎲 ${t('ითამაშე ჩემთან ნარდი')} (${kindName(kind)})\n#/nardi/${code}`;
    sheet(list.slice(0, 30).map((c) => [c.name, async () => {
      try {
        await api('/api/messages', { method: 'POST', body: { to: c.id, body } });
        toast(t('გაიგზავნა'));
      } catch (e) { toast(e.message); }
    }]), t('ვის გავუგზავნოთ?'));
  }

  // ---- თამაშის ეკრანი ----
  function table({ mode, kind, code, id }) {
    let state = R.fresh(kind);
    let moves = []; // ამ სვლაში უკვე გათამაშებული (ჯერ დაუდასტურებელი)
    let work = state;
    let viewer = 0;
    let score = [0, 0];
    let players = [null, null];
    let online = [true, true];
    let again = [false, false];
    let seq = 0;
    let busy = true;
    let selected = null;
    let targets = new Map(); // სად შეიძლება -> სვლების ჯაჭვი
    let drag = null;
    let alive = true;
    let queue = Promise.resolve();
    const level = stored('level') === 1 ? 1 : 2;
    const saveKey = `${mode}-${kind}`;

    // ---- ჩარჩო ----
    const button = (className, label, onclick, ...kids) => el('button', { type: 'button', className, 'aria-label': label, title: label, onclick }, ...kids);
    const side = () => {
      const face = el('span', { className: 'nface' });
      const name = el('b', {});
      const sub = el('small', {});
      const points = el('strong', {});
      const node = el('div', { className: 'ncard' }, face, el('span', { className: 'nwho' }, name, sub), points);
      return { node, face, name, sub, points };
    };
    const top = side();
    const bottom = side();
    const canvas = el('canvas', { className: 'nboard', role: 'img', 'aria-label': t('ნარდის დაფა') });
    const banner = el('div', { className: 'nbanner', role: 'status' });
    const cover = el('div', { className: 'ncover', hidden: true });
    const float = el('div', { className: 'nfloat', 'aria-hidden': 'true' });
    const rollButton = button('nroll', t('გააგორე'), () => doRoll(), el('span', { 'aria-hidden': 'true' }, '🎲'), t('გააგორე'));
    const undoButton = button('nbtn', t('უკან დაბრუნება'), () => undo(), '↶');
    const doneButton = button('ndone', t('სვლის დასრულება'), () => finish(), '✓ ', t('მზადაა'));
    const emoteBar = el('div', { className: 'nemotes', hidden: true }, ...EMOTES.map((e) => button('', e, () => sendEmote(e), e)));
    const emoteButton = button('nbtn', t('რეაქცია'), () => { emoteBar.hidden = !emoteBar.hidden; }, '😊');
    const theme = () => (stored('theme') === 'wood' ? 'wood' : 'neon');
    const soundButton = button('nbtn', t('ხმა'), () => { NardiFx.setMuted(!NardiFx.muted()); paintSound(); NardiFx.unlock(); NardiFx.play('pick'); });
    const paintSound = () => { soundButton.textContent = NardiFx.muted() ? '🔇' : '🔊'; };
    const root = el('div', { className: 'ngame', 'data-theme': theme() },
      el('div', { className: 'ntop' }, button('nbtn', t('უკან'), () => { location.hash = '#/nardi'; }, '←'), top.node,
        button('nbtn', t('დაფის სტილი'), () => {
          const next = theme() === 'neon' ? 'wood' : 'neon';
          stored('theme', next);
          root.dataset.theme = next;
          board.setTheme(next);
        }, '🎨'), soundButton),
      el('div', { className: 'nstage' }, canvas, banner, float, cover),
      emoteBar,
      el('div', { className: 'nbottom' }, bottom.node, el('div', { className: 'nactions' },
        ...(mode === 'online' ? [emoteButton] : []),
        button('nbtn', t('მენიუ'), () => menu(), '☰'), undoButton, rollButton, doneButton)));
    app.replaceChildren(root);
    paintSound();
    const board = NardiBoard.create(canvas, { onDown: down, onMove: moveFinger, onUp: up });
    board.setTheme(theme());

    const names = () => {
      if (mode === 'bot') return [me.name, t('კომპიუტერი')];
      if (mode === 'local') return [t('თეთრები'), t('შავები')];
      return [players[0]?.name || '…', players[1]?.name || '…'];
    };
    const human = (player) => (mode === 'local' ? true : player === viewer);
    const myTurn = () => state.winner === null && human(state.turn) && (mode !== 'online' || !!players[1]);

    function banners(text, kindOf = '', ms = 1400) {
      if (!alive) return;
      banner.textContent = text;
      banner.className = `nbanner show ${kindOf}`;
      clearTimeout(banner.timer);
      banner.timer = setTimeout(() => { banner.className = 'nbanner'; }, ms);
    }

    function paintCards() {
      const list = names();
      for (const [card, player] of [[bottom, viewer], [top, 1 - viewer]]) {
        const who = mode === 'online' ? players[player] : player === 0 && mode === 'bot' ? me : null;
        card.face.replaceChildren(who ? avatar(who, true) : el('i', {}, mode === 'bot' ? '🤖' : player ? '⚫' : '⚪'));
        card.name.textContent = list[player];
        const left = work.p[player];
        const dot = mode === 'online' && player !== viewer ? (online[player] ? '🟢 ' : '⚪ ') : '';
        card.sub.textContent = `${dot}${t('გატანილი')}: ${left.off}/15`;
        card.points.textContent = String(score[player]);
        card.node.classList.toggle('turn', state.winner === null && state.turn === player);
        card.node.dataset.piece = String(player);
      }
    }

    // ---- რას ხედავს მოთამაშე ----
    function chains() {
      const found = new Map();
      if (selected === null) return found;
      const walk = (s, from, chain) => {
        for (const m of R.legal(s)) {
          if (m.from !== from) continue;
          const next = [...chain, m];
          const had = found.get(m.to);
          // მოკლე ჯაჭვი ჯობია; ტოლებში ის, რომელიც გზაში არავის კლავს.
          if (!had || next.length < had.length || (next.length === had.length && chain.every((x) => !x.hit))) found.set(m.to, next);
          if (m.to !== R.OFF && next.length < 4) walk(R.apply(s, m), m.to, next);
        }
      };
      walk(work, selected, []);
      return found;
    }
    function paint() {
      if (!alive) return;
      const playing = !busy && myTurn() && !!state.dice;
      const legal = playing ? R.legal(work) : [];
      if (!legal.some((m) => m.from === selected)) selected = null;
      targets = chains();
      board.show({ state: work, viewer, mover: state.turn, movable: new Set(legal.map((m) => m.from)), selected, targets: new Set(targets.keys()) });
      board.spent(state.dice, work.left);
      const waiting = mode === 'online' && !players[1];
      rollButton.hidden = !(!busy && myTurn() && !state.dice);
      undoButton.hidden = !(playing && moves.length);
      doneButton.hidden = !(playing && !legal.length && state.winner === null);
      paintCards();
      paintCover(waiting);
    }

    function paintCover(waiting) {
      if (waiting) {
        cover.hidden = false;
        cover.replaceChildren(el('div', { className: 'npanel' }, el('i', {}, '⏳'), el('h2', {}, t('ველოდებით მეგობარს')),
          el('p', {}, t('გაუგზავნე მოწვევა — ბარათზე შეხებით შემოვა.')),
          el('button', { type: 'button', className: 'nroll', onclick: () => invite(code, kind).catch((e) => toast(e.message)) }, t('მეგობრის მოწვევა'))));
        return;
      }
      if (state.winner === null || busy) { cover.hidden = true; return; }
      const won = mode === 'local' || state.winner === viewer;
      const title = mode === 'local' ? t('მოიგო: {name}', { name: names()[state.winner] }) : won ? t('მოიგე!') : t('წააგე');
      const asked = mode === 'online' && again[viewer];
      cover.hidden = false;
      cover.replaceChildren(el('div', { className: `npanel ${won ? 'won' : 'lost'}` },
        el('i', {}, won ? '🏆' : '🥲'), el('h2', {}, title),
        state.points === 2 ? el('p', { className: 'nmars' }, t('მარსი! +2')) : el('p', {}, '+1'),
        el('p', { className: 'nscore' }, `${score[viewer]} : ${score[1 - viewer]}`),
        mode === 'online' && again[1 - viewer] && !asked ? el('p', {}, t('მოწინააღმდეგეს კიდევ უნდა')) : null,
        el('button', { type: 'button', className: 'nroll', disabled: asked, onclick: () => rematch() }, asked ? t('ველოდებით პასუხს…') : t('კიდევ ერთი')),
        el('button', { type: 'button', className: 'nlink', onclick: () => { location.hash = '#/nardi'; } }, t('გასვლა'))));
    }

    // ---- შეხება და გადათრევა ----
    const posOfZone = (zone) => {
      if (!zone) return undefined;
      if (zone.bar) return R.BAR;
      if (zone.off !== undefined) return zone.off === state.turn ? R.OFF : undefined;
      return R.posOf(kind, state.turn, R.boardOf(kind, viewer, 23 - zone.d));
    };
    function down(xy) {
      if (busy || !myTurn() || !state.dice) return;
      const pos = posOfZone(board.hit(...xy));
      if (pos === undefined) { selected = null; return paint(); }
      // მონიშნულიდან აქ შეიძლება? მაშინ ვათამაშებთ.
      if (selected !== null && targets.has(pos)) return void run(targets.get(pos));
      if (!R.legal(work).some((m) => m.from === pos)) { selected = null; return paint(); }
      // მეორედ შეხება: ერთადერთი გზა თუ აქვს, თვითონ მიდის.
      if (selected === pos && targets.size === 1) return void run([...targets.values()][0]);
      selected = pos;
      NardiFx.play('pick');
      drag = { pos, xy, moved: false };
      paint();
    }
    function moveFinger(xy) {
      if (!drag) return;
      if (!drag.moved && Math.hypot(xy[0] - drag.xy[0], xy[1] - drag.xy[1]) < 12) return;
      drag.moved = true;
      board.drag(drag.pos, xy);
    }
    function up(xy) {
      const held = drag;
      drag = null;
      board.drag(null);
      if (!held?.moved || !xy) return;
      const pos = posOfZone(board.hit(...xy));
      if (targets.has(pos)) run(targets.get(pos), true); else paint();
    }

    async function run(chain, snap = false) {
      busy = true;
      selected = null;
      paint();
      for (const m of chain) {
        if (snap && chain.length === 1 && !m.hit) NardiFx.play(m.to === R.OFF ? 'off' : 'step');
        else await board.move(work, state.turn, m);
        if (!alive) return;
        work = R.apply(work, m);
        moves.push(m);
      }
      busy = false;
      paint();
      // ბოლო ქვა გავიდა: დადასტურება აღარ სჭირდება.
      if (work.winner !== null) await finish();
    }
    function undo() {
      if (busy || !moves.length) return;
      moves.pop();
      work = moves.reduce(R.apply, state);
      selected = null;
      NardiFx.play('pick');
      paint();
    }

    // ---- სვლის მსვლელობა ----
    const keep = () => { if (mode !== 'online') stored(saveKey, { state, score }); };
    function setState(next) {
      state = next;
      work = next;
      moves = [];
      selected = null;
    }
    const api_ = (path, body) => api(`/api/nardi/${path}`, { method: 'POST', body: { code, ...body } });

    async function showRoll(values, player) {
      await board.rollDice(values, values.map(() => player));
      if (values[0] === values[1]) { NardiFx.play('double'); banners(t('დუბლი!'), 'gold'); }
    }
    // გაგორების მერე: სვლა თუ არ არის, თვითონ გადადის.
    async function afterRoll() {
      busy = false;
      paint();
      if (!state.dice || R.legal(state).length || state.winner !== null) return;
      busy = true;
      paint();
      NardiFx.play('no');
      banners(t('სვლა არ არის'), 'bad', 1600);
      await wait(1700);
      if (!alive) return;
      busy = false;
      if (human(state.turn)) await finish();
    }
    async function doRoll() {
      if (busy || !myTurn() || state.dice) return;
      busy = true;
      paint();
      NardiFx.unlock();
      try {
        if (mode === 'online') {
          const next = await api_('roll');
          seq = next.seq;
          setState(next.state);
        } else {
          setState(R.roll(state, die(), die()));
          keep();
        }
        await showRoll(state.dice, state.turn);
        if (alive) await afterRoll();
      } catch (e) { busy = false; toast(e.message); paint(); }
    }
    async function finish() {
      if (busy || state.winner !== null || !state.dice || R.legal(work).length) return;
      busy = true;
      paint();
      try {
        if (mode === 'online') {
          const next = await api_('play', { moves: moves.map((m) => ({ from: m.from, die: m.die })) });
          await adopt(next);
        } else {
          let next = work;
          if (next.winner === null) next = R.endTurn(next);
          else score[next.winner] += next.points;
          setState(next);
          keep();
        }
        board.clearDice();
        busy = false;
        if (state.winner !== null) return ending();
        await nextTurn();
      } catch (e) { busy = false; toast(e.message); paint(); }
    }
    function ending() {
      busy = false;
      paint();
      const won = mode === 'local' || state.winner === viewer;
      NardiFx.play(won ? 'win' : 'lose');
      if (won) board.confetti();
      if (state.points === 2) banners(t('მარსი!'), 'gold', 2200);
    }
    async function nextTurn() {
      paint();
      if (state.winner !== null) return;
      if (mode === 'bot' && state.turn !== viewer) return botTurn();
      if (myTurn()) {
        NardiFx.play('turn');
        banners(mode === 'local' ? t('სვლა: {name}', { name: names()[state.turn] }) : t('შენი სვლაა'), '', 900);
        if (state.dice) await afterRoll();
      }
    }
    async function botTurn() {
      busy = true;
      paint();
      await wait(600);
      if (!alive) return;
      if (!state.dice) {
        setState(R.roll(state, die(), die()));
        keep();
      }
      await showRoll(state.dice, state.turn);
      if (!alive) return;
      paint();
      const plan = R.think(state, level);
      if (!plan.length) { NardiFx.play('no'); banners(t('სვლა არ არის'), 'bad'); await wait(1300); }
      let now = state;
      for (const m of plan) {
        await wait(260);
        if (!alive) return;
        await board.move(now, now.turn, m);
        now = R.apply(now, m);
        work = now;
        board.spent(state.dice, now.left);
        paintCards();
      }
      await wait(500);
      if (!alive) return;
      if (now.winner === null) now = R.endTurn(now);
      else score[now.winner] += now.points;
      setState(now);
      keep();
      board.clearDice();
      busy = false;
      if (state.winner !== null) return ending();
      await nextTurn();
    }

    // ვინ იწყებს: თითო კამათელი.
    async function opening(values) {
      if (values) {
        banners(t('ვინ იწყებს?'), '', 1200);
        await board.rollDice(values, [0, 1]);
        await wait(600);
      }
      if (!alive) return;
      banners(mode !== 'local' && state.turn === viewer ? t('იწყებ შენ!') : t('იწყებს: {name}', { name: names()[state.turn] }), 'gold', 1500);
      await wait(900);
      if (!alive) return;
      if (state.dice) await board.rollDice(state.dice, [state.turn, state.turn], false);
      else board.clearDice();
    }
    async function newLocal() {
      busy = true;
      const winner = state.winner;
      let a = die();
      let b = die();
      while (a === b) b = die();
      let next = R.fresh(kind);
      const rolls = kind === 'short' || winner === null;
      next.turn = rolls ? (a > b ? 0 : 1) : winner;
      if (kind === 'short') next = R.roll(next, a, b);
      setState(next);
      keep();
      board.clearDice();
      paint();
      await opening(rolls ? [a, b] : null);
      if (!alive) return;
      busy = false;
      await nextTurn();
    }
    async function rematch() {
      NardiFx.unlock();
      if (mode !== 'online') return newLocal();
      try { adopt(await api_('again')); } catch (e) { toast(e.message); }
    }
    function menu() {
      const items = [];
      if (state.winner === null && mode === 'online' && players[1]) {
        items.push([t('დანებება'), () => sheet([[t('კი, ვნებდები'), async () => { try { adopt(await api_('resign')); } catch (e) { toast(e.message); } }, true]], t('ნამდვილად გინდა დანებება?')), true]);
      }
      if (mode !== 'online') {
        items.push([t('ახალი პარტია'), () => { if (!busy) { state = { ...state, winner: null }; newLocal(); } }]);
        items.push([t('ანგარიშის განულება'), () => { score = [0, 0]; keep(); paint(); }]);
      } else items.push([t('მეგობრის მოწვევა'), () => invite(code, kind).catch((e) => toast(e.message))]);
      items.push([t('წესები'), () => sheet([], kind === 'short'
        ? t('მოკლე: ქვებს სახლში მიიყვან და გაიტან. მარტო მდგომ ქვას კლავ, ის თავიდან შემოდის. ორ ან მეტ ქვაზე ვერ დადგები. ორივე კამათელი უნდა გათამაშდეს.')
        : t('გრძელი: ორივე ერთი მიმართულებით მიდის, მოკვლა არ არის. თავიდან სვლაზე ერთი ქვა იხსნება (პირველ სვლაზე 3-3, 4-4, 6-6 — ორი). ექვსი ზედიზედ წერტილის გადაკეტვა არ შეიძლება, თუ მოწინააღმდეგის არცერთი ქვა არ არის წინ.'))]);
      sheet(items);
    }

    // ---- ონლაინ ----
    function sendEmote(e) {
      emoteBar.hidden = true;
      showEmote(e, true);
      api_('emote', { e }).catch((err) => toast(err.message));
    }
    function showEmote(e, mine) {
      const node = el('span', { className: mine ? 'mine' : '' }, e);
      float.append(node);
      NardiFx.play('pick');
      setTimeout(() => node.remove(), 2200);
    }
    function meta(next) {
      players = next.players;
      viewer = next.you;
      score = next.score;
      online = next.online;
      again = next.again;
    }
    function adopt(next) {
      meta(next);
      queue = queue.then(() => apply(next)).catch((e) => { console.error(e); setState(next.state); busy = false; paint(); });
      return queue;
    }
    async function apply(next) {
      if (!alive) return;
      if (next.seq <= seq) { paintCards(); paintCover(!players[1]); return; }
      const missed = next.seq > seq + 1;
      seq = next.seq;
      const last = next.last;
      const theirs = last && last.by !== undefined && last.by !== viewer;
      const running = state.winner === null;
      busy = true;
      if (last?.type === 'start') {
        setState(next.state);
        board.clearDice();
        paint();
        await opening(last.dice);
      } else if (!missed && theirs && last.type === 'roll') {
        setState(next.state);
        paint();
        await showRoll(last.dice, last.by);
      } else if (!missed && theirs && last.type === 'play') {
        let now = state.dice ? state : R.roll(state, ...last.dice);
        paint();
        for (const m of last.moves) {
          await wait(220);
          if (!alive) return;
          await board.move(now, last.by, m);
          now = R.apply(now, m);
          work = now;
          board.spent(last.dice, now.left);
        }
        await wait(350);
        setState(next.state);
        board.clearDice();
      } else if (!(last?.type === 'play' && !theirs && state.turn === next.state.turn)) {
        // საკუთარი სვლის პასუხი, დანებება ან გამოტოვებული მოვლენა.
        setState(next.state);
        if (state.dice) await board.rollDice(state.dice, [state.turn, state.turn], false);
        else board.clearDice();
      } else setState(next.state);
      if (!alive) return;
      busy = false;
      if (state.winner !== null) {
        if (running && (theirs || last?.type === 'resign')) return ending();
        return paint();
      }
      // საკუთარი სვლის შემდეგ nextTurn-ს finish() იძახებს.
      if (theirs || last?.type === 'start' || missed) await nextTurn(); else paint();
    }

    async function start() {
      if (mode === 'online') {
        let first;
        try { first = await api_('join'); } catch (e) { toast(e.message); location.hash = '#/nardi'; return; }
        if (id !== renderId) return;
        kind = first.state.kind;
        meta(first);
        // ახლად დაწყებულზე გამხსნელი გაგორებაც ჩანს.
        if (first.last?.type === 'start' && first.players[1] && first.state.turns[0] + first.state.turns[1] === 0) {
          seq = first.seq - 1;
          state = R.fresh(kind);
          work = state;
          return adopt(first);
        }
        seq = first.seq;
        setState(first.state);
        if (state.dice) await board.rollDice(state.dice, [state.turn, state.turn], false);
        busy = false;
        if (state.winner !== null) return paint();
        return nextTurn();
      }
      viewer = 0;
      const saved = stored(saveKey);
      if (saved?.state?.p && saved.state.kind === kind) {
        score = saved.score || [0, 0];
        if (saved.state.winner === null) {
          setState(saved.state);
          if (state.dice) await board.rollDice(state.dice, [state.turn, state.turn], false);
          busy = false;
          return nextTurn();
        }
      }
      return newLocal();
    }

    // დაფასთან რომ ვზივარ, სერვერმა იცოდეს; თან გამოტოვებული სვლაც მოვა.
    const beat = mode === 'online' ? setInterval(() => { if (!document.hidden) api_('here').then((next) => { if (alive) adopt(next); }).catch(() => {}); }, 20000) : null;
    view = {
      leave() {
        alive = false;
        clearInterval(beat);
        clearTimeout(banner.timer);
        board.stop();
      },
      onNardi(next) { if (next.code === code) adopt(next); },
      onEmote(data) { if (data.code === code) showEmote(data.e, false); },
      refresh() { if (mode === 'online') api_('here').then(adopt).catch(() => {}); },
    };
    start();
    // ტესტისთვის
    table.current = { get state() { return work; }, get busy() { return busy; }, board, get viewer() { return viewer; } };
  }

  function screen(id, rest) {
    if (!rest) return lobby(id);
    const local = /^(bot|local)-(short|long)$/.exec(rest);
    if (local) return table({ mode: local[1], kind: local[2], id });
    return table({ mode: 'online', kind: 'short', code: rest, id });
  }

  return { card, preview, screen, get current() { return table.current; } };
})();
