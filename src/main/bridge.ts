import { app, BrowserWindow, ipcMain } from 'electron'
import { createServer, type IncomingMessage, type ServerResponse } from 'http'
import { randomBytes } from 'crypto'
import { writeFileSync, unlinkSync } from 'fs'
import { join } from 'path'
import type { Services } from './ipc'
import { tasks } from './services/tasks'

/**
 * Local HTTP bridge for the native Rust UI (rust-ui/).
 *
 * The Electron process stays the launcher backend (all services, downloads,
 * auth and game launching); the Rust window is the front-end. Calls go:
 *   Rust UI --HTTP--> bridge --'bridge:call' IPC--> preload proxy --> api.*
 * State that changes often (config, tasks, launch state) is answered
 * directly from the services here so polling stays cheap.
 *
 * Discovery: writes bridge.json (port + token) into userData and the
 * working directory; the Rust app polls those locations.
 */

interface BridgeResult {
  ok: boolean
  result?: unknown
  error?: string
}

const pending = new Map<number, { resolve: (r: BridgeResult) => void; timer: NodeJS.Timeout }>()
let nextId = 1
let lastSeen = Date.now()
let everSeen = false
const startedAt = Date.now()

ipcMain.on('bridge:result', (_event, payload: { id: number } & BridgeResult) => {
  const entry = pending.get(payload.id)
  if (!entry) return
  pending.delete(payload.id)
  clearTimeout(entry.timer)
  entry.resolve(payload)
})

function callRenderer(method: string, args: unknown[]): Promise<BridgeResult> {
  const win = BrowserWindow.getAllWindows().find((w) => !w.isDestroyed())
  if (!win) return Promise.resolve({ ok: false, error: 'Backend window is not ready yet.' })
  const id = nextId++
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      pending.delete(id)
      resolve({ ok: false, error: `Timed out waiting for the backend to answer "${method}".` })
    }, 600_000)
    timer.unref?.()
    pending.set(id, { resolve, timer })
    win.webContents.send('bridge:call', { id, method, args })
  })
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let data = ''
    req.setEncoding('utf8')
    req.on('data', (chunk: string) => {
      data += chunk
      if (data.length > 4_000_000) req.destroy(new Error('Request too large'))
    })
    req.on('end', () => resolve(data))
    req.on('error', reject)
  })
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  const text = JSON.stringify(body)
  res.writeHead(status, {
    'Content-Type': 'application/json',
    'Content-Length': Buffer.byteLength(text),
    Connection: 'close'
  })
  res.end(text)
}

export function startBridge(services: Services): () => void {
  const token = randomBytes(24).toString('hex')
  const discoveryPaths = [
    join(services.config.userData, 'bridge.json'),
    ...(app.isPackaged ? [] : [join(process.cwd(), 'bridge.json')])
  ]
  let stopped = false

  const server = createServer(async (req, res) => {
    try {
      if (req.method === 'GET' && req.url === '/health') {
        sendJson(res, 200, { ok: true })
        return
      }
      if (req.method !== 'POST' || (req.url !== '/rpc' && req.url !== '/shutdown')) {
        sendJson(res, 404, { ok: false, error: 'Not found' })
        return
      }
      const body = JSON.parse(await readBody(req)) as { token?: string; method?: string; args?: unknown[] }
      if (body.token !== token) {
        sendJson(res, 403, { ok: false, error: 'Invalid bridge token' })
        return
      }
      lastSeen = Date.now()
      everSeen = true

      if (req.url === '/shutdown') {
        sendJson(res, 200, { ok: true })
        setTimeout(() => app.quit(), 100)
        return
      }

      const method = body.method ?? ''
      const args = Array.isArray(body.args) ? body.args : []

      // Fast paths answered from the services directly (used for polling).
      if (method === 'config:get') {
        sendJson(res, 200, { ok: true, result: services.config.get() })
        return
      }
      if (method === 'tasks:list') {
        sendJson(res, 200, { ok: true, result: tasks.list() })
        return
      }
      if (method === 'auth:getState') {
        sendJson(res, 200, { ok: true, result: services.auth.getState() })
        return
      }
      if (method === 'launch:getState') {
        sendJson(res, 200, {
          ok: true,
          result: { state: services.launcher.getState(), logs: services.launcher.getLogs() }
        })
        return
      }

      const result = await callRenderer(method, args)
      sendJson(res, result.ok ? 200 : 500, result)
    } catch (error) {
      sendJson(res, 500, {
        ok: false,
        error: error instanceof Error ? error.message : String(error)
      })
    }
  })

  server.listen(0, '127.0.0.1', () => {
    if (stopped) return
    const address = server.address()
    if (!address || typeof address === 'string') return
    const info = { port: address.port, token, pid: process.pid }
    const text = JSON.stringify(info, null, 2)
    for (const target of discoveryPaths) {
      try {
        writeFileSync(target, text, { mode: 0o600 })
      } catch {
        /* discovery falls back to the other location */
      }
    }
  })

  // If the Rust window goes away without a clean shutdown (crash, task
  // manager), quit instead of lingering as a hidden backend forever.
  const watchdog = setInterval(() => {
    if (stopped) return
    const idleFor = Date.now() - lastSeen
    if ((everSeen && idleFor > 30_000) || (!everSeen && Date.now() - startedAt > 180_000)) {
      app.quit()
    }
  }, 5_000)
  watchdog.unref?.()

  // Used when Electron falls back to the React renderer, and on normal quit:
  // without this, the idle watchdog would still quit the app after a few
  // minutes, and a stale bridge.json would point at a dead port.
  const cleanup = (): void => {
    if (stopped) return
    stopped = true
    clearInterval(watchdog)
    app.removeListener('before-quit', cleanup)
    server.close()
    for (const target of discoveryPaths) {
      try {
        unlinkSync(target)
      } catch {
        /* already gone */
      }
    }
  }
  app.once('before-quit', cleanup)
  return cleanup
}
