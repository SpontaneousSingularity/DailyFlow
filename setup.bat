@echo off
setlocal
cd /d "%~dp0"
echo === DailyFlow setup ===
where node >nul 2>nul || (echo Node.js LTS is required. Install it from https://nodejs.org/ & pause & exit /b 1)
where npm >nul 2>nul || (echo npm was not found. Reinstall Node.js LTS. & pause & exit /b 1)
if not exist "backend\.env" copy "backend\.env.example" "backend\.env" >nul
echo Installing backend packages...
pushd backend
call npm install
if errorlevel 1 (popd & pause & exit /b 1)
popd
echo Installing frontend packages...
pushd frontend
call npm install
if errorlevel 1 (popd & pause & exit /b 1)
popd
echo.
echo Setup complete. Edit backend\.env and change ADMIN_PASSWORD and JWT_SECRET.
echo Ensure MongoDB Community Server is installed and running.
pause
