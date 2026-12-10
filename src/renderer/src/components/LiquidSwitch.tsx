import { useState, type CSSProperties } from 'react'

interface LiquidSwitchProps {
  checked: boolean
  onChange: (checked: boolean) => void
  ariaLabel: string
  disabled?: boolean
  size?: 'sm' | 'md'
  className?: string
}

/**
 * Liquid-glass toggle switch. A gooey accent bead travels with the glass
 * thumb and briefly stretches while the control is pressed.
 */
export default function LiquidSwitch({
  checked,
  onChange,
  ariaLabel,
  disabled = false,
  size = 'md',
  className = ''
}: LiquidSwitchProps): React.JSX.Element {
  const [pressed, setPressed] = useState(false)

  const release = (): void => setPressed(false)

  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      disabled={disabled}
      className={`liquid-switch liquid-switch--${size} ${checked ? 'is-on' : ''} ${pressed ? 'is-pressed' : ''} ${className}`.trim()}
      style={{ '--sw-state': checked ? 1 : 0 } as CSSProperties}
      onPointerDown={() => setPressed(true)}
      onPointerUp={release}
      onPointerLeave={release}
      onPointerCancel={release}
      onClick={() => onChange(!checked)}
    >
      <span className="liquid-switch__track" aria-hidden="true">
        <span className="liquid-switch__fill" />
        <span className="liquid-switch__goo">
          <span className="liquid-switch__fill-blob" />
          <span className="liquid-switch__bead" />
        </span>
        <span className="liquid-switch__thumb" />
        <span className="liquid-switch__shine" />
      </span>
    </button>
  )
}
