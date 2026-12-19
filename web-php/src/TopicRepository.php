<?php
declare(strict_types=1);

require_once __DIR__ . '/Database.php';

final class TopicRepository
{
    public static function all(): array
    {
        $stmt = Database::pdo()->query('SELECT id, name, description, created_at FROM topics ORDER BY id ASC');
        return $stmt->fetchAll();
    }

    public static function find(int $id): ?array
    {
        $stmt = Database::pdo()->prepare('SELECT id, name, description, created_at FROM topics WHERE id = :id');
        $stmt->execute([':id' => $id]);
        $row = $stmt->fetch();
        return $row ?: null;
    }

    public static function create(string $name, string $description = ''): array
    {
        $name = trim($name);
        if ($name === '') {
            throw new InvalidArgumentException('Tên chủ đề không được để trống.');
        }
        $pdo = Database::pdo();
        $stmt = $pdo->prepare('INSERT INTO topics (name, description) VALUES (:name, :description)');
        $stmt->execute([':name' => $name, ':description' => trim($description)]);
        $id = (int)$pdo->lastInsertId();
        return self::find($id) ?? ['id' => $id, 'name' => $name, 'description' => trim($description)];
    }
}
