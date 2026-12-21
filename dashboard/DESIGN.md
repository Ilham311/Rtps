# Design report

Subject: Rtps live streaming console for a self-hosted MediaMTX server, plus a
public watch page. The operator opens `/` to answer "is the stream on air, who
is watching, what is the encoder sending, and what URL do I paste into OBS".
The viewer opens `/watch` to play without an account. `/config` lets the
operator change the setup without touching a file by hand.

References: castr.com for the broadcast-console hierarchy, Linear and Raycast
for the surface ladder and hairline borders, and Mux / Cloudflare live input
health for the bitrate timeline and encoder facts. Dark technical surface,
one blue action color, state colors reserved for state.

Signature: the stats strip, the preview monitor, and the signal timeline. Six
live figures sit in one framed strip at the top (status, bandwidth, viewers,
resolution, video and audio codec). Below it the preview sits in a framed
monitor with a tally light, and the signal timeline answers whether bitrate and
viewers are stable. The page reads like a broadcast control desk, not an admin
table.

## Tokens

Colors (all on `:root`, no raw hex in components):

- Canvas `#06070b`, surface `#0b0e14`, raised `#10141c`, raised-2 `#161b25`,
  well `#171717`.
- Hairline `#ffffff1a`, soft hairline `#ffffff0d`.
- Ink `#e7e9ee`, muted `#94a3b8`, dim `#78889e`.
- Blue `#0062ff`, hover `#0052d6`, soft `#70a8ff`, focus `#60a5fa`.
- Live `#f87171`, ok `#34d399`, warn `#fbbf24`.

Type: system UI stack for text, monospace for figures, stream names, byte
counts, timestamps, and URLs. No network font fetch. Scale in `rem`.

Shape: 8 controls / 12 panels / 16 cards / 20 overlays / pill for chips. Depth
comes from the surface ladder and hairlines; shadow stays on overlays and the
login panel.

Motion ladder: 140 / 200 / 280 ms with one cubic-bezier
`cubic-bezier(.2,.7,.2,1)`. `prefers-reduced-motion` removes animation and
transform.

## Keputusan visual di pass ini

- Removed the full-page radial gradient, brand-mark gradient/glow, and card drop
  shadow. The surface ladder and hairline borders carry the hierarchy.
- Login backdrop orbs, animated grid, backdrop blur, and fake pulsing ON AIR
  pill were removed. The right panel now reads `/api/rtps/status` and shows real
  ON AIR or STANDBY state, live stream count, and active viewers.
- Signal bars animate only while the status is live; standby bars stay static.
- Status dots use real state classes (`dot-live`, `dot-idle`, `dot-ok`,
  `dot-warn`). The watch stream chip no longer references undefined variables.
- Small 11 px utility labels were raised to 12 px; touch targets meet 44 px on
  coarse pointers; focus rings are visible; tabs expose `aria-controls` and
  `tabpanel`; dynamic status uses `aria-live`.
- Authenticated pages gain a mobile bottom navigation below 640 px with
  safe-area padding. Watch stays public without admin links.
- Dashboard renders table rows and the uPlot timeline in place, preserves open
  detail rows, and lazily loads uPlot only when the signal timeline renders.
- All HTML inline styles were removed so `style-src 'self'` can stay strict.

## Performance

The first paint path is kept small on purpose:

- `hls.min.js` (610 KB) is loaded lazily, only when the dashboard actually has a
  live preview to play or when the watch page needs MSE.
- `uplot.min.js` (50 KB) and its CSS are loaded lazily only for the signal
  timeline, not on an idle dashboard.
- Polling stops while the tab is hidden and resumes with an immediate refresh;
  the dashboard preview stops while hidden.
- `app.css` is the only blocking stylesheet; scripts are deferred; no web fonts
  are fetched.
- `/api/rtps/status` no longer contains all series by default.
- gzip is enabled at nginx for CSS, JS, JSON, XML, and SVG.

## Rejected

- A violet-to-pink gradient and neon glow (generic AI palette).
- A row of four identical rounded KPI cards with drop shadows.
- Emoji icons, tracked ALL-CAPS eyebrows on every section, blurred orbs.
- Monospace as decoration; it stays on data only.
- Palette drift: every color comes from the tokens above.

## Gate

Pass. All colors are tokens. Durations come from the motion ladder only. No
emoji. No inline style attributes in HTML. Numeric columns are right-aligned
with tabular numerals. Every list has loading, empty, and error states, and
stale data keeps the last snapshot with a banner. `prefers-reduced-motion`
removes pulse, equalizer, bar animation, shimmer, and transitions. Contrast on
the canvas `#06070b`: ink 16.58:1, muted 7.85:1, dim 5.57:1, blue-soft 8.37:1,
live 7.28:1, ok 10.47:1, warn 12.06:1. Focus rings use `#60a5fa` at 2px.
Small blue text uses `--blue-soft` or `--focus`, not `--blue` on dark surfaces.

## Production components added

- Command palette (`Ctrl/Cmd+K`) with grouped results, search, keyboard
  navigation, focus trap, Escape close, and honest empty results.
- Native `<dialog>` modal primitives for destructive confirmation and typed
  confirmation input; focus returns to the opener.
- Tooltip layer for icon controls and technical status terms, with keyboard
  focus support and `aria-describedby`.
- Data table toolbar with search, status filter chips, sort selector, sticky
  header, result count, no-results state, and disclosure chevrons.
- `EmptyState`, `ErrorState`, `Skeleton`, and button loading primitives used
  across dashboard, config, watch, and recordings.
- Diagnostics card with real connection, bitrate, dropped frame, stability,
  recording, and HLS checks.
- Inline config validation, focusable error summary with links to fields,
  fieldset/legend grouping, and unsaved-change protection.
- Status legend disclosure and keyboard shortcut help dialog.
- Mobile bottom navigation and touch targets use the `--tap-min` token; the
  spacing scale, z-index layers, control heights, focus ring, and motion spin
  duration are tokenized. Breakpoints are documented as `640`, `760`, `960`,
  and `1100` px.

Motion budget: one ambient loop per view, no ambient equalizer animation,
loops stop when the tab is hidden, and `prefers-reduced-motion` removes
animations, transitions, and transforms.
