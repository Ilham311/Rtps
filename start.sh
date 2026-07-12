#!/bin/sh

# Default to port 8080 if PORT is not set by Railway/Zeabur
export PORT="${PORT:-8080}"

# Replace variables in the template and output to the actual conf file
envsubst '$PORT' < /usr/local/nginx/conf/nginx.conf.template > /usr/local/nginx/conf/nginx.conf

# Start NGINX
exec nginx -g "daemon off;"
