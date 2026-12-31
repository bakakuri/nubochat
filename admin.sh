#!/bin/sh
# საჩივრები და დაბლოკვა: ./admin.sh
set -eu
cd "$(dirname "$0")"
exec docker compose exec -T web node --disable-warning=ExperimentalWarning server/admin.js "$@"
