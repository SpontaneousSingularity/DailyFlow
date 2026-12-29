@echo off
setlocal
cd /d "%~dp0"
if not exist "backend\.env" (echo Run setup.bat first.& pause & exit /b 1)
if not exist "frontend\dist\index.html" (
  echo Building frontend for production...
  pushd frontend
  call npm run build
  if errorlevel 1 (popd & pause & exit /b 1)
  popd
)
echo Starting DailyFlow on http://localhost:5000 ...
start "" cmd /c "timeout /t 2 /nobreak >nul & start http://localhost:5000"
cd /d "%~dp0backend"
node server.js
pause
