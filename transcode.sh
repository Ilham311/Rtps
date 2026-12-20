#!/bin/sh
# Called by MediaMTX (runOnAvailable) when a stream becomes available.
# Transcodes the source stream into the profiles listed in TRANSCODE_PROFILES
# and publishes each rendition back to MediaMTX as <path>_<profile>.
set -eu

PATH_IN="${1:-}"
[ -n "$PATH_IN" ] || exit 0

# --- config file (same rules as start.sh) ----------------------------------
if [ -n "${RTPS_CONFIG:-}" ]; then
    CONF_FILE="$RTPS_CONFIG"
elif [ -d /data ] && [ -w /data ]; then
    CONF_FILE=/data/rtps.conf
else
    CONF_FILE=/etc/rtps/rtps.conf
fi

TRANSCODE_ENABLE="1"
TRANSCODE_PROFILES="720p:1280:720:2500,480p:854:480:1000,360p:640:360:600"
STREAM_KEY=""

if [ -f "$CONF_FILE" ]; then
    while IFS= read -r line || [ -n "$line" ]; do
        line=$(printf '%s' "$line" | sed 's/\r$//; s/^[[:space:]]*//; s/[[:space:]]*$//')
        case "$line" in ''|\#*) continue ;; esac
        case "$line" in *=*) ;; *) continue ;; esac
        key=$(printf '%s' "${line%%=*}" | sed 's/[[:space:]]*$//')
        val=$(printf '%s' "${line#*=}" | sed 's/^[[:space:]]*//')
        case "$val" in
            \"*\") val=${val#\"}; val=${val%\"} ;;
            \'*\') val=${val#\'}; val=${val%\'} ;;
        esac
        case "$key" in
            TRANSCODE_ENABLE) TRANSCODE_ENABLE="$val" ;;
            TRANSCODE_PROFILES) TRANSCODE_PROFILES="$val" ;;
            STREAM_KEY) STREAM_KEY="$val" ;;
        esac
    done < "$CONF_FILE"
fi

[ "$TRANSCODE_ENABLE" = "1" ] || exit 0
[ -n "$TRANSCODE_PROFILES" ] || exit 0

FFMPEG="${RTPS_FFMPEG_BIN:-ffmpeg}"
MEDIAMTX_BIN="${RTPS_MEDIAMTX_BIN:-/usr/local/bin/mediamtx}"
RTMP_INTERNAL_PORT="${RTPS_RTMP_INTERNAL_PORT:-19350}"
INPUT="rtmp://127.0.0.1:${RTMP_INTERNAL_PORT}/${PATH_IN}"
AUTH_QS=""
if [ -n "$STREAM_KEY" ]; then
    AUTH_QS="?user=publisher&pass=${STREAM_KEY}"
fi

# --- parse profiles --------------------------------------------------------
# Valid entries are written as "name w h kbps" lines to a temp file.
tmp="${TMPDIR:-/tmp}/rtps-transcode-$$.tmp"
: > "$tmp" || exit 1
trap 'rm -f "$tmp"' EXIT

count=0
for profile in $(printf '%s' "$TRANSCODE_PROFILES" | tr ',' ' '); do
    name=${profile%%:*}
    rest=${profile#*:}
    [ "$rest" != "$profile" ] || continue
    w=${rest%%:*}
    rest=${rest#*:}
    [ "$rest" != "$w" ] || continue
    h=${rest%%:*}
    kbps=${rest#*:}
    case "$name" in ''|*[!A-Za-z0-9-]*) continue ;; esac
    case "$w$h$kbps" in ''|*[!0-9]*) continue ;; esac
    printf '%s %s %s %s\n' "$name" "$w" "$h" "$kbps" >> "$tmp"
    count=$((count + 1))
done
[ "$count" -gt 0 ] || exit 0

# --- filter graph ----------------------------------------------------------
filter="[0:v]split=${count}"
i=0
while read -r name w h kbps; do
    filter="$filter[s$i]"
    i=$((i + 1))
done < "$tmp"
i=0
while read -r name w h kbps; do
    filter="$filter;[s$i]scale=${w}:${h}[v$i]"
    i=$((i + 1))
done < "$tmp"

# --- ffmpeg args -----------------------------------------------------------
set -- -hide_banner -loglevel warning -nostdin -rtmp_live live -i "$INPUT" \
    -filter_complex "$filter"

i=0
while read -r name w h kbps; do
    set -- "$@" \
        -map "[v$i]" -map 0:a? \
        -c:v libx264 -preset veryfast -tune zerolatency -profile:v main \
        -pix_fmt yuv420p -b:v "${kbps}k" -maxrate "${kbps}k" -bufsize "$((kbps * 2))k" \
        -g 60 -keyint_min 60 -sc_threshold 0 \
        -c:a aac -b:a 128k -ar 44100 -ac 2 \
        -f flv "rtmp://127.0.0.1:${RTMP_INTERNAL_PORT}/${PATH_IN}_${name}${AUTH_QS}"
    i=$((i + 1))
done < "$tmp"

echo "rtps transcode: $PATH_IN -> ${count} profile(s)" >&2
exec "$FFMPEG" "$@"
