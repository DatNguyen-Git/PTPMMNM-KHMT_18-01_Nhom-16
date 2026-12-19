param(
    [switch]$WithWhisper
)
$ErrorActionPreference = "Stop"
$RepoRoot = Split-Path -Parent $PSScriptRoot
Set-Location $RepoRoot

Write-Host "==> [1/4] Tao .env (mac dinh SQLite sieu nhe cho Windows)..."
if (-not (Test-Path ".env")) {
    Copy-Item ".env.example" ".env"
    (Get-Content ".env") -replace '^DB_CONNECTION=.*', 'DB_CONNECTION=sqlite' | Set-Content ".env" -Encoding UTF8
}
New-Item -ItemType Directory -Force -Path "storage/audio" | Out-Null

Write-Host "==> [2/4] Tao moi truong ao Python (asr-python/.venv)..."
if (-not (Test-Path "asr-python/.venv/Scripts/python.exe")) {
    python -m venv asr-python/.venv
}
& "asr-python/.venv/Scripts/pip.exe" install -q -r asr-python/requirements.txt
if ($WithWhisper) {
    Write-Host "    Cai dat faster-whisper (CTranslate2 CPU int8)..."
    & "asr-python/.venv/Scripts/pip.exe" install -r asr-python/requirements-whisper.txt
}

Write-Host "==> [3/4] Khoi tao CSDL SQLite..."
& "asr-python/.venv/Scripts/python.exe" -c "import sqlite3, pathlib; c=sqlite3.connect('storage/voice_archive.sqlite'); c.executescript(pathlib.Path('database/migrations/001_init_sqlite.sql').read_text(encoding='utf-8')); c.close()"

Write-Host "==> [4/4] Hoan tat! Chay ung dung bang: .\scripts\run.ps1"
