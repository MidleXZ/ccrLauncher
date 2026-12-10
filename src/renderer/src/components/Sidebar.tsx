import {
  Blocks,
  ChevronRight,
  Database,
  Home,
  Layers,
  Palette,
  Settings,
  Sparkles
} from 'lucide-react'
import { useActiveInstance, useStore, type Page } from '../store'
import BrandMark from './BrandMark'
import MinecraftAvatar from './MinecraftAvatar'

interface NavItem {
  page: Page
  label: string
  icon: React.ReactNode
}

const NAV_GROUPS: { label: string; items: NavItem[] }[] = [
  {
    label: 'Play',
    items: [
      { page: 'home', label: 'Home', icon: <Home /> },
      { page: 'instances', label: 'Instances', icon: <Layers /> }
    ]
  },
  {
    label: 'Library',
    items: [
      { page: 'mods', label: 'Mods', icon: <Blocks /> },
      { page: 'shaders', label: 'Shaders', icon: <Sparkles /> },
      { page: 'resourcepacks', label: 'Resource Packs', icon: <Palette /> },
      { page: 'datapacks', label: 'Data Packs', icon: <Database /> }
    ]
  }
]

export default function Sidebar(): React.JSX.Element {
  const page = useStore((state) => state.ui.page)
  const setPage = useStore((state) => state.setPage)
  const profile = useStore((state) => state.config?.profile)
  const launch = useStore((state) => state.launch)
  const launchingId = useStore((state) => state.launchingId)
  const openDetail = useStore((state) => state.openInstanceDetail)
  const active = useActiveInstance()

  const running = Boolean(active && launch.status === 'running' && launch.instanceId === active.id)
  const busy = Boolean(
    active &&
      (launchingId === active.id ||
        ((launch.status === 'preparing' || launch.status === 'downloading') &&
          launch.instanceId === active.id))
  )

  return (
    <aside className="sidebar">
      <div className="sidebar-brand">
        <button
          className="brand-button"
          onClick={() => setPage('home')}
          aria-label="ccrLauncher home"
          title="ccrLauncher"
        >
          <BrandMark />
        </button>
        <div className="brand-copy">
          <strong>ccrLauncher</strong>
          <span>Minecraft, refined</span>
        </div>
      </div>

      <div className="sidebar-scroll">
        {NAV_GROUPS.map((group) => (
          <div className="nav-group" key={group.label}>
            <span className="nav-group-label">{group.label}</span>
            <nav className="nav" aria-label={`${group.label} navigation`}>
              {group.items.map((item) => (
                <button
                  key={item.page}
                  className={`nav-item ${page === item.page ? 'active' : ''}`}
                  onClick={() => setPage(item.page)}
                  aria-current={page === item.page ? 'page' : undefined}
                >
                  <span className="nav-item-icon">{item.icon}</span>
                  <span className="nav-item-label">{item.label}</span>
                  <span className="nav-item-glow" aria-hidden="true" />
                </button>
              ))}
            </nav>
          </div>
        ))}
      </div>

      <div className="sidebar-spacer" />

      <button
        className={`sidebar-session ${running ? 'is-live' : ''} ${busy ? 'is-busy' : ''}`}
        onClick={() => (active ? openDetail(active.id) : setPage('home'))}
        aria-label={active ? `Open ${active.name}` : 'Open home'}
      >
        <span className="session-orb" aria-hidden="true">
          <span />
        </span>
        <span className="session-copy">
          <span className="eyebrow">
            {running ? 'In session' : busy ? 'Starting up' : 'Ready to play'}
          </span>
          <strong>{active?.name ?? 'No instance yet'}</strong>
          <small>{active ? `Minecraft ${active.gameVersion}` : 'Create your first world'}</small>
        </span>
        <ChevronRight className="session-chevron" aria-hidden="true" />
      </button>

      <div className="sidebar-user">
        <button
          className="sidebar-profile"
          onClick={() => setPage('settings')}
          aria-label="Open profile settings"
        >
          <MinecraftAvatar
            name={profile?.username ?? 'Player'}
            skinUrl={profile?.mode === 'online' ? profile.skinUrl : undefined}
            className="avatar-sm"
          />
          <span className="sidebar-profile-copy">
            <strong>{profile?.username ?? 'Player'}</strong>
            <small>{profile?.mode === 'online' ? 'Microsoft account' : 'Local profile'}</small>
          </span>
          <span className="status-dot" />
        </button>
        <button
          className={`sidebar-settings ${page === 'settings' ? 'is-active' : ''}`}
          onClick={() => setPage('settings')}
          aria-label="Open settings"
          title="Settings"
        >
          <Settings />
        </button>
      </div>
    </aside>
  )
}
