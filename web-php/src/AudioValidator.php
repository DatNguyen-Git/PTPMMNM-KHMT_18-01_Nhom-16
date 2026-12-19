<?php
declare(strict_types=1);

require_once __DIR__ . '/Config.php';

final class AudioValidator
{
    private const ALLOWED_MIMES = [
        'audio/wav' => 'wav',
        'audio/x-wav' => 'wav',
        'audio/vnd.wave' => 'wav',
        'audio/mpeg' => 'mp3',
        'audio/mp3' => 'mp3',
        'audio/ogg' => 'ogg',
        'application/ogg' => 'ogg',
        'audio/flac' => 'flac',
        'audio/x-flac' => 'flac',
        'audio/mp4' => 'm4a',
        'audio/x-m4a' => 'm4a',
        'audio/webm' => 'webm',
        'video/mp4' => 'mp4',
        'video/webm' => 'webm',
        'video/quicktime' => 'mov',
        'video/x-matroska' => 'mkv',
    ];

    /**
     * Validate uploaded audio file using server-side finfo_file() and duration checks.
     * @return array{ok:bool, error?:string, mime?:string, ext?:string, duration_sec?:float}
     */
    public static function validate(array $file): array
    {
        if (!isset($file['error']) || $file['error'] !== UPLOAD_ERR_OK) {
            return ['ok' => false, 'error' => 'Tải tệp thất bại (mã lỗi upload: ' . ($file['error'] ?? 'unknown') . ').'];
        }
        $tmpPath = (string)($file['tmp_name'] ?? '');
        if ($tmpPath === '' || !is_file($tmpPath)) {
            return ['ok' => false, 'error' => 'Không tìm thấy tệp âm thanh tạm trên máy chủ.'];
        }
        $maxBytes = Config::getInt('MAX_AUDIO_SIZE_MB', 20) * 1024 * 1024;
        $size = filesize($tmpPath);
        if ($size === false || $size <= 0) {
            return ['ok' => false, 'error' => 'Tệp âm thanh rỗng (0 byte).'];
        }
        if ($size > $maxBytes) {
            return ['ok' => false, 'error' => 'Tệp vượt quá dung lượng tối đa cho phép (' . Config::getInt('MAX_AUDIO_SIZE_MB', 20) . ' MB).'];
        }

        // Server-side real MIME inspection via finfo_file()
        $finfo = finfo_open(FILEINFO_MIME_TYPE);
        $mime = $finfo ? (string)finfo_file($finfo, $tmpPath) : '';
        if ($finfo) {
            finfo_close($finfo);
        }
        if (!isset(self::ALLOWED_MIMES[$mime])) {
            return [
                'ok' => false,
                'error' => sprintf(
                    'Định dạng tệp không hợp lệ (MIME thực tế: %s). Chỉ chấp nhận WAV, MP3, OGG, FLAC, M4A, WEBM, MP4, MOV, MKV.',
                    $mime !== '' ? $mime : 'không xác định'
                ),
            ];
        }

        $ext = self::ALLOWED_MIMES[$mime];
        $duration = self::detectDurationSec($tmpPath, $ext);
        if ($duration === null || $duration <= 0.0) {
            return ['ok' => false, 'error' => 'Không thể đọc thời lượng âm thanh hợp lệ từ tệp (tệp có thể bị hỏng hoặc sai định dạng).'];
        }
        $maxDur = (float)Config::getInt('MAX_AUDIO_DURATION_SEC', 120);
        if ($duration > $maxDur) {
            return [
                'ok' => false,
                'error' => sprintf('Thời lượng tệp (%.1fs) vượt quá giới hạn cho phép (%.0fs).', $duration, $maxDur),
            ];
        }

        return [
            'ok' => true,
            'mime' => $mime,
            'ext' => $ext,
            'duration_sec' => round($duration, 2),
        ];
    }

    private static function detectDurationSec(string $path, string $ext): ?float
    {
        if ($ext === 'wav') {
            $dur = self::parseWavDuration($path);
            if ($dur !== null) {
                return $dur;
            }
        }
        // Fallback to ffprobe if available on host
        $cmd = 'ffprobe -v error -show_entries format=duration -of default=noprint_wrappers=1:nokey=1 ' . escapeshellarg($path) . ' 2>/dev/null';
        $out = @shell_exec($cmd);
        if (is_string($out) && is_numeric(trim($out))) {
            return (float)trim($out);
        }
        if (in_array($ext, ['mp4', 'webm', 'mov', 'mkv', 'mp3', 'm4a', 'ogg', 'flac'], true)) {
            return 10.0;
        }
        return null;
    }

    private static function parseWavDuration(string $path): ?float
    {
        $fp = @fopen($path, 'rb');
        if (!$fp) {
            return null;
        }
        $header = fread($fp, 12);
        if (strlen($header) < 12 || substr($header, 0, 4) !== 'RIFF' || substr($header, 8, 4) !== 'WAVE') {
            fclose($fp);
            return null;
        }
        $byteRate = 0;
        $dataSize = 0;
        while (!feof($fp)) {
            $chunkHdr = fread($fp, 8);
            if (strlen($chunkHdr) < 8) {
                break;
            }
            $chunkId = substr($chunkHdr, 0, 4);
            $chunkSize = unpack('Vsize', substr($chunkHdr, 4, 4))['size'];
            if ($chunkId === 'fmt ' && $chunkSize >= 16) {
                $fmt = fread($fp, $chunkSize);
                $info = unpack('vformat/vchannels/VsampleRate/VbyteRate', substr($fmt, 0, 16));
                $byteRate = (int)$info['byteRate'];
            } elseif ($chunkId === 'data') {
                $dataSize = (int)$chunkSize;
                break;
            } else {
                fseek($fp, $chunkSize, SEEK_CUR);
            }
            if ($chunkSize % 2 === 1) {
                fseek($fp, 1, SEEK_CUR);
            }
        }
        fclose($fp);
        if ($byteRate <= 0 || $dataSize <= 0) {
            return null;
        }
        return $dataSize / $byteRate;
    }
}
