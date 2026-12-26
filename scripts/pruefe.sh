#!/usr/bin/env bash
# Alles, was vor einem Merge grün sein muss. Braucht Docker für die Datenbank der Servertests,
# außer TEST_DATABASE_URL zeigt schon auf eine.
set -euo pipefail
cd "$(dirname "$0")/.."

if [ -z "${TEST_DATABASE_URL:-}" ]; then
  behaelter=$(docker run -d --rm -e POSTGRES_HOST_AUTH_METHOD=trust -e POSTGRES_DB=engram_test -p 127.0.0.1::5432 postgres:17-alpine)
  trap 'docker stop "$behaelter" > /dev/null' EXIT
  export TEST_DATABASE_URL="postgres://postgres@$(docker port "$behaelter" 5432/tcp | head -1)/engram_test"
  for _ in $(seq 30); do docker exec "$behaelter" pg_isready -q -h 127.0.0.1 -U postgres && break; sleep 1; done
fi

npm ci
npm run check
NODE_ENV=test npm test
npm run build
