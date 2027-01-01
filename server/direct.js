'use strict';
// ---- პირდაპირი კავშირი ტელეფონთან, Google-ის გარეშე ----
// ზოგ ტელეფონს Google push-ის მისამართს ვერ აძლევს (SERVICE_NOT_AVAILABLE). მაშინ აპი
// თვითონ უკავშირდება სერვერს და იმავე მონაცემებს აქედან იღებს. push_tokens-ში
// ასეთი ტელეფონის მისამართი „direct:“-ით იწყება.

const PREFIX = 'direct:';
const KEEP = 30; // ბოლო ამდენი ინახება, რომ კავშირის გაწყვეტისას არ დაიკარგოს
const DAY = 24 * 3600 * 1000;
const PING = 50000;

const recent = new Map(); // token -> [{ id, until, data }]
const live = new Map(); // token -> res
let lastId = 0;

const line = (item) => `data: ${JSON.stringify({ id: item.id, data: item.data })}\n\n`;
const fresh = (token) => (recent.get(token) || []).filter((i) => i.until > Date.now());

function send(token, data, ttl) {
  lastId = Math.max(lastId + 1, Date.now());
  const item = { id: lastId, until: Date.now() + (parseInt(ttl, 10) * 1000 || DAY), data };
  let items = fresh(token);
  // შეწყვეტილი ზარი მოგვიანებით აღარ უნდა დარეკოს.
  if (data.type === 'call-end') items = items.filter((i) => !(i.data.type === 'call' && i.data.call === data.call));
  recent.set(token, [...items, item].slice(-KEEP));
  const open = live.get(token);
  if (open && !open.writableEnded) open.write(line(item));
}

// last: რაც ტელეფონმა უკვე მიიღო. seen(): ბოლოს როდის იყო დაკავშირებული.
function listen(token, req, res, last, seen) {
  live.get(token)?.end();
  live.set(token, res);
  res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' });
  res.write(': ok\n\n');
  for (const item of fresh(token)) if (item.id > last) res.write(line(item));
  seen();
  const ping = setInterval(() => { if (res.writableEnded) return; res.write(': ping\n\n'); seen(); }, PING);
  ping.unref();
  res.on('close', () => { clearInterval(ping); if (live.get(token) === res) live.delete(token); });
}

const close = (token) => { live.get(token)?.end(); recent.delete(token); };

module.exports = { PREFIX, is: (token) => token.startsWith(PREFIX), send, listen, close };
