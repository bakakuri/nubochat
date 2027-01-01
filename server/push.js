'use strict';
// Firebase Cloud Messaging (HTTP v1) გარე ბიბლიოთეკების გარეშე.
// საჭიროა ორი ფაილი secrets საქაღალდეში (GitHub-ზე არ იტვირთება):
//   google-services.json   - აპის საჯარო პარამეტრები
//   firebase-service.json  - სერვერის საიდუმლო გასაღები
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const DIR = process.env.SECRETS_DIR || path.join(__dirname, '..', 'secrets');
const FCM = process.env.FCM_URL || 'https://fcm.googleapis.com';
const PACKAGE = 'online.nubochat.app';

function readJson(name) {
  try { return JSON.parse(fs.readFileSync(path.join(DIR, name), 'utf8')); } catch { return null; }
}

// ფაილები ყოველ ჯერზე იკითხება, რომ ჩადება გადატვირთვის გარეშე ამოქმედდეს.
function load() {
  const app = readJson('google-services.json');
  const service = readJson('firebase-service.json');
  if (!app || !service?.client_email || !service.private_key || !service.token_uri) return null;
  const client = app.client?.find((c) => c.client_info?.android_client_info?.package_name === PACKAGE);
  const config = {
    apiKey: client?.api_key?.[0]?.current_key,
    appId: client?.client_info?.mobilesdk_app_id,
    projectId: app.project_info?.project_id,
    senderId: app.project_info?.project_number,
  };
  if (!Object.values(config).every(Boolean) || config.projectId !== service.project_id) return null;
  return { config, service };
}

let cached = { key: '', token: '', until: 0 };
async function accessToken(service) {
  const key = `${service.client_email}:${service.private_key_id}`;
  if (cached.key === key && cached.until > Date.now()) return cached.token;
  const now = Math.floor(Date.now() / 1000);
  const part = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const unsigned = `${part({ alg: 'RS256', typ: 'JWT' })}.${part({
    iss: service.client_email, scope: 'https://www.googleapis.com/auth/firebase.messaging',
    aud: service.token_uri, iat: now, exp: now + 3600,
  })}`;
  const signature = crypto.sign('RSA-SHA256', Buffer.from(unsigned), service.private_key).toString('base64url');
  const res = await fetch(service.token_uri, {
    method: 'POST',
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${unsigned}.${signature}` }),
    signal: AbortSignal.timeout(10000),
  });
  const data = await res.json();
  if (!res.ok || !data.access_token) throw new Error(`Google-მა გასაღები არ მიიღო (${res.status})`);
  cached = { key, token: data.access_token, until: Date.now() + (data.expires_in - 60) * 1000 };
  return cached.token;
}

// აბრუნებს ტოკენებს, რომლებიც აღარ მოქმედებს და უნდა წაიშალოს.
// app: ახალ აპს მხოლოდ data მიდის და შეტყობინებას თვითონ აწყობს (ღილაკებით).
async function send(tokens, { title, body, chat, app }) {
  const setup = load();
  if (!setup || !tokens.length) return [];
  const auth = await accessToken(setup.service);
  const dead = [];
  await Promise.all(tokens.map(async (token) => {
    const res = await fetch(`${FCM}/v1/projects/${setup.config.projectId}/messages:send`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${auth}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: app ? {
        token,
        data: { chat, title, body, ...app },
        android: { priority: 'HIGH' },
      } : {
        token,
        notification: { title, body },
        data: { chat },
        android: { priority: 'HIGH', notification: { channel_id: 'messages', tag: `chat-${chat}` } },
      } }),
      signal: AbortSignal.timeout(10000),
    });
    if (res.ok) return;
    const text = await res.text();
    if (res.status === 404 || text.includes('UNREGISTERED')) dead.push(token);
    else console.error(`FCM ${res.status}: ${text.slice(0, 300)}`);
  }));
  return dead;
}

module.exports = { send, clientConfig: () => load()?.config || null };
