import {
  Blocks,
  ChevronDown,
  Database,
  DownloadCloud,
  Home,
  Layers,
  Minus,
  Palette,
  Settings,
  Sparkles,
  Square,
  X
} from 'lucide-react'
import { useStore, type Page } from '../store'
import MinecraftAvatar from './MinecraftAvatar'

const PAGE_META: Record<
  Page,
  { title: string; subtitle: string; group: string; icon: React.ReactNode }
> = {
  home: {
    title: 'Home',
    subtitle: 'Your library at a glance',
    group: 'Play',
    icon: <Home />
  },
  instances: {
    title: 'Instances',
    subtitle: 'Worlds, loaders and modpacks',
    group: 'Play',
    icon: <Layers />
  },
  mods: {
    title: 'Mods',
    subtitle: 'Discover and install in one click',
    group: 'Library',
    icon: <Blocks />
  },
  shaders: {
    title: 'Shaders',
    subtitle: 'Lighting, shadows and atmosphere',
    group: 'Library',
    icon: <Sparkles />
  },
  resourcepacks: {
    title: 'Resource Packs',
    subtitle: 'Textures, models and sound packs',
    group: 'Library',
    icon: <Palette />
  },
  datapacks: {
    title: 'Data Packs',
    subtitle: 'World generation, recipes and mechanics',
    group: 'Library',
    icon: <Database />
  },
  settings: {
    title: 'Settings',
    subtitle: 'Java, memory and integrations',
    group: 'System',
    icon: <Settings />
  }
}

export default function TopBar(): React.JSX.Element {
  const page = useStore((state) => state.ui.page)
  const setPage = useStore((state) => state.setPage)
  const profile = useStore((state) => state.config?.profile)
  const tasks = useStore((state) => state.tasks)
  const launch = useStore((state) => state.launch)
  const setDownloadsOpen = useStore((state) => state.setDownloadsOpen)
  const tasksOpen = useStore((state) => state.ui.downloadsOpen)

  const meta = PAGE_META[page]
  const activeTasks = tasks.filter((task) => task.status === 'active').length
  const running = launch.status === 'running'
  const busy = launch.status === 'preparing' || launch.status === 'downloading'

  return (
    <header className="topbar">
      <div className="topbar-title">
        <span className="topbar-page-icon" aria-hidden="true">
          {meta.icon}
        </span>
        <div className="topbar-title-copy">
          <span className="eyebrow">
            ccrLauncher <i>/</i> {meta.group}
          </span>
          <h1>
            {meta.title}
            {running && (
              <span className="launch-status">
                <span className="pulse" /> Running
              </span>
            )}
            {busy && !running && (
              <span className="launch-status is-starting">
                <span className="pulse" /> Starting
              </span>
            )}
          </h1>
        </div>
      </div>

      <div className="topbar-actions">
        <span className="topbar-context">{meta.subtitle}</span>

        <button
          className={`icon-btn topbar-downloads ${tasksOpen ? 'is-active' : ''}`}
          onClick={() => setDownloadsOpen(!tasksOpen)}
          aria-label="Open activity"
          data-tip="Activity"
        >
          <DownloadCloud />
          {activeTasks > 0 && <span className="badge">{activeTasks}</span>}
        </button>

        <div className="topbar-separator" aria-hidden="true" />

        <button className="topbar-account" onClick={() => setPage('settings')}>
          <MinecraftAvatar
            name={profile?.username ?? 'Player'}
            skinUrl={profile?.mode === 'online' ? profile.skinUrl : undefined}
            className="avatar-sm"
          />
          <span className="account-name">
            <strong>{profile?.username ?? 'Player'}</strong>
            <small>{profile?.mode === 'online' ? 'Microsoft account' : 'Local profile'}</small>
          </span>
          <ChevronDown />
        </button>

        <div className="window-controls">
          <button
            className="window-control"
            onClick={() => window.api.minimizeWindow()}
            aria-label="Minimize"
          >
            <Minus />
          </button>
          <button
            className="window-control"
            onClick={() => window.api.toggleMaximizeWindow()}
            aria-label="Maximize"
          >
            <Square />
          </button>
          <button
            className="window-control close"
            onClick={() => window.api.closeWindow()}
            aria-label="Close"
          >
            <X />
          </button>
        </div>
      </div>
    </header>
  )
}
