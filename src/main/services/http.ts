import { createWriteStream, existsSync, mkdirSync, renameSync, statSync, unlinkSync } from 'fs'
import { dirname } from 'path'
import { Readable } from 'stream'
import { pipeline } from 'stream/promises'

export const USER_AGENT =
  'CCRLauncher/0.1.0 (Minecraft launcher; +https://github.com/midlexz/ccr-launcher)'

export class HttpError extends Error {
  status: number
  constructor(message: string, status = 0) {
    super(message)
    this.name = 'HttpError'
    this.status = status
  }
}

function withTimeout(ms: number): AbortSignal {
  const controller = new AbortController()
  setTimeout(() => controller.abort(), ms).unref?.()
  return controller.signal
}

export async function fetchJson<T>(
  url: string,
  init: RequestInit = {},
  timeoutMs = 25000
): Promise<T> {
  let response: Response
  try {
    response = await fetch(url, {
      ...init,
      signal: init.signal ?? withTimeout(timeoutMs),
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'application/json',
        ...(init.headers ?? {})
      }
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    throw new HttpError(`Network request failed: ${message}`)
  }
  if (!response.ok) {
    let detail = ''
    try {
      const text = await response.text()
      detail = text.slice(0, 300)
    } catch {
      /* ignore */
    }
    throw new HttpError(
      `Request failed (${response.status} ${response.statusText})${detail ? `: ${detail}` : ''}`,
      response.status
    )
  }
  return (await response.json()) as T
}

export async function fetchText(url: string, init: RequestInit = {}, timeoutMs = 25000): Promise<string> {
  const response = await fetch(url, {
    ...init,
    signal: init.signal ?? withTimeout(timeoutMs),
    headers: { 'User-Agent': USER_AGENT, ...(init.headers ?? {}) }
  })
  if (!response.ok) throw new HttpError(`Request failed (${response.status})`, response.status)
  return await response.text()
}

export interface DownloadOptions {
  headers?: Record<string, string>
  onProgress?: (received: number, total: number) => void
  timeoutMs?: number
}

export async function downloadToFile(
  url: string,
  destination: string,
  options: DownloadOptions = {}
): Promise<{ bytes: number }> {
  mkdirSync(dirname(destination), { recursive: true })
  const part = `${destination}.part`
  let response: Response
  try {
    response = await fetch(url, {
      headers: { 'User-Agent': USER_AGENT, ...(options.headers ?? {}) },
      redirect: 'follow',
      signal: withTimeout(options.timeoutMs ?? 15 * 60 * 1000)
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    throw new HttpError(`Download failed: ${message}`)
  }
  if (!response.ok || !response.body) {
    throw new HttpError(`Download failed (${response.status} ${response.statusText})`, response.status)
  }
  const total = Number(response.headers.get('content-length') ?? 0)
  let received = 0
  let lastReport = 0
  const stream = Readable.fromWeb(response.body as unknown as import('stream/web').ReadableStream)
  stream.on('data', (chunk: Buffer) => {
    received += chunk.length
    const now = Date.now()
    if (options.onProgress && now - lastReport > 120) {
      lastReport = now
      options.onProgress(received, total)
    }
  })
  try {
    await pipeline(stream, createWriteStream(part))
    renameSync(part, destination)
  } catch (error) {
    try {
      if (existsSync(part)) unlinkSync(part)
    } catch {
      /* ignore */
    }
    throw new HttpError(`Download failed: ${error instanceof Error ? error.message : String(error)}`)
  }
  if (options.onProgress) options.onProgress(received, total || received)
  return { bytes: received }
}

export function fileExists(path: string): boolean {
  try {
    return statSync(path).isFile()
  } catch {
    return false
  }
}

export function sanitizeFileName(name: string): string {
  return name
    .replace(/[\\/:*?"<>|]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 180)
}

export function formatBytes(bytes: number): string {
  if (!bytes) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB']
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1)
  return `${(bytes / Math.pow(1024, i)).toFixed(i === 0 ? 0 : 1)} ${units[i]}`
}

export async function mapLimit<T, R>(
  items: T[],
  limit: number,
  fn: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  const results: R[] = new Array(items.length)
  let cursor = 0
  async function worker(): Promise<void> {
    while (cursor < items.length) {
      const index = cursor++
      results[index] = await fn(items[index], index)
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker))
  return results
}
