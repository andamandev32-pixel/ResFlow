@echo off
rem ================================================================
rem  ResFlow - install the slip reader (OCR). Run ONCE on the shop server,
rem  while it still has internet: it downloads Python packages (~900 MB)
rem  and the OCR models. After this the reader works fully offline.
rem  Needs Python 3.11 (python.org, tick "Add to PATH").
rem ================================================================
cd /d "%~dp0"
set PYTHONIOENCODING=utf-8
rem paddle needs the Visual C++ 2015-2022 x64 runtime ("DLL load failed while importing libpaddle")
if not exist "%SystemRoot%\System32\vcruntime140_1.dll" (
    echo Installing Visual C++ runtime...
    winget install -e --silent --accept-package-agreements --accept-source-agreements --id Microsoft.VCRedist.2015+.x64
)
py -3.11 -m venv .venv || goto :fail
.venv\Scripts\python.exe -m pip install --upgrade pip || goto :fail
.venv\Scripts\python.exe -m pip install -r requirements.txt || goto :fail
.venv\Scripts\python.exe server.py --warmup || goto :fail
rem fast engine (OpenVINO, ~3x faster) - optional: if it fails the normal engine above is used
call "%~dp0setup-openvino.bat" --no-pause
echo.
echo Done. Start the reader with start.bat
pause
exit /b 0
:fail
echo.
echo SETUP FAILED - see the messages above.
pause
exit /b 1
