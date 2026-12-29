$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

Write-Host "==> 1/3 Building web bundle (dist/)..." -ForegroundColor Cyan
npm run build
if ($LASTEXITCODE -ne 0) { throw "Web build failed" }

Write-Host "==> 2/3 Copying dist/ into cmd/server/web/..." -ForegroundColor Cyan
$webTarget = Join-Path $root "cmd\server\web"
if (Test-Path $webTarget) { Remove-Item -Recurse -Force $webTarget }
Copy-Item -Recurse -Force (Join-Path $root "dist") $webTarget

Write-Host "==> 3/3 Compiling portable single-file double-generator.exe..." -ForegroundColor Cyan
Set-Location (Join-Path $root "cmd\server")
$env:GOOS = "windows"
$env:GOARCH = "amd64"
$env:CGO_ENABLED = "0"
go build -trimpath -ldflags "-s -w" -o (Join-Path $root "double-generator.exe") .
if ($LASTEXITCODE -ne 0) { throw "Go build failed" }

$sizeMb = [Math]::Round((Get-Item (Join-Path $root "double-generator.exe")).Length / 1MB, 2)
Write-Host "Done! Built double-generator.exe ($sizeMb MB)" -ForegroundColor Green
