import { useEffect, useMemo, useState } from 'react'
import {
  ArrowUpRight,
  Calendar,
  CheckCircle2,
  Clock,
  FolderOpen,
  KeyRound,
  MessageCircle,
  Package,
  Play,
  Plus,
  Settings,
  Sparkles,
  Square
} from 'lucide-react'
import type { ModResult } from '../../../shared/types'
import { useActiveInstance, useStore } from '../store'
import { playLaunchSound } from '../lib/sounds'
import { coverFor, coverLabel } from '../lib/covers'
import {
  formatNumber,
  formatPlaytime,
  greeting,
  plural,
  relativeDateLabel,
  timeAgo
} from '../lib/format'
import LiquidGlassFrame from '../components/LiquidGlassFrame'
import MinecraftAvatar from '../components/MinecraftAvatar'
import LoaderBadge from '../components/LoaderBadge'
import LoadingIcon from '../components/LoadingIcon'

export default function HomePage(): React.JSX.Element {
  const active = useActiveInstance()
  const config = useStore((state) => state.config)
  const profile = useStore((state) => state.config?.profile)
  const launch = useStore((state) => state.launch)
  const launchingId = useStore((state) => state.launchingId)
  const launchInstance = useStore((state) => state.launchInstance)
  const stopGame = useStore((state) => state.stopGame)
  const openDetail = useStore((state) => state.openInstanceDetail)
  const openCreate = useStore((state) => state.openCreateInstance)
  const setPage = useStore((state) => state.setPage)
  const openModDetail = useStore((state) => state.openModDetail)

  const [featured, setFeatured] = useState<ModResult[]>([])
  const [loadingFeatured, setLoadingFeatured] = useState(true)

  useEffect(() => {
    if (!active) return
    let alive = true
    setLoadingFeatured(true)
    window.api
      .featuredMods(active.gameVersion, active.loader)
      .then((mods) => {
        if (alive) setFeatured(mods)
      })
      .catch(() => {
        if (alive) setFeatured([])
      })
      .finally(() => {
        if (alive) setLoadingFeatured(false)
      })
    return () => {
      alive = false
    }
  }, [active?.gameVersion, active?.loader])

  const totals = useMemo(() => {
    const instances = config?.instances ?? []
    return {
      instances: instances.length,
      mods: instances.reduce((sum, instance) => sum + (instance.modCount ?? 0), 0),
      time: instances.reduce((sum, instance) => sum + (instance.playTimeMs ?? 0), 0)
    }
  }, [config?.instances])

  const cover = active ? coverFor(active.gameVersion) : null
  const running = launch.status === 'running' && active && launch.instanceId === active.id
  const preparing =
    (launch.status === 'preparing' || launch.status === 'downloading') &&
    active &&
    launch.instanceId === active.id
  const busy = launchingId === active?.id || Boolean(preparing)

  const otherInstances = useMemo(() => {
    if (!config) return []
    return [...config.instances]
      .sort((a, b) => (b.lastPlayed ?? b.createdAt) - (a.lastPlayed ?? a.createdAt))
      .slice(0, 3)
  }, [config?.instances])

  const start = async (): Promise<void> => {
    if (!active) return
    playLaunchSound()
    await launchInstance(active.id)
  }

  const quickStart = async (): Promise<void> => {
    if (!active || running || busy) return
    playLaunchSound()
    await launchInstance(active.id)
  }

  if (!active) {
    return (
      <div className="page">
        <div className="empty-state" style={{ marginTop: 60 }}>
          <div className="empty-art">
            <Package />
          </div>
          <h3>No instances yet</h3>
          <p>Create your first Minecraft instance to get started.</p>
          <button className="btn btn-primary" onClick={openCreate}>
            <Plus /> New instance
          </button>
        </div>
      </div>
    )
  }

  const metaLine = `Minecraft ${active.gameVersion} · ${active.loader === 'vanilla' ? 'Vanilla' : active.loader}${active.loaderVersion ? ` ${active.loaderVersion}` : ''} · ${plural(active.modCount ?? 0, 'mod')}`

  return (
    <div className="page">
      <div className="home-head">
        <div>
          <div className="greeting">
            {greeting()}, <span>{profile?.username ?? 'Player'}</span>
          </div>
          <div className="subline">
            <span>{relativeDateLabel()}</span>
            <span className="dot" />
            <span>
              {plural(totals.instances, 'instance')} · {plural(totals.mods, 'mod')}
            </span>
            <span className="dot" />
            <span>{totals.time > 0 ? formatPlaytime(totals.time) : 'No hours logged yet'}</span>
          </div>
        </div>
        <div className="button-row">
          <span className="chip">
            <Calendar /> {coverLabel(active.gameVersion)}
          </span>
          <button className="btn btn-sm btn-accent" onClick={openCreate}>
            <Plus /> New instance
          </button>
        </div>
      </div>

      <div className="home-grid">
        <LiquidGlassFrame as="section" className="hero" variant="bare">
          <div className="hero-media">
            {cover ? (
              <img src={cover} alt="" />
            ) : (
              <div
                className="hero-fallback"
                style={{ '--accent-rgb': hexToRgb(active.accent) } as React.CSSProperties}
              />
            )}
          </div>
          <div className="hero-shade" />

          <div className="hero-top">
            <div className="hero-kicker">
              <span className="kicker-dot" /> Featured instance
            </div>
            <div className="hero-status">
              {running ? (
                <>
                  <span className="kicker-dot" /> Game running
                </>
              ) : (
                <>
                  <Clock /> {active.lastPlayed ? `Played ${timeAgo(active.lastPlayed)}` : 'Ready to play'}
                </>
              )}
            </div>
          </div>

          <div className="hero-content">
            <div className="hero-badges">
              <span className="hero-badge featured">
                <Sparkles /> {running ? 'In session' : 'Pick up where you left off'}
              </span>
              <span className="hero-badge">{metaLine.split(' · ')[0]}</span>
              <span className="hero-badge">{plural(active.modCount ?? 0, 'mod')}</span>
            </div>
            <h2 className="hero-title">{active.name}</h2>
            <p className="hero-sub">
              Minecraft {active.gameVersion} with {active.loader === 'vanilla' ? 'the classic experience' : `${active.loader} and ${plural(active.modCount ?? 0, 'mod')}`}.{' '}
              {active.lastPlayed
                ? `Your last session was ${timeAgo(active.lastPlayed)}.`
                : 'Freshly created and waiting for its first adventure.'}
            </p>
            <div className="hero-actions">
              {running ? (
                <button
                  className="btn-play"
                  onClick={() => void stopGame()}
                  style={{ filter: 'saturate(.75)' }}
                  data-sound={undefined}
                >
                  <Square /> Stop game
                </button>
              ) : (
                <button className="btn-play" onClick={start} disabled={busy} data-sound="launch">
                  {busy ? <LoadingIcon /> : <Play />}
                  {busy ? 'Preparing…' : 'Play now'}
                </button>
              )}
              <button className="btn" onClick={() => openDetail(active.id)}>
                <Settings /> Manage
              </button>
              <button
                className="btn btn-icon"
                onClick={() => window.api.openInstanceFolder(active.id)}
                data-tip="Open game folder"
                aria-label="Open game folder"
              >
                <FolderOpen />
              </button>
            </div>
          </div>
        </LiquidGlassFrame>

        <aside className="hero-aside">
          <div className="profile-card panel">
            <div className="profile-head">
              <span className="eyebrow">Your profile</span>
              <span className="chip chip-green">{profile?.mode === 'online' ? 'Online' : 'Local'}</span>
            </div>
            <div className="profile-watermark">
              <MinecraftAvatar
                name={profile?.username ?? 'Player'}
                skinUrl={profile?.mode === 'online' ? profile.skinUrl : undefined}
                className="avatar-xl"
              />
            </div>
            <div className="profile-id">
              <MinecraftAvatar
                name={profile?.username ?? 'Player'}
                skinUrl={profile?.mode === 'online' ? profile.skinUrl : undefined}
                className="avatar-lg"
              />
              <div>
                <h3>{profile?.username ?? 'Player'}</h3>
                <p>
                  <span className="dot" /> {profile?.mode === 'online' ? 'Microsoft profile' : 'Offline profile'} · ready
                </p>
              </div>
            </div>
            <div className="stats-grid">
              <div className="stat-cell">
                <strong>{totals.instances}</strong>
                <span>Instances</span>
              </div>
              <div className="stat-cell">
                <strong>{totals.mods}</strong>
                <span>Mods</span>
              </div>
              <div className="stat-cell">
                <strong>{Math.floor(totals.time / 3_600_000)}h</strong>
                <span>Played</span>
              </div>
            </div>
            <div className="profile-foot">
              <span>Stored on this device</span>
              <button className="text-link" onClick={() => setPage('settings')}>
                Edit profile <ArrowUpRight />
              </button>
            </div>
          </div>

          <div className="quick-card">
            <div className="quick-thumb">
              {cover ? (
                <img src={cover} alt="" />
              ) : (
                <div className="cover-fallback" style={{ '--instance-accent': active.accent } as React.CSSProperties} />
              )}
            </div>
            <div className="quick-copy">
              <span className="eyebrow">Continue playing</span>
              <h4>{active.name}</h4>
              <p>{active.lastPlayed ? timeAgo(active.lastPlayed) : 'Start your first session'}</p>
            </div>
            <button
              className="quick-play"
              onClick={running ? () => void stopGame() : quickStart}
              disabled={busy}
              data-sound={running ? undefined : 'launch'}
              aria-label={running ? 'Stop instance' : 'Play instance'}
              title={running ? 'Stop instance' : 'Play instance'}
            >
              {busy ? <LoadingIcon /> : running ? <Square /> : <Play />}
            </button>
          </div>
        </aside>
      </div>

      <div className="section-head">
        <div>
          <h2>Your instances</h2>
          <p>Worlds stay separate, mods stay organized.</p>
        </div>
        <button className="text-link" onClick={() => setPage('instances')}>
          View all <ArrowUpRight />
        </button>
      </div>
      <div className="instance-strip">
        {otherInstances.map((instance) => {
          const image = coverFor(instance.gameVersion)
          return (
            <button
              key={instance.id}
              className="mini-instance"
              onClick={() => openDetail(instance.id)}
            >
              {image ? (
                <img src={image} alt="" />
              ) : (
                <div className="cover-fallback" style={{ '--instance-accent': instance.accent } as React.CSSProperties} />
              )}
              <div className="mini-instance-content">
                <div>
                  <h4>{instance.name}</h4>
                  <p>
                    Minecraft {instance.gameVersion} · {plural(instance.modCount ?? 0, 'mod')}
                  </p>
                </div>
                <span className="mini-play" aria-hidden="true">
                  <Play />
                </span>
              </div>
            </button>
          )
        })}
        {otherInstances.length < 3 && (
          <button className="mini-new" onClick={openCreate}>
            <Plus /> Create another instance
          </button>
        )}
      </div>

      <div className="section-head">
        <div>
          <h2>Fresh from Modrinth</h2>
          <p>Popular picks that work with {active.loader === 'vanilla' ? 'Minecraft ' + active.gameVersion : active.loader}.</p>
        </div>
        <button className="text-link" onClick={() => setPage('mods')}>
          Browse mods <ArrowUpRight />
        </button>
      </div>
      <div className="mod-strip">
        {loadingFeatured
          ? Array.from({ length: 4 }).map((_, index) => (
              <div key={index} className="mod-mini">
                <div className="skeleton" style={{ width: 42, height: 42, borderRadius: 11 }} />
                <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 7 }}>
                  <div className="skeleton" style={{ width: '72%', height: 10 }} />
                  <div className="skeleton" style={{ width: '46%', height: 8 }} />
                </div>
              </div>
            ))
          : featured.map((mod) => (
              <button
                key={mod.id}
                className="mod-mini"
                onClick={() => openModDetail('modrinth', mod.id)}
              >
                {mod.iconUrl ? (
                  <img src={mod.iconUrl} alt="" loading="lazy" />
                ) : (
                  <div className="mod-icon-fallback">{mod.name.slice(0, 1)}</div>
                )}
                <div className="mod-mini-text">
                  <h4>{mod.name}</h4>
                  <p>{formatNumber(mod.downloads)} downloads · {mod.author}</p>
                </div>
              </button>
            ))}
        {!loadingFeatured && featured.length === 0 && (
          <button className="mod-mini" onClick={() => setPage('mods')} style={{ gridColumn: '1 / -1' }}>
            <div className="mod-icon-fallback">
              <Sparkles size={18} />
            </div>
            <div className="mod-mini-text">
              <h4>Discover thousands of mods</h4>
              <p>Open the mod browser to search Modrinth and CurseForge.</p>
            </div>
          </button>
        )}
      </div>

      <div className="section-head">
        <div>
          <h2>From the launcher</h2>
          <p>Small details that make a big difference.</p>
        </div>
      </div>
      <div className="news-grid">
        <button
          className="news-card tone-amber"
          onClick={() => setPage('settings')}
        >
          <div className="news-icon">
            {config?.settings.curseforgeKey ? <CheckCircle2 /> : <KeyRound />}
          </div>
          <span className="news-tag">CurseForge</span>
          <h3>
            {config?.settings.curseforgeKey
              ? 'CurseForge is connected'
              : 'Unlock a second mod library'}
          </h3>
          <p>
            {config?.settings.curseforgeKey
              ? 'Search, install and update mods from both major libraries.'
              : 'Add your free CurseForge API key in Settings to browse CurseForge.'}
          </p>
          <span className="news-arrow">
            <ArrowUpRight />
          </span>
        </button>

        <button className="news-card tone-violet" onClick={() => setPage('mods')}>
          <div className="news-icon">
            <Sparkles />
          </div>
          <span className="news-tag">Mods</span>
          <h3>Dependencies, handled</h3>
          <p>
            CCR automatically resolves required libraries when you install a mod. No more hunting
            for that one missing API.
          </p>
          <span className="news-arrow">
            <ArrowUpRight />
          </span>
        </button>

        <button
          className="news-card tone-green"
          onClick={() => openDetail(active.id)}
        >
          <div className="news-icon">
            <MessageCircle />
          </div>
          <span className="news-tag">Instances</span>
          <h3>Your worlds, isolated</h3>
          <p>
            Each instance keeps its own mods, saves and settings. Duplicate one to branch out
            without starting over.
          </p>
          <span className="news-arrow">
            <ArrowUpRight />
          </span>
        </button>
      </div>
    </div>
  )
}

function hexToRgb(hex: string): string {
  const result = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex || '')
  if (!result) return '167, 139, 250'
  return `${parseInt(result[1], 16)}, ${parseInt(result[2], 16)}, ${parseInt(result[3], 16)}`
}
