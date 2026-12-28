@echo off
setlocal
cd /d "%~dp0"
if not exist "backend\.env" (echo Run setup.bat first.& pause & exit /b 1)
start "DailyFlow API" cmd /k "cd /d "%~dp0backend" && npm run dev"
timeout /t 3 /nobreak >nul
start "DailyFlow UI" cmd /k "cd /d "%~dp0frontend" && npm run dev"
timeout /t 4 /nobreak >nul
start http://localhost:5173
