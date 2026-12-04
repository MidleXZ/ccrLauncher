import { execFile } from 'child_process'
import { existsSync, mkdirSync, rmSync } from 'fs'
import { join } from 'path'
import { promisify } from 'util'
import { tasks, type TaskHandle } from './tasks'
import { downloadToFile } from './http'
import { findJavaIn, getManagedJava, probeJava, recordManagedJava } from './java'

const run = promisify(execFile)
export const MANAGED_JAVA_FEATURES = [25, 21, 17, 16, 8]

function adoptiumOs(): string {
  if (process.platform === 'win32') return 'windows'
  if (process.platform === 'darwin') return 'mac'
  if (process.platform === 'linux') return 'linux'
  throw new Error(`Automatic Java install is not supported on ${process.platform}.`)
}

function adoptiumArch(): string {
  if (process.arch === 'x64') return 'x64'
  if (process.arch === 'arm64') return 'aarch64'
  throw new Error(`Automatic Java install is not supported on ${process.arch}.`)
}

export class JavaInstallService {
  private pending = new Map<number, Promise<string>>()

  constructor(private runtimeRoot: string) {}

  async installJava(feature: number): Promise<string> {
    const existing = getManagedJava(feature)
    if (existing) {
      const info = await probeJava(existing)
      if (info.found) return existing
    }
    const inFlight = this.pending.get(feature)
    if (inFlight) return inFlight

    const promise = this.downloadAndInstall(feature)
    this.pending.set(feature, promise)
    try {
      return await promise
    } finally {
      this.pending.delete(feature)
    }
  }

  async installAll(features = MANAGED_JAVA_FEATURES): Promise<void> {
    for (const feature of features) {
      await this.installJava(feature)
    }
  }

  private async downloadAndInstall(feature: number): Promise<string> {
    const os = adoptiumOs()
    const arch = adoptiumArch()
    const extension = process.platform === 'win32' ? 'zip' : 'tar.gz'
    const url = `https://api.adoptium.net/v3/binary/latest/${feature}/ga/${os}/${arch}/jdk/hotspot/normal/eclipse`
    const downloads = join(this.runtimeRoot, 'downloads')
    const archive = join(downloads, `jdk-${feature}.${extension}`)
    const destination = join(this.runtimeRoot, `jdk-${feature}`)

    mkdirSync(downloads, { recursive: true })
    rmSync(destination, { recursive: true, force: true })
    mkdirSync(destination, { recursive: true })

    const task = tasks.start('install', `Installing Java ${feature}`, 'Downloading Temurin runtime')
    try {
      await downloadToFile(url, archive, {
        onProgress: (received, total) => {
          if (!total) return
          task.progress((received / total) * 82, `Downloading Java ${feature} · ${Math.round((received / total) * 100)}%`)
        }
      })
      task.progress(84, `Extracting Java ${feature}`)
      await extractArchive(archive, destination, extension)

      const javaPath = findJavaIn(destination)
      if (!javaPath) throw new Error(`Could not find java inside the Java ${feature} download.`)
      const info = await probeJava(javaPath)
      if (!info.found) throw new Error(`The downloaded Java ${feature} runtime could not be started.`)

      recordManagedJava(feature, javaPath)
      task.progress(100, `Java ${feature} ready`)
      task.done(`Java ${feature} installed`)
      return javaPath
    } catch (error) {
      task.fail(error instanceof Error ? error.message : String(error))
      throw error
    } finally {
      if (existsSync(archive)) rmSync(archive, { force: true })
    }
  }
}

async function extractArchive(archive: string, destination: string, extension: string): Promise<void> {
  const options = { windowsHide: true, timeout: 5 * 60 * 1000, maxBuffer: 4 * 1024 * 1024 }
  if (process.platform === 'win32') {
    try {
      await run('tar', ['-xf', archive, '-C', destination], options)
      return
    } catch {
      const escaped = (value: string): string => value.replace(/'/g, "''")
      await run(
        'powershell',
        [
          '-NoProfile',
          '-Command',
          `Expand-Archive -LiteralPath '${escaped(archive)}' -DestinationPath '${escaped(destination)}' -Force`
        ],
        options
      )
      return
    }
  }
  if (extension === 'tar.gz') {
    await run('tar', ['-xzf', archive, '-C', destination], options)
  } else {
    await run('tar', ['-xf', archive, '-C', destination], options)
  }
}
