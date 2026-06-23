@echo off
title Temu Auto - Cancel
cd /d "%~dp0"
node src\cli-cancel.js
echo.
pause
