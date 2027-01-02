'use strict';
// ---- ჯგუფური ზარი ----
// ყველა ყველას პირდაპირ უკავშირდება (WebRTC mesh), ამიტომ მონაწილეები შეზღუდულია.
// სერვერი მხოლოდ გადასცემს კავშირის აღწერებს; ხმა და ვიდეო არსად ინახება.
const MAX = 6;
const RING_MEMBERS = 50; // უფრო დიდ სივრცეში ტელეფონებს არ ვაწუხებთ
const CID = /^[a-z0-9]{8,32}$/;

module.exports = ({ q, Fail, limit, push, streams, send, readJson, room, memberIds, safety, iceServers, notify, busy }) => {
  const live = new Map(); // roomId -> { video, started, peers: Map cid -> {userId, name, avatar} }

  const people = (c) => [...c.peers].map(([cid, p]) => ({ cid, id: p.userId, name: p.name, avatar: p.avatar }));
  const state = (roomId) => { const c = live.get(roomId); return { group: roomId, count: c ? c.peers.size : 0, video: !!c?.video }; };
  const tell = (roomId) => { for (const id of memberIds(roomId)) push(id, 'gcall', { type: 'state', ...state(roomId) }); };

  function drop(roomId, cid) {
    const c = live.get(roomId);
    const gone = c?.peers.get(cid);
    if (!gone) return;
    c.peers.delete(cid);
    for (const p of c.peers.values()) push(p.userId, 'gcall', { type: 'left', group: roomId, cid });
    push(gone.userId, 'gcall', { type: 'out', group: roomId, cid });
    if (!c.peers.size) live.delete(roomId);
    tell(roomId);
  }
  // ჯგუფიდან გაგდებული, დაბლოკილი ან წაშლილი ზარიდანაც გადის. roomId-ის გარეშე — ყველა ზარიდან.
  function cut(userId, roomId) {
    for (const [id, c] of live) {
      if (roomId !== undefined && id !== roomId) continue;
      for (const [cid, p] of c.peers) if (p.userId === userId) drop(id, cid);
    }
  }
  const inCall = (userId) => [...live.values()].some((c) => [...c.peers.values()].some((p) => p.userId === userId));
  // კავშირი თუ 20 წამით დაიკარგა, ზარიდან გადის.
  function left(userId) {
    setTimeout(() => { if (!streams.has(userId)) cut(userId); }, 20000).unref();
  }

  async function handle(route, req, res, url, me) {
    if (route === 'GET /api/gcall') {
      const r = room(Number(url.searchParams.get('group')), me.id);
      return send(res, 200, { ...state(r.id), max: MAX, allowed: !r.official });
    }
    if (!route.startsWith('POST /api/gcall/')) return false;
    const b = await readJson(req, 64 * 1024);
    const cid = String(b.cid || '');
    if (!CID.test(cid)) throw new Fail(400, 'არასწორი მოთხოვნა');
    const roomId = Number(b.group);

    if (route === 'POST /api/gcall/join') {
      const r = room(roomId, me.id);
      if (r.official) throw new Fail(403, 'ამის უფლება არ გაქვს');
      limit(`gjoin:${me.id}`, 30, 600000);
      if (busy(me.id)) throw new Fail(409, 'უკვე ზარზე ხარ');
      cut(me.id); // სხვა ჯგუფის ზარი ან ჩემი სხვა მოწყობილობა
      let c = live.get(r.id);
      const started = !c;
      if (c && c.peers.size >= MAX) throw new Fail(409, 'ზარში ადგილი აღარ არის');
      if (!c) live.set(r.id, (c = { video: !!b.video, peers: new Map() }));
      // ვისთანაც ბლოკია, ერთმანეთს არ ვაკავშირებთ.
      const others = people(c).filter((p) => !safety.between(me.id, p.id));
      c.peers.set(cid, { userId: me.id, name: me.name, avatar: me.avatar });
      tell(r.id);
      if (started) {
        const ids = memberIds(r.id).filter((id) => id !== me.id && !safety.hasBlocked(id, me.id));
        for (const id of ids) push(id, 'gcall', { type: 'ring', group: r.id, name: r.name, by: me.name, video: c.video });
        if (ids.length <= RING_MEMBERS) notify(me, r, ids, c.video);
      }
      return send(res, 200, { peers: others, video: c.video, iceServers: iceServers(req, me.id), name: r.name });
    }

    const c = live.get(roomId);
    const mine = c?.peers.get(cid);
    if (route === 'POST /api/gcall/leave') {
      if (mine?.userId === me.id) drop(roomId, cid);
      return send(res, 200, {});
    }
    if (route === 'POST /api/gcall/signal') {
      if (mine?.userId !== me.id) throw new Fail(404, 'ზარი უკვე დასრულდა');
      room(roomId, me.id);
      const to = c.peers.get(String(b.to || ''));
      if (!to || safety.between(me.id, to.userId)) throw new Fail(404, 'ზარი უკვე დასრულდა');
      limit(`gsignal:${me.id}`, 600, 60000);
      const data = {};
      if (b.sdp) {
        if (!['offer', 'answer'].includes(b.sdp.type) || typeof b.sdp.sdp !== 'string' || !b.sdp.sdp.startsWith('v=0')) throw new Fail(400, 'არასწორი მოთხოვნა');
        data.sdp = { type: b.sdp.type, sdp: b.sdp.sdp };
      } else {
        const x = b.candidate;
        if (!x || typeof x.candidate !== 'string' || x.candidate.length > 1000) throw new Fail(400, 'არასწორი მოთხოვნა');
        data.candidate = { candidate: x.candidate, sdpMid: String(x.sdpMid ?? ''), sdpMLineIndex: Number(x.sdpMLineIndex) || 0 };
      }
      push(to.userId, 'gcall', { type: 'signal', group: roomId, from: cid, to: b.to, peer: { cid, id: me.id, name: me.name, avatar: me.avatar }, ...data });
      return send(res, 200, {});
    }
    throw new Fail(404, 'ვერ მოიძებნა');
  }

  return { handle, cut, left, inCall };
};
