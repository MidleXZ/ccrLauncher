import { useEffect, useMemo, useState } from 'react'
import {
  AlertCircle,
  ArrowUpRight,
  CheckCircle2,
  Download,
  ExternalLink,
  Heart,
  Package,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Trash2,
  TriangleAlert
} from 'lucide-react'
import type { ContentType, ModProject } from '../../../shared/types'
import { useStore, useActiveInstance } from '../store'
import { coverFor } from '../lib/covers'
import { errorText, formatNumber, stripMarkdown, timeAgo } from '../lib/format'
import LoaderBadge from './LoaderBadge'
import Modal from './Modal'
import Select from './Select'
import LoadingIcon from './LoadingIcon'

const CONTENT_LABELS: Record<
  ContentType,
  { singular: string; cap: string; plural: string; requiresModded: boolean }
> = {
  mod: { singular: 'mod', cap: 'Mod', plural: 'mods', requiresModded: true },
  shader: { singular: 'shader', cap: 'Shader', plural: 'shaders', requiresModded: false },
  resourcepack: {
    singular: 'resource pack',
    cap: 'Resource pack',
    plural: 'resource packs',
    requiresModded: false
  },
  datapack: {
    singular: 'data pack',
    cap: 'Data pack',
    plural: 'data packs',
    requiresModded: false
  }
}

export default function ModDetailModal({
  source,
  id,
  contentType = 'mod'
}: {
  source: 'modrinth' | 'curseforge'
  id: string
  contentType?: ContentType
}): React.JSX.Element {
  const label = CONTENT_LABELS[contentType]
  const active = useActiveInstance()
  const close = useStore((state) => state.closeModDetail)
  const setPage = useStore((state) => state.setPage)
  const toast = useStore((state) => state.toast)
  const refreshInstalled = useStore((state) => state.refreshInstalled)
  const deleteMod = useStore((state) => state.deleteMod)
  const contentKey = active ? `${contentType}:${active.id}` : ''
  const installed =
    useStore((state) => (contentKey ? state.installedByContent[contentKey] : undefined)) ?? []

  const [project, setProject] = useState<ModProject | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [selectedVersion, setSelectedVersion] = useState('')
  const [installing, setInstalling] = useState(false)
  const [confirmUninstall, setConfirmUninstall] = useState(false)
  const [uninstalling, setUninstalling] = useState(false)

  useEffect(() => {
    if (!active) {
      setError(`Create an instance before installing ${label.plural}.`)
      setLoading(false)
      return
    }
    let alive = true
    setLoading(true)
    setError(null)
    setProject(null)
    void refreshInstalled(active.id, contentType)
    window.api
      .getModProject(source, id, active.gameVersion, active.loader, contentType)
      .then((data) => {
        if (!alive) return
        setProject(data)
        setSelectedVersion(data.versions[0]?.id ?? '')
      })
      .catch((err) => {
        if (alive) setError(errorText(err))
      })
      .finally(() => {
        if (alive) setLoading(false)
      })
    return () => {
      alive = false
    }
  }, [source, id, contentType, active?.id, active?.gameVersion, active?.loader, refreshInstalled, label.plural])

  const installedRecord = useMemo(() => {
    if (!project) return undefined
    return installed.find((mod) => mod.projectId === project.result.id && mod.source === source)
  }, [installed, project, source])

  const versionOptions = useMemo(() => {
    if (!project) return []
    return project.versions.slice(0, 40).map((version) => ({
      value: version.id,
      label: version.versionNumber,
      hint: version.releaseType === 'release' ? 'Release' : version.releaseType
    }))
  }, [project])

  const install = async (): Promise<void> => {
    if (!active || !project) return
    if (label.requiresModded && active.loader === 'vanilla') {
      toast('error', 'No mod loader', 'Vanilla instances cannot load mods. Create a modded instance first.')
      return
    }
    setInstalling(true)
    try {
      const result = await window.api.installMod(
        source,
        id,
        active.id,
        selectedVersion || undefined,
        contentType
      )
      const count = result.installed.length
      toast(
        'success',
        installedRecord ? `${label.cap} updated` : `${label.cap} installed`,
        count > 1
          ? `${project.result.name} and ${count - 1} required dependenc${count === 2 ? 'y' : 'ies'} added to ${active.name}.`
          : `${project.result.name} is ready in ${active.name}.`
      )
      await refreshInstalled(active.id, contentType)
    } catch (err) {
      toast('error', 'Install failed', errorText(err))
    } finally {
      setInstalling(false)
    }
  }

  const uninstall = async (): Promise<void> => {
    if (!active || !installedRecord) return
    setUninstalling(true)
    await deleteMod(active.id, installedRecord.id, contentType)
    await refreshInstalled(active.id, contentType)
    setUninstalling(false)
    setConfirmUninstall(false)
  }

  const openSettings = (): void => {
    close()
    setPage('settings')
  }

  if (loading) {
    return (
      <Modal hideHead size="wide" onClose={close}>
        <div style={{ padding: 24 }}>
          <div style={{ display: 'flex', gap: 16, alignItems: 'center' }}>
            <div className="skeleton" style={{ width: 78, height: 78, borderRadius: 18 }} />
            <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 9 }}>
              <div className="skeleton" style={{ width: '42%', height: 22 }} />
              <div className="skeleton" style={{ width: '68%', height: 11 }} />
              <div className="skeleton" style={{ width: '28%', height: 11 }} />
            </div>
          </div>
          <div className="skeleton" style={{ height: 13, marginTop: 28, width: '92%' }} />
          <div className="skeleton" style={{ height: 13, marginTop: 9, width: '86%' }} />
          <div className="skeleton" style={{ height: 13, marginTop: 9, width: '74%' }} />
          <p className="faint" style={{ fontSize: 10, marginTop: 26, display: 'flex', gap: 7 }}>
            <LoadingIcon size={13} /> Fetching project details from{' '}
            {source === 'modrinth' ? 'Modrinth' : 'CurseForge'}…
          </p>
        </div>
      </Modal>
    )
  }

  if (error || !project || !active) {
    return (
      <Modal
        title="Project unavailable"
        subtitle={source === 'modrinth' ? 'Modrinth' : 'CurseForge'}
        onClose={close}
      >
        <div className="modal-body">
          <div className="notice error" style={{ marginBottom: 14 }}>
            <AlertCircle />
            <span>{error ?? 'This project could not be loaded.'}</span>
          </div>
          {source === 'curseforge' && (
            <div className="notice">
              <Sparkles />
              <span>
                CurseForge browsing needs a free API key. You can create one in the CurseForge console
                and paste it into Settings → Integrations.
              </span>
            </div>
          )}
          <div className="button-row" style={{ marginTop: 16 }}>
            <button className="btn btn-accent" onClick={openSettings}>
              Open settings
            </button>
            <button className="btn" onClick={close}>
              Close
            </button>
          </div>
        </div>
      </Modal>
    )
  }

  const mod = project.result
  const description = stripMarkdown(project.body || project.description, 2600)
  const selected = project.versions.find((version) => version.id === selectedVersion)
  const blockedByVanilla = label.requiresModded && active.loader === 'vanilla'
  const instanceCover = coverFor(active.gameVersion)

  return (
    <Modal hideHead size="xwide" onClose={close}>
      <div className="mod-detail-hero">
        <div
          className="mod-hero-bg"
          style={mod.iconUrl ? { backgroundImage: `url(${mod.iconUrl})` } : undefined}
        />
        {mod.iconUrl ? (
          <img className="mod-big-icon" src={mod.iconUrl} alt="" />
        ) : (
          <div className="mod-big-icon mod-icon-fallback">{mod.name.slice(0, 1).toUpperCase()}</div>
        )}
        <div className="mod-head-copy">
          <div className="mod-head-tags">
            <span className={`source-badge ${source}`}>
              {source === 'modrinth' ? 'Modrinth' : 'CurseForge'}
            </span>
            {mod.categories.slice(0, 3).map((category) => (
              <span key={category} className="tag-mini">
                {category}
              </span>
            ))}
          </div>
          <h2>{mod.name}</h2>
          <div className="mod-author">by {mod.author}</div>
          <div className="mod-head-stats">
            <span>
              <Download /> {formatNumber(mod.downloads)} downloads
            </span>
            {mod.follows > 0 && (
              <span>
                <Heart /> {formatNumber(mod.follows)} followers
              </span>
            )}
            {mod.updatedAt && <span>Updated {timeAgo(mod.updatedAt)}</span>}
          </div>
        </div>
        <div className="mod-head-actions" style={{ paddingRight: 30 }}>
          <button
            className="btn btn-icon"
            onClick={() => window.api.openExternal(mod.projectUrl)}
            data-tip="Open project page"
            aria-label="Open project page"
          >
            <ExternalLink />
          </button>
        </div>
      </div>

      <div className="modal-body">
        <div className="mod-detail-layout">
          <div>
            <div className="detail-section-title">
              <h3>About this {label.singular}</h3>
              <span className="faint" style={{ fontSize: 9.5 }}>
                {project.versions.length > 0
                  ? `${project.versions.length} compatible file${project.versions.length === 1 ? '' : 's'}`
                  : `Minecraft ${active.gameVersion}`}
              </span>
            </div>
            <div className="mod-detail-desc">{description || mod.summary}</div>

            {project.gallery.length > 0 && (
              <div className="mod-gallery">
                {project.gallery.slice(0, 4).map((image) => (
                  <img
                    key={image}
                    src={image}
                    alt=""
                    loading="lazy"
                    onClick={() => window.api.openExternal(image)}
                  />
                ))}
              </div>
            )}

            {project.versions.length > 1 && (
              <div style={{ marginTop: 20 }}>
                <div className="detail-section-title">
                  <h3>Compatible versions</h3>
                  <span className="faint" style={{ fontSize: 9 }}>
                    {project.versions.length} files
                  </span>
                </div>
                <div className="version-list">
                  {project.versions.slice(0, 6).map((version) => (
                    <button
                      key={version.id}
                      className={`version-row ${selectedVersion === version.id ? 'selected' : ''}`}
                      onClick={() => setSelectedVersion(version.id)}
                    >
                      <span className={`vtag ${version.releaseType}`}>{version.releaseType}</span>
                      <span className="vlabel">{version.versionNumber}</span>
                      <span className="faint" style={{ fontSize: 9 }}>
                        {version.publishedAt ? timeAgo(version.publishedAt) : ''}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 11 }}>
            <div className="mod-side-box">
              <h4>Install to instance</h4>
              <div className="rail-cover" style={{ height: 70, marginBottom: 2 }}>
                {instanceCover && <img src={instanceCover} alt="" />}
                <div
                  style={{
                    position: 'absolute',
                    left: 10,
                    right: 10,
                    bottom: 8,
                    zIndex: 2,
                    display: 'flex',
                    alignItems: 'flex-end',
                    justifyContent: 'space-between',
                    gap: 8
                  }}
                >
                  <div>
                    <strong style={{ fontSize: 12 }}>{active.name}</strong>
                    <div className="faint" style={{ fontSize: 9, marginTop: 2 }}>
                      Minecraft {active.gameVersion}
                    </div>
                  </div>
                  <LoaderBadge loader={active.loader} />
                </div>
              </div>

              {blockedByVanilla ? (
                <div className="notice warn" style={{ fontSize: 10, padding: 9 }}>
                  <TriangleAlert />
                  <span>Vanilla can't load mods. Create a modded instance first.</span>
                </div>
              ) : (
                <>
                  <div className="field">
                    <label className="field-label">Version</label>
                    <Select
                      value={selectedVersion}
                      options={versionOptions}
                      onChange={setSelectedVersion}
                      searchable={versionOptions.length > 10}
                      placeholder="Latest compatible"
                    />
                  </div>
                  {installedRecord && (
                    <div className="notice" style={{ padding: 9, fontSize: 10 }}>
                      <CheckCircle2 />
                      <span>
                        Installed: {installedRecord.versionNumber ?? installedRecord.fileName}
                      </span>
                    </div>
                  )}
                  <button
                    className="btn btn-primary"
                    style={{ width: '100%' }}
                    onClick={install}
                    disabled={installing || uninstalling}
                  >
                    {installing ? (
                      <LoadingIcon />
                    ) : installedRecord ? (
                      <RefreshCw />
                    ) : (
                      <Download />
                    )}
                    {installing
                      ? 'Installing…'
                      : installedRecord
                        ? 'Reinstall'
                        : `Install ${label.singular}`}
                  </button>
                  {installedRecord && (
                    confirmUninstall ? (
                      <div className="confirm-inline" style={{ justifyContent: 'stretch' }}>
                        <button
                          className="btn btn-sm"
                          style={{ flex: 1 }}
                          onClick={() => setConfirmUninstall(false)}
                          disabled={uninstalling}
                        >
                          Cancel
                        </button>
                        <button
                          className="btn btn-sm btn-danger"
                          style={{ flex: 1 }}
                          onClick={() => void uninstall()}
                          disabled={uninstalling}
                        >
                          {uninstalling ? <LoadingIcon /> : <Trash2 />}
                          Confirm
                        </button>
                      </div>
                    ) : (
                      <button
                        className="btn btn-danger"
                        style={{ width: '100%' }}
                        onClick={() => setConfirmUninstall(true)}
                        disabled={installing}
                      >
                        <Trash2 /> Uninstall {label.singular}
                      </button>
                    )
                  )}
                  <div className="faint" style={{ fontSize: 8.5, lineHeight: 1.5, textAlign: 'center' }}>
                    {contentType === 'mod'
                      ? 'Required dependencies install automatically.'
                      : `Installs directly into ${active.name}.`}
                  </div>
                </>
              )}
            </div>

            <div className="mod-side-box">
              <h4>Details</h4>
              <div className="mod-side-rows">
                <div className="mod-side-row">
                  <span>Source</span>
                  <strong style={{ textTransform: 'capitalize' }}>{source}</strong>
                </div>
                <div className="mod-side-row">
                  <span>Selected</span>
                  <strong>{selected?.versionNumber ?? 'Latest'}</strong>
                </div>
                <div className="mod-side-row">
                  <span>Game</span>
                  <strong>{active.gameVersion}</strong>
                </div>
                <div className="mod-side-row">
                  <span>Loader</span>
                  <strong>{active.loader === 'vanilla' ? 'Vanilla' : active.loader}</strong>
                </div>
                <div className="mod-side-row">
                  <span>File size</span>
                  <strong>{selected ? `${(selected.size / 1024 / 1024).toFixed(1)} MB` : '—'}</strong>
                </div>
              </div>
              <div className="button-row" style={{ marginTop: 3 }}>
                <button
                  className="btn btn-sm"
                  style={{ flex: 1 }}
                  onClick={() => window.api.openExternal(mod.projectUrl)}
                >
                  <ArrowUpRight /> Project page
                </button>
              </div>
            </div>

            <div className="tip-card">
              <div className="tip-icon">
                <ShieldCheck />
              </div>
              <h4>Safe by design</h4>
              <p>
                CCR downloads files directly from the official Modrinth and CurseForge APIs.{' '}
                {label.cap}s stay in the selected instance folder.
              </p>
            </div>
          </div>
        </div>
      </div>
    </Modal>
  )
}
