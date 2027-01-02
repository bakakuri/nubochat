'use strict';
// ზარები (WebRTC). სერვერი მხოლოდ გადასცემს ერთი მხრის აღწერას მეორეს; ხმა და ვიდეო
// პირდაპირ მიდის ან დაშიფრული გადის ჩვენს TURN სერვერზე და არსად ინახება.
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const RING_MS = 45000;
const CID = /^[a-z0-9]{8,32}$/;

module.exports = ({ db, q, Fail, limit, push, streams, send, readJson, secretsDir, turnHost, peer, ring, ringEnd, safety, inGroup = () => false }) => {
  db.exec(`CREATE TABLE IF NOT EXISTS calls(id INTEGER PRIMARY KEY AUTOINCREMENT, caller INTEGER NOT NULL, callee INTEGER NOT NULL,
    video INTEGER NOT NULL, created INTEGER NOT NULL, answered INTEGER, ended INTEGER);
    CREATE INDEX IF NOT EXISTS calls_caller ON calls(caller);
    CREATE INDEX IF NOT EXISTS calls_callee ON calls(callee);
    UPDATE calls SET ended = created WHERE ended IS NULL;`);
  // seen: გამოტოვებული ზარი უკვე ნანახია თუ არა (ძველი ზარები ნანახად ითვლება).
  if (!q('PRAGMA table_info(calls)').all().some((c) => c.name === 'seen')) db.exec('ALTER TABLE calls ADD COLUMN seen INTEGER; UPDATE calls SET seen = 1');
  const unseen = (userId) => q('SELECT COUNT(*) AS n FROM calls WHERE callee = ? AND answered IS NULL AND ended IS NOT NULL AND seen IS NULL').get(userId).n;
  const live = new Map(); // id -> მიმდინარე ზარი

  // TURN-ის საიდუმლოს deploy.sh ქმნის. მის გარეშე ზარი მხოლოდ პირდაპირ კავშირზე იმუშავებს.
  function iceServers(req, userId) {
    let secret = '';
    try { secret = fs.readFileSync(path.join(secretsDir, 'turn-secret'), 'utf8').trim(); } catch {}
    if (!secret) return [];
    const host = turnHost || String(req.headers.host || '').split(':')[0];
    const username = `${Math.floor(Date.now() / 1000) + 6 * 3600}:${userId}`;
    const credential = crypto.createHmac('sha1', secret).update(username).digest('base64');
    return [{ urls: [`stun:${host}:3478`] }, { urls: [`turn:${host}:3478?transport=udp`, `turn:${host}:3478?transport=tcp`], username, credential }];
  }

  // ზარი შეიძლება მხოლოდ იმასთან, ვისაც შენთვის ოდესმე მოუწერია (უცხო ვერ დაგირეკავს).
  function callee(to, meId) {
    const other = peer(Number(to), meId);
    safety.allow(meId, other.id);
    if (!q('SELECT 1 FROM messages WHERE sender = ? AND recipient = ? AND group_id IS NULL LIMIT 1').get(other.id, meId)) {
      throw new Fail(403, 'დარეკვა შეიძლება მას შემდეგ, რაც ეს ადამიანი მოგწერს');
    }
    return other;
  }

  const record = (caller, to, video, ended = null) => Number(q('INSERT INTO calls(caller, callee, video, created, ended) VALUES(?,?,?,?,?)')
    .run(caller, to, video ? 1 : 0, Date.now(), ended).lastInsertRowid);
  const busy = (userId) => [...live.values()].filter((c) => c.caller === userId || c.callee === userId);

  function end(c, reason) {
    if (!live.delete(c.id)) return;
    clearTimeout(c.timer);
    q('UPDATE calls SET ended = ? WHERE id = ?').run(Date.now(), c.id);
    if (reason === 'declined') q('UPDATE calls SET seen = 1 WHERE id = ?').run(c.id); // თვითონ უარყო — ნანახია
    for (const userId of [c.caller, c.callee]) push(userId, 'call', { type: 'end', id: c.id, reason });
    if (!c.answered) phone(ringEnd(c.from, c.callee, c.id, reason)); // ტელეფონი რეკვას წყვეტს
  }
  // ტელეფონის შეტყობინება ზარს არ აყოვნებს და მისი შეცდომა ზარს არ აფუჭებს.
  const phone = (sending) => sending.catch((e) => console.error('შეტყობინება ვერ გაიგზავნა:', e.message));

  const ringData = (c) => ({ type: 'ring', id: c.id, video: c.video, from: c.from, sdp: c.offer });

  // აპი თუ ზარის დროს გაიხსნა, შემომავალი ზარი მაინც გამოჩნდება.
  function replay(userId, stream) {
    for (const c of live.values()) {
      if (c.callee !== userId || c.answered) continue;
      stream.res.write(`event: call\ndata: ${JSON.stringify(ringData(c))}\n\n`);
      for (const candidate of c.ice) stream.res.write(`event: call\ndata: ${JSON.stringify({ type: 'ice', id: c.id, candidate })}\n\n`);
    }
  }

  // კავშირი თუ 30 წამით დაიკარგა, ზარი დასრულებულად ითვლება.
  function left(userId) {
    setTimeout(() => {
      if (streams.has(userId)) return;
      for (const c of busy(userId)) if (c.caller === userId || c.answered) end(c, 'lost');
    }, 30000).unref();
  }
  setInterval(() => { for (const c of live.values()) if (c.answered && Date.now() - c.answered > 4 * 3600000) end(c, 'ended'); }, 60000).unref();

  // მიმდინარე ზარის გაწყვეტა: დაბლოკვისას (ორ ადამიანს შორის) ან ანგარიშის წაშლისას (ყველა).
  function cut(a, b) {
    for (const c of busy(a)) if (b === undefined || c.caller === b || c.callee === b) end(c, 'ended');
  }

  async function handle(route, req, res, url, me) {
    if (route === 'GET /api/call/config') {
      const to = url.searchParams.get('to');
      if (to) callee(to, me.id);
      return send(res, 200, { iceServers: iceServers(req, me.id) });
    }
    if (route === 'GET /api/calls') {
      const calls = q(`SELECT c.id, c.caller = ?1 AS out, c.video, c.created, c.answered, c.ended, u.id AS uid, u.username, u.name, u.avatar
        FROM calls c JOIN users u ON u.id = CASE WHEN c.caller = ?1 THEN c.callee ELSE c.caller END
        WHERE c.caller = ?1 OR c.callee = ?1 ORDER BY c.id DESC LIMIT 100`).all(me.id)
        .map((c) => ({ id: c.id, out: !!c.out, video: !!c.video, created: c.created, live: live.has(c.id), answered: !!c.answered,
          dur: c.answered && c.ended ? Math.round((c.ended - c.answered) / 1000) : 0,
          peer: { id: c.uid, username: c.username, name: c.name, avatar: c.avatar } }));
      return send(res, 200, { calls });
    }
    if (!route.startsWith('POST /api/call/')) return false;
    const b = await readJson(req, 64 * 1024);
    if (route === 'POST /api/call/seen') {
      q('UPDATE calls SET seen = 1 WHERE callee = ? AND ended IS NOT NULL').run(me.id);
      return send(res, 200, {});
    }
    const cid = String(b.cid || '');
    if (!CID.test(cid)) throw new Fail(400, 'არასწორი მოთხოვნა');
    const sdp = () => {
      if (typeof b.sdp !== 'string' || !b.sdp.startsWith('v=0')) throw new Fail(400, 'არასწორი მოთხოვნა');
      return b.sdp;
    };

    if (route === 'POST /api/call/start') {
      const other = callee(b.to, me.id);
      const offer = sdp();
      limit(`call:${me.id}`, 10, 600000);
      for (const old of busy(me.id)) end(old, 'ended');
      const video = !!b.video;
      if (busy(other.id).length || inGroup(other.id)) {
        record(me.id, other.id, video, Date.now());
        return send(res, 200, { busy: true });
      }
      const c = { id: record(me.id, other.id, video), caller: me.id, callee: other.id, callerCid: cid, calleeCid: '', video, offer, ice: [], answered: 0,
        from: { id: me.id, username: me.username, name: me.name, avatar: me.avatar } };
      c.timer = setTimeout(() => end(c, 'missed'), RING_MS);
      c.timer.unref();
      live.set(c.id, c);
      push(other.id, 'call', ringData(c));
      phone(ring(me, other.id, c.id, video));
      return send(res, 200, { id: c.id });
    }

    const c = live.get(Number(b.id));
    const mine = c && (c.caller === me.id || c.callee === me.id);
    if (route === 'POST /api/call/end') {
      // მრეკავი თიშავს მხოლოდ თავისი მოწყობილობიდან; ასწრებამდე მიმღების ნებისმიერ მოწყობილობას შეუძლია უარყოფა.
      if (mine && (c.caller === me.id ? c.callerCid === cid : !c.answered || c.calleeCid === cid)) {
        end(c, c.answered ? 'ended' : c.caller === me.id ? 'cancelled' : 'declined');
      }
      return send(res, 200, {});
    }
    if (!mine) throw new Fail(404, 'ზარი უკვე დასრულდა');
    if (route === 'POST /api/call/answer') {
      if (c.callee !== me.id || c.answered) throw new Fail(404, 'ზარი უკვე დასრულდა');
      const answer = sdp();
      clearTimeout(c.timer);
      c.answered = Date.now();
      c.calleeCid = cid;
      c.ice = [];
      q('UPDATE calls SET answered = ? WHERE id = ?').run(c.answered, c.id);
      push(c.caller, 'call', { type: 'answer', id: c.id, cid: c.callerCid, sdp: answer });
      push(c.callee, 'call', { type: 'taken', id: c.id, cid });
      phone(ringEnd(c.from, c.callee, c.id, 'answered'));
      return send(res, 200, {});
    }
    if (route === 'POST /api/call/ice') {
      const candidate = b.candidate;
      if (!candidate || typeof candidate.candidate !== 'string' || candidate.candidate.length > 1000) throw new Fail(400, 'არასწორი მოთხოვნა');
      limit(`ice:${me.id}`, 200, 60000);
      const clean = { candidate: candidate.candidate, sdpMid: String(candidate.sdpMid ?? ''), sdpMLineIndex: Number(candidate.sdpMLineIndex) || 0 };
      if (c.caller === me.id && c.callerCid === cid) {
        if (!c.answered && c.ice.length < 60) c.ice.push(clean);
        push(c.callee, 'call', { type: 'ice', id: c.id, cid: c.calleeCid, candidate: clean });
      } else if (c.callee === me.id && c.answered && c.calleeCid === cid) {
        push(c.caller, 'call', { type: 'ice', id: c.id, cid: c.callerCid, candidate: clean });
      }
      return send(res, 200, {});
    }
    return false;
  }

  return { handle, replay, left, cut, unseen, iceServers, isBusy: (userId) => busy(userId).length > 0 };
};
