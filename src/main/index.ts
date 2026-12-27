import { app, BrowserWindow, shell } from 'electron'
import { spawn, type ChildProcess } from 'child_process'
import { existsSync } from 'fs'
import { join } from 'path'
import { createServices, registerIpc } from './ipc'
import { startBridge } from './bridge'

/**
 * ccrLauncher's front-end is the native rust-glass app in rust-ui/.
 * Electron stays behind it as the service backend (downloads, auth, game
 * launching) and talks to it through the local bridge. The React renderer is
 * kept as a fallback for `npm run dev` and machines without a Rust build.
 */
const FORCE_REACT = process.env['CCR_REACT_UI'] === '1'
const FORCE_RUST = process.env['CCR_RUST_UI'] === '1'

function rustBinary(): string | null {
  const name = process.platform === 'win32' ? 'ccr-launcher-rust.exe' : 'ccr-launcher-rust'
  const custom = process.env['CCR_RUST_BIN']
  const candidates = [
    ...(custom ? [custom] : []),
    ...(app.isPackaged
      ? [join(process.resourcesPath, name)]
      : [
          join(app.getAppPath(), 'rust-ui', 'target', 'release', name),
          join(app.getAppPath(), 'rust-ui', 'target', 'debug', name)
        ])
  ]
  return candidates.find((candidate) => existsSync(candidate)) ?? null
}

const RUST_BINARY = FORCE_REACT ? null : rustBinary()
const RUST_UI =
  !FORCE_REACT && !process.env['ELECTRON_RENDERER_URL'] && (RUST_BINARY !== null || FORCE_RUST)

if (!FORCE_REACT && !process.env['ELECTRON_RENDERER_URL'] && !RUST_BINARY && !FORCE_RUST) {
  console.warn(
    '[ccrLauncher] Native rust-glass UI not built; using the React fallback. Run "npm run build:rust" to build it.'
  )
}

app.setName('ccrLauncher')

const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
  if (!app.isPackaged) {
    // Fail loudly, so run.bat stays open and shows why nothing started.
    console.error('ccrLauncher is already running. Close it, including the installed version, and try again.')
    app.exit(1)
  }
  app.quit()
}

let mainWindow: BrowserWindow | null = null
let rustProcess: ChildProcess | null = null
let stopBridge: (() => void) | null = null
let quitting = false

function loadRenderer(): void {
  if (!mainWindow) return
  if (process.env['ELECTRON_RENDERER_URL']) {
    void mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    void mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1080,
    minHeight: 700,
    show: false,
    frame: false,
    backgroundColor: '#08080d',
    title: 'ccrLauncher',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      spellcheck: false
    }
  })

  mainWindow.setMenu(null)
  if (!RUST_UI) {
    mainWindow.once('ready-to-show', () => {
      mainWindow?.show()
    })
  }

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })

  mainWindow.webContents.on('will-navigate', (event, url) => {
    const current = mainWindow?.webContents.getURL() ?? ''
    if (url !== current) {
      event.preventDefault()
      if (/^https?:\/\//i.test(url)) void shell.openExternal(url)
    }
  })

  if (RUST_UI) {
    // Hidden window: it only hosts the preload proxy that forwards bridge
    // calls to the launcher services. The visible UI is the Rust window.
    mainWindow.webContents.once('did-finish-load', () => startRustUi())
    void mainWindow.loadURL('about:blank')
  } else {
    loadRenderer()
  }

  mainWindow.on('closed', () => {
    mainWindow = null
  })
}

/** Reveals the React front-end if the native one cannot start. */
function showRenderer(): void {
  console.warn('[ccrLauncher] Falling back to the React renderer.')
  stopBridge?.()
  stopBridge = null
  if (!mainWindow) createWindow()
  if (!mainWindow) return
  loadRenderer()
  mainWindow.webContents.once('did-finish-load', () => mainWindow?.show())
}

function startRustUi(): void {
  if (!RUST_BINARY) return
  rustProcess = spawn(RUST_BINARY, [], {
    stdio: app.isPackaged ? 'ignore' : 'inherit',
    windowsHide: true,
    env: { ...process.env, CCR_BRIDGE_FILE: join(app.getPath('userData'), 'bridge.json') }
  })
  rustProcess.on('error', () => {
    rustProcess = null
    showRenderer()
  })
  rustProcess.on('exit', (code) => {
    rustProcess = null
    if (quitting) return
    // A clean exit means the user closed the native window. Anything else is
    // a failure (no GPU, missing Vulkan/DX12, a panic, ...), so show the React
    // fallback instead of leaving the app with no window.
    if (code !== 0) {
      showRenderer()
      return
    }
    app.quit()
  })
}

app.whenReady().then(() => {
  app.setAppUserModelId('com.midlexz.ccrlauncher')
  const services = createServices()
  registerIpc(services)
  if (RUST_UI) stopBridge = startBridge(services)
  createWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('second-instance', () => {
  if (RUST_UI) return
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore()
    mainWindow.focus()
  }
})

app.on('before-quit', () => {
  quitting = true
  rustProcess?.kill()
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
