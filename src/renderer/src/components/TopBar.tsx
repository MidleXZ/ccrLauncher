import { ChevronDown, DownloadCloud, Minus, Square, X } from 'lucide-react'
import { useStore, type Page } from '../store'
import MinecraftAvatar from './MinecraftAvatar'

const PAGE_META: Record<Page, { title: string; subtitle: string }> = {
  home: { title: 'Home', subtitle: 'Your library at a glance' },
  instances: { title: 'Instances', subtitle: 'Worlds, loaders and modpacks' },
  mods: { title: 'Mods', subtitle: 'Discover and install in one click' },
  shaders: { title: 'Shaders', subtitle: 'Lighting, shadows and atmosphere' },
  resourcepacks: { title: 'Resource Packs', subtitle: 'Textures, models and sound packs' },
  datapacks: { title: 'Data Packs', subtitle: 'World generation, recipes and mechanics' },
  settings: { title: 'Settings', subtitle: 'Java, memory and integrations' }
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
        <span className="eyebrow">CCR Launcher / {meta.subtitle}</span>
        <h1>
          {meta.title}
          {running && (
            <span className="launch-status">
              <span className="pulse" /> Running
            </span>
          )}
          {busy && !running && (
            <span className="launch-status" style={{ color: 'var(--accent)', background: 'var(--accent-soft)', borderColor: 'rgba(var(--accent-rgb),.25)' }}>
              <span className="pulse" style={{ background: 'var(--accent)', boxShadow: '0 0 8px var(--accent)' }} />
              Starting
            </span>
          )}
        </h1>
      </div>

      <div className="topbar-actions">
        <button
          className={`icon-btn topbar-downloads ${tasksOpen ? 'is-active' : ''}`}
          onClick={() => setDownloadsOpen(!tasksOpen)}
          aria-label="Open activity"
          data-tip="Activity"
        >
          <DownloadCloud />
          {activeTasks > 0 && <span className="badge">{activeTasks}</span>}
        </button>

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
          <button className="window-control" onClick={() => window.api.minimizeWindow()} aria-label="Minimize">
            <Minus />
          </button>
          <button
            className="window-control"
            onClick={() => window.api.toggleMaximizeWindow()}
            aria-label="Maximize"
          >
            <Square />
          </button>
          <button className="window-control close" onClick={() => window.api.closeWindow()} aria-label="Close">
            <X />
          </button>
        </div>
      </div>
    </header>
  )
}
