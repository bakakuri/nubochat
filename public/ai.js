'use strict';
// ---- Nubo AI ----
const aiKey = () => `nubo-ai-${me.id}`;
const aiHistory = {
  get: () => { try { return JSON.parse(localStorage.getItem(aiKey())) || []; } catch { return []; } },
  set: (list) => { try { localStorage.setItem(aiKey(), JSON.stringify(list.slice(-40))); } catch { /* კერძო რეჟიმი */ } },
  clear: () => { try { localStorage.removeItem(aiKey()); } catch { /* კერძო რეჟიმი */ } },
};
const aiAvatar = () => el('span', { className: 'aiface', 'aria-hidden': 'true' }, icon('spark'));
let aiOn = false; // სერვერზე გასაღები წერია თუ არა
let aiBusy = false;

// ჩატების გვერდზე ქვედა კუთხის პატარა ღილაკი: ჩანს მხოლოდ თუ AI ჩართულია.
function aiButton() {
  const button = el('a', { className: 'aifab', href: '#/ai', hidden: !aiOn, 'aria-label': 'Nubo AI', title: 'Nubo AI' }, icon('spark'), el('b', {}, 'AI'));
  api('/api/ai').then((r) => { aiOn = r.enabled; button.hidden = !aiOn; }).catch(() => {});
  return el('div', { className: 'fabdock' }, button);
}

function aiScreen() {
  const box = el('div', { className: 'msgs' });
  const scroller = el('div', { className: 'scroll' }, box);
  const input = el('input', { placeholder: t('დაწერე შეკითხვა'), 'aria-label': t('დაწერე შეკითხვა'), maxLength: 2000, autocomplete: 'off' });
  const sendButton = el('button', { type: 'submit', className: 'round accent', 'aria-label': t('გაგზავნა') }, icon('send'));
  const form = el('form', { className: 'composer', onsubmit: (e) => { e.preventDefault(); ask(input.value.trim()); } }, input, sendButton);
  const clear = el('button', { type: 'button', className: 'callmini', 'aria-label': t('საუბრის გასუფთავება'), title: t('საუბრის გასუფთავება'), onclick: () =>
    sheet([[t('საუბრის გასუფთავება'), () => { aiHistory.clear(); paint(); }, true]]) }, icon('trash'));
  app.replaceChildren(el('div', { className: 'chathead' }, back(), aiAvatar(),
    el('div', { className: 'whois' }, el('div', {}, el('b', {}, 'Nubo AI'), el('span', { className: 'muted' }, t('ხელოვნური ინტელექტი')))), clear), scroller, form);

  keepBottom(scroller, box, input);
  function paint(error) {
    const list = aiHistory.get();
    clear.hidden = !list.length;
    if (!list.length) {
      box.replaceChildren(el('div', { className: 'empty aihello' }, illo('ai'), el('h2', {}, t('გამარჯობა! მე Nubo AI ვარ.')),
        el('p', {}, t('შეკითხვები იგზავნება Groq-ის სერვისში (აშშ). პაროლებს და პირად ინფორმაციას ნუ ჩაწერ. პასუხი შეიძლება მცდარი იყოს.')),
        ...['მომეცი საჩუქრის იდეები', 'გადათარგმნე ინგლისურად: დილა მშვიდობისა', 'დამიწერე მისალოცი ტექსტი'].map((q) =>
          el('button', { type: 'button', onclick: () => ask(t(q)) }, t(q)))));
      return;
    }
    box.replaceChildren(...list.map((m) => el('div', { className: m.role === 'user' ? 'bubble me' : 'bubble' }, m.content, el('div', { className: 'time' }, time(m.at)))));
    if (aiBusy) box.append(el('div', { className: 'bubble typing', role: 'status', 'aria-label': t('AI ფიქრობს…') }, el('i'), el('i'), el('i')));
    if (error) box.append(el('div', { className: 'aierror', role: 'alert' }, error,
      el('button', { type: 'button', onclick: () => ask() }, t('თავიდან ცდა'))));
    scroller.scrollTop = scroller.scrollHeight;
  }

  // ტექსტის გარეშე გამოძახება ბოლო უპასუხო შეკითხვას თავიდან აგზავნის.
  async function ask(text) {
    if (aiBusy || text === '') return;
    const list = aiHistory.get();
    if (text) {
      list.push({ role: 'user', content: text, at: Date.now() });
      aiHistory.set(list);
      input.value = '';
    }
    aiBusy = true;
    sendButton.disabled = true;
    paint();
    let error = '';
    const owner = aiKey();
    try {
      const messages = list.slice(-8).map(({ role, content }) => ({ role, content: content.slice(0, 2000) }));
      const { reply } = await api('/api/ai', { method: 'POST', body: { messages } });
      // პასუხამდე თუ საუბარი გასუფთავდა ან ანგარიში შეიცვალა, პასუხი აღარ ინახება.
      if (me && aiKey() === owner && aiHistory.get().length) aiHistory.set([...aiHistory.get(), { role: 'assistant', content: reply, at: Date.now() }]);
    } catch (e) { error = e.message; }
    aiBusy = false;
    // პასუხის მოსვლისას ეკრანი შეიძლება თავიდან იყოს გახსნილი, ამიტომ ახლანდელი იხატება.
    if (me) view.aiDone?.(error);
  }
  view = { aiDone: (error) => { sendButton.disabled = false; paint(error); } };
  sendButton.disabled = aiBusy;
  paint();
  // ეკრანზე დაბრუნებისას უპასუხო შეკითხვას „თავიდან ცდა“ აქვს.
  if (!aiBusy && aiHistory.get().at(-1)?.role === 'user') paint(t('პასუხი არ მოვიდა.'));
}
