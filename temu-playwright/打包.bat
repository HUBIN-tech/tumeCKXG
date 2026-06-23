@echo off
title Temu Auto - Build
cd /d "%~dp0.."
powershell -ExecutionPolicy Bypass -File scripts\build-dist.ps1
pause
