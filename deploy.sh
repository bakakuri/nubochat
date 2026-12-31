#!/bin/sh
# VPS-ზე გაშვება და განახლება: ./deploy.sh
set -eu
cd "$(dirname "$0")"

DOMAIN=nubochat.online
CADDYFILE=/etc/caddy/Caddyfile

busy() { awk -v p="$(printf ':%04X' "$1")" '$4=="0A" && index($2,p) {f=1} END {exit !f}' /proc/net/tcp*; }

# პირველ გაშვებაზე ვირჩევთ თავისუფალ პორტს (3000 დაშტაქსს აქვს).
if [ ! -f .env ]; then
  PORT=3001
  while busy "$PORT"; do PORT=$((PORT + 1)); done
  echo "APP_PORT=$PORT" > .env
fi
PORT=$(sed -n 's/^APP_PORT=//p' .env)

# Firebase-ის ფაილები: საქაღალდეში ჩაგდებული გადადის secrets-ში (GitHub-ზე არ იტვირთება).
mkdir -p secrets
for f in ./google-services*.json; do
  if [ -f "$f" ]; then mv -f "$f" secrets/google-services.json; fi
done
for f in ./*firebase-adminsdk*.json; do
  if [ -f "$f" ]; then mv -f "$f" secrets/firebase-service.json; fi
done
chmod 700 secrets
find secrets -type f -exec chmod 600 {} +
chown -R 1000:1000 secrets 2>/dev/null || true

docker compose up -d --build

# დომენის მიბმა Caddy-ზე. სხვა საიტების ჩანაწერები არ იცვლება.
if [ ! -f "$CADDYFILE" ]; then
  echo "$CADDYFILE ვერ მოიძებნა. საიტი ჩართულია 127.0.0.1:$PORT-ზე."
elif grep -q "$DOMAIN" "$CADDYFILE"; then
  echo "$DOMAIN უკვე წერია $CADDYFILE-ში."
  grep -q "127.0.0.1:$PORT" "$CADDYFILE" || echo "ყურადღება: ის 127.0.0.1:$PORT-ზე არ მიუთითებს. შეამოწმე ფაილი."
else
  SITES=$DOMAIN
  getent hosts "www.$DOMAIN" >/dev/null && SITES="$DOMAIN, www.$DOMAIN"
  cp "$CADDYFILE" "$CADDYFILE.bak"
  printf '\n%s {\n\treverse_proxy 127.0.0.1:%s\n}\n' "$SITES" "$PORT" >> "$CADDYFILE"
  if caddy validate --config "$CADDYFILE" --adapter caddyfile >/dev/null 2>&1 && systemctl reload caddy; then
    echo "მზადაა: https://$DOMAIN"
  else
    cp "$CADDYFILE.bak" "$CADDYFILE"
    echo "Caddy-ის კონფიგურაცია ვერ ჩაიტვირთა, ძველი ფაილი აღდგენილია." >&2
    exit 1
  fi
fi

docker compose ps

ok=
for i in 1 2 3 4 5 6 7 8 9 10; do
  curl -fsS -m 3 "http://127.0.0.1:$PORT/api/health" >/dev/null 2>&1 && ok=1 && break
  sleep 1
done
if [ -n "$ok" ]; then
  echo "Nubo მუშაობს."
  if curl -fsS -m 3 "http://127.0.0.1:$PORT/api/health" | grep -q '"push":true'; then
    echo "შეტყობინებები: ჩართულია."
  else
    echo "შეტყობინებები: გამორთულია (Firebase-ის ორი ფაილი არ არის ან ერთმანეთს არ ემთხვევა)."
  fi
else
  echo "სერვერი არ პასუხობს. ნახე: docker compose logs web" >&2
  exit 1
fi
