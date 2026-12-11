@echo off
cd /d "%~dp0"
chcp 65001 >nul
where py >nul 2>&1
if not errorlevel 1 (
 set "PY=py -3"
 set "PYW=pyw -3"
) else (
 set "PY=python"
 set "PYW=pythonw"
)
%PY% --version
if errorlevel 1 goto missing
%PY% -c "import edge_tts" >nul 2>&1
if errorlevel 1 (
 %PY% -m pip install -r requirements.txt
 if errorlevel 1 goto failed
)
start "" %PYW% kiosk_voice_ui.py
exit /b 0
:missing
echo Install Python 3 from https://www.python.org/downloads/ and enable Add Python to PATH.
pause
exit /b 1
:failed
echo Failed to install edge-tts. Check internet connection and copy the error above.
pause
exit /b 1
