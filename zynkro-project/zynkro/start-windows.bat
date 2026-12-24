@echo off
setlocal
cd /d "%~dp0"
title ZYNKRO DIGITAL
where node >nul 2>nul || (echo Node.js 22.13 or newer is required. Install it from https://nodejs.org & goto :fail)
node -e "const [a,b]=process.versions.node.split('.').map(Number);process.exit(a>22||(a===22&&b>=13)?0:1)" || (echo Your Node.js is too old. Version 22.13 or newer is required. & goto :fail)
if not exist node_modules\express (
  echo Installing dependencies...
  call npm install || goto :fail
)
if not exist .env copy .env.example .env >nul
node scripts\migrate.js || goto :fail
node scripts\create-admin.js --if-missing || goto :fail
node src\server.js
:fail
echo.
pause
