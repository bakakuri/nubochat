#!/bin/sh
# ბექაფი: ./backup.sh  (deploy.sh მას ყოველ ღამე ავტომატურად უშვებს)
#   backups/nubo-თარიღი.tar.gz — ბაზა და ფოტო/ხმოვანი (ბოლო 7)
#   backups/media/             — ფაილები, ვიდეოები და მუსიკა (თითო ფაილის ერთი ასლი)
set -eu
cd "$(dirname "$0")"
umask 077
mkdir -p backups
chmod 700 backups
OUT="backups/nubo-$(date +%Y-%m-%d_%H%M%S).tar.gz"
trap 'rm -f "$OUT.part"' EXIT
run() { docker compose exec -T web node --disable-warning=ExperimentalWarning server/backup.js > "$OUT.part"; }
# ასლის აღებისას ფაილი თუ წაიშალა, ერთხელ თავიდან ვცდით.
run || run
gzip -t "$OUT.part"
mv "$OUT.part" "$OUT"
ln -sfn "${OUT#backups/}" backups/latest.tar.gz
# ვტოვებთ ბოლო 7 ასლს.
ls -1 backups/nubo-*.tar.gz | sort -r | tail -n +8 | while read -r old; do rm -f "$old"; done
echo "ბექაფი შეინახა: $OUT ($(du -h "$OUT" | cut -f1))"

# დიდი ფაილები არ იცვლება, ამიტომ ყოველ ღამე თავიდან არ ვფუთავთ: ვამატებთ მხოლოდ ახალს.
# ერთ დისკზე მყარი ბმულია (ადგილს არ იკავებს), სხვა შემთხვევაში — ჩვეულებრივი ასლი.
SRC=${MEDIA_SRC:-}
if [ -z "$SRC" ]; then
  id=$(docker compose ps -q web)
  SRC=$(docker inspect -f '{{range .Mounts}}{{if eq .Destination "/data"}}{{.Source}}{{end}}{{end}}' "$id")
fi
[ -n "$SRC" ] && [ -d "$SRC" ] || { echo "ყურადღება: ფაილების საქაღალდე ვერ ვიპოვე, ვიდეოების და ფაილების ასლი არ განახლდა." >&2; exit 0; }
for dir in files album videos music; do
  mkdir -p "backups/media/$dir" "backups/media/.deleted/$dir"
  for f in "$SRC/$dir"/*; do
    [ -f "$f" ] || continue
    case $f in *.part) continue ;; esac
    to="backups/media/$dir/${f##*/}"
    [ -e "$to" ] || ln "$f" "$to" 2>/dev/null || cp "$f" "$to" || echo "ვერ დაკოპირდა: $f" >&2
  done
  # აპში წაშლილი ფაილი ასლში კიდევ 14 დღე რჩება.
  for f in "backups/media/$dir"/*; do
    [ -f "$f" ] || continue
    [ -e "$SRC/$dir/${f##*/}" ] && continue
    gone="backups/media/.deleted/$dir/${f##*/}"
    mv "$f" "$gone" && touch "$gone"
  done
done
find backups/media/.deleted -type f -mtime +13 -exec rm -f {} +
echo "ფაილების, ვიდეოების და მუსიკის ასლი: $(du -sh backups/media | cut -f1)"
# სერვერი ამ ნიშნით იგებს, რომ ასლი შეიქმნა; თუ დაგვიანდა, ადმინს აფრთხილებს.
docker compose exec -T web sh -c 'date > /data/backup.ok' </dev/null
