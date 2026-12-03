import { app } from 'electron'
import { spawn } from 'child_process'
import { existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'fs'
import { join } from 'path'
import type { Instance, LoaderKind, LoaderVersion, Task } from '../../shared/types'
import { detectJava } from './java'
import { downloadToFile, fetchJson, fetchText, fileExists, USER_AGENT } from './http'
import type { MinecraftVersionJson } from './mojang'
import type { TaskHandle } from './tasks'

interface Tasks {
  start(kind: Task['kind'], title: string, detail?: string, instanceId?: string): TaskHandle
}

const FABRIC_META = 'https://meta.fabricmc.net/v2'
const QUILT_META = 'https://meta.quiltmc.org/v3'
const FORGE_MAVEN = 'https://maven.minecraftforge.net/net/minecraftforge/forge'
const NEOFORGE_MAVEN = 'https://maven.neoforged.net/releases/net/neoforged/neoforge'

interface CacheEntry<T> {
  value: T
  at: number
}

const caches = new Map<string, CacheEntry<unknown>>()
const TTL = 1000 * 60 * 10

async function cached<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const hit = caches.get(key)
  if (hit && Date.now() - hit.at < TTL) return hit.value as T
  const value = await fn()
  caches.set(key, { value, at: Date.now() })
  return value
}

function numericCompare(a: string, b: string): number {
  const pa = a.split(/[.-]/).map((x) => parseInt(x, 10))
  const pb = b.split(/[.-]/).map((x) => parseInt(x, 10))
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const na = pa[i] ?? 0
    const nb = pb[i] ?? 0
    if (Number.isNaN(na) || Number.isNaN(nb)) {
      if (pa[i] === pb[i]) continue
      return (pa[i] ?? '') > (pb[i] ?? '') ? 1 : -1
    }
    if (na !== nb) return na - nb
  }
  return a.localeCompare(b)
}

function parseMavenVersions(xml: string): string[] {
  return [...xml.matchAll(/<version>([^<]+)<\/version>/g)].map((m) => m[1].trim())
}

export class LoaderService {
  constructor(
    private tasks: Tasks,
    private resolveJavaPath: () => string
  ) {}

  async listLoaderVersions(gameVersion: string, loader: LoaderKind): Promise<LoaderVersion[]> {
    try {
      if (loader === 'fabric') {
        const data = await cached(`fabric:${gameVersion}`, () =>
          fetchJson<any[]>(`${FABRIC_META}/versions/loader/${encodeURIComponent(gameVersion)}`)
        )
        return data.map((item) => ({ version: item.loader.version, stable: !!item.loader.stable }))
      }
      if (loader === 'quilt') {
        const data = await cached(`quilt:${gameVersion}`, () =>
          fetchJson<any[]>(`${QUILT_META}/versions/loader/${encodeURIComponent(gameVersion)}`)
        )
        return data.map((item) => ({
          version: item.loader?.version ?? String(item),
          stable: item.loader?.stable !== false
        }))
      }
      if (loader === 'forge') {
        const xml = await cached('forge:maven', () => fetchText(`${FORGE_MAVEN}/maven-metadata.xml`))
        return parseMavenVersions(xml)
          .filter((v) => v.startsWith(`${gameVersion}-`))
          .map((v) => ({
            version: v.slice(gameVersion.length + 1),
            stable: !/beta|pre/i.test(v)
          }))
          .sort((a, b) => numericCompare(b.version, a.version))
      }
      if (loader === 'neoforge') {
        const prefix = neoForgePrefix(gameVersion)
        if (!prefix) return []
        const xml = await cached('neoforge:maven', () =>
          fetchText(`${NEOFORGE_MAVEN}/maven-metadata.xml`)
        )
        return parseMavenVersions(xml)
          .filter((v) => v.startsWith(prefix))
          .map((v) => ({ version: v, stable: !/beta/i.test(v) }))
          .sort((a, b) => numericCompare(b.version, a.version))
      }
      return []
    } catch {
      return []
    }
  }

  async resolveLoaderVersion(gameVersion: string, loader: LoaderKind): Promise<string | undefined> {
    if (loader === 'vanilla') return undefined
    const versions = await this.listLoaderVersions(gameVersion, loader)
    if (versions.length === 0) {
      throw new Error(
        `${labelForLoader(loader)} has no builds for Minecraft ${gameVersion}. Pick another version or loader.`
      )
    }
    return (versions.find((v) => v.stable) ?? versions[0]).version
  }

  /**
   * Installs the loader and returns the name of the version folder to hand to MCLC.
   */
  async ensureLoader(
    instance: Instance,
    minecraftRoot: string,
    versionJson: (id: string) => Promise<MinecraftVersionJson>,
    onVersion: (version: string) => void
  ): Promise<string | undefined> {
    if (instance.loader === 'vanilla') return undefined
    const loaderVersion =
      instance.loaderVersion || (await this.resolveLoaderVersion(instance.gameVersion, instance.loader))
    if (!loaderVersion) return undefined

    if (instance.loader === 'fabric' || instance.loader === 'quilt') {
      return this.installProfile(instance, minecraftRoot, loaderVersion, versionJson, onVersion)
    }

    return this.installWithInstaller(instance, minecraftRoot, loaderVersion, onVersion)
  }

  private async installProfile(
    instance: Instance,
    root: string,
    loaderVersion: string,
    versionJson: (id: string) => Promise<MinecraftVersionJson>,
    onVersion: (version: string) => void
  ): Promise<string> {
    const base = instance.loader === 'fabric' ? FABRIC_META : QUILT_META
    const profileUrl = `${base}/versions/loader/${encodeURIComponent(instance.gameVersion)}/${encodeURIComponent(
      loaderVersion
    )}/profile/json`
    const task = this.tasks.start(
      'loader',
      `Installing ${labelForLoader(instance.loader)} ${loaderVersion}`,
      `Minecraft ${instance.gameVersion}`,
      instance.id
    )
    try {
      task.progress(12, 'Fetching loader profile')
      const profile = await fetchJson<any>(profileUrl)
      const vanilla = await versionJson(instance.gameVersion)
      task.progress(48, 'Merging version metadata')
      const safeLoader = loaderVersion.replace(/[^a-zA-Z0-9._-]/g, '_')
      const customId = `${instance.gameVersion}-${instance.loader}-${safeLoader}`
      const merged: MinecraftVersionJson = {
        ...vanilla,
        id: customId,
        type: 'release',
        mainClass: profile.mainClass ?? vanilla.mainClass,
        libraries: dedupeLibraries([...(vanilla.libraries ?? []), ...(profile.libraries ?? [])]),
        arguments: {
          game: [...(vanilla.arguments?.game ?? []), ...(profile.arguments?.game ?? [])],
          jvm: [...(vanilla.arguments?.jvm ?? []), ...(profile.arguments?.jvm ?? [])]
        },
        downloads: vanilla.downloads
      }
      if (vanilla.minecraftArguments && !merged.arguments?.game?.length) {
        merged.minecraftArguments = vanilla.minecraftArguments
      }
      delete (merged as any).inheritsFrom
      const dir = join(root, 'versions', customId)
      mkdirSync(dir, { recursive: true })
      writeFileSync(join(dir, `${customId}.json`), JSON.stringify(merged, null, 2))
      onVersion(loaderVersion)
      task.done(`${labelForLoader(instance.loader)} ${loaderVersion} ready`)
      return customId
    } catch (error) {
      task.fail(error instanceof Error ? error.message : String(error))
      throw error
    }
  }

  private async installWithInstaller(
    instance: Instance,
    root: string,
    loaderVersion: string,
    onVersion: (version: string) => void
  ): Promise<string> {
    const isNeo = instance.loader === 'neoforge'
    const artifactVersion = isNeo ? loaderVersion : `${instance.gameVersion}-${loaderVersion}`
    const base = isNeo ? NEOFORGE_MAVEN : FORGE_MAVEN
    const installerName = isNeo
      ? `neoforge-${loaderVersion}-installer.jar`
      : `forge-${instance.gameVersion}-${loaderVersion}-installer.jar`
    const installerUrl = `${base}/${artifactVersion}/${installerName}`
    const cacheDir = join(this.tasksCacheDir(), 'installers')
    mkdirSync(cacheDir, { recursive: true })
    const installerPath = join(cacheDir, installerName)
    const task = this.tasks.start(
      'loader',
      `Installing ${labelForLoader(instance.loader)} ${loaderVersion}`,
      `Minecraft ${instance.gameVersion}`,
      instance.id
    )
    try {
      mkdirSync(join(root, 'versions'), { recursive: true })
      const profilesPath = join(root, 'launcher_profiles.json')
      if (!existsSync(profilesPath)) {
        writeFileSync(
          profilesPath,
          JSON.stringify({ profiles: {}, settings: {}, version: 3 }, null, 2)
        )
      }
      if (!fileExists(installerPath) || statSync(installerPath).size < 10_000) {
        task.progress(4, `Downloading ${installerName}`)
        await downloadToFile(installerUrl, installerPath, {
          headers: { 'User-Agent': USER_AGENT },
          onProgress: (received, total) => {
            if (total > 0) task.progress(4 + (received / total) * 36)
          }
        })
      }
      task.progress(42, 'Running the official installer')
      const javaInfo = await detectJava(this.resolveJavaPath())
      if (!javaInfo.found) {
        throw new Error('Java was not found. Set a Java executable in Settings and try again.')
      }
      const before = new Set(listVersionDirs(root))
      const output = await runProcess(javaInfo.path, ['-jar', installerPath, '--installClient', root], root, (line) => {
        const trimmed = line.trim()
        if (trimmed) task.detail(trimmed.slice(0, 220))
      })
      if (output.code !== 0) {
        throw new Error(
          `The ${labelForLoader(instance.loader)} installer exited with code ${output.code}. ${
            output.tail.split('\n').filter(Boolean).slice(-3).join(' | ') || ''
          }`
        )
      }
      task.progress(92, 'Locating installed version')
      const candidates = listVersionDirs(root).filter((name) => !before.has(name))
      const fallback = isNeo ? `neoforge-${loaderVersion}` : `${instance.gameVersion}-forge-${loaderVersion}`
      const exists = (name: string) => existsSync(join(root, 'versions', name, `${name}.json`))
      const versionId =
        candidates.find((name) => name.includes('forge') && exists(name)) ||
        (exists(fallback) ? fallback : undefined) ||
        listVersionDirs(root)
          .filter((name) => name.includes('forge') && exists(name))
          .sort((a, b) => statSync(join(root, 'versions', b)).mtimeMs - statSync(join(root, 'versions', a)).mtimeMs)[0]
      if (!versionId) {
        throw new Error('The installer finished, but no launchable version was created.')
      }
      onVersion(loaderVersion)
      task.done(`${labelForLoader(instance.loader)} ${loaderVersion} ready`)
      return versionId
    } catch (error) {
      task.fail(error instanceof Error ? error.message : String(error))
      throw error
    }
  }

  private tasksCacheDir(): string {
    return join(app.getPath('userData'), 'cache')
  }
}

function dedupeLibraries(libraries: any[]): any[] {
  const seen = new Map<string, any>()
  for (const lib of libraries) {
    const key = `${lib.name ?? ''}|${lib.downloads?.artifact?.path ?? ''}`
    seen.set(key, lib)
  }
  return [...seen.values()]
}

function listVersionDirs(root: string): string[] {
  try {
    return readdirSync(join(root, 'versions'), { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name)
  } catch {
    return []
  }
}

function runProcess(
  command: string,
  args: string[],
  cwd: string,
  onLine: (line: string) => void
): Promise<{ code: number | null; tail: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd, windowsHide: true, env: { ...process.env } })
    let tail = ''
    const handle = (chunk: Buffer): void => {
      const text = chunk.toString()
      tail = (tail + text).slice(-4000)
      for (const line of text.split(/\r?\n/)) {
        if (line.trim()) onLine(line)
      }
    }
    child.stdout.on('data', handle)
    child.stderr.on('data', handle)
    child.on('error', reject)
    child.on('close', (code) => resolve({ code, tail }))
  })
}

function neoForgePrefix(gameVersion: string): string | null {
  const parts = gameVersion.split('.').map((n) => parseInt(n, 10))
  if (parts[0] !== 1) return null
  const minor = parts[1]
  const patch = parts[2] ?? 0
  if (minor === 20 && patch === 1) return null
  return `${minor}.${patch}.`
}

export function labelForLoader(loader: LoaderKind): string {
  switch (loader) {
    case 'fabric':
      return 'Fabric'
    case 'quilt':
      return 'Quilt'
    case 'forge':
      return 'Forge'
    case 'neoforge':
      return 'NeoForge'
    default:
      return 'Vanilla'
  }
}
