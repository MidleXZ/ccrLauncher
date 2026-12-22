#!/usr/bin/env bash
# ccrLauncher — one-command runner for Linux and macOS.
set -euo pipefail

cd "$(dirname "$0")"

# Electron cannot run as root without --no-sandbox and loses access to the user's display/audio session.
# If invoked via sudo, drop privileges back to the invoking user while preserving display/audio variables.
if [ "$(id -u)" -eq 0 ] && [ -n "${SUDO_USER:-}" ] && [ "$SUDO_USER" != "root" ]; then
  USER_HOME="$(getent passwd "$SUDO_USER" | cut -d: -f6)"
  USER_UID="${SUDO_UID:-$(id -u "$SUDO_USER")}"
  exec sudo -u "$SUDO_USER" \
    HOME="${USER_HOME:-$HOME}" \
    XDG_RUNTIME_DIR="${XDG_RUNTIME_DIR:-/run/user/$USER_UID}" \
    DISPLAY="${DISPLAY:-}" \
    WAYLAND_DISPLAY="${WAYLAND_DISPLAY:-}" \
    XAUTHORITY="${XAUTHORITY:-${USER_HOME:-$HOME}/.Xauthority}" \
    DBUS_SESSION_BUS_ADDRESS="${DBUS_SESSION_BUS_ADDRESS:-unix:path=/run/user/$USER_UID/bus}" \
    bash "$0" "$@"
fi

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

# Ensure binaries and symlinks in node_modules are executable (e.g. if copied across filesystems).
mkdir -p node_modules/.bin
[ -f node_modules/electron-vite/bin/electron-vite.js ] && ln -sf ../electron-vite/bin/electron-vite.js node_modules/.bin/electron-vite
[ -f node_modules/electron/cli.js ] && ln -sf ../electron/cli.js node_modules/.bin/electron
[ -f node_modules/typescript/bin/tsc ] && ln -sf ../typescript/bin/tsc node_modules/.bin/tsc
[ -f node_modules/vite/bin/vite.js ] && ln -sf ../vite/bin/vite.js node_modules/.bin/vite
[ -f node_modules/electron-builder/cli.js ] && ln -sf ../electron-builder/cli.js node_modules/.bin/electron-builder
chmod +x \
  node_modules/electron/dist/electron \
  node_modules/electron/dist/chrome-sandbox \
  node_modules/electron/dist/chrome_crashpad_handler \
  node_modules/electron-vite/bin/electron-vite.js \
  node_modules/electron/cli.js \
  node_modules/typescript/bin/tsc \
  node_modules/vite/bin/vite.js \
  node_modules/@esbuild/*/bin/esbuild 2>/dev/null || true

if [ "${1:-}" = "dev" ] || [ "${1:-}" = "--dev" ]; then
  echo "Starting ccrLauncher in development mode (React renderer)..."
  exec npm run dev
fi

if ! command -v cargo >/dev/null 2>&1; then
  echo "Rust is not installed; falling back to the React front-end." >&2
  echo "Install Rust 1.90+ from https://rustup.rs/ to use the native rust-glass UI." >&2
  echo "Starting ccrLauncher..."
  exec npm start
fi

echo "Building the rust-glass front-end..."
npm run build:rust

echo "Building the launcher backend..."
npm run build

echo "Starting ccrLauncher (rust-glass)..."
exec npm start
