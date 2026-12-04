import { useCallback, useEffect, useRef, useState } from 'react'
import musicSrc from '../../../../other/music.mp3'
import { useStore } from '../store'

const VOLUME = 0.72
const FADE_IN_MS = 2600
const FADE_OUT_MS = 1400
const CROSSFADE_SECONDS = 5
const BLOCKING_LAUNCH_STATES = ['preparing', 'downloading', 'running']

interface MusicEngine {
  audios: HTMLAudioElement[]
  active: number
  raf: number | null
  switching: boolean
  enabled: boolean
}

export default function BackgroundMusic(): null {
  const launchStatus = useStore((state) => state.launch.status)
  const engineRef = useRef<MusicEngine | null>(null)
  const [userPlaying, setUserPlaying] = useState(false)
  const [ready, setReady] = useState(false)
  const shouldPlayRef = useRef(false)

  const cancelFade = useCallback((engine: MusicEngine): void => {
    if (engine.raf !== null) cancelAnimationFrame(engine.raf)
    engine.raf = null
  }, [])

  const fadeTo = useCallback(
    (engine: MusicEngine, target: number, duration: number, onDone?: () => void): void => {
      cancelFade(engine)
      const element = engine.audios[engine.active]
      const from = element.volume
      if (duration <= 0) {
        element.volume = target
        onDone?.()
        return
      }
      const started = performance.now()
      const step = (now: number): void => {
        const progress = Math.min(1, (now - started) / duration)
        element.volume = from + (target - from) * progress
        if (progress < 1) {
          engine.raf = requestAnimationFrame(step)
        } else {
          engine.raf = null
          onDone?.()
        }
      }
      engine.raf = requestAnimationFrame(step)
    },
    [cancelFade]
  )

  const fadePair = useCallback(
    (
      engine: MusicEngine,
      fromIndex: number,
      toIndex: number,
      duration: number,
      onDone: () => void
    ): void => {
      cancelFade(engine)
      const from = engine.audios[fromIndex]
      const to = engine.audios[toIndex]
      const startVolume = from.volume
      const started = performance.now()
      const step = (now: number): void => {
        const progress = Math.min(1, (now - started) / duration)
        from.volume = startVolume * (1 - progress)
        to.volume = VOLUME * progress
        if (progress < 1) {
          engine.raf = requestAnimationFrame(step)
        } else {
          engine.raf = null
          onDone()
        }
      }
      engine.raf = requestAnimationFrame(step)
    },
    [cancelFade]
  )

  const startMusic = useCallback(
    (duration = FADE_IN_MS): void => {
      const engine = engineRef.current
      if (!engine || engine.enabled) return
      engine.enabled = true
      engine.switching = false
      cancelFade(engine)

      const element = engine.audios[engine.active]
      if (element.ended || (element.duration && element.duration - element.currentTime <= 0.25)) {
        element.currentTime = 0
      }
      if (!element.paused) {
        fadeTo(engine, VOLUME, duration)
        return
      }
      void element.play().then(
        () => {
          if (engine.enabled) fadeTo(engine, VOLUME, duration)
        },
        () => {
          engine.enabled = false
        }
      )
    },
    [cancelFade, fadeTo]
  )

  const stopMusic = useCallback(
    (duration = FADE_OUT_MS): void => {
      const engine = engineRef.current
      if (!engine || !engine.enabled) return
      engine.enabled = false
      engine.switching = false
      cancelFade(engine)
      fadeTo(engine, 0, duration, () => {
        if (engine.enabled) return
        for (const audio of engine.audios) {
          audio.pause()
          audio.volume = 0
        }
      })
    },
    [cancelFade, fadeTo]
  )

  const onTimeUpdate = useCallback(
    (event: Event): void => {
      const engine = engineRef.current
      if (!engine || !engine.enabled || engine.switching) return
      const current = engine.audios[engine.active]
      if (event.target !== current || !current.duration) return
      const remaining = current.duration - current.currentTime
      if (remaining > CROSSFADE_SECONDS || remaining <= 0.1) return

      engine.switching = true
      const fromIndex = engine.active
      const toIndex = 1 - fromIndex
      const next = engine.audios[toIndex]
      next.currentTime = 0

      void next.play().then(
        () => {
          if (!engine.enabled) {
            next.pause()
            next.volume = 0
            engine.switching = false
            return
          }
          engine.active = toIndex
          fadePair(engine, fromIndex, toIndex, Math.min(CROSSFADE_SECONDS, Math.max(remaining, 0.5)), () => {
            const old = engine.audios[fromIndex]
            old.pause()
            old.currentTime = 0
            old.volume = 0
            next.volume = VOLUME
            engine.switching = false
          })
        },
        () => {
          engine.switching = false
        }
      )
    },
    [fadePair]
  )

  useEffect(() => {
    const audios = [new Audio(musicSrc), new Audio(musicSrc)]
    for (const audio of audios) {
      audio.preload = 'auto'
      audio.loop = false
      audio.volume = 0
      audio.addEventListener('timeupdate', onTimeUpdate)
    }
    engineRef.current = {
      audios,
      active: 0,
      raf: null,
      switching: false,
      enabled: false
    }

    let alive = true
    void window.api.getUserAudioPlaying().then(
      (playing) => {
        if (!alive) return
        setUserPlaying(playing)
        setReady(true)
      },
      () => {
        if (alive) setReady(true)
      }
    )
    const unsubscribe = window.api.onUserAudioPlaying((playing) => setUserPlaying(playing))

    return () => {
      alive = false
      unsubscribe()
      const engine = engineRef.current
      if (engine) {
        if (engine.raf !== null) cancelAnimationFrame(engine.raf)
        for (const audio of engine.audios) {
          audio.pause()
          audio.src = ''
        }
      }
      engineRef.current = null
    }
  }, [onTimeUpdate])

  const instanceActive = BLOCKING_LAUNCH_STATES.includes(launchStatus)
  const shouldPlay = ready && !userPlaying && !instanceActive
  shouldPlayRef.current = shouldPlay

  useEffect(() => {
    if (!ready) return
    if (shouldPlay) startMusic()
    else stopMusic()
  }, [ready, shouldPlay, startMusic, stopMusic])

  useEffect(() => {
    const retry = (): void => {
      if (shouldPlayRef.current) startMusic()
    }
    document.addEventListener('pointerdown', retry, { once: true })
    document.addEventListener('keydown', retry, { once: true })
    return () => {
      document.removeEventListener('pointerdown', retry)
      document.removeEventListener('keydown', retry)
    }
  }, [startMusic])

  return null
}
