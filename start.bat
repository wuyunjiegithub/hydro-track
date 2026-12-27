@echo off
setlocal
cd /d "%~dp0"
title LottoLab Launcher
if exist "backend\.venv\Scripts\python.exe" (
  "backend\.venv\Scripts\python.exe" -X utf8 "%~dp0start.py" %*
) else (
  python -X utf8 "%~dp0start.py" %*
)
if errorlevel 1 (
  echo.
  echo [LottoLab] Startup exited with an error.
  pause
)
