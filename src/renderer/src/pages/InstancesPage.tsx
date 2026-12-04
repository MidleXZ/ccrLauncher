import { useMemo, useState } from 'react'
import {
  Clock,
  Layers,
  MoreHorizontal,
  Package,
  Play,
  Plus,
  SearchX,
  Square,
  Star
} from 'lucide-react'
import type { Instance, LoaderKind } from '../../../shared/types'
import { useStore, useActiveInstance } from '../store'
import { coverFor } from '../lib/covers'
import { plural, timeAgo } from '../lib/format'
import { playLaunchSound } from '../lib/sounds'
import LoaderBadge from '../components/LoaderBadge'
import Select from '../components/Select'
import LoadingIcon from '../components/LoadingIcon'

type Filter = 'all' | LoaderKind
type Sort = 'recent' | 'name' | 'created'

const FILTERS: { value: Filter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'vanilla', label: 'Vanilla' },
  { value: 'fabric', label: 'Fabric' },
  { value: 'quilt', label: 'Quilt' },
  { value: 'forge', label: 'Forge' },
  { value: 'neoforge', label: 'NeoForge' }
]

export default function InstancesPage(): React.JSX.Element {
  const config = useStore((state) => state.config)
  const active = useActiveInstance()
  const openCreate = useStore((state) => state.openCreateInstance)
  const openDetail = useStore((state) => state.openInstanceDetail)
  const launchInstance = useStore((state) => state.launchInstance)
  const stopGame = useStore((state) => state.stopGame)
  const launchingId = useStore((state) => state.launchingId)
  const launchState = useStore((state) => state.launch)
  const updateInstance = useStore((state) => state.updateInstance)
  const toast = useStore((state) => state.toast)

  const [filter, setFilter] = useState<Filter>('all')
  const [sort, setSort] = useState<Sort>('recent')

  const instances = config?.instances ?? []

  const counts = useMemo(() => {
    return {
      all: instances.length,
      vanilla: instances.filter((instance) => instance.loader === 'vanilla').length,
      fabric: instances.filter((instance) => instance.loader === 'fabric').length,
      quilt: instances.filter((instance) => instance.loader === 'quilt').length,
      forge: instances.filter((instance) => instance.loader === 'forge').length,
      neoforge: instances.filter((instance) => instance.loader === 'neoforge').length
    }
  }, [instances])

  const visible = useMemo(() => {
    const filtered = filter === 'all' ? [...instances] : instances.filter((i) => i.loader === filter)
    return filtered.sort((a, b) => {
      if (sort === 'name') return a.name.localeCompare(b.name)
      if (sort === 'created') return b.createdAt - a.createdAt
      return (b.lastPlayed ?? b.createdAt) - (a.lastPlayed ?? a.createdAt)
    })
  }, [instances, filter, sort])

  const play = async (instance: Instance): Promise<void> => {
    const running = launchState.status === 'running' && launchState.instanceId === instance.id
    if (running) {
      await stopGame()
      return
    }
    playLaunchSound()
    await launchInstance(instance.id)
  }

  const pin = async (instance: Instance): Promise<void> => {
    try {
      await updateInstance(instance.id, { pinned: !instance.pinned })
    } catch {
      toast('error', 'Could not update instance')
    }
  }

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h2>Your instances</h2>
          <p>
            Every world has its own mods, settings and saves. Create as many as you like — loading
            Minecraft is handled for you.
          </p>
        </div>
        <div className="page-head-actions">
          <button className="btn btn-primary" onClick={openCreate}>
            <Plus /> New instance
          </button>
        </div>
      </div>

      <div className="instances-toolbar">
        <div className="filter-chips">
          {FILTERS.map((item) => (
            <button
              key={item.value}
              className={`filter-chip ${filter === item.value ? 'active' : ''}`}
              onClick={() => setFilter(item.value)}
            >
              {item.label}
              <span className="count">{counts[item.value]}</span>
            </button>
          ))}
        </div>
        <div className="instances-toolbar-right">
          <span className="result-count">
            {visible.length} instance{visible.length === 1 ? '' : 's'}
          </span>
          <Select
            className="instances-sort"
            value={sort}
            onChange={(value) => setSort(value as Sort)}
            options={[
              { value: 'recent', label: 'Last played' },
              { value: 'name', label: 'Name' },
              { value: 'created', label: 'Recently created' }
            ]}
          />
        </div>
      </div>

      {visible.length === 0 && filter !== 'all' ? (
        <div className="empty-state">
          <div className="empty-art">
            <SearchX />
          </div>
          <h3>No {FILTERS.find((f) => f.value === filter)?.label} instances</h3>
          <p>Try another loader filter, or create a new instance for this loader.</p>
          <div className="button-row">
            <button className="btn" onClick={() => setFilter('all')}>
              Clear filter
            </button>
            <button className="btn btn-primary" onClick={openCreate}>
              <Plus /> New instance
            </button>
          </div>
        </div>
      ) : (
        <div className="instances-grid">
          {visible.map((instance) => {
            const cover = coverFor(instance.gameVersion)
            const running = launchState.status === 'running' && launchState.instanceId === instance.id
            const busy = launchingId === instance.id
            return (
              <article
                key={instance.id}
                className="instance-card"
                onClick={() => openDetail(instance.id)}
                style={
                  active?.id === instance.id
                    ? { borderColor: 'rgba(var(--accent-rgb), 0.35)' }
                    : undefined
                }
              >
                <div className="instance-cover">
                  {cover ? (
                    <img src={cover} alt="" loading="lazy" />
                  ) : (
                    <div
                      className="cover-fallback"
                      style={{ '--instance-accent': instance.accent } as React.CSSProperties}
                    >
                      <Layers className="cover-glyph" />
                    </div>
                  )}
                  <div className="instance-top">
                    <LoaderBadge loader={instance.loader} />
                    <span className="version-tag">{instance.gameVersion}</span>
                    <span className="spacer" />
                    <button
                      className={`pin-btn ${instance.pinned ? 'pinned' : ''}`}
                      onClick={(event) => {
                        event.stopPropagation()
                        void pin(instance)
                      }}
                      aria-label={instance.pinned ? 'Unpin instance' : 'Pin instance'}
                      data-tip={instance.pinned ? 'Unpin' : 'Pin'}
                    >
                      <Star fill={instance.pinned ? 'currentColor' : 'none'} />
                    </button>
                  </div>
                  <button
                    className="instance-play"
                    onClick={(event) => {
                      event.stopPropagation()
                      void play(instance)
                    }}
                    disabled={busy}
                    data-sound={running ? undefined : 'launch'}
                    aria-label={running ? 'Stop instance' : 'Play instance'}
                    title={running ? 'Stop instance' : 'Play instance'}
                  >
                    {busy ? <LoadingIcon /> : running ? <Square /> : <Play />}
                  </button>
                </div>
                <div className="instance-body">
                  <div className="instance-name-row">
                    <h3 className="instance-name">{instance.name}</h3>
                    <button
                      className="icon-btn"
                      onClick={(event) => {
                        event.stopPropagation()
                        openDetail(instance.id)
                      }}
                      aria-label="Instance options"
                    >
                      <MoreHorizontal />
                    </button>
                  </div>
                  <div className="instance-meta">
                    <span>
                      <Clock />
                      {instance.lastPlayed ? timeAgo(instance.lastPlayed) : 'Never played'}
                    </span>
                    <span>
                      <Package />
                      {plural(instance.modCount ?? 0, 'mod')}
                    </span>
                  </div>
                  <div className="instance-bar">
                    <span className="mini-pill">{instance.memoryMaxMb / 1024} GB</span>
                    <span className="mini-pill">
                      {instance.loaderVersion ? `${instance.loaderVersion}` : 'Auto loader'}
                    </span>
                    {instance.pinned && <span className="mini-pill">Pinned</span>}
                  </div>
                </div>
              </article>
            )
          })}

          <button className="instance-new" onClick={openCreate}>
            <span className="plus-circle">
              <Plus />
            </span>
            <div style={{ textAlign: 'center' }}>
              <strong>Create an instance</strong>
              <br />
              <span>Vanilla or modded, your choice</span>
            </div>
          </button>
        </div>
      )}
    </div>
  )
}
