# Design report

Subject: Rtps live streaming console for a self-hosted MediaMTX server, plus a
public watch page. The operator opens `/` to answer "is the stream on air, who
is watching, what is the encoder sending, and what URL do I paste into OBS".
The viewer opens `/watch` to play without an account. `/config` lets the
operator change the setup without touching a file by hand.

References: castr.com for the broadcast-console hierarchy, Linear and Raycast
for the surface ladder and hairline borders, and Mux / Cloudflare live input
health for the bitrate sparkline and encoder facts. Dark technical surface,
one blue action color, state colors reserved for state.

Signature: the stats bar and the workbench. Six live figures sit in one
framed strip at the top (status, bandwidth, viewers, resolution, video and
audio codec). Below it, the preview sits in a rounded frame that gets a red
ring and a tally light when on air, next to a rail that always shows the
publish URL and the playback numbers. The page reads like a broadcast control
desk, not an admin table.

## Tokens

Colors (all on `:root`, no raw hex in components):

- Canvas `#06070b`, surface `#0b0e14`, raised `#10141c`, raised-2 (row hover) `#161b25`.
- Hairline `#ffffff1a`, soft hairline `#ffffff0d`.
- Ink `#e7e9ee`, muted `#94a3b8`, dim `#78889e` (disabled `#64748b`).
- Blue `#0062ff`, hover `#0052d6`, soft `#70a8ff`, focus `#60a5fa`.
- Live `#f87171`, ok `#34d399`, warn `#fbbf24`.

Type: system UI stack for text, monospace for figures, stream names, byte
counts and URLs. No network font fetch. Scale in `rem`.

Shape: 8 controls / 12 panels / 16 cards / 20 overlays / pill for chips.

Motion ladder: 140 / 200 / 280 ms with one cubic-bezier `cubic-bezier(.2,.7,.2,1)`.

Fonts are declared as a fallback stack and not loaded from a CDN, so the
dashboard stays a single self-hosted container. Inter and JetBrains Mono are
used when present on the client, otherwise the system sans and mono apply.

## Interaction details

- Buttons lift on hover (background and border change, primary gets a soft blue
  glow) and press down on `:active`.
- The stats bar updates in place; a live figure switches to the live color
  with a short transition instead of a page refresh.
- Status uses a dot animation only while live; text always says `live` or
  `idle` so color is never the only signal.
- The source setup uses tabs (RTMP / RTMPS / HLS / Player) with an underline
  that slides under the selected tab, and a copy button that turns green and
  reads `Copied` for a moment.
- Tables reveal a detail row on click; the selected row keeps a faint blue
  tint. Rows do not animate transforms.
- `/config` is a form with grouped tabs (General, Security, Adaptive bitrate,
  Recording, Advanced), inline hints, a read-only banner when the file cannot
  be written, and a raw editor that stays in sync with the form.

## Performance

The first paint path is kept small on purpose:

- `hls.min.js` (610 KB) is loaded **lazily**, only when the dashboard actually
  has a live preview to play. The page paints before it downloads.
- Polling stops while the tab is hidden and resumes (with an immediate refresh)
  when it becomes visible again, so a background tab costs no requests.
- `app.css` is the only blocking stylesheet; scripts are deferred.
- No web fonts are fetched; the family list falls back to system UI. This
  keeps the first render from waiting on a font network round trip.
- The watch page loads hls.js only when the browser cannot play HLS natively.

## Rejected

- A violet-to-pink gradient and neon glow (generic AI palette).
- A row of four identical rounded KPI cards with drop shadows.
- Emoji icons, tracked ALL-CAPS eyebrows on every section.
- Monospace as decoration; it stays on data only.
- Palette drift: every color comes from the tokens above, never a raw hex in a
  component.

## Gate

Pass. All colors are tokens. Durations come from the motion ladder only.
No emoji. Numeric columns are right-aligned with tabular numerals. Every list
has a loading, empty and error state, and stale data keeps the last snapshot
with a banner. `prefers-reduced-motion` removes pulse, equalizer, shimmer and
transitions. Contrast on the canvas `#06070b`: ink 16.6:1, muted 7.9:1, blue
soft 8.4:1, live 7.3:1, ok 10.5:1. Focus rings use `#60a5fa` at 2px.
