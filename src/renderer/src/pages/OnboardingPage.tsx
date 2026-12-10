import { useState } from 'react'
import { Minus, ShieldCheck, Square, UserRound, X } from 'lucide-react'
import { useStore } from '../store'
import BackgroundVideo from '../components/BackgroundVideo'
import BrandMark from '../components/BrandMark'
import LiquidGlassFrame from '../components/LiquidGlassFrame'
import MicrosoftSignIn from '../components/MicrosoftSignIn'

type Choice = 'online' | 'offline' | null

const USERNAME_PATTERN = /^[A-Za-z0-9_]{3,16}$/

export default function OnboardingPage(): React.JSX.Element {
  const config = useStore((state) => state.config)
  const onlineAvailable = useStore((state) => state.onlineAvailable)
  const completeOfflineSetup = useStore((state) => state.completeOfflineSetup)
  const [choice, setChoice] = useState<Choice>(onlineAvailable ? null : 'offline')
  const [name, setName] = useState(config?.profile.username ?? 'Player')
  const [saving, setSaving] = useState(false)
  const valid = USERNAME_PATTERN.test(name.trim())

  const submitOffline = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault()
    if (!valid || saving) return
    setSaving(true)
    await completeOfflineSetup(name.trim())
    setSaving(false)
  }

  return (
    <div className="onboarding">
      <BackgroundVideo />
      <div className="background-shade" />
      <div className="onboarding-bar">
        <div className="onboarding-bar-drag" />
        <div className="window-controls">
          <button className="window-control" onClick={() => window.api.minimizeWindow()} aria-label="Minimize">
            <Minus />
          </button>
          <button className="window-control" onClick={() => window.api.toggleMaximizeWindow()} aria-label="Maximize">
            <Square />
          </button>
          <button className="window-control close" onClick={() => window.api.closeWindow()} aria-label="Close">
            <X />
          </button>
        </div>
      </div>

      <LiquidGlassFrame className="onboarding-card" variant="card">
        <header className="onboarding-head">
          <BrandMark className="onboarding-brand" />
          <span className="onboarding-kicker">Welcome to ccrLauncher</span>
          {onlineAvailable ? (
            <>
              <h1>How do you want to play?</h1>
              <p>Pick a mode to get started. You can switch later in Settings.</p>
            </>
          ) : (
            <>
              <h1>Choose your username</h1>
              <p>Pick the name you'll play with. You can change it later in Settings.</p>
            </>
          )}
        </header>

        {choice === null && onlineAvailable && (
          <div className="onboarding-choices">
            <button className="onboarding-choice" onClick={() => setChoice('online')}>
              <span className="onboarding-choice-icon">
                <ShieldCheck />
              </span>
              <strong>Online mode</strong>
              <span>
                Sign in with the Microsoft account that owns Minecraft Java Edition. Your own name and skin
                carry into the game, and online servers accept you.
              </span>
            </button>
            <button className="onboarding-choice" onClick={() => setChoice('offline')}>
              <span className="onboarding-choice-icon">
                <UserRound />
              </span>
              <strong>Offline mode</strong>
              <span>
                Play without signing in and pick any username. Servers that require online accounts will not
                accept offline players.
              </span>
            </button>
          </div>
        )}

        {choice === 'online' && <MicrosoftSignIn onBack={() => setChoice(null)} />}

        {choice === 'offline' && (
          <form className="onboarding-offline" onSubmit={submitOffline}>
            <div className="field">
              <label className="field-label" htmlFor="onboarding-username">
                Username
                <span className="faint">3–16 letters, numbers or _</span>
              </label>
              <input
                id="onboarding-username"
                className="input"
                value={name}
                maxLength={16}
                spellCheck={false}
                autoFocus
                onChange={(event) => setName(event.target.value)}
              />
            </div>
            <div className="onboarding-actions">
              {onlineAvailable && (
                <button type="button" className="btn" onClick={() => setChoice(null)}>
                  Back
                </button>
              )}
              <button type="submit" className="btn btn-primary" disabled={!valid || saving}>
                Continue
              </button>
            </div>
          </form>
        )}
      </LiquidGlassFrame>
    </div>
  )
}
