# Vendored assets

All files are installed locally so the dashboard makes no CDN request at
runtime. Each was downloaded from the official npm distribution and checked
for zero bytes and HTML error pages. SHA-256 below is from the installed file.

| File | Library | Version | License | Source | SHA-256 |
|---|---|---|---|---|---|
| `hls.min.js` | hls.js | 1.7.5 | Apache-2.0 | `https://cdn.jsdelivr.net/npm/hls.js@1.7.5/dist/hls.min.js` | `99a4302fc2142d36c221ab34a88a0804efe1f4670b4420da8e2a712f4f77d85a` |
| `uplot.min.js` | uPlot (IIFE build) | 1.6.32 | MIT | `https://cdn.jsdelivr.net/npm/uplot@1.6.32/dist/uPlot.iife.min.js` | `19c8d4c6ad88929a79f4ae49d6f7161566dfd0ba3d15cc495e974f787eb78f1f` |
| `uplot.min.css` | uPlot | 1.6.32 | MIT | `https://cdn.jsdelivr.net/npm/uplot@1.6.32/dist/uPlot.min.css` | `df630c6a8d6f8eeaff264b50f73ce5b114f646ffd9a0bb74f049b0a00135fa04` |
| `icons-sprite.svg` | lucide-static (subset) | 0.544.0 | ISC | `https://cdn.jsdelivr.net/npm/lucide-static@0.544.0/icons/<name>.svg` | `2c79aa639fc042771ed9736035b1edf3e3988431b01297b4680ed820a86e7410` |

The uPlot files were also checked against the official npm tarball
(`uplot-1.6.32.tgz`, dist integrity `sha512-KIMVnG68zvu5XXUbC4LQEPnhwOxBuLyW1AHtpm6IKTXImkbLgkMy+jabjLgSLMasNuGGzQm/ep3tOkyTxpiQIw==`)
and are byte-identical.

## Icons

`icons-sprite.svg` is not the full lucide library. It contains only the
symbols this dashboard uses, combined into one `<symbol>` sprite:

activity, arrow-right, check, chevron-right, circle-check, clock, copy, database, eye, eye-off, gauge, info, log-out, maximize, pause, play, radio-tower, refresh-cw, search, server, settings, sliders-horizontal, terminal, triangle-alert, volume-2, volume-x, wifi-off, x.

Each symbol keeps `stroke="currentColor"` and `fill="none"` so it inherits the
CSS color. Add an icon by downloading the single SVG from lucide-static and
appending a `<symbol id="i-<name>">` with the same attributes.

## Not vendored

`mpegts.js` is not included: the deployment serves HLS only. HTTP-FLV and
HTTP-TS are not exposed by MediaMTX 1.22.1 or by the nginx config in
`start.sh`, so a FLV/TS player would be dead code.
