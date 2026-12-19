<?php
declare(strict_types=1);

require_once __DIR__ . '/../src/Database.php';

header('Access-Control-Allow-Origin: *');

$id = isset($_GET['id']) ? (int)$_GET['id'] : 0;
if ($id <= 0) {
    http_response_code(400);
    exit('Invalid recording id');
}

$stmt = Database::pdo()->prepare('SELECT audio_path, mime_type, audio_filename FROM recordings WHERE id = :id');
$stmt->execute([':id' => $id]);
$row = $stmt->fetch();

if (!$row || !is_file((string)$row['audio_path'])) {
    http_response_code(404);
    exit('Audio not found');
}

$path = (string)$row['audio_path'];
if (isset($_GET['enhanced']) && $_GET['enhanced'] === '1' && is_file($path . '.enhanced.wav')) {
    $path = $path . '.enhanced.wav';
    $row['mime_type'] = 'audio/wav';
}
$size = filesize($path);
$mime = (string)$row['mime_type'] ?: 'audio/wav';

header('Content-Type: ' . $mime);
header('Accept-Ranges: bytes');
header('Cache-Control: no-store');

$start = 0;
$end = $size - 1;
if (isset($_SERVER['HTTP_RANGE']) && preg_match('/bytes=(\d*)-(\d*)/', $_SERVER['HTTP_RANGE'], $m)) {
    if ($m[1] !== '') {
        $start = (int)$m[1];
    }
    if ($m[2] !== '') {
        $end = min($end, (int)$m[2]);
    }
    if ($start > $end || $start >= $size) {
        http_response_code(416);
        header("Content-Range: bytes */{$size}");
        exit;
    }
    http_response_code(206);
    header("Content-Range: bytes {$start}-{$end}/{$size}");
}
$length = $end - $start + 1;
header('Content-Length: ' . $length);

$fp = fopen($path, 'rb');
fseek($fp, $start);
$remaining = $length;
while ($remaining > 0 && !feof($fp)) {
    $chunk = fread($fp, min(8192, $remaining));
    if ($chunk === false) {
        break;
    }
    echo $chunk;
    $remaining -= strlen($chunk);
}
fclose($fp);
