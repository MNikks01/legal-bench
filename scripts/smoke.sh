#!/usr/bin/env bash
# Smoke test a deployed API: health, readiness, public reads, and (with an API key) the submit flow with an idempotent retry.
# Usage: scripts/smoke.sh <base-url> [api-key]
set -euo pipefail
BASE="${1:?usage: smoke.sh <base-url> [api-key]}"
KEY="${2:-}"
fail() { echo "SMOKE FAIL: $*" >&2; exit 1; }
status() { curl -s -o /dev/null -w '%{http_code}' "$@"; }

[ "$(status "$BASE/healthz")" = 200 ] || fail "healthz"
[ "$(status "$BASE/readyz")" = 200 ] || fail "readyz"
curl -sf "$BASE/v1/benchmark" | grep -q '"questions"' || fail "benchmark"
curl -sf "$BASE/v1/leaderboard?limit=5" | grep -q '"entries"' || fail "leaderboard"

if [ -n "$KEY" ]; then
  NAME="smoke-$(date +%s)"
  IDEM="smoke-$RANDOM-$RANDOM"
  post() { curl -s -X POST "$BASE/v1/submissions" -H "authorization: Bearer $KEY" -H "content-type: application/json" -H "idempotency-key: $IDEM" -d "{\"systemName\":\"$NAME\",\"answers\":[]}"; }
  FIRST=$(post); SECOND=$(post)
  ID=$(printf '%s' "$FIRST" | sed -n 's/.*"id":"\([0-9a-f-]*\)".*/\1/p')
  [ -n "$ID" ] || fail "submit: $FIRST"
  printf '%s' "$SECOND" | grep -q "\"id\":\"$ID\"" || fail "idempotent retry created a different submission"
  [ "$(status "$BASE/v1/submissions/$ID")" = 200 ] || fail "submission detail"
fi
echo "smoke ok: $BASE"
