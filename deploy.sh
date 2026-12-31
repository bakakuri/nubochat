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
# ზარების (TURN) საიდუმლო ერთხელ იქმნება და სერვერზე რჩება.
[ -s secrets/turn-secret ] || (umask 077 && od -An -tx1 -N32 /dev/urandom | tr -d ' \n' > secrets/turn-secret)
chmod 700 secrets
find secrets -type f -exec chmod 600 {} +
chown -R 1000:1000 secrets 2>/dev/null || true

# coturn-ის პარამეტრები. შიდა ქსელის მისამართებზე გადამისამართება აკრძალულია.
mkdir -p turn
IP=$(ip -4 route get 1.1.1.1 2>/dev/null | sed -n 's/.* src \([0-9.]*\).*/\1/p')
NEW=$(
  echo "listening-port=3478"
  [ -z "$IP" ] || printf 'listening-ip=%s\nrelay-ip=%s\n' "$IP" "$IP"
  cat <<CONF
min-port=49160
max-port=49300
realm=$DOMAIN
use-auth-secret
static-auth-secret=$(cat secrets/turn-secret)
fingerprint
stale-nonce=600
user-quota=12
total-quota=120
no-tls
no-dtls
no-tcp-relay
no-cli
no-multicast-peers
denied-peer-ip=0.0.0.0-0.255.255.255
denied-peer-ip=10.0.0.0-10.255.255.255
denied-peer-ip=100.64.0.0-100.127.255.255
denied-peer-ip=127.0.0.0-127.255.255.255
denied-peer-ip=169.254.0.0-169.254.255.255
denied-peer-ip=172.16.0.0-172.31.255.255
denied-peer-ip=192.168.0.0-192.168.255.255
denied-peer-ip=::1
denied-peer-ip=fc00::-fdff:ffff:ffff:ffff:ffff:ffff:ffff:ffff
denied-peer-ip=fe80::-febf:ffff:ffff:ffff:ffff:ffff:ffff:ffff
log-file=stdout
simple-log
CONF
)
CHANGED=
if [ "$NEW" != "$(cat turn/turnserver.conf 2>/dev/null || true)" ]; then
  printf '%s\n' "$NEW" > turn/turnserver.conf
  CHANGED=1
fi
chmod 600 turn/turnserver.conf
chown 65534:65534 turn/turnserver.conf 2>/dev/null || true

docker compose up -d --build web

# TURN ცალკე ირთვება: თუ ვერ ჩაირთო, საიტი მაინც მუშაობს.
if docker compose up -d turn; then
  [ -z "$CHANGED" ] || docker compose restart turn
  if command -v ufw >/dev/null && ufw status 2>/dev/null | grep -q '^Status: active'; then
    ufw allow 3478 >/dev/null && ufw allow 49160:49300/udp >/dev/null && echo "ფაირვოლში გაიხსნა ზარების პორტები: 3478 და 49160-49300/udp."
  fi
else
  echo "ყურადღება: ზარების სერვერი (TURN) ვერ ჩაირთო. საიტი მუშაობს." >&2
fi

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
  # ყოველღამიური ბექაფი (03:17) და ერთი ასლი ახლავე.
  if [ -d /etc/cron.d ] && { command -v cron >/dev/null || command -v crond >/dev/null; }; then
    printf 'PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin\n17 3 * * * root %s/backup.sh >> /var/log/nubo-backup.log 2>&1\n' "$(pwd)" > /etc/cron.d/nubo-backup
    chmod 644 /etc/cron.d/nubo-backup
  else
    echo "ყურადღება: cron ვერ ვიპოვე, ღამის ბექაფი არ ჩაირთო." >&2
  fi
  ./backup.sh || echo "ყურადღება: ბექაფი ვერ შეიქმნა." >&2
  if curl -fsS -m 3 "http://127.0.0.1:$PORT/api/health" | grep -q '"push":true'; then
    echo "შეტყობინებები: ჩართულია."
  else
    echo "შეტყობინებები: გამორთულია (Firebase-ის ორი ფაილი არ არის ან ერთმანეთს არ ემთხვევა)."
  fi
else
  echo "სერვერი არ პასუხობს. ნახე: docker compose logs web" >&2
  exit 1
fi
