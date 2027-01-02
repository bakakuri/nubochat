'use strict';
// ---- ერთად ყურება ----
const Watch = (() => {
  const YT = 'https://www.youtube-nocookie.com';
  let room = null; // { code, members, player }
  const LINK = /^🎬 ([^\n]*)\n#\/watch\/([A-Za-z0-9_-]{8,20})$/u;

  function card(body) {
    const found = LINK.exec(body || '');
    if (!found) return null;
    return el('a', { className: 'musiccard', href: `#/watch/${found[2]}` }, el('i', { 'aria-hidden': 'true' }, '🎬'),
      el('span', {}, el('b', {}, found[1]), el('small', {}, `Nubo · ${t('შეერთება')}`)));
  }
  const preview = (body) => (LINK.test(body || '') ? body.split('\n')[0] : body);

  async function start(film, episode) {
    try {
      const data = await api('/api/watch/new', { method: 'POST', body: { film, episode } });
      location.hash = `#/watch/${data.code}`;
    } catch (e) { toast(e.message); }
  }

  async function invite(code, title) {
    const { chats } = await api('/api/chats');
    const list = chats.filter((c) => !c.archived && !c.official && !c.blocked);
    if (!list.length) return toast(t('ჯერ ჩატი არ გაქვს'));
    const body = `🎬 ${t('ერთად ვუყუროთ')}: ${title}\n#/watch/${code}`;
    sheet(list.slice(0, 30).map((c) => [c.name, async () => {
      try {
        await api('/api/messages', { method: 'POST', body: { ...(c.grp ? { group: c.id } : { to: c.id }), body } });
        toast(t('გაიგზავნა'));
      } catch (e) { toast(e.message); }
    }]), t('ვის გავუგზავნოთ?'));
  }

  // ფლეიერი: apply(state) სხვისი მოქმედებაა; send() ჩემი. „quiet“ — რომ ექო არ დაბრუნდეს.
  function player(video, send) {
    let want = { playing: false, pos: 0, at: Date.now() };
    let quiet = Date.now() + 2500;
    const wanted = () => (want.playing ? want.pos + (Date.now() - want.at) / 1000 : want.pos);
    const mine = (playing, pos) => {
      if (Date.now() < quiet || document.hidden) return;
      want = { playing, pos, at: Date.now() };
      send(want);
    };
    const remember = (state) => { want = { ...state, at: Date.now() }; quiet = Date.now() + 1500; };

    if (video.source === 'file') {
      const node = el('video', { src: video.url, controls: true, playsInline: true, preload: 'auto' });
      const tap = el('button', { type: 'button', className: 'watch', hidden: true, onclick: () => { tap.hidden = true; node.currentTime = wanted(); node.play().catch(() => {}); } }, `▶ ${t('შეერთება')}`);
      node.addEventListener('play', () => mine(true, node.currentTime));
      node.addEventListener('pause', () => { if (!node.ended) mine(false, node.currentTime); });
      node.addEventListener('seeked', () => { if (Math.abs(node.currentTime - wanted()) > 2) mine(!node.paused, node.currentTime); });
      return {
        nodes: [node, tap],
        apply(state) {
          remember(state);
          if (Math.abs(node.currentTime - state.pos) > 1.5) node.currentTime = state.pos;
          if (state.playing && node.paused) node.play().catch(() => { tap.hidden = false; });
          if (!state.playing && !node.paused) node.pause();
        },
        stop() { node.pause(); node.removeAttribute('src'); },
      };
    }

    const yt = video.source === 'youtube';
    const src = yt ? `${YT}/embed/${video.ref}?enablejsapi=1&playsinline=1&rel=0&origin=${encodeURIComponent(location.origin)}` : `https://archive.org/embed/${video.ref}`;
    const frame = el('iframe', { title: t('ფილმი'), allow: 'autoplay; fullscreen; encrypted-media; picture-in-picture', allowFullscreen: true, referrerPolicy: 'strict-origin-when-cross-origin', src });
    const box = el('div', { className: 'player' }, frame);
    if (!yt) return { nodes: [box, el('p', { className: 'hint' }, t('ამ ფილმზე პაუზის და გადახვევის სინქრონი არ მუშაობს.'))], apply() {}, stop() { frame.src = 'about:blank'; } };

    const post = (data) => frame.contentWindow?.postMessage(JSON.stringify(data), YT);
    const command = (func, ...args) => post({ event: 'command', func, args });
    let ready = false;
    let status = -1; // 1 უკრავს, 2 პაუზაა
    const sync = () => {
      command('seekTo', wanted(), true);
      command(want.playing ? 'playVideo' : 'pauseVideo');
      quiet = Date.now() + 2500;
    };
    const listen = (e) => {
      if (e.origin !== YT || e.source !== frame.contentWindow) return;
      let data;
      try { data = JSON.parse(e.data); } catch { return; }
      if (!ready && (data.event === 'onReady' || data.event === 'initialDelivery')) { ready = true; sync(); }
      const info = data.event === 'infoDelivery' ? data.info : null;
      if (!info) return;
      if (typeof info.playerState === 'number') status = info.playerState;
      const time = typeof info.currentTime === 'number' ? info.currentTime : null;
      if (time === null) return;
      if (status === 1 && (!want.playing || Math.abs(time - wanted()) > 3)) mine(true, time);
      else if (status === 2 && (want.playing || Math.abs(time - wanted()) > 3)) mine(false, time);
    };
    addEventListener('message', listen);
    // ფლეიერი „მოსმენას“ მხოლოდ ჩატვირთვის მერე პასუხობს.
    const hello = setInterval(() => { if (ready) clearInterval(hello); else post({ event: 'listening', id: 'nubo' }); }, 500);
    return {
      nodes: [box],
      apply(state) {
        remember(state);
        if (ready) sync();
      },
      stop() { clearInterval(hello); removeEventListener('message', listen); frame.src = 'about:blank'; },
    };
  }

  const names = (members) => members.filter((m) => m.id !== me.id).map((m) => m.name).join(', ');

  async function screen(id, code) {
    let data;
    try {
      data = await api('/api/watch/join', { method: 'POST', body: { code } });
    } catch (e) { toast(e.message); location.hash = '#/'; return; }
    if (id !== renderId) return;
    const who = el('p', { className: 'watchers', role: 'status' });
    let last = Promise.resolve();
    // რიგით ვაგზავნით, რომ ძველმა მდგომარეობამ ახალი არ გადაფაროს.
    const send = (state) => {
      last = last.then(() => api('/api/watch/state', { method: 'POST', body: { code, playing: state.playing, pos: state.pos } })).catch((e) => toast(e.message));
    };
    const p = player(data.video, send);
    const paint = () => { who.textContent = names(room.members) ? t('ერთად უყურებთ: {names}', { names: names(room.members) }) : t('გაუგზავნე მოწვევა — ერთად რომ ნახოთ.'); };
    room = { code, members: data.members, player: p };
    const head = subhead('#/nubo/cinema', data.title);
    app.replaceChildren(head, el('div', { className: 'scroll' }, el('div', { className: 'watchroom' }, ...p.nodes, who,
      el('button', { type: 'button', className: 'gradient', onclick: () => invite(code, data.title).catch((e) => toast(e.message)) }, t('მეგობრის მოწვევა')))));
    paint();
    p.apply(data.state);
    const here = room;
    view = {
      leave() {
        p.stop();
        if (room === here) room = null;
        api('/api/watch/leave', { method: 'POST', body: { code } }).catch(() => {});
      },
      onWatch(next) {
        if (next.code !== code) return;
        room.members = next.members;
        paint();
        p.apply(next.state);
      },
    };
  }

  return { card, preview, start, screen };
})();
