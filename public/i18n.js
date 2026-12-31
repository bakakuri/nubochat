'use strict';
// ენები. გასაღები ქართული ტექსტია, მასივში: [English, Русский, Deutsch].
const LANGS = {
  ka: { locale: 'ka-GE', name: 'ქართული' },
  en: { locale: 'en-GB', name: 'English' },
  ru: { locale: 'ru-RU', name: 'Русский' },
  de: { locale: 'de-DE', name: 'Deutsch' },
};
const DICT = {
  // დანარჩენი გვერდები
  'ნაპოვნი': ['Found', 'Найдено', 'Gefunden'],
  'რამდენიმე მეგობარი ერთ ჩატში': ['Several friends in one chat', 'Несколько друзей в одном чате', 'Mehrere Freunde in einem Chat'],
  'მაგ. ოჯახი': ['e.g. Family', 'напр. Семья', 'z. B. Familie'],
  '{name} — ამოშლა': ['Remove {name}', 'Убрать: {name}', '{name} entfernen'],
  'ჯგუფი': ['Group', 'Группа', 'Gruppe'],
  '{name} (შენ)': ['{name} (you)', '{name} (вы)', '{name} (du)'],
  // საუბარი
  'დღეს': ['Today', 'Сегодня', 'Heute'],
  'ჯერ წერილი არ არის. მიესალმე!': ['No messages yet. Say hello!', 'Пока нет сообщений. Поздоровайтесь!', 'Noch keine Nachrichten. Sag Hallo!'],
  'კოპირება': ['Copy', 'Копировать', 'Kopieren'],
  'ვერ დაკოპირდა': ['Could not copy', 'Не удалось скопировать', 'Kopieren fehlgeschlagen'],
  // ჩატების სია
  'კვი': ['Sun', 'Вс', 'So'],
  'ორშ': ['Mon', 'Пн', 'Mo'],
  'სამ': ['Tue', 'Вт', 'Di'],
  'ოთხ': ['Wed', 'Ср', 'Mi'],
  'ხუთ': ['Thu', 'Чт', 'Do'],
  'პარ': ['Fri', 'Пт', 'Fr'],
  'შაბ': ['Sat', 'Сб', 'Sa'],
  'დილა მშვიდობისა': ['Good morning', 'Доброе утро', 'Guten Morgen'],
  'დღე მშვიდობისა': ['Good afternoon', 'Добрый день', 'Guten Tag'],
  'საღამო მშვიდობისა': ['Good evening', 'Добрый вечер', 'Guten Abend'],
  'გუშინ': ['Yesterday', 'Вчера', 'Gestern'],
  'ყველა': ['All', 'Все', 'Alle'],
  'წაუკითხავი': ['Unread', 'Непрочитанные', 'Ungelesen'],
  'ჯგუფები': ['Groups', 'Группы', 'Gruppen'],
  'ჯერ ჩატი არ გაქვს': ['No chats yet', 'Пока нет чатов', 'Noch keine Chats'],
  'წაუკითხავი წერილი არ არის': ['No unread messages', 'Нет непрочитанных сообщений', 'Keine ungelesenen Nachrichten'],
  'ჯგუფი ჯერ არ გაქვს': ['No groups yet', 'Пока нет групп', 'Noch keine Gruppen'],
  'მოძებნე ჩატი': ['Search chats', 'Поиск чатов', 'Chats durchsuchen'],
  'ძებნა': ['Search', 'Поиск', 'Suchen'],
  'ვერაფერი მოიძებნა': ['Nothing found', 'Ничего не найдено', 'Nichts gefunden'],
  // აღდგენა და ახალი შესვლის ეკრანები
  'კეთილი დაბრუნება!': ['Welcome back!', 'С возвращением!', 'Willkommen zurück!'],
  'შენი ხალხი გელოდება': ['Your people are waiting', 'Твои люди ждут тебя', 'Deine Leute warten auf dich'],
  'შემოგვიერთდი': ['Join us', 'Присоединяйся', 'Mach mit'],
  'ანგარიში ერთ წუთში იქმნება': ['Creating an account takes a minute', 'Аккаунт создаётся за минуту', 'Ein Konto ist in einer Minute erstellt'],
  'პაროლის აღდგენა': ['Reset password', 'Восстановление пароля', 'Passwort zurücksetzen'],
  'ჩაწერე შენი აღდგენის კოდი': ['Enter your recovery code', 'Введи свой код восстановления', 'Gib deinen Wiederherstellungscode ein'],
  'აღდგენის კოდი': ['Recovery code', 'Код восстановления', 'Wiederherstellungscode'],
  'ახალი პაროლი': ['New password', 'Новый пароль', 'Neues Passwort'],
  'პაროლის შეცვლა': ['Change password', 'Сменить пароль', 'Passwort ändern'],
  'დაგავიწყდა პაროლი?': ['Forgot password?', 'Забыл пароль?', 'Passwort vergessen?'],
  'ანგარიში არ გაქვს?': ['Don\'t have an account?', 'Нет аккаунта?', 'Noch kein Konto?'],
  'უკვე გაქვს ანგარიში?': ['Already have an account?', 'Уже есть аккаунт?', 'Schon ein Konto?'],
  'გაგახსენდა?': ['Remembered it?', 'Вспомнил?', 'Wieder eingefallen?'],
  'რეგისტრაციის შემდეგ მიიღებ აღდგენის კოდს. შეინახე: პაროლის დავიწყებისას დაგჭირდება.': ['After signing up you get a recovery code. Keep it: you will need it if you forget your password.', 'После регистрации ты получишь код восстановления. Сохрани его: он понадобится, если забудешь пароль.', 'Nach der Registrierung bekommst du einen Wiederherstellungscode. Bewahre ihn auf: Du brauchst ihn, wenn du dein Passwort vergisst.'],
  'პაროლის ჩვენება': ['Show password', 'Показать пароль', 'Passwort anzeigen'],
  'პაროლის დამალვა': ['Hide password', 'Скрыть пароль', 'Passwort verbergen'],
  'გოგონა ღრუბელზე გესალმება': ['A girl waving from a cloud', 'Девушка машет с облака', 'Ein Mädchen winkt von einer Wolke'],
  'სამი მეგობარი ღრუბელზე ერთმანეთს ესალმება': ['Three friends high-fiving on a cloud', 'Трое друзей на облаке дают пять', 'Drei Freunde klatschen sich auf einer Wolke ab'],
  'გასაღები და ბოქლომი ღრუბელზე': ['A key and a padlock on a cloud', 'Ключ и замок на облаке', 'Schlüssel und Schloss auf einer Wolke'],
  'შეინახე აღდგენის კოდი': ['Save your recovery code', 'Сохрани код восстановления', 'Speichere deinen Code'],
  'პაროლის დავიწყებისას მხოლოდ ამ კოდით აღადგენ. ჩაიწერე: მეორედ აღარ გამოჩნდება.': ['If you forget your password, only this code gets you back in. Write it down: it will not be shown again.', 'Если забудешь пароль, вернуть доступ можно только этим кодом. Запиши его: больше он не появится.', 'Wenn du dein Passwort vergisst, kommst du nur mit diesem Code zurück. Schreib ihn auf: Er wird nicht noch einmal angezeigt.'],
  'დაკოპირება': ['Copy', 'Копировать', 'Kopieren'],
  'დაკოპირდა': ['Copied', 'Скопировано', 'Kopiert'],
  'დააჭირე კოდს თითით და დააკოპირე': ['Press and hold the code to copy it', 'Удерживай код, чтобы скопировать', 'Halte den Code gedrückt, um ihn zu kopieren'],
  'შევინახე, გაგრძელება': ['I saved it, continue', 'Сохранил, дальше', 'Gespeichert, weiter'],
  'ახალი აღდგენის კოდი': ['New recovery code', 'Новый код восстановления', 'Neuer Wiederherstellungscode'],
  'აღდგენის კოდის მიღება': ['Get a recovery code', 'Получить код восстановления', 'Wiederherstellungscode holen'],
  'აღდგენის კოდი ჯერ არ გაქვს. აიღე, რომ პაროლი არ დაგეკარგოს.': ['You don\'t have a recovery code yet. Get one so you don\'t lose access.', 'У тебя ещё нет кода восстановления. Получи его, чтобы не потерять доступ.', 'Du hast noch keinen Wiederherstellungscode. Hol dir einen, damit du den Zugang nicht verlierst.'],
  'ჩაწერე მიმდინარე პაროლი': ['Enter your current password', 'Введи текущий пароль', 'Gib dein aktuelles Passwort ein'],
  'ძველი კოდი გაუქმდება.': ['The old code will stop working.', 'Старый код перестанет работать.', 'Der alte Code wird ungültig.'],
  'სახელი ან კოდი არასწორია': ['Wrong username or code', 'Неверное имя пользователя или код', 'Benutzername oder Code falsch'],
  'პაროლი არასწორია': ['Wrong password', 'Неверный пароль', 'Falsches Passwort'],
  // პირველი გვერდი და შესვლა
  'შენი ხალხი\nერთ ადგილას': ['Your people\nin one place', 'Твои люди\nв одном месте', 'Deine Leute\nan einem Ort'],
  'სამი მეგობარი ტელეფონებით წერს ერთმანეთს': ['Three friends chatting on their phones', 'Трое друзей переписываются в телефонах', 'Drei Freunde chatten mit ihren Handys'],
  'პირადი და ჯგუფური ჩატი': ['Private and group chats', 'Личные и групповые чаты', 'Einzel- und Gruppenchats'],
  'ხმოვანი შეტყობინებები': ['Voice messages', 'Голосовые сообщения', 'Sprachnachrichten'],
  'ფოტოების გაგზავნა': ['Photo sharing', 'Отправка фото', 'Fotos senden'],
  'ანგარიშის შექმნა': ['Create account', 'Создать аккаунт', 'Konto erstellen'],
  'შესვლა': ['Log in', 'Войти', 'Anmelden'],
  'რეგისტრაცია': ['Sign up', 'Регистрация', 'Registrieren'],
  'Android აპის ჩამოტვირთვა': ['Download the Android app', 'Скачать приложение для Android', 'Android-App herunterladen'],
  'კონფიდენციალურობა': ['Privacy', 'Конфиденциальность', 'Datenschutz'],
  'ენა': ['Language', 'Язык', 'Sprache'],
  'სახელი': ['Name', 'Имя', 'Name'],
  'მომხმარებელი (a–z, 0–9)': ['Username (a–z, 0–9)', 'Логин (a–z, 0–9)', 'Benutzername (a–z, 0–9)'],
  'მომხმარებლის სახელი': ['Username', 'Имя пользователя', 'Benutzername'],
  'პაროლი (მინ. 8 სიმბოლო)': ['Password (min. 8 characters)', 'Пароль (мин. 8 символов)', 'Passwort (mind. 8 Zeichen)'],
  'პაროლი': ['Password', 'Пароль', 'Passwort'],

  // მენიუ და საერთო
  'ჩატები': ['Chats', 'Чаты', 'Chats'],
  'სივრცეები': ['Spaces', 'Сообщества', 'Räume'],
  'რუკა': ['Map', 'Карта', 'Karte'],
  'ზარები': ['Calls', 'Звонки', 'Anrufe'],
  'პროფილი': ['Profile', 'Профиль', 'Profil'],
  '{what}: მალე დაემატება': ['{what}: coming soon', '{what}: скоро появится', '{what}: kommt bald'],
  'უკან': ['Back', 'Назад', 'Zurück'],
  'გაუქმება': ['Cancel', 'Отмена', 'Abbrechen'],
  'ინტერნეტთან კავშირი არ არის': ['No internet connection', 'Нет подключения к интернету', 'Keine Internetverbindung'],
  'შეცდომა': ['Error', 'Ошибка', 'Fehler'],

  // ჩატების სია და ძებნა
  'ახალი ჩატი': ['New chat', 'Новый чат', 'Neuer Chat'],
  'ჯერ ჩატი არ გაქვს. დააჭირე +-ს და მოძებნე მეგობარი მომხმარებლის სახელით.': [
    'No chats yet. Tap + and find a friend by username.',
    'Чатов пока нет. Нажми + и найди друга по имени пользователя.',
    'Noch keine Chats. Tippe auf + und suche Freunde über den Benutzernamen.'],
  'შენ: ': ['You: ', 'Ты: ', 'Du: '],
  'ახალი ჯგუფი': ['New group', 'Новая группа', 'Neue Gruppe'],
  'წაშლილი შეტყობინება': ['Deleted message', 'Удалённое сообщение', 'Gelöschte Nachricht'],
  'ფოტო': ['Photo', 'Фото', 'Foto'],
  'ხმოვანი': ['Voice message', 'Голосовое', 'Sprachnachricht'],
  'მომხმარებლის სახელი, მაგ. nino': ['Username, e.g. nino', 'Имя пользователя, напр. nino', 'Benutzername, z. B. nino'],
  'მომხმარებლის ძებნა': ['Find a user', 'Поиск пользователя', 'Benutzer suchen'],
  'ჩაწერე მინიმუმ 2 ასო': ['Type at least 2 letters', 'Введи минимум 2 буквы', 'Gib mindestens 2 Buchstaben ein'],
  'ვერავინ მოიძებნა': ['No one found', 'Никого не найдено', 'Niemand gefunden'],

  // ჯგუფი
  'ჯგუფის სახელი': ['Group name', 'Название группы', 'Gruppenname'],
  'ჯგუფის შექმნა': ['Create group', 'Создать группу', 'Gruppe erstellen'],
  'წევრის დამატება': ['Add member', 'Добавить участника', 'Mitglied hinzufügen'],
  'წევრები ({n})': ['Members ({n})', 'Участники ({n})', 'Mitglieder ({n})'],
  'შემქმნელი': ['Owner', 'Создатель', 'Ersteller'],
  '{name} — ჯგუფიდან წაშლა': ['Remove {name} from the group', 'Удалить {name} из группы', '{name} aus der Gruppe entfernen'],
  'წაშლა': ['Remove', 'Удалить', 'Entfernen'],
  'ჯგუფიდან გასვლა': ['Leave group', 'Выйти из группы', 'Gruppe verlassen'],
  'წევრები: {n} · ინფორმაცია': ['Members: {n} · info', 'Участники: {n} · инфо', 'Mitglieder: {n} · Info'],

  // საუბარი
  'ძველი შეტყობინებები': ['Older messages', 'Ранние сообщения', 'Ältere Nachrichten'],
  'რედაქტირებული': ['edited', 'изменено', 'bearbeitet'],
  'წაკითხულია': ['read', 'прочитано', 'gelesen'],
  'შეტყობინების მენიუ': ['Message menu', 'Меню сообщения', 'Nachrichtenmenü'],
  'შეტყობინება წაიშალა': ['Message deleted', 'Сообщение удалено', 'Nachricht gelöscht'],
  'რედაქტირება': ['Edit', 'Изменить', 'Bearbeiten'],
  'წაშლა ყველასთვის': ['Delete for everyone', 'Удалить у всех', 'Für alle löschen'],
  'ნამდვილად წაშალო?': ['Really delete?', 'Точно удалить?', 'Wirklich löschen?'],
  'შეტყობინება': ['Message', 'Сообщение', 'Nachricht'],
  'ფოტოს გაგზავნა': ['Send photo', 'Отправить фото', 'Foto senden'],
  'გაგზავნა': ['Send', 'Отправить', 'Senden'],
  'ფოტო ვერ დამუშავდა': ['Could not process the photo', 'Не удалось обработать фото', 'Foto konnte nicht verarbeitet werden'],
  'ხმოვანის ჩაწერა': ['Record voice message', 'Записать голосовое', 'Sprachnachricht aufnehmen'],
  'ხმოვანის გაგზავნა': ['Send voice message', 'Отправить голосовое', 'Sprachnachricht senden'],
  'ხმოვანის მოსმენა': ['Play voice message', 'Прослушать голосовое', 'Sprachnachricht abspielen'],
  'ჩაწერის გაუქმება': ['Cancel recording', 'Отменить запись', 'Aufnahme abbrechen'],
  'ხმოვანი ვერ დაიკრა': ['Could not play the voice message', 'Не удалось воспроизвести голосовое', 'Sprachnachricht konnte nicht abgespielt werden'],
  'ხმოვანის ჩაწერა აქ არ მუშაობს': ['Voice recording does not work here', 'Запись голоса здесь не работает', 'Sprachaufnahme funktioniert hier nicht'],
  'მიკროფონზე წვდომა არ არის. აპში: განაახლე აპი და მიეცი ნებართვა.': [
    'No access to the microphone. In the app: update it and allow the permission.',
    'Нет доступа к микрофону. В приложении: обнови его и дай разрешение.',
    'Kein Zugriff auf das Mikrofon. In der App: aktualisieren und die Berechtigung erteilen.'],
  '● იწერება {t}': ['● Recording {t}', '● Запись {t}', '● Aufnahme {t}'],
  'მაქსიმუმი 2:00. გააგზავნე ან გააუქმე.': ['2:00 maximum. Send or cancel.', 'Максимум 2:00. Отправь или отмени.', 'Maximal 2:00. Senden oder abbrechen.'],

  // პროფილი
  'მეგობარი ამ სახელით გიპოვის': ['Friends find you by this username', 'Друзья найдут тебя по этому имени', 'Freunde finden dich über diesen Namen'],
  'ფოტოს შეცვლა': ['Change photo', 'Изменить фото', 'Foto ändern'],
  'პროფილის ფოტოს დამატება': ['Add profile photo', 'Добавить фото профиля', 'Profilfoto hinzufügen'],
  'ფოტოს წაშლა': ['Remove photo', 'Удалить фото', 'Foto entfernen'],
  'გასვლა': ['Log out', 'Выйти', 'Abmelden'],

  // სერვერის პასუხები
  'ძალიან ბევრი მცდელობაა. ცოტა ხანში სცადე.': ['Too many attempts. Try again a little later.', 'Слишком много попыток. Попробуй чуть позже.', 'Zu viele Versuche. Bitte später erneut.'],
  'ფაილი ან ტექსტი ძალიან დიდია': ['The file or text is too large', 'Файл или текст слишком большой', 'Datei oder Text ist zu groß'],
  'არასწორი მოთხოვნა': ['Invalid request', 'Неверный запрос', 'Ungültige Anfrage'],
  'მომხმარებელი ვერ მოიძებნა': ['User not found', 'Пользователь не найден', 'Benutzer nicht gefunden'],
  'ჯგუფი ვერ მოიძებნა': ['Group not found', 'Группа не найдена', 'Gruppe nicht gefunden'],
  'ვერ მოიძებნა': ['Not found', 'Не найдено', 'Nicht gefunden'],
  'აკრძალულია': ['Not allowed', 'Запрещено', 'Nicht erlaubt'],
  'მომხმარებლის სახელი: 3–24 ლათინური ასო, ციფრი ან _': ['Username: 3–24 Latin letters, digits or _', 'Имя пользователя: 3–24 латинские буквы, цифры или _', 'Benutzername: 3–24 lateinische Buchstaben, Ziffern oder _'],
  'ჩაწერე სახელი (მაქს. 40 სიმბოლო)': ['Enter your name (max. 40 characters)', 'Введи имя (макс. 40 символов)', 'Gib deinen Namen ein (max. 40 Zeichen)'],
  'პაროლი მინიმუმ 8 სიმბოლო': ['Password must be at least 8 characters', 'Пароль не короче 8 символов', 'Passwort mit mindestens 8 Zeichen'],
  'ეს სახელი დაკავებულია': ['This username is taken', 'Это имя занято', 'Dieser Benutzername ist vergeben'],
  'სახელი ან პაროლი არასწორია': ['Wrong username or password', 'Неверное имя или пароль', 'Benutzername oder Passwort falsch'],
  'საჭიროა შესვლა': ['Please log in', 'Нужно войти', 'Bitte anmelden'],
  'შეტყობინება ცარიელია ან ძალიან გრძელია': ['The message is empty or too long', 'Сообщение пустое или слишком длинное', 'Die Nachricht ist leer oder zu lang'],
  'შეტყობინება ვერ მოიძებნა': ['Message not found', 'Сообщение не найдено', 'Nachricht nicht gefunden'],
  'მხოლოდ ტექსტის რედაქტირება შეიძლება': ['Only text can be edited', 'Изменить можно только текст', 'Nur Text kann bearbeitet werden'],
  'მხოლოდ JPG ან PNG ფოტო': ['JPG or PNG photos only', 'Только фото JPG или PNG', 'Nur JPG- oder PNG-Fotos'],
  'ხმოვანის ფორმატი ვერ ვიცანი': ['Unknown voice message format', 'Неизвестный формат голосового', 'Unbekanntes Audioformat'],
  'ჩაწერე ჯგუფის სახელი (მაქს. 40 სიმბოლო)': ['Enter a group name (max. 40 characters)', 'Введи название группы (макс. 40 символов)', 'Gib einen Gruppennamen ein (max. 40 Zeichen)'],
  'აირჩიე 1-დან 49-მდე წევრი': ['Choose 1 to 49 members', 'Выбери от 1 до 49 участников', 'Wähle 1 bis 49 Mitglieder'],
  'წევრის დამატება მხოლოდ ჯგუფის შემქმნელს შეუძლია': ['Only the group owner can add members', 'Добавлять участников может только создатель группы', 'Nur der Ersteller kann Mitglieder hinzufügen'],
  'ჯგუფი სავსეა': ['The group is full', 'Группа заполнена', 'Die Gruppe ist voll'],
  'წევრის წაშლა მხოლოდ ჯგუფის შემქმნელს შეუძლია': ['Only the group owner can remove members', 'Удалять участников может только создатель группы', 'Nur der Ersteller kann Mitglieder entfernen'],
  'მომხმარებელი ჯგუფში არ არის': ['This user is not in the group', 'Этого пользователя нет в группе', 'Dieser Benutzer ist nicht in der Gruppe'],
  'ძალიან ბევრი კავშირი': ['Too many connections', 'Слишком много подключений', 'Zu viele Verbindungen'],
  'სერვერის შეცდომა': ['Server error', 'Ошибка сервера', 'Serverfehler'],
};

let lang = 'ka';
try { const saved = localStorage.getItem('nubo-lang'); if (LANGS[saved]) lang = saved; } catch {}
document.documentElement.lang = lang;

function t(text, vars = {}) {
  const row = DICT[text];
  const out = lang === 'ka' || !row ? text : row[['en', 'ru', 'de'].indexOf(lang)];
  return out.replace(/\{(\w+)\}/g, (all, key) => (key in vars ? vars[key] : all));
}
function setLang(next) {
  lang = next;
  document.documentElement.lang = next;
  try { localStorage.setItem('nubo-lang', next); } catch {}
}

// ---- კონფიდენციალურობის გვერდი ----
const PRIVACY = {
  ka: [
    ['რას ვინახავთ', 'სახელს, მომხმარებლის სახელს და პაროლის და აღდგენის კოდის დაშიფრულ ანაბეჭდებს (თვითონ პაროლი და კოდი არ ინახება). ასევე შენს წერილებს, ფოტოებს, ხმოვანებს, ჯგუფებს და პროფილის ფოტოს.'],
    ['სად ინახება და ვინ ხედავს', 'ყველაფერი ინახება Nubo-ს სერვერზე, კავშირი დაცულია HTTPS-ით. წერილები ბოლომდე (end-to-end) დაშიფრული არ არის: სერვერის ადმინისტრატორს ტექნიკურად შეუძლია მათი ნახვა. შენი სახელი, მომხმარებლის სახელი და პროფილის ფოტო ჩანს სხვა რეგისტრირებული მომხმარებლისთვის, ვინც გეძებს.'],
    ['ქუქი და IP მისამართი', 'შესასვლელად ვიყენებთ ერთ ქუქის, რომელიც 30 დღე ინახება. არჩეული ენა ინახება შენს მოწყობილობაზე. IP მისამართს ვიყენებთ ბევრი ზედიზედ მცდელობის შესაზღუდად.'],
    ['Google-ის სერვისები', 'ფონტები Google-დან იტვირთება, ამიტომ Google ხედავს შენს IP მისამართს. თუ Android აპში შეტყობინებები ჩართულია, Google Firebase-ით იგზავნება გამგზავნის ან ჯგუფის სახელი და შეტყობინების სახეობა, წერილის ტექსტი არა.'],
    ['წაშლა', 'შენი წერილი შეგიძლია წაშალო ყველასთვის, პროფილის ფოტოც. წაშლილი მონაცემი შეიძლება სერვერის სარეზერვო ასლში დარჩეს. ანგარიშის წაშლა აპიდან ჯერ არ შეიძლება.'],
  ],
  en: [
    ['What we store', 'Your name, username and hashed fingerprints of your password and recovery code (neither is stored as is). Also your messages, photos, voice messages, groups and profile photo.'],
    ['Where it is and who sees it', 'Everything is stored on the Nubo server and the connection is protected with HTTPS. Messages are not end-to-end encrypted: the server administrator is technically able to read them. Your name, username and profile photo are visible to other registered users who search for you.'],
    ['Cookie and IP address', 'We use one cookie to keep you logged in, for 30 days. Your language choice is kept on your device. Your IP address is used to limit repeated attempts.'],
    ['Google services', 'Fonts are loaded from Google, so Google sees your IP address. If notifications are on in the Android app, the sender or group name and the kind of message go through Google Firebase, not the message text.'],
    ['Deleting', 'You can delete your own messages for everyone, and your profile photo. Deleted data may remain in a server backup copy. Deleting the whole account from the app is not possible yet.'],
  ],
  ru: [
    ['Что мы храним', 'Имя, имя пользователя и хеши пароля и кода восстановления (в открытом виде они не хранятся). А также сообщения, фото, голосовые, группы и фото профиля.'],
    ['Где это и кто видит', 'Всё хранится на сервере Nubo, соединение защищено HTTPS. Сквозного (end-to-end) шифрования нет: администратор сервера технически может читать сообщения. Имя, имя пользователя и фото профиля видят другие зарегистрированные пользователи, когда ищут тебя.'],
    ['Cookie и IP-адрес', 'Для входа используется один cookie, он хранится 30 дней. Выбранный язык хранится на твоём устройстве. IP-адрес используется, чтобы ограничивать повторные попытки.'],
    ['Сервисы Google', 'Шрифты загружаются из Google, поэтому Google видит твой IP-адрес. Если в приложении Android включены уведомления, через Google Firebase передаются имя отправителя или группы и тип сообщения, но не его текст.'],
    ['Удаление', 'Свои сообщения можно удалить у всех, фото профиля тоже. Удалённые данные могут остаться в резервной копии на сервере. Удалить весь аккаунт из приложения пока нельзя.'],
  ],
  de: [
    ['Was wir speichern', 'Deinen Namen, Benutzernamen und Hashes deines Passworts und Wiederherstellungscodes (beides wird nicht im Klartext gespeichert). Außerdem Nachrichten, Fotos, Sprachnachrichten, Gruppen und dein Profilfoto.'],
    ['Wo es liegt und wer es sieht', 'Alles liegt auf dem Nubo-Server, die Verbindung ist mit HTTPS geschützt. Die Nachrichten sind nicht Ende-zu-Ende-verschlüsselt: Der Server-Administrator kann sie technisch lesen. Name, Benutzername und Profilfoto sehen andere registrierte Nutzer, die dich suchen.'],
    ['Cookie und IP-Adresse', 'Für die Anmeldung nutzen wir ein Cookie, das 30 Tage gilt. Die gewählte Sprache wird auf deinem Gerät gespeichert. Die IP-Adresse dient dazu, wiederholte Versuche zu begrenzen.'],
    ['Google-Dienste', 'Schriften werden von Google geladen, daher sieht Google deine IP-Adresse. Sind in der Android-App Benachrichtigungen aktiv, gehen der Name des Absenders oder der Gruppe und die Art der Nachricht über Google Firebase, nicht der Text.'],
    ['Löschen', 'Du kannst eigene Nachrichten für alle löschen, ebenso dein Profilfoto. Gelöschte Daten können in einer Sicherungskopie auf dem Server bleiben. Das ganze Konto lässt sich noch nicht in der App löschen.'],
  ],
};
