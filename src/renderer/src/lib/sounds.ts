import buttonTapSrc from '../../../../other/buttontap.mp3'
import launchSrc from '../../../../other/launch.mp3'

let lastButtonTap = 0
let lastLaunch = 0

/** Plays a short sound without interrupting rapid repeated clicks too aggressively. */
function play(source: string, volume: number, minGapMs: number, key: 'tap' | 'launch'): void {
  const now = performance.now()
  const previous = key === 'tap' ? lastButtonTap : lastLaunch
  if (now - previous < minGapMs) return
  if (key === 'tap') lastButtonTap = now
  else lastLaunch = now

  const audio = new Audio(source)
  audio.volume = volume
  void audio.play().catch(() => undefined)
}

export function playButtonTap(): void {
  play(buttonTapSrc, 0.75, 40, 'tap')
}

export function playLaunchSound(): void {
  play(launchSrc, 0.9, 120, 'launch')
}
