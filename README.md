# nubochat

Nubo — https://nubochat.online

- `server/` — Node სერვერი (SQLite, გარე ბიბლიოთეკების გარეშე)
- `public/` — საიტი
- `android/` — Android აპი (საიტს ხსნის აპის სახით). APK-ს GitHub Actions აწყობს:
  https://github.com/bakakuri/nubochat/releases/download/apk/nubo.apk

## რას აკეთებს

რეგისტრაცია, პირადი და ჯგუფური ჩატი (50 წევრამდე), ფოტო, ხმოვანი (2 წუთამდე), ტექსტის რედაქტირება, წაშლა ყველასთვის, პროფილის ფოტო, სივრცეები (საჯარო ჯგუფები, 200 წევრამდე), ხმის და ვიდეო ზარები, რუკა (ილუსტრირებული ქალაქი: ახლობლები მანძილით, მდებარეობის გაზიარება არჩეულ ადამიანებთან ვადით, ახლომახლო აფთიაქი/ექიმი/პოლიცია/ბანკომატი/საწვავი/კვება/მაღაზია OpenStreetMap-ის Overpass-იდან, 112).

ზარებისთვის სერვერზე ღია უნდა იყოს პორტები: 3478 (UDP და TCP) და 49160-49300 (UDP). `deploy.sh` coturn-ს თვითონ რთავს.

ბაზის სტრუქტურის განახლებამდე სერვერი ერთხელ ინახავს ასლს: `nubo-before-v2.db` (იმავე volume-ში).

## ბექაფი

`deploy.sh` ყოველ ღამე (03:17) ქმნის ასლს `backups/` საქაღალდეში და ინახავს ბოლო 7-ს. ხელით: `./backup.sh`, აღდგენა: `./restore.sh backups/latest.tar.gz`.
ასლი ტელეფონზე (ტერმუქსიდან): `scp root@SERVER:nubochat/backups/latest.tar.gz ~/nubo-backup.tar.gz`
გაგზავნილი ვიდეოები და ფაილები (`data/files`) ასლში არ შედის.

## საჩივრები

`./admin.sh` (სია), `./admin.sh ban <მომხმარებელი>`, `./admin.sh unban <მომხმარებელი>`, `./admin.sh done <ნომერი>`, `./admin.sh stats`.

## ადმინ პანელი

`./admin.sh admin <მომხმარებელი>` — ამ ანგარიშს პროფილში უჩნდება „ადმინ პანელი“ (მოხსნა: `./admin.sh unadmin <მომხმარებელი>`). პირადი წერილები პანელში არ ჩანს, მხოლოდ საჩივარში მითითებული ტექსტი. ჩანართში „დიზაინი“ ირთვება თოვლი და ითიშება ანიმაციები (ყველასთვის).

## Nubo AI

უფასო გასაღები: https://console.groq.com/keys — მერე სერვერზე `./ai-key.sh`. გასაღების გარეშე AI არ ჩანს.

## განახლება (ტერმუქსიდან)

    ssh -t root@SERVER 'cd nubochat && git pull && ./deploy.sh'

ბაზა და ფოტოები Docker-ის volume-შია (`nubochat_data`), განახლებისას არ იშლება.

## შეტყობინებები (Firebase)

ერთხელ გასაკეთებელი:

1. https://console.firebase.google.com — შექმენი პროექტი.
2. Add app → Android, package name: `online.nubochat.app` → ჩამოტვირთე `google-services.json`.
3. Project settings → Service accounts → Generate new private key (ჩამოიტვირთება `...firebase-adminsdk....json`).
4. ორივე ფაილი აიტვირთოს სერვერზე, `nubochat` საქაღალდეში, და გაეშვას `./deploy.sh`.

`firebase-adminsdk` ფაილი საიდუმლოა: GitHub-ზე ან ჩატში არ უნდა გაიგზავნოს.
შეტყობინებაში ჩანს მხოლოდ გამგზავნის სახელი, ტექსტი Google-ის გავლით არ იგზავნება.
