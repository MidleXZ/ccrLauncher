import { app } from 'electron'
import { createHash, randomUUID } from 'crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'fs'
import { join } from 'path'
import type { AppConfig, ContentType, Instance, Paths, Profile, Settings } from '../shared/types'

const DEFAULT_PROFILE: Profile = {
  username: 'Player',
  uuid: '',
  mode: 'offline'
}

function totalMemoryMb(): number {
  try {
    return Math.floor(require('os').totalmem() / 1024 / 1024)
  } catch {
    return 8192
  }
}

export function defaultSettings(): Settings {
  const total = totalMemoryMb()
  const defaultMax = Math.max(2048, Math.min(8192, Math.floor(total / 2 / 1024) * 1024))
  return {
    javaPath: '',
    memoryMinMb: 1024,
    memoryMaxMb: defaultMax,
    gameRoot: '',
    accent: 'violet',
    jvmArgs: '',
    wrapperCommand: '',
    curseforgeKey: '',
    showSnapshots: false,
    closeLauncherOnPlay: false
  }
}

export function offlineUuid(name: string): string {
  const hash = createHash('md5').update(`OfflinePlayer:${name}`).digest()
  hash[6] = (hash[6] & 0x0f) | 0x30
  hash[8] = (hash[8] & 0x3f) | 0x80
  const hex = hash.toString('hex')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

function makeSeedInstance(): Instance {
  const os = require('os') as typeof import('os')
  let username = 'Player'
  try {
    username = os.userInfo().username
    username = username.charAt(0).toUpperCase() + username.slice(1)
  } catch {
    /* ignore */
  }
  return {
    id: randomUUID(),
    name: 'Classic',
    gameVersion: '1.21.1',
    loader: 'fabric',
    createdAt: Date.now(),
    playTimeMs: 0,
    accent: '#a78bfa',
    pinned: true,
    memoryMinMb: 1024,
    memoryMaxMb: defaultSettings().memoryMaxMb,
    modCount: 0
  }
}

export class ConfigStore {
  private config: AppConfig
  readonly userData: string
  readonly paths: Paths

  constructor() {
    this.userData = app.getPath('userData')
    this.paths = {
      userData: this.userData,
      instanceRoot: join(this.userData, 'instances'),
      minecraftRoot: join(this.userData, 'minecraft'),
      logs: join(this.userData, 'logs')
    }
    mkdirSync(this.paths.instanceRoot, { recursive: true })
    mkdirSync(this.paths.logs, { recursive: true })
    this.config = this.load()
    this.applyDefaults()
    this.save()
  }

  private configPath(): string {
    return join(this.userData, 'launcher.json')
  }

  private load(): AppConfig {
    const defaults = defaultSettings()
    const seed = makeSeedInstance()
    let raw: Partial<AppConfig> = {}
    try {
      if (existsSync(this.configPath())) {
        raw = JSON.parse(readFileSync(this.configPath(), 'utf8'))
      }
    } catch {
      raw = {}
    }
    const instances = Array.isArray(raw.instances) && raw.instances.length > 0 ? raw.instances : [seed]
    const profile = { ...DEFAULT_PROFILE, ...(raw.profile ?? {}) }
    if (!profile.uuid) profile.uuid = offlineUuid(profile.username)
    return {
      version: 1,
      // Installs that already have instances have opened the app before, so they skip first-run setup.
      onboarded: typeof raw.onboarded === 'boolean' ? raw.onboarded : Array.isArray(raw.instances),
      profile,
      settings: { ...defaults, ...(raw.settings ?? {}) },
      instances,
      activeInstanceId:
        raw.activeInstanceId && instances.some((i) => i.id === raw.activeInstanceId)
          ? raw.activeInstanceId
          : instances[0].id
    }
  }

  private applyDefaults(): void {
    const s = this.config.settings
    if (!s.memoryMinMb || s.memoryMinMb < 512) s.memoryMinMb = 1024
    if (!s.memoryMaxMb || s.memoryMaxMb < s.memoryMinMb) s.memoryMaxMb = Math.max(2048, s.memoryMinMb)
    if (!s.gameRoot) s.gameRoot = this.paths.minecraftRoot
    for (const instance of this.config.instances) {
      if (!instance.playTimeMs) instance.playTimeMs = 0
      if (!instance.memoryMinMb) instance.memoryMinMb = s.memoryMinMb
      if (!instance.memoryMaxMb) instance.memoryMaxMb = s.memoryMaxMb
      if (!instance.accent) instance.accent = '#a78bfa'
    }
  }

  get(): AppConfig {
    return this.config
  }

  getInstance(id?: string): Instance | undefined {
    if (!id) return undefined
    return this.config.instances.find((i) => i.id === id)
  }

  getActiveInstance(): Instance {
    return (
      this.getInstance(this.config.activeInstanceId) ||
      this.config.instances[0] ||
      (() => {
        const seed = makeSeedInstance()
        this.config.instances.push(seed)
        this.config.activeInstanceId = seed.id
        return seed
      })()
    )
  }

  instanceDir(id: string): string {
    return join(this.paths.instanceRoot, id)
  }

  modsDir(id: string): string {
    return join(this.instanceDir(id), 'mods')
  }

  shadersDir(id: string): string {
    return join(this.instanceDir(id), 'shaderpacks')
  }

  resourcePacksDir(id: string): string {
    return join(this.instanceDir(id), 'resourcepacks')
  }

  dataPacksDir(id: string): string {
    return join(this.instanceDir(id), 'datapacks')
  }

  contentDir(id: string, contentType: ContentType = 'mod'): string {
    if (contentType === 'shader') return this.shadersDir(id)
    if (contentType === 'resourcepack') return this.resourcePacksDir(id)
    if (contentType === 'datapack') return this.dataPacksDir(id)
    return this.modsDir(id)
  }

  save(): void {
    const tmp = `${this.configPath()}.tmp`
    writeFileSync(tmp, JSON.stringify(this.config, null, 2))
    renameSync(tmp, this.configPath())
  }

  update(patch: Partial<AppConfig>): AppConfig {
    this.config = { ...this.config, ...patch }
    this.save()
    return this.config
  }

  updateSettings(patch: Partial<Settings>): AppConfig {
    this.config.settings = { ...this.config.settings, ...patch }
    this.save()
    return this.config
  }

  updateProfile(name: string): AppConfig {
    if (this.config.profile.mode === 'online') return this.config
    const username = name.trim().slice(0, 16) || 'Player'
    this.config.profile = { ...this.config.profile, username, uuid: offlineUuid(username) }
    this.save()
    return this.config
  }

  setOfflineProfile(name: string): AppConfig {
    const username = name.trim().slice(0, 16) || 'Player'
    this.config.profile = { username, uuid: offlineUuid(username), mode: 'offline' }
    this.save()
    return this.config
  }

  setOnlineAccount(account: {
    username: string
    uuid: string
    authDataEnc: string
    skinUrl?: string
  }): AppConfig {
    this.config.profile = { ...account, mode: 'online' }
    this.save()
    return this.config
  }

  clearOnlineAccount(): AppConfig {
    const { username } = this.config.profile
    this.config.profile = { username, uuid: offlineUuid(username), mode: 'offline' }
    this.save()
    return this.config
  }

  setOnboarded(value: boolean): AppConfig {
    this.config.onboarded = value
    this.save()
    return this.config
  }

  setInstances(instances: Instance[]): AppConfig {
    this.config.instances = instances
    this.save()
    return this.config
  }
}
