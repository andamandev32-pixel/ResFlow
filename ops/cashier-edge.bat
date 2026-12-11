@echo off
rem ================================================================
rem  ResFlow - open the cashier in full screen (run on the cashier machine)
rem  Same as "screen-edge.bat cashier": no address to edit in this file.
rem  It uses localhost on the server PC; other machines are asked once
rem  and remembered. To change it later: screen-edge.bat ip
rem  Desktop icon for staff: cashier-edge.bat shortcut
rem ================================================================
call "%~dp0screen-edge.bat" cashier %*
