import { useEffect } from 'react'
import { RefreshCw } from 'lucide-react'
import { useStore } from './store'
import { playButtonTap } from './lib/sounds'
import BackgroundMusic from './components/BackgroundMusic'
import BackgroundVideo from './components/BackgroundVideo'
import BrandMark from './components/BrandMark'
import LiquidDefs from './components/LiquidDefs'
import LiquidGlassFrame from './components/LiquidGlassFrame'
import Sidebar from './components/Sidebar'
import TopBar from './components/TopBar'
import TaskDrawer from './components/TaskDrawer'
import Toasts from './components/Toasts'
import CreateInstanceModal from './components/CreateInstanceModal'
import InstanceDetailModal from './components/InstanceDetailModal'
import ModDetailModal from './components/ModDetailModal'
import HomePage from './pages/HomePage'
import InstancesPage from './pages/InstancesPage'
import ModsPage from './pages/ModsPage'
import SettingsPage from './pages/SettingsPage'
import OnboardingPage from './pages/OnboardingPage'

export default function App(): React.JSX.Element {
  const init = useStore((state) => state.init)
  const initialized = useStore((state) => state.initialized)
  const config = useStore((state) => state.config)
  const bootstrapError = useStore((state) => state.bootstrapError)
  const retryBootstrap = useStore((state) => state.retryBootstrap)
  const page = useStore((state) => state.ui.page)
  const ui = useStore((state) => state.ui)

  useEffect(() => {
    void init()
  }, [init])

  const accent = config?.settings.accent
  useEffect(() => {
    if (accent) document.documentElement.dataset.accent = accent
  }, [accent])

  useEffect(() => {
    const onClick = (event: MouseEvent): void => {
      if (event.button !== 0) return
      const target = event.target
      if (!(target instanceof Element)) return
      const button = target.closest('button')
      if (!button || (button as HTMLButtonElement).disabled) return
      if (button.dataset.sound === 'launch') return
      playButtonTap()
    }
    document.addEventListener('click', onClick)
    return () => document.removeEventListener('click', onClick)
  }, [])

  let content: React.ReactNode
  if (!config) {
    content = (
      <div className="splash">
        <BackgroundVideo />
        <div className="background-shade" />
        <LiquidGlassFrame className="splash-card" variant="card">
          <div className="splash-inner">
            <BrandMark />
            <div className="splash-word">ccrLauncher</div>
            {bootstrapError ? (
              <>
                <div className="splash-sub" style={{ color: 'var(--red)' }}>
                  Could not start the launcher
                </div>
                <p className="splash-error">{bootstrapError}</p>
                <button className="btn btn-accent" onClick={() => void retryBootstrap()}>
                  <RefreshCw /> Try again
                </button>
              </>
            ) : (
              <>
                <div className="splash-sub">
                  {initialized ? 'Preparing your library' : 'Starting up'}
                </div>
                <div className="splash-line" />
              </>
            )}
          </div>
        </LiquidGlassFrame>
      </div>
    )
  } else if (!config.onboarded) {
    content = <OnboardingPage />
  } else {
    content = (
      <div className="app">
        <BackgroundVideo />
        <div className="background-shade" />
        <div className="app-aurora" />
        <div className="app-grain" />

        <div className="app-shell">
          <Sidebar />
          <div className="main">
            <TopBar />
            <div className="content" key={page}>
              {page === 'home' && <HomePage />}
              {page === 'instances' && <InstancesPage />}
              {page === 'mods' && <ModsPage contentType="mod" />}
              {page === 'shaders' && <ModsPage contentType="shader" />}
              {page === 'resourcepacks' && <ModsPage contentType="resourcepack" />}
              {page === 'datapacks' && <ModsPage contentType="datapack" />}
              {page === 'settings' && <SettingsPage />}
            </div>
          </div>
        </div>

        {ui.createInstanceOpen && <CreateInstanceModal />}
        {ui.instanceDetailId && <InstanceDetailModal instanceId={ui.instanceDetailId} />}
        {ui.modDetail && (
          <ModDetailModal
            source={ui.modDetail.source}
            id={ui.modDetail.id}
            contentType={ui.modDetail.contentType}
          />
        )}

        <TaskDrawer />
        <Toasts />
      </div>
    )
  }

  return (
    <>
      <LiquidDefs />
      <BackgroundMusic />
      {content}
    </>
  )
}
