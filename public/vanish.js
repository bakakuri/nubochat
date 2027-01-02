'use strict';
// ---- ქრებადი შეტყობინებები ----
const Vanish = (() => {
  const OPTIONS = [[3600, '1 საათში'], [86400, '24 საათში'], [604800, '7 დღეში'], [2592000, '30 დღეში']];
  const label = (seconds) => t(OPTIONS.find(([s]) => s === seconds)?.[1] || 'გამორთული');
  const text = (seconds) => t('⏱ ახალი შეტყობინებები ქრება {time}', { time: label(seconds) });
  function pick(to, current, done) {
    const set = (seconds) => async () => {
      try { await api('/api/timer', { method: 'POST', body: { ...to, seconds } }); done(seconds); } catch (e) { toast(e.message); }
    };
    const mark = (s) => (s === current ? '✓ ' : '');
    sheet([...OPTIONS.map(([s]) => [`${mark(s)}${label(s)}`, set(s)]), [`${mark(0)}${t('გამორთული')}`, set(0)]],
      t('ახალი შეტყობინებები არჩეულ დროში წაიშლება ყველასთან. უკვე გაგზავნილი რჩება.'));
  }
  return { pick, text };
})();
