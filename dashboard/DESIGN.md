# Design report

Subject: Rtps broadcast console and public watch page for a self-hosted live
streaming server. The operator opens the dashboard to answer "is the stream on
air, who is watching, and what does the encoder send". The viewer opens /watch
to play a live stream without an account.

References: Twitch Stream Manager (dark control-room layout, pill status,
dense small type, live red as a signal), Mux Live Stream Input Health and
Cloudflare Stream live observability (bitrate time series, encoder settings,
events), Linear (surface ladder `#0e0e10` → `#18181b` → `#1f1f23`, hairline
borders, one accent), Raycast (status colors with text labels).

Signature: the ON AIR rack. The preview frame gets an inner tally ring in live
red while a stream is on air, the active stream row carries an animated
equalizer, and the Now on air panel pairs a bitrate sparkline with encoder
metadata. The page reads like a control room instead of a generic admin table.

Tokens: canvas `#0e0e10`, panel `#18181b`, raised `#1f1f23`, border `#26262c`,
border strong `#3a3a42`; ink `#efeff1`, muted `#adadb8`, faint `#7c7c87`;
accent `#9147ff`, accent soft `#bf94ff`; live `#eb0400`, live text `#ff5c5c`;
ok `#00f593`; warn `#ffd37a`. Radius 6 / 10 / pill. Motion 140 / 200 / 280ms
with one cubic-bezier family, only color, opacity and transform.

Rejected: violet-to-pink gradient and glow (generic AI palette), a row of
identical rounded KPI cards (no shape in the data), emoji icons, tracked
ALL-CAPS eyebrows above every heading, monospace for decoration (mono is kept
for stream names, numbers and URLs only), and the generator default palette
`#1E1B4B`/`#4338CA` which reads as generic SaaS.

Gate: pass. No gradient or glow. One accent plus semantic live/ok/warn colors,
each with a text label. Tables right-align numeric columns and use tabular
numerals. Every state is defined: loading skeleton, empty with publish
command, error banner with retry, stale data keeps the last snapshot. Motion
is limited to color/opacity/transform and `prefers-reduced-motion` disables
pulse, equalizer and shimmer. Text contrast on `#0e0e10`: `#efeff1` 16.8:1,
`#adadb8` 8.7:1, `#bf94ff` 8.2:1, `#ff5c5c` 6.4:1, `#00f593` 13.3:1. All colors
come from `:root` tokens; component CSS has no raw hex except the token block.
