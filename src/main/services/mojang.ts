import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs'
import { join } from 'path'
import type { GameVersion } from '../../shared/types'
import { fetchJson } from './http'

export interface MojangManifestEntry {
  id: string
  type: string
  url: string
  time: string
  releaseTime: string
}

interface MojangManifest {
  latest: { release: string; snapshot: string }
  versions: MojangManifestEntry[]
}

// Loose shape on purpose: Mojang version documents evolve all the time.
export type MinecraftVersionJson = Record<string, any> & {
  id: string
  libraries?: any[]
  arguments?: { game?: any[]; jvm?: any[] }
  minecraftArguments?: string
  mainClass: string
  assetIndex?: { id: string; url: string; sha1?: string; size?: number; totalSize?: number }
  assets?: string
  downloads?: Record<string, any>
}

export class MojangService {
  private manifest: MojangManifest | null = null
  private manifestFetchedAt = 0
  private versionCache = new Map<string, MinecraftVersionJson>()

  constructor(private cacheDir: string) {
    mkdirSync(join(cacheDir, 'versions'), { recursive: true })
  }

  async getManifest(force = false): Promise<MojangManifest> {
    const ttl = 1000 * 60 * 60
    if (!force && this.manifest && Date.now() - this.manifestFetchedAt < ttl) return this.manifest
    const cachedPath = join(this.cacheDir, 'version_manifest_v2.json')
    if (!force && existsSync(cachedPath)) {
      try {
        const raw = JSON.parse(readFileSync(cachedPath, 'utf8')) as MojangManifest
        if (raw?.versions?.length) {
          this.manifest = raw
          this.manifestFetchedAt = Date.now() - ttl + 1000 * 60 * 10
          return raw
        }
      } catch {
        /* ignore */
      }
    }
    const manifest = await fetchJson<MojangManifest>(
      'https://piston-meta.mojang.com/mc/game/version_manifest_v2.json'
    )
    this.manifest = manifest
    this.manifestFetchedAt = Date.now()
    try {
      writeFileSync(cachedPath, JSON.stringify(manifest))
    } catch {
      /* ignore */
    }
    return manifest
  }

  async listGameVersions(includeSnapshots = false): Promise<GameVersion[]> {
    const manifest = await this.getManifest()
    return manifest.versions
      .filter((v) => v.type === 'release' || (includeSnapshots && v.type === 'snapshot'))
      .slice(0, 240)
      .map((v) => ({ id: v.id, type: v.type, releaseTime: v.releaseTime }))
  }

  async getVersionJson(id: string): Promise<MinecraftVersionJson> {
    const cached = this.versionCache.get(id)
    if (cached) return cached
    const path = join(this.cacheDir, 'versions', `${id}.json`)
    if (existsSync(path)) {
      try {
        const parsed = JSON.parse(readFileSync(path, 'utf8')) as MinecraftVersionJson
        if (parsed?.id) {
          this.versionCache.set(id, parsed)
          return parsed
        }
      } catch {
        /* ignore */
      }
    }
    const manifest = await this.getManifest()
    const entry = manifest.versions.find((v) => v.id === id)
    if (!entry) throw new Error(`Minecraft version ${id} was not found.`)
    const json = await fetchJson<MinecraftVersionJson>(entry.url)
    this.versionCache.set(id, json)
    try {
      writeFileSync(path, JSON.stringify(json))
    } catch {
      /* ignore */
    }
    return json
  }
}
