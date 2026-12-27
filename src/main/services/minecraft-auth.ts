import { spawn, type ChildProcessWithoutNullStreams } from 'child_process'
import { createInterface } from 'readline'
import { existsSync } from 'fs'
import { join } from 'path'
import { app, safeStorage } from 'electron'
import type { AuthState } from '../../shared/types'
import type { ConfigStore } from '../config'
import { detectJava } from './java'

const BRIDGE_CLASS = 'com.midlexz.ccr.auth.MinecraftAuthBridge'
const BRIDGE_JAR = 'ccr-auth-helper-0.1.0.jar'

interface DeviceCodeMessage {
  type: 'device_code'
  userCode: string
  verificationUri: string
  expiresAt: number
}

interface SessionMessage {
  type: 'success'
  accessToken: string
  expiresAt: number
  uuid: string
  name: string
  authData: Record<string, unknown>
}

type BridgeMessage = DeviceCodeMessage | SessionMessage | { type: 'error'; message: string }

export interface MinecraftSession {
  accessToken: string
  uuid: string
  name: string
  expiresAt: number
}

/** Runs the official MinecraftAuth Java API in a small helper process. */
export class MinecraftAuthService {
  private session: MinecraftSession | null = null
  private child: ChildProcessWithoutNullStreams | null = null
  private pending: Promise<void> | null = null
  private state: AuthState = { status: 'idle' }
  private cancelled = false

  constructor(private config: ConfigStore) {}

  isConfigured(): boolean {
    return existsSync(join(this.helperLibDir(), BRIDGE_JAR))
  }

  /** The last state of the sign-in, for the native UI, which polls. */
  getState(): AuthState {
    return this.state
  }

  async startSignIn(listener: (state: AuthState) => void): Promise<void> {
    // A second click joins the sign-in that is running. One that was just
    // cancelled has to end first.
    while (this.pending) {
      if (!this.cancelled) return this.pending
      await this.pending
    }
    this.pending = this.signIn((state) => {
      this.state = state
      listener(state)
    }).finally(() => {
      this.pending = null
    })
    return this.pending
  }

  private async signIn(emit: (state: AuthState) => void): Promise<void> {
    if (!this.isConfigured()) {
      emit({ status: 'error', message: 'MinecraftAuth helper is missing. Reinstall ccrLauncher or rebuild its auth helper.' })
      return
    }
    if (!safeStorage.isEncryptionAvailable()) {
      emit({ status: 'error', message: 'Secure storage is unavailable. CCR cannot safely save a Microsoft login on this system.' })
      return
    }
    this.cancelled = false
    emit({ status: 'starting' })
    try {
      const result = await this.runHelper('login', undefined, (deviceCode) => {
        emit({
          status: 'waiting',
          userCode: deviceCode.userCode,
          verificationUri: deviceCode.verificationUri,
          message: 'Enter the code in Microsoft’s sign-in page to continue.'
        })
      })
      await this.saveAccount(result)
      this.config.setOnboarded(true)
      emit({ status: 'success' })
    } catch (error) {
      emit({
        status: this.cancelled ? 'cancelled' : 'error',
        message: this.cancelled ? undefined : error instanceof Error ? error.message : String(error)
      })
    } finally {
      this.child = null
    }
  }

  cancel(): void {
    if (!this.pending) return
    this.cancelled = true
    this.child?.kill()
  }

  signOut(): void {
    this.session = null
    this.config.clearOnlineAccount()
  }

  async getSession(): Promise<MinecraftSession> {
    if (this.session && this.session.expiresAt - 60_000 > Date.now()) return this.session
    const profile = this.config.get().profile
    if (profile.mode !== 'online' || !profile.authDataEnc) {
      throw new Error('Sign in with Microsoft from Settings to refresh your Minecraft session.')
    }
    if (!safeStorage.isEncryptionAvailable()) {
      throw new Error('Secure storage is unavailable; sign in with Microsoft again from Settings.')
    }

    const savedAuth = JSON.parse(decrypt(profile.authDataEnc)) as Record<string, unknown>
    const session = await this.runHelper('session', savedAuth)
    await this.saveAccount(session)
    return this.session!
  }

  private async saveAccount(result: SessionMessage): Promise<void> {
    const oldSkinUrl = this.config.get().profile.skinUrl
    const skinUrl = await this.fetchActiveSkinUrl(result.accessToken).catch(() => undefined)
    this.session = {
      accessToken: result.accessToken,
      uuid: result.uuid,
      name: result.name,
      expiresAt: result.expiresAt
    }
    this.config.setOnlineAccount({
      username: result.name,
      uuid: result.uuid,
      authDataEnc: encrypt(JSON.stringify(result.authData)),
      ...(skinUrl || oldSkinUrl ? { skinUrl: skinUrl ?? oldSkinUrl } : {})
    })
  }

  private async fetchActiveSkinUrl(accessToken: string): Promise<string | undefined> {
    const response = await fetch('https://api.minecraftservices.com/minecraft/profile', {
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(8_000)
    })
    if (!response.ok) return undefined
    const profile = (await response.json()) as {
      skins?: Array<{ url?: string; state?: string }>
    }
    const active = profile.skins?.find((skin) => skin.state === 'ACTIVE' && skin.url) ?? profile.skins?.[0]
    if (!active?.url) return undefined
    try {
      const texture = new URL(active.url)
      if (texture.hostname !== 'textures.minecraft.net') return undefined
      texture.protocol = 'https:'
      return texture.toString()
    } catch {
      return undefined
    }
  }

  private helperLibDir(): string {
    return app.isPackaged
      ? join(process.resourcesPath, 'auth-helper', 'lib')
      : join(app.getAppPath(), 'auth-helper', 'runtime', 'lib')
  }

  private async runHelper(
    mode: 'login' | 'session',
    authData?: Record<string, unknown>,
    onDeviceCode?: (message: DeviceCodeMessage) => void
  ): Promise<SessionMessage> {
    const java = await detectJava(this.config.get().settings.javaPath)
    if (!java.found) throw new Error('Java is required for Microsoft sign-in. Install Java 8 or later and try again.')
    if (mode === 'login' && this.cancelled) throw new Error('Sign-in was cancelled.')
    const libDir = this.helperLibDir()
    if (!existsSync(join(libDir, BRIDGE_JAR))) throw new Error('MinecraftAuth helper files are missing.')

    return new Promise<SessionMessage>((resolve, reject) => {
      const child = spawn(
        java.path,
        ['-cp', join(libDir, '*'), BRIDGE_CLASS, mode],
        { cwd: this.config.userData, windowsHide: true, stdio: 'pipe' }
      )
      this.child = child
      let stderr = ''
      let result: SessionMessage | null = null
      let failure: Error | null = null
      let settled = false
      const lines = createInterface({ input: child.stdout })

      const failAndStop = (error: Error): void => {
        failure = error
        child.kill()
      }

      lines.on('line', (line) => {
        let message: BridgeMessage
        try {
          message = JSON.parse(line) as BridgeMessage
        } catch {
          failAndStop(new Error('MinecraftAuth returned an invalid response.'))
          return
        }
        if (message.type === 'device_code') {
          onDeviceCode?.(message)
        } else if (message.type === 'success') {
          result = message
        } else if (message.type === 'error') {
          failAndStop(new Error(message.message || 'Microsoft sign-in failed.'))
        }
      })
      child.stderr.on('data', (data: Buffer) => {
        stderr = `${stderr}${data.toString('utf8')}`.slice(-4000)
      })
      child.once('error', (error) => {
        if (settled) return
        settled = true
        reject(error)
      })
      child.once('close', (code) => {
        if (settled) return
        settled = true
        this.child = null
        if (result) resolve(result)
        else reject(failure ?? new Error(stderr.trim() || `MinecraftAuth exited (${code ?? 'unknown'}).`))
      })

      if (authData) child.stdin.end(`${JSON.stringify(authData)}\n`)
      else child.stdin.end()
    })
  }
}

function encrypt(value: string): string {
  return safeStorage.encryptString(value).toString('base64')
}

function decrypt(value: string): string {
  return safeStorage.decryptString(Buffer.from(value, 'base64'))
}
