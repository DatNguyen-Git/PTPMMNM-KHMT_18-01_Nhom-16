# Stage 1: Build real upstream MIT Scriberr React + Tailwind + WaveSurfer UI
FROM node:20-alpine AS frontend-builder
WORKDIR /frontend
COPY web-frontend/package.json web-frontend/package-lock.json* ./
RUN npm install --legacy-peer-deps
COPY web-frontend/ ./
RUN npx vite build

# Stage 2: PHP 8.2 Runtime serving Scriberr SPA + Topic 10 PHP API + PostgreSQL PDO
FROM php:8.2-cli
RUN apt-get update && apt-get install -y --no-install-recommends libpq-dev libsqlite3-dev libcurl4-openssl-dev \
    && docker-php-ext-install pdo pdo_pgsql pdo_sqlite curl fileinfo \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /var/www/html
COPY . /var/www/html
COPY --from=frontend-builder /frontend/dist /var/www/html/web-php/public/app
RUN mkdir -p /var/www/html/storage/audio
EXPOSE 8000
CMD ["php", "-d", "upload_max_filesize=200M", "-d", "post_max_size=210M", "-d", "memory_limit=512M", "-S", "0.0.0.0:8000", "-t", "/var/www/html/web-php/public", "/var/www/html/web-php/public/router.php"]
