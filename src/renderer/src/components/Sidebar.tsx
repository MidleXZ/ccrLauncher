import { Blocks, Home, Layers, Settings } from 'lucide-react'
import { useStore, type Page } from '../store'
import BrandMark from './BrandMark'
import MinecraftAvatar from './MinecraftAvatar'

const NAV: { page: Page; label: string; icon: React.ReactNode }[] = [
  { page: 'home', label: 'Home', icon: <Home /> },
  { page: 'instances', label: 'Instances', icon: <Layers /> },
  { page: 'mods', label: 'Mods', icon: <Blocks /> },
  { page: 'settings', label: 'Settings', icon: <Settings /> }
]

export default function Sidebar(): React.JSX.Element {
  const page = useStore((state) => state.ui.page)
  const setPage = useStore((state) => state.setPage)
  const profile = useStore((state) => state.config?.profile)

  return (
    <aside className="sidebar">
      <button
        className="brand-button"
        onClick={() => setPage('home')}
        aria-label="CCR Launcher home"
        title="CCR Launcher"
      >
        <BrandMark />
      </button>

      <nav className="nav" aria-label="Main navigation">
        {NAV.map((item) => (
          <button
            key={item.page}
            className={`nav-item ${page === item.page ? 'active' : ''}`}
            onClick={() => setPage(item.page)}
            aria-current={page === item.page ? 'page' : undefined}
            data-tip={item.label}
          >
            {item.icon}
            <span>{item.label}</span>
          </button>
        ))}
      </nav>

      <div className="sidebar-spacer" />

      <div className="sidebar-bottom">
        <button
          className="sidebar-profile"
          onClick={() => setPage('settings')}
          aria-label="Open profile settings"
          data-tip={profile?.username ?? 'Profile'}
        >
          <MinecraftAvatar
            name={profile?.username ?? 'Player'}
            skinUrl={profile?.mode === 'online' ? profile.skinUrl : undefined}
            className="avatar-sm"
          />
          <span className="status-dot" />
        </button>
      </div>
    </aside>
  )
}
