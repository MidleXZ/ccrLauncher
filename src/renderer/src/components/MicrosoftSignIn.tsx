import { useEffect } from 'react'
import { Loader2, RotateCcw, TriangleAlert } from 'lucide-react'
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

  return (
    <div className="ms-signin">
      {authState.status === 'waiting' ? (
        <div className="ms-signin-waiting">
          <Loader2 className="spin" />
          {authState.message ?? 'Complete sign-in in the Microsoft login window…'}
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
          <Loader2 className="spin" /> Opening Microsoft sign-in…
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
