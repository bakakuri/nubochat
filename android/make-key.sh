#!/bin/sh
# Nubo-ს APK-ს მუდმივი ხელმოწერის გასაღები. ერთხელ გაუშვი ტერმუქსში:
#   pkg install -y openjdk-17 gh && gh auth login
#   sh make-key.sh
# გასაღები იქმნება შენთან (~/nubo-key) და იტვირთება GitHub-ის საიდუმლო ველებში.
set -eu
REPO=bakakuri/nubochat
DIR=${NUBO_KEY_DIR:-$HOME/nubo-key}

command -v keytool >/dev/null || { echo "ჯერ: pkg install openjdk-17" >&2; exit 1; }
command -v gh >/dev/null || { echo "ჯერ: pkg install gh" >&2; exit 1; }
gh auth status >/dev/null 2>&1 || { echo "ჯერ: gh auth login" >&2; exit 1; }

umask 077
mkdir -p "$DIR"
# არსებულ გასაღებს არასდროს ვცვლით: ახალი გასაღებით აპი ძველზე ზემოდან აღარ დადგება.
if [ ! -s "$DIR/nubo.p12" ] || [ ! -s "$DIR/password.txt" ]; then
  [ ! -e "$DIR/nubo.p12" ] || { echo "$DIR/nubo.p12 არსებობს, პაროლის ფაილი კი არა. არაფერს ვცვლი." >&2; exit 1; }
  pass=$(od -An -tx1 -N24 /dev/urandom | tr -d ' \n')
  NUBO_PASS=$pass keytool -genkeypair -keystore "$DIR/nubo.p12" -storetype PKCS12 -alias nubo \
    -keyalg RSA -keysize 3072 -validity 10000 -dname "CN=Nubo" -storepass:env NUBO_PASS -keypass:env NUBO_PASS
  printf '%s' "$pass" > "$DIR/password.txt"
fi

base64 "$DIR/nubo.p12" | tr -d '\n' | gh secret set NUBO_KEYSTORE -R "$REPO"
gh secret set NUBO_KEY_PASS -R "$REPO" < "$DIR/password.txt"
gh workflow run apk.yml -R "$REPO"

echo
echo "მზადაა. ახალი APK რამდენიმე წუთში აიწყობა."
echo "შეინახე საქაღალდე $DIR უსაფრთხო ადგილას: დაკარგვის შემთხვევაში აპს ზემოდან ვეღარ განაახლებ."
echo "არავის გაუგზავნო."
