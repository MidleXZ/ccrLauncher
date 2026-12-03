import { useEffect, useState } from 'react'
import { Copy, ExternalLink, Loader2, RotateCcw, TriangleAlert } from 'lucide-react'
import { useStore } from '../store'

export default function MicrosoftSignIn({
  onBack,
  onDone
}: {
  onBack: () => void
  onDone?: () => void
}): React.JSX.Element {
  const authState = useStore((state) => state.authState)
  const start = useStore((state) => state.startMicrosoftSignIn)
  const cancel = useStore((state) => state.cancelMicrosoftSignIn)
  const toast = useStore((state) => state.toast)
  const username = useStore((state) => state.config?.profile.username)
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    void start()
  }, [start])

  useEffect(() => {
    if (authState.status !== 'success') return
    toast('success', 'Signed in with Microsoft', `Playing as ${username ?? 'your account'}.`)
    onDone?.()
  }, [authState.status, onDone, toast, username])

  const goBack = (): void => {
    void cancel()
    onBack()
  }

  const copyCode = async (): Promise<void> => {
    if (!authState.userCode) return
    try {
      await navigator.clipboard.writeText(authState.userCode)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1600)
    } catch {
      toast('error', 'Could not copy the code', 'Select the code and copy it manually.')
    }
  }

  return (
    <div className="ms-signin">
      {authState.status === 'waiting' && authState.userCode ? (
        <>
          <ol className="ms-signin-steps">
            <li>Open the Microsoft verification page.</li>
            <li>Enter the code below and approve sign-in.</li>
          </ol>
          <button className="ms-code" onClick={() => void copyCode()} aria-label="Copy sign-in code">
            <span>{authState.userCode}</span>
            <Copy />
            {copied ? 'Copied' : 'Copy'}
          </button>
          <div className="ms-signin-actions">
            <button
              className="btn btn-accent"
              onClick={() => authState.verificationUri && void window.api.openExternal(authState.verificationUri)}
            >
              <ExternalLink /> Open Microsoft page
            </button>
            <span className="faint ms-signin-wait">
              <Loader2 className="spin" /> Waiting for approval…
            </span>
          </div>
        </>
      ) : authState.status === 'waiting' ? (
        <div className="ms-signin-waiting">
          <Loader2 className="spin" /> {authState.message ?? 'Requesting a device code…'}
        </div>
      ) : authState.status === 'error' || authState.status === 'cancelled' ? (
        <>
          <div className="notice warn">
            <TriangleAlert />
            <span>{authState.status === 'cancelled' ? 'Sign-in was cancelled.' : authState.message}</span>
          </div>
          <div className="ms-signin-actions">
            <button className="btn" onClick={() => void start()}>
              <RotateCcw /> Try again
            </button>
          </div>
        </>
      ) : (
        <div className="ms-signin-waiting">
          <Loader2 className="spin" /> Requesting a Microsoft device code…
        </div>
      )}

      <div className="ms-signin-footer">
        <button type="button" className="text-link" onClick={goBack}>
          Back
        </button>
      </div>
    </div>
  )
}
