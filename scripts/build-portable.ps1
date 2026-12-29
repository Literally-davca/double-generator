$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

Write-Host "==> 1/2 Building web bundle (dist/)..." -ForegroundColor Cyan
npm run build
if ($LASTEXITCODE -ne 0) { throw "Web build failed" }

Write-Host "==> 2/2 Compiling standalone portable Windows desktop app (double-generator.exe)..." -ForegroundColor Cyan
Set-Location (Join-Path $root "desktop")
cargo build --release
if ($LASTEXITCODE -ne 0) { throw "Rust desktop build failed" }

$builtExe = Join-Path $root "desktop\target\release\double-generator.exe"
$outExe = Join-Path $root "double-generator.exe"
Copy-Item -Force $builtExe $outExe

$sizeMb = [Math]::Round((Get-Item $outExe).Length / 1MB, 2)
Write-Host "Done! Built standalone portable desktop app: double-generator.exe ($sizeMb MB)" -ForegroundColor Green
