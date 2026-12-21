# Legacy: arut/nginx-rtmp-module

This directory is the upstream nginx-rtmp C module kept for reference. The Rtps
deployment does not build or load it: `Dockerfile` installs MediaMTX and nginx
from packages and never compiles these sources. The live streaming stack is
MediaMTX for RTMP/RTMPS/HLS, nginx for the front gate and dashboard, and
`transcode.sh` for renditions.

Keep the original upstream project at:

- https://github.com/arut/nginx-rtmp-module
- Wiki: https://github.com/arut/nginx-rtmp-module/wiki

License: BSD (see `LICENSE` in this directory), Copyright (c) 2012-2014 Roman
Arutyunyan.

If you want to build and run the C module instead of MediaMTX, the upstream
build steps and `test/` helpers in this directory are the place to start, but
that path is unsupported by `Dockerfile` and `start.sh`.
