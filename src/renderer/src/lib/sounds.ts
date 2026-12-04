import buttonTapSrc from '../../../../other/buttontap.mp3'
import launchSrc from '../../../../other/launch.mp3'

let lastButtonTap = 0
let lastLaunch = 0
let tapIndex = 0
let launchIndex = 0

function makePool(source: string, volume: number): HTMLAudioElement[] {
  return Array.from({ length: 4 }, () => {
    const audio = new Audio(source)
    audio.preload = 'auto'
    audio.volume = volume
    return audio
  })
}

const tapPool = makePool(buttonTapSrc, 0.8)
const launchPool = makePool(launchSrc, 1)

function playFromPool(pool: HTMLAudioElement[], index: number): number {
  const audio = pool[index % pool.length]
  audio.currentTime = 0
  void audio.play().catch(() => undefined)
  return index + 1
}

export function playButtonTap(): void {
  const now = performance.now()
  if (now - lastButtonTap < 35) return
  lastButtonTap = now
  tapIndex = playFromPool(tapPool, tapIndex)
}

export function playLaunchSound(): void {
  const now = performance.now()
  if (now - lastLaunch < 100) return
  lastLaunch = now
  launchIndex = playFromPool(launchPool, launchIndex)
}
