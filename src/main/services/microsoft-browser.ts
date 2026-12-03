import { BrowserWindow, safeStorage } from 'electron'
import { createHash, randomBytes, randomUUID } from 'crypto'
import type { AuthState } from '../../shared/types'
import type { ConfigStore } from '../config'

const AUTHORIZE_URL = 'https://login.live.com/oauth20_authorize.srf'
const TOKEN_URL = 'https://login.live.com/oauth20_token.srf'
const XBL_AUTH_URL = 'https://user.auth.xboxlive.com/user/authenticate'
const XSTS_AUTH_URL = 'https://xsts.auth.xboxlive.com/xsts/authorize'
const MINECRAFT_LOGIN_URL = 'https://api.minecraftservices.com/authentication/login_with_xbox'
const MINECRAFT_PROFILE_URL = 'https://api.minecraftservices.com/minecraft/profile'
const REDIRECT_URI = 'https://login.microsoftonline.com/common/oauth2/nativeclient'
const SCOPE = 'offline_access xboxlive.signin xboxlive.offline_access'

const XSTS_ERRORS: Record<number, string> = {
  2148916233: 'This Microsoft account has no Xbox profile. Create one at xbox.com and try again.',
  2148916235: 'Xbox Live is not available in your country.',
  2148916236: 'This account needs adult verification on Xbox.',
  2148916237: 'This account needs adult verification on Xbox.',
  2148916238: 'This is a child account. Add it to a family group on Xbox first.'
}

interface OAuthTokens {
  access_token: string
  refresh_token?: string
  expires_in?: number
  error?: string
  error_description?: string
}

export interface MinecraftSession {
  accessToken: string
  uuid: string
  name: string
  expiresAt: number
}

/** Microsoft OAuth PKCE and Xbox/Minecraft exchange, implemented independently. */
export class MicrosoftAuth {
  private session: MinecraftSession | null = null
  private pending = false
  private cancelled = false
  private authWindow: BrowserWindow | null = null

  constructor(private config: ConfigStore) {}

  private clientId(): string {
    return (process.env.CCR_MICROSOFT_CLIENT_ID ?? '').trim()
  }

  isConfigured(): boolean {
    return this.clientId().length > 0
  }

  async startSignIn(emit: (state: AuthState) => void, parent?: BrowserWindow | null): Promise<void> {
    const clientId = this.clientId()
    if (!clientId) {
      emit({
        status: 'error',
        message: 'Microsoft sign-in is unavailable. Configure CCR_MICROSOFT_CLIENT_ID with your own approved client ID.'
      })
      return
    }
    if (!safeStorage.isEncryptionAvailable()) {
      emit({
        status: 'error',
        message: 'Secure storage is unavailable on this system. Microsoft sign-in cannot safely remember your account.'
      })
      return
    }
    if (this.pending) return

    this.pending = true
    this.cancelled = false
    try {
      const verifier = randomBytes(96).toString('base64url')
      const challenge = createHash('sha256').update(verifier).digest('base64url')
      const state = randomBytes(32).toString('base64url')
      emit({ status: 'waiting', message: 'Complete sign-in in the Microsoft login window.' })

      const code = await this.getAuthorizationCode(clientId, verifier, challenge, state, parent)
      const tokens = await postForm<OAuthTokens>(TOKEN_URL, {
        client_id: clientId,
        grant_type: 'authorization_code',
        redirect_uri: REDIRECT_URI,
        scope: SCOPE,
        code,
        code_verifier: verifier
      })
      await this.finish(tokens)
      emit({ status: 'success' })
    } catch (error) {
      emit({
        status: this.cancelled ? 'cancelled' : 'error',
        message: this.cancelled ? undefined : error instanceof Error ? error.message : String(error)
      })
    } finally {
      this.authWindow = null
      this.pending = false
      this.cancelled = false
    }
  }

  cancel(): void {
    this.cancelled = true
    if (this.authWindow && !this.authWindow.isDestroyed()) this.authWindow.close()
  }

  signOut(): void {
    this.session = null
    this.config.clearOnlineAccount()
  }

  /** Refresh Microsoft credentials and exchange them for a current Minecraft session. */
  async getSession(): Promise<MinecraftSession> {
    if (this.session && this.session.expiresAt - 60_000 > Date.now()) return this.session
    const profile = this.config.get().profile
    if (profile.mode !== 'online' || !profile.refreshTokenEnc) {
      throw new Error('Sign in with Microsoft in Settings to use online mode.')
    }
    const clientId = this.clientId()
    if (!clientId) throw new Error('Microsoft sign-in is unavailable because CCR_MICROSOFT_CLIENT_ID is not configured.')

    const refreshToken = decrypt(profile.refreshTokenEnc)
    const tokens = await postForm<OAuthTokens>(TOKEN_URL, {
      grant_type: 'refresh_token',
      client_id: clientId,
      scope: SCOPE,
      refresh_token: refreshToken
    })
    const session = await this.exchange(tokens.access_token)
    this.session = session
    this.config.setOnlineAccount({
      username: session.name,
      uuid: session.uuid,
      refreshTokenEnc: encrypt(tokens.refresh_token ?? refreshToken)
    })
    return session
  }

  private async getAuthorizationCode(
    clientId: string,
    verifier: string,
    challenge: string,
    expectedState: string,
    parent?: BrowserWindow | null
  ): Promise<string> {
    const authorize = new URL(AUTHORIZE_URL)
    authorize.searchParams.set('client_id', clientId)
    authorize.searchParams.set('redirect_uri', REDIRECT_URI)
    authorize.searchParams.set('response_type', 'code')
    authorize.searchParams.set('response_mode', 'query')
    authorize.searchParams.set('scope', SCOPE)
    authorize.searchParams.set('code_challenge', challenge)
    authorize.searchParams.set('code_challenge_method', 'S256')
    authorize.searchParams.set('state', expectedState)
    authorize.searchParams.set('prompt', 'select_account')

    const authWindow = new BrowserWindow({
      ...(parent && !parent.isDestroyed() ? { parent, modal: true } : {}),
      title: 'Sign in with Microsoft',
      width: 520,
      height: 720,
      minWidth: 420,
      minHeight: 560,
      show: false,
      autoHideMenuBar: true,
      webPreferences: {
        nodeIntegration: false,
        contextIsolation: true,
        sandbox: true,
        partition: `ccr-auth-${randomUUID()}`
      }
    })
    this.authWindow = authWindow
    authWindow.webContents.setWindowOpenHandler(({ url }) => {
      // Do not let the login window spawn untrusted popups; Microsoft can keep
      // the flow in this isolated auth window.
      if (url.startsWith('https://login.live.com/') || url.startsWith('https://login.microsoftonline.com/')) {
        void authWindow.loadURL(url)
      }
      return { action: 'deny' }
    })

    return new Promise<string>((resolve, reject) => {
      let settled = false
      const timeout = setTimeout(() => finish(new Error('Microsoft sign-in timed out. Please try again.')), 10 * 60_000)
      const cleanup = (): void => {
        clearTimeout(timeout)
        authWindow.webContents.removeListener('will-navigate', onNavigate)
        authWindow.webContents.removeListener('will-redirect', onNavigate)
        authWindow.removeListener('closed', onClosed)
      }
      const finish = (error?: Error, code?: string): void => {
        if (settled) return
        settled = true
        cleanup()
        if (!authWindow.isDestroyed()) authWindow.destroy()
        if (error) reject(error)
        else resolve(code!)
      }
      const onNavigate = (event: Electron.Event, url: string): void => {
        let redirected: URL
        try {
          redirected = new URL(url)
        } catch {
          return
        }
        if (redirected.origin !== new URL(REDIRECT_URI).origin || redirected.pathname !== new URL(REDIRECT_URI).pathname) {
          return
        }
        event.preventDefault()
        if (redirected.searchParams.get('state') !== expectedState) {
          finish(new Error('Microsoft sign-in state did not match. Please try again.'))
          return
        }
        const error = redirected.searchParams.get('error')
        if (error) {
          finish(new Error(redirected.searchParams.get('error_description') ?? `Microsoft sign-in failed (${error}).`))
          return
        }
        const code = redirected.searchParams.get('code')
        if (!code) {
          finish(new Error('Microsoft returned no authorization code. Please try again.'))
          return
        }
        finish(undefined, code)
      }
      const onClosed = (): void => {
        if (!settled) {
          this.cancelled = true
          finish(new Error('Microsoft sign-in window was closed.'))
        }
      }

      authWindow.webContents.on('will-navigate', onNavigate)
      authWindow.webContents.on('will-redirect', onNavigate)
      authWindow.once('closed', onClosed)
      authWindow.once('ready-to-show', () => {
        if (!authWindow.isDestroyed()) authWindow.show()
      })
      void authWindow.loadURL(authorize.toString()).catch((error: unknown) => {
        finish(error instanceof Error ? error : new Error(String(error)))
      })
    })
  }

  private async finish(tokens: OAuthTokens): Promise<void> {
    if (!tokens.access_token) {
      throw new Error(tokens.error_description ?? tokens.error ?? 'Microsoft did not return an access token.')
    }
    if (!tokens.refresh_token) throw new Error('Microsoft did not return a refresh token. Please try again.')
    const session = await this.exchange(tokens.access_token)
    this.session = session
    this.config.setOnlineAccount({
      username: session.name,
      uuid: session.uuid,
      refreshTokenEnc: encrypt(tokens.refresh_token)
    })
    this.config.setOnboarded(true)
  }

  private async exchange(msAccessToken: string): Promise<MinecraftSession> {
    const xbl = await postJson<{ Token: string }>(
      XBL_AUTH_URL,
      {
        Properties: {
          AuthMethod: 'RPS',
          SiteName: 'user.auth.xboxlive.com',
          RpsTicket: `d=${msAccessToken}`
        },
        RelyingParty: 'http://auth.xboxlive.com',
        TokenType: 'JWT'
      },
      'Xbox Live sign-in failed.'
    )
    const xsts = await postJson<{ Token: string; DisplayClaims: { xui: { uhs: string }[] } }>(
      XSTS_AUTH_URL,
      {
        Properties: { SandboxId: 'RETAIL', UserTokens: [xbl.Token] },
        RelyingParty: 'rp://api.minecraftservices.com/',
        TokenType: 'JWT'
      },
      'Xbox authorization failed.',
      XSTS_ERRORS
    )
    const userHash = xsts.DisplayClaims?.xui?.[0]?.uhs
    if (!userHash) throw new Error('Xbox authorization returned no user identifier.')
    const minecraft = await postJson<{ access_token: string; expires_in: number }>(
      MINECRAFT_LOGIN_URL,
      { identityToken: `XBL3.0 x=${userHash};${xsts.Token}` },
      'Minecraft sign-in failed.'
    )
    const profileResponse = await fetch(MINECRAFT_PROFILE_URL, {
      headers: { Authorization: `Bearer ${minecraft.access_token}` }
    })
    if (profileResponse.status === 404) {
      throw new Error('This Microsoft account does not own Minecraft Java Edition.')
    }
    if (!profileResponse.ok) {
      throw new Error(`Could not load your Minecraft profile (HTTP ${profileResponse.status}).`)
    }
    const profile = (await profileResponse.json()) as { id: string; name: string }
    return {
      accessToken: minecraft.access_token,
      uuid: formatUuid(profile.id),
      name: profile.name,
      expiresAt: Date.now() + minecraft.expires_in * 1000
    }
  }
}

function encrypt(value: string): string {
  return safeStorage.encryptString(value).toString('base64')
}

function decrypt(value: string): string {
  return safeStorage.decryptString(Buffer.from(value, 'base64'))
}

function formatUuid(id: string): string {
  const hex = id.replace(/-/g, '')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

async function postForm<T>(url: string, body: Record<string, string>): Promise<T> {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(body)
  })
  const json = (await response.json().catch(() => ({}))) as OAuthTokens
  if (!response.ok) {
    throw new Error(json.error_description ?? json.error ?? `Microsoft returned HTTP ${response.status}.`)
  }
  return json as T
}

async function postJson<T>(
  url: string,
  body: unknown,
  failure: string,
  knownErrors?: Record<number, string>
): Promise<T> {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'x-xbl-contract-version': '1' },
    body: JSON.stringify(body)
  })
  const json = (await response.json().catch(() => ({}))) as {
    XErr?: number
    Message?: string
    XErrMessage?: string
  }
  if (!response.ok) {
    const known = json.XErr !== undefined ? knownErrors?.[json.XErr] : undefined
    throw new Error(
      known ?? json.XErrMessage ?? json.Message ?? `${failure} (HTTP ${response.status}${json.XErr ? `, code ${json.XErr}` : ''})`
    )
  }
  return json as T
}
