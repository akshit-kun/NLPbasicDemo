@echo off
rem CADVoice: double-click this file to install (first time only) and open the app.
cd /d "%~dp0"
title CADVoice

where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo  Node.js is not installed.
  echo  Install the LTS version from https://nodejs.org ^(opening it now^),
  echo  then double-click START-WINDOWS.bat again.
  echo.
  start "" https://nodejs.org
  pause
  exit /b 1
)

for /f "tokens=1 delims=v." %%a in ('node -v') do set NODE_MAJOR=%%a
if %NODE_MAJOR% LSS 20 (
  echo.
  echo  Your Node.js is too old ^(found version %NODE_MAJOR%, need 20 or newer^).
  echo  Install the LTS version from https://nodejs.org and try again.
  echo.
  start "" https://nodejs.org
  pause
  exit /b 1
)

if not exist node_modules (
  echo.
  echo  First run: installing packages. This takes a minute or two...
  echo.
  call npm install --no-audit --no-fund
  if errorlevel 1 (
    echo.
    echo  Installing failed. Check your internet connection and try again.
    pause
    exit /b 1
  )
)

echo.
echo  Starting CADVoice... your browser will open by itself.
echo  Keep this window open while you use the app. Close it to stop.
echo.
call npm run dev -- --open
pause
