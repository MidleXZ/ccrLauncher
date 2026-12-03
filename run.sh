#!/usr/bin/env bash
# CCR Launcher — one-command runner for Linux and macOS.
set -euo pipefail

cd "$(dirname "$0")"

if ! command -v node >/dev/null 2>&1; then
  echo "Node.js is required. Install Node.js 20+ from https://nodejs.org/." >&2
  exit 1
fi

if ! command -v npm >/dev/null 2>&1; then
  echo "npm is required. Install Node.js 20+ from https://nodejs.org/." >&2
  exit 1
fi

if [ ! -d node_modules ]; then
  echo "Installing dependencies..."
  npm install
fi

# npm can skip Electron's postinstall on some systems, so make sure it exists.
if [ ! -d node_modules/electron/dist ]; then
  echo "Downloading Electron..."
  node node_modules/electron/install.js
fi

if [ "${1:-}" = "dev" ] || [ "${1:-}" = "--dev" ]; then
  echo "Starting CCR Launcher in development mode..."
  exec npm run dev
fi

echo "Starting CCR Launcher..."
exec npm start
