# Roadmap

Rtps is a single container: MediaMTX for RTMP/RTMPS/HLS, nginx for the front
gate and dashboard, ffmpeg for renditions. This file tracks what is done and
what is next. It is deliberately short; the README has how to run it.

## Done

- HLS part duration, segment max size, and directory are configurable
  (`HLS_PART_DURATION`, `HLS_SEGMENT_MAX_SIZE`, `HLS_DIRECTORY`).
- `hlsTrustedProxies` is empty and `/hls/` clears `X-Forwarded-For` /
  `X-Real-IP`, so MediaMTX sees a stable loopback peer and the LL-HLS session
  cookie survives the Railway edge.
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
- `AUTO_SECRETS=1` generates a random `STREAM_KEY`, `DASHBOARD_USER=admin`, and
  `DASHBOARD_PASS` on first boot, writes them atomically to `/data/rtps.conf`,
  prints them once to the log, and enables dashboard basic auth.
- The htpasswd file and config are group readable by the nginx worker on Alpine.
- `railway.toml` pins the Dockerfile builder, `/healthz` healthcheck, restart
  policy, and zero overlap/draining on deploy.
- The recordings browser lives in the dashboard Playback panel
  (`dashboard/assets/player.js`) with play, download, and confirmed delete.
- Latency-critical HLS fixes: relative redirects, `auth_request` playback gate,
  and session IP pinned to loopback after the Railway edge changes XFF.

## Next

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
