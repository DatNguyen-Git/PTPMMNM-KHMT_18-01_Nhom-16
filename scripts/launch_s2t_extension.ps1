# S2T v5.0 — Mở Microsoft Edge / Chrome đã nạp sẵn Extension S2T Live
# Tự hiện icon S2T trên YouTube, Discord, Google Meet và tự bắt nguồn m3u8 / audio!
$ExtDir = (Resolve-Path "$PSScriptRoot\..\browser-extension").Path
$ProfileDir = Join-Path $env:TEMP "s2t-edge-ext-profile"
$EdgeExe = "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"
if (-not (Test-Path $EdgeExe)) { $EdgeExe = "C:\Program Files\Microsoft\Edge\Application\msedge.exe" }
if (-not (Test-Path $EdgeExe)) { $EdgeExe = "C:\Program Files\Google\Chrome\Application\chrome.exe" }

Write-Host ">>> Đang mở trình duyệt với S2T Extension tại: $ExtDir" -ForegroundColor Cyan
Start-Process -FilePath $EdgeExe -ArgumentList @(
  "--user-data-dir=`"$ProfileDir`"",
  "--load-extension=`"$ExtDir`"",
  "--no-first-run",
  "http://127.0.0.1:8000",
  "https://www.youtube.com",
  "https://discord.com/app"
)
