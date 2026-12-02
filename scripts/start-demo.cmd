@echo off
rem Double-click to start the frontend demo with the cards. See start-demo.ps1.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0start-demo.ps1" %*
pause
