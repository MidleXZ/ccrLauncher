import { useEffect, useMemo, useState } from 'react'
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Cpu,
  Cuboid,
  Flame,
  Layers,
  Sparkles,
  TriangleAlert,
  Wand2,
  Wrench
} from 'lucide-react'
import type { LoaderKind } from '../../../shared/types'
import { useStore } from '../store'
import { errorText } from '../lib/format'
import { variantImageFor } from '../lib/covers'
import { ONECLIENT_MODS } from '../lib/oneclient'
import Modal from './Modal'
import Select from './Select'
import LoadingIcon from './LoadingIcon'

type StepId = 'game' | 'tuning' | 'oneclient' | 'review'

const STEPS: { id: StepId; label: string; subtitle: string }[] = [
  { id: 'game', label: 'Game', subtitle: 'Name your instance and pick a version and mod loader.' },
  { id: 'tuning', label: 'Tuning', subtitle: 'Set the memory budget and an accent color.' },
  { id: 'oneclient', label: 'OneClient', subtitle: 'Optionally add the OneClient client mod pack.' },
  { id: 'review', label: 'Review', subtitle: 'Check everything before creating the instance.' }
]

const LOADERS: { value: LoaderKind; label: string; icon: React.ReactNode }[] = [
  { value: 'vanilla', label: 'Vanilla', icon: <Cuboid /> },
  { value: 'fabric', label: 'Fabric', icon: <Wand2 /> },
  { value: 'quilt', label: 'Quilt', icon: <Layers /> },
  { value: 'forge', label: 'Forge', icon: <Wrench /> },
  { value: 'neoforge', label: 'NeoForge', icon: <Flame /> }
]

const ACCENTS = ['#a78bfa', '#34d399', '#22d3ee', '#fbbf24', '#fb7185', '#60a5fa']
const ALL_ONECLIENT = ONECLIENT_MODS.map((mod) => mod.slug)

export default function CreateInstanceModal(): React.JSX.Element | null {
  const open = useStore((state) => state.ui.createInstanceOpen)
  const close = useStore((state) => state.closeCreateInstance)
  const versions = useStore((state) => state.versions)
  const settings = useStore((state) => state.config?.settings)
  const createInstance = useStore((state) => state.createInstance)
  const refreshInstalled = useStore((state) => state.refreshInstalled)
  const toast = useStore((state) => state.toast)

  const [stepIndex, setStepIndex] = useState(0)
  const [name, setName] = useState('Classic')
  const [gameVersion, setGameVersion] = useState('1.21.1')
  const [loader, setLoader] = useState<LoaderKind>('fabric')
  const [loaderVersion, setLoaderVersion] = useState('')
  const [loaderOptions, setLoaderOptions] = useState<{ version: string; stable: boolean }[]>([])
  const [loadingLoaders, setLoadingLoaders] = useState(false)
  const [memoryMaxMb, setMemoryMaxMb] = useState(4096)
  const [accent, setAccent] = useState(ACCENTS[0])
  const [oneClientEnabled, setOneClientEnabled] = useState(false)
  const [selectedMods, setSelectedMods] = useState<string[]>(ALL_ONECLIENT)
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    if (!open) return
    setStepIndex(0)
    setOneClientEnabled(false)
    setSelectedMods(ALL_ONECLIENT)
  }, [open])

  useEffect(() => {
    if (!open) return
    const latest = versions.find((v) => v.type === 'release')?.id ?? '1.21.1'
    setName('Classic')
    setGameVersion(latest)
    setLoader('fabric')
    setLoaderVersion('')
    setAccent(ACCENTS[Math.floor(Math.random() * ACCENTS.length)])
    setMemoryMaxMb(settings?.memoryMaxMb ?? 4096)
    setSubmitting(false)
  }, [open, versions, settings?.memoryMaxMb])

  useEffect(() => {
    if (!open || loader === 'vanilla') {
      setLoaderOptions([])
      setLoaderVersion('')
      return
    }
    let alive = true
    setLoadingLoaders(true)
    setLoaderVersion('')
    window.api
      .loaderVersions(gameVersion, loader)
      .then((list) => {
        if (!alive) return
        setLoaderOptions(list)
        const stable = list.find((v) => v.stable) ?? list[0]
        setLoaderVersion(stable?.version ?? '')
      })
      .catch(() => {
        if (alive) setLoaderOptions([])
      })
      .finally(() => {
        if (alive) setLoadingLoaders(false)
      })
    return () => {
      alive = false
    }
  }, [open, gameVersion, loader])

  const versionOptions = useMemo(
    () =>
      versions.map((version) => ({
        value: version.id,
        label: version.id,
        hint: version.type === 'release' ? 'Release' : 'Snapshot'
      })),
    [versions]
  )

  const loaderVersionOptions = useMemo(
    () =>
      loaderOptions.slice(0, 40).map((version) => ({
        value: version.version,
        label: version.version,
        hint: version.stable ? 'Stable' : 'Beta'
      })),
    [loaderOptions]
  )

  if (!open) return null

  const step = STEPS[stepIndex]
  const isLast = stepIndex === STEPS.length - 1
  const fabric = loader === 'fabric'
  const oneClientOn = oneClientEnabled && fabric
  const oneClientActive = oneClientOn && selectedMods.length > 0
  const previewImage = variantImageFor(gameVersion)
  const loaderLabel = LOADERS.find((l) => l.value === loader)?.label ?? 'Vanilla'
  const displayName = name.trim() || 'Untitled instance'

  const validateGame = (): boolean => {
    if (!name.trim()) {
      toast('error', 'Name required', 'Give your instance a name.')
      return false
    }
    if (!gameVersion.trim()) {
      toast('error', 'Version required', 'Choose a Minecraft version.')
      return false
    }
    return true
  }

  const next = (): void => {
    if (step.id === 'game' && !validateGame()) return
    setStepIndex((index) => Math.min(index + 1, STEPS.length - 1))
  }

  const back = (): void => setStepIndex((index) => Math.max(index - 1, 0))

  const toggleOneClientMod = (slug: string): void => {
    setSelectedMods((current) =>
      current.includes(slug) ? current.filter((item) => item !== slug) : [...current, slug]
    )
  }

  const installOneClient = async (instanceId: string, instanceName: string): Promise<void> => {
    try {
      const result = await window.api.installModBundle(selectedMods, instanceId)
      await refreshInstalled(instanceId)
      const skipped = result.skipped.map(
        (item) => ONECLIENT_MODS.find((mod) => mod.slug === item.projectId)?.name ?? item.projectId
      )
      if (result.installed.length === 0) {
        toast(
          'error',
          'OneClient could not be installed',
          skipped.length ? `No compatible build found for ${skipped.join(', ')}.` : 'No mods were added.'
        )
      } else if (skipped.length) {
        toast(
          'info',
          'OneClient installed',
          `${result.installed.length} mods added to ${instanceName}. Skipped ${skipped.join(', ')}.`
        )
      } else {
        toast('success', 'OneClient installed', `${result.installed.length} mods are ready in ${instanceName}.`)
      }
    } catch (error) {
      toast('error', 'OneClient install failed', errorText(error))
    }
  }

  const submit = async (): Promise<void> => {
    if (!validateGame()) {
      setStepIndex(0)
      return
    }
    setSubmitting(true)
    try {
      const instance = await createInstance({
        name: name.trim(),
        gameVersion: gameVersion.trim(),
        loader,
        loaderVersion: loaderVersion || undefined,
        accent,
        memoryMinMb: Math.min(2048, Math.max(1024, Math.round(memoryMaxMb / 4))),
        memoryMaxMb
      })
      if (oneClientActive) {
        toast('info', 'Installing OneClient', `${selectedMods.length} client mods are downloading.`)
        void installOneClient(instance.id, instance.name)
      }
    } catch (error) {
      toast('error', 'Could not create instance', errorText(error))
    } finally {
      setSubmitting(false)
    }
  }

  const preview = (
    <div className="create-preview">
      <img src={previewImage ?? ''} alt="" />
      <div className="create-preview-text">
        <div>
          <strong>{displayName}</strong>
          <span style={{ display: 'block' }}>
            Minecraft {gameVersion} · {loaderLabel}
            {loaderVersion ? ` ${loaderVersion}` : ''}
          </span>
        </div>
      </div>
    </div>
  )

  return (
    <Modal
      title="New instance"
      subtitle={step.subtitle}
      onClose={close}
      size="wide"
      className="create-modal"
      footer={
        <>
          <span className="left">
            Step {stepIndex + 1} of {STEPS.length}
          </span>
          {stepIndex > 0 && (
            <button className="btn" onClick={back} disabled={submitting}>
              <ChevronLeft /> Back
            </button>
          )}
          {isLast ? (
            <button className="btn btn-primary" onClick={submit} disabled={submitting}>
              {submitting ? <LoadingIcon /> : <Sparkles />}
              Create instance
            </button>
          ) : (
            <button className="btn btn-primary" onClick={next}>
              Next <ChevronRight />
            </button>
          )}
        </>
      }
    >
      <div className="wizard">
        <nav className="wizard-steps" aria-label="Create instance steps">
          {STEPS.map((item, index) => (
            <button
              key={item.id}
              type="button"
              className={`wizard-step ${index === stepIndex ? 'active' : ''} ${index < stepIndex ? 'done' : ''}`}
              onClick={() => setStepIndex(index)}
              disabled={index > stepIndex || submitting}
              aria-current={index === stepIndex ? 'step' : undefined}
            >
              <span className="wizard-step-index">{index < stepIndex ? <Check /> : index + 1}</span>
              {item.label}
            </button>
          ))}
        </nav>

        <div className="wizard-body">
          <div className="wizard-page" key={step.id}>
            {step.id === 'game' && (
              <>
                {preview}

                <div className="field">
                  <label className="field-label" htmlFor="instance-name">
                    Instance name
                  </label>
                  <input
                    id="instance-name"
                    className="input"
                    value={name}
                    maxLength={48}
                    onChange={(event) => setName(event.target.value)}
                    placeholder="e.g. Adventure Pack"
                    autoFocus
                  />
                </div>

                <div className="create-grid">
                  <div className="field">
                    <label className="field-label">
                      Minecraft version
                      <span className="faint" style={{ fontSize: 9 }}>
                        {versions.length} available
                      </span>
                    </label>
                    {versions.length > 0 ? (
                      <Select
                        value={gameVersion}
                        onChange={setGameVersion}
                        options={versionOptions}
                        searchable
                        placeholder="Choose version"
                      />
                    ) : (
                      <input
                        className="input"
                        value={gameVersion}
                        onChange={(event) => setGameVersion(event.target.value)}
                        placeholder="1.21.1"
                      />
                    )}
                  </div>

                  <div className="field">
                    <label className="field-label">
                      Loader version
                      <span className="faint" style={{ fontSize: 9 }}>
                        {loadingLoaders ? 'Loading…' : loader === 'vanilla' ? 'Not needed' : 'Latest by default'}
                      </span>
                    </label>
                    <Select
                      value={loaderVersion}
                      onChange={setLoaderVersion}
                      options={loaderVersionOptions}
                      searchable={loaderVersionOptions.length > 12}
                      placeholder={loadingLoaders ? 'Loading versions…' : 'Latest (auto)'}
                      disabled={loader === 'vanilla' || loadingLoaders}
                    />
                  </div>
                </div>

                <div className="field">
                  <span className="field-label">Mod loader</span>
                  <div className="loader-options">
                    {LOADERS.map((option) => (
                      <button
                        key={option.value}
                        className={`loader-option ${loader === option.value ? 'active' : ''}`}
                        onClick={() => setLoader(option.value)}
                        type="button"
                      >
                        {option.icon}
                        {option.label}
                      </button>
                    ))}
                  </div>
                  <div className="loader-note">
                    <Cpu />
                    {loader === 'vanilla'
                      ? 'Vanilla is perfect for unmodded survival. Pick a loader to install mods.'
                      : `${loaderLabel} lets you install mods from Modrinth and CurseForge. The loader installs automatically on first launch.`}
                  </div>
                </div>
              </>
            )}

            {step.id === 'tuning' && (
              <>
                <div className="accent-picker-row">
                  <div>
                    <div className="field-label">Accent color</div>
                    <div className="faint" style={{ fontSize: 9.5, marginTop: 2 }}>
                      Used on cards and highlights.
                    </div>
                  </div>
                  <div className="swatches">
                    {ACCENTS.map((color) => (
                      <button
                        key={color}
                        type="button"
                        className={`swatch ${accent === color ? 'active' : ''}`}
                        style={{ background: color }}
                        onClick={() => setAccent(color)}
                        aria-label={`Use accent ${color}`}
                      />
                    ))}
                  </div>
                </div>

                <div className="field">
                  <label className="field-label">
                    Maximum memory
                    <strong style={{ color: 'var(--text-dim)' }}>{(memoryMaxMb / 1024).toFixed(0)} GB</strong>
                  </label>
                  <input
                    type="range"
                    className="range"
                    min={2048}
                    max={16384}
                    step={1024}
                    value={memoryMaxMb}
                    onChange={(event) => setMemoryMaxMb(Number(event.target.value))}
                    style={
                      {
                        '--range-progress': `${((memoryMaxMb - 2048) / (16384 - 2048)) * 100}%`
                      } as React.CSSProperties
                    }
                  />
                  <div className="faint" style={{ fontSize: 9.5 }}>
                    4 GB is a good starting point for modded play. You can change this later.
                  </div>
                </div>
              </>
            )}

            {step.id === 'oneclient' && (
              <>
                <div className={`oneclient-hero ${oneClientOn ? 'on' : ''}`}>
                  <div className="oneclient-logo">
                    <Sparkles />
                  </div>
                  <div className="oneclient-hero-copy">
                    <strong>Install the OneClient mods</strong>
                    <span>
                      {ONECLIENT_MODS.length} client-side mods by Polyfrost for HUD, chat, visuals and
                      utilities. They install right after the instance is created.
                    </span>
                  </div>
                  <button
                    type="button"
                    className={`switch ${oneClientOn ? 'on' : ''}`}
                    onClick={() => setOneClientEnabled((value) => !value)}
                    disabled={!fabric}
                    aria-label="Install OneClient mods"
                    aria-pressed={oneClientOn}
                  />
                </div>

                {!fabric && (
                  <div className="notice warn" style={{ padding: 10, fontSize: 10 }}>
                    <TriangleAlert />
                    <span>OneClient mods are built for Fabric. Switch the mod loader to Fabric to use them.</span>
                    <button className="btn btn-sm" onClick={() => setLoader('fabric')}>
                      Use Fabric
                    </button>
                  </div>
                )}

                {oneClientOn ? (
                  <>
                    <div className="oneclient-toolbar">
                      <span>
                        {selectedMods.length} of {ONECLIENT_MODS.length} selected
                      </span>
                      <div>
                        <button type="button" className="text-link" onClick={() => setSelectedMods(ALL_ONECLIENT)}>
                          Select all
                        </button>
                        <button type="button" className="text-link" onClick={() => setSelectedMods([])}>
                          Clear
                        </button>
                      </div>
                    </div>
                    <div className="oneclient-grid">
                      {ONECLIENT_MODS.map((mod) => {
                        const selected = selectedMods.includes(mod.slug)
                        return (
                          <button
                            key={mod.slug}
                            type="button"
                            className={`oneclient-mod ${selected ? 'selected' : ''}`}
                            onClick={() => toggleOneClientMod(mod.slug)}
                            aria-pressed={selected}
                          >
                            <span className="oneclient-icon">
                              {mod.name.slice(0, 1)}
                              <img
                                src={mod.icon}
                                alt=""
                                loading="lazy"
                                onError={(event) => {
                                  event.currentTarget.style.display = 'none'
                                }}
                              />
                            </span>
                            <span className="oneclient-copy">
                              <strong>{mod.name}</strong>
                              <small>{mod.summary}</small>
                            </span>
                            <span className="oneclient-check">
                              <Check />
                            </span>
                          </button>
                        )
                      })}
                    </div>
                  </>
                ) : (
                  <div className="faint oneclient-off-note">
                    Leave this off for a clean instance. You can add these mods later from the Mods page.
                  </div>
                )}
              </>
            )}

            {step.id === 'review' && (
              <>
                {preview}
                <div className="review-grid">
                  <ReviewItem label="Name" value={displayName} />
                  <ReviewItem label="Minecraft" value={gameVersion} />
                  <ReviewItem
                    label="Mod loader"
                    value={`${loaderLabel}${loaderVersion ? ` ${loaderVersion}` : ''}`}
                  />
                  <ReviewItem label="Max memory" value={`${(memoryMaxMb / 1024).toFixed(0)} GB`} />
                  <ReviewItem
                    label="OneClient"
                    value={
                      oneClientActive
                        ? `${selectedMods.length} of ${ONECLIENT_MODS.length} mods`
                        : 'Not included'
                    }
                    wide
                  />
                </div>
                <div className="loader-note">
                  <Cpu />
                  {loader === 'vanilla'
                    ? 'Vanilla instances cannot load mods. Choose a loader to add mods later.'
                    : 'The mod loader and any mods download on first launch or right after creation.'}
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </Modal>
  )
}

function ReviewItem({ label, value, wide }: { label: string; value: string; wide?: boolean }): React.JSX.Element {
  return (
    <div className={`review-item ${wide ? 'wide' : ''}`}>
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  )
}
