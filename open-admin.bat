@echo off
title ChargeShare Admin Control Tower
cd /d "%~dp0"

echo ==================================================
echo   ChargeShare Admin Control Tower
echo ==================================================

if not exist "node_modules" (
  echo Installing Admin workspace dependencies...
  call npm install --workspace=@chargeshare/admin --workspace=@chargeshare/api-client --workspace=@chargeshare/shared-config --workspace=@chargeshare/shared-types --include-workspace-root
  if errorlevel 1 (
    echo Failed to install dependencies.
    pause
    exit /b 1
  )
)

echo Starting Admin Dashboard on http://localhost:5173 ...
start "" /b cmd /c "timeout /t 2 /nobreak >nul && start http://localhost:5173"
call npm run dev:admin
if errorlevel 1 (
  echo Admin server exited with an error.
  pause
)
