#!/bin/sh
# Rtps smoke test. Run inside the built image (or against a running stack):
#
#   sh test/smoke.sh                      # defaults to http://127.0.0.1:8080
#   BASE=http://127.0.0.1:8080 RTMP=rtmp://127.0.0.1:1935 sh test/smoke.sh
#
# It checks the health endpoint, the stream API, then publishes a short test
# pattern with ffmpeg and waits for an HLS playlist to appear. Exits non-zero on
# the first failure so it can gate a deploy.
set -eu

BASE="${BASE:-http://127.0.0.1:8080}"
RTMP="${RTMP:-rtmp://127.0.0.1:1935}"
APP="${APP:-live}"
NAME="${NAME:-smoke}"
PUSH_SECONDS="${PUSH_SECONDS:-10}"

fail() { echo "smoke: FAIL: $*" >&2; exit 1; }
ok() { echo "smoke: ok: $*"; }

have() { command -v "$1" >/dev/null 2>&1; }

# 1. health
code=$(wget -q -O /dev/null --server-response "$BASE/healthz" 2>&1 | awk '/HTTP\//{c=$2} END{print c}') || true
[ "$code" = "200" ] || fail "healthz returned $code"
ok "healthz 200"

# 2. stream API answers JSON
body=$(wget -q -O - "$BASE/api/streams") || fail "api/streams unreachable"
printf '%s' "$body" | grep -q '"items"' || fail "api/streams did not return items"
ok "api/streams answered"

# 3. publish, then look for the playlist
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
