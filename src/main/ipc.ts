import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron'
import { cpSync, existsSync, mkdirSync, rmSync } from 'fs'
import { join } from 'path'
import { randomUUID } from 'crypto'
import type {
  BootstrapData,
  ContentType,
  CreateInstanceInput,
  Instance,
  ModSearchQuery,
  SettingsPatch
} from '../shared/types'
import { ConfigStore } from './config'
import { CurseforgeService } from './services/curseforge'
import { detectJava, setManagedJavaRoot } from './services/java'
import { JavaInstallService, MANAGED_JAVA_FEATURES } from './services/java-install'
import { LoaderService } from './services/loaders'
import { LauncherService } from './services/launcher'
import { ModsService } from './services/mods'
import { ModrinthService } from './services/modrinth'
import { MinecraftAuthService } from './services/minecraft-auth'
import { MojangService } from './services/mojang'
import { SystemAudioService } from './services/system-audio'
import { tasks } from './services/tasks'

const ACCENTS = ['#a78bfa', '#34d399', '#22d3ee', '#fbbf24', '#fb7185', '#f472b6', '#60a5fa']

function broadcast(channel: string, payload: unknown): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send(channel, payload)
  }
}

export interface Services {
  config: ConfigStore
  mojang: MojangService
  loaders: LoaderService
  modrinth: ModrinthService
  curseforge: CurseforgeService
  mods: ModsService
  launcher: LauncherService
  auth: MinecraftAuthService
  systemAudio: SystemAudioService
  javaInstaller: JavaInstallService
}

export function createServices(): Services {
  const config = new ConfigStore()
  const mojang = new MojangService(join(config.userData, 'cache'))
  const loaders = new LoaderService(tasks, () => config.get().settings.javaPath)
  const modrinth = new ModrinthService()
  const curseforge = new CurseforgeService(() => config.get().settings.curseforgeKey)
  const mods = new ModsService(config, modrinth, curseforge)
  const auth = new MinecraftAuthService(config)
  const runtimeRoot = join(config.userData, 'runtimes')
  setManagedJavaRoot(runtimeRoot)
  const javaInstaller = new JavaInstallService(runtimeRoot)
  const launcher = new LauncherService(config, mojang, loaders, auth, javaInstaller)
  const systemAudio = new SystemAudioService(() => [
    process.pid,
    ...BrowserWindow.getAllWindows().map((window) => window.webContents.getOSProcessId())
  ])
  void javaInstaller.installAll(MANAGED_JAVA_FEATURES).catch(() => undefined)
  return { config, mojang, loaders, modrinth, curseforge, mods, launcher, auth, systemAudio, javaInstaller }
}

export function registerIpc(services: Services): void {
  const { config, mojang, loaders, modrinth, curseforge, mods, launcher, auth, systemAudio, javaInstaller } = services

  const notifyConfig = (): void => {
    broadcast('config:changed', config.get())
    broadcast('instances:changed', config.get().instances)
  }

  async function bootstrap(): Promise<BootstrapData> {
    let versions: BootstrapData['versions'] = []
    try {
      versions = await mojang.listGameVersions(config.get().settings.showSnapshots)
    } catch {
      versions = []
    }
    const java = await detectJava(config.get().settings.javaPath)
    return {
      appVersion: app.getVersion(),
      onlineAvailable: auth.isConfigured(),
      config: config.get(),
      versions,
      java,
      paths: config.paths,
      platform: process.platform
    }
  }

  ipcMain.handle('app:bootstrap', bootstrap)

  ipcMain.handle('onboarding:offline', (_event, username: string) => {
    config.setOfflineProfile(String(username ?? ''))
    config.setOnboarded(true)
    notifyConfig()
    return bootstrap()
  })
  ipcMain.handle('auth:start', async () => {
    try {
      await auth.startSignIn((state) => {
        if (state.status === 'success') notifyConfig()
        broadcast('auth:state', state)
      })
    } catch (error) {
      broadcast('auth:state', {
        status: 'error',
        message: error instanceof Error ? error.message : String(error)
      })
    }
  })
  ipcMain.handle('auth:cancel', () => auth.cancel())
  ipcMain.handle('auth:sign-out', () => {
    auth.signOut()
    notifyConfig()
    return bootstrap()
  })
  ipcMain.handle('audio:user-playing', () => systemAudio.isUserPlaying())
  ipcMain.handle('java:install', (_event, feature: number) => javaInstaller.installJava(Number(feature)))
  systemAudio.start((playing) => broadcast('audio:user-playing', playing))

  ipcMain.handle('app:info', () => ({
    version: app.getVersion(),
    electron: process.versions.electron,
    platform: process.platform,
    dataDir: config.userData
  }))
  ipcMain.handle('app:open-external', async (_event, url: string) => {
    if (!/^https?:\/\//i.test(url)) return
    await shell.openExternal(url)
  })

  ipcMain.handle('window:minimize', (event) => {
    BrowserWindow.fromWebContents(event.sender)?.minimize()
  })
  ipcMain.handle('window:maximize', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    if (!win) return
    if (win.isMaximized()) win.unmaximize()
    else win.maximize()
  })
  ipcMain.handle('window:close', (event) => {
    BrowserWindow.fromWebContents(event.sender)?.close()
  })

  ipcMain.handle('versions:list', (_event, showSnapshots: boolean) =>
    mojang.listGameVersions(showSnapshots)
  )
  ipcMain.handle('versions:loaders', (_event, gameVersion: string, loader: Instance['loader']) =>
    loaders.listLoaderVersions(gameVersion, loader)
  )

  ipcMain.handle('instances:create', async (_event, input: CreateInstanceInput) => {
    if (!input.name?.trim()) throw new Error('Give your instance a name.')
    if (!input.gameVersion) throw new Error('Choose a Minecraft version.')
    const settings = config.get().settings
    const now = Date.now()
    const instance: Instance = {
      id: randomUUID(),
      name: input.name.trim().slice(0, 48),
      gameVersion: input.gameVersion,
      loader: input.loader,
      loaderVersion: input.loaderVersion,
      createdAt: now,
      playTimeMs: 0,
      accent: input.accent && /^#[0-9a-f]{6}$/i.test(input.accent) ? input.accent : ACCENTS[Math.floor(Math.random() * ACCENTS.length)],
      memoryMinMb: input.memoryMinMb ?? settings.memoryMinMb,
      memoryMaxMb: input.memoryMaxMb ?? settings.memoryMaxMb,
      modCount: 0
    }
    mkdirSync(config.instanceDir(instance.id), { recursive: true })
    mkdirSync(config.modsDir(instance.id), { recursive: true })
    mkdirSync(join(config.instanceDir(instance.id), 'saves'), { recursive: true })
    const state = config.get()
    state.instances.push(instance)
    state.activeInstanceId = instance.id
    config.setInstances(state.instances)
    config.update({ activeInstanceId: instance.id })
    notifyConfig()
    return instance
  })

  ipcMain.handle('instances:update', (_event, id: string, patch: Partial<Instance>) => {
    const existing = config.getInstance(id)
    if (!existing) throw new Error('Instance not found.')
    const clean: Partial<Instance> = { ...patch, id: existing.id, createdAt: existing.createdAt }
    delete (clean as any).modCount
    if (clean.memoryMinMb && clean.memoryMinMb < 512) clean.memoryMinMb = 512
    if (clean.memoryMaxMb && clean.memoryMinMb && clean.memoryMaxMb < clean.memoryMinMb) {
      clean.memoryMaxMb = clean.memoryMinMb
    }
    const updated = { ...existing, ...clean }
    const instances = config.get().instances.map((i) => (i.id === id ? updated : i))
    config.setInstances(instances)
    notifyConfig()
    return updated
  })

  ipcMain.handle('instances:delete', async (_event, id: string) => {
    if (config.get().instances.length <= 1) {
      throw new Error('Keep at least one instance in the launcher.')
    }
    const dir = config.instanceDir(id)
    const instances = config.get().instances.filter((i) => i.id !== id)
    const activeInstanceId =
      config.get().activeInstanceId === id ? instances[0]?.id : config.get().activeInstanceId
    config.setInstances(instances)
    config.update({ activeInstanceId })
    if (existsSync(dir)) {
      try {
        await shell.trashItem(dir)
      } catch {
        try {
          rmSync(dir, { recursive: true, force: true })
        } catch {
          /* leave files behind rather than break the launcher */
        }
      }
    }
    notifyConfig()
  })

  ipcMain.handle('instances:duplicate', (_event, id: string) => {
    const source = config.getInstance(id)
    if (!source) throw new Error('Instance not found.')
    const newId = randomUUID()
    const target = { ...source, id: newId, name: `${source.name} copy`, createdAt: Date.now(), lastPlayed: undefined, playTimeMs: 0 }
    const sourceDir = config.instanceDir(id)
    const targetDir = config.instanceDir(newId)
    try {
      if (existsSync(sourceDir)) cpSync(sourceDir, targetDir, { recursive: true })
      else mkdirSync(targetDir, { recursive: true })
    } catch {
      mkdirSync(targetDir, { recursive: true })
    }
    const state = config.get()
    state.instances.push(target)
    config.setInstances(state.instances)
    notifyConfig()
    return target
  })

  ipcMain.handle('instances:set-active', (_event, id: string) => {
    if (!config.getInstance(id)) throw new Error('Instance not found.')
    config.update({ activeInstanceId: id })
    notifyConfig()
  })

  ipcMain.handle('instances:open-folder', async (_event, id: string) => {
    const dir = config.instanceDir(id)
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
    await shell.openPath(dir)
  })

  ipcMain.handle('instances:open-mods', async (_event, id: string, contentType: ContentType = 'mod') => {
    const dir = config.contentDir(id, contentType)
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
    await shell.openPath(dir)
  })

  ipcMain.handle('folders:open', async (_event, path: string) => {
    await shell.openPath(path)
  })

  ipcMain.handle('mods:search', async (_event, query: ModSearchQuery) => {
    if (query.source === 'curseforge') return curseforge.search(query)
    return modrinth.search(query)
  })

  ipcMain.handle(
    'mods:featured',
    async (_event, gameVersion: string, loader: Instance['loader'], contentType: ContentType = 'mod') => {
      try {
        return await modrinth.featured(gameVersion, loader, contentType)
      } catch {
        return []
      }
    }
  )

  ipcMain.handle(
    'mods:project',
    async (
      _event,
      source: 'modrinth' | 'curseforge',
      id: string,
      gameVersion: string,
      loader: Instance['loader'],
      contentType: ContentType = 'mod'
    ) => {
      return source === 'curseforge'
        ? curseforge.getProject(id, gameVersion, loader, false, contentType)
        : modrinth.getProject(id, gameVersion, loader, false, contentType)
    }
  )

  ipcMain.handle(
    'mods:install',
    async (
      _event,
      source: 'modrinth' | 'curseforge',
      id: string,
      instanceId: string,
      versionId?: string,
      contentType: ContentType = 'mod'
    ) => {
      const result =
        source === 'curseforge'
          ? await mods.installCurseforge(id, instanceId, versionId, contentType)
          : await mods.installModrinth(id, instanceId, versionId, contentType)
      notifyConfig()
      return result
    }
  )

  ipcMain.handle('mods:install-bundle', async (_event, projectIds: string[], instanceId: string) => {
    const result = await mods.installModrinthBundle(projectIds, instanceId)
    notifyConfig()
    return result
  })

  ipcMain.handle('mods:installed', (_event, instanceId: string, contentType: ContentType = 'mod') =>
    mods.list(instanceId, contentType)
  )
  ipcMain.handle(
    'mods:toggle',
    async (_event, instanceId: string, modId: string, enabled: boolean, contentType: ContentType = 'mod') => {
      const result = await mods.toggle(instanceId, modId, enabled, contentType)
      notifyConfig()
      return result
    }
  )
  ipcMain.handle(
    'mods:delete',
    async (_event, instanceId: string, modId: string, contentType: ContentType = 'mod') => {
      const result = await mods.remove(instanceId, modId, contentType)
      notifyConfig()
      return result
    }
  )
  ipcMain.handle('mods:import', async (event, instanceId: string, contentType: ContentType = 'mod') => {
    const win = BrowserWindow.fromWebContents(event.sender)
    const labelMap: Record<ContentType, { title: string; filterName: string; ext: string }> = {
      mod: { title: 'Add mods to your instance', filterName: 'Minecraft mods', ext: 'jar' },
      shader: { title: 'Add shaders to your instance', filterName: 'Minecraft shaders', ext: 'zip' },
      resourcepack: {
        title: 'Add resource packs to your instance',
        filterName: 'Minecraft resource packs',
        ext: 'zip'
      },
      datapack: {
        title: 'Add data packs to your instance',
        filterName: 'Minecraft data packs',
        ext: 'zip'
      }
    }
    const meta = labelMap[contentType] ?? labelMap.mod
    const options: Electron.OpenDialogOptions = {
      title: meta.title,
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: meta.filterName, extensions: [meta.ext] }]
    }
    const picked = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options)
    if (picked.canceled || picked.filePaths.length === 0) return mods.list(instanceId, contentType)
    const result = await mods.importFiles(instanceId, picked.filePaths, contentType)
    notifyConfig()
    return result
  })

  ipcMain.handle('curseforge:status', () => curseforge.status())
  ipcMain.handle('curseforge:test', (_event, key: string) => curseforge.testKey(key))

  ipcMain.handle('settings:update', async (_event, patch: SettingsPatch) => {
    if (patch.username !== undefined) config.updateProfile(patch.username)
    const settingsPatch: Record<string, unknown> = {}
    for (const key of [
      'javaPath',
      'memoryMinMb',
      'memoryMaxMb',
      'gameRoot',
      'accent',
      'jvmArgs',
      'wrapperCommand',
      'curseforgeKey',
      'showSnapshots',
      'closeLauncherOnPlay'
    ] as const) {
      if (patch[key] !== undefined) settingsPatch[key] = patch[key]
    }
    if (settingsPatch.memoryMinMb !== undefined) {
      settingsPatch.memoryMinMb = Math.max(512, Math.min(32768, Number(settingsPatch.memoryMinMb)))
    }
    if (settingsPatch.memoryMaxMb !== undefined) {
      settingsPatch.memoryMaxMb = Math.max(1024, Math.min(65536, Number(settingsPatch.memoryMaxMb)))
    }
    if (settingsPatch.gameRoot) {
      settingsPatch.gameRoot = String(settingsPatch.gameRoot)
      mkdirSync(settingsPatch.gameRoot as string, { recursive: true })
    }
    config.updateSettings(settingsPatch)
    notifyConfig()
    return bootstrap()
  })

  ipcMain.handle('settings:pick-directory', async (event) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    const options: Electron.OpenDialogOptions = {
      title: 'Choose a folder',
      properties: ['openDirectory', 'createDirectory']
    }
    const picked = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options)
    if (picked.canceled) return null
    return picked.filePaths[0] ?? null
  })

  ipcMain.handle('settings:detect-java', async (_event, path?: string) => detectJava(path))
  ipcMain.handle('settings:open-logs', () => shell.openPath(config.paths.logs))

  ipcMain.handle('launch', async (_event, id: string) => {
    mods.syncDataPacksToWorlds(id)
    await launcher.launch(id)
  })
  ipcMain.handle('launch:stop', () => launcher.stop())
  ipcMain.handle('launch:state', () => ({ state: launcher.getState(), logs: launcher.getLogs() }))
}
