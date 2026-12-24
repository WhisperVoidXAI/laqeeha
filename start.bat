@echo off
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is needed to run this page on your computer: https://nodejs.org
  pause
  exit /b 1
)
node serve.js
pause
