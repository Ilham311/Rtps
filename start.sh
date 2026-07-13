#!/bin/sh

# Default to ports if not set by Railway/Zeabur
export PORT="${PORT:-8080}"
export RTMP_PORT="${RTMP_PORT:-1935}"

# Replace variables in the template and output to the actual conf file
envsubst '$PORT,$RTMP_PORT' < /usr/local/nginx/conf/nginx.conf.template > /usr/local/nginx/conf/nginx.conf

# Start NGINX
exec nginx -g "daemon off;"
