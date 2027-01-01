'use strict';
// სერვერის ადმინისტრატორის ბრძანებები (გაშვება: ./admin.sh).
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const db = new DatabaseSync(path.join(process.env.DATA_DIR || path.join(__dirname, '..', 'data'), 'nubo.db'));
db.exec('PRAGMA busy_timeout = 5000');
const q = (sql) => db.prepare(sql);
const [command = 'reports', arg] = process.argv.slice(2);
const REASONS = { spam: 'სპამი', abuse: 'შეურაცხყოფა', content: 'შეუფერებელი შიგთავსი', other: 'სხვა' };
const date = (ts) => new Date(ts).toISOString().slice(0, 16).replace('T', ' ');
// მომხმარებლის ტექსტი ტერმინალის მმართველი ნიშნების გარეშე.
const clean = (s) => String(s).replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]+/g, ' ');
const user = () => {
  const u = q('SELECT id, username, name FROM users WHERE username = ? AND deleted IS NULL').get(String(arg || '').replace(/^@/, '').toLowerCase());
  if (!u) { console.error('მომხმარებელი ვერ მოიძებნა.'); process.exit(1); }
  return u;
};

if (command === 'reports') {
  const rows = q(`SELECT r.*, a.username AS who, b.username AS target_name, b.banned FROM reports r
    JOIN users a ON a.id = r.reporter JOIN users b ON b.id = r.target WHERE r.done IS NULL ORDER BY r.id`).all();
  if (!rows.length) console.log('ახალი საჩივარი არ არის.');
  for (const r of rows) {
    console.log(`#${r.id}  ${date(r.created)} UTC  @${r.who} → @${r.target_name}${r.banned ? ' (უკვე დაბლოკილი)' : ''}  [${REASONS[r.reason] || r.reason}]`);
    if (r.body) console.log(`      „${clean(r.body)}“`);
  }
} else if (command === 'done') {
  const r = q('UPDATE reports SET done = ? WHERE id = ?').run(Date.now(), Number(arg) || 0);
  console.log(r.changes ? 'საჩივარი დახურულია.' : 'ასეთი საჩივარი არ არის.');
} else if (command === 'ban') {
  const u = user();
  db.exec('BEGIN');
  q('UPDATE users SET banned = ? WHERE id = ?').run(Date.now(), u.id);
  for (const table of ['sessions', 'push_tokens', 'shares', 'positions']) q(`DELETE FROM ${table} WHERE user_id = ?`).run(u.id);
  q('UPDATE reports SET done = ? WHERE target = ? AND done IS NULL').run(Date.now(), u.id);
  db.exec('COMMIT');
  console.log(`@${u.username} დაიბლოკა: ვეღარ შემოვა.`);
} else if (command === 'admin' || command === 'unadmin') {
  const u = user();
  q('UPDATE users SET admin = ? WHERE id = ?').run(command === 'admin' ? Date.now() : null, u.id);
  console.log(command === 'admin' ? `@${u.username} ახლა ადმინია. აპი დახურე და თავიდან გახსენი.` : `@${u.username} აღარ არის ადმინი.`);
} else if (command === 'unban') {
  const u = user();
  q('UPDATE users SET banned = NULL WHERE id = ?').run(u.id);
  console.log(`@${u.username} განიბლოკა.`);
} else if (command === 'push') {
  checkPush().catch((e) => console.log(`შეცდომა: ${e.message}`)).finally(() => db.close());
} else if (command === 'stats') {
  const n = (sql) => q(sql).get().n;
  console.log(`მომხმარებელი: ${n('SELECT COUNT(*) AS n FROM users WHERE deleted IS NULL')}`);
  console.log(`შეტყობინება: ${n('SELECT COUNT(*) AS n FROM messages')}`);
  console.log(`ღია საჩივარი: ${n('SELECT COUNT(*) AS n FROM reports WHERE done IS NULL')}`);
} else {
  console.log('ბრძანებები: ./admin.sh [reports] | done <ნომერი> | ban <მომხმარებელი> | unban <მომხმარებელი> | admin <მომხმარებელი> | unadmin <მომხმარებელი> | stats | push [მომხმარებელი]');
}
if (command !== 'push') db.close();

// რატომ არ მოდის შეტყობინება: ვინ რომელი ტელეფონით არის რეგისტრირებული და რას პასუხობს Google.
// სატესტო შეტყობინება მიდის მითითებულ მომხმარებელთან (უმისამართოდ — ადმინებთან).
async function checkPush() {
  const push = require('./push');
  const config = push.clientConfig();
  console.log(config ? `Firebase: ჩართულია (${config.projectId})` : 'Firebase: გამორთულია — secrets საქაღალდის ორი ფაილი.');
  const target = arg ? user().id : null;
  const people = q(`SELECT id, username, admin FROM users WHERE deleted IS NULL AND (?1 IS NULL OR id = ?1) ORDER BY admin IS NULL, id DESC LIMIT 20`).all(target);
  for (const u of people) {
    const phones = q(`SELECT p.token, p.actions, p.created, p.seen, s.expires FROM push_tokens p LEFT JOIN sessions s ON s.token = p.session
      WHERE p.user_id = ? ORDER BY p.created DESC`).all(u.id);
    const report = q('SELECT data, at FROM push_reports WHERE user_id = ?').get(u.id);
    console.log(`\n@${u.username}${u.admin ? ' (ადმინი)' : ''}`);
    if (!report) console.log('  აპიდან ცნობა არ მოსულა (საიტიდან შედის, აპი ძველია ან განახლების შემდეგ არ გაუხსნია).');
    else {
      const { app, status } = JSON.parse(report.data);
      console.log(`  აპი: ${app >= 2 ? 'ახალი' : 'ძველი APK — ახალი დააყენე'} · ${date(report.at)} UTC`);
      if (status) {
        const mark = (v) => (v ? 'კი' : 'არა');
        console.log(`  ნებართვა: ${mark(status.notify && status.messages)} · პირდაპირი კავშირი: ${mark(status.direct)} · ზარის არხი: ${mark(status.calls)} · ბატარეა თავისუფალია: ${mark(status.battery)} · ტელეფონი: ${clean(status.maker)}`);
        if (status.error) console.log(`  ტოკენის შეცდომა: ${clean(status.error)}`);
      }
    }
    if (!phones.length) { console.log('  რეგისტრირებული ტელეფონი: არ არის'); continue; }
    for (const p of phones) {
      let line = `  ტელეფონი (${p.actions >= 2 ? 'ახალი აპი' : 'ძველი აპი'}, ${date(p.created)} UTC)`;
      if (!p.expires || p.expires < Date.now()) line += ' — სესია გასულია';
      else if (p.token.startsWith('direct:')) {
        line += ` — პირდაპირი კავშირი (Google-ის გარეშე), ${p.seen ? `ბოლოს დაკავშირებული ${date(p.seen)} UTC` : 'ჯერ არ დაკავშირებულა'}. სატესტო აპიდან გააგზავნე.`;
      }
      else if (config && (target || u.admin)) {
        const note = { title: 'Nubo', body: 'სატესტო შეტყობინება', chat: String(u.id) };
        const dead = await push.send([p.token], p.actions
          ? { ...note, app: { id: '0', test: '1', sender: 'Nubo', generic: 'სატესტო შეტყობინება', reply: 'პასუხი', read: 'წაკითხულად', mute: 'დადუმება', hint: 'პასუხი', failed: 'ვერ გაიგზავნა' } }
          : note);
        if (dead.length) q('DELETE FROM push_tokens WHERE token = ?').run(p.token);
        line += dead.length ? ' — მისამართი აღარ მოქმედებს (წაიშალა)' : push.lastError() ? ` — Google: ${push.lastError().text}` : ' — Google-მა მიიღო, ტელეფონზე უნდა მოვიდეს';
      }
      console.log(line);
    }
  }
}
