'use strict';
// Nubo AI: შეკითხვა გადაეცემა გარე AI სერვისს (ნაგულისხმევად Groq-ის უფასო გეგმა).
// სერვერზე საუბარი არ ინახება; ისტორია მხოლოდ მომხმარებლის მოწყობილობაზეა.
const fs = require('node:fs');
const path = require('node:path');

// პირველი მოდელის ლიმიტი თუ ამოიწურა (ან მოდელი გაუქმდა), მეორე იცდება.
const MODELS = [
  { model: 'qwen/qwen3.8-27b', reasoning_effort: 'none' },
  { model: 'openai/gpt-oss-120b', reasoning_effort: 'low', include_reasoning: false },
];
const SYSTEM = 'You are Nubo AI, a friendly assistant inside the Nubo messenger. Always reply in the language of the last user message '
  + '(if it is Georgian, write natural, correct Georgian in Georgian script). Be brief and clear. Write plain text without Markdown. '
  + 'If you are not sure about a fact, say so.';

module.exports = ({ Fail, limit, send, readJson, secretsDir, url: endpoint }) => {
  const target = endpoint || 'https://api.groq.com/openai/v1/chat/completions';
  // გასაღებს ai-key.sh წერს; ფაილი ყოველ ჯერზე იკითხება, გადატვირთვა არ სჭირდება.
  const key = () => { try { return fs.readFileSync(path.join(secretsDir, 'ai-key'), 'utf8').trim(); } catch { return ''; } };

  // ბოლო წერილები, ისე რომ უფასო ლიმიტში ჩაეტიოს.
  function history(list) {
    if (!Array.isArray(list)) throw new Fail(400, 'არასწორი მოთხოვნა');
    const out = [];
    let total = 0;
    for (const m of list.slice(-10).reverse()) {
      if (!m || (m.role !== 'user' && m.role !== 'assistant') || typeof m.content !== 'string') throw new Fail(400, 'არასწორი მოთხოვნა');
      const content = m.content.slice(0, 2000);
      if (!content.trim()) continue;
      total += content.length;
      if (out.length && total > 3500) break;
      out.unshift({ role: m.role, content });
    }
    if (out.at(-1)?.role !== 'user') throw new Fail(400, 'არასწორი მოთხოვნა');
    return out;
  }

  async function ask(messages, secret) {
    let limited = false;
    for (const options of MODELS) {
      let res;
      let data;
      try {
        res = await fetch(target, {
          method: 'POST',
          headers: { Authorization: `Bearer ${secret}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...options, messages: [{ role: 'system', content: SYSTEM }, ...messages], max_completion_tokens: 1500 }),
          signal: AbortSignal.timeout(30000),
        });
        data = await res.json();
      } catch (e) {
        console.error(`AI: ${e.message}`);
        continue;
      }
      if (res.ok) {
        const text = String(data.choices?.[0]?.message?.content || '').replace(/<think>[\s\S]*?(<\/think>|$)/g, '').trim();
        if (text) return text.slice(0, 6000);
        continue;
      }
      console.error(`AI ${res.status} (${options.model}): ${String(data.error?.message || '').slice(0, 200)}`);
      if (res.status === 401) throw new Fail(503, 'AI-ის გასაღები არასწორია');
      if (res.status === 429 || res.status === 413) limited = true;
    }
    throw new Fail(503, limited ? 'AI-ის უფასო ლიმიტი ამოიწურა. სცადე მოგვიანებით.' : 'AI ახლა ვერ პასუხობს. სცადე თავიდან.');
  }

  async function handle(route, req, res, url, me) {
    if (route === 'GET /api/ai') return send(res, 200, { enabled: !!key() });
    if (route === 'POST /api/ai') {
      const secret = key();
      if (!secret) throw new Fail(503, 'AI ჯერ არ არის ჩართული');
      const messages = history((await readJson(req, 64 * 1024)).messages);
      // უფასო ლიმიტი საერთოა, ამიტომ ერთმა ადამიანმა ყველაფერი არ უნდა დახარჯოს.
      limit(`ai:${me.id}`, 5, 60000);
      limit(`aiday:${me.id}`, 30, 86400000);
      return send(res, 200, { reply: await ask(messages, secret) });
    }
    return false;
  }

  return { handle };
};
