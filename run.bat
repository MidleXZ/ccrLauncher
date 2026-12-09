@echo off
setlocal
pushd "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is required. Install Node.js 20+ from https://nodejs.org/.
  pause
  exit /b 1
)

where npm >nul 2>nul
if errorlevel 1 (
  echo npm is required. Install Node.js 20+ from https://nodejs.org/.
  pause
  exit /b 1
)

if not exist "node_modules" (
  echo Installing dependencies...
  call npm install
  if errorlevel 1 goto :fail
)

if not exist "node_modules\electron\dist" (
  echo Downloading Electron...
  call node "node_modules\electron\install.js"
  if errorlevel 1 goto :fail
)

if /I "%~1"=="dev" goto :dev
if /I "%~1"=="--dev" goto :dev

echo Starting ccrLauncher...
call npm start
if errorlevel 1 goto :fail
goto :end

:dev
echo Starting ccrLauncher in development mode...
call npm run dev
if errorlevel 1 goto :fail
goto :end

:fail
echo.
echo Failed to start ccrLauncher.
pause
exit /b 1

:end
popd
endlocal
