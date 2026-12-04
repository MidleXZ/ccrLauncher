import { useEffect, useMemo, useState } from 'react'
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Cpu,
  Eye,
  EyeOff,
  ExternalLink,
  FolderOpen,
  Info,
  KeyRound,
  LogOut,
  MemoryStick,
  Palette,
  RefreshCw,
  Save,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Terminal,
  UserRound
} from 'lucide-react'
import type { AccentName, JavaInfo } from '../../../shared/types'
import { useStore } from '../store'
import { errorText } from '../lib/format'
import MinecraftAvatar from '../components/MinecraftAvatar'
import MicrosoftSignIn from '../components/MicrosoftSignIn'
import LoadingIcon from '../components/LoadingIcon'

const ACCENTS: { value: AccentName; label: string; color: string }[] = [
  { value: 'violet', label: 'Violet', color: '#a78bfa' },
  { value: 'emerald', label: 'Emerald', color: '#4ade80' },
  { value: 'cyan', label: 'Cyan', color: '#22d3ee' },
  { value: 'amber', label: 'Amber', color: '#fbbf24' },
  { value: 'rose', label: 'Rose', color: '#fb7185' }
]

const MEMORY_MIN = 512
const MEMORY_MAX = 32768
const MEMORY_STEP = 256

function gb(mb: number): string {
  return (mb / 1024).toFixed(mb % 1024 === 0 ? 0 : 1)
}

function sliderProgress(value: number, min: number, max: number): string {
  return `${Math.min(100, Math.max(0, ((value - min) / (max - min)) * 100))}%`
}

interface AboutInfo {
  version: string
  electron: string
  platform: string
  dataDir: string
}

export default function SettingsPage(): React.JSX.Element {
  const config = useStore((state) => state.config)
  const paths = useStore((state) => state.paths)
  const java = useStore((state) => state.java)
  const appVersion = useStore((state) => state.appVersion)
  const platform = useStore((state) => state.platform)
  const updateSettings = useStore((state) => state.updateSettings)
  const toast = useStore((state) => state.toast)

  const settings = config?.settings

  const signOutMicrosoft = useStore((state) => state.signOutMicrosoft)
  const onlineAvailable = useStore((state) => state.onlineAvailable)
  const online = config?.profile.mode === 'online'
  const [signingIn, setSigningIn] = useState(false)

  const [username, setUsername] = useState(config?.profile.username ?? '')
  useEffect(() => {
    setUsername(config?.profile.username ?? 'Player')
  }, [config?.profile.username])
  const [javaPath, setJavaPath] = useState(settings?.javaPath ?? '')
  const [javaInfo, setJavaInfo] = useState<JavaInfo | null>(java)
  const [detectingJava, setDetectingJava] = useState(false)
  const [minMb, setMinMb] = useState(settings?.memoryMinMb ?? 1024)
  const [maxMb, setMaxMb] = useState(settings?.memoryMaxMb ?? 4096)
  const [jvmArgs, setJvmArgs] = useState(settings?.jvmArgs ?? '')
  const [wrapperCommand, setWrapperCommand] = useState(settings?.wrapperCommand ?? '')
  const [cfKey, setCfKey] = useState(settings?.curseforgeKey ?? '')
  const [showKey, setShowKey] = useState(false)
  const [testingKey, setTestingKey] = useState(false)
  const [keyNotice, setKeyNotice] = useState<{ tone: 'ok' | 'error'; message: string } | null>(null)
  const [about, setAbout] = useState<AboutInfo | null>(null)

  useEffect(() => {
    setJavaInfo(java)
  }, [java])

  useEffect(() => {
    if (settings?.javaPath !== undefined) setJavaPath(settings.javaPath)
  }, [settings?.javaPath])

  useEffect(() => {
    if (settings?.memoryMinMb !== undefined) setMinMb(settings.memoryMinMb)
    if (settings?.memoryMaxMb !== undefined) setMaxMb(settings.memoryMaxMb)
  }, [settings?.memoryMinMb, settings?.memoryMaxMb])

  useEffect(() => {
    if (settings?.jvmArgs !== undefined) setJvmArgs(settings.jvmArgs)
    if (settings?.wrapperCommand !== undefined) setWrapperCommand(settings.wrapperCommand)
  }, [settings?.jvmArgs, settings?.wrapperCommand])

  useEffect(() => {
    if (settings?.curseforgeKey !== undefined) setCfKey(settings.curseforgeKey)
  }, [settings?.curseforgeKey])

  useEffect(() => {
    let alive = true
    window.api
      .appInfo()
      .then((info) => {
        if (alive) setAbout(info)
      })
      .catch(() => undefined)
    return () => {
      alive = false
    }
  }, [])

  const connected = !!settings?.curseforgeKey?.trim()
  const accent = settings?.accent ?? 'violet'
  const accentLabel = ACCENTS.find((item) => item.value === accent)?.label ?? 'Violet'
  const launchOptionsDirty =
    jvmArgs !== (settings?.jvmArgs ?? '') || wrapperCommand !== (settings?.wrapperCommand ?? '')

  const memoryWarning = useMemo(() => {
    if (maxMb <= minMb) return 'Maximum memory must be larger than the minimum.'
    if (maxMb > 16384) return 'Very high memory can make Java slow to start and hurt the system.'
    return null
  }, [minMb, maxMb])

  const saveUsername = async (): Promise<void> => {
    const trimmed = username.trim().slice(0, 16)
    if (!trimmed) {
      setUsername(config?.profile.username ?? 'Player')
      return
    }
    if (trimmed === config?.profile.username) return
    const data = await updateSettings({ username: trimmed })
    if (data) toast('success', 'Profile updated', `Playing as ${trimmed}.`)
  }

  const detect = async (): Promise<void> => {
    setDetectingJava(true)
    try {
      const result = await window.api.detectJava(javaPath.trim() || undefined)
      setJavaInfo(result)
      if (result.found) {
        setJavaPath(result.path)
        const data = await updateSettings({ javaPath: result.path })
        if (data) {
          const label = [result.vendor, result.version].filter(Boolean).join(' ')
          toast('success', 'Java detected', label || result.path)
        }
      } else {
        toast(
          'error',
          'Java not found',
          result.path
            ? `No runnable Java was found at ${result.path}.`
            : 'Install Java 21 (or newer) and try again.'
        )
      }
    } catch (error) {
      toast('error', 'Could not check Java', errorText(error))
    } finally {
      setDetectingJava(false)
    }
  }

  const useAutomaticJava = async (): Promise<void> => {
    setJavaPath('')
    const data = await updateSettings({ javaPath: '' })
    if (data) toast('info', 'Java set to automatic', 'The launcher will detect a compatible runtime.')
  }

  const commitMemory = async (nextMin = minMb, nextMax = maxMb): Promise<void> => {
    const low = Math.max(MEMORY_MIN, Math.min(nextMin, nextMax - MEMORY_STEP))
    const high = Math.max(MEMORY_MIN + MEMORY_STEP, Math.min(nextMax, MEMORY_MAX))
    setMinMb(low)
    setMaxMb(high)
    await updateSettings({ memoryMinMb: low, memoryMaxMb: high })
  }

  const saveLaunchOptions = async (): Promise<void> => {
    const data = await updateSettings({ jvmArgs, wrapperCommand })
    if (data) toast('success', 'Launch options saved', 'These apply to every instance.')
  }

  const chooseRoot = async (): Promise<void> => {
    const dir = await window.api.pickDirectory()
    if (!dir || dir === settings?.gameRoot) return
    const data = await updateSettings({ gameRoot: dir })
    if (data) toast('success', 'Game directory updated', dir)
  }

  const chooseAccent = async (value: AccentName): Promise<void> => {
    document.documentElement.dataset.accent = value
    await updateSettings({ accent: value })
  }

  const saveKey = async (): Promise<void> => {
    const key = cfKey.trim()
    if (!key) return
    setTestingKey(true)
    setKeyNotice(null)
    try {
      const result = await window.api.testCurseforgeKey(key)
      if (!result.ok) {
        setKeyNotice({ tone: 'error', message: result.message })
        toast('error', 'CurseForge rejected the key', result.message)
        return
      }
      const data = await updateSettings({ curseforgeKey: key })
      if (data) {
        setKeyNotice({ tone: 'ok', message: result.message })
        toast('success', 'CurseForge connected', 'Search and install mods from both libraries.')
      }
    } catch (error) {
      const message = errorText(error)
      setKeyNotice({ tone: 'error', message })
      toast('error', 'Could not verify the key', message)
    } finally {
      setTestingKey(false)
    }
  }

  const disconnectKey = async (): Promise<void> => {
    const data = await updateSettings({ curseforgeKey: '' })
    if (data) {
      setCfKey('')
      setKeyNotice(null)
      toast('info', 'CurseForge disconnected', 'Modrinth stays available without a key.')
    }
  }

  const toggleSetting = async (
    key: 'showSnapshots' | 'closeLauncherOnPlay',
    value: boolean
  ): Promise<void> => {
    const data = await updateSettings({ [key]: value })
    if (data) {
      toast(
        'success',
        key === 'showSnapshots'
          ? value
            ? 'Snapshots visible'
            : 'Snapshots hidden'
          : value
            ? 'Will close on play'
            : 'Will stay open on play'
      )
    }
  }

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h2>Settings</h2>
          <p>
            Tune the launcher to your machine. Everything here is stored locally. Offline play never
            needs an account.
          </p>
        </div>
        <div className="page-head-actions">
          <span className="chip chip-green">
            <CheckCircle2 /> Saved on this device
          </span>
        </div>
      </div>

      <div className="settings-grid">
        <section className="settings-card span-2">
          <div className="settings-card-head">
            <div className="settings-icon">
              <UserRound />
            </div>
            <div>
              <h3>Profile</h3>
              <p>The name shown in-game and across the launcher.</p>
            </div>
          </div>

          <div className="profile-editor">
            <MinecraftAvatar
              name={username || 'Player'}
              skinUrl={online ? config?.profile.skinUrl : undefined}
              className="avatar-xl"
            />
            <div className="profile-editor-copy">
              <div className="field">
                <label className="field-label" htmlFor="profile-username">
                  Display name
                  <span className="faint">Up to 16 characters</span>
                </label>
                <div style={{ display: 'flex', gap: 8 }}>
                  <input
                    id="profile-username"
                    className="input"
                    value={username}
                    maxLength={16}
                    spellCheck={false}
                    placeholder="Player"
                    disabled={online}
                    onChange={(event) => setUsername(event.target.value)}
                    onBlur={() => void saveUsername()}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') event.currentTarget.blur()
                    }}
                  />
                  {!online && (
                    <button
                      className="btn btn-accent"
                      onClick={() => void saveUsername()}
                      disabled={!username.trim() || username.trim() === config?.profile.username}
                    >
                      <Save /> Save
                    </button>
                  )}
                </div>
              </div>
              <div className="profile-badge-row">
                {online ? (
                  <span className="chip chip-green">
                    <ShieldCheck /> Microsoft account
                  </span>
                ) : (
                  <span className="chip chip-green">Offline profile</span>
                )}
                <span className="chip mono">{config?.profile.uuid?.slice(0, 18) ?? '—'}</span>
              </div>
              <div className="profile-account-row">
                {online ? (
                  <button className="btn" onClick={() => void signOutMicrosoft()}>
                    <LogOut /> Sign out
                  </button>
                ) : onlineAvailable && !signingIn ? (
                  <button className="btn" onClick={() => setSigningIn(true)}>
                    <ShieldCheck /> Sign in with Microsoft
                  </button>
                ) : null}
              </div>
              {!online && signingIn && (
                <MicrosoftSignIn onBack={() => setSigningIn(false)} onDone={() => setSigningIn(false)} />
              )}
            </div>
          </div>
        </section>

        <section className="settings-card">
          <div className="settings-card-head">
            <div className="settings-icon">
              <Cpu />
            </div>
            <div>
              <h3>Java runtime</h3>
              <p>The launcher finds a compatible Java automatically.</p>
            </div>
          </div>

          <div className={`java-status ${javaInfo?.found ? '' : 'missing'}`}>
            <div className="status-icon">
              {javaInfo?.found ? <Check /> : <AlertCircle />}
            </div>
            <div className="java-copy">
              <strong>
                {javaInfo?.found
                  ? [javaInfo.vendor, javaInfo.version].filter(Boolean).join(' ') || 'Java ready'
                  : 'No Java detected'}
              </strong>
              <small className="truncate">
                {javaInfo?.found ? javaInfo.path : 'Java 21 or newer is recommended'}
              </small>
            </div>
            {javaInfo?.found && <span className="chip chip-green">Ready</span>}
          </div>

          <div className="field">
            <label className="field-label" htmlFor="java-path">
              Java executable
              <span className="faint">Optional override</span>
            </label>
            <div style={{ display: 'flex', gap: 8 }}>
              <input
                id="java-path"
                className="input mono"
                value={javaPath}
                spellCheck={false}
                placeholder="Auto-detect"
                onChange={(event) => setJavaPath(event.target.value)}
              />
              <button className="btn" onClick={() => void detect()} disabled={detectingJava}>
                {detectingJava ? <LoadingIcon /> : <RefreshCw />}
                Detect
              </button>
            </div>
          </div>

          <div className="settings-foot-row">
            <span className="faint" style={{ fontSize: 9.5 }}>
              Scans the path, JAVA_HOME, common install locations, and managed Java 8/16/17/21/25 runtimes.
            </span>
            {settings?.javaPath ? (
              <button className="text-link" onClick={() => void useAutomaticJava()}>
                Use automatic
              </button>
            ) : null}
          </div>
        </section>

        <section className="settings-card">
          <div className="settings-card-head">
            <div className="settings-icon">
              <MemoryStick />
            </div>
            <div>
              <h3>Memory</h3>
              <p>How much RAM Minecraft may use. Defaults are a safe start.</p>
            </div>
            <span className="memory-value head-action">
              {gb(maxMb)}
              <span> GB</span>
            </span>
          </div>

          <div className="slider-block">
            <div className="slider-label">
              <span>Minimum</span>
              <strong>{gb(minMb)} GB</strong>
            </div>
            <input
              className="range"
              type="range"
              min={MEMORY_MIN}
              max={MEMORY_MAX}
              step={MEMORY_STEP}
              value={minMb}
              style={{ '--range-progress': sliderProgress(minMb, MEMORY_MIN, MEMORY_MAX) } as React.CSSProperties}
              onChange={(event) => setMinMb(Number(event.target.value))}
              onPointerUp={() => void commitMemory()}
              onKeyUp={() => void commitMemory()}
              onBlur={() => void commitMemory()}
              aria-label="Minimum memory in megabytes"
            />
          </div>

          <div className="slider-block">
            <div className="slider-label">
              <span>Maximum</span>
              <strong>{gb(maxMb)} GB</strong>
            </div>
            <input
              className="range"
              type="range"
              min={MEMORY_MIN + MEMORY_STEP}
              max={MEMORY_MAX}
              step={MEMORY_STEP}
              value={maxMb}
              style={{ '--range-progress': sliderProgress(maxMb, MEMORY_MIN, MEMORY_MAX) } as React.CSSProperties}
              onChange={(event) => setMaxMb(Number(event.target.value))}
              onPointerUp={() => void commitMemory()}
              onKeyUp={() => void commitMemory()}
              onBlur={() => void commitMemory()}
              aria-label="Maximum memory in megabytes"
            />
          </div>

          {memoryWarning ? (
            <div className="notice warn" style={{ padding: '9px 11px', fontSize: 10 }}>
              <AlertCircle />
              <span>{memoryWarning}</span>
            </div>
          ) : (
            <div className="settings-foot-row">
              <span className="faint" style={{ fontSize: 9.5 }}>
                Leave headroom for the rest of your desktop.
              </span>
              <span className="chip">Default 4 GB</span>
            </div>
          )}
        </section>

        <section className="settings-card span-2">
          <div className="settings-card-head">
            <div className="settings-icon">
              <Terminal />
            </div>
            <div>
              <h3>Launch options</h3>
              <p>Extra Java arguments and a wrapper that apply to every instance.</p>
            </div>
            <button
              className="btn btn-sm btn-accent head-action"
              onClick={() => void saveLaunchOptions()}
              disabled={!launchOptionsDirty}
            >
              <Save /> Save
            </button>
          </div>

          <div className="launch-options-grid">
            <div className="field">
              <label className="field-label" htmlFor="global-jvm-args">
                JVM arguments
                <span className="faint">Applied globally</span>
              </label>
              <textarea
                id="global-jvm-args"
                className="textarea mono"
                rows={3}
                spellCheck={false}
                value={jvmArgs}
                placeholder="-XX:+UseG1GC -Dmy.flag=value"
                onChange={(event) => setJvmArgs(event.target.value)}
              />
            </div>

            <div className="field">
              <label className="field-label" htmlFor="wrapper-command">
                Wrapper command
                <span className="faint">Runs before Java</span>
              </label>
              <input
                id="wrapper-command"
                className="input mono"
                value={wrapperCommand}
                spellCheck={false}
                placeholder="mangohud"
                onChange={(event) => setWrapperCommand(event.target.value)}
              />
              <div className="faint" style={{ fontSize: 9.5, lineHeight: 1.55, marginTop: 6 }}>
                Examples: <code>mangohud</code>, <code>gamescope --</code>, <code>nice -n 10</code>.
                Instance-specific JVM arguments are added after the global ones.
              </div>
            </div>
          </div>
        </section>

        <section className="settings-card span-2">
          <div className="settings-card-head">
            <div className="settings-icon">
              <FolderOpen />
            </div>
            <div>
              <h3>Game files</h3>
              <p>Shared assets and the per-instance mods, saves and configs.</p>
            </div>
            <button className="btn btn-sm head-action" onClick={() => void chooseRoot()}>
              <FolderOpen /> Change root
            </button>
          </div>

          <div className="settings-paths">
            <div className="setting-row">
              <div className="setting-copy">
                <strong>Minecraft root</strong>
                <p className="settings-path mono" title={settings?.gameRoot}>
                  {settings?.gameRoot ?? '—'}
                </p>
              </div>
              <button
                className="icon-btn"
                onClick={() => settings?.gameRoot && void window.api.openFolder(settings.gameRoot)}
                aria-label="Open Minecraft root"
                data-tip="Open folder"
              >
                <FolderOpen />
              </button>
            </div>
            <div className="setting-row">
              <div className="setting-copy">
                <strong>Instances</strong>
                <p className="settings-path mono" title={paths?.instanceRoot}>
                  {paths?.instanceRoot ?? '—'}
                </p>
              </div>
              <button
                className="icon-btn"
                onClick={() => paths?.instanceRoot && void window.api.openFolder(paths.instanceRoot)}
                aria-label="Open instances folder"
                data-tip="Open folder"
              >
                <FolderOpen />
              </button>
            </div>
            <div className="setting-row">
              <div className="setting-copy">
                <strong>Logs</strong>
                <p className="settings-path mono" title={paths?.logs}>
                  {paths?.logs ?? '—'}
                </p>
              </div>
              <button
                className="icon-btn"
                onClick={() => paths?.logs && void window.api.openFolder(paths.logs)}
                aria-label="Open logs folder"
                data-tip="Open folder"
              >
                <FolderOpen />
              </button>
            </div>
            <div className="setting-row">
              <div className="setting-copy">
                <strong>Launcher data</strong>
                <p className="settings-path mono" title={paths?.userData}>
                  {paths?.userData ?? '—'}
                </p>
              </div>
              <button
                className="icon-btn"
                onClick={() => paths?.userData && void window.api.openFolder(paths.userData)}
                aria-label="Open launcher data folder"
                data-tip="Open folder"
              >
                <FolderOpen />
              </button>
            </div>
          </div>
        </section>

        <section className="settings-card">
          <div className="settings-card-head">
            <div className="settings-icon">
              <Palette />
            </div>
            <div>
              <h3>Appearance</h3>
              <p>Choose the accent used across the launcher.</p>
            </div>
            <span className="chip chip-accent head-action">{accentLabel}</span>
          </div>

          <div className="accent-picker-row">
            <div className="swatches">
              {ACCENTS.map((item) => (
                <button
                  key={item.value}
                  className={`swatch ${accent === item.value ? 'active' : ''}`}
                  style={{ background: item.color }}
                  onClick={() => void chooseAccent(item.value)}
                  aria-label={`Use ${item.label} accent`}
                  data-tip={item.label}
                />
              ))}
            </div>
            <span className="faint" style={{ fontSize: 9.5 }}>
              Applies instantly
            </span>
          </div>

          <div className="setting-row">
            <div className="setting-copy">
              <strong>Show snapshots</strong>
              <p>Include experimental Minecraft versions when creating instances.</p>
            </div>
            <button
              className={`switch ${settings?.showSnapshots ? 'on' : ''}`}
              role="switch"
              aria-checked={!!settings?.showSnapshots}
              aria-label="Show snapshots"
              onClick={() => void toggleSetting('showSnapshots', !settings?.showSnapshots)}
            />
          </div>

          <div className="setting-row">
            <div className="setting-copy">
              <strong>Close launcher on play</strong>
              <p>Hide the launcher once Minecraft starts to save memory.</p>
            </div>
            <button
              className={`switch ${settings?.closeLauncherOnPlay ? 'on' : ''}`}
              role="switch"
              aria-checked={!!settings?.closeLauncherOnPlay}
              aria-label="Close launcher on play"
              onClick={() =>
                void toggleSetting('closeLauncherOnPlay', !settings?.closeLauncherOnPlay)
              }
            />
          </div>
        </section>

        <section className="settings-card">
          <div className="settings-card-head">
            <div className="settings-icon">
              <KeyRound />
            </div>
            <div>
              <h3>CurseForge</h3>
              <p>Optional API key that unlocks the CurseForge catalogue.</p>
            </div>
            <span className={`chip head-action ${connected ? 'chip-green' : ''}`}>
              {connected ? 'Connected' : 'Optional'}
            </span>
          </div>

          <div className="field">
            <label className="field-label" htmlFor="cf-key">
              API key
              <span className="faint">Stored locally</span>
            </label>
            <div className="input-with-action">
              <input
                id="cf-key"
                className="input mono"
                type={showKey ? 'text' : 'password'}
                value={cfKey}
                spellCheck={false}
                autoComplete="off"
                placeholder="$2a$10$…"
                onChange={(event) => setCfKey(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && !testingKey) void saveKey()
                }}
              />
              <button
                className="icon-btn"
                onClick={() => setShowKey((value) => !value)}
                aria-label={showKey ? 'Hide API key' : 'Show API key'}
                data-tip={showKey ? 'Hide' : 'Show'}
              >
                {showKey ? <EyeOff /> : <Eye />}
              </button>
            </div>
          </div>

          {keyNotice && (
            <div
              className={`notice ${keyNotice.tone === 'error' ? 'error' : ''}`}
              style={{ padding: '9px 11px', fontSize: 10 }}
            >
              {keyNotice.tone === 'error' ? <AlertCircle /> : <CheckCircle2 />}
              <span style={{ wordBreak: 'break-word' }}>{keyNotice.message}</span>
            </div>
          )}

          <div className="settings-foot-row">
            <button
              className="text-link"
              onClick={() => void window.api.openExternal('https://console.curseforge.com/')}
            >
              Get a free key <ExternalLink />
            </button>
            <div className="button-row">
              {connected && (
                <button className="btn btn-sm" onClick={() => void disconnectKey()}>
                  Disconnect
                </button>
              )}
              <button
                className="btn btn-sm btn-accent"
                onClick={() => void saveKey()}
                disabled={!cfKey.trim() || testingKey}
              >
                {testingKey ? <LoadingIcon /> : <KeyRound />}
                {testingKey ? 'Checking…' : connected ? 'Update key' : 'Connect'}
              </button>
            </div>
          </div>

          <div className="notice" style={{ padding: '9px 11px', fontSize: 10 }}>
            <Sparkles />
            <span>
              Modrinth works without a key. A CurseForge key is free and only used for search and
              downloads.
            </span>
          </div>
        </section>

        <section className="settings-card span-2">
          <div className="settings-card-head">
            <div className="settings-icon">
              <Info />
            </div>
            <div>
              <h3>About CCR Launcher</h3>
              <p>Version details and where your data lives.</p>
            </div>
            <span className="chip head-action">v{appVersion || about?.version || '1.0.0'}</span>
          </div>

          <div className="settings-grid" style={{ gap: 18, gridTemplateColumns: '1.2fr 1fr' }}>
            <div className="about-rows">
              <div className="about-row">
                <span>Launcher</span>
                <strong>CCR Launcher</strong>
              </div>
              <div className="about-row">
                <span>Version</span>
                <strong>{appVersion || about?.version || '—'}</strong>
              </div>
              <div className="about-row">
                <span>Electron</span>
                <strong>{about?.electron ?? '—'}</strong>
              </div>
              <div className="about-row">
                <span>Platform</span>
                <strong>{about?.platform ?? platform ?? '—'}</strong>
              </div>
            </div>
            <div className="about-rows">
              <div className="about-row">
                <span>Data folder</span>
                <strong className="mono" title={about?.dataDir ?? paths?.userData}>
                  {about?.dataDir ?? paths?.userData ?? '—'}
                </strong>
              </div>
              <div className="about-row">
                <span>Java</span>
                <strong>{javaInfo?.found ? javaInfo.version ?? 'Detected' : 'Not detected'}</strong>
              </div>
              <div className="about-row">
                <span>Mods sources</span>
                <strong>Modrinth · CurseForge</strong>
              </div>
              <div className="about-row">
                <span>Launcher type</span>
                <strong>Offline profiles</strong>
              </div>
            </div>
          </div>

          <div className="settings-foot-row">
            <span className="faint" style={{ fontSize: 9.5 }}>
              Not affiliated with Mojang, Microsoft or CurseForge. Minecraft is a trademark of
              Mojang AB.
            </span>
            <button
              className="btn btn-sm"
              onClick={() =>
                (about?.dataDir ?? paths?.userData) &&
                void window.api.openFolder(about?.dataDir ?? paths!.userData)
              }
            >
              <SlidersHorizontal /> Open data folder
            </button>
          </div>
        </section>
      </div>
    </div>
  )
}
