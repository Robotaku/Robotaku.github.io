@echo off
rem Start the chase-game online server. Friends on Tailscale can join with the join URL.
cd /d %~dp0

where npm >nul 2>nul
if errorlevel 1 (
  echo Node.js was not found. Install the LTS version from https://nodejs.org/ and try again.
  pause
  exit /b 1
)

if not exist node_modules (
  echo First run: installing packages...
  call npm install
  if errorlevel 1 goto fail
)

echo Starting the server. Send the JOIN URL to friends. Press Ctrl+C to stop.
echo Do not share the ADMIN URL (it contains a secret token).
call npm run serve -- --host 0.0.0.0
goto end

:fail
echo npm install failed. See the messages above.

:end
pause
