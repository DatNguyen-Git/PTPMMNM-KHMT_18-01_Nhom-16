<?php
declare(strict_types=1);

require_once __DIR__ . '/Config.php';
require_once __DIR__ . '/Database.php';

final class GoogleAuthService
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
            $pdo->exec("CREATE TABLE IF NOT EXISTS google_connections (
                id SERIAL PRIMARY KEY,
                email VARCHAR(255) NOT NULL DEFAULT '',
                name VARCHAR(255) NOT NULL DEFAULT '',
                picture VARCHAR(500) NOT NULL DEFAULT '',
                access_token TEXT NOT NULL DEFAULT '',
                refresh_token TEXT NOT NULL DEFAULT '',
                expires_at INTEGER NOT NULL DEFAULT 0,
                auth_mode VARCHAR(30) NOT NULL DEFAULT 'oauth',
                updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
            )");
        } else {
            $pdo->exec("CREATE TABLE IF NOT EXISTS google_connections (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                email TEXT NOT NULL DEFAULT '',
                name TEXT NOT NULL DEFAULT '',
                picture TEXT NOT NULL DEFAULT '',
                access_token TEXT NOT NULL DEFAULT '',
                refresh_token TEXT NOT NULL DEFAULT '',
                expires_at INTEGER NOT NULL DEFAULT 0,
                auth_mode TEXT NOT NULL DEFAULT 'oauth',
                updated_at TEXT NOT NULL DEFAULT (datetime('now'))
            )");
        }
    }

    public static function clientId(): string
    {
        return trim(Config::get('GOOGLE_CLIENT_ID', ''));
    }

    public static function clientSecret(): string
    {
        return trim(Config::get('GOOGLE_CLIENT_SECRET', ''));
    }

    public static function redirectUri(): string
    {
        $base = rtrim(Config::get('APP_BASE_URL', 'http://127.0.0.1:8000'), '/');
        return $base . '/api.php?action=google_callback';
    }

    public static function isOAuthConfigured(): bool
    {
        return self::clientId() !== '' && self::clientSecret() !== '';
    }

    public static function isSmtpConfigured(): bool
    {
        return trim(Config::get('SMTP_HOST', '')) !== ''
            && trim(Config::get('SMTP_USER', '')) !== ''
            && trim(Config::get('SMTP_PASS', '')) !== '';
    }

    public static function getConnection(): ?array
    {
        self::ensureTable();
        $row = Database::pdo()->query('SELECT * FROM google_connections ORDER BY id DESC LIMIT 1')->fetch();
        return is_array($row) && trim((string)($row['email'] ?? '')) !== '' ? $row : null;
    }

    public static function saveConnection(array $data): array
    {
        self::ensureTable();
        $pdo = Database::pdo();
        $pdo->exec('DELETE FROM google_connections');
        $stmt = $pdo->prepare('INSERT INTO google_connections (email, name, picture, access_token, refresh_token, expires_at, auth_mode)
            VALUES (:email, :name, :pic, :at, :rt, :exp, :mode)');
        $stmt->execute([
            ':email' => trim((string)($data['email'] ?? '')),
            ':name' => trim((string)($data['name'] ?? '')),
            ':pic' => trim((string)($data['picture'] ?? '')),
            ':at' => (string)($data['access_token'] ?? ''),
            ':rt' => (string)($data['refresh_token'] ?? ''),
            ':exp' => (int)($data['expires_at'] ?? 0),
            ':mode' => (string)($data['auth_mode'] ?? 'oauth'),
        ]);
        return self::getConnection() ?? $data;
    }

    public static function disconnect(): void
    {
        self::ensureTable();
        Database::pdo()->exec('DELETE FROM google_connections');
    }

    public static function buildAuthUrl(string $customClientId = ''): string
    {
        $cid = trim($customClientId) !== '' ? trim($customClientId) : self::clientId();
        $params = http_build_query([
            'client_id' => $cid,
            'redirect_uri' => self::redirectUri(),
            'response_type' => 'code',
            'scope' => 'openid email profile https://www.googleapis.com/auth/calendar.events https://www.googleapis.com/auth/gmail.send',
            'access_type' => 'offline',
            'prompt' => 'consent',
        ]);
        return 'https://accounts.google.com/o/oauth2/v2/auth?' . $params;
    }

    public static function exchangeCode(string $code): array
    {
        if (!self::isOAuthConfigured()) {
            return ['ok' => false, 'error' => 'Chưa cấu hình GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET trong .env'];
        }
        $tok = self::httpFormPost('https://oauth2.googleapis.com/token', [
            'code' => $code,
            'client_id' => self::clientId(),
            'client_secret' => self::clientSecret(),
            'redirect_uri' => self::redirectUri(),
            'grant_type' => 'authorization_code',
        ]);
        if (empty($tok['access_token'])) {
            return ['ok' => false, 'error' => (string)($tok['error_description'] ?? $tok['error'] ?? 'Không đổi được Google OAuth token')];
        }
        $profile = self::fetchUserProfile((string)$tok['access_token']);
        $saved = self::saveConnection([
            'email' => $profile['email'] ?? '',
            'name' => $profile['name'] ?? ($profile['email'] ?? 'Google User'),
            'picture' => $profile['picture'] ?? '',
            'access_token' => (string)$tok['access_token'],
            'refresh_token' => (string)($tok['refresh_token'] ?? ''),
            'expires_at' => time() + (int)($tok['expires_in'] ?? 3500),
            'auth_mode' => 'oauth',
        ]);
        return ['ok' => true, 'user' => self::publicUser($saved)];
    }

    public static function connectWithAccessToken(string $accessToken): array
    {
        $profile = self::fetchUserProfile($accessToken);
        if (empty($profile['email'])) {
            return ['ok' => false, 'error' => 'Google access token không hợp lệ hoặc đã hết hạn.'];
        }
        $saved = self::saveConnection([
            'email' => (string)$profile['email'],
            'name' => (string)($profile['name'] ?? $profile['email']),
            'picture' => (string)($profile['picture'] ?? ''),
            'access_token' => $accessToken,
            'refresh_token' => '',
            'expires_at' => time() + 3500,
            'auth_mode' => 'gis',
        ]);
        return ['ok' => true, 'user' => self::publicUser($saved)];
    }

    public static function getValidAccessToken(): string
    {
        $conn = self::getConnection();
        if (!$conn || empty($conn['access_token'])) {
            return '';
        }
        if ((int)$conn['expires_at'] > time() + 60) {
            return (string)$conn['access_token'];
        }
        if (!empty($conn['refresh_token']) && self::isOAuthConfigured()) {
            $tok = self::httpFormPost('https://oauth2.googleapis.com/token', [
                'client_id' => self::clientId(),
                'client_secret' => self::clientSecret(),
                'refresh_token' => (string)$conn['refresh_token'],
                'grant_type' => 'refresh_token',
            ]);
            if (!empty($tok['access_token'])) {
                self::saveConnection([
                    'email' => $conn['email'],
                    'name' => $conn['name'],
                    'picture' => $conn['picture'],
                    'access_token' => (string)$tok['access_token'],
                    'refresh_token' => (string)$conn['refresh_token'],
                    'expires_at' => time() + (int)($tok['expires_in'] ?? 3500),
                    'auth_mode' => $conn['auth_mode'],
                ]);
                return (string)$tok['access_token'];
            }
        }
        return (string)$conn['access_token'];
    }

    public static function buildGoogleCalendarTemplateUrl(array $schedule): string
    {
        $tz = new \DateTimeZone(Config::get('APP_TIMEZONE', 'Asia/Ho_Chi_Minh'));
        try {
            $dtStart = new \DateTimeImmutable((string)($schedule['scheduled_at'] ?? 'now'), $tz);
        } catch (\Throwable) {
            $dtStart = new \DateTimeImmutable('now', $tz);
        }
        $dur = max(5, (int)($schedule['duration_min'] ?? 30));
        $dtEnd = $dtStart->modify("+{$dur} minutes");
        $utc = new \DateTimeZone('UTC');
        $dates = $dtStart->setTimezone($utc)->format('Ymd\THis\Z') . '/' . $dtEnd->setTimezone($utc)->format('Ymd\THis\Z');
        $details = trim(
            "Nền tảng: " . ($schedule['platform'] ?? 'Google Meet') . "\n"
            . (!empty($schedule['meeting_url']) ? "Link phòng họp: " . $schedule['meeting_url'] . "\n" : '')
            . (!empty($schedule['notes']) ? "Ghi chú: " . $schedule['notes'] . "\n" : '')
            . "Tạo bởi S2T — Kho ghi âm & Chép lời AI (Nhóm 16)"
        );
        return 'https://calendar.google.com/calendar/render?' . http_build_query([
            'action' => 'TEMPLATE',
            'text' => (string)($schedule['title'] ?? 'Lịch họp S2T'),
            'dates' => $dates,
            'details' => $details,
            'location' => (string)($schedule['meeting_url'] ?: ($schedule['platform'] ?? 'Google Meet')),
        ]);
    }

    public static function createCalendarEventAndEmail(array $schedule): array
    {
        $notifyEmail = trim((string)($schedule['notify_email'] ?? ''));
        $remindMin = max(1, (int)($schedule['remind_before_min'] ?? 15));
        $accessToken = self::getValidAccessToken();
        $eventId = '';
        $eventLink = self::buildGoogleCalendarTemplateUrl($schedule);
        $emailSent = false;
        $channel = 'calendar_link';
        $message = 'Đã tạo lịch hẹn & liên kết Google Calendar.';

        if ($accessToken !== '') {
            $tzName = Config::get('APP_TIMEZONE', 'Asia/Ho_Chi_Minh');
            $tz = new \DateTimeZone($tzName);
            try {
                $dtStart = new \DateTimeImmutable((string)($schedule['scheduled_at'] ?? 'now'), $tz);
            } catch (\Throwable) {
                $dtStart = new \DateTimeImmutable('now', $tz);
            }
            $dtEnd = $dtStart->modify('+' . max(5, (int)($schedule['duration_min'] ?? 30)) . ' minutes');
            $payload = [
                'summary' => (string)($schedule['title'] ?? 'Lịch họp S2T'),
                'location' => (string)($schedule['meeting_url'] ?: ($schedule['platform'] ?? 'Google Meet')),
                'description' => trim(
                    "Nền tảng: " . ($schedule['platform'] ?? 'Google Meet') . "\n"
                    . (!empty($schedule['meeting_url']) ? "Link phòng họp: " . $schedule['meeting_url'] . "\n" : '')
                    . (!empty($schedule['notes']) ? "Ghi chú: " . $schedule['notes'] . "\n" : '')
                    . "Nhắc lịch tự động từ S2T."
                ),
                'start' => ['dateTime' => $dtStart->format(\DateTimeInterface::RFC3339), 'timeZone' => $tzName],
                'end' => ['dateTime' => $dtEnd->format(\DateTimeInterface::RFC3339), 'timeZone' => $tzName],
                'reminders' => [
                    'useDefault' => false,
                    'overrides' => [
                        ['method' => 'email', 'minutes' => $remindMin],
                        ['method' => 'popup', 'minutes' => min(10, $remindMin)],
                    ],
                ],
            ];
            if ($notifyEmail !== '') {
                $payload['attendees'] = [['email' => $notifyEmail]];
            }
            $calRes = self::httpJsonPost(
                'https://www.googleapis.com/calendar/v3/calendars/primary/events?sendUpdates=all',
                $payload,
                ['Authorization: Bearer ' . $accessToken]
            );
            if (!empty($calRes['id'])) {
                $eventId = (string)$calRes['id'];
                $eventLink = (string)($calRes['htmlLink'] ?? $eventLink);
                $emailSent = true;
                $channel = 'google_calendar_api';
                $message = "Đã đồng bộ Google Calendar & đặt nhắc Email trước {$remindMin} phút!";
            }
            if ($notifyEmail !== '') {
                $gmOk = self::sendViaGmailApi($accessToken, $notifyEmail, $schedule, $eventLink);
                if ($gmOk) {
                    $emailSent = true;
                    $channel = $eventId !== '' ? 'google_calendar+gmail' : 'gmail_api';
                    $message = "Đã gửi email thông báo tới {$notifyEmail} qua Gmail & đồng bộ Google Calendar!";
                }
            }
        }

        if (!$emailSent && $notifyEmail !== '' && self::isSmtpConfigured()) {
            if (self::sendViaSmtp($notifyEmail, $schedule, $eventLink)) {
                $emailSent = true;
                $channel = 'smtp';
                $message = "Đã gửi email nhắc lịch tới {$notifyEmail} qua SMTP!";
            }
        }

        return [
            'event_id' => $eventId,
            'event_link' => $eventLink,
            'email_sent' => $emailSent,
            'channel' => $channel,
            'message' => $message,
        ];
    }

    public static function buildIcsContent(array $schedule): string
    {
        $tz = new \DateTimeZone(Config::get('APP_TIMEZONE', 'Asia/Ho_Chi_Minh'));
        try {
            $dtStart = new \DateTimeImmutable((string)($schedule['scheduled_at'] ?? 'now'), $tz);
        } catch (\Throwable) {
            $dtStart = new \DateTimeImmutable('now', $tz);
        }
        $dur = max(5, (int)($schedule['duration_min'] ?? 30));
        $dtEnd = $dtStart->modify("+{$dur} minutes");
        $utc = new \DateTimeZone('UTC');
        $startUtc = $dtStart->setTimezone($utc)->format('Ymd\THis\Z');
        $endUtc = $dtEnd->setTimezone($utc)->format('Ymd\THis\Z');
        $remindMin = max(1, (int)($schedule['remind_before_min'] ?? 15));
        $uid = 's2t-schedule-' . ($schedule['id'] ?? time()) . '@s2t.local';
        $title = str_replace(["\r", "\n"], ' ', (string)($schedule['title'] ?? 'Lịch họp S2T'));
        $desc = str_replace(["\r", "\n"], '\\n', trim(
            "Nền tảng: " . ($schedule['platform'] ?? 'Google Meet') . "\n"
            . (!empty($schedule['meeting_url']) ? "Link: " . $schedule['meeting_url'] . "\n" : '')
            . (!empty($schedule['notes']) ? "Ghi chú: " . $schedule['notes'] : '')
        ));
        return implode("\r\n", [
            'BEGIN:VCALENDAR',
            'VERSION:2.0',
            'PRODID:-//S2T Nhom 16//Schedule//VI',
            'METHOD:PUBLISH',
            'BEGIN:VEVENT',
            'UID:' . $uid,
            'DTSTAMP:' . gmdate('Ymd\THis\Z'),
            'DTSTART:' . $startUtc,
            'DTEND:' . $endUtc,
            'SUMMARY:' . $title,
            'DESCRIPTION:' . $desc,
            'LOCATION:' . str_replace(["\r", "\n"], ' ', (string)($schedule['meeting_url'] ?: ($schedule['platform'] ?? 'Google Meet'))),
            'BEGIN:VALARM',
            'TRIGGER:-PT' . $remindMin . 'M',
            'ACTION:DISPLAY',
            'DESCRIPTION:Nhắc lịch họp S2T: ' . $title,
            'END:VALARM',
            'END:VEVENT',
            'END:VCALENDAR',
            '',
        ]);
    }

    public static function publicUser(?array $conn): ?array
    {
        if (!$conn) {
            return null;
        }
        return [
            'email' => (string)($conn['email'] ?? ''),
            'name' => (string)($conn['name'] ?? ''),
            'picture' => (string)($conn['picture'] ?? ''),
            'auth_mode' => (string)($conn['auth_mode'] ?? 'oauth'),
            'has_oauth_token' => !empty($conn['access_token']),
        ];
    }

    private static function fetchUserProfile(string $accessToken): array
    {
        $ch = curl_init('https://www.googleapis.com/oauth2/v2/userinfo');
        curl_setopt_array($ch, [
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_HTTPHEADER => ['Authorization: Bearer ' . $accessToken],
            CURLOPT_TIMEOUT => 12,
        ]);
        $raw = curl_exec($ch);
        curl_close($ch);
        $j = is_string($raw) ? json_decode($raw, true) : null;
        return is_array($j) ? $j : [];
    }

    private static function sendViaGmailApi(string $accessToken, string $toEmail, array $schedule, string $calLink): bool
    {
        $subject = '[S2T] Nhắc lịch họp: ' . (string)($schedule['title'] ?? 'Cuộc họp');
        $bodyText = "Xin chào,\r\n\r\n"
            . "Bạn có lịch hẹn ghi âm & chép lời S2T:\r\n"
            . "- Cuộc họp: " . ($schedule['title'] ?? '') . "\r\n"
            . "- Nền tảng: " . ($schedule['platform'] ?? 'Google Meet') . "\r\n"
            . "- Thời gian: " . str_replace('T', ' ', (string)($schedule['scheduled_at'] ?? '')) . " (" . ($schedule['duration_min'] ?? 30) . " phút)\r\n"
            . (!empty($schedule['meeting_url']) ? "- Link phòng họp: " . $schedule['meeting_url'] . "\r\n" : '')
            . (!empty($schedule['notes']) ? "- Ghi chú: " . $schedule['notes'] . "\r\n" : '')
            . "- Google Calendar: " . $calLink . "\r\n\r\n"
            . "Trân trọng,\r\nS2T Studio — Nhóm 16";

        $mime = "To: {$toEmail}\r\n"
            . "Subject: =?UTF-8?B?" . base64_encode($subject) . "?=\r\n"
            . "MIME-Version: 1.0\r\n"
            . "Content-Type: text/plain; charset=UTF-8\r\n"
            . "Content-Transfer-Encoding: base64\r\n\r\n"
            . chunk_split(base64_encode($bodyText));
        $rawB64 = rtrim(strtr(base64_encode($mime), '+/', '-_'), '=');
        $res = self::httpJsonPost(
            'https://gmail.googleapis.com/gmail/v1/users/me/messages/send',
            ['raw' => $rawB64],
            ['Authorization: Bearer ' . $accessToken]
        );
        return !empty($res['id']);
    }

    private static function sendViaSmtp(string $toEmail, array $schedule, string $calLink): bool
    {
        $host = trim(Config::get('SMTP_HOST', 'smtp.gmail.com'));
        $port = (int)Config::get('SMTP_PORT', '587');
        $user = trim(Config::get('SMTP_USER', ''));
        $pass = trim(Config::get('SMTP_PASS', ''));
        if ($host === '' || $user === '' || $pass === '') {
            return false;
        }
        $fp = @stream_socket_client("tcp://{$host}:{$port}", $errno, $errstr, 10);
        if (!$fp) {
            return false;
        }
        $read = static function () use ($fp): string {
            $out = '';
            while ($line = fgets($fp, 515)) {
                $out .= $line;
                if (isset($line[3]) && $line[3] === ' ') break;
            }
            return $out;
        };
        $cmd = static function (string $c) use ($fp, $read): string {
            fwrite($fp, $c . "\r\n");
            return $read();
        };
        $read();
        $cmd('EHLO s2t.local');
        if ($port === 587) {
            $cmd('STARTTLS');
            @stream_socket_enable_crypto($fp, true, STREAM_CRYPTO_METHOD_TLS_CLIENT);
            $cmd('EHLO s2t.local');
        }
        $cmd('AUTH LOGIN');
        $cmd(base64_encode($user));
        $authResp = $cmd(base64_encode($pass));
        if (!str_starts_with($authResp, '235')) {
            fclose($fp);
            return false;
        }
        $cmd("MAIL FROM:<{$user}>");
        $cmd("RCPT TO:<{$toEmail}>");
        $cmd('DATA');
        $subject = '[S2T] Nhắc lịch họp: ' . (string)($schedule['title'] ?? 'Cuộc họp');
        $body = "Xin chào,\r\n\r\nBạn có lịch hẹn trên S2T:\r\n"
            . "- Cuộc họp: " . ($schedule['title'] ?? '') . "\r\n"
            . "- Nền tảng: " . ($schedule['platform'] ?? 'Google Meet') . "\r\n"
            . "- Thời gian: " . str_replace('T', ' ', (string)($schedule['scheduled_at'] ?? '')) . "\r\n"
            . (!empty($schedule['meeting_url']) ? "- Link phòng: " . $schedule['meeting_url'] . "\r\n" : '')
            . "- Google Calendar: " . $calLink . "\r\n";
        $msg = "From: S2T Studio <{$user}>\r\nTo: <{$toEmail}>\r\n"
            . "Subject: =?UTF-8?B?" . base64_encode($subject) . "?=\r\n"
            . "MIME-Version: 1.0\r\nContent-Type: text/plain; charset=UTF-8\r\n\r\n"
            . $body . "\r\n.";
        $sendResp = $cmd($msg);
        $cmd('QUIT');
        fclose($fp);
        return str_starts_with($sendResp, '250');
    }

    private static function httpFormPost(string $url, array $fields): array
    {
        $ch = curl_init($url);
        curl_setopt_array($ch, [
            CURLOPT_POST => true,
            CURLOPT_POSTFIELDS => http_build_query($fields),
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_TIMEOUT => 15,
        ]);
        $raw = curl_exec($ch);
        curl_close($ch);
        $j = is_string($raw) ? json_decode($raw, true) : null;
        return is_array($j) ? $j : [];
    }

    private static function httpJsonPost(string $url, array $payload, array $headers = []): array
    {
        $ch = curl_init($url);
        curl_setopt_array($ch, [
            CURLOPT_POST => true,
            CURLOPT_POSTFIELDS => json_encode($payload, JSON_UNESCAPED_UNICODE),
            CURLOPT_HTTPHEADER => array_merge(['Content-Type: application/json'], $headers),
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_TIMEOUT => 15,
        ]);
        $raw = curl_exec($ch);
        curl_close($ch);
        $j = is_string($raw) ? json_decode($raw, true) : null;
        return is_array($j) ? $j : [];
    }
}
