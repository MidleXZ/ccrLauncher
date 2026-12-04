import { BrowserWindow } from 'electron'
import { mkdirSync } from 'fs'
import { join } from 'path'
import { Client } from 'minecraft-launcher-core'
import { spawn, type ChildProcessWithoutNullStreams } from 'child_process'
import { randomUUID } from 'crypto'
import type { Instance, LaunchState, LogLine, Profile } from '../../shared/types'
import type { ConfigStore } from '../config'
import { detectJava, requiredJavaMajor } from './java'
import type { JavaInstallService } from './java-install'
import { LoaderService } from './loaders'
import type { MojangService } from './mojang'
import { tasks } from './tasks'
import type { MinecraftAuthService } from './minecraft-auth'
import { offlineUuid } from '../config'

interface RunningGame {
  child: ChildProcessWithoutNullStreams
  client: Client
  instanceId: string
  startedAt: number
  taskId: string
}

export class LauncherService {
  private running: RunningGame | null = null
  private state: LaunchState = { status: 'exited' }
  private logs: LogLine[] = []
  private launching = false
  private cancelRequested = false
  private pendingTaskId: string | null = null

  constructor(
    private config: ConfigStore,
    private mojang: MojangService,
    private loaders: LoaderService,
    private auth: MinecraftAuthService,
    private javaInstaller: JavaInstallService
  ) {}

  getState(): LaunchState {
    return this.state
  }

  getLogs(): LogLine[] {
    return this.logs
  }

  async launch(instanceId: string): Promise<void> {
    if (this.launching) {
      throw new Error('A launch is already in progress. Wait for it to finish before starting again.')
    }
    if (this.running) {
      throw new Error('A game is already running. Close it before launching another instance.')
    }
    const instance = this.config.getInstance(instanceId)
    if (!instance) throw new Error('Instance not found.')

    this.launching = true
    this.cancelRequested = false
    const task = tasks.start('launch', `Launching ${instance.name}`, `Minecraft ${instance.gameVersion}`, instance.id)
    this.pendingTaskId = task.id
    this.logs = []
    this.pushLog('launcher', `Preparing ${instance.name} · ${instance.gameVersion} · ${instance.loader}`)
    this.setState({ status: 'preparing', instanceId, message: 'Preparing game files' })

    try {
      const settings = this.config.get().settings
      const gameDir = this.config.instanceDir(instance.id)
      mkdirSync(gameDir, { recursive: true })
      mkdirSync(this.config.modsDir(instance.id), { recursive: true })

      const versionJson = await this.mojang.getVersionJson(instance.gameVersion).catch(() => null)
      const required =
        Number(versionJson?.javaVersion?.majorVersion) || requiredJavaMajor(instance.gameVersion)
      const requestedJava = instance.javaPath || settings.javaPath
      if (!requestedJava) {
        try {
          await this.javaInstaller.installJava(required)
        } catch (error) {
          this.pushLog('stderr', `Automatic Java install failed: ${errorText(error)}`)
        }
      }
      let javaInfo = await detectJava(requestedJava, required)
      if (!javaInfo.found) {
        throw new Error(
          `Minecraft ${instance.gameVersion} needs Java ${required}+. Install Java ${required} or newer, then select it in Settings.`
        )
      }
      if (javaInfo.major && javaInfo.major < required) {
        throw new Error(
          `Minecraft ${instance.gameVersion} needs Java ${required}+, but ${javaInfo.path} is Java ${javaInfo.major}. Install Java ${required} or newer and select it in Settings.`
        )
      }
      this.pushLog(
        'launcher',
        `Using Java ${javaInfo.version ?? ''} (${javaInfo.vendor ?? 'unknown'}) at ${javaInfo.path}`
      )
      const globalJvmArgs = splitArgs(settings.jvmArgs ?? '')
      const instanceJvmArgs = splitArgs(instance.jvmArgs ?? '')
      const customArgs = [...globalJvmArgs, ...instanceJvmArgs]
      if (process.platform === 'darwin') {
        const [versionMajor] = instance.gameVersion.split('.').map(Number)
        if (versionMajor >= 26 && !customArgs.includes('-XstartOnFirstThread')) {
          customArgs.push('-XstartOnFirstThread')
        }
      }
      if (customArgs.length) {
        this.pushLog('launcher', `JVM arguments: ${customArgs.join(' ')}`)
      }
      const wrapperParts = splitArgs(settings.wrapperCommand ?? '')
      if (wrapperParts.length) {
        this.pushLog('launcher', `Wrapper: ${wrapperParts.join(' ')}`)
      }

      task.detail('Preparing loader')
      const versionId = await this.loaders.ensureLoader(
        instance,
        settings.gameRoot,
        (id) => this.mojang.getVersionJson(id),
        (loaderVersion) => {
          if (instance.loaderVersion !== loaderVersion) {
            instance.loaderVersion = loaderVersion
            const instances = this.config.get().instances.map((i) =>
              i.id === instance.id ? { ...i, loaderVersion } : i
            )
            this.config.setInstances(instances)
          }
        }
      )

      this.setState({ status: 'downloading', instanceId, message: 'Downloading game files' })
      task.detail('Starting Minecraft')

      const profile = this.config.get().profile
      const authorization =
        profile.mode === 'online'
          ? await this.onlineAuthorization()
          : {
              access_token: '0',
              client_token: '0',
              uuid: offlineUuid(profile.username),
              name: profile.username,
              user_properties: {},
              meta: { type: 'msa' as const }
            }

      const client = new Client()
      const options: Record<string, unknown> = {
        root: settings.gameRoot,
        version: {
          number: instance.gameVersion,
          type: 'release',
          ...(versionId ? { custom: versionId } : {})
        },
        memory: {
          max: `${instance.memoryMaxMb || settings.memoryMaxMb}M`,
          min: `${instance.memoryMinMb || settings.memoryMinMb}M`
        },
        javaPath: javaInfo.path,
        authorization,
        overrides: {
          gameDirectory: gameDir,
          detached: false
        }
      }
      if (customArgs.length) {
        ;(options as any).customArgs = customArgs
      }
      if (wrapperParts.length) {
        const emitter = client as any
        emitter.startMinecraft = (launchArguments: string[]): ChildProcessWithoutNullStreams => {
          const child = spawn(
            wrapperParts[0],
            [...wrapperParts.slice(1), javaInfo.path, ...launchArguments],
            {
              cwd: (options.overrides as any)?.cwd || settings.gameRoot,
              detached: false
            }
          )
          child.stdout.on('data', (data: Buffer) => emitter.emit('data', data.toString('utf8')))
          child.stderr.on('data', (data: Buffer) => emitter.emit('data', data.toString('utf8')))
          child.once('error', (error: Error) => emitter.emit('error', error))
          child.once('close', (code: number | null) => emitter.emit('close', code))
          return child
        }
      }

      let lastProgressBucket = -1
      client.on('progress', (progress: any) => {
        if (!progress || !progress.total) return
        const fraction = Math.max(0, Math.min(1, progress.task / progress.total))
        const bucket = Math.floor(fraction * 20)
        if (bucket === lastProgressBucket) return
        lastProgressBucket = bucket
        const label =
          progress.type === 'assets'
            ? 'Downloading assets'
            : progress.type === 'libraries'
              ? 'Downloading libraries'
              : progress.type === 'natives'
                ? 'Extracting natives'
                : progress.type === 'version-jar'
                  ? 'Downloading client jar'
                  : `Preparing ${progress.type}`
        task.progress(8 + fraction * 82, label)
        this.setState({ status: 'downloading', instanceId, message: label })
      })
      client.on('download-status', (status: any) => {
        if (status?.name) task.detail(`Downloading ${String(status.name).slice(0, 80)}`)
      })
      client.on('debug', (line: string) => {
        if (!line) return
        if (/\[MCLC\]:/.test(line) || /error|failed/i.test(line)) {
          this.pushLog('launcher', line.replace(/^\[MCLC\]:\s*/, ''))
        }
      })
      client.on('data', (data: Buffer) => {
        const text = data.toString()
        for (const line of text.split(/\r?\n/)) {
          if (line.trim()) this.pushLog('game', line)
        }
        if (this.state.status !== 'running') {
          this.setState({ status: 'running', instanceId, message: 'Game running' })
        }
      })
      client.on('error', (error: Error) => {
        if (!this.running && !this.launching) return
        this.pushLog('stderr', error.message)
        task.fail(error.message)
        this.setState({ status: 'error', instanceId, message: error.message })
      })
      client.on('close', (code: number | null) => {
        if (!this.running || this.running.instanceId !== instanceId) return
        const elapsed = Date.now() - this.running.startedAt
        this.finish(instanceId, code, elapsed)
      })

      const child = await client.launch(options as any)
      if (this.cancelRequested) {
        try {
          child?.kill()
        } catch {
          /* ignore */
        }
        this.launching = false
        this.cancelRequested = false
        this.pendingTaskId = null
        tasks.patch(task.id, {
          status: 'cancelled',
          detail: 'Cancelled by user',
          finishedAt: Date.now()
        })
        this.setState({ status: 'stopped', instanceId, message: 'Launch cancelled' })
        return
      }
      if (!child) {
        throw new Error('Minecraft did not start. Check the launcher log for details.')
      }
      this.running = {
        child,
        client,
        instanceId,
        startedAt: Date.now(),
        taskId: task.id
      }
      this.launching = false
      this.pendingTaskId = null
      task.progress(96, 'Starting game window')
      this.setState({ status: 'running', instanceId, message: 'Game running', startedAt: Date.now() })
      task.done('Game launched')

      const inst = this.config.getInstance(instanceId)
      if (inst) {
        const instances = this.config.get().instances.map((i) =>
          i.id === instanceId ? { ...i, lastPlayed: Date.now() } : i
        )
        this.config.setInstances(instances)
      }
    } catch (error) {
      this.launching = false
      const cancelled = this.cancelRequested
      this.cancelRequested = false
      this.pendingTaskId = null
      if (cancelled) {
        tasks.patch(task.id, {
          status: 'cancelled',
          detail: 'Cancelled by user',
          finishedAt: Date.now()
        })
        this.setState({ status: 'stopped', instanceId, message: 'Launch cancelled' })
        return
      }
      const message = error instanceof Error ? error.message : String(error)
      this.pushLog('stderr', message)
      task.fail(message)
      this.setState({ status: 'error', instanceId, message })
      throw error
    }
  }

  private async onlineAuthorization() {
    const session = await this.auth.getSession()
    return {
      access_token: session.accessToken,
      client_token: '0',
      uuid: session.uuid,
      name: session.name,
      user_properties: {},
      meta: { type: 'msa' as const }
    }
  }

  stop(): void {
    if (!this.running && this.launching) {
      this.cancelRequested = true
      this.pushLog('launcher', 'Launch cancelled by user')
      if (this.pendingTaskId) {
        tasks.patch(this.pendingTaskId, {
          status: 'cancelled',
          detail: 'Cancelled by user',
          finishedAt: Date.now()
        })
      }
      this.setState({
        status: 'stopped',
        instanceId: this.state.instanceId,
        message: 'Launch cancelled'
      })
      return
    }
    if (!this.running) return
    const { child, taskId, instanceId } = this.running
    try {
      child.kill()
    } catch {
      /* ignore */
    }
    tasks.patch(taskId, { status: 'cancelled', detail: 'Stopped by user', finishedAt: Date.now() })
    this.pushLog('launcher', 'Game stopped by user')
    this.finish(instanceId, null, Date.now() - this.running.startedAt, true)
  }

  private finish(instanceId: string, code: number | null, elapsed: number, stopped = false): void {
    const status: LaunchState['status'] = stopped ? 'stopped' : code === 0 || code === null ? 'exited' : 'error'
    this.running = null
    this.launching = false
    this.setState({ status, instanceId, code, message: stopped ? 'Game stopped' : `Game exited${code != null ? ` (${code})` : ''}` })
    if (elapsed > 0) {
      const instances = this.config.get().instances.map((i) =>
        i.id === instanceId ? { ...i, playTimeMs: (i.playTimeMs ?? 0) + elapsed, lastPlayed: Date.now() } : i
      )
      this.config.setInstances(instances)
    }
  }

  private pushLog(stream: LogLine['stream'], text: string): void {
    const line: LogLine = { id: randomUUID(), stream, text: text.slice(0, 2000), time: Date.now() }
    this.logs.push(line)
    if (this.logs.length > 3000) this.logs.shift()
    for (const win of BrowserWindow.getAllWindows()) {
      if (!win.isDestroyed()) win.webContents.send('game:log', line)
    }
  }

  private setState(state: LaunchState): void {
    this.state = state
    for (const win of BrowserWindow.getAllWindows()) {
      if (!win.isDestroyed()) win.webContents.send('launch:state', state)
    }
  }
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function splitArgs(input: string): string[] {
  const args: string[] = []
  const regex = /"([^"]*)"|'([^']*)'|(\S+)/g
  let match: RegExpExecArray | null
  while ((match = regex.exec(input))) {
    args.push(match[1] ?? match[2] ?? match[3])
  }
  return args
}
