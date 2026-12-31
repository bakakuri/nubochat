#!/bin/sh
# AI-ის გასაღების ჩაწერა სერვერზე: ./ai-key.sh
# გასაღები ეკრანზე არ ჩანს და GitHub-ზე არ იტვირთება.
set -eu
cd "$(dirname "$0")"
mkdir -p secrets
trap 'stty echo 2>/dev/null || true' EXIT INT TERM
printf 'ჩასვი Groq-ის გასაღები (gsk_...) და დააჭირე Enter. ეკრანზე არ გამოჩნდება: '
stty -echo 2>/dev/null || true
read -r KEY
stty echo 2>/dev/null || true
echo
KEY=$(printf '%s' "$KEY" | tr -d ' \r\t')
case "$KEY" in
  gsk_*) ;;
  *) echo "ეს Groq-ის გასაღებს არ ჰგავს (gsk_ -ით უნდა იწყებოდეს)." >&2; exit 1 ;;
esac
CODE=$(printf 'header = "Authorization: Bearer %s"\n' "$KEY" | curl -s -m 15 -o /dev/null -w '%{http_code}' -K - https://api.groq.com/openai/v1/models || true)
if [ "$CODE" = 401 ]; then
  echo "Groq-მა გასაღები არ მიიღო ($CODE). არაფერი ჩაიწერა." >&2
  exit 1
fi
(umask 077 && printf '%s\n' "$KEY" > secrets/ai-key)
chmod 700 secrets
chmod 600 secrets/ai-key
chown -R 1000:1000 secrets 2>/dev/null || true
echo "მზადაა. Nubo AI ჩართულია, ჩატების სიის თავში გამოჩნდება."
[ "$CODE" = 200 ] || echo "ყურადღება: Groq-თან შემოწმება ვერ მოხერხდა ($CODE)."
