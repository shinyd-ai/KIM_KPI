# import_delta.ps1
# Apply changed files from pkpi_delta.txt
# Run: powershell -ExecutionPolicy Bypass -File import_delta.ps1
# Requirement: pkpi_delta.txt must be in the same folder as this script

$b64file = "$PSScriptRoot\pkpi_delta.txt"
$dest    = "$PSScriptRoot\P_KPI"   # Change this if project is in a different location
$zip     = "$env:TEMP\pkpi_delta.zip"

# ── 프로젝트 경로 자동 감지 ────────────────────────────────────
# 이 스크립트가 P_KPI 폴더 안에 있으면 그 폴더를 사용
if (Test-Path "$PSScriptRoot\server\package.json") {
    $dest = $PSScriptRoot
    Write-Host "Project found at: $dest" -ForegroundColor Gray
} elseif (Test-Path "$PSScriptRoot\P_KPI\server\package.json") {
    $dest = "$PSScriptRoot\P_KPI"
    Write-Host "Project found at: $dest" -ForegroundColor Gray
} else {
    Write-Host "Project path: $dest" -ForegroundColor Gray
    Write-Host "(Edit dest variable if this is wrong)" -ForegroundColor Gray
}

# ── 파일 확인 ──────────────────────────────────────────────────
if (-not (Test-Path $b64file)) {
    Write-Host "Error: pkpi_delta.txt not found at $b64file" -ForegroundColor Red
    Write-Host "Place pkpi_delta.txt in the same folder as this script."
    exit 1
}

# ── 디코딩 및 압축 해제 ────────────────────────────────────────
Write-Host "Decoding base64..." -ForegroundColor Cyan
$b64   = [IO.File]::ReadAllText($b64file, [Text.Encoding]::ASCII).Trim()
$bytes = [Convert]::FromBase64String($b64)
[IO.File]::WriteAllBytes($zip, $bytes)

Write-Host "Applying changes to: $dest" -ForegroundColor Cyan
if (-not (Test-Path $dest)) { New-Item -ItemType Directory -Path $dest | Out-Null }

Expand-Archive -Path $zip -DestinationPath $dest -Force

Remove-Item $zip -Force

# ── 변경 파일 목록 표시 ────────────────────────────────────────
$listFile = "$PSScriptRoot\pkpi_delta_files.txt"
if (Test-Path $listFile) {
    Write-Host ""
    Write-Host "Updated files:" -ForegroundColor Green
    Get-Content $listFile | ForEach-Object { Write-Host "  + $_" -ForegroundColor Gray }
}

Write-Host ""
Write-Host "Done! Changes applied." -ForegroundColor Green
Write-Host ""
Write-Host "If server is running, restart it to apply backend changes." -ForegroundColor Yellow
Write-Host "If client is running (npm run dev), it will hot-reload automatically." -ForegroundColor Yellow
