@echo off
setlocal
if not exist "%~dp0patcher.ps1" (
  echo.
  echo [ERROR] Required files not found next to Uninstall.cmd.
  echo It looks like you opened Uninstall.cmd directly inside the ZIP archive.
  echo Please EXTRACT the entire ZIP file to a folder first, then run Uninstall.cmd again.
  echo.
  pause
  exit /b 1
)
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0patcher.ps1" -Action Uninstall
echo.
pause
