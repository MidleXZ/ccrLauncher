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

where cargo >nul 2>nul
if errorlevel 1 (
  echo Rust is required. Install Rust 1.90+ from https://rustup.rs/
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

echo Building the launcher backend...
call npm run build
if errorlevel 1 goto :fail

echo Building the rust-glass front-end...
call npm run build:rust
if errorlevel 1 goto :fail

if exist bridge.json del bridge.json

echo Starting ccrLauncher (rust-glass)...
"node_modules\electron\dist\electron.exe" .
if errorlevel 1 goto :fail
goto :end

:fail
echo.
echo Failed to start. See the errors above.
pause
exit /b 1

:end
popd
endlocal
