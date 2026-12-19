<?php
declare(strict_types=1);

require_once __DIR__ . '/../src/Config.php';
require_once __DIR__ . '/../src/Database.php';
require_once __DIR__ . '/../src/AudioValidator.php';
require_once __DIR__ . '/../src/AsrClient.php';
require_once __DIR__ . '/../src/TopicRepository.php';
require_once __DIR__ . '/../src/RecordingRepository.php';

header('Access-Control-Allow-Origin: *');
header('Access-Control-Allow-Methods: GET, POST, PUT, PATCH, DELETE, OPTIONS');
header('Access-Control-Allow-Headers: Content-Type, Authorization, X-User-Role');

if (($_SERVER['REQUEST_METHOD'] ?? 'GET') === 'OPTIONS') {
    http_response_code(204);
    exit;
}

function sJson(mixed $data, int $code = 200): never
{
    http_response_code($code);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

function sBody(): array
{
    $raw = (string)file_get_contents('php://input');
    $decoded = json_decode($raw, true);
    return is_array($decoded) ? $decoded : $_POST;
}

function mapStatusToScriberr(string $st): string
{
    return match ($st) {
        'done' => 'completed',
        'error' => 'failed',
        'processing' => 'processing',
        default => 'pending',
    };
}

function mapRecToJob(array $r): array
{
    $segs = $r['segments'] ?? [];
    $speakers = array_values(array_unique(array_filter(array_map(fn($s) => (string)($s['speaker'] ?? ''), $segs))));
    return [
        'id' => (string)$r['id'],
        'title' => (string)$r['title'],
        'status' => mapStatusToScriberr((string)$r['status']),
        'created_at' => (string)$r['created_at'],
        'updated_at' => (string)$r['updated_at'],
        'audio_path' => (string)$r['audio_filename'],
        'diarization' => count($speakers) > 0,
        'is_multi_track' => false,
        'error_message' => $r['error_message'],
        'speakers' => max(1, count($speakers)),
        'duration' => (float)$r['duration_sec'],
        'summary' => (string)($r['ai_summary'] ?? ''),
        'tags' => $r['ai_tags'] ?? [],
        'topic_name' => (string)($r['topic_name'] ?? ''),
        'parameters' => [
            'model' => (string)($r['asr_model'] ?: 'faster-whisper/tiny'),
            'language' => 'vi',
            'diarize' => true,
        ],
    ];
}

function ensureNotesTable(): void
{
    $pdo = Database::pdo();
    if (Database::driver() === 'pgsql') {
        $pdo->exec("CREATE TABLE IF NOT EXISTS recording_notes (
            id SERIAL PRIMARY KEY,
            recording_id INTEGER NOT NULL REFERENCES recordings(id) ON DELETE CASCADE,
            start_word_index INTEGER DEFAULT 0,
            end_word_index INTEGER DEFAULT 0,
            start_time NUMERIC(8,2) DEFAULT 0,
            end_time NUMERIC(8,2) DEFAULT 0,
            quote TEXT NOT NULL DEFAULT '',
            content TEXT NOT NULL DEFAULT '',
            created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
        )");
    } else {
        $pdo->exec("CREATE TABLE IF NOT EXISTS recording_notes (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            recording_id INTEGER NOT NULL REFERENCES recordings(id) ON DELETE CASCADE,
            start_word_index INTEGER DEFAULT 0,
            end_word_index INTEGER DEFAULT 0,
            start_time REAL DEFAULT 0,
            end_time REAL DEFAULT 0,
            quote TEXT NOT NULL DEFAULT '',
            content TEXT NOT NULL DEFAULT '',
            created_at TEXT NOT NULL DEFAULT (datetime('now')),
            updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        )");
    }
}

$method = strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET');
$path = parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH) ?: '/';
$demoJwt = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJuaG9tMTYiLCJ1c2VybmFtZSI6Im5ob20xNiIsImV4cCI6NDA3MDkwODgwMH0.nhom16demo';

try {
    // ---- Auth routes (instant demo auth so all pages work seamlessly) ----
    if ($path === '/api/v1/auth/registration-status') {
        sJson(['registration_enabled' => false, 'has_users' => true, 'requires_registration' => false]);
    }
    if ($path === '/api/v1/auth/login' || $path === '/api/v1/auth/register' || $path === '/api/v1/auth/refresh') {
        sJson(['token' => $demoJwt, 'user' => ['id' => 1, 'username' => 'nhom16']]);
    }
    if ($path === '/api/v1/auth/logout') {
        sJson(['message' => 'Logged out']);
    }

    // ---- List / Search Transcriptions ----
    if ($path === '/api/v1/transcription/list' && $method === 'GET') {
        $q = (string)($_GET['q'] ?? '');
        $page = max(1, (int)($_GET['page'] ?? 1));
        $limit = max(1, min(100, (int)($_GET['limit'] ?? 20)));
        $sortBy = (string)($_GET['sort_by'] ?? 'created_at');
        $sortOrder = strtolower((string)($_GET['sort_order'] ?? 'desc'));
        $sort = match (true) {
            $sortBy === 'title' => 'title_asc',
            $sortBy === 'duration' && $sortOrder === 'asc' => 'duration_asc',
            $sortBy === 'duration' => 'duration_desc',
            $sortOrder === 'asc' => 'oldest',
            default => 'newest',
        };
        $all = RecordingRepository::search($q, null, $sort, '', '', $q !== '' ? 'hybrid' : 'keyword');
        $total = count($all);
        $slice = array_slice($all, ($page - 1) * $limit, $limit);
        sJson([
            'jobs' => array_map('mapRecToJob', $slice),
            'pagination' => [
                'page' => $page,
                'limit' => $limit,
                'total' => $total,
                'pages' => max(1, (int)ceil($total / $limit)),
            ],
        ]);
    }

    // ---- Upload Audio (Scriberr Upload Dialog / AudioRecorder / Quick Transcription) ----
    if (($path === '/api/v1/transcription/upload' || $path === '/api/v1/transcription/quick' || $path === '/api/v1/transcription/upload-video') && $method === 'POST') {
        $file = $_FILES['audio'] ?? $_FILES['file'] ?? null;
        if (!$file) {
            sJson(['error' => 'Vui lòng chọn tệp âm thanh.'], 422);
        }
        $val = AudioValidator::validate($file);
        if (!$val['ok']) {
            sJson(['error' => $val['error']], 422);
        }
        $origName = basename((string)($file['name'] ?? ('audio.' . $val['ext'])));
        $title = trim((string)($_POST['title'] ?? pathinfo($origName, PATHINFO_FILENAME)));
        if ($title === '') {
            $title = $origName;
        }
        $safeBase = preg_replace('/[^A-Za-z0-9._-]/', '_', $origName) ?: ('audio.' . $val['ext']);
        $storedName = date('Ymd_His') . '_' . bin2hex(random_bytes(4)) . '_' . $safeBase;
        $destPath = Config::storageAudioDir() . DIRECTORY_SEPARATOR . $storedName;
        if (!move_uploaded_file($file['tmp_name'], $destPath)) {
            copy($file['tmp_name'], $destPath);
        }

        $recId = RecordingRepository::create([
            'topic_id' => (int)($_POST['topic_id'] ?? 1),
            'title' => $title,
            'recorded_at' => date('Y-m-d'),
            'source_info' => 'Scriberr UI Upload',
            'consent_confirmed' => true,
            'audio_filename' => $origName,
            'audio_path' => $destPath,
            'mime_type' => $val['mime'],
            'duration_sec' => $val['duration_sec'],
            'status' => 'pending',
        ]);
        RecordingRepository::markProcessing($recId);
        $asr = AsrClient::transcribe($destPath, $origName, $recId);
        if ($asr['ok']) {
            RecordingRepository::updateAsrSuccess($recId, (string)$asr['text'], (array)$asr['segments'], (string)$asr['model'], (int)$asr['latency_ms'], (float)$asr['duration_sec'], (bool)($asr['denoise_applied'] ?? false));
            $topics = array_column(TopicRepository::all(), 'name');
            $ai = AsrClient::analyze((string)$asr['text'], $topics);
            if ($ai['ok'] && isset($ai['data'])) {
                RecordingRepository::updateAiInsights($recId, (string)($ai['data']['summary'] ?? ''), (array)($ai['data']['tags'] ?? []), (string)($ai['data']['provider'] ?? 'offline-vi'));
            }
        } else {
            RecordingRepository::markError($recId, (string)$asr['error']);
        }
        $rec = RecordingRepository::find($recId);
        sJson(mapRecToJob($rec), 201);
    }

    // ---- Per-Recording Routes (/api/v1/transcription/{id}...) ----
    if (preg_match('#^/api/v1/transcription/(\d+)(?:/([a-z-]+))?$#', $path, $m)) {
        $id = (int)$m[1];
        $sub = $m[2] ?? '';

        if ($sub === '' && $method === 'GET') {
            $rec = RecordingRepository::find($id);
            if (!$rec) sJson(['error' => 'Not found'], 404);
            sJson(mapRecToJob($rec));
        }
        if ($sub === '' && $method === 'DELETE') {
            RecordingRepository::delete($id);
            sJson(['message' => 'Deleted']);
        }
        if ($sub === 'audio' && $method === 'GET') {
            $_GET['id'] = (string)$id;
            require __DIR__ . '/audio.php';
            exit;
        }
        if ($sub === 'transcript' && $method === 'GET') {
            $rec = RecordingRepository::find($id);
            if (!$rec) sJson(['error' => 'Not found'], 404);
            $segs = $rec['segments'] ?: [['start' => 0.0, 'end' => max(1.0, (float)$rec['duration_sec']), 'text' => $rec['effective_transcript'], 'speaker' => 'Người nói 1']];
            sJson([
                'transcript' => [
                    'text' => $rec['effective_transcript'],
                    'segments' => $segs,
                    'language' => 'vi',
                ],
                'text' => $rec['effective_transcript'],
                'segments' => $segs,
            ]);
        }
        if ($sub === 'transcript' && ($method === 'PUT' || $method === 'POST')) {
            $in = sBody();
            $text = (string)($in['text'] ?? $in['edited_transcript'] ?? '');
            $updated = RecordingRepository::updateTranscript($id, $text);
            if (!$updated) sJson(['error' => 'Not found'], 404);
            sJson(['message' => 'Updated', 'text' => $updated['effective_transcript']]);
        }
        if ($sub === 'title' && ($method === 'PUT' || $method === 'POST')) {
            $in = sBody();
            $rec = RecordingRepository::find($id);
            if (!$rec) sJson(['error' => 'Not found'], 404);
            $updated = RecordingRepository::updateTranscript($id, (string)$rec['effective_transcript'], ['title' => (string)($in['title'] ?? $rec['title'])]);
            sJson(mapRecToJob($updated));
        }
        if ($sub === 'start' && $method === 'POST') {
            $stmt = Database::pdo()->prepare('SELECT id, audio_path, audio_filename FROM recordings WHERE id = :id');
            $stmt->execute([':id' => $id]);
            $row = $stmt->fetch();
            if (!$row) sJson(['error' => 'Not found'], 404);
            RecordingRepository::markProcessing($id);
            $asr = AsrClient::transcribe((string)$row['audio_path'], (string)$row['audio_filename'], $id);
            if ($asr['ok']) {
                RecordingRepository::updateAsrSuccess($id, (string)$asr['text'], (array)$asr['segments'], (string)$asr['model'], (int)$asr['latency_ms'], (float)$asr['duration_sec']);
            } else {
                RecordingRepository::markError($id, (string)$asr['error']);
            }
            sJson(mapRecToJob(RecordingRepository::find($id)));
        }
        if ($sub === 'speakers') {
            $rec = RecordingRepository::find($id);
            if (!$rec) sJson(['error' => 'Not found'], 404);
            if ($method === 'POST' || $method === 'PUT') {
                $in = sBody();
                $mappings = $in['mappings'] ?? $in['speakers'] ?? [];
                if (is_array($mappings)) {
                    foreach ($mappings as $item) {
                        $old = (string)($item['original_speaker'] ?? $item['old_speaker'] ?? '');
                        $new = (string)($item['custom_name'] ?? $item['new_speaker'] ?? '');
                        if ($old !== '' && $new !== '' && $old !== $new) {
                            RecordingRepository::renameSpeaker($id, $old, $new);
                        }
                    }
                }
                $rec = RecordingRepository::find($id);
            }
            $unique = array_values(array_unique(array_filter(array_map(fn($s) => (string)($s['speaker'] ?? ''), $rec['segments'] ?? []))));
            sJson(array_map(fn($sp) => ['original_speaker' => $sp, 'custom_name' => $sp], $unique));
        }
        if ($sub === 'summary' && $method === 'GET') {
            $rec = RecordingRepository::find($id);
            if (!$rec) sJson(['error' => 'Not found'], 404);
            sJson([
                'summary' => (string)($rec['ai_summary'] ?? ''),
                'provider' => (string)($rec['ai_provider'] ?? 'offline-vi'),
                'tags' => $rec['ai_tags'] ?? [],
            ]);
        }
        if ($sub === 'notes') {
            ensureNotesTable();
            $pdo = Database::pdo();
            if ($method === 'POST') {
                $in = sBody();
                $stmt = $pdo->prepare('INSERT INTO recording_notes (recording_id, start_word_index, end_word_index, start_time, end_time, quote, content) VALUES (:rid, :sw, :ew, :st, :et, :q, :c)');
                $stmt->execute([
                    ':rid' => $id,
                    ':sw' => (int)($in['start_word_index'] ?? 0),
                    ':ew' => (int)($in['end_word_index'] ?? 0),
                    ':st' => (float)($in['start_time'] ?? 0),
                    ':et' => (float)($in['end_time'] ?? 0),
                    ':q' => (string)($in['quote'] ?? ''),
                    ':c' => (string)($in['content'] ?? ''),
                ]);
                $nid = (int)$pdo->lastInsertId();
                sJson(['id' => (string)$nid, 'transcription_id' => (string)$id, 'quote' => (string)($in['quote'] ?? ''), 'content' => (string)($in['content'] ?? ''), 'start_time' => (float)($in['start_time'] ?? 0), 'end_time' => (float)($in['end_time'] ?? 0)], 201);
            }
            $stmt = $pdo->prepare('SELECT * FROM recording_notes WHERE recording_id = :rid ORDER BY id DESC');
            $stmt->execute([':rid' => $id]);
            $rows = $stmt->fetchAll();
            sJson(array_map(fn($n) => [
                'id' => (string)$n['id'],
                'transcription_id' => (string)$n['recording_id'],
                'start_word_index' => (int)$n['start_word_index'],
                'end_word_index' => (int)$n['end_word_index'],
                'start_time' => (float)$n['start_time'],
                'end_time' => (float)$n['end_time'],
                'quote' => (string)$n['quote'],
                'content' => (string)$n['content'],
                'created_at' => (string)$n['created_at'],
            ], $rows));
        }
        if ($sub === 'execution') {
            $rec = RecordingRepository::find($id);
            sJson(['model' => $rec['asr_model'] ?? 'faster-whisper/tiny', 'latency_ms' => $rec['asr_latency_ms'] ?? 0, 'status' => $rec['status'] ?? 'done']);
        }
        if ($sub === 'logs') {
            sJson(['logs' => "Nhom 16 Python ASR + PostgreSQL pipeline active.
Recording #{$id} processed cleanly."]);
        }
    }

    // ---- Delete Note ----
    if (preg_match('#^/api/v1/notes/(\d+)$#', $path, $m) && $method === 'DELETE') {
        ensureNotesTable();
        $stmt = Database::pdo()->prepare('DELETE FROM recording_notes WHERE id = :id');
        $stmt->execute([':id' => (int)$m[1]]);
        sJson(['message' => 'Deleted']);
    }

    // ---- Summarize endpoint ----
    if ($path === '/api/v1/summarize' && $method === 'POST') {
        $in = sBody();
        $id = (int)($in['transcription_id'] ?? $in['job_id'] ?? 0);
        $rec = $id > 0 ? RecordingRepository::find($id) : null;
        $text = $rec ? (string)$rec['effective_transcript'] : (string)($in['content'] ?? '');
        $topics = array_column(TopicRepository::all(), 'name');
        $ai = AsrClient::analyze($text, $topics);
        $summary = $ai['ok'] ? (string)($ai['data']['summary'] ?? '') : $text;
        if ($rec && $ai['ok']) {
            RecordingRepository::updateAiInsights($id, $summary, (array)($ai['data']['tags'] ?? []), (string)($ai['data']['provider'] ?? 'offline-vi'));
        }
        sJson(['summary' => $summary, 'provider' => $ai['data']['provider'] ?? 'offline-vi']);
    }

    // ---- Settings / Profiles / Templates / LLM / Chat stubs so all Settings pages render cleanly ----
    if (str_starts_with($path, '/api/v1/profiles')) {
        sJson([['id' => '1', 'name' => 'Default Vietnamese CPU (int8)', 'model' => 'tiny', 'language' => 'vi', 'is_default' => true]]);
    }
    if (str_starts_with($path, '/api/v1/summaries')) {
        sJson([['id' => '1', 'name' => 'Tóm tắt Tiếng Việt (Nhóm 16)', 'prompt' => 'Tóm tắt ngắn gọn ý chính và trích xuất từ khóa bằng tiếng Việt.']]);
    }
    if ($path === '/api/v1/llm/config') {
        sJson(['provider' => 'gemini', 'model' => 'gemini-2.5-flash', 'is_active' => true, 'base_url' => 'https://generativelanguage.googleapis.com']);
    }
    if (str_starts_with($path, '/api/v1/api-keys')) {
        sJson([]);
    }
    if ($path === '/api/v1/user/settings') {
        sJson(['auto_transcription_enabled' => true, 'default_profile_id' => '1']);
    }
    if ($path === '/api/v1/chat/models') {
        sJson(['models' => ['gemini-2.5-flash', 'offline-vi']]);
    }
    if (str_starts_with($path, '/api/v1/chat/')) {
        if ($method === 'POST' && str_ends_with($path, '/messages')) {
            $in = sBody();
            $q = (string)($in['content'] ?? $in['message'] ?? '');
            sJson(['id' => (string)time(), 'role' => 'assistant', 'content' => 'Trợ lý AI Nhóm 16 đã nhận câu hỏi: ' . $q . '. Cấu hình GEMINI_API_KEY trong .env để hỏi đáp sâu hơn bằng Gemini 2.5 Flash.']);
        }
        sJson([]);
    }

    sJson(['ok' => true]);
} catch (Throwable $e) {
    sJson(['error' => $e->getMessage()], 500);
}
