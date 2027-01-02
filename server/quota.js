'use strict';
// ერთი მომხმარებლის ატვირთვების ჯამური ლიმიტი, რომ ერთმა ადამიანმა დისკი ვერ გაავსოს.
// თითო ფაილის ზომა შეზღუდული არ არის. ადმინს ლიმიტი არ აქვს. .env-ში: USER_QUOTA_GB=10
const fs = require('node:fs');
const path = require('node:path');

const GB = 1024 * 1024 * 1024;
const FULL = 'შენი ატვირთვების ადგილი შეივსო. წაშალე ძველი ფაილები და სცადე თავიდან.';

module.exports = ({ q, Fail, data, limitGB }) => {
  const max = (Number(limitGB) > 0 ? Number(limitGB) : 5) * GB;
  const pending = new Map(); // userId -> ამ წამს მიმდინარე ატვირთვების ზომა

  // რას იკავებს დისკზე. გადაგზავნილი ასლი იგივე ფაილია (მყარი ბმული) — ერთხელ ითვლება.
  function used(userId) {
    const seen = new Set();
    let total = 0;
    const add = (dir, name) => {
      if (!name) return;
      try {
        const s = fs.statSync(path.join(data, dir, name));
        if (!seen.has(s.ino)) { seen.add(s.ino); total += s.size; }
      } catch { /* წაშლილია */ }
    };
    for (const m of q('SELECT file, photo, voice FROM messages WHERE sender = ? AND (file IS NOT NULL OR photo IS NOT NULL OR voice IS NOT NULL)').all(userId)) {
      add('files', m.file); add('photos', m.photo); add('photos', m.voice);
    }
    for (const a of q('SELECT file FROM album WHERE user_id = ?').all(userId)) add(/\.(mp4|webm)$/.test(a.file) ? 'album' : 'photos', a.file);
    for (const v of q('SELECT file FROM videos WHERE user_id = ?').all(userId)) add('videos', v.file);
    return total;
  }

  // სანამ ფაილი მოდის, მისი ადგილი დაკავებულია; release() აუცილებლად გამოიძახე.
  function hold(me, bytes = 0) {
    if (me.admin) return { left: Infinity, release() {} };
    const taken = pending.get(me.id) || 0;
    const left = max - used(me.id) - taken;
    if (left <= 0 || bytes > left) throw new Fail(413, FULL);
    pending.set(me.id, taken + bytes);
    return { left, release() { const n = (pending.get(me.id) || 0) - bytes; if (n > 0) pending.set(me.id, n); else pending.delete(me.id); } };
  }

  return { hold, used, FULL, check: (me, bytes) => hold(me, bytes).release() };
};
