# nubochat

Nubo — https://nubochat.online

- `server/` — Node სერვერი (SQLite, გარე ბიბლიოთეკების გარეშე)
- `public/` — საიტი
- `android/` — Android აპი (საიტს ხსნის აპის სახით). APK-ს GitHub Actions აწყობს:
  https://github.com/bakakuri/nubochat/releases/download/apk/nubo.apk

## განახლება (ტერმუქსიდან)

    ssh -t root@SERVER 'cd nubochat && git pull && ./deploy.sh'

ბაზა და ფოტოები Docker-ის volume-შია (`nubochat_data`), განახლებისას არ იშლება.
