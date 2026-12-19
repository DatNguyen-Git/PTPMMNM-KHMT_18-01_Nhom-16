FROM php:8.2-cli
RUN apt-get update && apt-get install -y --no-install-recommends libpq-dev libsqlite3-dev libcurl4-openssl-dev     && docker-php-ext-install pdo pdo_pgsql pdo_sqlite curl fileinfo     && rm -rf /var/lib/apt/lists/*
WORKDIR /var/www/html
COPY . /var/www/html
RUN mkdir -p /var/www/html/storage/audio
EXPOSE 8000
CMD ["php", "-S", "0.0.0.0:8000", "-t", "/var/www/html/web-php/public"]
