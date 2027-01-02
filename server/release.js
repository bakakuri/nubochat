'use strict';
// Android აპის ბოლო ვერსია GitHub-იდან (ნახევარ საათში ერთხელ), რომ აპმა განახლება შესთავაზოს.
const URL_ = process.env.RELEASE_URL || 'https://api.github.com/repos/bakakuri/nubochat/releases/tags/apk';
const EVERY = 30 * 60000;

let cache = { at: 0, value: null };
async function latest() {
  if (Date.now() - cache.at < EVERY) return cache.value;
  cache.at = Date.now();
  try {
    const res = await fetch(URL_, { headers: { 'User-Agent': 'nubo', Accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(5000) });
    const body = String((await res.json()).body || '');
    const version = /^version: *(\d+)/m.exec(body);
    // signed: მუდმივი გასაღებითაა ხელმოწერილი, ანუ ძველზე ზემოდან დადგება.
    if (res.ok) cache.value = version ? { version: Number(version[1]), signed: /^signed: *yes/m.test(body) } : null;
  } catch { /* GitHub მიუწვდომელია: ვტოვებთ ძველს */ }
  return cache.value;
}

module.exports = { latest };
