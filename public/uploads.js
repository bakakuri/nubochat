'use strict';
// ატვირთვის ქოვერები: ეკრანის კუთხეში რჩება სურათით და პროცენტით, სანამ არ დამთავრდება —
// სხვა გვერდზე გადასვლისასაც. ყველა ატვირთვა აქ გადის.
const covers = el('div', { className: 'covers', 'aria-live': 'polite' });
const uploads = new Set();
const cancelUploads = () => [...uploads].forEach((job) => job.cancel());

// source: ასატვირთი ფაილი (ქოვერის სურათისთვის). go: სად დაბრუნდეს შეხებაზე.
// keepError: false — შეცდომისას ქოვერი ქრება (გამომძახებელი თვითონ აჩვენებს).
function upJob(source, { label = '', go = location.hash, keepError = true, mark } = {}) {
  const type = source?.type || '';
  const url = /^(image|video)\//.test(type) ? URL.createObjectURL(source) : null;
  const pic = !url ? icon(mark || (type.startsWith('audio/') ? 'mic' : 'doc'))
    : type.startsWith('image/') ? el('img', { src: url, alt: '' }) : el('video', { src: `${url}#t=0.1`, muted: true, preload: 'metadata', playsInline: true });
  const percent = el('b', {}, '…');
  const fill = el('i');
  const name = el('small', {}, label);
  let request = null;
  let cancelled = false;
  let failed = false;
  const stop = el('button', { type: 'button', className: 'covercancel', 'aria-label': t('ატვირთვის გაუქმება'), onclick: () => job.cancel() }, icon('close'));
  const box = el('div', { className: 'cover' },
    el('button', { type: 'button', className: 'coverpic', 'aria-label': label, onclick: () => { if (go && location.hash !== go) location.hash = go; } },
      pic, percent, el('span', { className: 'coverbar' }, fill)), name, stop);
  const close = () => {
    box.remove();
    uploads.delete(job);
    if (url) URL.revokeObjectURL(url);
    if (!covers.children.length) covers.remove();
  };
  const job = {
    get cancelled() { return cancelled; },
    cancel() {
      if (!failed) { cancelled = true; request?.cancel(); }
      close();
    },
    close,
    fail(message) {
      if (cancelled) return;
      if (!keepError) return close();
      failed = true;
      box.classList.add('failed');
      percent.textContent = '!';
      name.textContent = message;
      stop.setAttribute('aria-label', t('დახურვა'));
    },
    // აბრუნებს სერვერის პასუხს; გაუქმებისას null.
    async send(path, body) {
      if (cancelled) return null;
      const progress = (n) => { percent.textContent = `${n}%`; fill.style.width = `${n}%`; };
      progress(0);
      request = uploadFile(path, body, progress);
      try {
        const data = await request.done;
        if (!data) return null;
        box.classList.add('done');
        percent.textContent = '✓';
        setTimeout(close, 1800);
        return data;
      } catch (e) {
        if (e.status === 401 && me) signedOut();
        job.fail(e.message);
        throw e;
      }
    },
  };
  uploads.add(job);
  covers.append(box);
  if (!covers.isConnected) document.body.append(covers);
  return job;
}
