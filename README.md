# Rtps: server live streaming untuk Railway

Rtps menjalankan satu container berisi MediaMTX (engine streaming), nginx (dashboard, watch, auth, dan gerbang RTMP/RTMPS di satu port), dan ffmpeg (transcode multi-bitrate). Konfigurasi diatur dari satu file di `/data/rtps.conf`, dan `start.sh` yang men-generate seluruh config saat start.

Publish lewat RTMP atau RTMPS ke `live/<nama>`. Tonton lewat halaman `/watch` atau playlist HLS di `/hls/live/<nama>/index.m3u8`. Dashboard di `/` menampilkan stream aktif, kualitas, bitrate, dan koneksi RTMP.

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

Format `KEY=VALUE`, satu per baris. Bila file belum ada, `start.sh` menulis template berkomentar. Restart service setelah mengubah.

| Key | Default | Arti |
|---|---|---|
| `RTMP_PORT` | kosong | Port publik RTMP. Kosong berarti ikut `RAILWAY_TCP_APPLICATION_PORT`, lalu 1935. |
| `APP` | `live` | Nama aplikasi pada URL publish. |
| `TRANSCODE_ENABLE` | `1` | Aktifkan transcode rendisi saat stream online. |
| `TRANSCODE_PROFILES` | `720p:1280:720:2500,480p:854:480:1000,360p:640:360:600` | Daftar `nama:lebar:tinggi:kbps`. |
| `RTMPS_ENABLE` | `1` | Sediakan RTMPS di port publik yang sama. |
| `RTMPS_CERT_DAYS` | `3650` | Masa berlaku sertifikat self-signed. |
| `HLS_VARIANT` | `lowLatency` | `lowLatency`, `fmp4`, atau `mpegts`. |
| `STREAM_KEY` | kosong | Bila diisi, publish wajib `?user=publisher&pass=<STREAM_KEY>`. |
| `DASHBOARD_USER` / `DASHBOARD_PASS` | kosong | Basic auth untuk dashboard, `/config.json`, dan `/api/`. |
| `PUBLIC_RTMP_URL` | kosong | Override URL publik, misal `rtmp://stream.contoh.com:1935`. |

Stream key, password dashboard, dan sertifikat tidak pernah ditulis ke `config.json`.

## Endpoint

| Path | Akses | Isi |
|---|---|---|
| `/healthz` | publik | `ok` untuk healthcheck. |
| `/` | auth (bila diaktifkan) | Dashboard broadcast console. |
| `/watch` | publik | Halaman tonton dengan pemilih stream dan kualitas. |
| `/hls/` | publik | Playlist dan segmen HLS (LL-HLS). |
| `/api/streams` | publik | Daftar path untuk halaman watch. |
| `/api/` | auth | API kontrol MediaMTX (`/v3/`). |
| `/config.json` | auth | Konfigurasi publik untuk dashboard. |

## Transcode

Saat stream `live/<nama>` online, MediaMTX menjalankan `transcode.sh`, yang menyalakan ffmpeg untuk tiap profil di `TRANSCODE_PROFILES` dan mem-publish balik sebagai `live/<nama>_<profil>`. Nama rendisi memakai underscore sehingga tidak memicu transcode ulang. Halaman watch menampilkan rendisi sebagai pilihan kualitas. Transcode libx264 memakai CPU; kurangi profil bila instance Railway kecil.

## Catatan

- Healthcheck Railway sebaiknya diarahkan ke `/healthz`.
- RTMPS self-signed memicu peringatan verifikasi di client. Untuk CA lokal, ganti berkas di `/data/certs/rtmps.crt` dan `rtmps.key`.
- Modul C `nginx-rtmp` lama tetap ada di repo sebagai referensi dan tidak dipakai oleh `Dockerfile`. PR #1 (Dockerfile nginx 1.24) digantikan oleh file di repo ini.

## Referensi modul lama

Sisa README ini berasal dari nginx-rtmp-module dan berlaku untuk modul C lama.


### Project blog

  http://nginx-rtmp.blogspot.com

### Wiki manual

  https://github.com/arut/nginx-rtmp-module/wiki/Directives

### Google group

  https://groups.google.com/group/nginx-rtmp

  https://groups.google.com/group/nginx-rtmp-ru (Russian)

### Donation page (Paypal etc)

  http://arut.github.com/nginx-rtmp-module/

### Features

* RTMP/HLS/MPEG-DASH live streaming

* RTMP Video on demand FLV/MP4,
  playing from local filesystem or HTTP

* Stream relay support for distributed
  streaming: push & pull models

* Recording streams in multiple FLVs

* H264/AAC support

* Online transcoding with FFmpeg

* HTTP callbacks (publish/play/record/update etc)

* Running external programs on certain events (exec)

* HTTP control module for recording audio/video and dropping clients

* Advanced buffering techniques
  to keep memory allocations at a minimum
  level for faster streaming and low
  memory footprint

* Proved to work with Wirecast, FMS, Wowza,
  JWPlayer, FlowPlayer, StrobeMediaPlayback,
  ffmpeg, avconv, rtmpdump, flvstreamer
  and many more

* Statistics in XML/XSL in machine- & human-
  readable form

* Linux/FreeBSD/MacOS/Windows

### Build

cd to NGINX source directory & run this:

    ./configure --add-module=/path/to/nginx-rtmp-module
    make
    make install

Several versions of nginx (1.3.14 - 1.5.0) require http_ssl_module to be
added as well:

    ./configure --add-module=/path/to/nginx-rtmp-module --with-http_ssl_module

For building debug version of nginx add `--with-debug`

    ./configure --add-module=/path/to-nginx/rtmp-module --with-debug

[Read more about debug log](https://github.com/arut/nginx-rtmp-module/wiki/Debug-log)

### Windows limitations

Windows support is limited. These features are not supported

* execs
* static pulls
* auto_push

### RTMP URL format

    rtmp://rtmp.example.com/app[/name]

app -  should match one of application {}
         blocks in config

name - interpreted by each application
         can be empty


### Multi-worker live streaming

Module supports multi-worker live
streaming through automatic stream pushing
to nginx workers. This option is toggled with
rtmp_auto_push directive.


### Example nginx.conf

    rtmp {

        server {

            listen 1935;

            chunk_size 4000;

            # TV mode: one publisher, many subscribers
            application mytv {

                # enable live streaming
                live on;

                # record first 1K of stream
                record all;
                record_path /tmp/av;
                record_max_size 1K;

                # append current timestamp to each flv
                record_unique on;

                # publish only from localhost
                allow publish 127.0.0.1;
                deny publish all;

                #allow play all;
            }

            # Transcoding (ffmpeg needed)
            application big {
                live on;

                # On every pusblished stream run this command (ffmpeg)
                # with substitutions: $app/${app}, $name/${name} for application & stream name.
                #
                # This ffmpeg call receives stream from this application &
                # reduces the resolution down to 32x32. The stream is the published to
                # 'small' application (see below) under the same name.
                #
                # ffmpeg can do anything with the stream like video/audio
                # transcoding, resizing, altering container/codec params etc
                #
                # Multiple exec lines can be specified.

                exec ffmpeg -re -i rtmp://localhost:1935/$app/$name -vcodec flv -acodec copy -s 32x32
                            -f flv rtmp://localhost:1935/small/${name};
            }

            application small {
                live on;
                # Video with reduced resolution comes here from ffmpeg
            }

            application webcam {
                live on;

                # Stream from local webcam
                exec_static ffmpeg -f video4linux2 -i /dev/video0 -c:v libx264 -an
                                   -f flv rtmp://localhost:1935/webcam/mystream;
            }

            application mypush {
                live on;

                # Every stream published here
                # is automatically pushed to
                # these two machines
                push rtmp1.example.com;
                push rtmp2.example.com:1934;
            }

            application mypull {
                live on;

                # Pull all streams from remote machine
                # and play locally
                pull rtmp://rtmp3.example.com pageUrl=www.example.com/index.html;
            }

            application mystaticpull {
                live on;

                # Static pull is started at nginx start
                pull rtmp://rtmp4.example.com pageUrl=www.example.com/index.html name=mystream static;
            }

            # video on demand
            application vod {
                play /var/flvs;
            }

            application vod2 {
                play /var/mp4s;
            }

            # Many publishers, many subscribers
            # no checks, no recording
            application videochat {

                live on;

                # The following notifications receive all
                # the session variables as well as
                # particular call arguments in HTTP POST
                # request

                # Make HTTP request & use HTTP retcode
                # to decide whether to allow publishing
                # from this connection or not
                on_publish http://localhost:8080/publish;

                # Same with playing
                on_play http://localhost:8080/play;

                # Publish/play end (repeats on disconnect)
                on_done http://localhost:8080/done;

                # All above mentioned notifications receive
                # standard connect() arguments as well as
                # play/publish ones. If any arguments are sent
                # with GET-style syntax to play & publish
                # these are also included.
                # Example URL:
                #   rtmp://localhost/myapp/mystream?a=b&c=d

                # record 10 video keyframes (no audio) every 2 minutes
                record keyframes;
                record_path /tmp/vc;
                record_max_frames 10;
                record_interval 2m;

                # Async notify about an flv recorded
                on_record_done http://localhost:8080/record_done;

            }


            # HLS

            # For HLS to work please create a directory in tmpfs (/tmp/hls here)
            # for the fragments. The directory contents is served via HTTP (see
            # http{} section in config)
            #
            # Incoming stream must be in H264/AAC. For iPhones use baseline H264
            # profile (see ffmpeg example).
            # This example creates RTMP stream from movie ready for HLS:
            #
            # ffmpeg -loglevel verbose -re -i movie.avi  -vcodec libx264
            #    -vprofile baseline -acodec libmp3lame -ar 44100 -ac 1
            #    -f flv rtmp://localhost:1935/hls/movie
            #
            # If you need to transcode live stream use 'exec' feature.
            #
            application hls {
                live on;
                hls on;
                hls_path /tmp/hls;
            }

            # MPEG-DASH is similar to HLS

            application dash {
                live on;
                dash on;
                dash_path /tmp/dash;
            }
        }
    }

    # HTTP can be used for accessing RTMP stats
    http {

        server {

            listen      8080;

            # This URL provides RTMP statistics in XML
            location /stat {
                rtmp_stat all;

                # Use this stylesheet to view XML as web page
                # in browser
                rtmp_stat_stylesheet stat.xsl;
            }

            location /stat.xsl {
                # XML stylesheet to view RTMP stats.
                # Copy stat.xsl wherever you want
                # and put the full directory path here
                root /path/to/stat.xsl/;
            }

            location /hls {
                # Serve HLS fragments
                types {
                    application/vnd.apple.mpegurl m3u8;
                    video/mp2t ts;
                }
                root /tmp;
                add_header Cache-Control no-cache;
            }

            location /dash {
                # Serve DASH fragments
                root /tmp;
                add_header Cache-Control no-cache;
            }
        }
    }


### Multi-worker streaming example

    rtmp_auto_push on;

    rtmp {
        server {
            listen 1935;

            application mytv {
                live on;
            }
        }
    }
