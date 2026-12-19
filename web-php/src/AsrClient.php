<?php
declare(strict_types=1);

require_once __DIR__ . '/Config.php';

final class AsrClient
{
    /**
     * Call Python FastAPI ASR service over HTTP/JSON multipart upload.
     * @return array{ok:bool, text?:string, segments?:array, duration_sec?:float, model?:string, latency_ms?:int, error?:string}
     */
    public static function transcribe(string $filePath, string $originalFilename, int $recordingId, ?string $simulateError = null): array
    {
        $url = rtrim(Config::get('ASR_SERVICE_URL', 'http://127.0.0.1:8001'), '/') . '/transcribe';
        $timeout = max(2, Config::getInt('ASR_TIMEOUT_SECONDS', 30));

        if (!is_file($filePath)) {
            return ['ok' => false, 'error' => 'Không tìm thấy tệp âm thanh để gửi sang dịch vụ ASR.'];
        }

        if (function_exists('curl_init')) {
            return self::sendWithCurl($url, $timeout, $filePath, $originalFilename, $recordingId, $simulateError);
        }
        return self::sendWithStreams($url, $timeout, $filePath, $originalFilename, $recordingId, $simulateError);
    }

    private static function sendWithCurl(
        string $url,
        int $timeout,
        string $filePath,
        string $originalFilename,
        int $recordingId,
        ?string $simulateError
    ): array {
        $ch = curl_init($url);
        $postFields = [
            'recording_id' => (string)$recordingId,
            'language' => 'vi',
            'file' => new CURLFile($filePath, 'application/octet-stream', $originalFilename),
        ];
        if ($simulateError !== null && $simulateError !== '') {
            $postFields['simulate_error'] = $simulateError;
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
        ?string $simulateError
    ): array {
        $boundary = '----Nhom16Asr' . bin2hex(random_bytes(8));
        $eol = "\r\n";
        $body = '';
        $fields = ['recording_id' => (string)$recordingId, 'language' => 'vi'];
        if ($simulateError !== null && $simulateError !== '') {
            $fields['simulate_error'] = $simulateError;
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
        ];
    }
}
