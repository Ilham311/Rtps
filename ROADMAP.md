# Roadmap

Rtps is a single container: MediaMTX for RTMP/RTMPS/HLS, nginx for the front
gate and dashboard, ffmpeg for renditions. This file tracks what is done and
what is next. It is deliberately short; the README has how to run it.

## Done

- HLS part duration, segment max size, and directory are configurable
  (`HLS_PART_DURATION`, `HLS_SEGMENT_MAX_SIZE`, `HLS_DIRECTORY`).
- `hlsTrustedProxies` is set to loopback and `/hls/` forwards
  `X-Forwarded-For`, so logs show the real client, not `127.0.0.1`.
- Dashboard preview respects `config.hls_variant` instead of always asking for
  LL-HLS.
- Recordings default to `/data/recordings` (the volume) and fall back to
  `/tmp/recordings` when `/data` is not writable.
- `X-Content-Type-Options`, `Referrer-Policy`, and scoped `X-Frame-Options`
  headers (`DENY` on `/` and `/config`, `SAMEORIGIN` on `/watch`).
- The dormant C module moved to `legacy/nginx-rtmp/`, out of the deploy path.
- `.gitignore` added; `.dockerignore` updated for the new layout.
- Smoke test in `test/smoke.sh` (healthz, API, publish, HLS playlist).
- `/healthz` is a readiness check now: it proxies MediaMTX `/v3/info` and returns
  503 while the engine is not ready, so the container is not reported healthy
  before it can stream.
- Recordings browser endpoint `/api/rtps/recordings` lists `RECORD_PATH` with a
  path-traversal guard (adapted from mediamtx-connect's `safeJoin`).
- The dashboard polls RTMP, RTMPS, and HLS sessions, not only RTMP connections,
  and tolerates a disabled protocol (404) without blanking the table.
- Config save shows the handler's error reason (for example "unknown key: FOO"),
  not just "HTTP 400".
- Boot warns when the file's `RTMP_PORT` disagrees with the Railway TCP
  application port, since the file wins and ingestion would land on the wrong port.

## Next

- A recordings browser UI on top of `/api/rtps/recordings` (the endpoint and
  path guard exist; there is no page yet).
- A strict Content-Security-Policy. The dashboard inlines an SVG favicon and
  loads `hls.js` as a vendored script, so a CSP needs either hashes for the
  inline styles or a nonce. Until then only the baseline headers are set.
- Single config parser shared by `start.sh` and `transcode.sh`; today both
  parse `/data/rtps.conf` independently and must stay in sync by hand.
- Latency tuning: `HLS_SEGMENT_DURATION=1s` is only a floor, and transcode's
  `-g 60` at 25 fps puts a keyframe every 2.4s, so the real segment is longer
  than the label. Consider deriving `TRANSCODE_GOP` from the source frame rate.

## Later

- Multi-worker or per-route connection budgets; one nginx worker shares 1024
  connections across RTMP/RTMPS proxy, HLS, and API polling.
- Automated tests beyond the smoke test. `legacy/nginx-rtmp/test/` is upstream
  manual streaming helpers, not a suite.
- Optional: a small unit test for `start.sh` validation and config generation,
  runnable without the full stack.
