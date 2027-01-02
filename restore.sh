#!/bin/sh
# ბექაფიდან აღდგენა: ./restore.sh backups/latest.tar.gz
set -eu
cd "$(dirname "$0")"
FILE=${1:-}
[ -f "$FILE" ] || { echo "გამოყენება: ./restore.sh backups/ფაილი.tar.gz" >&2; ls -1 backups 2>/dev/null >&2 || true; exit 1; }
FILE=$(readlink -f "$FILE")
tar -tzf "$FILE" | grep -qx 'nubo.db' || { echo "ეს Nubo-ს ბექაფი არ არის." >&2; exit 1; }
printf 'ახლანდელი მონაცემები შეიცვლება ამ ასლით: %s\nგასაგრძელებლად დაწერე yes: ' "$FILE"
read -r answer
[ "$answer" = yes ] || { echo "გაუქმდა."; exit 1; }
# ჯერ ამ წამის ასლიც ავიღოთ. ძველი ასლის წაშლამ ასარჩევი ფაილი რომ არ წაიღოს, გადავინახავთ.
KEEP=$(mktemp)
trap 'rm -f "$KEEP"' EXIT
cp "$FILE" "$KEEP"
./backup.sh
docker compose stop web
docker compose run --rm --no-deps -T --entrypoint sh web -c '
  set -e
  rm -rf /data/restore && mkdir /data/restore
  tar -xzf - -C /data/restore
  test -f /data/restore/nubo.db
  rm -rf /data/nubo.db /data/nubo.db-wal /data/nubo.db-shm /data/photos
  mv /data/restore/nubo.db /data/restore/photos /data/
  rmdir /data/restore' < "$KEEP"
# ფაილები, ვიდეოები და მუსიკა: ასლიდან ბრუნდება ყველაფერი (ფაილები არ იცვლება, ამიტომ გადაწერა უვნებელია). ჯერ ბოლო 14 დღეში წაშლილები.
for from in backups/media/.deleted backups/media; do
  [ -d "$from" ] || continue
  set --
  for dir in files album videos music; do if [ -d "$from/$dir" ]; then set -- "$@" "$dir"; fi; done
  [ $# -gt 0 ] || continue
  tar -cf - -C "$from" "$@" | docker compose run --rm --no-deps -T --entrypoint sh web -c 'tar -xf - -C /data'
done
docker compose up -d web
echo "აღდგა."
