<?php
declare(strict_types=1);

$uri = parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH) ?: '/';
$publicDir = __DIR__;

// 1. Original Topic 10 PHP endpoints (100% preserved for E2E tests & embed-demo)
if ($uri === '/api.php') {
    require $publicDir . '/api.php';
    return true;
}
if ($uri === '/audio.php') {
    require $publicDir . '/audio.php';
    return true;
}
if ($uri === '/classic' || $uri === '/classic/') {
    require $publicDir . '/index.php';
    return true;
}

// 2. Upstream Scriberr Frontend REST API adapter (/api/v1/*)
if (str_starts_with($uri, '/api/v1/')) {
    require $publicDir . '/scriberr_api.php';
    return true;
}

// 3. Static files inside compiled Scriberr Vite dist (web-php/public/app/)
$appDir = $publicDir . '/app';
$candidate = realpath($appDir . $uri);
if ($candidate !== false && str_starts_with($candidate, realpath($appDir)) && is_file($candidate)) {
    $ext = strtolower(pathinfo($candidate, PATHINFO_EXTENSION));
    $mimes = [
        'html' => 'text/html; charset=utf-8',
        'js' => 'application/javascript; charset=utf-8',
        'mjs' => 'application/javascript; charset=utf-8',
        'css' => 'text/css; charset=utf-8',
        'svg' => 'image/svg+xml',
        'png' => 'image/png',
        'jpg' => 'image/jpeg',
        'jpeg' => 'image/jpeg',
        'webp' => 'image/webp',
        'ico' => 'image/x-icon',
        'woff' => 'font/woff',
        'woff2' => 'font/woff2',
        'json' => 'application/json',
    ];
    header('Content-Type: ' . ($mimes[$ext] ?? 'application/octet-stream'));
    readfile($candidate);
    return true;
}

// 4. Legacy assets under /assets/
$pubCandidate = realpath($publicDir . $uri);
if ($uri !== '/' && $pubCandidate !== false && str_starts_with($pubCandidate, realpath($publicDir)) && is_file($pubCandidate)) {
    return false;
}

// 5. SPA Fallback -> Compiled Scriberr index.html (serves /, /audio/:id, /settings, /settings/cli)
$indexHtml = $appDir . '/index.html';
if (is_file($indexHtml)) {
    header('Content-Type: text/html; charset=utf-8');
    readfile($indexHtml);
    return true;
}

// Fallback to classic PHP view if Vite dist has not been built yet
require $publicDir . '/index.php';
return true;
