FROM alpine:3.25

ARG TARGETARCH=amd64
ARG MEDIAMTX_VERSION=1.22.1

RUN apk add --no-cache \
        nginx \
        nginx-mod-stream \
        nginx-mod-http-js \
        ffmpeg \
        openssl \
        ca-certificates

# MediaMTX single binary, checksum pinned per architecture.
RUN case "$TARGETARCH" in \
        amd64) mtx_arch=amd64; mtx_sha=654fefeaefacec7af6b439ab918cddef24189111a50a6df23ee29aa0c0c31d13 ;; \
        arm64) mtx_arch=arm64; mtx_sha=8e87db9faa4f875a1edbae708cfc817ded30ea24a0a249a7f30ae46015d53bf7 ;; \
        *) echo "unsupported architecture: $TARGETARCH" >&2; exit 1 ;; \
    esac \
    && wget -q -O /tmp/mediamtx.tar.gz \
        "https://github.com/bluenviron/mediamtx/releases/download/v${MEDIAMTX_VERSION}/mediamtx_v${MEDIAMTX_VERSION}_linux_${mtx_arch}.tar.gz" \
    && echo "${mtx_sha}  /tmp/mediamtx.tar.gz" | sha256sum -c - \
    && tar -xzf /tmp/mediamtx.tar.gz -C /tmp mediamtx \
    && install -m 755 /tmp/mediamtx /usr/local/bin/mediamtx \
    && rm -f /tmp/mediamtx /tmp/mediamtx.tar.gz

COPY dashboard/ /usr/local/nginx/html/
COPY start.sh /usr/local/bin/start.sh
COPY transcode.sh /usr/local/bin/transcode.sh
RUN chmod +x /usr/local/bin/start.sh /usr/local/bin/transcode.sh \
    && mkdir -p /etc/rtps

EXPOSE 8080 1935

HEALTHCHECK --interval=30s --timeout=3s --start-period=15s --retries=3 \
    CMD wget -q -O /dev/null http://127.0.0.1:${RTPS_HTTP_PORT:-8080}/healthz || exit 1

CMD ["/usr/local/bin/start.sh"]
