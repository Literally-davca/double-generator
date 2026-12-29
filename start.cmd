@echo off
setlocal
cd /d "%~dp0"

echo ==================================================
echo   Double Generator - Local Web Server Launcher
echo ==================================================

where node >nul 2>nul
if errorlevel 1 (
    echo [CHYBA] Node.js nebyl nalezen.
    echo Pro spusteni mimo prohlizec pouzij samostatnou portable aplikaci double-generator.exe,
    echo nebo nainstaluj Node.js z https://nodejs.org.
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
