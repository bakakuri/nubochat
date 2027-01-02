'use strict';
// ადმინის გაფრთხილება: დისკი ივსება ან ღამის სარეზერვო ასლი ვერ შეიქმნა.
const fs = require('node:fs');
const path = require('node:path');

const HOUR = 3600000;
const GB = 1024 * 1024 * 1024;
const STALE = 36 * HOUR; // ასლი ყოველ ღამე იქმნება
const AGAIN = 24 * HOUR; // ერთსა და იმავეზე დღეში ერთხელ ვაწუხებთ

const TEXT = {
  disk: { ka: 'დისკზე ცოტა ადგილი დარჩა: {n} GB', en: 'Low disk space: {n} GB left', ru: 'На диске мало места: осталось {n} ГБ', de: 'Wenig Speicherplatz: noch {n} GB' },
  backup: { ka: 'სარეზერვო ასლი {n} საათია აღარ შექმნილა', en: 'No backup for {n} hours', ru: 'Резервной копии нет уже {n} ч', de: 'Seit {n} Stunden keine Sicherung' },
};

module.exports = ({ q, data, deliver, freeLimitGB, everyMs }) => {
  // backup.ok-ს backup.sh წერს; backup.wait აღნიშნავს, საიდან ველოდებით პირველ ასლს.
  const wait = path.join(data, 'backup.wait');
  if (!fs.existsSync(wait)) fs.writeFileSync(wait, '');
  const age = (file) => { try { return Date.now() - fs.statSync(file).mtimeMs; } catch { return null; } };

  function problems() {
    const out = [];
    try {
      const d = fs.statfsSync(data);
      const free = d.bavail * d.bsize;
      // ზღვარი: 3 GB ან დისკის 10% — რომელიც მეტია.
      const limit = Number(freeLimitGB) > 0 ? Number(freeLimitGB) * GB : Math.max(3 * GB, d.blocks * d.bsize * 0.1);
      if (free < limit) out.push({ key: 'disk', n: (free / GB).toFixed(1) });
    } catch { /* უცნობია */ }
    const since = age(path.join(data, 'backup.ok')) ?? age(wait);
    if (since !== null && since > STALE) out.push({ key: 'backup', n: String(Math.floor(since / HOUR)) });
    return out;
  }

  const sent = new Map(); // key -> ბოლოს როდის გავაგზავნეთ
  async function check() {
    const now = Date.now();
    const found = problems();
    const fresh = found.filter((p) => !(now - sent.get(p.key) < AGAIN));
    // გამოსწორებული პრობლემა თუ დაბრუნდა, მაშინვე შევატყობინოთ.
    for (const key of sent.keys()) if (!found.some((p) => p.key === key)) sent.delete(key);
    if (!fresh.length) return;
    let delivered = 0;
    for (const { id } of q('SELECT id FROM users WHERE admin IS NOT NULL AND deleted IS NULL').all()) {
      delivered += await deliver(id, (lang, level) => {
        const body = found.map((p) => TEXT[p.key][lang].replace('{n}', p.n)).join(' · ');
        const note = { title: 'Nubo ⚠️', body, chat: '0' };
        return level ? { ...note, app: { type: 'alert', test: '1' } } : note;
      });
    }
    if (delivered) for (const p of found) sent.set(p.key, now);
  }
  const run = () => check().catch((e) => console.error('გაფრთხილება ვერ გაიგზავნა:', e.message));
  setTimeout(run, Math.min(60000, everyMs || HOUR)).unref();
  setInterval(run, everyMs || HOUR).unref();

  return { problems };
};
