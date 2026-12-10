import { createElement, type CSSProperties, type ReactNode } from 'react'

type FrameTag = 'div' | 'section' | 'article' | 'aside'

interface LiquidGlassFrameProps {
  as?: FrameTag
  children: ReactNode
  className?: string
  style?: CSSProperties
  variant?: 'card' | 'bare'
  glow?: boolean
}

/**
 * Liquid-glass surface. The frame paints a frosted body, a soft specular
 * sweep and an optional aurora glow behind whatever content is placed inside.
 */
export default function LiquidGlassFrame({
  as = 'div',
  children,
  className = '',
  style,
  variant = 'card',
  glow = true
}: LiquidGlassFrameProps): React.JSX.Element {
  return createElement(
    as,
    {
      className: `lg-frame lg-frame--${variant} ${className}`.trim(),
      style
    },
    <span className="lg-frame__sheen" aria-hidden="true" key="sheen" />,
    glow ? <span className="lg-frame__glow" aria-hidden="true" key="glow" /> : null,
    <span className="lg-frame__inner" key="inner">
      {children}
    </span>
  )
}
