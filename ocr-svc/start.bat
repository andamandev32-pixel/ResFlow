@echo off
rem  ResFlow - start the slip reader (OCR) on 127.0.0.1:5102.
rem  If it is not running the shop still sells; slips are read by the
rem  weaker built-in reader and more of them go to the cashier.
cd /d "%~dp0"
set PYTHONIOENCODING=utf-8
.venv\Scripts\python.exe server.py
