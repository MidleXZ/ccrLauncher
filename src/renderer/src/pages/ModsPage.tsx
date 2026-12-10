import { useEffect, useMemo, useState } from 'react'
import {
  AlertCircle,
  Blocks,
  CheckCircle2,
  Database,
  Download,
  DownloadCloud,
  ExternalLink,
  FolderPlus,
  Globe,
  KeyRound,
  Package,
  Palette,
  Play,
  Plus,
  RefreshCw,
  Search,
  SearchX,
  Settings,
  ShieldCheck,
  Sparkles,
  Trash2,
  TriangleAlert,
  UserRound
} from 'lucide-react'
import type { ContentType, Instance, InstalledMod, ModResult } from '../../../shared/types'
import { useActiveInstance, useStore } from '../store'
import {
  errorText,
  formatBytes,
  formatNumber,
  loaderLabel,
  plural,
  timeAgo
} from '../lib/format'
import { coverFor } from '../lib/covers'
import { playLaunchSound } from '../lib/sounds'
import LiquidSwitch from '../components/LiquidSwitch'
import LoaderBadge from '../components/LoaderBadge'
import Select from '../components/Select'
import LoadingIcon from '../components/LoadingIcon'

type Tab = 'browse' | 'installed'
type Source = 'modrinth' | 'curseforge'
type Sort = 'relevance' | 'downloads' | 'follows' | 'updated' | 'newest'

interface ContentMeta {
  title: string
  singular: string
  plural: string
  capSingular: string
  capPlural: string
  folderLabel: string
  ext: string
  requiresModded: boolean
  icon: React.ReactNode
  subtitle: (instance: Instance) => string
  tipTitle: string
  tipBody: (instance: Instance) => string
  categories: { value: string; label: string }[]
}

const CONTENT_META: Record<ContentType, ContentMeta> = {
  mod: {
    title: 'Mods',
    singular: 'mod',
    plural: 'mods',
    capSingular: 'Mod',
    capPlural: 'Mods',
    folderLabel: 'mods',
    ext: '.jar',
    requiresModded: true,
    icon: <Blocks />,
    subtitle: (active) =>
      `One-click installs from Modrinth and CurseForge, filtered for Minecraft ${active.gameVersion} and ${loaderLabel(active.loader)}.`,
    tipTitle: 'Built-in compatibility',
    tipBody: (active) =>
      `Results are filtered to Minecraft ${active.gameVersion} and ${loaderLabel(active.loader)}, so everything you see here can load in ${active.name}.`,
    categories: [
      { value: '', label: 'All' },
      { value: 'optimization', label: 'Performance' },
      { value: 'adventure', label: 'Adventure' },
      { value: 'decoration', label: 'Decoration' },
      { value: 'technology', label: 'Technology' },
      { value: 'magic', label: 'Magic' },
      { value: 'storage', label: 'Storage' },
      { value: 'worldgen', label: 'Worldgen' },
      { value: 'utility', label: 'Utility' },
      { value: 'library', label: 'Libraries' }
    ]
  },
  shader: {
    title: 'Shaders',
    singular: 'shader',
    plural: 'shaders',
    capSingular: 'Shader',
    capPlural: 'Shaders',
    folderLabel: 'shaders',
    ext: '.zip',
    requiresModded: false,
    icon: <Sparkles />,
    subtitle: (active) =>
      `Lighting, shadows and atmosphere packs from Modrinth and CurseForge for Minecraft ${active.gameVersion}.`,
    tipTitle: 'Using shaders in-game',
    tipBody: (active) =>
      `Shaders install into ${active.name}'s shaderpacks folder. Install Iris Shaders in the Mods tab to enable them in Video Settings.`,
    categories: [
      { value: '', label: 'All' },
      { value: 'realistic', label: 'Realistic' },
      { value: 'semi-realistic', label: 'Semi-Realistic' },
      { value: 'vanilla-like', label: 'Vanilla-like' },
      { value: 'cartoon', label: 'Cartoon' },
      { value: 'fantasy', label: 'Fantasy' },
      { value: 'atmosphere', label: 'Atmosphere' },
      { value: 'colored-lighting', label: 'Colored Lighting' },
      { value: 'path-tracing', label: 'Path Tracing' },
      { value: 'shadows', label: 'Shadows' },
      { value: 'low', label: 'Lightweight' }
    ]
  },
  resourcepack: {
    title: 'Resource Packs',
    singular: 'resource pack',
    plural: 'resource packs',
    capSingular: 'Resource pack',
    capPlural: 'Resource packs',
    folderLabel: 'resource packs',
    ext: '.zip',
    requiresModded: false,
    icon: <Palette />,
    subtitle: (active) =>
      `Textures, models, GUI themes and sound packs from Modrinth and CurseForge for Minecraft ${active.gameVersion}.`,
    tipTitle: 'Ready for any instance',
    tipBody: (active) =>
      `Resource packs install directly into ${active.name}'s resourcepacks folder and work with both Vanilla and modded instances.`,
    categories: [
      { value: '', label: 'All' },
      { value: '16x', label: '16x' },
      { value: '32x', label: '32x' },
      { value: '64x', label: '64x' },
      { value: '128x', label: '128x+' },
      { value: 'vanilla-like', label: 'Vanilla-like' },
      { value: 'realistic', label: 'Realistic' },
      { value: 'simplistic', label: 'Simplistic' },
      { value: 'tweaks', label: 'Tweaks' },
      { value: 'gui', label: 'GUI' },
      { value: 'entities', label: 'Entities' },
      { value: 'combat', label: 'Combat' },
      { value: 'audio', label: 'Audio' }
    ]
  },
  datapack: {
    title: 'Data Packs',
    singular: 'data pack',
    plural: 'data packs',
    capSingular: 'Data pack',
    capPlural: 'Data packs',
    folderLabel: 'data packs',
    ext: '.zip',
    requiresModded: false,
    icon: <Database />,
    subtitle: (active) =>
      `World generation, custom recipes, structures and gameplay mechanics for Minecraft ${active.gameVersion}.`,
    tipTitle: 'Synced to your worlds',
    tipBody: (active) =>
      `Enabled data packs are stored in ${active.name}'s datapacks folder and automatically synced into your world saves.`,
    categories: [
      { value: '', label: 'All' },
      { value: 'worldgen', label: 'Worldgen' },
      { value: 'game-mechanics', label: 'Mechanics' },
      { value: 'adventure', label: 'Adventure' },
      { value: 'equipment', label: 'Equipment' },
      { value: 'mobs', label: 'Mobs' },
      { value: 'magic', label: 'Magic' },
      { value: 'technology', label: 'Technology' },
      { value: 'decoration', label: 'Decoration' },
      { value: 'utility', label: 'Utility' }
    ]
  }
}

export default function ModsPage({
  contentType = 'mod'
}: {
  contentType?: ContentType
}): React.JSX.Element {
  const meta = CONTENT_META[contentType]
  const active = useActiveInstance()
  const config = useStore((state) => state.config)
  const settings = useStore((state) => state.config?.settings)
  const launch = useStore((state) => state.launch)
  const launchingId = useStore((state) => state.launchingId)
  const contentKey = active ? `${contentType}:${active.id}` : ''
  const installed =
    useStore((state) => (contentKey ? state.installedByContent[contentKey] : undefined)) ?? []
  const installedLoaded = useStore((state) =>
    contentKey ? Boolean(state.installedByContentLoaded[contentKey]) : false
  )
  const refreshInstalled = useStore((state) => state.refreshInstalled)
  const toggleMod = useStore((state) => state.toggleMod)
  const deleteMod = useStore((state) => state.deleteMod)
  const importMods = useStore((state) => state.importMods)
  const selectInstance = useStore((state) => state.selectInstance)
  const launchInstance = useStore((state) => state.launchInstance)
  const openModDetail = useStore((state) => state.openModDetail)
  const openCreate = useStore((state) => state.openCreateInstance)
  const openDetail = useStore((state) => state.openInstanceDetail)
  const setPage = useStore((state) => state.setPage)
  const toast = useStore((state) => state.toast)

  const [tab, setTab] = useState<Tab>('browse')
  const [source, setSource] = useState<Source>('modrinth')
  const [query, setQuery] = useState('')
  const [debouncedQuery, setDebouncedQuery] = useState('')
  const [category, setCategory] = useState('')
  const [sort, setSort] = useState<Sort>('relevance')
  const [results, setResults] = useState<ModResult[]>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [installingId, setInstallingId] = useState<string | null>(null)
  const [installedQuery, setInstalledQuery] = useState('')
  const [deleteConfirm, setDeleteConfirm] = useState<string | null>(null)
  const [reloadKey, setReloadKey] = useState(0)

  const hasCfKey = !!settings?.curseforgeKey?.trim()
  const vanilla = active?.loader === 'vanilla'
  const blockedByVanilla = Boolean(vanilla && meta.requiresModded)

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedQuery(query.trim()), 350)
    return () => clearTimeout(timer)
  }, [query])

  useEffect(() => {
    if (active) void refreshInstalled(active.id, contentType)
  }, [active?.id, contentType, refreshInstalled])

  useEffect(() => {
    if (!active) return
    if (source === 'curseforge' && !hasCfKey) {
      setLoading(false)
      setResults([])
      setTotal(0)
      setError(null)
      return
    }
    let alive = true
    setLoading(true)
    setError(null)
    window.api
      .searchMods({
        source,
        contentType,
        query: debouncedQuery,
        gameVersion: active.gameVersion,
        loader: active.loader,
        offset: 0,
        limit: 20,
        category: source === 'modrinth' && category ? category : undefined,
        sort
      })
      .then((response) => {
        if (!alive) return
        setResults(response.results)
        setTotal(response.total)
      })
      .catch((err) => {
        if (alive) {
          setResults([])
          setTotal(0)
          setError(errorText(err))
        }
      })
      .finally(() => {
        if (alive) setLoading(false)
      })
    return () => {
      alive = false
    }
  }, [
    active?.id,
    active?.gameVersion,
    active?.loader,
    contentType,
    source,
    debouncedQuery,
    category,
    sort,
    hasCfKey,
    reloadKey
  ])

  const loadMore = async (): Promise<void> => {
    if (!active || loadingMore) return
    setLoadingMore(true)
    try {
      const response = await window.api.searchMods({
        source,
        contentType,
        query: debouncedQuery,
        gameVersion: active.gameVersion,
        loader: active.loader,
        offset: results.length,
        limit: 20,
        category: source === 'modrinth' && category ? category : undefined,
        sort
      })
      setResults((current) => [...current, ...response.results])
      setTotal(response.total)
    } catch (err) {
      toast('error', 'Could not load more', errorText(err))
    } finally {
      setLoadingMore(false)
    }
  }

  const install = async (mod: ModResult): Promise<void> => {
    if (!active) return
    if (blockedByVanilla) {
      toast('error', 'Vanilla cannot load mods', 'Create a Fabric, Forge, NeoForge or Quilt instance.')
      return
    }
    const key = `${source}:${mod.id}`
    setInstallingId(key)
    try {
      const response = await window.api.installMod(source, mod.id, active.id, undefined, contentType)
      toast(
        'success',
        `${meta.capSingular} installed`,
        response.installed.length > 1
          ? `${mod.name} and ${response.installed.length - 1} dependencies were added to ${active.name}.`
          : `${mod.name} was added to ${active.name}.`
      )
      await refreshInstalled(active.id, contentType)
    } catch (err) {
      toast('error', 'Install failed', errorText(err))
    } finally {
      setInstallingId(null)
    }
  }

  const installedKey = (mod: ModResult): boolean =>
    installed.some((item) => item.projectId === mod.id && item.source === source)

  const filteredInstalled = useMemo(() => {
    const q = installedQuery.trim().toLowerCase()
    return installed
      .filter(
        (mod) =>
          !q ||
          mod.name.toLowerCase().includes(q) ||
          mod.fileName.toLowerCase().includes(q) ||
          mod.source.includes(q)
      )
      .sort((a, b) => {
        if (a.enabled !== b.enabled) return a.enabled ? -1 : 1
        return a.name.localeCompare(b.name)
      })
  }, [installed, installedQuery])

  const enabledCount = installed.filter((mod) => mod.enabled).length
  const running = launch.status === 'running' && active && launch.instanceId === active.id
  const busy = launchingId === active?.id
  const cover = active ? coverFor(active.gameVersion) : null

  if (!active) {
    return (
      <div className="page">
        <div className="empty-state" style={{ marginTop: 60 }}>
          <div className="empty-art">{meta.icon}</div>
          <h3>Create an instance first</h3>
          <p>{meta.capPlural} install into an instance. Create one to start browsing.</p>
          <button className="btn btn-primary" onClick={openCreate}>
            <Plus /> New instance
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="page">
      <div className="mods-head">
        <div>
          <h2>{meta.title}</h2>
          <p>{meta.subtitle(active)}</p>
        </div>
        <Select
          className="mods-instance-select"
          value={active.id}
          options={(config?.instances ?? []).map((instance) => ({
            value: instance.id,
            label: instance.name,
            hint: instance.gameVersion
          }))}
          onChange={(id) => void selectInstance(id)}
          triggerClassName="instance-switcher"
          triggerContent={
            <>
              <div className="switch-thumb">
                {coverFor(active.gameVersion) ? (
                  <img src={coverFor(active.gameVersion) ?? ''} alt="" />
                ) : (
                  <div
                    className="cover-fallback"
                    style={{ '--instance-accent': active.accent } as React.CSSProperties}
                  />
                )}
              </div>
              <div className="switch-copy">
                <span className="eyebrow">Installing to</span>
                <strong>{active.name}</strong>
                <small>
                  {active.gameVersion} · {loaderLabel(active.loader)} ·{' '}
                  {plural(installed.length, meta.singular)}
                </small>
              </div>
            </>
          }
        />
      </div>

      {blockedByVanilla && (
        <div className="notice warn" style={{ marginBottom: 15 }}>
          <TriangleAlert />
          <span style={{ flex: 1 }}>
            <strong>This instance is Vanilla.</strong> You can browse mods, but installing requires a
            modded loader. Create a Fabric or Forge instance to use them.
          </span>
          <button className="btn btn-sm" onClick={openCreate}>
            <Plus /> New instance
          </button>
        </div>
      )}

      {contentType === 'shader' && vanilla && (
        <div className="notice" style={{ marginBottom: 15 }}>
          <Sparkles />
          <span style={{ flex: 1 }}>
            <strong>Tip for Shaders:</strong> You can install shader packs into any instance, but
            rendering shaders in-game requires a shader mod like Iris on Fabric or NeoForge.
          </span>
          <button className="btn btn-sm" onClick={openCreate}>
            <Plus /> New modded instance
          </button>
        </div>
      )}

      <div className="mods-tabs-row">
        <div className="tabs" style={{ flex: '0 0 auto', marginBottom: 0, borderBottom: 0 }}>
          <button className={`tab ${tab === 'browse' ? 'active' : ''}`} onClick={() => setTab('browse')}>
            <Globe /> Browse
          </button>
          <button
            className={`tab ${tab === 'installed' ? 'active' : ''}`}
            onClick={() => {
              setTab('installed')
              void refreshInstalled(active.id, contentType)
            }}
          >
            <Package /> Installed <span className="tab-count">{installed.length}</span>
          </button>
        </div>

        <div className="mods-toolbar-right">
          {tab === 'browse' && (
            <div className="segmented accent">
              <button
                className={source === 'modrinth' ? 'active' : ''}
                onClick={() => {
                  setSource('modrinth')
                  setCategory('')
                }}
              >
                Modrinth
              </button>
              <button
                className={source === 'curseforge' ? 'active' : ''}
                onClick={() => {
                  setSource('curseforge')
                  setCategory('')
                }}
              >
                CurseForge
                {!hasCfKey && <KeyRound style={{ width: 10, height: 10, opacity: 0.5 }} />}
              </button>
            </div>
          )}
          <button
            className="icon-btn"
            onClick={() => setReloadKey((value) => value + 1)}
            data-tip="Refresh"
            aria-label={`Refresh ${meta.plural}`}
          >
            <RefreshCw className={loading ? 'spin' : undefined} />
          </button>
        </div>
      </div>

      <div className="mods-layout">
        <div className="mods-main">
          {tab === 'browse' && (
            <>
              <div className="browse-panel panel">
                <div className="browse-search-row">
                  <div className="input-with-icon">
                    <Search />
                    <input
                      className="input"
                      value={query}
                      onChange={(event) => setQuery(event.target.value)}
                      placeholder={`Search ${source === 'modrinth' ? 'Modrinth' : 'CurseForge'} ${meta.plural} for ${active.gameVersion}…`}
                    />
                  </div>
                  <Select
                    className="mods-sort"
                    value={sort}
                    onChange={(value) => setSort(value as Sort)}
                    options={[
                      { value: 'relevance', label: 'Relevance' },
                      { value: 'downloads', label: 'Downloads' },
                      { value: 'follows', label: 'Followers' },
                      { value: 'updated', label: 'Updated' },
                      { value: 'newest', label: 'Newest' }
                    ]}
                  />
                  <button
                    className="btn"
                    onClick={() => setReloadKey((value) => value + 1)}
                    aria-label="Refresh"
                  >
                    <RefreshCw className={loading ? 'spin' : undefined} />
                  </button>
                </div>
                {source === 'modrinth' && (
                  <div className="category-row">
                    {meta.categories.map((item) => (
                      <button
                        key={item.value || 'all'}
                        className={`category-chip ${category === item.value ? 'active' : ''}`}
                        onClick={() => setCategory(item.value)}
                      >
                        {item.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {source === 'curseforge' && !hasCfKey ? (
                <div className="curseforge-connect">
                  <div className="cf-mark">
                    <KeyRound />
                  </div>
                  <h3>Connect CurseForge</h3>
                  <p>
                    CurseForge requires a free API key for third-party launchers. Create one in the
                    CurseForge console, then paste it into Settings → Integrations. Modrinth works out
                    of the box.
                  </p>
                  <div className="button-row">
                    <button className="btn btn-accent" onClick={() => setPage('settings')}>
                      <Settings /> Add API key
                    </button>
                    <button
                      className="btn"
                      onClick={() => window.api.openExternal('https://console.curseforge.com/')}
                    >
                      <ExternalLink /> CurseForge console
                    </button>
                    <button className="btn btn-ghost" onClick={() => setSource('modrinth')}>
                      Browse Modrinth instead
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  <div className="mods-toolbar-line">
                    <span className="result-summary">
                      {loading ? (
                        'Searching…'
                      ) : (
                        <>
                          Showing <strong>{results.length}</strong> of{' '}
                          <strong>{formatNumber(total)}</strong> {meta.plural} for{' '}
                          <strong>
                            {active.gameVersion}
                            {meta.requiresModded ? ` · ${loaderLabel(active.loader)}` : ''}
                          </strong>
                        </>
                      )}
                    </span>
                    <span className="faint" style={{ fontSize: 9.5 }}>
                      {source === 'modrinth' ? 'Modrinth API' : 'CurseForge API'}
                    </span>
                  </div>

                  {error && (
                    <div className="notice error">
                      <AlertCircle />
                      <span style={{ flex: 1 }}>{error}</span>
                      <button className="btn btn-sm" onClick={() => setPage('settings')}>
                        Settings
                      </button>
                    </div>
                  )}

                  <div className="mod-results">
                    {loading
                      ? Array.from({ length: 6 }).map((_, index) => (
                          <div key={index} className="mod-result">
                            <div className="skeleton" style={{ width: 54, height: 54, borderRadius: 13 }} />
                            <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 8 }}>
                              <div className="skeleton" style={{ width: '45%', height: 12 }} />
                              <div className="skeleton" style={{ width: '88%', height: 9 }} />
                              <div className="skeleton" style={{ width: '62%', height: 9 }} />
                            </div>
                          </div>
                        ))
                      : results.map((mod) => {
                          const isInstalled = installedKey(mod)
                          const key = `${source}:${mod.id}`
                          const tags = [...mod.loaders, ...mod.categories]
                            .filter(
                              (tag, index, all) =>
                                all.findIndex((entry) => entry.toLowerCase() === tag.toLowerCase()) ===
                                index
                            )
                            .slice(0, 4)
                          return (
                            <article
                              key={mod.id}
                              className="mod-result"
                              onClick={() => openModDetail(source, mod.id, contentType)}
                              role="button"
                              tabIndex={0}
                              onKeyDown={(event) => {
                                if (event.key === 'Enter') openModDetail(source, mod.id, contentType)
                              }}
                            >
                              {mod.iconUrl ? (
                                <img className="mod-icon" src={mod.iconUrl} alt="" loading="lazy" />
                              ) : (
                                <div className="mod-icon mod-icon-fallback">
                                  {mod.name.slice(0, 1).toUpperCase()}
                                </div>
                              )}
                              <div className="mod-result-body">
                                <div className="mod-result-title">
                                  <h4>{mod.name}</h4>
                                </div>
                                <div className="mod-result-desc">{mod.summary}</div>
                                <div className="mod-result-tags">
                                  {tags.map((tag) => (
                                    <span key={tag} className="tag-mini">
                                      {tag}
                                    </span>
                                  ))}
                                </div>
                                <div className="mod-result-foot">
                                  <span>
                                    <Download /> {formatNumber(mod.downloads)}
                                  </span>
                                  <span>
                                    <UserRound /> {mod.author}
                                  </span>
                                  {mod.updatedAt && <span>Updated {timeAgo(mod.updatedAt)}</span>}
                                </div>
                              </div>
                              <div className="mod-install">
                                {isInstalled ? (
                                  <span className="mod-installed-mark">
                                    <CheckCircle2 /> Installed
                                  </span>
                                ) : (
                                  <button
                                    className="btn btn-sm btn-accent"
                                    disabled={installingId === key || blockedByVanilla}
                                    onClick={(event) => {
                                      event.stopPropagation()
                                      void install(mod)
                                    }}
                                    title={
                                      blockedByVanilla
                                        ? 'Create a modded instance first'
                                        : 'Install latest version'
                                    }
                                  >
                                    {installingId === key ? (
                                      <LoadingIcon />
                                    ) : (
                                      <DownloadCloud />
                                    )}
                                    Install
                                  </button>
                                )}
                              </div>
                            </article>
                          )
                        })}
                  </div>

                  {!loading && !error && results.length === 0 && (
                    <div className="empty-state" style={{ marginTop: 2 }}>
                      <div className="empty-art">
                        <SearchX />
                      </div>
                      <h3>No {meta.plural} found</h3>
                      <p>
                        Nothing matched “{debouncedQuery}” for Minecraft {active.gameVersion}
                        {meta.requiresModded ? ` on ${active.loader}` : ''}. Try a shorter search or
                        another category.
                      </p>
                      <button className="btn" onClick={() => setQuery('')}>
                        Clear search
                      </button>
                    </div>
                  )}

                  {!loading && results.length > 0 && results.length < total && (
                    <div className="mod-load-more">
                      <button className="btn" onClick={loadMore} disabled={loadingMore}>
                        {loadingMore ? <LoadingIcon /> : <Plus />}
                        Load more
                      </button>
                    </div>
                  )}
                </>
              )}
            </>
          )}

          {tab === 'installed' && (
            <>
              <div className="installed-toolbar">
                <div className="installed-summary">
                  <strong style={{ color: 'var(--text)' }}>
                    {plural(installed.length, meta.singular)}
                  </strong>
                  <span className="dot" />
                  <span>{enabledCount} enabled</span>
                  <span className="dot" />
                  <span>{formatBytes(installed.reduce((sum, mod) => sum + mod.size, 0))}</span>
                </div>
                <div className="button-row">
                  <div className="search-inline">
                    <div className="input-with-icon">
                      <Search />
                      <input
                        className="input"
                        value={installedQuery}
                        onChange={(event) => setInstalledQuery(event.target.value)}
                        placeholder="Filter installed…"
                      />
                    </div>
                  </div>
                  <button
                    className="btn btn-sm"
                    onClick={() => void importMods(active.id, contentType)}
                    disabled={blockedByVanilla}
                  >
                    <FolderPlus /> Add from file
                  </button>
                  <button
                    className="btn btn-sm"
                    onClick={() => window.api.openModsFolder(active.id, contentType)}
                  >
                    <ExternalLink /> Open folder
                  </button>
                </div>
              </div>

              {!installedLoaded ? (
                <div className="installed-list">
                  {Array.from({ length: 5 }).map((_, index) => (
                    <div key={index} className="installed-item">
                      <div className="skeleton" style={{ width: 40, height: 40, borderRadius: 11 }} />
                      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 7 }}>
                        <div className="skeleton" style={{ width: '35%', height: 10 }} />
                        <div className="skeleton" style={{ width: '55%', height: 8 }} />
                      </div>
                    </div>
                  ))}
                </div>
              ) : installed.length === 0 ? (
                <div className="empty-state">
                  <div className="empty-art">
                    <Package />
                  </div>
                  <h3>No {meta.plural} installed</h3>
                  <p>
                    Add {meta.plural} from Modrinth or CurseForge, or drop a {meta.ext} file into this
                    instance's {meta.folderLabel} folder.
                  </p>
                  <div className="button-row">
                    <button className="btn btn-primary" onClick={() => setTab('browse')}>
                      {meta.icon} Browse {meta.plural}
                    </button>
                    <button
                      className="btn"
                      onClick={() => void importMods(active.id, contentType)}
                      disabled={blockedByVanilla}
                    >
                      <FolderPlus /> Add from file
                    </button>
                  </div>
                </div>
              ) : filteredInstalled.length === 0 ? (
                <div className="empty-state">
                  <div className="empty-art">
                    <SearchX />
                  </div>
                  <h3>No matches</h3>
                  <p>No installed {meta.singular} matches “{installedQuery}”.</p>
                  <button className="btn" onClick={() => setInstalledQuery('')}>
                    Clear filter
                  </button>
                </div>
              ) : (
                <div className="installed-list">
                  {filteredInstalled.map((mod) => (
                    <InstalledRow
                      key={mod.id}
                      mod={mod}
                      singular={meta.singular}
                      confirmDelete={deleteConfirm === mod.id}
                      onConfirmDelete={() => setDeleteConfirm(mod.id)}
                      onCancelDelete={() => setDeleteConfirm(null)}
                      onToggle={() => void toggleMod(active.id, mod.id, !mod.enabled, contentType)}
                      onDelete={async () => {
                        setDeleteConfirm(null)
                        await deleteMod(active.id, mod.id, contentType)
                      }}
                      onOpenLink={
                        mod.projectUrl ? () => window.api.openExternal(mod.projectUrl!) : undefined
                      }
                    />
                  ))}
                </div>
              )}
            </>
          )}
        </div>

        <aside className="mods-rail">
          <div className="rail-card">
            <div className="rail-title">
              <h4>Active instance</h4>
              <button className="text-link" onClick={() => openDetail(active.id)}>
                Manage
              </button>
            </div>
            <div className="rail-cover">
              {cover ? (
                <img src={cover} alt="" />
              ) : (
                <div className="cover-fallback" style={{ '--instance-accent': active.accent } as React.CSSProperties} />
              )}
              <div className="rail-cover-text">
                <strong>{active.name}</strong>
                <span style={{ fontSize: 9, color: 'var(--text-dim)' }}>
                  {plural(installed.length, meta.singular)}
                </span>
              </div>
            </div>
            <div className="rail-meta">
              <LoaderBadge loader={active.loader} />
              <span className="version-tag">{active.gameVersion}</span>
            </div>
            <div className="rail-actions">
              <button
                className="btn"
                onClick={() => {
                  if (!running) playLaunchSound()
                  void launchInstance(active.id)
                }}
                disabled={busy}
                data-sound={running ? undefined : 'launch'}
              >
                {busy ? <LoadingIcon /> : running ? <CheckCircle2 /> : <Play />}
                {running ? 'Game is running' : busy ? 'Starting…' : 'Play instance'}
              </button>
              <button className="btn" onClick={() => openDetail(active.id)}>
                <Settings /> Instance settings
              </button>
              <button
                className="btn"
                onClick={() => window.api.openModsFolder(active.id, contentType)}
              >
                <ExternalLink /> Open {meta.folderLabel} folder
              </button>
            </div>
          </div>

          <div className="rail-card">
            <div className="rail-title">
              <h4>{meta.capSingular} sources</h4>
              <span className="faint" style={{ fontSize: 8.5 }}>
                AUTO
              </span>
            </div>
            <div className="source-status">
              <div className="source-logo modrinth">M</div>
              <div className="source-copy">
                <strong>Modrinth</strong>
                <small>Open API · always available</small>
              </div>
              <span className="status-ok">Ready</span>
            </div>
            <div className="source-status">
              <div className="source-logo curseforge">C</div>
              <div className="source-copy">
                <strong>CurseForge</strong>
                <small>{hasCfKey ? 'API key configured' : 'Needs a free API key'}</small>
              </div>
              {hasCfKey ? (
                <span className="status-ok">Ready</span>
              ) : (
                <button className="status-off" onClick={() => setPage('settings')} style={{ cursor: 'pointer' }}>
                  Connect
                </button>
              )}
            </div>
          </div>

          <div className="tip-card">
            <div className="tip-icon">
              <ShieldCheck />
            </div>
            <h4>{meta.tipTitle}</h4>
            <p>{meta.tipBody(active)}</p>
          </div>
        </aside>
      </div>
    </div>
  )
}

function InstalledRow({
  mod,
  singular,
  confirmDelete,
  onConfirmDelete,
  onCancelDelete,
  onToggle,
  onDelete,
  onOpenLink
}: {
  mod: InstalledMod
  singular: string
  confirmDelete: boolean
  onConfirmDelete: () => void
  onCancelDelete: () => void
  onToggle: () => void
  onDelete: () => void
  onOpenLink?: () => void
}): React.JSX.Element {
  return (
    <div className={`installed-item ${mod.enabled ? '' : 'is-disabled'}`}>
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
        <p title={mod.fileName}>
          {mod.fileName}
          {mod.versionNumber ? ` · ${mod.versionNumber}` : ''}
        </p>
      </div>
      <div className="installed-extra">
        <span>{formatBytes(mod.size)}</span>
        <span>{mod.enabled ? 'Enabled' : 'Disabled'}</span>
      </div>
      <div className="installed-actions">
        {onOpenLink && (
          <button className="icon-btn" onClick={onOpenLink} aria-label="Open project page" data-tip="Project page">
            <ExternalLink />
          </button>
        )}
        <LiquidSwitch
          checked={mod.enabled}
          onChange={onToggle}
          ariaLabel={mod.enabled ? `Disable ${singular}` : `Enable ${singular}`}
          size="sm"
        />
        {confirmDelete ? (
          <div className="confirm-inline">
            <button className="btn btn-sm" onClick={onCancelDelete}>
              Cancel
            </button>
            <button className="btn btn-sm btn-danger" onClick={onDelete}>
              Uninstall
            </button>
          </div>
        ) : (
          <button
            className="btn btn-sm btn-ghost installed-uninstall"
            onClick={onConfirmDelete}
            aria-label={`Uninstall ${singular}`}
            title={`Uninstall ${singular}`}
          >
            <Trash2 /> Uninstall
          </button>
        )}
      </div>
    </div>
  )
}
