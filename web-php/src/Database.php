<?php
declare(strict_types=1);

require_once __DIR__ . '/Config.php';

final class Database
{
    private static ?PDO $pdo = null;
    private static string $driver = 'pgsql';

    public static function driver(): string
    {
        self::pdo();
        return self::$driver;
    }

    public static function pdo(): PDO
    {
        if (self::$pdo !== null) {
            return self::$pdo;
        }
        $conn = strtolower(Config::get('DB_CONNECTION', 'pgsql'));
        if ($conn === 'sqlite') {
            self::$driver = 'sqlite';
            $rel = Config::get('DB_SQLITE_PATH', 'storage/voice_archive.sqlite');
            $dbPath = (str_starts_with($rel, '/') || preg_match('/^[A-Za-z]:[\\\/]/', $rel))
                ? $rel
                : Config::repoRoot() . DIRECTORY_SEPARATOR . $rel;
            $dir = dirname($dbPath);
            if (!is_dir($dir)) {
                mkdir($dir, 0775, true);
            }
            $isNew = !is_file($dbPath) || filesize($dbPath) === 0;
            $pdo = new PDO('sqlite:' . $dbPath, null, null, [
                PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
                PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
            ]);
            $pdo->exec('PRAGMA foreign_keys = ON;');
            if ($isNew) {
                $sql = file_get_contents(Config::repoRoot() . '/database/migrations/001_init_sqlite.sql');
                if ($sql !== false) {
                    $pdo->exec($sql);
                }
            }
            self::$pdo = $pdo;
            return self::$pdo;
        }

        self::$driver = 'pgsql';
        $dsn = sprintf(
            'pgsql:host=%s;port=%s;dbname=%s',
            Config::get('DB_HOST', '127.0.0.1'),
            Config::get('DB_PORT', '5432'),
            Config::get('DB_DATABASE', 'voice_archive')
        );
        self::$pdo = new PDO(
            $dsn,
            Config::get('DB_USERNAME', 'voice_user'),
            Config::get('DB_PASSWORD', 'voice_pass'),
            [
                PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
                PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
            ]
        );
        return self::$pdo;
    }
}
