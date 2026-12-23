@echo off
rem Double-click to install or update. It asks Windows for administrator rights by itself.
rem The package carries node.exe packed smaller, so that it can be sent to a phone.
if not exist "%~dp0node.exe" if exist "%~dp0node.cab" "%SystemRoot%\System32\expand.exe" "%~dp0node.cab" "%~dp0node.exe" >nul
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0install.ps1" %*
if errorlevel 1 pause
