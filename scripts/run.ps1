$ErrorActionPreference = "Stop"
$RepoRoot = Split-Path -Parent $PSScriptRoot
Set-Location $RepoRoot

$PyExe = Join-Path $RepoRoot "asr-python/.venv/Scripts/python.exe"
if (-not (Test-Path $PyExe)) { $PyExe = "python" }

Write-Host "==> Khoi chay Python ASR (:8001), PHP Web (:8000), Embed Demo (:8002)..."
$env:PYTHONPATH = Join-Path $RepoRoot "asr-python"
$asr = Start-Process -FilePath $PyExe -ArgumentList "-m","uvicorn","app.main:app","--host","127.0.0.1","--port","8001" -PassThru
$php = Start-Process -FilePath "php" -ArgumentList "-S","127.0.0.1:8000","-t","web-php/public" -PassThru
$emb = Start-Process -FilePath $PyExe -ArgumentList "-m","http.server","8002","--directory","embed-demo" -PassThru

Write-Host "Ung dung chinh : http://127.0.0.1:8000"
Write-Host "Python ASR API : http://127.0.0.1:8001/health"
Write-Host "Embed Demo     : http://127.0.0.1:8002"
Write-Host "Nhan Enter de dung toan bo dich vu..."
Read-Host | Out-Null
Stop-Process -Id $asr.Id,$php.Id,$emb.Id -Force -ErrorAction SilentlyContinue
