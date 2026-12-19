<?php
declare(strict_types=1);

final class Config
{
    private static ?array $values = null;

    public static function repoRoot(): string
    {
        return dirname(__DIR__, 2);
    }

    public static function storageAudioDir(): string
    {
        $dir = self::repoRoot() . DIRECTORY_SEPARATOR . 'storage' . DIRECTORY_SEPARATOR . 'audio';
        if (!is_dir($dir)) {
            mkdir($dir, 0775, true);
        }
        return $dir;
    }

    public static function load(): array
    {
        if (self::$values !== null) {
            return self::$values;
        }
        $defaults = [
            'DB_CONNECTION' => 'pgsql',
            'DB_HOST' => '127.0.0.1',
            'DB_PORT' => '5432',
            'DB_DATABASE' => 'voice_archive',
            'DB_USERNAME' => 'voice_user',
            'DB_PASSWORD' => 'voice_pass',
            'DB_SQLITE_PATH' => 'storage/voice_archive.sqlite',
            'ASR_SERVICE_URL' => 'http://127.0.0.1:8001',
            'ASR_TIMEOUT_SECONDS' => '30',
            'MAX_AUDIO_DURATION_SEC' => '120',
            'MAX_AUDIO_SIZE_MB' => '20',
            'APP_BASE_URL' => 'http://127.0.0.1:8000',
            'DEFAULT_USER_ROLE' => 'editor',
        ];
        $envFile = self::repoRoot() . DIRECTORY_SEPARATOR . '.env';
        $parsed = [];
        if (is_file($envFile)) {
            foreach (file($envFile, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES) as $line) {
                $trimmed = trim($line);
                if ($trimmed === '' || str_starts_with($trimmed, '#') || !str_contains($trimmed, '=')) {
                    continue;
                }
                [$k, $v] = explode('=', $trimmed, 2);
                $parsed[trim($k)] = trim($v, " \t\n\r\0\x0B\"'");
            }
        }
        $merged = [];
        foreach ($defaults as $k => $def) {
            $envVal = getenv($k);
            if ($envVal !== false && $envVal !== '') {
                $merged[$k] = $envVal;
            } elseif (isset($parsed[$k]) && $parsed[$k] !== '') {
                $merged[$k] = $parsed[$k];
            } else {
                $merged[$k] = $def;
            }
        }
        self::$values = $merged;
        return self::$values;
    }

    public static function get(string $key, string $default = ''): string
    {
        $all = self::load();
        return $all[$key] ?? $default;
    }

    public static function getInt(string $key, int $default = 0): int
    {
        return (int)self::get($key, (string)$default);
    }
}
