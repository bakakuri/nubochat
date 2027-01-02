'use strict';
// ---- ზარები (WebRTC) ----
// ამ ჩანართის იდენტიფიკატორი: ერთი ადამიანის რამდენიმე მოწყობილობა ერთმანეთში არ აირევა.
const CID = Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, '0')).join('');
let call = null; // მიმდინარე ზარი
let ringer = null;

const callApi = (path, body) => api(`/api/call/${path}`, { method: 'POST', body: { cid: CID, ...body } });

function ringtone(incoming) {
  stopRingtone();
  const Audio = window.AudioContext || window.webkitAudioContext;
  if (!Audio) return;
  const audio = new Audio();
  const beep = () => {
    if (incoming) navigator.vibrate?.([300, 200, 300]);
    for (const at of incoming ? [0, 0.35] : [0]) {
      const tone = audio.createOscillator();
      const volume = audio.createGain();
      tone.frequency.value = incoming ? 660 : 440;
      volume.gain.value = incoming ? 0.12 : 0.05;
      tone.connect(volume).connect(audio.destination);
      tone.start(audio.currentTime + at);
      tone.stop(audio.currentTime + at + (incoming ? 0.25 : 1));
    }
  };
  beep();
  ringer = { audio, timer: setInterval(beep, incoming ? 2000 : 4000) };
}
function stopRingtone() {
  if (!ringer) return;
  clearInterval(ringer.timer);
  ringer.audio.close().catch(() => {});
  navigator.vibrate?.(0);
  ringer = null;
}

// ვიდეო თუ ვერ ჩაირთო (კამერა არ არის ან აპი ძველია), ზარი ხმით გრძელდება.
async function getMedia(video) {
  if (!navigator.mediaDevices?.getUserMedia || !window.RTCPeerConnection) throw new Error(t('ამ მოწყობილობაზე ზარი არ მუშაობს'));
  if (video) {
    try { return await navigator.mediaDevices.getUserMedia({ audio: true, video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } } }); }
    catch { toast(t('კამერა ვერ ჩაირთო. აპში: განაახლე აპი და მიეცი ნებართვა.')); }
  }
  try { return await navigator.mediaDevices.getUserMedia({ audio: true }); }
  catch { throw new Error(t('მიკროფონზე წვდომა არ არის. აპში: განაახლე აპი და მიეცი ნებართვა.')); }
}

// ---- ზარის ეკრანი ----
function callScreen(c) {
  const status = el('p', { className: 'callstate', role: 'status' });
  const remote = el('video', { className: 'remote', autoplay: true, playsInline: true });
  const local = el('video', { className: 'local', autoplay: true, playsInline: true, muted: true, hidden: true });
  const buttons = el('div', { className: 'callbar' });
  const box = el('div', { className: 'callui', role: 'dialog', 'aria-label': t('ზარი') }, remote,
    el('div', { className: 'callwho' }, avatar(c.peer), el('h2', {}, c.peer.name), status), local, buttons);
  document.body.append(box);
  const round = (name, label, onclick, extra = '') => el('button', { type: 'button', className: `callbtn ${extra}`, 'aria-label': t(label), title: t(label), onclick }, icon(name));
  const toggle = (name, label, kind) => {
    const b = round(name, label, () => {
      const track = c.media?.getTracks().find((x) => x.kind === kind);
      if (!track) return;
      track.enabled = !track.enabled;
      b.setAttribute('aria-pressed', String(!track.enabled));
    });
    b.setAttribute('aria-pressed', 'false');
    return b;
  };
  c.ui = {
    box, remote, local,
    say: (text) => (status.textContent = text),
    incoming() {
      buttons.replaceChildren(round('hangup', 'უარყოფა', hangUp, 'no'), round(c.video ? 'video' : 'phone', 'პასუხი', answerCall, 'yes'));
    },
    talking() {
      const tracks = c.media?.getVideoTracks() || [];
      buttons.replaceChildren(toggle('mic', 'მიკროფონის გამორთვა', 'audio'),
        ...(tracks.length ? [toggle('video', 'კამერის გამორთვა', 'video'), round('flip', 'კამერის შეცვლა', flipCamera)] : []),
        round('hangup', 'გათიშვა', hangUp, 'no'));
      if (tracks.length) {
        local.srcObject = new MediaStream(tracks);
        local.hidden = false;
      }
    },
  };
}

function closeCall(text) {
  setTimeout(() => view.onCallEnd?.(), 300); // სიაში ბოლო ზარი ადის
  const c = call;
  if (!c) return;
  call = null;
  stopRingtone();
  clearInterval(c.clock);
  clearTimeout(c.lost);
  c.pc?.close();
  c.media?.getTracks().forEach((x) => x.stop());
  window.NuboNative?.inCall?.(false);
  const done = () => { c.ui.box.remove(); if (location.hash === '#/calls') render(); };
  if (!text) return done();
  c.ui.say(text);
  c.ui.box.classList.add('over');
  setTimeout(done, 1500);
}
function hangUp() {
  const c = call;
  if (!c) return;
  if (c.id) callApi('end', { id: c.id }).catch(() => {});
  closeCall();
}

function sendIce(c) {
  while (c.ready && c.out.length) callApi('ice', { id: c.id, candidate: c.out.shift() }).catch(() => {});
}
function takeIce(c) {
  while (c.pc?.remoteDescription && c.in.length) c.pc.addIceCandidate(c.in.shift()).catch(() => {});
}
function connectPeer(c, iceServers) {
  const pc = new RTCPeerConnection({ iceServers });
  c.pc = pc;
  c.media.getTracks().forEach((track) => pc.addTrack(track, c.media));
  pc.onicecandidate = (e) => { if (e.candidate) { c.out.push(e.candidate.toJSON()); sendIce(c); } };
  pc.ontrack = (e) => {
    if (c.ui.remote.srcObject !== e.streams[0]) c.ui.remote.srcObject = e.streams[0];
    c.ui.remote.play().catch(() => {});
    if (e.track.kind === 'video') c.ui.box.classList.add('seeing');
  };
  pc.onconnectionstatechange = () => {
    if (call !== c) return;
    if (pc.connectionState === 'connected') {
      clearTimeout(c.lost);
      stopRingtone();
      if (c.clock) return;
      const from = Date.now();
      const tick = () => { const s = Math.floor((Date.now() - from) / 1000); c.ui.say(`${Math.floor(s / 60)}:${two(s % 60)}`); };
      tick();
      c.clock = setInterval(tick, 1000);
    } else if (pc.connectionState === 'failed' || pc.connectionState === 'disconnected') {
      clearTimeout(c.lost);
      c.lost = setTimeout(() => {
        if (call !== c) return;
        callApi('end', { id: c.id }).catch(() => {});
        closeCall(t('კავშირი ვერ დამყარდა'));
      }, pc.connectionState === 'failed' ? 0 : 10000);
    }
  };
  return pc;
}

async function startCall(person, video) {
  if (call || gcall) return toast(t('უკვე ზარზე ხარ'));
  const c = { state: 'out', peer: person, video, in: [], out: [], early: [], ready: false };
  call = c;
  try {
    const { iceServers } = await api(`/api/call/config?to=${person.id}`);
    const media = await getMedia(video);
    if (call !== c) return media.getTracks().forEach((x) => x.stop());
    c.media = media;
    c.video = media.getVideoTracks().length > 0;
    callScreen(c);
    c.ui.talking();
    c.ui.say(t('რეკავს…'));
    window.NuboNative?.inCall?.(true);
    ringtone(false);
    const pc = connectPeer(c, iceServers);
    await pc.setLocalDescription(await pc.createOffer());
    const data = await callApi('start', { to: person.id, video: c.video, sdp: pc.localDescription.sdp });
    if (data.busy) return call === c && closeCall(t('დაკავებულია'));
    if (call !== c) return callApi('end', { id: data.id }).catch(() => {});
    c.id = data.id;
    c.ready = true;
    sendIce(c);
    c.early.splice(0).forEach(onCall);
  } catch (e) {
    if (call === c) {
      if (c.ui) closeCall(); else call = null;
      toast(e.message);
    }
  }
}

async function answerCall() {
  const c = call;
  if (!c || c.state !== 'in') return;
  c.state = 'answering';
  stopRingtone();
  c.ui.say(t('უკავშირდება…'));
  try {
    const { iceServers } = await api('/api/call/config');
    const media = await getMedia(c.video);
    if (call !== c) return media.getTracks().forEach((x) => x.stop());
    c.media = media;
    c.ui.talking();
    window.NuboNative?.inCall?.(true);
    const pc = connectPeer(c, iceServers);
    await pc.setRemoteDescription({ type: 'offer', sdp: c.offer });
    takeIce(c);
    await pc.setLocalDescription(await pc.createAnswer());
    await callApi('answer', { id: c.id, sdp: pc.localDescription.sdp });
    c.ready = true;
    sendIce(c);
  } catch (e) {
    if (call !== c) return;
    hangUp();
    toast(e.message);
  }
}

async function flipCamera() {
  const c = call;
  const old = c?.media?.getVideoTracks()[0];
  if (!old) return;
  c.facing = c.facing === 'environment' ? 'user' : 'environment';
  try {
    const track = (await navigator.mediaDevices.getUserMedia({ video: { facingMode: c.facing } })).getVideoTracks()[0];
    if (call !== c) return track.stop();
    await c.pc.getSenders().find((s) => s.track === old)?.replaceTrack(track);
    c.media.removeTrack(old);
    c.media.addTrack(track);
    track.enabled = old.enabled;
    old.stop();
    c.ui.local.srcObject = new MediaStream([track]);
  } catch { toast(t('კამერის შეცვლა ვერ მოხერხდა')); }
}

// ტელეფონის ზარის ეკრანზე „პასუხს“ დააჭირეს: ვპასუხობთ, როგორც კი ზარი სერვერიდან მოვა.
let wanted = 0;
function answerFromPhone(id) {
  if (!me || !id) return;
  window.NuboNative?.answered?.();
  if (call?.id === id) return answerCall();
  if (call) return;
  wanted = id;
  connect(); // სერვერი მიმდინარე ზარს თავიდან გამოგზავნის
  setTimeout(() => {
    if (wanted !== id) return;
    wanted = 0;
    window.NuboNative?.inCall?.(false);
    toast(t('ზარი უკვე დასრულდა'));
  }, 10000);
}
window.nuboAnswer = answerFromPhone;

// შემომავალი ზარი რეკავს. ეკრანი თუ არ ჩანს, ამას ტელეფონის შეტყობინება აკეთებს.
function announce(c) {
  if (document.hidden && window.NuboNative?.stopRing) return;
  window.NuboNative?.stopRing?.(String(c.id));
  ringtone(true);
}
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && call?.state === 'in' && !ringer) announce(call);
});

// სერვერიდან მოსული მოვლენები (ნებისმიერ ეკრანზე).
function onCall(data) {
  if (data.type === 'ring') {
    if (call) return;
    const c = { state: 'in', id: data.id, peer: data.from, video: data.video, offer: data.sdp, in: [], out: [], ready: false };
    call = c;
    callScreen(c);
    c.ui.incoming();
    c.ui.say(c.video ? t('შემომავალი ვიდეოზარი') : t('შემომავალი ზარი'));
    if (wanted === c.id) { wanted = 0; answerCall(); } else announce(c);
    return;
  }
  const c = call;
  if (!c) return;
  if (!c.id) return c.early?.push(data); // ნომერი სერვერიდან ჯერ არ მოსულა
  if (data.id !== c.id) return;
  if (data.type === 'ice') {
    if (data.cid && data.cid !== CID) return;
    c.in.push(data.candidate);
    takeIce(c);
  } else if (data.type === 'answer' && data.cid === CID && c.state === 'out') {
    c.state = 'on';
    stopRingtone();
    c.ui.say(t('უკავშირდება…'));
    c.pc.setRemoteDescription({ type: 'answer', sdp: data.sdp }).then(() => takeIce(c)).catch(hangUp);
  } else if (data.type === 'taken' && data.cid !== CID && c.state === 'in') {
    closeCall();
  } else if (data.type === 'end') {
    closeCall({ declined: t('ზარი უარყვეს'), missed: t('არ პასუხობს') }[data.reason] || t('ზარი დასრულდა'));
  }
}

// ჩანართის დახურვისას ზარი ითიშება (შემომავალი სხვა მოწყობილობაზე რჩება).
addEventListener('pagehide', () => {
  if (!call?.id || call.state === 'in') return;
  fetch('/api/call/end', { method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json', 'X-Nubo': '1' }, body: JSON.stringify({ id: call.id, cid: CID }) });
});

// ---- ზარების ისტორია ----
const callButtons = (person) => [['phone', 'ხმის ზარი', false], ['video', 'ვიდეოზარი', true]].map(([name, label, video]) =>
  el('button', { type: 'button', className: 'callmini', 'aria-label': `${person.name} — ${t(label)}`, title: t(label), onclick: () => startCall(person, video) }, icon(name)));

async function newCall() {
  const { chats } = await api('/api/chats');
  const people = chats.filter((c) => !c.grp);
  const shade = el('div', { className: 'shade', onclick: (e) => { if (e.target === shade) shade.remove(); } },
    el('div', { className: 'sheet glass pick' }, el('p', { className: 'ask' }, people.length ? t('ვის დაურეკავ?') : t('ჯერ ვინმეს მიწერე — დარეკვა მიმოწერის შემდეგ შეიძლება.')),
      el('div', { className: 'picklist' }, ...people.map((u) => el('div', { className: 'callrow' }, avatar(u), el('b', {}, u.name),
        ...callButtons(u).map((b) => { b.addEventListener('click', () => shade.remove()); return b; })))),
      el('button', { type: 'button', onclick: () => shade.remove() }, t('გაუქმება'))));
  document.body.append(shade);
}

async function callsScreen(id) {
  let calls = [];
  let missed = false;
  const list = el('div', { className: 'calllist' });
  const tabs = ['ყველა', 'გამოტოვებული'].map((label, i) => el('button', { type: 'button', onclick: () => { missed = i === 1; paint(); } }, t(label)));
  app.replaceChildren(appbar(el('button', { type: 'button', className: 'tool accent', 'aria-label': t('ახალი ზარი'), onclick: () => newCall().catch((e) => toast(e.message)) }, icon('plus'))),
    el('div', { className: 'segments', role: 'group' }, ...tabs), el('div', { className: 'scroll' }, list), nav('calls'));
  const isMissed = (c) => !c.out && !c.answered && !c.live;
  function paint() {
    tabs.forEach((b, i) => { b.classList.toggle('on', (i === 1) === missed); b.setAttribute('aria-pressed', String((i === 1) === missed)); });
    const shown = missed ? calls.filter(isMissed) : calls;
    if (!shown.length) return list.replaceChildren(el('div', { className: 'empty' }, illo('calls'), el('p', {}, missed ? t('გამოტოვებული ზარი არ გაქვს.') : t('ზარი ჯერ არ ყოფილა.'))));
    list.replaceChildren(...shown.map((c) => {
      const kind = isMissed(c) ? t('გამოტოვებული') : c.out ? t('გამავალი') : t('შემომავალი');
      const day = dayLabel(c.created);
      return el('div', { className: `callrow${isMissed(c) ? ' missed' : ''}` }, profileLink(c.peer.id, avatar(c.peer)),
        el('a', { href: `#/chat/${c.peer.id}` }, el('b', {}, c.peer.name), el('small', {}, `${c.out ? '↗' : '↙'} ${kind} · ${day === t('დღეს') ? '' : `${day}, `}${time(c.created)}`)),
        ...callButtons(c.peer));
    }));
  }
  async function load() {
    const data = await api('/api/calls');
    if (id !== renderId) return;
    calls = data.calls;
    paint();
    // ზარების გვერდი ნახა — გამოტოვებულის მრიცხველი იშლება.
    if (!document.hidden) await api('/api/call/seen', { method: 'POST', body: { cid: CID } }).then(refreshBadge);
  }
  view = { refresh: load, onCallEnd: load };
  await load();
}
