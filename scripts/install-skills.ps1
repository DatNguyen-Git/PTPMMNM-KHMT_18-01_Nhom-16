$ErrorActionPreference = "Stop"
$RepoRoot = Split-Path -Parent $PSScriptRoot
$Src = Join-Path $RepoRoot ".agents/skills"
$Dest = Join-Path $env:USERPROFILE ".agents/skills"
New-Item -ItemType Directory -Force -Path $Dest | Out-Null
Copy-Item -Path "$Src\*" -Destination $Dest -Recurse -Force
Write-Host "==> Da cai dat toan bo Agent Skills Nhom 16 vao $Dest"
