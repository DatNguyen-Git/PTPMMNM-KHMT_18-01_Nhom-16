<?php
declare(strict_types=1);

require_once __DIR__ . '/../src/Config.php';
require_once __DIR__ . '/../src/Database.php';
require_once __DIR__ . '/../src/AudioValidator.php';
require_once __DIR__ . '/../src/AsrClient.php';
require_once __DIR__ . '/../src/TopicRepository.php';
require_once __DIR__ . '/../src/RecordingRepository.php';
require_once __DIR__ . '/../src/ScheduleRepository.php';
require_once __DIR__ . '/../src/GoogleAuthService.php';

header('Access-Control-Allow-Origin: *');
header('Access-Control-Allow-Methods: GET, POST, OPTIONS');
header('Access-Control-Allow-Headers: Content-Type, X-User-Role');

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    http_response_code(204);
    exit;
}

function jsonOut(array $payload, int $status = 200): never
{
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

function getInputData(): array
{
    $ct = $_SERVER['CONTENT_TYPE'] ?? '';
    if (str_contains($ct, 'application/json')) {
        $decoded = json_decode((string)file_get_contents('php://input'), true);
        return is_array($decoded) ? $decoded : [];
    }
    return $_POST;
}

function currentRole(): string
{
    $role = $_SERVER['HTTP_X_USER_ROLE'] ?? $_POST['role'] ?? $_GET['role'] ?? Config::get('DEFAULT_USER_ROLE', 'editor');
    return strtolower(trim((string)$role));
}

function requireWriteRole(): void
{
    $role = currentRole();
    if (!in_array($role, ['admin', 'editor'], true)) {
        jsonOut(['ok' => false, 'error' => 'Bạn không có quyền chỉnh sửa hoặc gỡ bản ghi (vai trò hiện tại: ' . $role . ').'], 403);
    }
}

function formatSrtTime(float $sec): string
{
    $ms = (int)round(($sec - floor($sec)) * 1000);
    $total = (int)floor($sec);
    $h = intdiv($total, 3600);
    $m = intdiv($total % 3600, 60);
    $s = $total % 60;
    return sprintf('%02d:%02d:%02d,%03d', $h, $m, $s, $ms);
}

function extractAiConfig(array $in): array
{
    $cfg = [];
    foreach (['provider', 'api_key', 'ollama_url', 'ollama_model'] as $k) {
        if (isset($in[$k]) && is_string($in[$k]) && trim($in[$k]) !== '') {
            $cfg[$k] = trim($in[$k]);
        }
    }
    return $cfg;
}

function runAiAnalyzeForRecording(int $recId, string $text, array $aiCfg = []): ?array
{
    if (trim($text) === '') {
        return null;
    }
    $topics = array_column(TopicRepository::all(), 'name');
    $ai = AsrClient::analyze($text, $topics, $aiCfg);
    if ($ai['ok'] && isset($ai['data'])) {
        $d = $ai['data'];
        RecordingRepository::updateAiInsights(
            $recId,
            (string)($d['summary'] ?? ''),
            is_array($d['tags'] ?? null) ? $d['tags'] : [],
            (string)($d['provider'] ?? 'offline-vi')
        );
        return $d;
    }
    return null;
}

$action = (string)($_GET['action'] ?? '');

try {
    switch ($action) {
        case 'health':
            $driver = Database::driver();
            jsonOut([
                'ok' => true,
                'version' => '1.1.0',
                'db' => $driver,
                'asr_url' => Config::get('ASR_SERVICE_URL'),
                'max_audio_duration_sec' => Config::getInt('MAX_AUDIO_DURATION_SEC', 120),
            ]);

        case 'topics':
            if ($_SERVER['REQUEST_METHOD'] === 'POST') {
                requireWriteRole();
                $in = getInputData();
                $topic = TopicRepository::create((string)($in['name'] ?? ''), (string)($in['description'] ?? ''));
                jsonOut(['ok' => true, 'data' => $topic], 201);
            }
            jsonOut(['ok' => true, 'data' => TopicRepository::all()]);

        case 'recordings':
        case 'search':
            $q = (string)($_GET['q'] ?? '');
            $topicId = isset($_GET['topic_id']) && $_GET['topic_id'] !== '' ? (int)$_GET['topic_id'] : null;
            $sort = (string)($_GET['sort'] ?? 'newest');
            $status = (string)($_GET['status'] ?? '');
            $tag = (string)($_GET['tag'] ?? '');
            $mode = (string)($_GET['mode'] ?? 'keyword');
            $items = RecordingRepository::search($q, $topicId, $sort, $status, $tag, $mode);
            jsonOut(['ok' => true, 'query' => $q, 'mode' => $mode, 'sort' => $sort, 'count' => count($items), 'data' => $items]);

        case 'recording':
            $id = (int)($_GET['id'] ?? 0);
            $rec = RecordingRepository::find($id);
            if (!$rec) {
                jsonOut(['ok' => false, 'error' => 'Không tìm thấy bản ghi #' . $id], 404);
            }
            jsonOut(['ok' => true, 'data' => $rec]);

        case 'upload':
            if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
                jsonOut(['ok' => false, 'error' => 'Phương thức không hợp lệ.'], 405);
            }
            requireWriteRole();
            $consent = (string)($_POST['consent_confirmed'] ?? '');
            if (!in_array(strtolower($consent), ['1', 'true', 'on', 'yes'], true)) {
                jsonOut(['ok' => false, 'error' => 'Bắt buộc xác nhận có sự đồng ý của người nói trước khi tải lên.'], 422);
            }
            $title = trim((string)($_POST['title'] ?? ''));
            $topicId = (int)($_POST['topic_id'] ?? 1);
            $recordedAt = trim((string)($_POST['recorded_at'] ?? date('Y-m-d')));
            $sourceInfo = trim((string)($_POST['source_info'] ?? 'Tự thu'));
            $simulateError = isset($_POST['simulate_error']) ? trim((string)$_POST['simulate_error']) : null;
            $denoise = in_array(strtolower((string)($_POST['denoise'] ?? '')), ['1', 'true', 'on', 'yes'], true);
            $accurateMode = in_array(strtolower((string)($_POST['accurate_mode'] ?? '')), ['1', 'true', 'on', 'yes'], true);
            $uploadLang = trim((string)($_POST['language'] ?? 'auto')) ?: 'auto';

            if ($title === '') {
                jsonOut(['ok' => false, 'error' => 'Vui lòng nhập tên bản ghi.'], 422);
            }
            $uploadFile = $_FILES['audio'] ?? $_FILES['video'] ?? $_FILES['file'] ?? null;
            if ($uploadFile === null) {
                jsonOut(['ok' => false, 'error' => 'Vui lòng chọn tệp âm thanh hoặc video.'], 422);
            }

            $val = AudioValidator::validate($uploadFile);
            if (!$val['ok']) {
                jsonOut(['ok' => false, 'error' => $val['error']], 422);
            }

            $origName = basename((string)($uploadFile['name'] ?? ('media.' . $val['ext'])));
            $safeBase = preg_replace('/[^A-Za-z0-9._-]/', '_', $origName) ?: ('media.' . $val['ext']);
            $prefix = date('Ymd_His') . '_' . bin2hex(random_bytes(4));
            $rawDestPath = Config::storageAudioDir() . DIRECTORY_SEPARATOR . $prefix . '_' . $safeBase;

            if (!move_uploaded_file($uploadFile['tmp_name'], $rawDestPath)) {
                if (!copy($uploadFile['tmp_name'], $rawDestPath)) {
                    jsonOut(['ok' => false, 'error' => 'Không thể lưu tệp media vào thư mục storage/audio.'], 500);
                }
            }

            // Auto-convert ANY audio or video format into ultra-light OGG/Opus (24kbps mono 24kHz)
            $baseStem = preg_replace('/[^A-Za-z0-9_-]/', '_', (string)pathinfo($origName, PATHINFO_FILENAME)) ?: 'media';
            $optDestPath = Config::storageAudioDir() . DIRECTORY_SEPARATOR . $prefix . '_' . $baseStem . '.ogg';
            $opt = AsrClient::optimizeMediaToFile($rawDestPath, $origName, $optDestPath);
            $mediaOptMeta = null;
            if (!empty($opt['ok'])) {
                @unlink($rawDestPath);
                $destPath = $optDestPath;
                $storedMime = (string)($opt['mime'] ?? 'audio/ogg');
                $storedDur = ((float)($opt['duration_sec'] ?? 0) > 0) ? (float)$opt['duration_sec'] : (float)$val['duration_sec'];
                $storedOrigName = pathinfo($origName, PATHINFO_FILENAME) . '.ogg';
                $mediaOptMeta = [
                    'format' => 'ogg/opus',
                    'source_kind' => (string)($opt['source_kind'] ?? 'audio'),
                    'original_bytes' => (int)($opt['original_bytes'] ?? 0),
                    'optimized_bytes' => (int)($opt['optimized_bytes'] ?? 0),
                    'saved_pct' => (float)($opt['saved_pct'] ?? 0.0),
                ];
            } else {
                $destPath = $rawDestPath;
                $storedMime = (string)$val['mime'];
                $storedDur = (float)$val['duration_sec'];
                $storedOrigName = $origName;
            }

            $recId = RecordingRepository::create([
                'topic_id' => $topicId,
                'title' => $title,
                'recorded_at' => $recordedAt,
                'source_info' => $sourceInfo,
                'consent_confirmed' => true,
                'audio_filename' => $storedOrigName,
                'audio_path' => $destPath,
                'mime_type' => $storedMime,
                'duration_sec' => $storedDur,
                'status' => 'pending',
            ]);

            RecordingRepository::markProcessing($recId);
            $asr = AsrClient::transcribe($destPath, $storedOrigName, $recId, $simulateError, $denoise || $accurateMode, $accurateMode, $uploadLang);
            if ($asr['ok']) {
                RecordingRepository::updateAsrSuccess(
                    $recId,
                    (string)$asr['text'],
                    (array)$asr['segments'],
                    (string)$asr['model'],
                    (int)$asr['latency_ms'],
                    (float)$asr['duration_sec'],
                    (bool)($asr['denoise_applied'] ?? false)
                );
                runAiAnalyzeForRecording($recId, (string)$asr['text']);
            } else {
                RecordingRepository::markError($recId, (string)$asr['error']);
            }
            jsonOut(['ok' => true, 'data' => RecordingRepository::find($recId), 'media_optimization' => $mediaOptMeta], 201);

        case 'retry':
            if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
                jsonOut(['ok' => false, 'error' => 'Phương thức không hợp lệ.'], 405);
            }
            requireWriteRole();
            $id = (int)($_GET['id'] ?? $_POST['id'] ?? 0);
            $stmt = Database::pdo()->prepare('SELECT id, audio_path, audio_filename FROM recordings WHERE id = :id');
            $stmt->execute([':id' => $id]);
            $row = $stmt->fetch();
            if (!$row) {
                jsonOut(['ok' => false, 'error' => 'Không tìm thấy bản ghi #' . $id], 404);
            }
            $in = getInputData();
            $simulateError = isset($in['simulate_error']) ? trim((string)$in['simulate_error']) : null;

            RecordingRepository::markProcessing($id);
            $asr = AsrClient::transcribe((string)$row['audio_path'], (string)$row['audio_filename'], $id, $simulateError);
            if ($asr['ok']) {
                RecordingRepository::updateAsrSuccess(
                    $id,
                    (string)$asr['text'],
                    (array)$asr['segments'],
                    (string)$asr['model'],
                    (int)$asr['latency_ms'],
                    (float)$asr['duration_sec'],
                    (bool)($asr['denoise_applied'] ?? false)
                );
                runAiAnalyzeForRecording($id, (string)$asr['text']);
            } else {
                RecordingRepository::markError($id, (string)$asr['error']);
            }
            jsonOut(['ok' => true, 'data' => RecordingRepository::find($id)]);

        case 'enhance':
            if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
                jsonOut(['ok' => false, 'error' => 'Phương thức không hợp lệ.'], 405);
            }
            requireWriteRole();
            $id = (int)($_GET['id'] ?? 0);
            $stmt = Database::pdo()->prepare('SELECT id, audio_path, audio_filename FROM recordings WHERE id = :id');
            $stmt->execute([':id' => $id]);
            $row = $stmt->fetch();
            if (!$row) {
                jsonOut(['ok' => false, 'error' => 'Không tìm thấy bản ghi #' . $id], 404);
            }
            $enh = AsrClient::enhance((string)$row['audio_path'], (string)$row['audio_filename']);
            if (!$enh['ok']) {
                jsonOut(['ok' => false, 'error' => $enh['error']], 502);
            }
            $enhPath = (string)$row['audio_path'] . '.enhanced.wav';
            file_put_contents($enhPath, $enh['bytes']);
            $upd = Database::pdo()->prepare('UPDATE recordings SET denoise_applied = :d, updated_at = CURRENT_TIMESTAMP WHERE id = :id');
            $upd->execute([':d' => Database::driver() === 'pgsql' ? 'true' : 1, ':id' => $id]);
            $rec = RecordingRepository::find($id);
            $rec['enhanced_audio_url'] = rtrim(Config::get('APP_BASE_URL', 'http://127.0.0.1:8000'), '/') . '/audio.php?id=' . $id . '&enhanced=1';
            jsonOut(['ok' => true, 'data' => $rec]);

        case 'import_youtube':
            if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
                jsonOut(['ok' => false, 'error' => 'Phương thức không hợp lệ.'], 405);
            }
            requireWriteRole();
            $in = getInputData();
            $ytUrl = trim((string)($in['url'] ?? ''));
            if ($ytUrl === '') {
                jsonOut(['ok' => false, 'error' => 'Vui lòng nhập đường dẫn YouTube.'], 422);
            }
            $maxDur = Config::getInt('MAX_AUDIO_DURATION_SEC', 120);
            $storedName = date('Ymd_His') . '_' . bin2hex(random_bytes(4)) . '_youtube_clip.wav';
            $destPath = Config::storageAudioDir() . DIRECTORY_SEPARATOR . $storedName;
            $dl = AsrClient::importYoutubeToFile($ytUrl, $destPath, $maxDur);
            if (!$dl['ok']) {
                jsonOut(['ok' => false, 'error' => $dl['error'] ?? 'Không thể tải âm thanh từ YouTube.'], 502);
            }
            $origName = (string)($dl['filename'] ?? 'youtube_clip.wav');
            $title = trim((string)($in['title'] ?? '')) ?: (string)($dl['title'] ?? 'YouTube Video');
            $recId = RecordingRepository::create([
                'topic_id' => (int)($in['topic_id'] ?? 1),
                'title' => $title,
                'recorded_at' => date('Y-m-d'),
                'source_info' => 'YouTube: ' . $ytUrl,
                'consent_confirmed' => true,
                'audio_filename' => $origName,
                'audio_path' => $destPath,
                'mime_type' => 'audio/wav',
                'duration_sec' => (float)($dl['duration_sec'] ?? 10.0),
                'status' => 'pending',
            ]);
            RecordingRepository::markProcessing($recId);
            $asr = AsrClient::transcribe($destPath, $origName, $recId);
            if ($asr['ok']) {
                RecordingRepository::updateAsrSuccess($recId, (string)$asr['text'], (array)$asr['segments'], (string)$asr['model'], (int)$asr['latency_ms'], (float)$asr['duration_sec']);
                runAiAnalyzeForRecording($recId, (string)$asr['text']);
            } else {
                RecordingRepository::markError($recId, (string)$asr['error']);
            }
            jsonOut(['ok' => true, 'data' => RecordingRepository::find($recId)], 201);

        case 'translate':
            if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
                jsonOut(['ok' => false, 'error' => 'Phương thức không hợp lệ.'], 405);
            }
            $id = (int)($_GET['id'] ?? 0);
            $rec = RecordingRepository::find($id);
            if (!$rec) {
                jsonOut(['ok' => false, 'error' => 'Không tìm thấy bản ghi #' . $id], 404);
            }
            $in = getInputData();
            $target = strtolower(trim((string)($in['target_lang'] ?? 'en')));
            if (!in_array($target, ['en', 'vi'], true)) {
                $target = 'en';
            }
            $tr = AsrClient::translate((string)$rec['effective_transcript'], (array)$rec['segments'], $target, extractAiConfig($in));
            if (!$tr['ok']) {
                jsonOut(['ok' => false, 'error' => 'Dịch vụ dịch AI chưa phản hồi.'], 502);
            }
            jsonOut(['ok' => true, 'data' => $tr['data']]);

        case 'google_status':
            $conn = GoogleAuthService::getConnection();
            jsonOut([
                'ok' => true,
                'oauth_configured' => GoogleAuthService::isOAuthConfigured(),
                'client_id' => GoogleAuthService::clientId(),
                'smtp_configured' => GoogleAuthService::isSmtpConfigured(),
                'connected' => $conn !== null,
                'user' => GoogleAuthService::publicUser($conn),
            ]);

        case 'google_auth_url':
            if (!GoogleAuthService::isOAuthConfigured()) {
                jsonOut(['ok' => false, 'error' => 'Chưa cấu hình GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET trong .env'], 400);
            }
            jsonOut(['ok' => true, 'url' => GoogleAuthService::buildAuthUrl()]);

        case 'google_callback':
            $code = trim((string)($_GET['code'] ?? ''));
            if ($code === '') {
                header('Location: /schedules?google_error=' . rawurlencode('Thiếu mã xác thực Google'));
                exit;
            }
            $ex = GoogleAuthService::exchangeCode($code);
            if (!empty($ex['ok'])) {
                header('Location: /schedules?google=connected');
            } else {
                header('Location: /schedules?google_error=' . rawurlencode((string)($ex['error'] ?? 'OAuth failed')));
            }
            exit;

        case 'google_connect_token':
            if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
                jsonOut(['ok' => false, 'error' => 'Phương thức không hợp lệ.'], 405);
            }
            requireWriteRole();
            $in = getInputData();
            $tok = trim((string)($in['access_token'] ?? ''));
            if ($tok !== '') {
                $res = GoogleAuthService::connectWithAccessToken($tok);
                if (!$res['ok']) jsonOut($res, 400);
                jsonOut($res);
            }
            $email = trim((string)($in['email'] ?? ''));
            if (!filter_var($email, FILTER_VALIDATE_EMAIL)) {
                jsonOut(['ok' => false, 'error' => 'Vui lòng nhập địa chỉ Gmail hợp lệ.'], 422);
            }
            $saved = GoogleAuthService::saveConnection([
                'email' => $email,
                'name' => trim((string)($in['name'] ?? '')) ?: explode('@', $email)[0],
                'picture' => '',
                'access_token' => '',
                'refresh_token' => '',
                'expires_at' => 0,
                'auth_mode' => 'email_link',
            ]);
            jsonOut(['ok' => true, 'user' => GoogleAuthService::publicUser($saved)]);

        case 'google_disconnect':
            if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
                jsonOut(['ok' => false, 'error' => 'Phương thức không hợp lệ.'], 405);
            }
            requireWriteRole();
            GoogleAuthService::disconnect();
            jsonOut(['ok' => true]);

        case 'schedule_ics':
            $id = (int)($_GET['id'] ?? 0);
            $sc = ScheduleRepository::find($id);
            if (!$sc) jsonOut(['ok' => false, 'error' => 'Không tìm thấy lịch hẹn #' . $id], 404);
            header('Content-Type: text/calendar; charset=utf-8');
            header('Content-Disposition: attachment; filename="s2t_schedule_' . $id . '.ics"');
            echo GoogleAuthService::buildIcsContent($sc);
            exit;

        case 'schedule_send_email':
            if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
                jsonOut(['ok' => false, 'error' => 'Phương thức không hợp lệ.'], 405);
            }
            requireWriteRole();
            $id = (int)($_GET['id'] ?? 0);
            $sc = ScheduleRepository::find($id);
            if (!$sc) jsonOut(['ok' => false, 'error' => 'Không tìm thấy lịch hẹn #' . $id], 404);
            $sync = GoogleAuthService::createCalendarEventAndEmail($sc);
            ScheduleRepository::updateGoogleSync($id, (string)$sync['event_id'], (string)$sync['event_link'], (bool)$sync['email_sent']);
            $to = trim((string)($sc['notify_email'] ?? ''));
            $subj = '[S2T] Nhắc lịch họp: ' . (string)$sc['title'];
            $body = 'Thời gian: ' . str_replace('T', ' ', (string)$sc['scheduled_at']) . ' | Nền tảng: ' . (string)$sc['platform'] . ' | Calendar: ' . (string)$sync['event_link'];
            $gmailUrl = 'https://mail.google.com/mail/?' . http_build_query(['view' => 'cm', 'fs' => '1', 'to' => $to, 'su' => $subj, 'body' => $body]);
            jsonOut([
                'ok' => true,
                'email_sent' => (bool)$sync['email_sent'],
                'channel' => (string)$sync['channel'],
                'message' => $sync['email_sent'] ? $sync['message'] : 'Chưa cấu hình OAuth/SMTP — đang mở Gmail soạn sẵn thư nhắc lịch cho bạn!',
                'gmail_compose_url' => $gmailUrl,
                'google_event_link' => (string)$sync['event_link'],
            ]);

        case 'schedules':
            if ($_SERVER['REQUEST_METHOD'] === 'POST') {
                requireWriteRole();
                $in = getInputData();
                if (empty($in['notify_email'])) {
                    $gConn = GoogleAuthService::getConnection();
                    if ($gConn && !empty($gConn['email'])) {
                        $in['notify_email'] = (string)$gConn['email'];
                    }
                }
                $item = ScheduleRepository::create($in);
                $sync = GoogleAuthService::createCalendarEventAndEmail($item);
                $updated = ScheduleRepository::updateGoogleSync((int)$item['id'], (string)$sync['event_id'], (string)$sync['event_link'], (bool)$sync['email_sent']);
                jsonOut(['ok' => true, 'data' => $updated ?: $item, 'google_sync' => $sync], 201);
            }
            jsonOut(['ok' => true, 'data' => ScheduleRepository::all()]);

        case 'schedule_status':
            if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
                jsonOut(['ok' => false, 'error' => 'Phương thức không hợp lệ.'], 405);
            }
            requireWriteRole();
            $id = (int)($_GET['id'] ?? 0);
            $in = getInputData();
            ScheduleRepository::updateStatus($id, (string)($in['status'] ?? 'completed'));
            jsonOut(['ok' => true]);

        case 'schedule_delete':
            if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
                jsonOut(['ok' => false, 'error' => 'Phương thức không hợp lệ.'], 405);
            }
            requireWriteRole();
            $id = (int)($_GET['id'] ?? 0);
            ScheduleRepository::delete($id);
            jsonOut(['ok' => true, 'deleted_id' => $id]);

        case 'analyze':
            if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
                jsonOut(['ok' => false, 'error' => 'Phương thức không hợp lệ.'], 405);
            }
            requireWriteRole();
            $id = (int)($_GET['id'] ?? 0);
            $rec = RecordingRepository::find($id);
            if (!$rec) {
                jsonOut(['ok' => false, 'error' => 'Không tìm thấy bản ghi #' . $id], 404);
            }
            $ai = runAiAnalyzeForRecording($id, (string)$rec['effective_transcript'], extractAiConfig(getInputData()));
            if ($ai === null) {
                jsonOut(['ok' => false, 'error' => 'Chưa có lời chép hoặc dịch vụ AI không phản hồi.'], 422);
            }
            jsonOut(['ok' => true, 'suggested_topic' => $ai['suggested_topic'] ?? '', 'data' => RecordingRepository::find($id)]);

        case 'update_segment':
            if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
                jsonOut(['ok' => false, 'error' => 'Phương thức không hợp lệ.'], 405);
            }
            requireWriteRole();
            $id = (int)($_GET['id'] ?? 0);
            $in = getInputData();
            $updated = RecordingRepository::updateSegment($id, (int)($in['index'] ?? -1), (string)($in['text'] ?? ''));
            if (!$updated) {
                jsonOut(['ok' => false, 'error' => 'Không tìm thấy bản ghi #' . $id], 404);
            }
            jsonOut(['ok' => true, 'data' => $updated]);

        case 'rename_speaker':
            if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
                jsonOut(['ok' => false, 'error' => 'Phương thức không hợp lệ.'], 405);
            }
            requireWriteRole();
            $id = (int)($_GET['id'] ?? 0);
            $in = getInputData();
            $updated = RecordingRepository::renameSpeaker(
                $id,
                (string)($in['old_speaker'] ?? ''),
                (string)($in['new_speaker'] ?? '')
            );
            if (!$updated) {
                jsonOut(['ok' => false, 'error' => 'Không tìm thấy bản ghi #' . $id], 404);
            }
            jsonOut(['ok' => true, 'data' => $updated]);

        case 'update_transcript':
            if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
                jsonOut(['ok' => false, 'error' => 'Phương thức không hợp lệ.'], 405);
            }
            requireWriteRole();
            $id = (int)($_GET['id'] ?? 0);
            $in = getInputData();
            if (!array_key_exists('edited_transcript', $in)) {
                jsonOut(['ok' => false, 'error' => 'Thiếu trường edited_transcript.'], 422);
            }
            $updated = RecordingRepository::updateTranscript($id, (string)$in['edited_transcript'], $in);
            if (!$updated) {
                jsonOut(['ok' => false, 'error' => 'Không tìm thấy bản ghi #' . $id], 404);
            }
            jsonOut(['ok' => true, 'data' => $updated]);

        case 'delete':
            if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
                jsonOut(['ok' => false, 'error' => 'Phương thức không hợp lệ.'], 405);
            }
            requireWriteRole();
            $id = (int)($_GET['id'] ?? 0);
            $deleted = RecordingRepository::delete($id);
            if (!$deleted) {
                jsonOut(['ok' => false, 'error' => 'Không tìm thấy bản ghi #' . $id], 404);
            }
            jsonOut(['ok' => true, 'deleted_id' => $id]);

        case 'export':
            $id = (int)($_GET['id'] ?? 0);
            $format = strtolower((string)($_GET['format'] ?? 'txt'));
            $rec = RecordingRepository::find($id);
            if (!$rec) {
                http_response_code(404);
                exit('Not found');
            }
            $safeTitle = preg_replace('/[^A-Za-z0-9_-]+/', '_', $rec['title']) ?: ('recording_' . $id);
            if ($format === 'srt') {
                header('Content-Type: application/x-subrip; charset=utf-8');
                header('Content-Disposition: attachment; filename="' . $safeTitle . '.srt"');
                $segs = $rec['segments'];
                if (!$segs) {
                    echo "1\n00:00:00,000 --> " . formatSrtTime(max(1.0, (float)$rec['duration_sec'])) . "\n" . $rec['effective_transcript'] . "\n";
                } else {
                    foreach ($segs as $idx => $s) {
                        $n = $idx + 1;
                        $st = formatSrtTime((float)($s['start'] ?? 0));
                        $en = formatSrtTime((float)($s['end'] ?? 2));
                        $spk = trim((string)($s['speaker'] ?? '')); $lineTxt = ($spk !== '' ? "[{$spk}] " : '') . trim((string)($s['text'] ?? '')); echo "{$n}\n{$st} --> {$en}\n{$lineTxt}\n\n";
                    }
                }
                exit;
            }
            if ($format === 'vtt') {
                header('Content-Type: text/vtt; charset=utf-8');
                header('Content-Disposition: attachment; filename="' . $safeTitle . '.vtt"');
                echo "WEBVTT\n\n";
                $segs = $rec['segments'] ?: [['start' => 0, 'end' => max(2, $rec['duration_sec']), 'text' => $rec['effective_transcript'], 'speaker' => 'Người nói 1']];
                foreach ($segs as $s) {
                    $st = str_replace(',', '.', formatSrtTime((float)($s['start'] ?? 0)));
                    $en = str_replace(',', '.', formatSrtTime((float)($s['end'] ?? 2)));
                    $spk = trim((string)($s['speaker'] ?? ''));
                    $line = ($spk !== '' ? "<v {$spk}>" : '') . trim((string)($s['text'] ?? ''));
                    echo "{$st} --> {$en}\n{$line}\n\n";
                }
                exit;
            }
            if ($format === 'ass') {
                header('Content-Type: text/plain; charset=utf-8');
                header('Content-Disposition: attachment; filename="' . $safeTitle . '.ass"');
                echo "[Script Info]\nTitle: {$safeTitle}\nScriptType: v4.00+\nPlayResX: 1920\nPlayResY: 1080\n\n";
                echo "[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, OutlineColour, BackColour, Bold, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\n";
                echo "Style: S2T,Inter,46,&H00FFFFFF,&H00170F0B,&H80000000,1,1,2,1,2,40,40,48,1\n\n";
                echo "[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n";
                $segs = $rec['segments'] ?: [['start' => 0, 'end' => max(2, $rec['duration_sec']), 'text' => $rec['effective_transcript'], 'speaker' => 'Người nói 1']];
                $fmtAss = static function (float $sec): string {
                    $h = (int)floor($sec / 3600);
                    $m = (int)floor(fmod($sec, 3600) / 60);
                    $s = (int)floor(fmod($sec, 60));
                    $cs = (int)round(($sec - floor($sec)) * 100);
                    return sprintf('%d:%02d:%02d.%02d', $h, $m, $s, min(99, $cs));
                };
                foreach ($segs as $s) {
                    $st = $fmtAss((float)($s['start'] ?? 0));
                    $en = $fmtAss((float)($s['end'] ?? 2));
                    $spk = trim((string)($s['speaker'] ?? ''));
                    $txt = str_replace(["\r", "\n"], ' ', trim((string)($s['text'] ?? '')));
                    echo "Dialogue: 0,{$st},{$en},S2T,{$spk},0,0,0,,{$txt}\n";
                }
                exit;
            }
            header('Content-Type: text/plain; charset=utf-8');
            header('Content-Disposition: attachment; filename="' . $safeTitle . '.txt"');
            echo $rec['effective_transcript'];
            exit;

        case 'live_chunk':
            if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
                jsonOut(['ok' => false, 'error' => 'Method not allowed'], 405);
            }
            $file = $_FILES['audio'] ?? $_FILES['file'] ?? null;
            if (!$file || !is_file((string)($file['tmp_name'] ?? ''))) {
                jsonOut(['ok' => false, 'error' => 'Missing audio chunk'], 422);
            }
            $orig = basename((string)($file['name'] ?? 'chunk.webm'));
            $lang = trim((string)($_POST['language'] ?? 'auto')) ?: 'auto';
            $prompt = trim((string)($_POST['prompt'] ?? ''));
            $prevTail = trim((string)($_POST['prev_tail'] ?? ''));
            $asr = AsrClient::transcribeStream((string)$file['tmp_name'], $orig, $lang, $prompt, $prevTail);
            if (!$asr['ok']) {
                jsonOut(['ok' => false, 'error' => (string)($asr['error'] ?? 'ASR chunk failed')], 502);
            }
            jsonOut([
                'ok' => true,
                'text' => (string)($asr['text'] ?? ''),
                'segments' => (array)($asr['segments'] ?? []),
                'model' => (string)($asr['model'] ?? ''),
                'detected_language' => (string)($asr['detected_language'] ?? ''),
                'language_probability' => (float)($asr['language_probability'] ?? 0.0),
                'latency_ms' => (int)($asr['latency_ms'] ?? 0),
            ]);

        case 'live_translate':
            if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
                jsonOut(['ok' => false, 'error' => 'Method not allowed'], 405);
            }
            $in = getInputData();
            $txt = trim((string)($in['text'] ?? ''));
            $target = trim((string)($in['target_lang'] ?? 'vi')) ?: 'vi';
            if ($txt === '') {
                jsonOut(['ok' => true, 'translated_text' => '', 'provider' => 'none']);
            }
            $tr = AsrClient::liveTranslate($txt, $target);
            if (!$tr['ok']) {
                jsonOut(['ok' => false, 'error' => (string)($tr['error'] ?? 'Live translate failed')], 502);
            }
            jsonOut($tr['data']);

        case 'overlay_push':
            if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
                jsonOut(['ok' => false, 'error' => 'Method not allowed'], 405);
            }
            $in = getInputData();
            $stateFile = sys_get_temp_dir() . '/s2t_overlay_state.json';
            $prev = is_file($stateFile) ? json_decode((string)file_get_contents($stateFile), true) : null;
            $nextSeq = (int)(is_array($prev) ? ($prev['seq'] ?? 0) : 0) + 1;
            $payload = [
                'seq' => $nextSeq,
                'audioId' => (int)($in['audioId'] ?? 0),
                'speaker' => trim((string)($in['speaker'] ?? 'S2T Realtime')),
                'text' => trim((string)($in['text'] ?? '')),
                'translations' => is_array($in['translations'] ?? null) ? $in['translations'] : [],
                'updatedAt' => time(),
            ];
            file_put_contents($stateFile, json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES), LOCK_EX);
            jsonOut(['ok' => true, 'data' => $payload]);

        case 'overlay_state':
            header('Cache-Control: no-store, no-cache, must-revalidate');
            $stateFile = sys_get_temp_dir() . '/s2t_overlay_state.json';
            $cur = is_file($stateFile) ? json_decode((string)file_get_contents($stateFile), true) : null;
            jsonOut(['ok' => true, 'data' => is_array($cur) ? $cur : null]);

        case 'save_live_transcript':
            if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
                jsonOut(['ok' => false, 'error' => 'Phương thức không hợp lệ.'], 405);
            }
            requireWriteRole();
            $in = getInputData();
            $title = trim((string)($in['title'] ?? '')) ?: ('Ghi chú trực tiếp ' . date('d/m H:i'));
            $transcript = trim((string)($in['transcript'] ?? ''));
            $segments = is_array($in['segments'] ?? null) ? $in['segments'] : [];
            $sourceInfo = trim((string)($in['source_info'] ?? 'Live PiP Realtime'));
            $topicId = (int)($in['topic_id'] ?? 1);
            if ($transcript === '' && empty($segments)) {
                jsonOut(['ok' => false, 'error' => 'Không có nội dung thoại để lưu.'], 422);
            }
            if ($transcript === '') {
                $transcript = implode(' ', array_map(static fn($s) => (string)($s['text'] ?? ''), $segments));
            }
            // Write minimal 0.25s WAV placeholder on disk (8KB) — never store media in DB
            $storedName = date('Ymd_His') . '_' . bin2hex(random_bytes(4)) . '_live_pip.wav';
            $destPath = Config::storageAudioDir() . DIRECTORY_SEPARATOR . $storedName;
            $sr = 16000;
            $dataLen = 8000;
            $wavHeader = pack('a4Va4a4VvvVVvva4V', 'RIFF', 36 + $dataLen, 'WAVE', 'fmt ', 16, 1, 1, $sr, $sr * 2, 2, 16, 'data', $dataLen);
            file_put_contents($destPath, $wavHeader . str_repeat(" ", $dataLen));

            $recId = RecordingRepository::create([
                'topic_id' => $topicId,
                'title' => $title,
                'recorded_at' => date('Y-m-d'),
                'source_info' => $sourceInfo,
                'consent_confirmed' => true,
                'audio_filename' => $storedName,
                'audio_path' => $destPath,
                'mime_type' => 'audio/wav',
                'duration_sec' => max(1.0, (float)($in['duration_sec'] ?? count($segments) * 3.0)),
                'status' => 'done',
            ]);
            RecordingRepository::updateAsrSuccess(
                $recId,
                $transcript,
                $segments,
                'live-pip-realtime',
                0,
                max(1.0, (float)($in['duration_sec'] ?? count($segments) * 3.0)),
                false
            );
            runAiAnalyzeForRecording($recId, $transcript);
            jsonOut(['ok' => true, 'data' => RecordingRepository::find($recId)], 201);

        case 'ai_organize':
            if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
                jsonOut(['ok' => false, 'error' => 'Phương thức không hợp lệ.'], 405);
            }
            requireWriteRole();
            $allRecs = RecordingRepository::search('', null, 'newest');
            $payloadItems = [];
            foreach ($allRecs as $r) {
                $payloadItems[] = [
                    'id' => (int)$r['id'],
                    'title' => (string)($r['title'] ?? ''),
                    'transcript' => (string)($r['effective_transcript'] ?? ''),
                    'summary' => (string)($r['ai_summary'] ?? ''),
                ];
            }
            $res = AsrClient::classifyBatch($payloadItems);
            if (!$res['ok'] || !isset($res['data']['classified'])) {
                jsonOut(['ok' => false, 'error' => 'Dịch vụ phân loại AI chưa sẵn sàng.'], 502);
            }
            $existingTopics = TopicRepository::all();
            $topicMap = [];
            foreach ($existingTopics as $t) {
                $topicMap[mb_strtolower(trim((string)$t['name']))] = (int)$t['id'];
            }
            $updated = 0;
            $pdo = Database::pdo();
            foreach ($res['data']['classified'] as $c) {
                $rid = (int)($c['id'] ?? 0);
                $tName = trim((string)($c['topic'] ?? 'Tổng hợp & Ghi chú'));
                $tags = trim((string)($c['tags'] ?? 's2t'));
                $key = mb_strtolower($tName);
                if (!isset($topicMap[$key])) {
                    $created = TopicRepository::create($tName, 'Tự động phân loại bởi S2T AI');
                    $topicMap[$key] = (int)$created['id'];
                }
                $tid = $topicMap[$key];
                $stmt = $pdo->prepare('UPDATE recordings SET topic_id = :tid, ai_tags = :tags, updated_at = CURRENT_TIMESTAMP WHERE id = :id');
                $stmt->execute([':tid' => $tid, ':tags' => $tags, ':id' => $rid]);
                $updated++;
            }
            jsonOut([
                'ok' => true,
                'updated' => $updated,
                'engine' => (string)($res['data']['engine'] ?? 's2t-ai-classifier-v5'),
                'topics' => TopicRepository::all(),
                'data' => RecordingRepository::search('', null, 'newest'),
            ]);

        case 'chat_search':
            if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
                jsonOut(['ok' => false, 'error' => 'Phương thức không hợp lệ.'], 405);
            }
            $in = getInputData();
            $q = trim((string)($in['query'] ?? ''));
            $allRecs = RecordingRepository::search('', null, 'newest');
            $items = [];
            foreach ($allRecs as $r) {
                $items[] = [
                    'id' => (int)$r['id'],
                    'title' => (string)($r['title'] ?? ''),
                    'topic' => (string)($r['topic_name'] ?? ''),
                    'tags' => implode(', ', is_array($r['ai_tags'] ?? null) ? $r['ai_tags'] : []),
                    'transcript' => (string)($r['effective_transcript'] ?? ''),
                    'summary' => (string)($r['ai_summary'] ?? ''),
                    'notes' => '',
                    'segments' => is_array($r['segments'] ?? null) ? $r['segments'] : [],
                ];
            }
            $chat = AsrClient::chatSearch($q, $items, extractAiConfig($in));
            if (!$chat['ok']) {
                jsonOut(['ok' => false, 'error' => 'Trợ lý tìm kiếm S2T tạm thời không phản hồi.'], 502);
            }
            jsonOut(['ok' => true, 'data' => $chat['data']]);

        case 'glossary':
            $gPath = Config::repoRoot() . DIRECTORY_SEPARATOR . 'storage' . DIRECTORY_SEPARATOR . 'glossary.json';
            $rules = is_file($gPath) ? (json_decode((string)file_get_contents($gPath), true) ?: []) : [];
            if ($_SERVER['REQUEST_METHOD'] === 'POST') {
                requireWriteRole();
                $in = getInputData();
                $op = (string)($in['op'] ?? 'add');
                if ($op === 'delete') {
                    $idx = (int)($in['index'] ?? -1);
                    if ($idx >= 0 && $idx < count($rules)) {
                        array_splice($rules, $idx, 1);
                    }
                } else {
                    $find = trim((string)($in['find'] ?? ''));
                    $rep = trim((string)($in['replace'] ?? ''));
                    if ($find === '') {
                        jsonOut(['ok' => false, 'error' => 'Từ cần thay thế không được trống.'], 422);
                    }
                    $rules[] = ['find' => $find, 'replace' => $rep];
                }
                if (!is_dir(dirname($gPath))) {
                    mkdir(dirname($gPath), 0775, true);
                }
                file_put_contents($gPath, json_encode(array_values($rules), JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT));
            }
            jsonOut(['ok' => true, 'data' => array_values($rules)]);

        case 'translate_multi':
            if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
                jsonOut(['ok' => false, 'error' => 'Phương thức không hợp lệ.'], 405);
            }
            $id = (int)($_GET['id'] ?? 0);
            $rec = RecordingRepository::find($id);
            if (!$rec) {
                jsonOut(['ok' => false, 'error' => 'Không tìm thấy bản ghi #' . $id], 404);
            }
            $in = getInputData();
            $langs = is_array($in['target_langs'] ?? null) ? $in['target_langs'] : ['en', 'ja'];
            $gPath = Config::repoRoot() . DIRECTORY_SEPARATOR . 'storage' . DIRECTORY_SEPARATOR . 'glossary.json';
            $glossary = is_file($gPath) ? (json_decode((string)file_get_contents($gPath), true) ?: []) : [];
            $tr = AsrClient::translateMulti((string)$rec['effective_transcript'], (array)$rec['segments'], $langs, $glossary, extractAiConfig($in));
            if (!$tr['ok']) {
                jsonOut(['ok' => false, 'error' => 'Dịch đa ngôn ngữ tạm thời không phản hồi.'], 502);
            }
            jsonOut(['ok' => true, 'data' => $tr['data']]);

        default:
            jsonOut(['ok' => false, 'error' => 'Action không được hỗ trợ: ' . $action], 400);
    }
} catch (Throwable $e) {
    jsonOut(['ok' => false, 'error' => $e->getMessage()], 500);
}
