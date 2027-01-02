'use strict';
// ---- ჯგუფური ზარი ----
// ყველა ყველას პირდაპირ უკავშირდება; ახლად შესული სთავაზობს კავშირს უკვე მყოფებს.
let gcall = null;

const [joinGroupCall, leaveGroupCall, closeGroupCall, onGroupCall] = (() => {
  const gcallApi = (path, body) => api(`/api/gcall/${path}`, { method: 'POST', body: { cid: CID, ...body } });

  async function joinGroupCall(group, video) {
    if (call || gcall) return toast(t('უკვე ზარზე ხარ'));
    const g = { group, video, peers: new Map(), early: [], unplaced: new Map(), ready: false };
    gcall = g;
    document.querySelector('.gring')?.remove();
    try {
      const media = await getMedia(video);
      const quit = () => media.getTracks().forEach((x) => x.stop());
      if (gcall !== g) return quit();
      g.media = media;
      const data = await gcallApi('join', { group, video: media.getVideoTracks().length > 0 });
      if (gcall !== g) { gcallApi('leave', { group }).catch(() => {}); return quit(); }
      g.ice = data.iceServers;
      groupCallScreen(g, data.name);
      window.NuboNative?.inCall?.(true);
      for (const person of data.peers) offerPeer(g, person).catch(() => {});
      g.ready = true;
      g.early.splice(0).forEach(onGroupCall);
      paintCount(g);
    } catch (e) {
      if (gcall === g) { closeGroupCall(); toast(e.message); }
    }
  }

  function groupCallScreen(g, name) {
    const grid = el('div', { className: 'ggrid' });
    const status = el('p', { className: 'callstate', role: 'status' });
    const round = (ic, label, onclick, extra = '') => el('button', { type: 'button', className: `callbtn ${extra}`, 'aria-label': t(label), title: t(label), onclick }, icon(ic));
    const toggle = (ic, label, kind) => {
      const b = round(ic, label, () => {
        const track = g.media.getTracks().find((x) => x.kind === kind);
        if (!track) return;
        track.enabled = !track.enabled;
        b.setAttribute('aria-pressed', String(!track.enabled));
      });
      b.setAttribute('aria-pressed', 'false');
      return b;
    };
    const camera = g.media.getVideoTracks().length > 0;
    const buttons = el('div', { className: 'callbar' }, toggle('mic', 'მიკროფონის გამორთვა', 'audio'),
      ...(camera ? [toggle('video', 'კამერის გამორთვა', 'video'), round('flip', 'კამერის შეცვლა', () => flipGroupCamera(g))] : []),
      round('hangup', 'გათიშვა', () => leaveGroupCall(), 'no'));
    const mine = tile(g, { name: t('შენ'), id: me.id, avatar: me.avatar });
    mine.video.muted = true;
    mine.video.srcObject = g.media;
    if (camera) mine.node.classList.add('seeing', 'mine');
    grid.append(mine.node);
    g.mine = mine;
    g.grid = grid;
    g.status = status;
    g.box = el('div', { className: 'callui group', role: 'dialog', 'aria-label': t('ჯგუფური ზარი') }, el('div', { className: 'ghead' }, el('h2', {}, name), status), grid, buttons);
    document.body.append(g.box);
  }
  function tile(g, person) {
    const video = el('video', { autoplay: true, playsInline: true });
    const note = el('small', {});
    const node = el('div', { className: 'gtile' }, video, avatar(person), el('b', {}, person.name), note);
    return { node, video, note };
  }
  const paintCount = (g) => {
    g.status.textContent = g.peers.size ? t('ზარში: {n}', { n: g.peers.size + 1 }) : t('ველოდებით სხვებს…');
    g.grid.dataset.count = String(g.peers.size + 1);
  };

  function addPeer(g, person) {
    dropPeer(g, person.cid);
    const pc = new RTCPeerConnection({ iceServers: g.ice });
    const view = tile(g, person);
    const peer = { cid: person.cid, pc, ...view, stream: new MediaStream(), pending: [], out: [], sent: false };
    g.peers.set(person.cid, peer);
    g.grid.append(view.node);
    view.note.textContent = t('უკავშირდება…');
    pc.onicecandidate = (e) => { if (e.candidate) { peer.out.push(e.candidate.toJSON()); sendCandidates(g, peer); } };
    pc.ontrack = (e) => {
      peer.stream.addTrack(e.track);
      if (view.video.srcObject !== peer.stream) view.video.srcObject = peer.stream;
      view.video.play().catch(() => {});
      if (e.track.kind === 'video') view.node.classList.add('seeing');
    };
    pc.onconnectionstatechange = () => {
      if (g.peers.get(person.cid) !== peer) return;
      const state = pc.connectionState;
      view.note.textContent = state === 'connected' ? '' : state === 'failed' ? t('კავშირი ვერ დამყარდა') : t('უკავშირდება…');
      if (state === 'connected') limitVideo(pc);
    };
    paintCount(g);
    return peer;
  }
  // ჯგუფში ყველას ცალკე ვუგზავნით, ამიტომ ვიდეოს სიჩქარეს ვზღუდავთ.
  function limitVideo(pc) {
    for (const sender of pc.getSenders()) {
      if (sender.track?.kind !== 'video') continue;
      const p = sender.getParameters();
      if (!p.encodings?.length) continue;
      p.encodings[0].maxBitrate = 300000;
      sender.setParameters(p).catch(() => {});
    }
  }
  // კანდიდატები აღწერის მერე იგზავნება, რომ მეორე მხარეს მიმღები უკვე ჰქონდეს.
  function sendCandidates(g, peer) {
    while (peer.sent && peer.out.length) gcallApi('signal', { group: g.group, to: peer.cid, candidate: peer.out.shift() }).catch(() => {});
  }
  async function describe(g, peer) {
    await peer.pc.setLocalDescription();
    await gcallApi('signal', { group: g.group, to: peer.cid, sdp: { type: peer.pc.localDescription.type, sdp: peer.pc.localDescription.sdp } });
    peer.sent = true;
    sendCandidates(g, peer);
  }
  async function offerPeer(g, person) {
    const peer = addPeer(g, person);
    g.media.getTracks().forEach((track) => peer.pc.addTrack(track, g.media));
    // კამერა თუ არ მაქვს, სხვების ვიდეო მაინც მივიღო.
    if (!g.media.getVideoTracks().length) peer.pc.addTransceiver('video', { direction: 'recvonly' });
    await describe(g, peer);
  }
  function dropPeer(g, cid) {
    const peer = g.peers.get(cid);
    if (!peer) return;
    g.peers.delete(cid);
    peer.pc.close();
    peer.node.remove();
  }

  async function onSignal(g, data) {
    if (data.sdp?.type === 'offer') {
      const peer = addPeer(g, data.peer);
      await peer.pc.setRemoteDescription(data.sdp);
      g.media.getTracks().forEach((track) => peer.pc.addTrack(track, g.media));
      for (const c of g.unplaced.get(data.from) || []) peer.pc.addIceCandidate(c).catch(() => {});
      g.unplaced.delete(data.from);
      return describe(g, peer);
    }
    const peer = g.peers.get(data.from);
    if (data.sdp) {
      if (!peer) return;
      await peer.pc.setRemoteDescription(data.sdp);
      peer.pending.splice(0).forEach((c) => peer.pc.addIceCandidate(c).catch(() => {}));
    } else if (peer?.pc.remoteDescription) await peer.pc.addIceCandidate(data.candidate);
    else if (peer) peer.pending.push(data.candidate);
    else g.unplaced.set(data.from, [...(g.unplaced.get(data.from) || []), data.candidate]);
  }

  async function flipGroupCamera(g) {
    const old = g.media.getVideoTracks()[0];
    if (!old) return;
    g.facing = g.facing === 'environment' ? 'user' : 'environment';
    try {
      const track = (await navigator.mediaDevices.getUserMedia({ video: { facingMode: g.facing } })).getVideoTracks()[0];
      if (gcall !== g) return track.stop();
      for (const peer of g.peers.values()) await peer.pc.getSenders().find((s) => s.track === old)?.replaceTrack(track);
      g.media.removeTrack(old);
      g.media.addTrack(track);
      track.enabled = old.enabled;
      old.stop();
      g.mine.video.srcObject = new MediaStream(g.media.getTracks());
    } catch { toast(t('კამერის შეცვლა ვერ მოხერხდა')); }
  }

  function closeGroupCall() {
    const g = gcall;
    if (!g) return;
    gcall = null;
    for (const cid of [...g.peers.keys()]) dropPeer(g, cid);
    g.media?.getTracks().forEach((x) => x.stop());
    g.box?.remove();
    window.NuboNative?.inCall?.(false);
  }
  function leaveGroupCall() {
    if (!gcall) return;
    gcallApi('leave', { group: gcall.group }).catch(() => {});
    closeGroupCall();
  }

  // სხვამ დაიწყო: ქვემოთ ჩანს „შეერთება“.
  function groupRingBanner(data) {
    document.querySelector('.gring')?.remove();
    const box = el('div', { className: 'gring glass', role: 'alertdialog', 'aria-label': t('ჯგუფური ზარი') },
      el('div', {}, el('b', {}, data.name), el('small', {}, t('{name} იწყებს ჯგუფურ ზარს', { name: data.by }))),
      el('button', { type: 'button', className: 'gjoin', onclick: () => { location.hash = `#/group/${data.group}`; joinGroupCall(data.group, data.video); } }, t('შეერთება')),
      el('button', { type: 'button', 'aria-label': t('დახურვა'), onclick: () => box.remove() }, '✕'));
    box.dataset.group = data.group;
    document.body.append(box);
    navigator.vibrate?.([300, 200, 300]);
    setTimeout(() => box.remove(), 30000);
  }

  function onGroupCall(data) {
    if (data.type === 'ring') { if (!call && !gcall) groupRingBanner(data); return; }
    if (data.type === 'state') {
      if (!data.count) document.querySelector(`.gring[data-group="${data.group}"]`)?.remove();
      view.onGcall?.(data);
      return;
    }
    const g = gcall;
    if (!g || g.group !== data.group) return;
    if (data.type === 'signal' && data.to !== CID) return;
    if (!g.ready) { g.early.push(data); return; }
    if (data.type === 'signal') onSignal(g, data).catch(() => {});
    else if (data.type === 'left') { dropPeer(g, data.cid); paintCount(g); }
    else if (data.type === 'out' && data.cid === CID) closeGroupCall(); // გამაგდეს ან სხვა მოწყობილობიდან შევედი
  }

  addEventListener('pagehide', () => {
    if (!gcall) return;
    fetch('/api/gcall/leave', { method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json', 'X-Nubo': '1' }, body: JSON.stringify({ group: gcall.group, cid: CID }) });
  });

  return [joinGroupCall, leaveGroupCall, closeGroupCall, onGroupCall];
})();
