@echo off
setlocal
cd /d "%~dp0"

echo ==================================================
echo   Double Generator - Local Launcher
echo ==================================================

REM 1. If portable single-file executable exists, launch it directly (zero dependencies)
if exist "%~dp0double-generator.exe" (
    echo Spoustim portable double-generator.exe ...
    start "" "%~dp0double-generator.exe"
    exit /b 0
)

REM 2. Otherwise start via Node.js + Vite preview
where node >nul 2>nul
if errorlevel 1 (
    echo [CHYBA] Node.js nebyl nalezen a double-generator.exe neexistuje.
    echo Nainstaluj Node.js (https://nodejs.org) nebo sestav double-generator.exe pomoci:
    echo   npm run build:portable
    pause
    exit /b 1
)

if not exist "node_modules" (
    echo Instaluji zavislosti (prvni spusteni)...
    call npm install
)

if not exist "dist\index.html" (
    echo Sestavuji aplikaci...
    call npm run build
)

echo Oteviram http://127.0.0.1:4173 v prohlizeci...
start "" cmd /c "timeout /t 2 /nobreak >nul && start http://127.0.0.1:4173"
call npm run preview
endlocal
