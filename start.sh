#!/bin/sh
# Rtps entrypoint: generates MediaMTX and nginx config from /data/rtps.conf,
# then runs both processes in one container.
set -eu

die() {
    echo "rtps: $*" >&2
    exit 1
}

# --- paths (overridable for local dry-run tests) ---------------------------
NGINX_CONF="${RTPS_NGINX_CONF:-/etc/nginx/nginx.conf}"
NGINX_HTML="${RTPS_HTML_DIR:-/usr/local/nginx/html}"
MEDIAMTX_CONF="${RTPS_MEDIAMTX_CONF:-/tmp/mediamtx.yml}"
HTPASSWD="${RTPS_HTACCESS:-/tmp/rtps.htpasswd}"
CERT_DIR="${RTPS_CERT_DIR:-}"
NGINX_BIN="${RTPS_NGINX_BIN:-nginx}"
DRY_RUN="${DRY_RUN:-0}"
# Internal ports and paths can be overridden for local tests; defaults stay fixed in the container.
RTMP_INTERNAL_PORT="${RTPS_RTMP_INTERNAL_PORT:-19350}"
RTMPS_INTERNAL_PORT="${RTPS_RTMPS_INTERNAL_PORT:-19351}"
HLS_INTERNAL_PORT="${RTPS_HLS_INTERNAL_PORT:-8888}"
API_INTERNAL_PORT="${RTPS_API_INTERNAL_PORT:-9997}"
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
# Rtps configuration. Restart the service after editing.
# RTMP_PORT kosong berarti ikut RAILWAY_TCP_APPLICATION_PORT, lalu 1935.
RTMP_PORT=
APP=live
TRANSCODE_ENABLE=1
TRANSCODE_PROFILES=720p:1280:720:2500,480p:854:480:1000,360p:640:360:600
RTMPS_ENABLE=1
RTMPS_CERT_DAYS=3650
HLS_VARIANT=lowLatency
STREAM_KEY=
DASHBOARD_USER=
DASHBOARD_PASS=
PUBLIC_RTMP_URL=
EOF
    echo "rtps: template config ditulis ke $CONF_FILE" >&2
fi

# --- defaults --------------------------------------------------------------
CFG_RTMP_PORT=""
APP="live"
TRANSCODE_ENABLE="1"
TRANSCODE_PROFILES="720p:1280:720:2500,480p:854:480:1000,360p:640:360:600"
RTMPS_ENABLE="1"
RTMPS_CERT_DAYS="3650"
HLS_VARIANT="lowLatency"
STREAM_KEY=""
DASHBOARD_USER=""
DASHBOARD_PASS=""
PUBLIC_RTMP_URL=""

is_port() { case "$1" in ''|*[!0-9]*) return 1 ;; esac; [ "$1" -ge 1 ] && [ "$1" -le 65535 ]; }
is_flag() { [ "$1" = "0" ] || [ "$1" = "1" ]; }
is_name() { printf '%s' "$1" | grep -Eq '^[A-Za-z0-9_-]{1,32}$'; }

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
        RTMPS_ENABLE) RTMPS_ENABLE="$val" ;;
        RTMPS_CERT_DAYS) RTMPS_CERT_DAYS="$val" ;;
        HLS_VARIANT) HLS_VARIANT="$val" ;;
        STREAM_KEY) STREAM_KEY="$val" ;;
        DASHBOARD_USER) DASHBOARD_USER="$val" ;;
        DASHBOARD_PASS) DASHBOARD_PASS="$val" ;;
        PUBLIC_RTMP_URL) PUBLIC_RTMP_URL="$val" ;;
        *) die "key config tidak dikenal: $key" ;;
    esac
done < "$CONF_FILE"

# --- validate --------------------------------------------------------------
[ -z "$CFG_RTMP_PORT" ] || is_port "$CFG_RTMP_PORT" || die "RTMP_PORT tidak valid: $CFG_RTMP_PORT"
is_name "$APP" || die "APP tidak valid: $APP"
is_flag "$TRANSCODE_ENABLE" || die "TRANSCODE_ENABLE harus 0 atau 1"
is_flag "$RTMPS_ENABLE" || die "RTMPS_ENABLE harus 0 atau 1"
printf '%s' "$RTMPS_CERT_DAYS" | grep -Eq '^[0-9]{1,5}$' || die "RTMPS_CERT_DAYS tidak valid"
case "$HLS_VARIANT" in mpegts|fmp4|lowLatency) ;; *) die "HLS_VARIANT harus mpegts, fmp4, atau lowLatency" ;; esac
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
if [ "$TRANSCODE_ENABLE" = "1" ]; then
    printf '%s' "$TRANSCODE_PROFILES" | grep -Eq '^[A-Za-z0-9-]+:[0-9]{2,5}:[0-9]{2,5}:[0-9]{2,6}(,[A-Za-z0-9-]+:[0-9]{2,5}:[0-9]{2,5}:[0-9]{2,6}){0,3}$' \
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
AUTH_ENABLED=0
if [ -n "$DASHBOARD_USER" ]; then
    AUTH_ENABLED=1
    sha1=$(printf '%s' "$DASHBOARD_PASS" | openssl dgst -sha1 -binary | openssl base64 | tr -d '\n')
    printf '%s:{SHA}%s\n' "$DASHBOARD_USER" "$sha1" > "$HTPASSWD"
    chmod 600 "$HTPASSWD"
fi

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
mkdir -p "$(dirname "$MEDIAMTX_CONF")"
{
    cat <<'EOF'
logLevel: info
logDestinations: [stdout]
api: true
apiAddress: 127.0.0.1:__API_PORT__
metrics: false
pprof: false
playback: false
rtsp: false
rtmp: true
rtmpAddress: 127.0.0.1:__RTMP_IN__
hls: true
hlsAddress: 127.0.0.1:__HLS_PORT__
hlsAlwaysRemux: true
hlsMuxerCloseAfter: 60s
webrtc: false
srt: false
moq: false
EOF
    if [ "$RTMPS_ENABLE" = "1" ]; then
        printf 'rtmpEncryption: "optional"\n'
    else
        printf 'rtmpEncryption: "no"\n'
    fi
    printf 'hlsVariant: %s\n' "$HLS_VARIANT"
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
    printf '  - user: any\n    pass:\n    ips: ["127.0.0.1", "::1"]\n    permissions:\n      - action: api\n'
    cat <<'EOF'
pathDefaults:
  source: publisher
  record: false
paths:
EOF
    printf '  "~^%s/([A-Za-z0-9-]+)$":\n' "$APP"
    printf '    runOnAvailable: %s $MTX_PATH\n' "$TRANSCODE_CMD"
    printf '  all_others:\n'
} | sed "s/__API_PORT__/$API_INTERNAL_PORT/; s/__RTMP_IN__/$RTMP_INTERNAL_PORT/; s/__HLS_PORT__/$HLS_INTERNAL_PORT/" > "$MEDIAMTX_CONF"

# --- nginx config ----------------------------------------------------------
mkdir -p "$(dirname "$NGINX_CONF")" "$NGINX_HTML"

auth_lines=""
if [ "$AUTH_ENABLED" = "1" ]; then
    auth_lines='auth_basic "Rtps"; auth_basic_user_file '"$HTPASSWD"';'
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
    access_log /dev/stdout;
    server_tokens off;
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

        location = /healthz {
            access_log off;
            default_type text/plain;
            return 200 "ok\n";
        }

        location = /watch {
            try_files /watch.html =404;
        }

        location /assets/ {
            add_header Cache-Control "no-cache";
            try_files $uri =404;
        }

        location /vendor/ {
            add_header Cache-Control "max-age=86400";
            try_files $uri =404;
        }

        location /hls/ {
            proxy_pass http://127.0.0.1:__HLS_PORT__/;
            proxy_http_version 1.1;
            proxy_set_header Host $host;
            proxy_set_header Cookie $http_cookie;
            proxy_pass_header Set-Cookie;
            proxy_buffering off;
            proxy_redirect ~^(/.*)$ /hls$1;
            add_header Cache-Control "no-store" always;
        }

        location = /api/streams {
            limit_except GET { deny all; }
            proxy_pass http://127.0.0.1:__API_PORT__/v3/paths/list?itemsPerPage=100;
            proxy_set_header Host $host;
            add_header Cache-Control "no-store" always;
        }

        location /api/ {
            limit_except GET { deny all; }
            __AUTH__
            proxy_pass http://127.0.0.1:__API_PORT__/v3/;
            proxy_set_header Host $host;
            add_header Cache-Control "no-store" always;
        }

        location = /config.json {
            __AUTH__
            add_header Cache-Control "no-store" always;
        }

        location / {
            __AUTH__
            try_files $uri $uri/ =404;
        }
    }
}
EOF
} | sed "s|__PORT__|$PORT|; s|__HTML__|$NGINX_HTML|; s|__AUTH__|$auth_lines|; s|__HLS_PORT__|$HLS_INTERNAL_PORT|; s|__API_PORT__|$API_INTERNAL_PORT|" > "$NGINX_CONF"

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

cat > "$NGINX_HTML/config.json" <<EOF
{
  "app": "$APP",
  "rtmp_url": "$rtmp_url",
  "rtmps_url": "$rtmps_url",
  "rtmps_enabled": $rtmps_enabled,
  "transcode_enabled": $transcode_enabled,
  "profiles": $profiles_json,
  "hls_variant": "$HLS_VARIANT",
  "auth_enabled": $auth_enabled,
  "stream_key_required": $sk_required
}
EOF

echo "rtps: config=$CONF_FILE app=$APP http=$PORT rtmp=$RTMP_PORT rtmps=$RTMPS_ENABLE hls=$HLS_VARIANT transcode=$TRANSCODE_ENABLE auth=$AUTH_ENABLED stream_key=$sk_required" >&2

if [ "$DRY_RUN" = "1" ]; then
    echo "rtps: DRY_RUN=1, config ditulis:" >&2
    echo "  $MEDIAMTX_CONF" >&2
    echo "  $NGINX_CONF" >&2
    echo "  $NGINX_HTML/config.json" >&2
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

"$NGINX_BIN" -g 'daemon off;' -c "$NGINX_CONF" &
NGINX_PID=$!

cleanup() {
    kill "$MTX_PID" "$NGINX_PID" 2>/dev/null || true
    wait 2>/dev/null || true
}
trap cleanup TERM INT

rc=0
wait -n "$MTX_PID" "$NGINX_PID" || rc=$?
cleanup
exit "$rc"
