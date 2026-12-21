# Rtps: server live streaming untuk Railway

Rtps menjalankan satu container berisi MediaMTX (engine streaming), nginx (dashboard, watch, auth, dan gerbang RTMP/RTMPS di satu port), dan ffmpeg (transcode multi-bitrate). Konfigurasi diatur dari satu file di `/data/rtps.conf`, dan `start.sh` yang men-generate seluruh config saat start.

Publish lewat RTMP atau RTMPS ke `live/<nama>`. Tonton lewat halaman `/watch` atau playlist HLS di `/hls/live/<nama>/index.m3u8`. Dashboard di `/` menampilkan stream aktif, kualitas, bitrate, riwayat sinyal, aktivitas, dan koneksi. Halaman `/watch` live-only: tanpa seek, rewind, atau kontrol kecepatan, dan pemutar selalu dikunci ke live edge. Rekaman di panel Playback tetap bisa di-seek.

## Deploy ke Railway

1. Push repo ini ke GitHub, lalu buat service di Railway dari repo. Railway menemukan `Dockerfile` dan membangunnya.
2. HTTP memakai `PORT` dari Railway secara otomatis. Buka Settings, Networking, lalu Generate Domain untuk dashboard.
3. RTMP butuh TCP proxy. Di Settings, Networking, tambahkan TCP Proxy dengan application port `1935`. Lewat CLI:

   ```
   railway tcp-proxy create --port 1935
   ```

   Port internal publik ikut nilai TCP proxy; tidak perlu menyetel port di config.
4. Buka dashboard. Panel Publish menampilkan URL `rtmp://` dan `rtmps://` dari variabel Railway (`RAILWAY_TCP_PROXY_DOMAIN`, `RAILWAY_TCP_PROXY_PORT`). Bila custom domain TCP dipakai, isi `PUBLIC_RTMP_URL` di `/data/rtps.conf`.
5. Publish contoh:

   ```
   ffmpeg -re -i input.mp4 -c:v libx264 -preset veryfast -tune zerolatency -c:a aac -f flv rtmp://<host>:<port>/live/demo
   ```

   RTMPS memakai skema `rtmps://` dan sertifikat self-signed. ffmpeg butuh `-tls_verify 0`. OBS menolak sertifikat self-signed, jadi untuk OBS pakai RTMP atau pasang sertifikat yang dipercaya.
6. Tonton di `https://<domain>/watch` atau `https://<domain>/hls/live/demo/index.m3u8`.

Volume `/data` disarankan supaya `/data/rtps.conf` dan sertifikat RTMPS bertahan setelah redeploy.

## Konfigurasi `/data/rtps.conf`

Format `KEY=VALUE`, satu per baris. Bila file belum ada, `start.sh` menulis template berkomentar. Restart service setelah mengubah setting yang dibaca `start.sh`; parameter transcode berlaku untuk stream berikutnya.

| Key | Default | Arti |
|---|---|---|
| `RTMP_PORT` | kosong | Port publik RTMP. Kosong berarti ikut `RAILWAY_TCP_APPLICATION_PORT`, lalu 1935. |
| `APP` | `live` | Nama aplikasi pada URL publish. |
| `TRANSCODE_ENABLE` | `1` | Aktifkan transcode rendisi saat stream online. |
| `TRANSCODE_PROFILES` | `1080p:1920:1080:6000,720p:1280:720:2500,480p:854:480:1000,360p:640:360:600` | Daftar `nama:lebar:tinggi:kbps`. |
| `RTMPS_ENABLE` | `1` | Sediakan RTMPS di port publik yang sama. |
| `RTMPS_CERT_DAYS` | `3650` | Masa berlaku sertifikat self-signed. |
| `HLS_VARIANT` | `lowLatency` | `lowLatency`, `fmp4`, atau `mpegts`. |
| `HLS_SEGMENT_DURATION` | `1s` | Durasi minimum segmen HLS. Segmen membesar mengikuti jarak keyframe. |
| `HLS_SEGMENT_COUNT` | `7` | Jumlah segmen HLS yang disimpan. |
| `HLS_PART_DURATION` | `200ms` | Durasi minimum part LL-HLS. Lebih kecil berarti latensi lebih rendah. |
| `HLS_SEGMENT_MAX_SIZE` | `50M` | Batas ukuran satu segmen, untuk menahan penggunaan RAM. |
| `HLS_DIRECTORY` | kosong | Kosong berarti segmen di RAM. Path absolut memindahkannya ke disk. |
| `HLS_ALWAYS_REMUX` | `1` | Selalu siapkan HLS walau belum ada penonton. |
| `RECORD_PATH` | `/data/recordings` | Direktori rekaman. Bila `/data` tidak bisa ditulis, jatuh ke `/tmp/recordings`. |
| `AUTO_SECRETS` | `1` | Boot pertama mengisi `STREAM_KEY`, `DASHBOARD_USER=admin`, dan `DASHBOARD_PASS` acak bila kosong. `0` membiarkannya kosong. |
| `STREAM_KEY` | kosong | Bila diisi, publish wajib `?user=publisher&pass=<STREAM_KEY>`. |
| `DASHBOARD_USER` / `DASHBOARD_PASS` | kosong | Login halaman `/login` (session cookie) untuk dashboard, config, `/config.json`, dan `/api/`. |
| `PUBLIC_RTMP_URL` | kosong | Override URL publik, misal `rtmp://stream.contoh.com:1935`. |

Stream key, password dashboard, dan sertifikat tidak pernah ditulis ke `config.json` atau `watch-config.json`.

## Keamanan otomatis

Dengan `AUTO_SECRETS=1` (bawaan), boot pertama membuat `STREAM_KEY` 32 karakter
dan login dashboard `admin` dengan password 24 karakter, lalu menulisnya ke
`/data/rtps.conf` dan mencetaknya **sekali** ke log (`rtps: secret dibuat ...`).
Nilai yang sudah ada tidak diubah dan tidak dicetak lagi. Pasang volume `/data`
supaya secret dan sertifikat bertahan setelah redeploy; tanpa volume semua
secret dibuat ulang setiap start. Untuk menonaktifkan, set `AUTO_SECRETS=0`.
Rotasi stream key bisa lewat dashboard (`Player` / `Stream key`).

Nginx mengirim CSP, `X-Content-Type-Options`, `Referrer-Policy`,
`X-Frame-Options` atau `frame-ancestors` sesuai halaman, `Permissions-Policy`,
dan HSTS. Login dibatasi 5 percobaan gagal per username dan alamat remote dalam
10 menit. Respons teks (CSS, JS, JSON, SVG) dikompres dengan gzip.

## Endpoint

| Path | Akses | Isi |
|---|---|---|
| `/healthz` | publik | `ok` untuk healthcheck. Proxy ke `/v3/info`, jadi `503` selama engine belum siap. |
| `/` | auth (bila diaktifkan) | Dashboard broadcast console. |
| `/watch` | publik | Halaman tonton live-only dengan pemilih stream dan kualitas. |
| `/hls/` | publik | Playlist dan segmen HLS (LL-HLS). |
| `/api/streams` | publik | Daftar stream minimal untuk halaman watch dan runtime config. |
| `/api/rtps/status` | publik | Ringkasan telemetry tanpa secret. |
| `/watch-config.json` | publik | Konfigurasi minimal untuk halaman watch. |
| `/api/` | auth | API kontrol MediaMTX (`/v3/`). |
| `/config.json` | auth | Konfigurasi dashboard dan config editor, tanpa secret. |
| `/api/rtps/config` | auth | Baca/tulis `/data/rtps.conf` (GET/PUT) dengan validasi key. |
| `/api/rtps/recordings` | auth | Daftar rekaman di `RECORD_PATH`, dengan penjaga path traversal. |
| `/login` | publik | Halaman masuk (session cookie). |
| `/api/rtps/session` | publik | Status sesi saat ini. |
| `/api/rtps/login` | publik (POST) | Masuk dengan `DASHBOARD_USER` / `DASHBOARD_PASS`. |
| `/api/rtps/logout` | publik (POST) | Keluar dan hapus sesi. |

## Transcode

Saat stream `live/<nama>` online, MediaMTX menjalankan `transcode.sh`, yang menyalakan ffmpeg untuk tiap profil di `TRANSCODE_PROFILES` dan mem-publish balik sebagai `live/<nama>_<profil>`. Nama rendisi memakai underscore sehingga tidak memicu transcode ulang. Halaman watch menampilkan rendisi sebagai pilihan kualitas. Transcode libx264 memakai CPU; kurangi profil bila instance Railway kecil.

## Catatan

- Healthcheck Railway sebaiknya diarahkan ke `/healthz`.
- RTMPS self-signed memicu peringatan verifikasi di client. Untuk CA lokal, ganti berkas di `/data/certs/rtmps.crt` dan `rtmps.key`.
- Rencana kerja ada di `ROADMAP.md`. Uji asap ada di `test/smoke.sh`.

## Shortcut keyboard

Dashboard dan Config mendukung `Ctrl/Cmd+K` untuk command palette, `/` untuk
fokus pencarian, `?` untuk daftar shortcut, `R` untuk memuat ulang data di
dashboard, dan `Ctrl/Cmd+S` untuk menyimpan perubahan di Config. Watch page
mendukung `Spasi` untuk play/pause, `M` untuk mute, dan `F` untuk layar penuh.
