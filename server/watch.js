'use strict';
// ---- ერთად ყურება ----
// ოთახი მეხსიერებაშია; ვისაც მოწვევის კოდი აქვს, ის უერთდება. პაუზა და გადახვევა ყველას შეუძლია.
const crypto = require('node:crypto');

const LIFE = 6 * 3600000;
const SIZE = 10;

module.exports = ({ q, Fail, limit, push, send, readJson, safety, film, endpoint }) => {
  const rooms = new Map(); // code -> { host, members:Set, film, episode, state:{playing,pos,at}, used }
  const name = (id) => q('SELECT name FROM users WHERE id = ?').get(id)?.name || '';
  const view = (code, r) => {
    const s = r.state;
    const pos = s.playing ? s.pos + (Date.now() - s.at) / 1000 : s.pos; // საათების სხვაობა არ შეუშლის
    return { code, film: r.film, episode: r.episode, title: r.title, state: { playing: s.playing, pos }, members: [...r.members].map((id) => ({ id, name: name(id) })) };
  };
  const tell = (code, r, except) => { for (const id of r.members) if (id !== except) push(id, 'watch', view(code, r)); };
  const state = (b) => ({ playing: !!b.playing, pos: Math.min(86400, Math.max(0, Number(b.pos) || 0)), at: Date.now() });
  function find(code, me) {
    const r = rooms.get(String(code || ''));
    if (!r || Date.now() - r.used > LIFE || safety.between(r.host, me.id)) throw new Fail(404, 'ერთად ყურება დასრულდა');
    r.used = Date.now();
    return r;
  }
  function leave(userId, code) {
    for (const [key, r] of rooms) {
      if (code && key !== code) continue;
      if (!r.members.delete(userId)) continue;
      // ცარიელი ოთახი რჩება, რომ მოწვეულმა მოგვიანებითაც შემოხედოს; ფილმი კი ჩერდება.
      if (!r.members.size) r.state = { playing: false, pos: r.state.playing ? r.state.pos + (Date.now() - r.state.at) / 1000 : r.state.pos, at: Date.now() };
      else {
        if (r.host === userId) [r.host] = r.members;
        tell(key, r);
      }
    }
  }

  // Internet Archive: პირდაპირი MP4 გვჭირდება, რომ პაუზა და გადახვევა ვმართოთ.
  const streams = new Map(); // ref -> url ან null
  async function archiveFile(ref) {
    if (streams.has(ref)) return streams.get(ref);
    let found = null;
    try {
      const res = await fetch(`${endpoint || 'https://archive.org/metadata/'}${encodeURIComponent(ref)}`, { signal: AbortSignal.timeout(8000) });
      const files = (await res.json()).files || [];
      const mp4 = files.filter((f) => /\.mp4$/i.test(f.name)).sort((a, b) => Number(/h\.264/i.test(b.format)) - Number(/h\.264/i.test(a.format)) || Number(a.size) - Number(b.size))[0];
      if (mp4) found = `https://archive.org/download/${encodeURIComponent(ref)}/${mp4.name.split('/').map(encodeURIComponent).join('/')}`;
      streams.set(ref, found);
    } catch { /* შემდეგ ცდაზე */ }
    return found;
  }
  async function source(me, r) {
    const what = film(me, r.film, r.episode);
    if (what.source !== 'archive') return { source: what.source, ref: what.ref };
    const file = await archiveFile(what.ref);
    return file ? { source: 'file', url: file } : { source: 'archive', ref: what.ref }; // ბოლო შემთხვევაში სინქრონის გარეშე
  }

  async function handle(route, req, res, url, me) {
    if (!route.startsWith('POST /api/watch/')) return false;
    const b = await readJson(req);
    if (route === 'POST /api/watch/new') {
      limit(`watch:${me.id}`, 20, 3600000);
      const what = film(me, Number(b.film), Number(b.episode) || 0); // არარსებულზე 404
      leave(me.id);
      for (const [key, r] of rooms) if (Date.now() - r.used > LIFE || (r.host === me.id && !r.members.size)) rooms.delete(key);
      const code = crypto.randomBytes(9).toString('base64url');
      const r = { host: me.id, members: new Set([me.id]), film: Number(b.film), episode: Number(b.episode) || 0, title: what.title, state: state({}), used: Date.now() };
      rooms.set(code, r);
      return send(res, 200, { ...view(code, r), video: await source(me, r) });
    }
    if (route === 'POST /api/watch/join') {
      const r = find(b.code, me);
      if (!r.members.has(me.id)) {
        if (r.members.size >= SIZE) throw new Fail(400, 'ადგილი აღარ არის');
        limit(`watchjoin:${me.id}`, 60, 3600000);
        leave(me.id);
        r.members.add(me.id);
        tell(b.code, r, me.id);
      }
      return send(res, 200, { ...view(b.code, r), video: await source(me, r) });
    }
    if (route === 'POST /api/watch/state') {
      const r = find(b.code, me);
      if (!r.members.has(me.id)) throw new Fail(404, 'ერთად ყურება დასრულდა');
      limit(`watchstate:${me.id}`, 120, 60000);
      r.state = state(b);
      tell(b.code, r, me.id);
      return send(res, 200, {});
    }
    if (route === 'POST /api/watch/leave') {
      leave(me.id, String(b.code || ''));
      return send(res, 200, {});
    }
    throw new Fail(404, 'ვერ მოიძებნა');
  }

  return { handle, forget: leave };
};
