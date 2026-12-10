import { useRef, useState, type CSSProperties } from 'react'

interface LiquidSliderProps {
  value: number
  min: number
  max: number
  step?: number
  onChange: (value: number) => void
  onCommit?: () => void
  ariaLabel: string
  disabled?: boolean
  className?: string
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value))
}

/**
 * A chunky liquid-glass range control. The native range input sits invisibly
 * on top so keyboard navigation, dragging and screen readers keep working.
 */
export default function LiquidSlider({
  value,
  min,
  max,
  step = 1,
  onChange,
  onCommit,
  ariaLabel,
  disabled = false,
  className = ''
}: LiquidSliderProps): React.JSX.Element {
  const [active, setActive] = useState(false)
  const [wobble, setWobble] = useState(0)
  const lastX = useRef<number | null>(null)
  const range = max - min || 1
  const progress = clamp01((value - min) / range)

  const commit = (): void => {
    if (onCommit) onCommit()
  }

  return (
    <div
      className={`liquid-slider ${active ? 'is-active' : ''} ${disabled ? 'is-disabled' : ''} ${className}`.trim()}
      style={
        {
          '--ls-value': progress,
          '--ls-wobble': wobble
        } as CSSProperties
      }
      onPointerMove={(event) => {
        if (!active || lastX.current === null) return
        const delta = Math.abs(event.clientX - lastX.current)
        lastX.current = event.clientX
        setWobble(Math.min(14, delta))
      }}
      onPointerUp={() => {
        lastX.current = null
        setActive(false)
        setWobble(0)
        commit()
      }}
      onPointerCancel={() => {
        lastX.current = null
        setActive(false)
        setWobble(0)
      }}
    >
      <div className="liquid-slider__track">
        <div className="liquid-slider__liquid" aria-hidden="true">
          <span className="liquid-slider__fill" />
          <span className="liquid-slider__blob" />
        </div>
        <span className="liquid-slider__thumb" aria-hidden="true">
          <span className="liquid-slider__thumb-shine" />
        </span>
      </div>
      <input
        className="liquid-slider__input"
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        aria-label={ariaLabel}
        onChange={(event) => onChange(Number(event.target.value))}
        onPointerDown={(event) => {
          lastX.current = event.clientX
          setActive(true)
        }}
        onKeyUp={commit}
        onBlur={commit}
      />
    </div>
  )
}
