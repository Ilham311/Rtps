FROM ubuntu:22.04

# Set environment variables for non-interactive apt installs
ENV DEBIAN_FRONTEND=noninteractive
ENV NGINX_VERSION=1.24.0

# Install build dependencies and tools
RUN apt-get update && \
    apt-get install -y \
        build-essential \
        libpcre3-dev \
        libssl-dev \
        zlib1g-dev \
        wget \
        ffmpeg \
        ca-certificates \
        gettext-base \
        && rm -rf /var/lib/apt/lists/*

# Download and extract NGINX source
WORKDIR /usr/src
RUN wget http://nginx.org/download/nginx-${NGINX_VERSION}.tar.gz && \
    tar -zxf nginx-${NGINX_VERSION}.tar.gz && \
    rm nginx-${NGINX_VERSION}.tar.gz

# Copy the local module source into the image
COPY . /usr/src/nginx-rtmp-module

# Build NGINX with the RTMP module
WORKDIR /usr/src/nginx-${NGINX_VERSION}
RUN ./configure \
        --prefix=/usr/local/nginx \
        --with-http_ssl_module \
        --add-module=/usr/src/nginx-rtmp-module \
        --with-debug && \
    make && \
    make install

# Make NGINX executable available in PATH
ENV PATH="/usr/local/nginx/sbin:${PATH}"

# Add default nginx.conf template and start script
COPY nginx.conf.template /usr/local/nginx/conf/nginx.conf.template
COPY start.sh /start.sh
RUN chmod +x /start.sh

# Expose RTMP and HTTP ports
EXPOSE 1935 8080 1945

# Forward request and error logs to docker log collector
RUN ln -sf /dev/stdout /usr/local/nginx/logs/access.log && \
    ln -sf /dev/stderr /usr/local/nginx/logs/error.log

# Use the start script to inject PORT at runtime
CMD ["/start.sh"]
