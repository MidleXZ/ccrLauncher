import { create } from 'zustand'
import type {
  AppConfig,
  AuthState,
  BootstrapData,
  ContentType,
  CreateInstanceInput,
  GameVersion,
  Instance,
  InstalledMod,
  JavaInfo,
  LaunchState,
  LogLine,
  Paths,
  SettingsPatch,
  Task
} from '../../shared/types'
import { errorText } from './lib/format'

export type Page =
  | 'home'
  | 'instances'
  | 'mods'
  | 'shaders'
  | 'resourcepacks'
  | 'datapacks'
  | 'settings'

const CONTENT_NOUNS: Record<ContentType, { singular: string; cap: string; plural: string }> = {
  mod: { singular: 'mod', cap: 'Mod', plural: 'mods' },
  shader: { singular: 'shader', cap: 'Shader', plural: 'shaders' },
  resourcepack: { singular: 'resource pack', cap: 'Resource pack', plural: 'resource packs' },
  datapack: { singular: 'data pack', cap: 'Data pack', plural: 'data packs' }
}

export interface Toast {
  id: string
  tone: 'success' | 'error' | 'info'
  title: string
  message?: string
}

interface UIState {
  page: Page
  createInstanceOpen: boolean
  instanceDetailId: string | null
  modDetail: { source: 'modrinth' | 'curseforge'; id: string; contentType: ContentType } | null
  downloadsOpen: boolean
  logOpen: boolean
}

interface LauncherState {
  initialized: boolean
  bootstrapError: string | null
  config: AppConfig | null
  versions: GameVersion[]
  java: JavaInfo | null
  paths: Paths | null
  appVersion: string
  platform: string
  tasks: Task[]
  toasts: Toast[]
  installed: Record<string, InstalledMod[]>
  installedLoaded: Record<string, boolean>
  installedByContent: Record<string, InstalledMod[]>
  installedByContentLoaded: Record<string, boolean>
  launch: LaunchState
  launchingId: string | null
  logs: LogLine[]
  ui: UIState
  authState: AuthState
  onlineAvailable: boolean

  init(): Promise<void>
  completeOfflineSetup(username: string): Promise<void>
  startMicrosoftSignIn(): Promise<void>
  cancelMicrosoftSignIn(): Promise<void>
  signOutMicrosoft(): Promise<void>
  retryBootstrap(): Promise<void>
  setPage(page: Page): void
  selectInstance(id: string): Promise<void>

  createInstance(input: CreateInstanceInput): Promise<Instance>
  updateInstance(id: string, patch: Partial<Instance>): Promise<Instance>
  deleteInstance(id: string): Promise<void>
  duplicateInstance(id: string): Promise<Instance>

  refreshInstalled(instanceId?: string, contentType?: ContentType): Promise<InstalledMod[]>
  toggleMod(instanceId: string, modId: string, enabled: boolean, contentType?: ContentType): Promise<void>
  deleteMod(instanceId: string, modId: string, contentType?: ContentType): Promise<void>
  importMods(instanceId: string, contentType?: ContentType): Promise<void>
  launchInstance(id: string): Promise<void>
  stopGame(): Promise<void>

  updateSettings(patch: SettingsPatch): Promise<BootstrapData | null>

  toast(tone: Toast['tone'], title: string, message?: string): void
  dismissToast(id: string): void
  dismissTask(id: string): void

  openCreateInstance(): void
  closeCreateInstance(): void
  openInstanceDetail(id: string): void
  closeInstanceDetail(): void
  openModDetail(source: 'modrinth' | 'curseforge', id: string, contentType?: ContentType): void
  closeModDetail(): void
  setDownloadsOpen(open: boolean): void
  setLogOpen(open: boolean): void
}

const defaultLaunch: LaunchState = { status: 'exited' }

let subscriptionsReady = false

function upsertTask(tasks: Task[], next: Task): Task[] {
  const index = tasks.findIndex((task) => task.id === next.id)
  if (index === -1) return [next, ...tasks].slice(0, 40)
  const copy = [...tasks]
  copy[index] = next
  return copy
}

function activeId(config: AppConfig | null): string | undefined {
  return config?.activeInstanceId ?? config?.instances[0]?.id
}

export const useStore = create<LauncherState>((set, get) => ({
  initialized: false,
  bootstrapError: null,
  config: null,
  versions: [],
  java: null,
  paths: null,
  appVersion: '',
  platform: '',
  tasks: [],
  authState: { status: 'idle' },
  onlineAvailable: false,
  toasts: [],
  installed: {},
  installedLoaded: {},
  installedByContent: {},
  installedByContentLoaded: {},
  launch: defaultLaunch,
  launchingId: null,
  logs: [],
  ui: {
    page: 'home',
    createInstanceOpen: false,
    instanceDetailId: null,
    modDetail: null,
    downloadsOpen: false,
    logOpen: false
  },

  async init() {
    if (get().initialized) return
    set({ initialized: true })
    try {
      const data = await window.api.bootstrap()
      set({
        config: data.config,
        versions: data.versions,
        java: data.java,
        paths: data.paths,
        appVersion: data.appVersion,
        onlineAvailable: data.onlineAvailable,
        platform: data.platform,
        bootstrapError: null
      })
      const launchData = await window.api.getLaunchState().catch(() => ({
        state: defaultLaunch,
        logs: []
      }))
      set({ launch: launchData.state, logs: launchData.logs })

      if (!subscriptionsReady) {
        subscriptionsReady = true
        window.api.onTask((task) => {
          set((state) => ({ tasks: upsertTask(state.tasks, task) }))
        })

        window.api.onInstancesChanged((instances) => {
          const current = get().config
          if (!current) return
          set({ config: { ...current, instances } })
        })

        window.api.onConfigChanged((config) => {
          const previous = get().config
          set({ config })
          const prevActive = activeId(previous)
          const nextActive = activeId(config)
          if (prevActive !== nextActive && nextActive) {
            void get().refreshInstalled(nextActive)
          }
        })

        window.api.onAuthState((authState) => {
          set({ authState })
        })

        window.api.onLaunchState((state) => {
          const previous = get().launch
          set((s) => ({
            launch: state,
            launchingId: state.status === 'running' ? null : s.launchingId
          }))
          if (state.status === 'running' && previous.status !== 'running') {
            get().toast('success', 'Minecraft is running', 'Have a good adventure.')
            void get().refreshInstalled()
          }
          if (state.status === 'exited' && previous.status === 'running') {
            get().toast('info', 'Game closed', 'See you next time.')
            void get().refreshInstalled()
          }
          if (state.status === 'stopped' && previous.status === 'running') {
            get().toast('info', 'Game stopped')
          }
        })

        window.api.onGameLog((line) => {
          set((state) => ({ logs: [...state.logs.slice(-2999), line] }))
        })
      }

      const id = activeId(data.config)
      if (id) void get().refreshInstalled(id)
    } catch (error) {
      set({ bootstrapError: errorText(error) })
    }
  },

  async retryBootstrap() {
    set({ initialized: false, bootstrapError: null })
    await get().init()
  },

  setPage(page) {
    set((state) => ({ ui: { ...state.ui, page } }))
  },

  async selectInstance(id) {
    const config = get().config
    if (!config) return
    set({ config: { ...config, activeInstanceId: id } })
    try {
      await window.api.setActiveInstance(id)
      void get().refreshInstalled(id)
    } catch (error) {
      get().toast('error', 'Could not switch instance', errorText(error))
    }
  },

  async createInstance(input) {
    const instance = await window.api.createInstance(input)
    set((state) => {
      if (!state.config) return {}
      return {
        config: {
          ...state.config,
          instances: [...state.config.instances.filter((i) => i.id !== instance.id), instance],
          activeInstanceId: instance.id
        },
        ui: { ...state.ui, createInstanceOpen: false, page: 'instances' }
      }
    })
    get().toast('success', 'Instance created', `${instance.name} is ready — install some mods or jump in.`)
    void get().refreshInstalled(instance.id)
    return instance
  },

  async updateInstance(id, patch) {
    const updated = await window.api.updateInstance(id, patch)
    set((state) => {
      if (!state.config) return {}
      return {
        config: {
          ...state.config,
          instances: state.config.instances.map((i) => (i.id === id ? updated : i))
        }
      }
    })
    return updated
  },

  async deleteInstance(id) {
    await window.api.deleteInstance(id)
    set((state) => {
      if (!state.config) return {}
      return {
        config: {
          ...state.config,
          instances: state.config.instances.filter((i) => i.id !== id),
          activeInstanceId:
            state.config.activeInstanceId === id
              ? state.config.instances.find((i) => i.id !== id)?.id
              : state.config.activeInstanceId
        },
        ui: { ...state.ui, instanceDetailId: null }
      }
    })
    get().toast('info', 'Instance moved to trash')
  },

  async duplicateInstance(id) {
    const copy = await window.api.duplicateInstance(id)
    set((state) => {
      if (!state.config) return {}
      return {
        config: {
          ...state.config,
          instances: [...state.config.instances, copy],
          activeInstanceId: copy.id
        }
      }
    })
    get().toast('success', 'Instance duplicated', copy.name)
    return copy
  },

  async refreshInstalled(instanceId, contentType = 'mod') {
    const id = instanceId ?? activeId(get().config)
    if (!id) return []
    const key = `${contentType}:${id}`
    try {
      const items = await window.api.installedMods(id, contentType)
      set((state) => ({
        installed: contentType === 'mod' ? { ...state.installed, [id]: items } : state.installed,
        installedLoaded:
          contentType === 'mod' ? { ...state.installedLoaded, [id]: true } : state.installedLoaded,
        installedByContent: { ...state.installedByContent, [key]: items },
        installedByContentLoaded: { ...state.installedByContentLoaded, [key]: true }
      }))
      return items
    } catch {
      set((state) => ({
        installedLoaded:
          contentType === 'mod' ? { ...state.installedLoaded, [id]: true } : state.installedLoaded,
        installedByContentLoaded: { ...state.installedByContentLoaded, [key]: true }
      }))
      return []
    }
  },

  async toggleMod(instanceId, modId, enabled, contentType = 'mod') {
    const noun = CONTENT_NOUNS[contentType]
    const key = `${contentType}:${instanceId}`
    try {
      const items = await window.api.toggleMod(instanceId, modId, enabled, contentType)
      set((state) => ({
        installed: contentType === 'mod' ? { ...state.installed, [instanceId]: items } : state.installed,
        installedByContent: { ...state.installedByContent, [key]: items }
      }))
      get().toast('success', enabled ? `${noun.cap} enabled` : `${noun.cap} disabled`)
    } catch (error) {
      get().toast('error', `Could not update ${noun.singular}`, errorText(error))
    }
  },

  async deleteMod(instanceId, modId, contentType = 'mod') {
    const noun = CONTENT_NOUNS[contentType]
    const key = `${contentType}:${instanceId}`
    try {
      const items = await window.api.deleteMod(instanceId, modId, contentType)
      set((state) => ({
        installed: contentType === 'mod' ? { ...state.installed, [instanceId]: items } : state.installed,
        installedByContent: { ...state.installedByContent, [key]: items }
      }))
      get().toast('success', `${noun.cap} removed`)
    } catch (error) {
      get().toast('error', `Could not remove ${noun.singular}`, errorText(error))
    }
  },

  async importMods(instanceId, contentType = 'mod') {
    const noun = CONTENT_NOUNS[contentType]
    const key = `${contentType}:${instanceId}`
    try {
      const items = await window.api.importMods(instanceId, contentType)
      set((state) => ({
        installed: contentType === 'mod' ? { ...state.installed, [instanceId]: items } : state.installed,
        installedByContent: { ...state.installedByContent, [key]: items }
      }))
      get().toast('success', 'Add from file', `Your ${noun.plural} folder is up to date.`)
    } catch (error) {
      get().toast('error', 'Import failed', errorText(error))
    }
  },

  async launchInstance(id) {
    if (get().launchingId) return
    set({ launchingId: id })
    try {
      await window.api.launchInstance(id)
    } catch (error) {
      const message = errorText(error)
      set({ launchingId: null })
      if (message && get().launch.message !== message) {
        get().toast('error', 'Could not launch Minecraft', message)
      }
    } finally {
      set((state) => ({ launchingId: null, launch: state.launch }))
    }
  },

  async stopGame() {
    try {
      await window.api.stopInstance()
    } catch (error) {
      get().toast('error', 'Could not stop the game', errorText(error))
    }
  },

  async completeOfflineSetup(username) {
    try {
      const data = await window.api.completeOfflineSetup(username)
      set({ config: data.config })
    } catch (error) {
      get().toast('error', 'Could not save profile', errorText(error))
    }
  },

  async startMicrosoftSignIn() {
    const current = get().authState.status
    if (current === 'starting' || current === 'waiting') return
    set({ authState: { status: 'starting' } })
    try {
      await window.api.startMicrosoftSignIn()
    } catch (error) {
      set({ authState: { status: 'error', message: errorText(error) } })
    }
  },

  async cancelMicrosoftSignIn() {
    await window.api.cancelMicrosoftSignIn().catch(() => undefined)
    set({ authState: { status: 'idle' } })
  },

  async signOutMicrosoft() {
    try {
      const data = await window.api.signOutMicrosoft()
      set({ config: data.config })
      get().toast('info', 'Signed out of Microsoft', 'Playing in offline mode now.')
    } catch (error) {
      get().toast('error', 'Could not sign out', errorText(error))
    }
  },

  async updateSettings(patch) {
    try {
      const data = await window.api.updateSettings(patch)
      set({
        config: data.config,
        versions: data.versions,
        java: data.java,
        paths: data.paths
      })
      return data
    } catch (error) {
      get().toast('error', 'Could not save settings', errorText(error))
      return null
    }
  },

  toast(tone, title, message) {
    const id = crypto.randomUUID()
    set((state) => ({ toasts: [...state.toasts, { id, tone, title, message }].slice(-4) }))
    setTimeout(() => get().dismissToast(id), tone === 'error' ? 7000 : 4800)
  },

  dismissToast(id) {
    set((state) => ({ toasts: state.toasts.filter((t) => t.id !== id) }))
  },

  dismissTask(id) {
    set((state) => ({ tasks: state.tasks.filter((t) => t.id !== id) }))
  },

  openCreateInstance() {
    set((state) => ({ ui: { ...state.ui, createInstanceOpen: true } }))
  },
  closeCreateInstance() {
    set((state) => ({ ui: { ...state.ui, createInstanceOpen: false } }))
  },
  openInstanceDetail(id) {
    set((state) => ({ ui: { ...state.ui, instanceDetailId: id } }))
  },
  closeInstanceDetail() {
    set((state) => ({ ui: { ...state.ui, instanceDetailId: null } }))
  },
  openModDetail(source, id, contentType = 'mod') {
    set((state) => ({ ui: { ...state.ui, modDetail: { source, id, contentType } } }))
  },
  closeModDetail() {
    set((state) => ({ ui: { ...state.ui, modDetail: null } }))
  },
  setDownloadsOpen(open) {
    set((state) => ({ ui: { ...state.ui, downloadsOpen: open } }))
  },
  setLogOpen(open) {
    set((state) => ({ ui: { ...state.ui, logOpen: open } }))
  }
}))

export function useActiveInstance(): Instance | null {
  return useStore((state) => {
    const config = state.config
    if (!config) return null
    return config.instances.find((i) => i.id === config.activeInstanceId) ?? config.instances[0] ?? null
  })
}

export function useInstalled(instanceId?: string): InstalledMod[] {
  return useStore((state) => (instanceId && state.installed[instanceId]) || [])
}
