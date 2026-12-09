export type LoaderKind = 'vanilla' | 'fabric' | 'quilt' | 'forge' | 'neoforge'
export type ModSource = 'modrinth' | 'curseforge' | 'local'
export type ContentType = 'mod' | 'shader' | 'resourcepack' | 'datapack'
export type AccentName = 'violet' | 'emerald' | 'cyan' | 'amber' | 'rose'

export interface Instance {
  id: string
  name: string
  gameVersion: string
  loader: LoaderKind
  loaderVersion?: string
  createdAt: number
  lastPlayed?: number
  playTimeMs: number
  accent: string
  pinned?: boolean
  memoryMinMb: number
  memoryMaxMb: number
  javaPath?: string
  jvmArgs?: string
  modCount?: number
}

export interface Profile {
  username: string
  uuid: string
  mode: 'offline' | 'online'
  /** MinecraftAuth serialized token chain, encrypted with the OS keychain. */
  authDataEnc?: string
  /** Active Minecraft skin texture URL, fetched from the official profile API. */
  skinUrl?: string
}

export interface AuthState {
  status: 'idle' | 'starting' | 'waiting' | 'success' | 'error' | 'cancelled'
  userCode?: string
  verificationUri?: string
  message?: string
}

export interface Settings {
  javaPath: string
  memoryMinMb: number
  memoryMaxMb: number
  gameRoot: string
  accent: AccentName
  jvmArgs: string
  wrapperCommand: string
  curseforgeKey: string
  showSnapshots: boolean
  closeLauncherOnPlay: boolean
}

export interface AppConfig {
  version: number
  onboarded: boolean
  profile: Profile
  settings: Settings
  instances: Instance[]
  activeInstanceId?: string
}

export interface JavaInfo {
  path: string
  found: boolean
  version?: string
  vendor?: string
  major?: number
}

export interface Paths {
  userData: string
  instanceRoot: string
  minecraftRoot: string
  logs: string
}

export interface BootstrapData {
  appVersion: string
  onlineAvailable: boolean
  config: AppConfig
  versions: GameVersion[]
  java: JavaInfo
  paths: Paths
  platform: string
}

export interface GameVersion {
  id: string
  type: string
  releaseTime: string
}

export interface LoaderVersion {
  version: string
  stable: boolean
}

export interface Task {
  id: string
  kind: 'download' | 'install' | 'launch' | 'loader' | 'import' | 'runtime'
  title: string
  detail?: string
  progress: number
  indeterminate?: boolean
  status: 'active' | 'done' | 'error' | 'cancelled'
  error?: string
  createdAt: number
  finishedAt?: number
  instanceId?: string
}

export interface ModSearchQuery {
  source: 'modrinth' | 'curseforge'
  contentType?: ContentType
  query?: string
  instanceId?: string
  gameVersion: string
  loader: LoaderKind
  offset?: number
  limit?: number
  category?: string
  sort?: 'relevance' | 'downloads' | 'follows' | 'newest' | 'updated'
}

export interface ModResult {
  id: string
  source: 'modrinth' | 'curseforge'
  contentType?: ContentType
  name: string
  slug: string
  author: string
  summary: string
  iconUrl?: string
  downloads: number
  follows: number
  categories: string[]
  loaders: string[]
  gameVersions: string[]
  updatedAt?: string
  projectUrl: string
  featured?: boolean
}

export interface ModFile {
  id: string
  name: string
  fileName: string
  url?: string
  size: number
  gameVersions: string[]
  loaders: string[]
  versionNumber: string
  releaseType: 'release' | 'beta' | 'alpha'
  downloads?: number
  publishedAt?: string
  dependencies?: ModDependency[]
}

export interface ModDependency {
  projectId: string
  versionId?: string
  type: 'required' | 'optional' | 'incompatible' | 'embedded'
  name?: string
}

export interface ModProject {
  result: ModResult
  description: string
  body?: string
  gallery: string[]
  websiteUrl?: string
  sourceUrl?: string
  versions: ModFile[]
}

export interface InstalledMod {
  id: string
  fileName: string
  name: string
  source: ModSource
  contentType?: ContentType
  projectId?: string
  versionId?: string
  versionNumber?: string
  iconUrl?: string
  projectUrl?: string
  enabled: boolean
  size: number
  installedAt: number
}

export interface InstallResult {
  installed: InstalledMod[]
  skipped: string[]
}

export interface BundleInstallResult {
  installed: InstalledMod[]
  skipped: { projectId: string; error: string }[]
}

export interface LaunchState {
  instanceId?: string
  status: 'preparing' | 'downloading' | 'running' | 'exited' | 'error' | 'stopped'
  message?: string
  code?: number | null
  startedAt?: number
}

export interface LogLine {
  id: string
  stream: 'game' | 'launcher' | 'stderr'
  text: string
  time: number
}

export interface SettingsPatch {
  javaPath?: string
  memoryMinMb?: number
  memoryMaxMb?: number
  gameRoot?: string
  accent?: AccentName
  jvmArgs?: string
  wrapperCommand?: string
  curseforgeKey?: string
  showSnapshots?: boolean
  closeLauncherOnPlay?: boolean
  username?: string
}

export interface CreateInstanceInput {
  name: string
  gameVersion: string
  loader: LoaderKind
  loaderVersion?: string
  accent?: string
  memoryMinMb?: number
  memoryMaxMb?: number
}

export interface WindowApi {
  bootstrap(): Promise<BootstrapData>
  refreshVersions(showSnapshots: boolean): Promise<GameVersion[]>
  loaderVersions(gameVersion: string, loader: LoaderKind): Promise<LoaderVersion[]>

  createInstance(input: CreateInstanceInput): Promise<Instance>
  updateInstance(id: string, patch: Partial<Instance>): Promise<Instance>
  deleteInstance(id: string): Promise<void>
  duplicateInstance(id: string): Promise<Instance>
  setActiveInstance(id: string): Promise<void>
  openInstanceFolder(id: string): Promise<void>
  openModsFolder(id: string, contentType?: ContentType): Promise<void>
  openFolder(path: string): Promise<void>

  searchMods(query: ModSearchQuery): Promise<{ results: ModResult[]; total: number }>
  featuredMods(gameVersion: string, loader: LoaderKind, contentType?: ContentType): Promise<ModResult[]>
  getModProject(source: 'modrinth' | 'curseforge', id: string, gameVersion: string, loader: LoaderKind, contentType?: ContentType): Promise<ModProject>
  installMod(source: 'modrinth' | 'curseforge', id: string, instanceId: string, versionId?: string, contentType?: ContentType): Promise<InstallResult>
  installModBundle(projectIds: string[], instanceId: string): Promise<BundleInstallResult>
  installedMods(instanceId: string, contentType?: ContentType): Promise<InstalledMod[]>
  toggleMod(instanceId: string, modId: string, enabled: boolean, contentType?: ContentType): Promise<InstalledMod[]>
  deleteMod(instanceId: string, modId: string, contentType?: ContentType): Promise<InstalledMod[]>
  importMods(instanceId: string, contentType?: ContentType): Promise<InstalledMod[]>
  curseforgeStatus(): Promise<{ connected: boolean; message?: string }>
  testCurseforgeKey(key: string): Promise<{ ok: boolean; message: string }>

  launchInstance(id: string): Promise<void>
  stopInstance(): Promise<void>
  getLaunchState(): Promise<{ state: LaunchState; logs: LogLine[] }>
  onLaunchState(cb: (state: LaunchState) => void): () => void
  onGameLog(cb: (line: LogLine) => void): () => void

  updateSettings(patch: SettingsPatch): Promise<BootstrapData>
  pickDirectory(): Promise<string | null>
  detectJava(path?: string): Promise<JavaInfo>

  onTask(cb: (task: Task) => void): () => void
  onInstancesChanged(cb: (instances: Instance[]) => void): () => void
  onConfigChanged(cb: (config: AppConfig) => void): () => void

  completeOfflineSetup(username: string): Promise<BootstrapData>
  startMicrosoftSignIn(): Promise<void>
  cancelMicrosoftSignIn(): Promise<void>
  signOutMicrosoft(): Promise<BootstrapData>
  onAuthState(cb: (state: AuthState) => void): () => void

  getUserAudioPlaying(): Promise<boolean>
  onUserAudioPlaying(cb: (playing: boolean) => void): () => void
  installJava(feature: number): Promise<string>

  minimizeWindow(): void
  toggleMaximizeWindow(): void
  closeWindow(): void
  openExternal(url: string): Promise<void>
  appInfo(): Promise<{ version: string; electron: string; platform: string; dataDir: string }>
}
