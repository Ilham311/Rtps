#!/bin/sh
# Rtps entrypoint: generates MediaMTX and nginx config from /data/rtps.conf,
# then runs both processes in one container.
set -eu

die() {
    echo "rtps: $*" >&2
    exit 1
}

RTPS_LIB="${RTPS_LIB:-/usr/local/bin/rtps-lib.sh}"
[ -r "$RTPS_LIB" ] || RTPS_LIB="$(dirname "$0")/rtps-lib.sh"
[ -r "$RTPS_LIB" ] || die "library tidak ditemukan: $RTPS_LIB"
. "$RTPS_LIB"

# --- paths (overridable for local dry-run tests) ---------------------------
NGINX_CONF="${RTPS_NGINX_CONF:-/etc/nginx/nginx.conf}"
NGINX_HTML="${RTPS_HTML_DIR:-/usr/local/nginx/html}"
MEDIAMTX_CONF="${RTPS_MEDIAMTX_CONF:-/tmp/mediamtx.yml}"
CERT_DIR="${RTPS_CERT_DIR:-}"
NGINX_BIN="${RTPS_NGINX_BIN:-nginx}"
DRY_RUN="${DRY_RUN:-0}"
# Internal ports and paths can be overridden for local tests; defaults stay fixed in the container.
RTMP_INTERNAL_PORT="${RTPS_RTMP_INTERNAL_PORT:-19350}"
RTMPS_INTERNAL_PORT="${RTPS_RTMPS_INTERNAL_PORT:-19351}"
HLS_INTERNAL_PORT="${RTPS_HLS_INTERNAL_PORT:-8888}"
API_INTERNAL_PORT="${RTPS_API_INTERNAL_PORT:-9997}"
METRICS_INTERNAL_PORT="${RTPS_METRICS_INTERNAL_PORT:-9998}"
MEDIAMTX_BIN_PATH="${RTPS_MEDIAMTX_BIN:-/usr/local/bin/mediamtx}"
TRANSCODE_CMD="${RTPS_TRANSCODE_CMD:-/usr/local/bin/transcode.sh}"

# --- config file -----------------------------------------------------------
if [ -n "${RTPS_CONFIG:-}" ]; then
    CONF_FILE="$RTPS_CONFIG"
elif [ -d /data ] && [ -w /data ]; then
    CONF_FILE=/data/rtps.conf
elif mkdir -p /data 2>/dev/null && [ -w /data ]; then
    CONF_FILE=/data/rtps.conf
else
    CONF_FILE=/etc/rtps/rtps.conf
fi

if [ ! -f "$CONF_FILE" ]; then
    mkdir -p "$(dirname "$CONF_FILE")" 2>/dev/null || die "tidak bisa membuat direktori config untuk $CONF_FILE"
    cat > "$CONF_FILE" <<'EOF'
# Rtps configuration. The dashboard can edit this file under /config.
# RTMP_PORT empty means RAILWAY_TCP_APPLICATION_PORT, then 1935.

# --- general ---------------------------------------------------------------
APP=live
RTMP_PORT=
HLS_VARIANT=lowLatency
PUBLIC_RTMP_URL=

# --- security --------------------------------------------------------------
# Leave blank to generate a random stream key, dashboard user and password on
# first boot. Set to 0 to keep publishing and the dashboard open.
AUTO_SECRETS=1
STREAM_KEY=
DASHBOARD_USER=
DASHBOARD_PASS=

# --- TLS -------------------------------------------------------------------
RTMPS_ENABLE=1
RTMPS_CERT_DAYS=3650

# --- transcode key=value;... -----------------------------------------------
TRANSCODE_ENABLE=1
TRANSCODE_PROFILES=1080p:1920:1080:6000,720p:1280:720:2500,480p:854:480:1000,360p:640:360:600
TRANSCODE_PRESET=veryfast
TRANSCODE_TUNE=zerolatency
TRANSCODE_AUDIO_KBPS=128
TRANSCODE_GOP=60

# --- recording -------------------------------------------------------------
RECORD_ENABLE=0
RECORD_FORMAT=fmp4
RECORD_SEGMENT=1h
RECORD_DELETE_AFTER=
RECORD_PATH=/data/recordings

# --- HLS / read ------------------------------------------------------------
HLS_SEGMENT_DURATION=1s
HLS_SEGMENT_COUNT=7
# Minimum LL-HLS part duration. Smaller means lower latency, at a higher
# request rate; keep it at or below HLS_SEGMENT_DURATION.
HLS_PART_DURATION=200ms
# Upper bound on a buffered segment, a guard against RAM exhaustion.
HLS_SEGMENT_MAX_SIZE=50M
# Leave empty to keep segments in RAM. Set to an absolute directory (ideally on
# the /data volume) to offload them to disk.
HLS_DIRECTORY=
HLS_ALWAYS_REMUX=1
PATH_MAX_READERS=0
READ_TIMEOUT=10s
WRITE_QUEUE_SIZE=512

# --- relay hooks ------------------------------------------------------------
# Each hook is a command string. MediaMTX runs it with these variables set:
# MTX_PATH, MTX_QUERY, MTX_SOURCE_TYPE, MTX_SOURCE_ID. Example:
# HOOK_ONLINE=curl -s "http://example.com/hook?event=online&path=$MTX_PATH"
HOOK_ONLINE=
HOOK_UNAVAILABLE=
HOOK_READ=
HOOK_UNREAD=

# --- network hardening -----------------------------------------------------
HLS_ALLOW_ORIGINS=*
METRICS_ENABLE=1
EOF
    echo "rtps: template config ditulis ke $CONF_FILE" >&2
fi

# --- defaults --------------------------------------------------------------
CFG_RTMP_PORT=""
APP="live"
TRANSCODE_ENABLE="1"
TRANSCODE_PROFILES="1080p:1920:1080:6000,720p:1280:720:2500,480p:854:480:1000,360p:640:360:600"
TRANSCODE_PRESET="veryfast"
TRANSCODE_TUNE="zerolatency"
TRANSCODE_AUDIO_KBPS="128"
TRANSCODE_GOP="60"
RTMPS_ENABLE="1"
RTMPS_CERT_DAYS="3650"
HLS_VARIANT="lowLatency"
HLS_SEGMENT_DURATION="1s"
HLS_SEGMENT_COUNT="7"
HLS_PART_DURATION="200ms"
HLS_SEGMENT_MAX_SIZE="50M"
HLS_DIRECTORY=""
HLS_ALWAYS_REMUX="1"
HLS_ALLOW_ORIGINS="*"
RECORD_ENABLE="0"
RECORD_FORMAT="fmp4"
RECORD_SEGMENT="1h"
RECORD_DELETE_AFTER=""
RECORD_PATH="/data/recordings"
PATH_MAX_READERS="0"
READ_TIMEOUT="10s"
WRITE_QUEUE_SIZE="512"
HOOK_ONLINE=""
HOOK_UNAVAILABLE=""
HOOK_READ=""
HOOK_UNREAD=""
METRICS_ENABLE="1"
STREAM_KEY=""
DASHBOARD_USER=""
DASHBOARD_PASS=""
PUBLIC_RTMP_URL=""
AUTO_SECRETS="1"

while IFS= read -r line || [ -n "$line" ]; do
    line=$(printf '%s' "$line" | sed 's/\r$//; s/^[[:space:]]*//; s/[[:space:]]*$//')
    case "$line" in ''|\#*) continue ;; esac
    case "$line" in *=*) ;; *) die "baris config tidak valid: $line" ;; esac
    key=$(printf '%s' "${line%%=*}" | sed 's/[[:space:]]*$//')
    val=$(printf '%s' "${line#*=}" | sed 's/^[[:space:]]*//')
    case "$val" in
        \"*\") val=${val#\"}; val=${val%\"} ;;
        \'*\') val=${val#\'}; val=${val%\'} ;;
    esac
    case "$key" in
        RTMP_PORT) CFG_RTMP_PORT="$val" ;;
        APP) APP="$val" ;;
        TRANSCODE_ENABLE) TRANSCODE_ENABLE="$val" ;;
        TRANSCODE_PROFILES) TRANSCODE_PROFILES="$val" ;;
        TRANSCODE_PRESET) TRANSCODE_PRESET="$val" ;;
        TRANSCODE_TUNE) TRANSCODE_TUNE="$val" ;;
        TRANSCODE_AUDIO_KBPS) TRANSCODE_AUDIO_KBPS="$val" ;;
        TRANSCODE_GOP) TRANSCODE_GOP="$val" ;;
        RTMPS_ENABLE) RTMPS_ENABLE="$val" ;;
        RTMPS_CERT_DAYS) RTMPS_CERT_DAYS="$val" ;;
        HLS_VARIANT) HLS_VARIANT="$val" ;;
        HLS_SEGMENT_DURATION) HLS_SEGMENT_DURATION="$val" ;;
        HLS_SEGMENT_COUNT) HLS_SEGMENT_COUNT="$val" ;;
        HLS_PART_DURATION) HLS_PART_DURATION="$val" ;;
        HLS_SEGMENT_MAX_SIZE) HLS_SEGMENT_MAX_SIZE="$val" ;;
        HLS_DIRECTORY) HLS_DIRECTORY="$val" ;;
        HLS_ALWAYS_REMUX) HLS_ALWAYS_REMUX="$val" ;;
        HLS_ALLOW_ORIGINS) HLS_ALLOW_ORIGINS="$val" ;;
        RECORD_ENABLE) RECORD_ENABLE="$val" ;;
        RECORD_FORMAT) RECORD_FORMAT="$val" ;;
        RECORD_SEGMENT) RECORD_SEGMENT="$val" ;;
        RECORD_DELETE_AFTER) RECORD_DELETE_AFTER="$val" ;;
        RECORD_PATH) RECORD_PATH="$val" ;;
        PATH_MAX_READERS) PATH_MAX_READERS="$val" ;;
        READ_TIMEOUT) READ_TIMEOUT="$val" ;;
        WRITE_QUEUE_SIZE) WRITE_QUEUE_SIZE="$val" ;;
        HOOK_ONLINE) HOOK_ONLINE="$val" ;;
        HOOK_UNAVAILABLE) HOOK_UNAVAILABLE="$val" ;;
        HOOK_READ) HOOK_READ="$val" ;;
        HOOK_UNREAD) HOOK_UNREAD="$val" ;;
        METRICS_ENABLE) METRICS_ENABLE="$val" ;;
        STREAM_KEY) STREAM_KEY="$val" ;;
        DASHBOARD_USER) DASHBOARD_USER="$val" ;;
        DASHBOARD_PASS) DASHBOARD_PASS="$val" ;;
        PUBLIC_RTMP_URL) PUBLIC_RTMP_URL="$val" ;;
        AUTO_SECRETS) AUTO_SECRETS="$val" ;;
        *) die "key config tidak dikenal: $key" ;;
    esac
done < "$CONF_FILE"

# --- auto secrets ----------------------------------------------------------
# On first boot generate a random stream key, dashboard user and password so
# the deploy is safe without editing the config by hand. Values already set
# in the file are never changed. Disable with AUTO_SECRETS=0.
is_flag "$AUTO_SECRETS" || die "AUTO_SECRETS harus 0 atau 1"
conf_set() {
    key="$1"
    val="$2"
    tmp="$CONF_FILE.tmp"
    if grep -q "^$key=" "$CONF_FILE"; then
        awk -v k="$key" -v v="$val" 'index($0, k "=") == 1 { print k "=" v; next } { print }' "$CONF_FILE" > "$tmp"
    else
        cp "$CONF_FILE" "$tmp"
        printf '%s=%s\n' "$key" "$val" >> "$tmp"
    fi
    mv "$tmp" "$CONF_FILE"
}
rand_secret() {
    n="$1"
    openssl rand -base64 64 | tr -dc 'A-Za-z0-9_-' | cut -c1-"$n"
}
if [ "$AUTO_SECRETS" = "1" ]; then
    generated=""
    if [ -z "$STREAM_KEY" ]; then
        STREAM_KEY=$(rand_secret 32)
        conf_set STREAM_KEY "$STREAM_KEY"
        generated="$generated stream_key=$STREAM_KEY"
    fi
    if [ -z "$DASHBOARD_USER" ] && [ -z "$DASHBOARD_PASS" ]; then
        DASHBOARD_USER="admin"
        DASHBOARD_PASS=$(rand_secret 24)
        conf_set DASHBOARD_USER "$DASHBOARD_USER"
        conf_set DASHBOARD_PASS "$DASHBOARD_PASS"
        generated="$generated dashboard_user=$DASHBOARD_USER dashboard_pass=$DASHBOARD_PASS"
    fi
    if [ -n "$generated" ]; then
        echo "rtps: secret dibuat (disimpan di $CONF_FILE):$generated" >&2
    fi
fi

# --- validate --------------------------------------------------------------
[ -z "$CFG_RTMP_PORT" ] || is_port "$CFG_RTMP_PORT" || die "RTMP_PORT tidak valid: $CFG_RTMP_PORT"
is_name "$APP" || die "APP tidak valid: $APP"
is_flag "$TRANSCODE_ENABLE" || die "TRANSCODE_ENABLE harus 0 atau 1"
is_flag "$RTMPS_ENABLE" || die "RTMPS_ENABLE harus 0 atau 1"
is_flag "$HLS_ALWAYS_REMUX" || die "HLS_ALWAYS_REMUX harus 0 atau 1"
is_flag "$RECORD_ENABLE" || die "RECORD_ENABLE harus 0 atau 1"
is_flag "$METRICS_ENABLE" || die "METRICS_ENABLE harus 0 atau 1"
printf '%s' "$RTMPS_CERT_DAYS" | grep -Eq '^[0-9]{1,5}$' || die "RTMPS_CERT_DAYS tidak valid"
case "$HLS_VARIANT" in mpegts|fmp4|lowLatency) ;; *) die "HLS_VARIANT harus mpegts, fmp4, atau lowLatency" ;; esac
is_dur "$HLS_SEGMENT_DURATION" || die "HLS_SEGMENT_DURATION tidak valid (contoh 1s)"
printf '%s' "$HLS_SEGMENT_COUNT" | grep -Eq '^[0-9]{1,3}$' || die "HLS_SEGMENT_COUNT tidak valid"
is_dur "$HLS_PART_DURATION" || die "HLS_PART_DURATION tidak valid (contoh 200ms)"
part_ms=$(dur_ms "$HLS_PART_DURATION")
seg_ms=$(dur_ms "$HLS_SEGMENT_DURATION")
if [ -n "$part_ms" ] && [ -n "$seg_ms" ] && [ "$part_ms" -gt "$seg_ms" ]; then
    echo "rtps: peringatan, HLS_PART_DURATION lebih besar dari HLS_SEGMENT_DURATION" >&2
fi
printf '%s' "$HLS_SEGMENT_MAX_SIZE" | grep -Eq '^[0-9]{1,5}[KMGT]?$' || die "HLS_SEGMENT_MAX_SIZE tidak valid (contoh 50M)"
case "$HLS_DIRECTORY" in
    '') ;;
    /*) ;;
    *) die "HLS_DIRECTORY harus path absolut atau kosong" ;;
esac
printf '%s' "$PATH_MAX_READERS" | grep -Eq '^[0-9]{1,6}$' || die "PATH_MAX_READERS tidak valid"
is_dur "$READ_TIMEOUT" || die "READ_TIMEOUT tidak valid (contoh 10s)"
printf '%s' "$WRITE_QUEUE_SIZE" | grep -Eq '^[0-9]{1,6}$' || die "WRITE_QUEUE_SIZE tidak valid"
case "$RECORD_FORMAT" in fmp4|mpegts) ;; *) die "RECORD_FORMAT harus fmp4 atau mpegts" ;; esac
is_dur "$RECORD_SEGMENT" || die "RECORD_SEGMENT tidak valid (contoh 1h)"
is_dur "$RECORD_DELETE_AFTER" || die "RECORD_DELETE_AFTER tidak valid (0s untuk menonaktifkan, kosongkan untuk tidak menghapus)"
case "$RECORD_PATH" in /*) ;; *) die "RECORD_PATH harus path absolut" ;; esac
# Keep recordings on the /data volume when it is writable; otherwise fall back
# to /tmp so RECORD_ENABLE=1 still works in a deploy without a volume.
if [ "$RECORD_ENABLE" = "1" ] && [ "$RECORD_PATH" = "/data/recordings" ]; then
    if ! mkdir -p "$RECORD_PATH" 2>/dev/null || [ ! -w "$RECORD_PATH" ]; then
        RECORD_PATH="/tmp/recordings"
    fi
fi
printf '%s' "$HLS_ALLOW_ORIGINS" | grep -Eq '^(\*|[A-Za-z0-9*._:/-]+(,[A-Za-z0-9*._:/-]+)*)$' || die "HLS_ALLOW_ORIGINS tidak valid"
if [ -n "$STREAM_KEY" ]; then
    printf '%s' "$STREAM_KEY" | grep -Eq '^[A-Za-z0-9_-]{4,64}$' || die "STREAM_KEY harus 4-64 karakter [A-Za-z0-9_-]"
fi
if [ -n "$DASHBOARD_USER" ] || [ -n "$DASHBOARD_PASS" ]; then
    [ -n "$DASHBOARD_USER" ] && [ -n "$DASHBOARD_PASS" ] || die "DASHBOARD_USER dan DASHBOARD_PASS harus diisi bersamaan"
    printf '%s' "$DASHBOARD_USER" | grep -Eq '^[A-Za-z0-9_.-]{1,32}$' || die "DASHBOARD_USER tidak valid"
    printf '%s' "$DASHBOARD_PASS" | grep -Eq '^[A-Za-z0-9_.!@#%^&*+=:-]{1,128}$' || die "DASHBOARD_PASS tidak valid"
fi
if [ -n "$PUBLIC_RTMP_URL" ]; then
    printf '%s' "$PUBLIC_RTMP_URL" | grep -Eq '^(rtmps?)://[A-Za-z0-9._-]+(:[0-9]{1,5})?/?$' || die "PUBLIC_RTMP_URL tidak valid"
fi
case "$TRANSCODE_PRESET" in ultrafast|superfast|veryfast|faster|fast|medium|slow|slower|veryslow) ;; *) die "TRANSCODE_PRESET tidak valid" ;; esac
case "$TRANSCODE_TUNE" in zerolatency|film|animation|grain|stillimage|fastdecode|none) ;; *) die "TRANSCODE_TUNE tidak valid" ;; esac
is_uint_range "$TRANSCODE_AUDIO_KBPS" 2 4 || die "TRANSCODE_AUDIO_KBPS tidak valid"
is_uint_range "$TRANSCODE_GOP" 1 4 || die "TRANSCODE_GOP tidak valid"
if [ "$TRANSCODE_ENABLE" = "1" ]; then
    printf '%s' "$TRANSCODE_PROFILES" | grep -Eq '^[A-Za-z0-9-]+:[0-9]{2,5}:[0-9]{2,5}:[0-9]{2,6}(,[A-Za-z0-9-]+:[0-9]{2,5}:[0-9]{2,5}:[0-9]{2,6}){0,4}$' \
        || die "TRANSCODE_PROFILES tidak valid (contoh: 720p:1280:720:2500,360p:640:360:600)"
fi

# --- effective ports -------------------------------------------------------
PORT="${PORT:-8080}"
is_port "$PORT" || die "PORT tidak valid: $PORT"

if [ -n "$CFG_RTMP_PORT" ]; then
    RTMP_PORT="$CFG_RTMP_PORT"
elif [ -n "${RAILWAY_TCP_APPLICATION_PORT:-}" ]; then
    RTMP_PORT="$RAILWAY_TCP_APPLICATION_PORT"
else
    RTMP_PORT=1935
fi
is_port "$RTMP_PORT" || die "port RTMP tidak valid: $RTMP_PORT"

# Railway sets PORT to the TCP-proxy app port when that is the only exposed
# port, which then collides with the RTMP listener. The HTTP domain reaches the
# container on 8080 regardless of PORT, so fall back to 8080 on a collision.
if [ "$PORT" = "$RTMP_PORT" ]; then
    echo "rtps: PORT=$PORT sama dengan RTMP_PORT, HTTP pindah ke 8080" >&2
    PORT=8080
fi
# Drift guard: the file wins over the Railway proxy port. If both are set and
# differ, ingestion will land on a different port than the TCP proxy forwards,
# so say so instead of failing silently.
if [ -n "$CFG_RTMP_PORT" ] && [ -n "${RAILWAY_TCP_APPLICATION_PORT:-}" ] \
        && [ "$CFG_RTMP_PORT" != "$RAILWAY_TCP_APPLICATION_PORT" ]; then
    echo "rtps: peringatan, RTMP_PORT=$CFG_RTMP_PORT di config mengalahkan RAILWAY_TCP_APPLICATION_PORT=$RAILWAY_TCP_APPLICATION_PORT" >&2
fi

# --- public URLs -----------------------------------------------------------
rtmp_url=""
rtmps_url=""
if [ -n "$PUBLIC_RTMP_URL" ]; then
    url="${PUBLIC_RTMP_URL%/}"
    case "$url" in
        rtmp://*) rtmp_url="$url"; rtmps_url="rtmps://${url#rtmp://}" ;;
        rtmps://*) rtmps_url="$url"; rtmp_url="rtmp://${url#rtmps://}" ;;
    esac
elif [ -n "${RAILWAY_TCP_PROXY_DOMAIN:-}" ] && [ -n "${RAILWAY_TCP_PROXY_PORT:-}" ]; then
    rtmp_url="rtmp://${RAILWAY_TCP_PROXY_DOMAIN}:${RAILWAY_TCP_PROXY_PORT}"
    rtmps_url="rtmps://${RAILWAY_TCP_PROXY_DOMAIN}:${RAILWAY_TCP_PROXY_PORT}"
fi
if [ "$RTMPS_ENABLE" != "1" ]; then
    rtmps_url=""
fi

# --- auth ------------------------------------------------------------------
# The login page writes a session cookie; nginx asks njs on every protected
# request. nginx workers run as the nginx user on Alpine, so the config the
# njs handler loads must be group readable, and the config directory and file
# must be group writable so the config editor can save atomically. Try
# root:nginx, fall back to world-readable when the group is absent.
worker_readable() {
    if getent group nginx >/dev/null 2>&1; then
        chgrp nginx "$1" 2>/dev/null || true
        chmod 640 "$1" 2>/dev/null || true
    else
        chmod 644 "$1" 2>/dev/null || true
    fi
}
worker_writable() {
    if getent group nginx >/dev/null 2>&1; then
        chgrp nginx "$1" 2>/dev/null || true
        chmod 660 "$1" 2>/dev/null || true
        chgrp nginx "$2" 2>/dev/null || true
        chmod 775 "$2" 2>/dev/null || true
    else
        chmod 666 "$1" 2>/dev/null || true
        chmod 777 "$2" 2>/dev/null || true
    fi
}
AUTH_ENABLED=0
if [ -n "$DASHBOARD_USER" ]; then
    AUTH_ENABLED=1
fi
worker_readable "$CONF_FILE"
worker_writable "$CONF_FILE" "$(dirname "$CONF_FILE")"

# --- certificates ----------------------------------------------------------
if [ -z "$CERT_DIR" ]; then
    if mkdir -p /data/certs 2>/dev/null && [ -w /data/certs ]; then
        CERT_DIR=/data/certs
    else
        CERT_DIR=/tmp/certs
        mkdir -p "$CERT_DIR"
    fi
fi
if [ "$RTMPS_ENABLE" = "1" ]; then
    mkdir -p "$CERT_DIR" 2>/dev/null || die "tidak bisa membuat direktori cert $CERT_DIR"
    if [ ! -s "$CERT_DIR/rtmps.crt" ] || [ ! -s "$CERT_DIR/rtmps.key" ]; then
        san="DNS:localhost,IP:127.0.0.1"
        if [ -n "${RAILWAY_TCP_PROXY_DOMAIN:-}" ] && printf '%s' "$RAILWAY_TCP_PROXY_DOMAIN" | grep -Eq '^[A-Za-z0-9.-]+$'; then
            san="$san,DNS:$RAILWAY_TCP_PROXY_DOMAIN"
        fi
        if [ -n "${RAILWAY_PUBLIC_DOMAIN:-}" ] && printf '%s' "$RAILWAY_PUBLIC_DOMAIN" | grep -Eq '^[A-Za-z0-9.-]+$'; then
            san="$san,DNS:$RAILWAY_PUBLIC_DOMAIN"
        fi
        openssl req -x509 -newkey rsa:2048 -nodes -sha256 \
            -days "$RTMPS_CERT_DAYS" \
            -keyout "$CERT_DIR/rtmps.key" -out "$CERT_DIR/rtmps.crt" \
            -subj "/CN=rtps" -addext "subjectAltName=$san" >/dev/null 2>&1
        if [ ! -s "$CERT_DIR/rtmps.crt" ] || [ ! -s "$CERT_DIR/rtmps.key" ]; then
            echo "rtps: peringatan, gagal membuat sertifikat RTMPS; RTMPS dinonaktifkan" >&2
            RTMPS_ENABLE=0
            rtmps_url=""
            rm -f "$CERT_DIR/rtmps.crt" "$CERT_DIR/rtmps.key"
        else
            chmod 600 "$CERT_DIR/rtmps.key"
            echo "rtps: sertifikat RTMPS dibuat di $CERT_DIR" >&2
        fi
    fi
fi

# --- MediaMTX config -------------------------------------------------------
# yaml_value prints a double-quoted YAML scalar, safe against quotes and
# backslashes in user-provided hook strings.
yaml_value() {
    escaped=$(printf '%s' "$1" | sed 's/\\/\\\\/g; s/"/\\"/g')
    printf '"%s"' "$escaped"
}
hook_line() {
    # $1 yaml key, $2 hook command. MediaMTX takes one command string per hook.
    [ -n "$2" ] || return 0
    cmd=$2
    printf '  %s: %s\n' "$1" "$(yaml_value "$cmd")"
}

mkdir -p "$(dirname "$MEDIAMTX_CONF")"
{
    cat <<'EOF'
logLevel: info
logDestinations: [stdout]
api: true
apiAddress: 127.0.0.1:__API_PORT__
logStructured: false
EOF
    if [ "$METRICS_ENABLE" = "1" ]; then
        printf 'metrics: true\nmetricsAddress: 127.0.0.1:__METRICS_PORT__\n'
    else
        printf 'metrics: false\n'
    fi
    cat <<'EOF'
pprof: false
playback: false
rtsp: false
rtmp: true
rtmpAddress: 127.0.0.1:__RTMP_IN__
hls: true
hlsAddress: 127.0.0.1:__HLS_PORT__
hlsMuxerCloseAfter: 60s
webrtc: false
srt: false
moq: false
EOF
    printf 'readTimeout: %s\n' "$READ_TIMEOUT"
    printf 'writeQueueSize: %s\n' "$WRITE_QUEUE_SIZE"
    if [ "$RTMPS_ENABLE" = "1" ]; then
        printf 'rtmpEncryption: "optional"\n'
    else
        printf 'rtmpEncryption: "no"\n'
    fi
    printf 'hlsVariant: %s\n' "$HLS_VARIANT"
    printf 'hlsSegmentDuration: %s\n' "$HLS_SEGMENT_DURATION"
    printf 'hlsSegmentCount: %s\n' "$HLS_SEGMENT_COUNT"
    printf 'hlsPartDuration: %s\n' "$HLS_PART_DURATION"
    printf 'hlsSegmentMaxSize: %s\n' "$HLS_SEGMENT_MAX_SIZE"
    if [ -n "$HLS_DIRECTORY" ]; then
        [ "$DRY_RUN" = "1" ] || mkdir -p "$HLS_DIRECTORY" 2>/dev/null || true
        printf 'hlsDirectory: %s\n' "$HLS_DIRECTORY"
    fi
    printf 'hlsTrustedProxies: []\n'
    if [ "$HLS_ALWAYS_REMUX" = "1" ]; then
        printf 'hlsAlwaysRemux: true\n'
    else
        printf 'hlsAlwaysRemux: false\n'
    fi
    printf 'hlsAllowOrigins: [%s]\n' "$(printf '%s' "$HLS_ALLOW_ORIGINS" | sed 's/\([^,]*\)/"\1"/g')"
    if [ "$RTMPS_ENABLE" = "1" ]; then
        printf 'rtmpsAddress: 127.0.0.1:%s\n' "$RTMPS_INTERNAL_PORT"
        printf 'rtmpServerKey: %s\n' "$CERT_DIR/rtmps.key"
        printf 'rtmpServerCert: %s\n' "$CERT_DIR/rtmps.crt"
    fi
    echo "authMethod: internal"
    echo "authInternalUsers:"
    if [ -n "$STREAM_KEY" ]; then
        keyhash=$(printf '%s' "$STREAM_KEY" | openssl dgst -sha256 -binary | openssl base64 | tr -d '\n')
        printf '  - user: publisher\n'
        printf '    pass: "sha256:%s"\n' "$keyhash"
        printf '    permissions:\n      - action: publish\n'
    fi
    if [ -z "$STREAM_KEY" ]; then
        printf '  - user: any\n    pass:\n    permissions:\n      - action: publish\n      - action: read\n      - action: playback\n'
    else
        printf '  - user: any\n    pass:\n    permissions:\n      - action: read\n      - action: playback\n'
    fi
    if [ "$METRICS_ENABLE" = "1" ]; then
        printf '  - user: any\n    pass:\n    ips: ["127.0.0.1", "::1"]\n    permissions:\n      - action: api\n      - action: metrics\n'
    else
        printf '  - user: any\n    pass:\n    ips: ["127.0.0.1", "::1"]\n    permissions:\n      - action: api\n'
    fi
    cat <<'EOF'
pathDefaults:
  source: publisher
EOF
    if [ "$RECORD_ENABLE" = "1" ]; then
        printf '  record: true\n'
        printf '  recordFormat: %s\n' "$RECORD_FORMAT"
        printf '  recordPath: %s\n' "$RECORD_PATH/%path/%Y-%m-%d_%H-%M-%S-%f_%z"
        printf '  recordSegmentDuration: %s\n' "$RECORD_SEGMENT"
        printf '  recordDeleteAfter: %s\n' "$RECORD_DELETE_AFTER"
    else
        printf '  record: false\n'
    fi
    printf '  maxReaders: %s\n' "$PATH_MAX_READERS"
    hook_line runOnOnline "$HOOK_ONLINE"
    hook_line runOnOffline "$HOOK_UNAVAILABLE"
    hook_line runOnRead "$HOOK_READ"
    hook_line runOnUnread "$HOOK_UNREAD"
    cat <<'EOF'
paths:
EOF
    printf '  "~^%s/([A-Za-z0-9-]+)$":\n' "$APP"
    if [ "$TRANSCODE_ENABLE" = "1" ]; then
        printf '    runOnAvailable: %s $MTX_PATH\n' "$TRANSCODE_CMD"
    else
        printf '    runOnAvailable:\n'
    fi
    printf '  all_others:\n'
} | sed "s/__API_PORT__/$API_INTERNAL_PORT/; s/__RTMP_IN__/$RTMP_INTERNAL_PORT/; s/__HLS_PORT__/$HLS_INTERNAL_PORT/; s/__METRICS_PORT__/$METRICS_INTERNAL_PORT/" > "$MEDIAMTX_CONF"

# --- nginx config ----------------------------------------------------------
mkdir -p "$(dirname "$NGINX_CONF")" "$NGINX_HTML"

# sed_value escapes a string for use as the *replacement* half of a sed
# s|...|...| command: backslash, the delimiter, and & (which sed expands to
# the matched text). CONF_FILE comes from RTPS_CONFIG and may contain any of
# these, so it must never be interpolated raw.
sed_value() {
    printf '%s' "$1" | sed 's/[\\|&]/\\&/g'
}

# The recordings browser only has a directory to list when recording is on.
# Strip double quotes: the value goes into a quoted nginx string. When off, use
# a path that never matches so the internal alias cannot fall back to root.
RECORD_DIR_FOR_NJS="/nonexistent-rtps-recordings"
if [ "$RECORD_ENABLE" = "1" ]; then
    RECORD_DIR_FOR_NJS=$(printf '%s' "$RECORD_PATH" | tr -d '"')
fi

auth_lines=""
if [ "$AUTH_ENABLED" = "1" ]; then
    auth_lines='auth_request /_rtps_auth; error_page 401 = @auth_required;'
fi

NGINX_DIR=$(dirname "$NGINX_CONF")
SECURITY_CONF="$NGINX_DIR/rtps-security.conf"
WATCH_SECURITY_CONF="$NGINX_DIR/rtps-watch-security.conf"
cat > "$SECURITY_CONF" <<'EOF'
add_header X-Content-Type-Options "nosniff" always;
add_header Referrer-Policy "same-origin" always;
add_header X-Frame-Options "DENY" always;
add_header Permissions-Policy "camera=(), microphone=(), geolocation=(), payment=()" always;
add_header Content-Security-Policy "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; worker-src 'self' blob:; media-src 'self' blob:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'" always;
add_header Strict-Transport-Security "max-age=15552000" always;
EOF
cat > "$WATCH_SECURITY_CONF" <<'EOF'
add_header X-Content-Type-Options "nosniff" always;
add_header Referrer-Policy "strict-origin-when-cross-origin" always;
add_header Permissions-Policy "camera=(), microphone=(), geolocation=(), payment=()" always;
add_header Content-Security-Policy "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; worker-src 'self' blob:; media-src 'self' blob:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors *" always;
add_header Strict-Transport-Security "max-age=15552000" always;
EOF
if [ "$DRY_RUN" != "1" ]; then
    chmod 644 "$SECURITY_CONF" "$WATCH_SECURITY_CONF" 2>/dev/null || true
fi

if [ "$RTMPS_ENABLE" = "1" ]; then
    stream_block=$(cat <<'EOF'
stream {
    map $ssl_preread_protocol $rtmp_backend {
        ""      127.0.0.1:__RTMP_IN__;
        default 127.0.0.1:__RTMPS_IN__;
    }
    server {
        listen __RTMP_PORT__;
        ssl_preread on;
        proxy_pass $rtmp_backend;
        proxy_timeout 10m;
    }
}
EOF
)
else
    stream_block=$(cat <<'EOF'
stream {
    server {
        listen __RTMP_PORT__;
        proxy_pass 127.0.0.1:__RTMP_IN__;
        proxy_timeout 10m;
    }
}
EOF
)
fi
stream_block=$(printf '%s\n' "$stream_block" | sed "s/__RTMP_PORT__/$RTMP_PORT/; s/__RTMP_IN__/$RTMP_INTERNAL_PORT/; s/__RTMPS_IN__/$RTMPS_INTERNAL_PORT/")

{
    cat <<'EOF'
load_module /usr/lib/nginx/modules/ngx_stream_module.so;
load_module /usr/lib/nginx/modules/ngx_http_js_module.so;
worker_processes 1;
error_log /dev/stderr notice;
pid /tmp/nginx.pid;
events {
    worker_connections 1024;
}
EOF
    printf '%s\n' "$stream_block"
    cat <<'EOF'
http {
    include /etc/nginx/mime.types;
    default_type application/octet-stream;
    js_import rtps from __HTML__/rtps-config.js;
    js_shared_dict_zone zone=rtps:4m timeout=1d type=string evict;
    js_shared_dict_zone zone=rtps_auth:256k timeout=1d type=string;
    js_var $rtps_api http://127.0.0.1:__API_PORT__;
    js_var $rtps_conf_file __CONF_FILE__;
    js_var $rtps_auth_enabled __AUTH_FLAG__;
    access_log /dev/stdout;
    server_tokens off;
    gzip on;
    gzip_vary on;
    gzip_comp_level 5;
    gzip_min_length 512;
    gzip_proxied any;
    gzip_types text/plain text/css text/javascript application/javascript application/json application/xml image/svg+xml;
    client_body_temp_path /tmp/client_temp;
    proxy_temp_path /tmp/proxy_temp;
    fastcgi_temp_path /tmp/fastcgi_temp;
    uwsgi_temp_path /tmp/uwsgi_temp;
    scgi_temp_path /tmp/scgi_temp;

    server {
        listen __PORT__;
        server_name _;
        root __HTML__;
        index index.html;
        include __SECURITY_CONF__;

        # Readiness, not just liveness: proxy MediaMTX /v3/info so the check
        # fails (503) while the engine is still booting or has died, instead of
        # reporting "ok" for a container that serves nothing.
        location = /healthz {
            access_log off;
            default_type text/plain;
            proxy_pass http://127.0.0.1:__API_PORT__/v3/info;
            proxy_set_header Host $host;
            proxy_connect_timeout 1s;
            proxy_read_timeout 2s;
            proxy_intercept_errors on;
            error_page 400 404 500 502 503 504 = /healthz-down;
        }

        location = /healthz-down {
            internal;
            default_type text/plain;
            return 503 "not ready\n";
        }

        location = /watch {
            try_files /watch.html =404;
            include __WATCH_SECURITY_CONF__;
            add_header Cache-Control "no-store" always;
        }

        location = /login {
            try_files /login.html =404;
            include __SECURITY_CONF__;
            add_header Cache-Control "no-store" always;
        }

        location = /_rtps_auth {
            internal;
            limit_except GET { deny all; }
            js_content rtps.authCheck;
        }

        location @auth_required {
            include __SECURITY_CONF__;
            add_header Cache-Control "no-store" always;
            absolute_redirect off;
            default_type application/json;
            if ($request_uri ~ ^/api/) {
                return 401 '{"error":"unauthenticated"}';
            }
            return 302 /login?next=$uri;
        }

        location = /api/rtps/session {
            limit_except GET { deny all; }
            js_content rtps.sessionInfo;
        }

        location = /api/rtps/login {
            limit_except POST { deny all; }
            js_content rtps.login;
        }

        location = /api/rtps/logout {
            limit_except POST { deny all; }
            js_content rtps.logout;
        }

        location = /config {
            __AUTH__
            include __SECURITY_CONF__;
            add_header Cache-Control "no-store" always;
            try_files /config.html =404;
        }


        location = /api/rtps/config {
            __AUTH__
            limit_except GET PUT { deny all; }
            js_content rtps.handler;
        }

        location = /api/rtps/rotate-key {
            __AUTH__
            limit_except POST { deny all; }
            js_content rtps.rotateKey;
        }

        location = /api/rtps/recordings {
            __AUTH__
            limit_except GET { deny all; }
            set $rtps_record_dir "__RECORD_DIR__";
            js_content rtps.recordings;
        }

        location = /api/rtps/recordings/file {
            __AUTH__
            limit_except GET { deny all; }
            set $rtps_record_dir "__RECORD_DIR__";
            js_content rtps.recordFile;
        }

        location = /api/rtps/recordings/delete {
            __AUTH__
            limit_except POST { deny all; }
            set $rtps_record_dir "__RECORD_DIR__";
            js_content rtps.recordDelete;
        }

        location /_rtps_recordings/ {
            internal;
            alias __RECORD_DIR__/;
            include __SECURITY_CONF__;
            add_header Cache-Control "private, no-store" always;
        }

        location = /api/rtps/playback {
            limit_except GET { deny all; }
            js_content rtps.publicPlayback;
        }

        location = /api/rtps/playback/set {
            __AUTH__
            limit_except POST { deny all; }
            js_content rtps.playbackSet;
        }

        location = /api/rtps/telemetry {
            __AUTH__
            limit_except GET { deny all; }
            js_content rtps.telemetryDetail;
        }

        location = /api/rtps/status {
            limit_except GET { deny all; }
            js_content rtps.publicStatus;
        }

        location = /_rtps_poll {
            internal;
            js_periodic rtps.poll interval=1s;
        }

        location /assets/ {
            include __SECURITY_CONF__;
            add_header Cache-Control "no-cache";
            try_files $uri =404;
        }

        # The njs handler is imported above and executed by js_content. It lives
        # in the docroot, so deny the direct path before the catch-all serves it.
        location = /rtps-config.js {
            return 404;
        }

        location /vendor/ {
            include __SECURITY_CONF__;
            add_header Cache-Control "public, max-age=86400";
            try_files $uri =404;
        }

        location = /_rtps_playback_check {
            internal;
            limit_except GET { deny all; }
            js_content rtps.playbackCheck;
        }

        location /hls/ {
            limit_except GET { deny all; }
            auth_request /_rtps_playback_check;
            error_page 403 = @playback_off;
            rewrite ^/hls/(.*)$ /$1 break;
            proxy_pass http://127.0.0.1:__HLS_PORT__;
            proxy_http_version 1.1;
            proxy_set_header Host $http_host;
            proxy_set_header X-Forwarded-For "";
            proxy_set_header X-Real-IP "";
            proxy_set_header Cookie $http_cookie;
            proxy_pass_header Set-Cookie;
            proxy_buffering off;
            absolute_redirect off;
            proxy_redirect ~^(?:https?://[^/]+)?(/.*)$ /hls$1;
            include __SECURITY_CONF__;
            add_header Cache-Control "no-store" always;
        }

        location @playback_off {
            default_type application/json;
            return 503 '{"status":"playback-disabled"}';
        }

        location /_preview_hls/ {
            internal;
            __AUTH__
            limit_except GET { deny all; }
            rewrite ^/_preview_hls/(.*)$ /$1 break;
            proxy_pass http://127.0.0.1:__HLS_PORT__;
            proxy_http_version 1.1;
            proxy_set_header Host $http_host;
            proxy_set_header X-Forwarded-For "";
            proxy_set_header X-Real-IP "";
            proxy_set_header Cookie $http_cookie;
            proxy_pass_header Set-Cookie;
            proxy_buffering off;
            absolute_redirect off;
            proxy_redirect ~^(?:https?://[^/]+)?(/.*)$ /preview$1;
            include __SECURITY_CONF__;
            add_header Cache-Control "no-store" always;
        }

        location /preview/ {
            __AUTH__
            limit_except GET { deny all; }
            rewrite ^/preview/(.*)$ /_preview_hls/$1 last;
        }

        location = /api/streams {
            limit_except GET { deny all; }
            js_content rtps.watchStreams;
            include __SECURITY_CONF__;
            add_header Cache-Control "no-store" always;
        }

        location /api/ {
            limit_except GET { deny all; }
            __AUTH__
            proxy_pass http://127.0.0.1:__API_PORT__/v3/;
            proxy_set_header Host $host;
            include __SECURITY_CONF__;
            add_header Cache-Control "no-store" always;
        }

        location = /metrics {
            limit_except GET { deny all; }
            __AUTH__
            proxy_pass http://127.0.0.1:__METRICS_PORT__/metrics;
            proxy_set_header Host $host;
            include __SECURITY_CONF__;
            add_header Cache-Control "no-store" always;
        }

        location /assets/schemas/ {
            include __SECURITY_CONF__;
            add_header Cache-Control "no-cache";
            try_files $uri =404;
        }

        location = /config.json {
            __AUTH__
            include __SECURITY_CONF__;
            add_header Cache-Control "no-store" always;
        }

        location = /watch-config.json {
            include __SECURITY_CONF__;
            add_header Cache-Control "no-store" always;
        }

        location / {
            __AUTH__
            include __SECURITY_CONF__;
            try_files $uri $uri/ =404;
        }
    }
}
EOF
} | sed "s|__PORT__|$PORT|; s|__HTML__|$(sed_value "$NGINX_HTML")|; s|__AUTH__|$auth_lines|; s|__AUTH_FLAG__|$AUTH_ENABLED|; s|__HLS_PORT__|$HLS_INTERNAL_PORT|; s|__API_PORT__|$API_INTERNAL_PORT|; s|__METRICS_PORT__|$METRICS_INTERNAL_PORT|; s|__CONF_FILE__|$(sed_value "$CONF_FILE")|; s|__RECORD_DIR__|$(sed_value "$RECORD_DIR_FOR_NJS")|; s|__SECURITY_CONF__|$(sed_value "$SECURITY_CONF")|; s|__WATCH_SECURITY_CONF__|$(sed_value "$WATCH_SECURITY_CONF")|" > "$NGINX_CONF"

# --- runtime config for the dashboard --------------------------------------
if [ "$TRANSCODE_ENABLE" = "1" ]; then
    profiles_json=$(printf '%s' "$TRANSCODE_PROFILES" | tr ',' '\n' | cut -d: -f1 | while IFS= read -r p; do printf '"%s",' "$p"; done)
    profiles_json="[${profiles_json%,}]"
else
    profiles_json="[]"
fi
sk_required=false
[ -n "$STREAM_KEY" ] && sk_required=true
rtmps_enabled=false
[ "$RTMPS_ENABLE" = "1" ] && rtmps_enabled=true
transcode_enabled=false
[ "$TRANSCODE_ENABLE" = "1" ] && transcode_enabled=true
auth_enabled=false
[ "$AUTH_ENABLED" = "1" ] && auth_enabled=true
recording_enabled=false
[ "$RECORD_ENABLE" = "1" ] && recording_enabled=true
metrics_enabled=false
[ "$METRICS_ENABLE" = "1" ] && metrics_enabled=true
config_editable=false
# The dashboard edits the file through this API only when the directory is writable.
if [ -w "$(dirname "$CONF_FILE")" ] && [ -w "$CONF_FILE" ]; then
    config_editable=true
fi

# config.json is runtime data: rewrite it and make it readable by the nginx
# worker even when the directory was replaced between restarts.
cat > "$NGINX_HTML/config.json" <<EOF
{
  "app": "$APP",
  "rtmp_url": "$rtmp_url",
  "rtmps_url": "$rtmps_url",
  "rtmp_port": $RTMP_PORT,
  "rtmps_enabled": $rtmps_enabled,
  "transcode_enabled": $transcode_enabled,
  "profiles": $profiles_json,
  "hls_variant": "$HLS_VARIANT",
  "auth_enabled": $auth_enabled,
  "stream_key_required": $sk_required,
  "recording_enabled": $recording_enabled,
  "metrics_enabled": $metrics_enabled,
  "config_editable": $config_editable,
  "config_path": "$(printf '%s' "$CONF_FILE" | sed 's/\\/\\\\/g; s/"/\\"/g')"
}
EOF
cat > "$NGINX_HTML/watch-config.json" <<EOF
{
  "app": "$APP",
  "profiles": $profiles_json,
  "hls_variant": "$HLS_VARIANT"
}
EOF
chmod 644 "$NGINX_HTML/config.json" "$NGINX_HTML/watch-config.json" 2>/dev/null || true

echo "rtps: config=$CONF_FILE app=$APP http=$PORT rtmp=$RTMP_PORT rtmps=$RTMPS_ENABLE hls=$HLS_VARIANT transcode=$TRANSCODE_ENABLE auth=$AUTH_ENABLED stream_key=$sk_required" >&2

if [ "$DRY_RUN" = "1" ]; then
    echo "rtps: DRY_RUN=1, config ditulis:" >&2
    echo "  $MEDIAMTX_CONF" >&2
    echo "  $NGINX_CONF" >&2
    echo "  $NGINX_HTML/config.json" >&2
    echo "  $NGINX_HTML/watch-config.json" >&2
    exit 0
fi

# --- validate --------------------------------------------------------------
"$MEDIAMTX_BIN_PATH" --validate-conf "$MEDIAMTX_CONF" || die "config MediaMTX tidak valid"
"$NGINX_BIN" -t -c "$NGINX_CONF" || die "config nginx tidak valid"

# --- run -------------------------------------------------------------------
"$MEDIAMTX_BIN_PATH" "$MEDIAMTX_CONF" &
MTX_PID=$!

i=0
while [ "$i" -lt 50 ]; do
    if wget -q -O /dev/null --timeout=1 http://127.0.0.1:${API_INTERNAL_PORT}/v3/info 2>/dev/null; then
        break
    fi
    kill -0 "$MTX_PID" 2>/dev/null || die "MediaMTX berhenti saat start"
    i=$((i + 1))
    sleep 0.2
done
[ "$i" -lt 50 ] || die "MediaMTX API tidak siap setelah 10 detik"

# A redeploy can overlap the old container for a moment, leaving the public
# RTMP port held. Wait for it to free, then start nginx and confirm it is
# still alive a moment later (a bind failure makes it exit) before trusting it.
port_free() {
    if command -v nc >/dev/null 2>&1; then
        ! nc -z 127.0.0.1 "$1" >/dev/null 2>&1
    else
        return 0
    fi
}
i=0
while [ "$i" -lt 40 ]; do
    port_free "$RTMP_PORT" && break
    i=$((i + 1))
    sleep 0.5
done

NGINX_PID=""
attempt=0
while [ "$attempt" -lt 10 ]; do
    attempt=$((attempt + 1))
    "$NGINX_BIN" -g 'daemon off;' -c "$NGINX_CONF" &
    NGINX_PID=$!
    sleep 2
    if kill -0 "$NGINX_PID" 2>/dev/null; then
        break
    fi
    NGINX_PID=""
    sleep 1
done
[ -n "$NGINX_PID" ] || die "nginx gagal start setelah beberapa percobaan (port $RTMP_PORT?)"

cleanup() {
    kill "$MTX_PID" "$NGINX_PID" 2>/dev/null || true
    wait 2>/dev/null || true
}
trap cleanup TERM INT

rc=0
# `wait -n` returns when either child exits. It is BusyBox ash with
# ENABLE_ASH_BASH_COMPAT (Alpine's default) but not dash; fall back to a
# poll loop so a shell without it does not abort startup.
if wait -n 2>/dev/null; then
    wait -n "$MTX_PID" "$NGINX_PID" || rc=$?
else
    while kill -0 "$MTX_PID" 2>/dev/null && kill -0 "$NGINX_PID" 2>/dev/null; do
        sleep 1
    done
    kill -0 "$MTX_PID" 2>/dev/null || wait "$MTX_PID" || rc=$?
    kill -0 "$NGINX_PID" 2>/dev/null || { wait "$NGINX_PID" || rc=$?; }
fi
cleanup
exit "$rc"
