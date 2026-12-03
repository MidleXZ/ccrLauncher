import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react'
import { useStore } from '../store'

export default function Toasts(): React.JSX.Element {
  const toasts = useStore((state) => state.toasts)
  const dismiss = useStore((state) => state.dismissToast)

  return (
    <div className="toasts" aria-live="polite">
      {toasts.map((toast) => (
        <div key={toast.id} className={`toast ${toast.tone}`}>
          <div className="toast-icon">
            {toast.tone === 'success' && <CheckCircle2 />}
            {toast.tone === 'error' && <AlertCircle />}
            {toast.tone === 'info' && <Info />}
          </div>
          <div className="toast-body">
            <strong>{toast.title}</strong>
            {toast.message && <p>{toast.message}</p>}
          </div>
          <button className="toast-close" onClick={() => dismiss(toast.id)} aria-label="Dismiss">
            <X />
          </button>
        </div>
      ))}
    </div>
  )
}
