import { useEffect, useState } from 'react'
import {
  Blocks,
  ChevronRight,
  Clock,
  Copy,
  FolderOpen,
  HardDrive,
  MemoryStick,
  Package,
  Play,
  Save,
  Square,
  Trash2,
  TriangleAlert
} from 'lucide-react'
import type { Instance } from '../../../shared/types'
import { useStore } from '../store'
import { coverFor } from '../lib/covers'
import { formatPlaytime, loaderLabel, plural, timeAgo, errorText } from '../lib/format'
import { playLaunchSound } from '../lib/sounds'
import LoaderBadge from './LoaderBadge'
import Modal from './Modal'
import LoadingIcon from './LoadingIcon'

type DetailTab = 'overview' | 'settings' | 'mods'

export default function InstanceDetailModal({ instanceId }: { instanceId: string }): React.JSX.Element | null {
  const instance = useStore(
    (state) => state.config?.instances.find((item) => item.id === instanceId) ?? null
  )
  const profile = useStore((state) => state.config?.profile)
  const launch = useStore((state) => state.launch)
  const launchingId = useStore((state) => state.launchingId)
  const installed = useStore((state) => state.installed[instanceId]) ?? []
  const paths = useStore((state) => state.paths)
  const close = useStore((state) => state.closeInstanceDetail)
  const updateInstance = useStore((state) => state.updateInstance)
  const deleteInstance = useStore((state) => state.deleteInstance)
  const duplicateInstance = useStore((state) => state.duplicateInstance)
  const refreshInstalled = useStore((state) => state.refreshInstalled)
  const toggleMod = useStore((state) => state.toggleMod)
  const launchInstance = useStore((state) => state.launchInstance)
  const stopGame = useStore((state) => state.stopGame)
  const selectInstance = useStore((state) => state.selectInstance)
  const setPage = useStore((state) => state.setPage)
  const toast = useStore((state) => state.toast)

  const [tab, setTab] = useState<DetailTab>('overview')
  const [name, setName] = useState(instance?.name ?? '')
  const [memoryMin, setMemoryMin] = useState(instance?.memoryMinMb ?? 1024)
  const [memoryMax, setMemoryMax] = useState(instance?.memoryMaxMb ?? 4096)
  const [javaPath, setJavaPath] = useState(instance?.javaPath ?? '')
  const [jvmArgs, setJvmArgs] = useState(instance?.jvmArgs ?? '')
  const [saving, setSaving] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)

  useEffect(() => {
    void refreshInstalled(instanceId)
  }, [instanceId, refreshInstalled])

  if (!instance) return null

  const cover = coverFor(instance.gameVersion)
  const running = launch.status === 'running' && launch.instanceId === instance.id
  const preparing = launch.status === 'preparing' || launch.status === 'downloading'
  const busy = launchingId === instance.id || (preparing && launch.instanceId === instance.id)

  const play = async (): Promise<void> => {
    if (running) {
      await stopGame()
      return
    }
    close()
    playLaunchSound()
    await launchInstance(instance.id)
  }

  const save = async (): Promise<void> => {
    if (!name.trim()) {
      toast('error', 'Name required', 'Your instance needs a name.')
      return
    }
    setSaving(true)
    try {
      await updateInstance(instance.id, {
        name: name.trim(),
        memoryMinMb: memoryMin,
        memoryMaxMb: Math.max(memoryMax, memoryMin),
        javaPath: javaPath.trim(),
        jvmArgs: jvmArgs.trim()
      })
      toast('success', 'Instance saved', 'Your changes are live.')
    } catch (error) {
      toast('error', 'Could not save instance', errorText(error))
    } finally {
      setSaving(false)
    }
  }

  const remove = async (): Promise<void> => {
    try {
      await deleteInstance(instance.id)
    } catch (error) {
      toast('error', 'Could not delete instance', errorText(error))
    }
  }

  const manageMods = (): void => {
    void selectInstance(instance.id)
    setPage('mods')
    close()
  }

  return (
    <Modal hideHead size="wide" onClose={close}>
      <div className="detail-hero">
        {cover ? (
          <img src={cover} alt="" />
        ) : (
          <div
            className="cover-fallback"
            style={{ '--instance-accent': instance.accent } as React.CSSProperties}
          />
        )}
        <div className="detail-hero-content">
          <div>
            <div className="detail-hero-tags">
              <LoaderBadge loader={instance.loader} />
              <span className="version-tag">Minecraft {instance.gameVersion}</span>
              {instance.loaderVersion && (
                <span className="version-tag">
                  {loaderLabel(instance.loader)} {instance.loaderVersion}
                </span>
              )}
            </div>
            <h2>{instance.name}</h2>
            <p>
              {instance.lastPlayed ? `Played ${timeAgo(instance.lastPlayed)}` : 'Not launched yet'} ·{' '}
              {plural(instance.modCount ?? installed.length, 'mod')}
            </p>
          </div>
          <div className="detail-hero-actions">
            <button
              className="btn btn-play"
              style={{ height: 44 }}
              onClick={play}
              disabled={busy}
              data-sound={running ? undefined : 'launch'}
            >
              {busy ? <LoadingIcon /> : running ? <Square /> : <Play />}
              {running ? 'Stop' : busy ? 'Starting…' : 'Play'}
            </button>
            <button
              className="btn btn-icon"
              onClick={() => window.api.openInstanceFolder(instance.id)}
              aria-label="Open instance folder"
              data-tip="Open folder"
            >
              <FolderOpen />
            </button>
          </div>
        </div>
      </div>

      <div style={{ padding: '0 24px', flexShrink: 0 }}>
        <div className="tabs">
          <button className={`tab ${tab === 'overview' ? 'active' : ''}`} onClick={() => setTab('overview')}>
            Overview
          </button>
          <button className={`tab ${tab === 'settings' ? 'active' : ''}`} onClick={() => setTab('settings')}>
            Settings
          </button>
          <button className={`tab ${tab === 'mods' ? 'active' : ''}`} onClick={() => setTab('mods')}>
            Mods <span className="tab-count">{instance.modCount ?? installed.length}</span>
          </button>
        </div>
      </div>

      <div className="modal-body detail-body" style={{ paddingTop: 2 }}>
        {tab === 'overview' && (
          <div className="detail-overview">
            <div>
              <div className="detail-section-title">
                <h3>About this instance</h3>
                <button className="text-link" onClick={() => setTab('settings')}>
                  Edit <ChevronRight />
                </button>
              </div>
              <p className="muted" style={{ fontSize: 11.5, lineHeight: 1.7, maxWidth: 520 }}>
                {instance.name} is a {loaderLabel(instance.loader)} instance for Minecraft{' '}
                {instance.gameVersion}. Its world, mods and settings are isolated from your other
                instances, so you can experiment freely.
              </p>

              <div className="detail-stats" style={{ marginTop: 15 }}>
                <div className="detail-stat">
                  <span>Minecraft</span>
                  <strong>{instance.gameVersion}</strong>
                </div>
                <div className="detail-stat">
                  <span>Loader</span>
                  <strong>
                    {loaderLabel(instance.loader)}
                    {instance.loaderVersion ? ` ${instance.loaderVersion}` : ''}
                  </strong>
                </div>
                <div className="detail-stat">
                  <span>Mods</span>
                  <strong>{instance.modCount ?? installed.length}</strong>
                </div>
                <div className="detail-stat">
                  <span>Playtime</span>
                  <strong>{formatPlaytime(instance.playTimeMs)}</strong>
                </div>
                <div className="detail-stat">
                  <span>Memory</span>
                  <strong>{(instance.memoryMaxMb / 1024).toFixed(0)} GB</strong>
                </div>
                <div className="detail-stat">
                  <span>Last played</span>
                  <strong>{instance.lastPlayed ? timeAgo(instance.lastPlayed) : 'Never'}</strong>
                </div>
              </div>
            </div>

            <div>
              <div className="detail-section-title">
                <h3>Quick actions</h3>
              </div>
              <div className="rail-actions">
                <button className="btn" onClick={play} disabled={busy}>
                  {running ? <Square /> : <Play />} {running ? 'Stop instance' : 'Launch instance'}
                </button>
                <button className="btn" onClick={() => window.api.openInstanceFolder(instance.id)}>
                  <FolderOpen /> Open game folder
                </button>
                <button className="btn" onClick={manageMods}>
                  <Blocks /> Manage mods
                </button>
                <button
                  className="btn"
                  onClick={async () => {
                    try {
                      await duplicateInstance(instance.id)
                      close()
                    } catch (error) {
                      toast('error', 'Could not duplicate', errorText(error))
                    }
                  }}
                >
                  <Copy /> Duplicate instance
                </button>
              </div>

              <div className="detail-section-title" style={{ marginTop: 18 }}>
                <h3>Installed mods</h3>
                <button className="text-link" onClick={manageMods}>
                  View all <ChevronRight />
                </button>
              </div>
              {installed.length === 0 ? (
                <div className="faint" style={{ fontSize: 10.5, lineHeight: 1.6 }}>
                  No mods yet. {instance.loader === 'vanilla'
                    ? 'Vanilla instances cannot load mods.'
                    : 'Browse Modrinth or CurseForge to add some.'}
                </div>
              ) : (
                <div className="detail-mod-list">
                  {installed.slice(0, 5).map((mod) => (
                    <div key={mod.id} className="detail-mod-row">
                      <span className={`dot ${mod.enabled ? '' : 'off'}`} />
                      <span>{mod.name}</span>
                      <small>{mod.source}</small>
                      <button
                        className="icon-btn"
                        style={{ width: 20, height: 20 }}
                        onClick={() => void toggleMod(instance.id, mod.id, !mod.enabled)}
                        aria-label={mod.enabled ? 'Disable mod' : 'Enable mod'}
                        data-tip={mod.enabled ? 'Disable' : 'Enable'}
                      >
                        {mod.enabled ? <Package /> : <Package style={{ opacity: 0.4 }} />}
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {tab === 'settings' && (
          <div className="detail-settings">
            <div className="create-grid">
              <div className="field">
                <label className="field-label" htmlFor="detail-name">
                  Instance name
                </label>
                <input
                  id="detail-name"
                  className="input"
                  value={name}
                  maxLength={48}
                  onChange={(event) => setName(event.target.value)}
                />
              </div>
              <div className="field">
                <label className="field-label">Instance folder</label>
                <div className="input-with-action">
                  <input
                    className="input mono"
                    value={
                      paths?.instanceRoot ? `${paths.instanceRoot}/${instance.id}` : instance.gameVersion
                    }
                    readOnly
                    title={paths?.instanceRoot ? `${paths.instanceRoot}/${instance.id}` : undefined}
                  />
                  <button
                    className="icon-btn"
                    onClick={() => window.api.openInstanceFolder(instance.id)}
                    aria-label="Open folder"
                    data-tip="Open folder"
                  >
                    <FolderOpen />
                  </button>
                </div>
              </div>
            </div>

            <div className="field">
              <label className="field-label">
                <span>
                  <MemoryStick style={{ width: 12, height: 12, verticalAlign: -2 }} /> Memory allocation
                </span>
                <strong style={{ color: 'var(--text-dim)' }}>
                  {(memoryMin / 1024).toFixed(1)} – {(memoryMax / 1024).toFixed(0)} GB
                </strong>
              </label>
              <div className="slider-block">
                <div className="slider-label">
                  <span>Minimum</span>
                  <strong>{(memoryMin / 1024).toFixed(1)} GB</strong>
                </div>
                <input
                  type="range"
                  className="range"
                  min={512}
                  max={4096}
                  step={512}
                  value={memoryMin}
                  onChange={(event) => {
                    const next = Number(event.target.value)
                    setMemoryMin(next)
                    if (memoryMax < next + 512) setMemoryMax(next + 512)
                  }}
                  style={
                    {
                      '--range-progress': `${((memoryMin - 512) / (4096 - 512)) * 100}%`
                    } as React.CSSProperties
                  }
                />
              </div>
              <div className="slider-block">
                <div className="slider-label">
                  <span>Maximum</span>
                  <strong>{(memoryMax / 1024).toFixed(0)} GB</strong>
                </div>
                <input
                  type="range"
                  className="range"
                  min={1024}
                  max={16384}
                  step={1024}
                  value={memoryMax}
                  onChange={(event) => {
                    const next = Number(event.target.value)
                    setMemoryMax(next)
                    if (memoryMin > next - 512) setMemoryMin(Math.max(512, next - 512))
                  }}
                  style={
                    {
                      '--range-progress': `${((memoryMax - 1024) / (16384 - 1024)) * 100}%`
                    } as React.CSSProperties
                  }
                />
              </div>
            </div>

            <div className="field">
              <label className="field-label" htmlFor="detail-java">
                Java executable override
              </label>
              <input
                id="detail-java"
                className="input"
                value={javaPath}
                onChange={(event) => setJavaPath(event.target.value)}
                placeholder="Use launcher default Java"
              />
            </div>

            <div className="field">
              <label className="field-label" htmlFor="detail-args">
                JVM arguments
              </label>
              <textarea
                id="detail-args"
                className="textarea"
                value={jvmArgs}
                onChange={(event) => setJvmArgs(event.target.value)}
                placeholder="-XX:+UseG1GC -Dsun.rmi.dgc.server.gcInterval=2147483646"
              />
            </div>

            <div className="settings-foot-row">
              <span className="faint" style={{ fontSize: 9.5 }}>
                <Clock style={{ width: 11, height: 11, verticalAlign: -1 }} />{' '}
                {formatPlaytime(instance.playTimeMs)}
              </span>
              <button className="btn btn-primary" onClick={save} disabled={saving}>
                {saving ? <LoadingIcon /> : <Save />} Save changes
              </button>
            </div>

            <div className="detail-danger">
              <div>
                <p>
                  Deleting moves this instance and its worlds to the system trash.{' '}
                  <span style={{ color: 'var(--red)' }}>This cannot be undone from CCR.</span>
                </p>
              </div>
              {confirmDelete ? (
                <div className="confirm-inline">
                  <button className="btn btn-sm" onClick={() => setConfirmDelete(false)}>
                    Cancel
                  </button>
                  <button className="btn btn-sm btn-danger" onClick={remove}>
                    <Trash2 /> Delete
                  </button>
                </div>
              ) : (
                <button className="btn btn-sm btn-danger" onClick={() => setConfirmDelete(true)}>
                  <TriangleAlert /> Delete instance
                </button>
              )}
            </div>
          </div>
        )}

        {tab === 'mods' && (
          <div>
            <div className="detail-section-title">
              <h3>Installed mods · {installed.length}</h3>
              <button className="btn btn-sm btn-accent" onClick={manageMods}>
                <Blocks /> Browse mods
              </button>
            </div>
            {instance.loader === 'vanilla' ? (
              <div className="notice warn">
                <TriangleAlert />
                <span>
                  <strong>Vanilla cannot load mods.</strong> Create a Fabric, Forge, NeoForge or Quilt
                  instance, or duplicate this one with a modded loader.
                </span>
              </div>
            ) : installed.length === 0 ? (
              <div className="empty-state" style={{ padding: '36px 20px' }}>
                <div className="empty-art">
                  <Package />
                </div>
                <h3>No mods installed</h3>
                <p>Browse thousands of mods on Modrinth and CurseForge, or drop a .jar into your mods folder.</p>
                <button className="btn btn-primary btn-sm" onClick={manageMods}>
                  Browse mods
                </button>
              </div>
            ) : (
              <div className="installed-list">
                {installed.map((mod) => (
                  <div key={mod.id} className={`installed-item ${mod.enabled ? '' : 'is-disabled'}`}>
                    {mod.iconUrl ? (
                      <img className="mod-icon" src={mod.iconUrl} alt="" loading="lazy" />
                    ) : (
                      <div className="mod-icon-fallback">{mod.name.slice(0, 1).toUpperCase()}</div>
                    )}
                    <div className="installed-info">
                      <h4>
                        {mod.name}
                        <span className={`source-badge ${mod.source}`}>{mod.source}</span>
                      </h4>
                      <p>
                        {mod.fileName} {mod.versionNumber ? `· ${mod.versionNumber}` : ''}
                      </p>
                    </div>
                    <button
                      className={`switch ${mod.enabled ? 'on' : ''}`}
                      onClick={() => void toggleMod(instance.id, mod.id, !mod.enabled)}
                      aria-label={mod.enabled ? 'Disable mod' : 'Enable mod'}
                    />
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </Modal>
  )
}
