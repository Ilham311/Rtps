# UX Audit: Castr to Rtps

Sources read on 2026-12-21, public pages only:

- `castr.com/` marketing site (HTTP 200, 169 KB). This is the sales site, not the console.
- `docs.castr.com/en/` help center and these articles (all HTTP 200):
  start-a-live-stream, stream-key-rtmp-and-srt-details, understanding-health-charts,
  enable-adaptive-bitrate-abr, customize-bitrate-ladder, get-hls-url,
  live-to-vod-tab, livestreams-disable-playback, low-latency-streaming,
  how-to-transcode-your-stream, new-analytics-dashboard.

`[tidak dapat diakses]` The private console at `castr.com/app/dashboard` is
Cloudflare-gated (HTTP 200 but 4.5 KB challenge page, no content). The actual
operator console UI, its exact layout, and any logged-in settings are therefore
not observed. Everything below about the console comes from the help-center
articles that describe it, not from seeing it.

What Rtps actually has, verified against MediaMTX 1.22.1 `/v3/paths/list` and
`/metrics` on this machine:

- Per path: `online`, `ready`, `readerCount`, `inboundBytes`, `outboundBytes`,
  `inboundFramesInError`, `tracks2[].codecProps` (width, height, profile, level,
  sampleRate, channelCount), `source.type`.
- Metrics labels include `name="<path>"`, cumulative only.
- No frame rate anywhere. No per-path frame count, only frames-in-error.
- Playback can be gated per action (`read`, `playback`) in `authInternalUsers`.

## 1. Layout anatomy and visual hierarchy (castr.com)

The marketing site is a product-story funnel, not a console. Its structure:

- Fixed top header: product mega-menu, Customers, Pricing, About, then Log in
  and Start 7-day trial. One primary CTA, repeated.
- Hero: one H1 that states the promise, a sub, and a single primary button.
  The page is built around one idea per section.
- Alternating narrative blocks: "Pick the workflow", "When the stream matters",
  "Start with one product or replace your whole stack", "Built for broadcasts
  that can't fail". Each is a heading plus a row of three or four equal cards.
  This is a triad rhythm used consistently, not varied.
- Trust signals last: redundant infrastructure, CDN partners, global ingest.
- Density is low. Lots of vertical air, one focal point per band, muted
  secondary type, color reserved for the CTA.

What transfers to a console and what does not:

- Transfers: one primary action per screen, a muted baseline with color used
  only for state, a header that always shows where you are, and the habit of one
  clear focal region.
- Does not transfer: the marketing triad rhythm and the sales hero. A console
  is dense, not airy. Rtps keeps castr-like restraint but higher data density.

### Action hierarchy observed and how Rtps will rank it

Castr's console, per docs, ranks actions like this:

- Primary: Start / Stop the stream, and Copy for the ingest URL and key.
- Secondary: open the player / embed, add a destination, open Analytics.
- Destructive or high-consequence: rotate the stream key, disable playback,
  delete a recording. These are behind explicit controls with confirmation.
- Config that needs a restart is flagged separately from config that applies
  hot (Castr shows restart warnings; Rtps already marks restart-owned keys).

Rtps mapping:

- Primary: start of the console is the live state itself (on air / idle) and
  the copy affordances for RTMP, RTMPS and HLS URLs.
- Secondary: protocol tabs, watch page link, recordings.
- Destructive: stream key rotation, disabling playback, deleting a recording.
  Rtps will require a typed confirmation for key rotation and recording delete.

## 2. Workflow and feature depth (docs.castr.com)

### Stream key and ingest

- One place shows RTMP URL and Stream Key together, plus SRT URL. Copy buttons
  per field. Encoders that prompt for user/pass are told to leave them empty.
- The stream appears in a preview once ingest connects. That preview is the
  proof of lifecycle: disconnected, connecting, live, ended.

### Health and telemetry

- Health charts open by clicking Bitrate on the info bar, or via Analytics.
- Two charts: Video & Audio Bitrate (a flat line means a healthy CBR), and
  Frame Rate (drops appear here).
- Overview plus a "Show Metrics Between" range selector, and a session history
  to review ended streams with a date range.
- Data retention is 10 days.

### Adaptive bitrate and transcoding

- ABR must be enabled before the ladder can be edited. Settings > Adaptive
  Bitrate.
- The ladder picks resolutions and a bitrate per resolution, bounded 250 to
  15000 kbps, with Save Changes.
- Transcoder is a separate menu: name plus region, deinterlace, audio track
  split, watermark burn-in.

### Playback and embed

- Disable Playback toggles whether the stream reaches the player; viewers see
  an offline state. Used to test before going public.
- Dynamic Player: embed once, switch content later without changing the embed
  code. The embed snippet is generated for you.
- Low latency: LL under ~15s, ULL under ~2s, selected by a low-latency URL.

### Recording and VOD

- Live to VOD tab with Cloud Recording toggled before going live.
- Recording status is its own state, not derived from on-air: a stream can be
  live and not recording, or have just stopped while the recording finalizes.

### Security and access

- Stream key is a secret, shown with the RTMP details.
- Internal testing uses Disable Playback rather than a separate staging key.
- SMS alerts fire when a stream is down.

### Details that make it feel production grade

- Copy buttons with a copied confirmation per field.
- Show/hide for the key, and the fact that rotating it is a deliberate action.
- Restart-required versus hot-reload labels on settings.
- Separate recording state from on-air state.
- A player that shows a designed offline or waiting state, not a broken box.
- Range selection on telemetry, and session history.
- An embed configurator that produces a copyable snippet.

## 3. Feature parity matrix

Legend for the support column: `Ya` ships as-is, `Perlu Endpoint Baru` needs
backend work in nginx/njs, `Tidak Cocok` is blocked by MediaMTX or self-hosted
Railway, `Skip` is SaaS-only and will not be built.

Status column: `Selesai` means the backend and UI for that row are in the
working tree and verified. `Rencana` means Langkah 3 builds it. `Dibatasi`
means the underlying MediaMTX data does not exist, so the feature is shown in
its honest reduced form (total bitrate, dropped frames) and never faked.

| Feature in reference | MediaMTX/njs support | Status | Backend change (nginx/njs/MediaMTX) | UI (/ /watch /config) |
|---|---|---|---|---|
| RTMP + RTMPS ingest URL and key | Ya | Selesai | config.json already carries them | Source panel: copy URL, copy key |
| HLS playback URL | Ya | Selesai | None | Source panel HLS tab with copy |
| Ingest preview proving lifecycle | Ya | Selesai | None | Preview stage reads `/hls/`, shows connecting/live/offline |
| Bitrate chart over time | Perlu Endpoint Baru | Selesai | `js_periodic` + shared dict ring buffer, `/api/rtps/telemetry` | uPlot spark and chart fed by telemetry |
| Viewer count | Ya | Selesai | None | Stats bar and per-stream viewers |
| Codec and resolution real time | Ya | Selesai | None | Stats bar, table, on-air panel |
| Session / connection list | Ya | Selesai | None | Connections table with protocol column |
| Stream key masking | Ya | Selesai | GET masks `***`, PUT restores | Key field shows `***`, edit replaces |
| Restart vs hot-reload labels | Ya | Selesai | None | Config editor restart tags |
| ABR ladder edit | Ya | Selesai | Config keys allowlisted, restart flagged | Config editor Adaptive bitrate group |
| Transcode preset and tune | Ya | Selesai | Config keys exist | Config editor select fields |
| Recording on/off, format, segment | Ya | Selesai | Config keys exist | Config editor Recording group |
| Low latency variant and part duration | Ya | Selesai | HLS_VARIANT and HLS_PART_DURATION tunable | Config shows variant and latency note |
| Video and audio bitrate split | Tidak Cocok | Dibatasi | API gives total `inboundBytes`; no audio/video split | Label total, note split not exposed |
| Frame rate chart | Tidak Cocok | Dibatasi | No frame rate or frame count; only `inbound_frames_in_error` | Show dropped frames, not FPS |
| Dropped / stalled indication | Perlu Endpoint Baru | Selesai | `inbound_frames_in_error` plus rate-to-zero plus `restart` flag already in telemetry; surface in status payload | Stalled and dropped badges in table and on-air |
| Recording status separate from on-air | Ya | Selesai | `paths/list` carries a `recording` bool when the path is live; pass through, do not derive from online | Separate recording badge |
| Browse and play recordings | Perlu Endpoint Baru | Selesai | MediaMTX has native `/v3/recordings/list`; use it instead of scanning the filesystem, and add a safe segment playback endpoint | Recordings list with play per file |
| Disable playback for testing | Perlu Endpoint Baru | Selesai | HLS proxy answers offline when disabled; state kept in shared dict | Playback toggle, offline card on /watch |
| Embed snippet configurator | Perlu Endpoint Baru | Selesai | Client built from configured URL and stream | Player tab: size, autoplay, mute, copy |
| Dynamic player (embed once) | Perlu Endpoint Baru | Selesai | `/watch?stream=` already stable; expose embed URL | Player tab shows stable embed |
| Stream key rotation | Perlu Endpoint Baru | Selesai | PUT new STREAM_KEY, restart flagged | Rotate with typed confirm |
| Public offline / waiting state | Perlu Endpoint Baru | Selesai | `/api/rtps/status` gives engine and path state | Watch page offline and waiting cards |
| Analytics session window | Perlu Endpoint Baru | Selesai | Ring buffer of 60 samples, no persistence | Telemetry shows current window |
| SMS or alert on down | Skip | Skip | Needs a third-party SMS provider | None |
| Destinations / multistream | Skip | Skip | Product-sized, not built now | None |
| Billing, plans, quota, regions | Skip | Skip | SaaS only | None |
| Global CDN, multi-region ingest | Skip | Skip | Not self-hosted Railway | None |
| Chat, captions, monetization, paywall | Skip | Skip | SaaS only | None |

Rows that will be built now (`Ya` and `Perlu Endpoint Baru`), end to end:

1. Telemetry: bitrate series, viewers series, stalled and restart detection,
   frames-in-error, public vs auth split. Backend poll is done. UI: big chart
   plus spark on `/`, small chart on a future detail.
2. Dropped and stalled badges in the streams table and on-air panel.
3. Recording status badge, separate from online.
4. Recordings browser with playback of a segment by safe join.
5. Disable playback toggle that makes `/hls/` answer an offline state and the
   watch page show a designed offline card.
6. Embed configurator on the Player tab (size, autoplay, mute, stable stream
   query) with a copy button.
7. Stream key show/hide and rotate with typed confirmation, restart flagged.
8. Watch page offline and waiting states driven by `/api/rtps/status`.
9. Public status endpoint trimmed of anything internal (no IPs, no key, no
   admin metadata), already the case.

Deliberate limits stated up front, with the file that limits them:

- Frame rate: not in `mediamtx` v1.22.1 output. `paths_inbound_frames_in_error`
  is the only frame signal (`mediamtx.yml` derived metrics). Rtps shows dropped
  frames, not FPS.
- Audio/video bitrate split: the API gives total `inboundBytes` only. Rtps shows
  total ingest rate.
- Per-IP viewer listing: `paths/list` gives `readers[]` without public IPs in a
  privacy-safe way; Rtps counts viewers, it does not list them.
- Long history: no database. The ring buffer is 60 samples in memory
  (`js_shared_dict_zone` size 256k). Session history across days would need
  storage, which is out of scope; the current session window is shown.

## Final production pass

The final pass kept the castr-derived console layout and tokens. It removed
decorative gradients, orbs, and fake pulsing status, added real live status on
login, made dashboard updates incremental, added a signal timeline with lazy
uPlot, added a real activity feed, split public and admin config, added strict
CSP and security headers through nginx includes, enabled gzip, added login rate
limiting, and completed config validation. Watch page live-only locking and
recordings VOD behavior are unchanged.
