@echo off
rem ================================================================
rem  ResFlow - restart the API so new code takes effect
rem
rem  Use after "git pull" / copying new code. Without this the running
rem  API keeps the OLD code (new buttons answer "Route ... not found").
rem  Pages already open in browsers reload by themselves.
rem
rem  1. stop the API (port 8080)
rem  2. run the ResFlow startup task again (it starts only what is down)
rem  3. wait until http://127.0.0.1:8080/api/health answers
rem ================================================================
chcp 65001 >nul
echo Stopping ResFlow API (port 8080)...
node "%~dp0kill-port.js" 8080
timeout /t 2 /nobreak >nul

echo Starting ResFlow again...
schtasks /Run /TN ResFlow >nul 2>&1
if errorlevel 1 (
  rem no autostart task on this machine - run the startup script directly
  start "" /min powershell -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "%~dp0..\run-resflow.ps1"
)
rem The startup script may still be busy (slip reader retries can take ~13 min)
rem and then ignores this run -> after 15 s start the API ourselves if still down.
timeout /t 15 /nobreak >nul
node "%~dp0start-api.js"

echo Waiting for the API (up to 60 seconds)...
powershell -NoProfile -Command ^
  "$t=(Get-Date).AddSeconds(60); do { try { if ((Invoke-WebRequest -UseBasicParsing -TimeoutSec 3 http://127.0.0.1:8080/api/health).StatusCode -eq 200) { exit 0 } } catch {}; Start-Sleep 2 } while ((Get-Date) -lt $t); exit 1"
if errorlevel 1 (
  echo.
  echo  !! API did not come back. Open logs\api.err.log and logs\start.log
  echo     and send a photo of the last lines to the technician.
) else (
  echo.
  echo  OK - ResFlow API restarted with the new code.
)
echo.
pause
