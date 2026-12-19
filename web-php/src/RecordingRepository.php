<?php
declare(strict_types=1);

require_once __DIR__ . '/Database.php';
require_once __DIR__ . '/SearchService.php';
require_once __DIR__ . '/AsrClient.php';
require_once __DIR__ . '/Config.php';

final class RecordingRepository
{
    private static bool $schemaChecked = false;

    public static function ensureAiColumns(): void
    {
        if (self::$schemaChecked) {
            return;
        }
        self::$schemaChecked = true;
        $pdo = Database::pdo();
        try {
            if (Database::driver() === 'pgsql') {
                $pdo->exec("ALTER TABLE recordings ADD COLUMN IF NOT EXISTS ai_summary TEXT NOT NULL DEFAULT ''");
                $pdo->exec("ALTER TABLE recordings ADD COLUMN IF NOT EXISTS ai_tags TEXT NOT NULL DEFAULT ''");
                $pdo->exec("ALTER TABLE recordings ADD COLUMN IF NOT EXISTS ai_provider VARCHAR(80) NOT NULL DEFAULT ''");
                $pdo->exec("ALTER TABLE recordings ADD COLUMN IF NOT EXISTS denoise_applied BOOLEAN NOT NULL DEFAULT FALSE");
            } else {
                $cols = array_column($pdo->query('PRAGMA table_info(recordings)')->fetchAll(), 'name');
                if (!in_array('ai_summary', $cols, true)) {
                    $pdo->exec("ALTER TABLE recordings ADD COLUMN ai_summary TEXT NOT NULL DEFAULT ''");
                }
                if (!in_array('ai_tags', $cols, true)) {
                    $pdo->exec("ALTER TABLE recordings ADD COLUMN ai_tags TEXT NOT NULL DEFAULT ''");
                }
                if (!in_array('ai_provider', $cols, true)) {
                    $pdo->exec("ALTER TABLE recordings ADD COLUMN ai_provider TEXT NOT NULL DEFAULT ''");
                }
                if (!in_array('denoise_applied', $cols, true)) {
                    $pdo->exec("ALTER TABLE recordings ADD COLUMN denoise_applied INTEGER NOT NULL DEFAULT 0");
                }
            }
        } catch (Throwable $e) {
            // Non-fatal if columns already exist
        }
    }

    public static function create(array $data): int
    {
        self::ensureAiColumns();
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

    public static function updateAsrSuccess(
        int $id,
        string $text,
        array $segments,
        string $model,
        int $latencyMs,
        ?float $durationSec = null,
        bool $denoiseApplied = false
    ): void {
        self::ensureAiColumns();
        $pdo = Database::pdo();
        $sql = "UPDATE recordings
            SET status = 'done',
                error_message = NULL,
                raw_transcript = :raw_text,
                edited_transcript = CASE WHEN edited_transcript = '' THEN :edited_text ELSE edited_transcript END,
                segments_json = :segments_json,
                asr_model = :asr_model,
                asr_latency_ms = :asr_latency_ms,
                denoise_applied = :denoise_applied,
                duration_sec = CASE WHEN CAST(:dur AS NUMERIC) > 0 THEN CAST(:dur2 AS NUMERIC) ELSE duration_sec END,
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
            ':denoise_applied' => Database::driver() === 'pgsql' ? ($denoiseApplied ? 'true' : 'false') : ($denoiseApplied ? 1 : 0),
            ':dur' => $dur,
            ':dur2' => $dur,
            ':id' => $id,
        ]);
    }

    public static function updateAiInsights(int $id, string $summary, array $tags, string $provider): ?array
    {
        self::ensureAiColumns();
        $tagStr = implode(', ', array_filter(array_map('trim', $tags)));
        $stmt = Database::pdo()->prepare(
            'UPDATE recordings SET ai_summary = :summary, ai_tags = :tags, ai_provider = :provider, updated_at = CURRENT_TIMESTAMP WHERE id = :id'
        );
        $stmt->execute([
            ':summary' => trim($summary),
            ':tags' => $tagStr,
            ':provider' => trim($provider),
            ':id' => $id,
        ]);
        return self::find($id);
    }

    public static function updateTranscript(int $id, string $editedTranscript, array $meta = []): ?array
    {
        self::ensureAiColumns();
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
        if (array_key_exists('ai_tags', $meta)) {
            $fields[] = 'ai_tags = :ai_tags';
            $params[':ai_tags'] = trim((string)$meta['ai_tags']);
        }
        $sql = 'UPDATE recordings SET ' . implode(', ', $fields) . ' WHERE id = :id';
        $stmt = Database::pdo()->prepare($sql);
        $stmt->execute($params);
        return self::find($id);
    }


    public static function updateSegment(int $id, int $index, string $newText): ?array
    {
        self::ensureAiColumns();
        $rec = self::find($id);
        if (!$rec) {
            return null;
        }
        $segs = $rec['segments'];
        if (!isset($segs[$index])) {
            throw new InvalidArgumentException('Không tìm thấy phân đoạn #' . $index);
        }
        $segs[$index]['text'] = trim($newText);
        $fullText = trim(implode(' ', array_map(fn($s) => trim((string)($s['text'] ?? '')), $segs)));
        $stmt = Database::pdo()->prepare(
            'UPDATE recordings SET segments_json = :segs, edited_transcript = :edited, transcript_edited_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = :id'
        );
        $stmt->execute([
            ':segs' => json_encode($segs, JSON_UNESCAPED_UNICODE),
            ':edited' => $fullText,
            ':id' => $id,
        ]);
        return self::find($id);
    }

    public static function renameSpeaker(int $id, string $oldSpeaker, string $newSpeaker): ?array
    {
        self::ensureAiColumns();
        $rec = self::find($id);
        if (!$rec) {
            return null;
        }
        $oldClean = trim($oldSpeaker);
        $newClean = trim($newSpeaker);
        if ($oldClean === '' || $newClean === '') {
            throw new InvalidArgumentException('Tên người nói cũ và mới không được để trống.');
        }
        $segs = $rec['segments'];
        foreach ($segs as &$s) {
            if (trim((string)($s['speaker'] ?? '')) === $oldClean) {
                $s['speaker'] = $newClean;
            }
        }
        unset($s);
        $stmt = Database::pdo()->prepare('UPDATE recordings SET segments_json = :segs, updated_at = CURRENT_TIMESTAMP WHERE id = :id');
        $stmt->execute([
            ':segs' => json_encode($segs, JSON_UNESCAPED_UNICODE),
            ':id' => $id,
        ]);
        return self::find($id);
    }

    public static function find(int $id): ?array
    {
        self::ensureAiColumns();
        $sql = 'SELECT r.*, t.name AS topic_name
                FROM recordings r
                JOIN topics t ON t.id = r.topic_id
                WHERE r.id = :id';
        $stmt = Database::pdo()->prepare($sql);
        $stmt->execute([':id' => $id]);
        $row = $stmt->fetch();
        return $row ? self::hydrate($row, '') : null;
    }

    public static function search(
        string $query = '',
        ?int $topicId = null,
        string $sort = 'newest',
        string $statusFilter = '',
        string $tagFilter = '',
        string $mode = 'keyword'
    ): array {
        self::ensureAiColumns();
        $pdo = Database::pdo();
        $where = [];
        $params = [];
        if ($topicId !== null && $topicId > 0) {
            $where[] = 'r.topic_id = :topic_id';
            $params[':topic_id'] = $topicId;
        }
        if (in_array($statusFilter, ['pending', 'processing', 'done', 'error'], true)) {
            $where[] = 'r.status = :status';
            $params[':status'] = $statusFilter;
        }
        $tagClean = trim($tagFilter);
        if ($tagClean !== '') {
            $where[] = 'LOWER(r.ai_tags) LIKE :tag_like';
            $params[':tag_like'] = '%' . mb_strtolower($tagClean, 'UTF-8') . '%';
        }

        $orderSql = match ($sort) {
            'oldest' => 'r.id ASC',
            'duration_desc' => 'r.duration_sec DESC, r.id DESC',
            'duration_asc' => 'r.duration_sec ASC, r.id DESC',
            'title_asc' => 'r.title ASC, r.id DESC',
            default => 'r.id DESC',
        };

        $sql = 'SELECT r.*, t.name AS topic_name
                FROM recordings r
                JOIN topics t ON t.id = r.topic_id';
        if ($where) {
            $sql .= ' WHERE ' . implode(' AND ', $where);
        }
        $sql .= ' ORDER BY ' . $orderSql;
        $stmt = $pdo->prepare($sql);
        $stmt->execute($params);
        $rows = $stmt->fetchAll();

        $q = trim($query);
        $results = [];
        $matchedIds = [];
        foreach ($rows as $row) {
            $effectiveText = trim((string)($row['edited_transcript'] ?: $row['raw_transcript']));
            $searchable = trim((string)$row['title'] . ' ' . (string)($row['ai_tags'] ?? '') . ' ' . $effectiveText);
            if ($q !== '' && !SearchService::matchesQuery($searchable, $q)) {
                continue;
            }
            $item = self::hydrate($row, $q);
            $item['relevance_score'] = 1.0;
            $results[] = $item;
            $matchedIds[(int)$row['id']] = true;
        }

        // Hybrid AI semantic search augmentation when mode=hybrid and query is non-empty
        if ($q !== '' && $mode === 'hybrid' && count($rows) > 0) {
            $docs = [];
            $rowById = [];
            foreach ($rows as $row) {
                $rid = (int)$row['id'];
                $rowById[$rid] = $row;
                $docs[] = [
                    'id' => $rid,
                    'title' => (string)$row['title'],
                    'tags' => (string)($row['ai_tags'] ?? ''),
                    'summary' => (string)($row['ai_summary'] ?? ''),
                    'text' => trim((string)($row['edited_transcript'] ?: $row['raw_transcript'])),
                ];
            }
            $sem = AsrClient::semanticRank($q, $docs);
            if ($sem['ok'] && isset($sem['data']['matches']) && is_array($sem['data']['matches'])) {
                foreach ($sem['data']['matches'] as $m) {
                    $mid = (int)($m['id'] ?? 0);
                    $sc = (float)($m['score'] ?? 0);
                    if ($mid > 0 && !isset($matchedIds[$mid]) && isset($rowById[$mid])) {
                        $item = self::hydrate($rowById[$mid], $q);
                        $item['relevance_score'] = $sc;
                        $results[] = $item;
                        $matchedIds[$mid] = true;
                    }
                }
            }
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

        $audioDir = realpath(Config::storageAudioDir());
        $filePath = realpath((string)$row['audio_path']);
        if ($audioDir !== false && $filePath !== false && str_starts_with($filePath, $audioDir) && is_file($filePath)) {
            @unlink($filePath);
            @unlink($filePath . '.enhanced.wav');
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
        $tagsRaw = trim((string)($row['ai_tags'] ?? ''));
        $tagsList = $tagsRaw !== '' ? array_values(array_filter(array_map('trim', explode(',', $tagsRaw)))) : [];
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
            'ai_summary' => (string)($row['ai_summary'] ?? ''),
            'ai_tags' => $tagsList,
            'ai_provider' => (string)($row['ai_provider'] ?? ''),
            'denoise_applied' => (bool)($row['denoise_applied'] ?? false),
            'transcript_edited_at' => $row['transcript_edited_at'] !== null ? (string)$row['transcript_edited_at'] : null,
            'snippet_html' => SearchService::buildSnippetHtml($effective, $query),
            'audio_url' => $base . '/audio.php?id=' . (int)$row['id'],
            'media_type' => (str_starts_with((string)($row['mime_type'] ?? ''), 'video/')
                ? 'video'
                : (preg_match('/(?:youtube\.com|youtu\.be)/i', (string)($row['source_info'] ?? ''))
                    ? 'youtube'
                    : (str_starts_with((string)($row['source_info'] ?? ''), 'Live PiP') ? 'live' : 'audio'))),
            'youtube_id' => (preg_match('/(?:v=|youtu\.be\/|shorts\/|embed\/)([A-Za-z0-9_-]{11})/', (string)($row['source_info'] ?? ''), $ym) ? $ym[1] : ''),
            'detail_url' => $base . '/audio/' . (int)$row['id'],
            'created_at' => (string)$row['created_at'],
            'updated_at' => (string)$row['updated_at'],
        ];
    }
}
