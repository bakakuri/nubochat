#!/bin/sh
# ბექაფი: ./backup.sh  (deploy.sh მას ყოველ ღამე ავტომატურად უშვებს)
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
