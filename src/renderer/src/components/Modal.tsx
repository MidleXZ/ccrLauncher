import { useEffect } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'

interface ModalProps {
  title?: string
  subtitle?: string
  onClose: () => void
  children: React.ReactNode
  footer?: React.ReactNode
  size?: 'default' | 'wide' | 'xwide'
  className?: string
  hideHead?: boolean
}

export default function Modal({
  title,
  subtitle,
  onClose,
  children,
  footer,
  size = 'default',
  className = '',
  hideHead = false
}: ModalProps): React.JSX.Element {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  return createPortal(
    <div
      className="modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div
        className={`modal ${size === 'wide' ? 'wide' : ''} ${size === 'xwide' ? 'xwide' : ''} ${className}`}
        role="dialog"
        aria-modal="true"
        aria-label={title ?? 'Dialog'}
      >
        {!hideHead && (
          <div className="modal-head">
            <div>
              <h2>{title}</h2>
              {subtitle && <p>{subtitle}</p>}
            </div>
            <button className="modal-close" onClick={onClose} aria-label="Close dialog">
              <X />
            </button>
          </div>
        )}
        {hideHead && (
          <button
            className="modal-close"
            onClick={onClose}
            aria-label="Close dialog"
            style={{ position: 'absolute', right: 16, top: 16, zIndex: 5 }}
          >
            <X />
          </button>
        )}
        {children}
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>,
    document.body
  )
}
