@echo off
rem Double-click to run the weekly home scrape (Hoogvliet + Gall).
rem See scripts\weekly-scrape.mjs for what it does.
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed. Install it from https://nodejs.org and try again.
  pause
  exit /b 1
)
node scripts\weekly-scrape.mjs %*
echo.
pause
