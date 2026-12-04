import { execFile } from 'child_process'

/**
 * Best-effort detection of active media playback in other applications.
 *
 * On Linux, MPRIS via playerctl gives real play/pause state. Players owned by
 * this launcher are ignored so its own background music doesn't suppress itself.
 * On other platforms there is no reliable public API for this, so it reports false.
 */
export class SystemAudioService {
  private lastValue = false
  private timer: NodeJS.Timeout | null = null

  constructor(private ownPids: () => number[]) {}

  async isUserPlaying(): Promise<boolean> {
    if (process.platform !== 'linux') return false

    const players = (await runCommand('playerctl', ['-l']))
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
    if (players.length === 0) return false

    const own = this.ownPids().map(String)
    for (const player of players) {
      if (own.some((pid) => player.includes(pid))) continue
      const title = (await runCommand('playerctl', ['-p', player, 'metadata', 'xesam:title'])).trim()
      const url = (await runCommand('playerctl', ['-p', player, 'metadata', 'xesam:url'])).trim()
      if (/tiktok/i.test(`${title} ${url}`)) continue
      const status = (await runCommand('playerctl', ['-p', player, 'status'])).trim()
      if (status === 'Playing') return true
    }
    return false
  }

  start(onChange: (playing: boolean) => void): void {
    if (this.timer) return
    const tick = (): void => {
      void this.isUserPlaying().then((playing) => {
        if (playing === this.lastValue) return
        this.lastValue = playing
        onChange(playing)
      })
    }
    void this.isUserPlaying().then((playing) => {
      this.lastValue = playing
      onChange(playing)
    })
    this.timer = setInterval(tick, 2000)
    this.timer.unref?.()
  }
}

function runCommand(command: string, args: string[]): Promise<string> {
  return new Promise((resolve) => {
    execFile(command, args, { timeout: 2500, maxBuffer: 2 * 1024 * 1024 }, (error, stdout) => {
      resolve(error ? '' : stdout)
    })
  })
}
