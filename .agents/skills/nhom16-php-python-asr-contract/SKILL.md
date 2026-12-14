---
name: nhom16-php-python-asr-contract
description: Enforces SQL schema and JSON API between PHP and Python ASR for De tai 10.
---
# Nhom 16 PHP-Python ASR Contract
> Upstream: trailofbits/skills (CC BY-SA 4.0)
1. Sync topics and recordings tables with database/migrations/001_init.sql.
2. Retry on timeout updates existing recording.id without inserting duplicates.