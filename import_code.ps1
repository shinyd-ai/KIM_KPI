# import_code.ps1
# Restore source code from base64 text file
# Run: powershell -ExecutionPolicy Bypass -File import_code.ps1
# Requirement: pkpi_base64.txt must be in the same folder as this script

$b64file = "$PSScriptRoot\pkpi_base64.txt"
$dest    = "C:\AI\P_KPI"
$zip     = "$env:TEMP\pkpi_restore.zip"

if (-not (Test-Path $b64file)) {
    Write-Host "Error: file not found: $b64file" -ForegroundColor Red
    Write-Host "Place pkpi_base64.txt in the same folder as this script."
    exit 1
}

Write-Host "Decoding base64..." -ForegroundColor Cyan
$b64   = [IO.File]::ReadAllText($b64file, [Text.Encoding]::ASCII).Trim()
$bytes = [Convert]::FromBase64String($b64)
[IO.File]::WriteAllBytes($zip, $bytes)

Write-Host "Extracting..." -ForegroundColor Cyan
if (-not (Test-Path $dest)) { New-Item -ItemType Directory -Path $dest | Out-Null }
Expand-Archive -Path $zip -DestinationPath $dest -Force

Remove-Item $zip -Force

$envExample = "$dest\server\.env.example"
$envFile    = "$dest\server\.env"
if ((Test-Path $envExample) -and (-not (Test-Path $envFile))) {
    Copy-Item $envExample $envFile
    Write-Host "Created server/.env from .env.example — please edit it." -ForegroundColor Yellow
}

Write-Host ""
Write-Host "Done! Restored to: $dest" -ForegroundColor Green
Write-Host ""
Write-Host "Next steps:" -ForegroundColor Yellow
Write-Host "  1. cd server  &&  npm install"
Write-Host "  2. cd client  &&  npm install"
Write-Host "  3. Edit server/.env (JWT_SECRET, CORS_ORIGIN)"
Write-Host "  4. cd server  &&  node src/db/migrate.js"
Write-Host "  5. Start server and client"
