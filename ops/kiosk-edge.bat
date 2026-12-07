@echo off
rem ================================================================
rem  ResFlow - open the kiosk in full screen (run on the kiosk machine)
rem  Same as "screen-edge.bat kiosk": no address to edit in this file.
rem  It uses localhost on the server PC; other machines are asked once
rem  and remembered. To change it later: screen-edge.bat ip
rem ================================================================
call "%~dp0screen-edge.bat" kiosk %*
