@echo off
rem Double-click to install or update. It asks Windows for administrator rights by itself.
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0install.ps1" %*
if errorlevel 1 pause
