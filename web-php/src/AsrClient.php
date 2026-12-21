<?php
declare(strict_types=1);

require_once __DIR__ . '/Config.php';

final class AsrClient
{
    public static function transcribe(
        string $filePath,
        string $originalFilename,
        int $recordingId,
        ?string $simulateError = null,
        bool $denoise = false,
        bool $accurateMode = false,
        string $language = 'auto'
    ): array {
        $url = rtrim(Config::get('ASR_SERVICE_URL', 'http://127.0.0.1:8001'), '/') . '/transcribe';
        $timeout = max(2, Config::getInt('ASR_TIMEOUT_SECONDS', 120));

        if (!is_file($filePath)) {
            return ['ok' => false, 'error' => 'Không tìm thấy tệp âm thanh để gửi sang dịch vụ ASR.'];
        }

        if (function_exists('curl_init')) {
            return self::sendWithCurl($url, $timeout, $filePath, $originalFilename, $recordingId, $simulateError, $denoise, $accurateMode, $language);
        }
        return self::sendWithStreams($url, $timeout, $filePath, $originalFilename, $recordingId, $simulateError, $denoise, $accurateMode, $language);
    }

    public static function transcribeStream(
        string $filePath,
        string $originalFilename,
        string $language = 'auto',
        string $prompt = '',
        string $prevTail = ''
    ): array {
        $url = rtrim(Config::get('ASR_SERVICE_URL', 'http://127.0.0.1:8001'), '/') . '/transcribe-stream';
        if (!is_file($filePath)) {
            return ['ok' => false, 'error' => 'Missing audio chunk'];
        }
        $ch = curl_init($url);
        curl_setopt_array($ch, [
            CURLOPT_POST => true,
            CURLOPT_POSTFIELDS => [
                'language' => $language ?: 'auto',
                'prompt' => $prompt,
                'prev_tail' => $prevTail,
                'file' => new CURLFile($filePath, 'application/octet-stream', $originalFilename),
            ],
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_TIMEOUT => 25,
            CURLOPT_CONNECTTIMEOUT => 5,
        ]);
        $raw = curl_exec($ch);
        $code = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
        curl_close($ch);
        $json = is_string($raw) ? json_decode($raw, true) : null;
        if ($code >= 200 && $code < 300 && is_array($json)) {
            return [
                'ok' => true,
                'text' => (string)($json['text'] ?? ''),
                'segments' => is_array($json['segments'] ?? null) ? $json['segments'] : [],
                'detected_language' => (string)($json['detected_language'] ?? ''),
                'language_probability' => (float)($json['language_probability'] ?? 0.0),
                'model' => (string)($json['model'] ?? ''),
                'latency_ms' => (int)($json['latency_ms'] ?? 0),
            ];
        }
        return ['ok' => false, 'error' => 'Stream ASR unavailable (HTTP ' . $code . ')'];
    }

    public static function analyze(string $text, array $topicNames = [], array $aiCfg = []): array
    {
        $url = rtrim(Config::get('ASR_SERVICE_URL', 'http://127.0.0.1:8001'), '/') . '/analyze';
        $payload = array_merge(['text' => $text, 'topics' => array_values($topicNames)], $aiCfg);
        return self::postJson($url, $payload, 60);
    }

    public static function optimizeMediaToFile(string $srcPath, string $originalFilename, string $destPath): array
    {
        $url = rtrim(Config::get('ASR_SERVICE_URL', 'http://127.0.0.1:8001'), '/') . '/optimize-media';
        if (!is_file($srcPath) || !function_exists('curl_init')) {
            return ['ok' => false, 'error' => 'Không tìm thấy tệp media hoặc thiếu cURL.'];
        }
        $fp = fopen($destPath, 'wb');
        if (!$fp) {
            return ['ok' => false, 'error' => 'Không thể tạo tệp media tối ưu trên đĩa.'];
        }
        $headers = [];
        $ch = curl_init($url);
        curl_setopt_array($ch, [
            CURLOPT_POST => true,
            CURLOPT_POSTFIELDS => [
                'file' => new CURLFile($srcPath, 'application/octet-stream', $originalFilename),
            ],
            CURLOPT_FILE => $fp,
            CURLOPT_TIMEOUT => 110,
            CURLOPT_CONNECTTIMEOUT => 5,
            CURLOPT_HEADERFUNCTION => static function ($ch, string $line) use (&$headers): int {
                $parts = explode(':', $line, 2);
                if (count($parts) === 2) {
                    $headers[strtolower(trim($parts[0]))] = trim($parts[1]);
                }
                return strlen($line);
            },
        ]);
        $ok = curl_exec($ch);
        $code = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
        $err = curl_error($ch);
        curl_close($ch);
        fclose($fp);

        if (!$ok || $code < 200 || $code >= 300 || !is_file($destPath) || filesize($destPath) < 64) {
            $detail = is_file($destPath) ? (string)@file_get_contents($destPath) : '';
            @unlink($destPath);
            $decoded = json_decode($detail, true);
            $msg = is_array($decoded) && isset($decoded['detail']) ? (string)$decoded['detail'] : ($err ?: "HTTP {$code}");
            return ['ok' => false, 'error' => $msg];
        }

        $origBytes = (int)($headers['x-media-original-bytes'] ?? filesize($srcPath));
        $optBytes = (int)($headers['x-media-optimized-bytes'] ?? filesize($destPath));
        $savedPct = $origBytes > 0 ? round(max(0.0, (1.0 - ($optBytes / $origBytes)) * 100.0), 1) : 0.0;
        return [
            'ok' => true,
            'ext' => (string)($headers['x-media-ext'] ?? 'ogg'),
            'mime' => (string)($headers['x-media-mime'] ?? 'audio/ogg'),
            'duration_sec' => (float)($headers['x-media-duration'] ?? 0.0),
            'original_bytes' => $origBytes,
            'optimized_bytes' => $optBytes,
            'saved_pct' => $savedPct,
            'source_kind' => (string)($headers['x-media-source-kind'] ?? 'audio'),
        ];
    }

    public static function enhance(string $filePath, string $originalFilename): array
    {
        $url = rtrim(Config::get('ASR_SERVICE_URL', 'http://127.0.0.1:8001'), '/') . '/enhance';
        if (!is_file($filePath)) {
            return ['ok' => false, 'error' => 'Không tìm thấy tệp âm thanh gốc.'];
        }
        $ch = curl_init($url);
        curl_setopt_array($ch, [
            CURLOPT_POST => true,
            CURLOPT_POSTFIELDS => ['file' => new CURLFile($filePath, 'application/octet-stream', $originalFilename)],
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_TIMEOUT => 60,
        ]);
        $raw = curl_exec($ch);
        $code = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
        curl_close($ch);
        if ($code >= 200 && $code < 300 && is_string($raw) && strlen($raw) > 44) {
            return ['ok' => true, 'bytes' => $raw];
        }
        return ['ok' => false, 'error' => 'Lỗi tăng cường giọng nói (HTTP ' . $code . ').'];
    }

    public static function importYoutubeToFile(string $ytUrl, string $destPath, int $maxDuration = 120): array
    {
        $url = rtrim(Config::get('ASR_SERVICE_URL', 'http://127.0.0.1:8001'), '/') . '/import-youtube';
        $payload = json_encode(['url' => $ytUrl, 'max_duration' => $maxDuration], JSON_UNESCAPED_UNICODE);
        $fp = fopen($destPath, 'wb');
        if (!$fp) {
            return ['ok' => false, 'error' => 'Không thể tạo tệp lưu âm thanh YouTube.'];
        }
        $headers = [];
        $ch = curl_init($url);
        curl_setopt_array($ch, [
            CURLOPT_POST => true,
            CURLOPT_POSTFIELDS => $payload,
            CURLOPT_HTTPHEADER => ['Content-Type: application/json'],
            CURLOPT_FILE => $fp,
            CURLOPT_TIMEOUT => 95,
            CURLOPT_HEADERFUNCTION => static function ($ch, string $line) use (&$headers): int {
                $parts = explode(':', $line, 2);
                if (count($parts) === 2) {
                    $headers[strtolower(trim($parts[0]))] = trim($parts[1]);
                }
                return strlen($line);
            },
        ]);
        curl_exec($ch);
        $code = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
        curl_close($ch);
        fclose($fp);
        if ($code < 200 || $code >= 300 || !is_file($destPath) || filesize($destPath) < 44) {
            @unlink($destPath);
            return ['ok' => false, 'error' => 'Không thể tải âm thanh từ YouTube (HTTP ' . $code . ').'];
        }
        return [
            'ok' => true,
            'title' => rawurldecode($headers['x-media-title'] ?? 'YouTube Video'),
            'duration_sec' => (float)($headers['x-media-duration'] ?? 10.0),
            'filename' => $headers['x-media-filename'] ?? 'youtube_clip.wav',
            'youtube_id' => $headers['x-youtube-id'] ?? '',
        ];
    }

    public static function liveTranslate(string $text, string $targetLang = 'vi'): array
    {
        $url = rtrim(Config::get('ASR_SERVICE_URL', 'http://127.0.0.1:8001'), '/') . '/live-translate';
        return self::postJson($url, ['text' => $text, 'target_lang' => $targetLang], 20);
    }

    public static function translate(string $text, array $segments, string $targetLang = 'en', array $aiCfg = []): array
    {
        $url = rtrim(Config::get('ASR_SERVICE_URL', 'http://127.0.0.1:8001'), '/') . '/translate';
        $payload = array_merge(['text' => $text, 'segments' => $segments, 'target_lang' => $targetLang], $aiCfg);
        return self::postJson($url, $payload, 60);
    }

    public static function translateMulti(string $text, array $segments, array $targetLangs, array $glossary = [], array $aiCfg = []): array
    {
        $url = rtrim(Config::get('ASR_SERVICE_URL', 'http://127.0.0.1:8001'), '/') . '/translate-multi';
        $payload = array_merge([
            'text' => $text,
            'segments' => $segments,
            'target_langs' => array_values($targetLangs),
            'glossary' => array_values($glossary),
        ], $aiCfg);
        return self::postJson($url, $payload, 90);
    }

    public static function semanticRank(string $query, array $documents): array
    {
        $url = rtrim(Config::get('ASR_SERVICE_URL', 'http://127.0.0.1:8001'), '/') . '/semantic-search';
        return self::postJson($url, ['query' => $query, 'documents' => $documents], 10);
    }

    public static function chatSearch(string $query, array $items, array $aiCfg = []): array
    {
        $url = rtrim(Config::get('ASR_SERVICE_URL', 'http://127.0.0.1:8001'), '/') . '/chat-search';
        $payload = array_merge(['query' => $query, 'items' => array_values($items)], $aiCfg);
        return self::postJson($url, $payload, 50);
    }

    public static function classifyBatch(array $items): array
    {
        $url = rtrim(Config::get('ASR_SERVICE_URL', 'http://127.0.0.1:8001'), '/') . '/classify-batch';
        return self::postJson($url, ['items' => array_values($items)], 60);
    }

    private static function postJson(string $url, array $payload, int $timeout): array
    {
        $body = json_encode($payload, JSON_UNESCAPED_UNICODE);
        if (function_exists('curl_init')) {
            $ch = curl_init($url);
            curl_setopt_array($ch, [
                CURLOPT_POST => true,
                CURLOPT_POSTFIELDS => $body,
                CURLOPT_HTTPHEADER => ['Content-Type: application/json'],
                CURLOPT_RETURNTRANSFER => true,
                CURLOPT_TIMEOUT => $timeout,
                CURLOPT_CONNECTTIMEOUT => min(5, $timeout),
            ]);
            $raw = curl_exec($ch);
            $code = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
            curl_close($ch);
            $json = is_string($raw) ? json_decode($raw, true) : null;
            if ($code >= 200 && $code < 300 && is_array($json)) {
                return ['ok' => true, 'data' => $json];
            }
            return ['ok' => false, 'error' => 'AI service unavailable'];
        }
        $ctx = stream_context_create([
            'http' => [
                'method' => 'POST',
                'header' => "Content-Type: application/json\r\n",
                'content' => $body,
                'timeout' => $timeout,
                'ignore_errors' => true,
            ],
        ]);
        $raw = @file_get_contents($url, false, $ctx);
        $json = is_string($raw) ? json_decode($raw, true) : null;
        return is_array($json) ? ['ok' => true, 'data' => $json] : ['ok' => false, 'error' => 'AI service unavailable'];
    }

    private static function sendWithCurl(
        string $url,
        int $timeout,
        string $filePath,
        string $originalFilename,
        int $recordingId,
        ?string $simulateError,
        bool $denoise,
        bool $accurateMode = false,
        string $language = 'auto'
    ): array {
        $ch = curl_init($url);
        $postFields = [
            'recording_id' => (string)$recordingId,
            'language' => $language !== '' ? $language : 'auto',
            'file' => new CURLFile($filePath, 'application/octet-stream', $originalFilename),
        ];
        if ($simulateError !== null && $simulateError !== '') {
            $postFields['simulate_error'] = $simulateError;
        }
        if ($denoise) {
            $postFields['denoise'] = '1';
        }
        if ($accurateMode) {
            $postFields['accurate_mode'] = '1';
        }
        curl_setopt_array($ch, [
            CURLOPT_POST => true,
            CURLOPT_POSTFIELDS => $postFields,
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_TIMEOUT => $timeout,
            CURLOPT_CONNECTTIMEOUT => min(5, $timeout),
        ]);
        $raw = curl_exec($ch);
        $errno = curl_errno($ch);
        $errMsg = curl_error($ch);
        $httpCode = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
        curl_close($ch);

        if ($errno !== 0 || $raw === false) {
            return ['ok' => false, 'error' => 'Lỗi kết nối/hết thời gian chờ tới dịch vụ Python ASR: ' . $errMsg];
        }
        return self::parseResponse((string)$raw, $httpCode);
    }

    private static function sendWithStreams(
        string $url,
        int $timeout,
        string $filePath,
        string $originalFilename,
        int $recordingId,
        ?string $simulateError,
        bool $denoise,
        bool $accurateMode = false,
        string $language = 'auto'
    ): array {
        $boundary = '----Nhom16Asr' . bin2hex(random_bytes(8));
        $eol = "\r\n";
        $body = '';
        $fields = ['recording_id' => (string)$recordingId, 'language' => $language !== '' ? $language : 'auto'];
        if ($simulateError !== null && $simulateError !== '') {
            $fields['simulate_error'] = $simulateError;
        }
        if ($denoise) {
            $fields['denoise'] = '1';
        }
        if ($accurateMode) {
            $fields['accurate_mode'] = '1';
        }
        foreach ($fields as $name => $val) {
            $body .= "--{$boundary}{$eol}Content-Disposition: form-data; name=\"{$name}\"{$eol}{$eol}{$val}{$eol}";
        }
        $fileBytes = (string)file_get_contents($filePath);
        $safeName = str_replace('"', '', $originalFilename);
        $body .= "--{$boundary}{$eol}Content-Disposition: form-data; name=\"file\"; filename=\"{$safeName}\"{$eol}";
        $body .= "Content-Type: application/octet-stream{$eol}{$eol}{$fileBytes}{$eol}--{$boundary}--{$eol}";

        $ctx = stream_context_create([
            'http' => [
                'method' => 'POST',
                'header' => "Content-Type: multipart/form-data; boundary={$boundary}\r\n",
                'content' => $body,
                'timeout' => $timeout,
                'ignore_errors' => true,
            ],
        ]);
        $raw = @file_get_contents($url, false, $ctx);
        $httpCode = 0;
        if (isset($http_response_header[0]) && preg_match('/HTTP\/\S+\s+(\d+)/', $http_response_header[0], $m)) {
            $httpCode = (int)$m[1];
        }
        if ($raw === false) {
            return ['ok' => false, 'error' => 'Không thể kết nối tới dịch vụ Python ASR tại ' . $url];
        }
        return self::parseResponse($raw, $httpCode);
    }

    private static function parseResponse(string $raw, int $httpCode): array
    {
        $json = json_decode($raw, true);
        if ($httpCode < 200 || $httpCode >= 300 || !is_array($json)) {
            $detail = is_array($json) && isset($json['detail']) ? (string)$json['detail'] : "HTTP {$httpCode}";
            return ['ok' => false, 'error' => 'Dịch vụ Python ASR trả lỗi: ' . $detail];
        }
        return [
            'ok' => true,
            'text' => (string)($json['text'] ?? ''),
            'segments' => is_array($json['segments'] ?? null) ? $json['segments'] : [],
            'duration_sec' => (float)($json['duration_sec'] ?? 0),
            'model' => (string)($json['model'] ?? 'unknown'),
            'latency_ms' => (int)($json['latency_ms'] ?? 0),
            'denoise_applied' => (bool)($json['denoise_applied'] ?? false),
        ];
    }
}
