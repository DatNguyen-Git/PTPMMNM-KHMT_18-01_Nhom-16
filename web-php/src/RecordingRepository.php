<?php
declare(strict_types=1);

require_once __DIR__ . '/Database.php';
require_once __DIR__ . '/SearchService.php';
require_once __DIR__ . '/Config.php';

final class RecordingRepository
{
    public static function create(array $data): int
    {
        $pdo = Database::pdo();
        $sql = 'INSERT INTO recordings
            (topic_id, title, recorded_at, source_info, consent_confirmed, audio_filename, audio_path, mime_type, duration_sec, status)
            VALUES (:topic_id, :title, :recorded_at, :source_info, :consent_confirmed, :audio_filename, :audio_path, :mime_type, :duration_sec, :status)';
        $stmt = $pdo->prepare($sql);
        $stmt->execute([
            ':topic_id' => (int)$data['topic_id'],
            ':title' => (string)$data['title'],
            ':recorded_at' => (string)$data['recorded_at'],
            ':source_info' => (string)($data['source_info'] ?? ''),
            ':consent_confirmed' => Database::driver() === 'pgsql' ? ((bool)$data['consent_confirmed'] ? 'true' : 'false') : ((bool)$data['consent_confirmed'] ? 1 : 0),
            ':audio_filename' => (string)$data['audio_filename'],
            ':audio_path' => (string)$data['audio_path'],
            ':mime_type' => (string)$data['mime_type'],
            ':duration_sec' => (float)$data['duration_sec'],
            ':status' => (string)($data['status'] ?? 'pending'),
        ]);
        return (int)$pdo->lastInsertId();
    }

    public static function markProcessing(int $id): void
    {
        $stmt = Database::pdo()->prepare("UPDATE recordings SET status = 'processing', error_message = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = :id");
        $stmt->execute([':id' => $id]);
    }

    public static function markError(int $id, string $message): void
    {
        $stmt = Database::pdo()->prepare("UPDATE recordings SET status = 'error', error_message = :msg, updated_at = CURRENT_TIMESTAMP WHERE id = :id");
        $stmt->execute([':msg' => $message, ':id' => $id]);
    }

    public static function updateAsrSuccess(int $id, string $text, array $segments, string $model, int $latencyMs, ?float $durationSec = null): void
    {
        $pdo = Database::pdo();
        $sql = "UPDATE recordings
            SET status = 'done',
                error_message = NULL,
                raw_transcript = :raw_text,
                edited_transcript = CASE WHEN edited_transcript = '' THEN :edited_text ELSE edited_transcript END,
                segments_json = :segments_json,
                asr_model = :asr_model,
                asr_latency_ms = :asr_latency_ms,
                duration_sec = CASE WHEN :dur > 0 THEN :dur2 ELSE duration_sec END,
                updated_at = CURRENT_TIMESTAMP
            WHERE id = :id";
        $stmt = $pdo->prepare($sql);
        $dur = $durationSec ?? 0.0;
        $stmt->execute([
            ':raw_text' => $text,
            ':edited_text' => $text,
            ':segments_json' => json_encode($segments, JSON_UNESCAPED_UNICODE),
            ':asr_model' => $model,
            ':asr_latency_ms' => $latencyMs,
            ':dur' => $dur,
            ':dur2' => $dur,
            ':id' => $id,
        ]);
    }

    public static function updateTranscript(int $id, string $editedTranscript, array $meta = []): ?array
    {
        $fields = [
            'edited_transcript = :edited_transcript',
            'transcript_edited_at = CURRENT_TIMESTAMP',
            "status = CASE WHEN status = 'error' AND :non_empty = 1 THEN 'done' ELSE status END",
            'updated_at = CURRENT_TIMESTAMP',
        ];
        $params = [
            ':edited_transcript' => $editedTranscript,
            ':non_empty' => trim($editedTranscript) !== '' ? 1 : 0,
            ':id' => $id,
        ];
        if (isset($meta['title']) && trim((string)$meta['title']) !== '') {
            $fields[] = 'title = :title';
            $params[':title'] = trim((string)$meta['title']);
        }
        if (isset($meta['topic_id']) && (int)$meta['topic_id'] > 0) {
            $fields[] = 'topic_id = :topic_id';
            $params[':topic_id'] = (int)$meta['topic_id'];
        }
        if (isset($meta['recorded_at']) && trim((string)$meta['recorded_at']) !== '') {
            $fields[] = 'recorded_at = :recorded_at';
            $params[':recorded_at'] = trim((string)$meta['recorded_at']);
        }
        if (array_key_exists('source_info', $meta)) {
            $fields[] = 'source_info = :source_info';
            $params[':source_info'] = trim((string)$meta['source_info']);
        }
        $sql = 'UPDATE recordings SET ' . implode(', ', $fields) . ' WHERE id = :id';
        $stmt = Database::pdo()->prepare($sql);
        $stmt->execute($params);
        return self::find($id);
    }

    public static function find(int $id): ?array
    {
        $sql = 'SELECT r.*, t.name AS topic_name
                FROM recordings r
                JOIN topics t ON t.id = r.topic_id
                WHERE r.id = :id';
        $stmt = Database::pdo()->prepare($sql);
        $stmt->execute([':id' => $id]);
        $row = $stmt->fetch();
        return $row ? self::hydrate($row, '') : null;
    }

    public static function search(string $query = '', ?int $topicId = null): array
    {
        $pdo = Database::pdo();
        $where = [];
        $params = [];
        if ($topicId !== null && $topicId > 0) {
            $where[] = 'r.topic_id = :topic_id';
            $params[':topic_id'] = $topicId;
        }
        $q = trim($query);
        if ($q !== '' && Database::driver() === 'pgsql') {
            $where[] = "(r.transcript_tsv @@ websearch_to_tsquery('simple', :q1) OR r.transcript_tsv @@ websearch_to_tsquery('simple', immutable_unaccent(:q2)) OR r.edited_transcript ILIKE :like1 OR r.title ILIKE :like2)";
            $params[':q1'] = $q;
            $params[':q2'] = $q;
            $params[':like1'] = '%' . $q . '%';
            $params[':like2'] = '%' . $q . '%';
        }
        $sql = 'SELECT r.*, t.name AS topic_name
                FROM recordings r
                JOIN topics t ON t.id = r.topic_id';
        if ($where) {
            $sql .= ' WHERE ' . implode(' AND ', $where);
        }
        $sql .= ' ORDER BY r.id DESC';
        $stmt = $pdo->prepare($sql);
        $stmt->execute($params);
        $rows = $stmt->fetchAll();

        $results = [];
        foreach ($rows as $row) {
            $effectiveText = trim((string)($row['edited_transcript'] ?: $row['raw_transcript']));
            $searchable = trim((string)$row['title'] . ' ' . $effectiveText);
            if ($q !== '' && !SearchService::matchesQuery($searchable, $q)) {
                continue;
            }
            $results[] = self::hydrate($row, $q);
        }
        return $results;
    }

    public static function delete(int $id): bool
    {
        $pdo = Database::pdo();
        $stmt = $pdo->prepare('SELECT id, audio_path FROM recordings WHERE id = :id');
        $stmt->execute([':id' => $id]);
        $row = $stmt->fetch();
        if (!$row) {
            return false;
        }

        $pdo->beginTransaction();
        try {
            $del = $pdo->prepare('DELETE FROM recordings WHERE id = :id');
            $del->execute([':id' => $id]);
            $pdo->commit();
        } catch (Throwable $e) {
            $pdo->rollBack();
            throw $e;
        }

        // Synchronously unlink physical audio file inside storage/audio/
        $audioDir = realpath(Config::storageAudioDir());
        $filePath = realpath((string)$row['audio_path']);
        if ($audioDir !== false && $filePath !== false && str_starts_with($filePath, $audioDir) && is_file($filePath)) {
            @unlink($filePath);
        }
        return true;
    }

    private static function hydrate(array $row, string $query): array
    {
        $base = rtrim(Config::get('APP_BASE_URL', 'http://127.0.0.1:8000'), '/');
        $effective = trim((string)($row['edited_transcript'] !== '' ? $row['edited_transcript'] : $row['raw_transcript']));
        $segments = json_decode((string)($row['segments_json'] ?? '[]'), true);
        if (!is_array($segments)) {
            $segments = [];
        }
        return [
            'id' => (int)$row['id'],
            'topic_id' => (int)$row['topic_id'],
            'topic_name' => (string)($row['topic_name'] ?? ''),
            'title' => (string)$row['title'],
            'recorded_at' => (string)$row['recorded_at'],
            'source_info' => (string)$row['source_info'],
            'consent_confirmed' => (bool)$row['consent_confirmed'],
            'audio_filename' => (string)$row['audio_filename'],
            'mime_type' => (string)$row['mime_type'],
            'duration_sec' => (float)$row['duration_sec'],
            'status' => (string)$row['status'],
            'error_message' => $row['error_message'] !== null ? (string)$row['error_message'] : null,
            'raw_transcript' => (string)$row['raw_transcript'],
            'edited_transcript' => (string)$row['edited_transcript'],
            'effective_transcript' => $effective,
            'segments' => $segments,
            'asr_model' => (string)($row['asr_model'] ?? ''),
            'asr_latency_ms' => (int)($row['asr_latency_ms'] ?? 0),
            'transcript_edited_at' => $row['transcript_edited_at'] !== null ? (string)$row['transcript_edited_at'] : null,
            'snippet_html' => SearchService::buildSnippetHtml($effective, $query),
            'audio_url' => $base . '/audio.php?id=' . (int)$row['id'],
            'detail_url' => $base . '/?recording_id=' . (int)$row['id'],
            'created_at' => (string)$row['created_at'],
            'updated_at' => (string)$row['updated_at'],
        ];
    }
}
