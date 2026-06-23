@echo off
title Temu Auto - Start
cd /d "%~dp0"

if not exist "node_modules\" (
    echo [ERROR] Run: npm install
    pause
    exit /b 1
)

if not exist ".run\" mkdir ".run"

echo.
echo ========================================
echo   Temu Auto - Start
echo ========================================
echo.
echo Tips:
echo   - Keep your Chrome open (logged in to Temu)
echo   - Script uses same login, will NOT close your Chrome
echo   - Log: .run\run.log
echo   - Errors: .run\error.log
echo.

node src\cli-run.js

echo.
echo Finished. See .run\run.log for details.
pause
