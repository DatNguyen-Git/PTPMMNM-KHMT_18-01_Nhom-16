<?php
declare(strict_types=1);

require_once __DIR__ . '/Database.php';

final class ScheduleRepository
{
    private static bool $ensured = false;

    public static function ensureTable(): void
    {
        if (self::$ensured) {
            return;
        }
        self::$ensured = true;
        $pdo = Database::pdo();
        if (Database::driver() === 'pgsql') {
            $pdo->exec("CREATE TABLE IF NOT EXISTS schedules (
                id SERIAL PRIMARY KEY,
                title VARCHAR(255) NOT NULL,
                platform VARCHAR(60) NOT NULL DEFAULT 'Google Meet',
                meeting_url VARCHAR(500) NOT NULL DEFAULT '',
                scheduled_at VARCHAR(40) NOT NULL,
                duration_min INTEGER NOT NULL DEFAULT 30,
                notes TEXT NOT NULL DEFAULT '',
                status VARCHAR(20) NOT NULL DEFAULT 'upcoming',
                created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
            )");
        } else {
            $pdo->exec("CREATE TABLE IF NOT EXISTS schedules (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                title TEXT NOT NULL,
                platform TEXT NOT NULL DEFAULT 'Google Meet',
                meeting_url TEXT NOT NULL DEFAULT '',
                scheduled_at TEXT NOT NULL,
                duration_min INTEGER NOT NULL DEFAULT 30,
                notes TEXT NOT NULL DEFAULT '',
                status TEXT NOT NULL DEFAULT 'upcoming',
                created_at TEXT NOT NULL DEFAULT (datetime('now'))
            )");
        }
    }

    public static function all(): array
    {
        self::ensureTable();
        return Database::pdo()->query('SELECT * FROM schedules ORDER BY scheduled_at ASC, id DESC')->fetchAll();
    }

    public static function create(array $in): array
    {
        self::ensureTable();
        $title = trim((string)($in['title'] ?? ''));
        if ($title === '') {
            throw new InvalidArgumentException('Vui lòng nhập tiêu đề lịch hẹn.');
        }
        $pdo = Database::pdo();
        $stmt = $pdo->prepare('INSERT INTO schedules (title, platform, meeting_url, scheduled_at, duration_min, notes, status)
            VALUES (:title, :platform, :url, :at, :dur, :notes, :status)');
        $stmt->execute([
            ':title' => $title,
            ':platform' => trim((string)($in['platform'] ?? 'Google Meet')),
            ':url' => trim((string)($in['meeting_url'] ?? '')),
            ':at' => trim((string)($in['scheduled_at'] ?? date('Y-m-d\TH:i'))),
            ':dur' => max(5, (int)($in['duration_min'] ?? 30)),
            ':notes' => trim((string)($in['notes'] ?? '')),
            ':status' => 'upcoming',
        ]);
        $id = (int)$pdo->lastInsertId();
        $row = $pdo->prepare('SELECT * FROM schedules WHERE id = :id');
        $row->execute([':id' => $id]);
        return $row->fetch() ?: ['id' => $id, 'title' => $title];
    }

    public static function updateStatus(int $id, string $status): bool
    {
        self::ensureTable();
        $stmt = Database::pdo()->prepare('UPDATE schedules SET status = :st WHERE id = :id');
        $stmt->execute([':st' => $status, ':id' => $id]);
        return $stmt->rowCount() > 0;
    }

    public static function delete(int $id): bool
    {
        self::ensureTable();
        $stmt = Database::pdo()->prepare('DELETE FROM schedules WHERE id = :id');
        $stmt->execute([':id' => $id]);
        return $stmt->rowCount() > 0;
    }
}
