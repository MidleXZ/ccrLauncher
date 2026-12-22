import { contextBridge, ipcRenderer } from 'electron'
import type {
  AuthState,
  BootstrapData,
  BundleInstallResult,
  CreateInstanceInput,
  GameVersion,
  Instance,
  LaunchState,
  LoaderKind,
  LoaderVersion,
  LogLine,
  ModProject,
  ModResult,
  ModSearchQuery,
  SettingsPatch,
  Task,
  WindowApi,
  InstalledMod,
  InstallResult,
  AppConfig,
  JavaInfo
} from '../shared/types'

const api: WindowApi = {
  bootstrap: () => ipcRenderer.invoke('app:bootstrap') as Promise<BootstrapData>,
  refreshVersions: (showSnapshots) =>
    ipcRenderer.invoke('versions:list', showSnapshots) as Promise<GameVersion[]>,
  loaderVersions: (gameVersion, loader) =>
    ipcRenderer.invoke('versions:loaders', gameVersion, loader) as Promise<LoaderVersion[]>,

  createInstance: (input: CreateInstanceInput) =>
    ipcRenderer.invoke('instances:create', input) as Promise<Instance>,
  updateInstance: (id, patch) =>
    ipcRenderer.invoke('instances:update', id, patch) as Promise<Instance>,
  deleteInstance: (id) => ipcRenderer.invoke('instances:delete', id) as Promise<void>,
  duplicateInstance: (id) => ipcRenderer.invoke('instances:duplicate', id) as Promise<Instance>,
  setActiveInstance: (id) => ipcRenderer.invoke('instances:set-active', id) as Promise<void>,
  openInstanceFolder: (id) => ipcRenderer.invoke('instances:open-folder', id) as Promise<void>,
  openModsFolder: (id, contentType) =>
    ipcRenderer.invoke('instances:open-mods', id, contentType) as Promise<void>,
  openFolder: (path) => ipcRenderer.invoke('folders:open', path) as Promise<void>,

  searchMods: (query: ModSearchQuery) =>
    ipcRenderer.invoke('mods:search', query) as Promise<{ results: ModResult[]; total: number }>,
  featuredMods: (gameVersion, loader: LoaderKind, contentType) =>
    ipcRenderer.invoke('mods:featured', gameVersion, loader, contentType) as Promise<ModResult[]>,
  getModProject: (source, id, gameVersion, loader, contentType) =>
    ipcRenderer.invoke('mods:project', source, id, gameVersion, loader, contentType) as Promise<ModProject>,
  installMod: (source, id, instanceId, versionId, contentType) =>
    ipcRenderer.invoke('mods:install', source, id, instanceId, versionId, contentType) as Promise<InstallResult>,
  installModBundle: (projectIds, instanceId) =>
    ipcRenderer.invoke('mods:install-bundle', projectIds, instanceId) as Promise<BundleInstallResult>,
  installedMods: (instanceId, contentType) =>
    ipcRenderer.invoke('mods:installed', instanceId, contentType) as Promise<InstalledMod[]>,
  toggleMod: (instanceId, modId, enabled, contentType) =>
    ipcRenderer.invoke('mods:toggle', instanceId, modId, enabled, contentType) as Promise<InstalledMod[]>,
  deleteMod: (instanceId, modId, contentType) =>
    ipcRenderer.invoke('mods:delete', instanceId, modId, contentType) as Promise<InstalledMod[]>,
  importMods: (instanceId, contentType) =>
    ipcRenderer.invoke('mods:import', instanceId, contentType) as Promise<InstalledMod[]>,
  curseforgeStatus: () =>
    ipcRenderer.invoke('curseforge:status') as Promise<{ connected: boolean; message?: string }>,
  testCurseforgeKey: (key) =>
    ipcRenderer.invoke('curseforge:test', key) as Promise<{ ok: boolean; message: string }>,

  launchInstance: (id) => ipcRenderer.invoke('launch', id) as Promise<void>,
  stopInstance: () => ipcRenderer.invoke('launch:stop') as Promise<void>,
  getLaunchState: () =>
    ipcRenderer.invoke('launch:state') as Promise<{ state: LaunchState; logs: LogLine[] }>,
  onLaunchState: (cb) => {
    const listener = (_event: Electron.IpcRendererEvent, state: LaunchState): void => cb(state)
    ipcRenderer.on('launch:state', listener)
    return () => ipcRenderer.removeListener('launch:state', listener)
  },
  onGameLog: (cb) => {
    const listener = (_event: Electron.IpcRendererEvent, line: LogLine): void => cb(line)
    ipcRenderer.on('game:log', listener)
    return () => ipcRenderer.removeListener('game:log', listener)
  },

  updateSettings: (patch: SettingsPatch) =>
    ipcRenderer.invoke('settings:update', patch) as Promise<BootstrapData>,
  pickDirectory: () => ipcRenderer.invoke('settings:pick-directory') as Promise<string | null>,
  detectJava: (path?: string) => ipcRenderer.invoke('settings:detect-java', path) as Promise<JavaInfo>,

  onTask: (cb) => {
    const listener = (_event: Electron.IpcRendererEvent, task: Task): void => cb(task)
    ipcRenderer.on('task:update', listener)
    return () => ipcRenderer.removeListener('task:update', listener)
  },
  onInstancesChanged: (cb) => {
    const listener = (_event: Electron.IpcRendererEvent, instances: Instance[]): void => cb(instances)
    ipcRenderer.on('instances:changed', listener)
    return () => ipcRenderer.removeListener('instances:changed', listener)
  },
  onConfigChanged: (cb) => {
    const listener = (_event: Electron.IpcRendererEvent, config: AppConfig): void => cb(config)
    ipcRenderer.on('config:changed', listener)
    return () => ipcRenderer.removeListener('config:changed', listener)
  },

  completeOfflineSetup: (username) =>
    ipcRenderer.invoke('onboarding:offline', username) as Promise<BootstrapData>,
  startMicrosoftSignIn: () => ipcRenderer.invoke('auth:start') as Promise<void>,
  cancelMicrosoftSignIn: () => ipcRenderer.invoke('auth:cancel') as Promise<void>,
  signOutMicrosoft: () => ipcRenderer.invoke('auth:sign-out') as Promise<BootstrapData>,
  onAuthState: (cb) => {
    const listener = (_event: Electron.IpcRendererEvent, state: AuthState): void => cb(state)
    ipcRenderer.on('auth:state', listener)
    return () => ipcRenderer.removeListener('auth:state', listener)
  },

  getUserAudioPlaying: () =>
    ipcRenderer.invoke('audio:user-playing') as Promise<boolean>,
  onUserAudioPlaying: (cb) => {
    const listener = (_event: Electron.IpcRendererEvent, playing: boolean): void => cb(playing)
    ipcRenderer.on('audio:user-playing', listener)
    return () => ipcRenderer.removeListener('audio:user-playing', listener)
  },

  installJava: (feature) => ipcRenderer.invoke('java:install', feature) as Promise<string>,

  minimizeWindow: () => ipcRenderer.invoke('window:minimize'),
  toggleMaximizeWindow: () => ipcRenderer.invoke('window:maximize'),
  closeWindow: () => ipcRenderer.invoke('window:close'),
  openExternal: (url) => ipcRenderer.invoke('app:open-external', url) as Promise<void>,
  appInfo: () =>
    ipcRenderer.invoke('app:info') as Promise<{
      version: string
      electron: string
      platform: string
      dataDir: string
    }>
}

// Bridge proxy for the native Rust UI (rust-ui/): the main process forwards
// calls here so the Rust front-end can use the exact same handlers as this
// renderer. Inert during normal Electron use.
ipcRenderer.on('bridge:call', async (event, payload: { id: number; method: string; args: unknown[] }) => {
  const { id, method, args } = payload
  const fn = (api as unknown as Record<string, unknown>)[method]
  if (typeof fn !== 'function') {
    event.sender.send('bridge:result', { id, ok: false, error: `Unknown method: ${method}` })
    return
  }
  try {
    const result = await (fn as (...input: unknown[]) => Promise<unknown>)(...(args ?? []))
    event.sender.send('bridge:result', { id, ok: true, result: result ?? null })
  } catch (error) {
    event.sender.send('bridge:result', {
      id,
      ok: false,
      error: error instanceof Error ? error.message : String(error)
    })
  }
})

contextBridge.exposeInMainWorld('api', api)
