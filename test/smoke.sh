#!/bin/sh
# Rtps smoke test. Run against a running stack:
#
#   sh test/smoke.sh
#   BASE=http://127.0.0.1:8080 RTMP=rtmp://127.0.0.1:1935 sh test/smoke.sh
set -eu

BASE="${BASE:-http://127.0.0.1:8080}"
RTMP="${RTMP:-rtmp://127.0.0.1:1935}"
APP="${APP:-live}"
NAME="${NAME:-smoke}"
PUSH_SECONDS="${PUSH_SECONDS:-10}"

fail() { echo "smoke: FAIL: $*" >&2; exit 1; }
ok() { echo "smoke: ok: $*"; }
have() { command -v "$1" >/dev/null 2>&1; }

headers() {
    wget -q -O /dev/null --server-response "$1" 2>&1
}

code=$(wget -q -O /dev/null --server-response "$BASE/healthz" 2>&1 | awk '/HTTP\//{c=$2} END{print c}') || true
[ "$code" = "200" ] || fail "healthz returned $code"
ok "healthz 200"

body=$(wget -q -O - "$BASE/api/streams") || fail "api/streams unreachable"
printf '%s' "$body" | grep -q '"items"' || fail "api/streams did not return items"
ok "api/streams answered"

body=$(wget -q -O - "$BASE/api/rtps/status") || fail "api/rtps/status unreachable"
printf '%s' "$body" | grep -q '"items"' || fail "api/rtps/status did not return items"
ok "api/rtps/status answered"

body=$(wget -q -O - "$BASE/watch-config.json") || fail "watch-config.json unreachable"
printf '%s' "$body" | grep -q '"hls_variant"' || fail "watch-config.json missing hls_variant"
ok "watch-config.json answered"

watch_code=$(wget -q -O /dev/null --server-response "$BASE/watch" 2>&1 | awk '/HTTP\//{c=$2} END{print c}') || true
[ "$watch_code" = "200" ] || fail "watch returned $watch_code"
ok "watch 200"

h=$(headers "$BASE/")
printf '%s' "$h" | grep -qi '^  Content-Security-Policy:' || fail "missing CSP on /"
printf '%s' "$h" | grep -qi '^  X-Content-Type-Options: nosniff' || fail "missing nosniff on /"
ok "security headers on /"

h=$(headers "$BASE/watch")
printf '%s' "$h" | grep -qi '^  Content-Security-Policy:.*frame-ancestors \*' || fail "watch CSP missing frame-ancestors *"
ok "watch CSP allows embed"

if have curl; then
    curl -s -D - -o /dev/null -H 'Accept-Encoding: gzip' "$BASE/assets/app.css" | grep -qi '^content-encoding: gzip' || fail "app.css is not gzip encoded"
    ok "gzip enabled"
else
    h=$(wget -q -O /dev/null --server-response --header='Accept-Encoding: gzip' "$BASE/assets/app.css" 2>&1)
    printf '%s' "$h" | grep -qi '^  Content-Encoding: gzip' || fail "app.css is not gzip encoded"
    ok "gzip enabled"
fi

have ffmpeg || fail "ffmpeg not found"
playlist="$BASE/hls/$APP/$NAME/index.m3u8"
echo "smoke: publishing $NAME for ${PUSH_SECONDS}s"
ffmpeg -hide_banner -loglevel error \
    -re -f lavfi -i "testsrc=size=640x360:rate=25" \
    -f lavfi -i "sine=frequency=440" \
    -t "$PUSH_SECONDS" \
    -c:v libx264 -preset ultrafast -tune zerolatency -g 25 -c:a aac \
    -f flv "$RTMP/$APP/$NAME" &
push_pid=$!
trap 'kill "$push_pid" 2>/dev/null || true' EXIT

found=0
i=0
while [ "$i" -lt 20 ]; do
    if wget -q -O /dev/null "$playlist" 2>/dev/null; then found=1; break; fi
    sleep 1
    i=$((i + 1))
done
[ "$found" = "1" ] || fail "playlist $playlist did not appear within 20s"
ok "HLS playlist served"

echo "smoke: PASS"
