'use strict';
// გლობალური ძიება: ადამიანები, ჩატები, სივრცეები, არხები, შეტყობინებები, ფილმები.

module.exports = ({ q, Fail, limit, send, chatList, spaces, nubo, discover }) => {
  const LOOK = 4000; // შეტყობინებებში ბოლო ამდენს ვამოწმებთ
  // SQLite-ის lower() მხოლოდ ლათინურს ცვლის, ამიტომ შედარება JS-შია.
  const has = (text, term) => String(text || '').toLowerCase().includes(term);

  // ვისაც უკვე ვიცნობ: მიმოწერა ან საერთო ჩვეულებრივი ჯგუფი — მათ სახელითაც ვპოულობ.
  function people(me, term) {
    const known = q(`SELECT id, username, name, avatar FROM users WHERE id != ?1 AND deleted IS NULL AND banned IS NULL
      AND id NOT IN (SELECT user_id FROM blocks WHERE blocked_id = ?1) AND id IN (
        SELECT recipient FROM messages WHERE group_id IS NULL AND sender = ?1
        UNION SELECT sender FROM messages WHERE group_id IS NULL AND recipient = ?1
        UNION SELECT x.user_id FROM members x JOIN members mine ON mine.room_id = x.room_id AND mine.user_id = ?1
          JOIN rooms r ON r.id = x.room_id WHERE r.space IS NULL AND r.official IS NULL)
      ORDER BY name`).all(me.id).filter((u) => !term || has(u.name, term) || has(u.username, term));
    // უცნობები, როგორც ადრე, მხოლოდ მომხმარებლის სახელის დასაწყისით იძებნება.
    const name = term.replace(/^@/, '');
    if (!/^[a-z0-9_]{2,24}$/.test(name)) return known.slice(0, 30);
    const seen = new Set(known.map((u) => u.id));
    const others = q(`SELECT id, username, name, avatar, closed FROM users WHERE username LIKE ?1 ESCAPE '\\' AND id != ?2 AND deleted IS NULL AND banned IS NULL
      AND id NOT IN (SELECT user_id FROM blocks WHERE blocked_id = ?2) ORDER BY username = ?3 DESC, username LIMIT 60`).all(name.replace(/_/g, '\\_') + '%', me.id, name);
    return [...known, ...discover(me, others.filter((u) => !seen.has(u.id)), name).slice(0, 20)].slice(0, 30);
  }

  function messages(me, term) {
    if (term.length < 2) return [];
    const rows = q(`SELECT m.id, m.body, m.created, m.sender, m.recipient, m.group_id, u.name AS sender_name, r.name AS room, r.official
      FROM messages m JOIN users u ON u.id = m.sender
        LEFT JOIN members mb ON mb.room_id = m.group_id AND mb.user_id = ?1
        LEFT JOIN rooms r ON r.id = m.group_id
      WHERE m.deleted IS NULL AND m.body != ''
        AND ((m.group_id IS NULL AND (m.sender = ?1 OR m.recipient = ?1)) OR (mb.user_id IS NOT NULL AND m.id > mb.since_id))
        AND m.sender NOT IN (SELECT blocked_id FROM blocks WHERE user_id = ?1)
        AND m.id NOT IN (SELECT message_id FROM hidden_messages WHERE user_id = ?1)
      ORDER BY m.id DESC LIMIT ${LOOK}`).all(me.id);
    const name = q('SELECT name FROM users WHERE id = ?');
    const archived = new Set(chatList(me).filter((c) => c.archived).map((c) => `${c.grp ? 'g' : ''}${c.id}`));
    const out = [];
    for (const m of rows) {
      if (!has(m.body, term)) continue;
      const other = m.group_id ? null : m.sender === me.id ? m.recipient : m.sender;
      if (archived.has(m.group_id ? `g${m.group_id}` : String(other))) continue; // არქივი დამალულია
      const at = m.body.toLowerCase().indexOf(term);
      const from = Math.max(0, at - 30);
      out.push({ id: m.id, created: m.created, sender: m.sender, sender_name: m.sender_name,
        grp: !!m.group_id, chat: m.group_id || other, title: m.group_id ? m.room : name.get(other)?.name || '', official: !!m.official,
        body: `${from ? '…' : ''}${m.body.slice(from, from + 90)}` });
      if (out.length === 30) break;
    }
    return out;
  }

  async function handle(route, req, res, url, me) {
    if (route !== 'GET /api/search') return false;
    const term = String(url.searchParams.get('q') || '').trim().slice(0, 40).toLowerCase();
    limit(`search:${me.id}`, 120, 60000);
    const own = nubo.search(me, term);
    return send(res, 200, {
      people: people(me, term),
      chats: chatList(me).filter((c) => !c.archived && (!term || has(c.name, term))).slice(0, 30),
      spaces: spaces.list(me, term).slice(0, 30),
      channels: own.channels,
      films: own.films,
      messages: messages(me, term),
    });
  }
  return { handle };
};
