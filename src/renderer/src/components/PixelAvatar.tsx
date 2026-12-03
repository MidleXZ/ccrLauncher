import { useMemo } from 'react'

const SKINS = ['#f3cba3', '#e3b087', '#c99065', '#9b6844', '#f0d2b6', '#7d5138']
const HAIRS = ['#231b15', '#4a3020', '#8b642f', '#c7c1cf', '#33253b', '#151515', '#b85c38']
const EYES = ['#2b3a55', '#356042', '#4b382a', '#38506b', '#4e3a63']
const SHIRTS = ['#3f7b5f', '#4b5c9d', '#8b4b5b', '#b56a3c', '#3c8fa8', '#6d4c9f', '#57714a']

function hashString(value: string): number {
  let hash = 2166136261
  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  return Math.abs(hash)
}

interface PixelAvatarProps {
  name: string
  className?: string
}

export default function PixelAvatar({ name, className = '' }: PixelAvatarProps): React.JSX.Element {
  const seed = useMemo(() => hashString(name || 'player'), [name])
  const skin = SKINS[seed % SKINS.length]
  const hair = HAIRS[(seed >> 3) % HAIRS.length]
  const eye = EYES[(seed >> 7) % EYES.length]
  const shirt = SHIRTS[(seed >> 11) % SHIRTS.length]
  const variant = (seed >> 5) % 4
  const beard = (seed >> 9) % 5 === 0
  const shade = 'rgba(80, 45, 24, 0.16)'
  const rects: React.JSX.Element[] = []

  // Head base
  rects.push(<rect key="base" x="0" y="1" width="8" height="7" fill={skin} />)
  // Hair cap
  rects.push(<rect key="hair-top" x="0" y="0" width="8" height="2" fill={hair} />)
  // Sideburns / fringe variants
  rects.push(<rect key="hair-l" x="0" y="2" width="1" height={variant === 0 ? 2 : 1} fill={hair} />)
  rects.push(<rect key="hair-r" x="7" y="2" width="1" height={variant === 1 ? 2 : 1} fill={hair} />)
  if (variant === 2) rects.push(<rect key="fringe" x="1" y="2" width="2" height="1" fill={hair} />)
  if (variant === 3) rects.push(<rect key="fringe2" x="5" y="2" width="2" height="1" fill={hair} />)
  // Brows
  rects.push(<rect key="brow-l" x="1" y="3" width="2" height="1" fill={hair} opacity="0.72" />)
  rects.push(<rect key="brow-r" x="5" y="3" width="2" height="1" fill={hair} opacity="0.72" />)
  // Eyes
  rects.push(<rect key="eye-l" x="2" y="4" width="1" height="1" fill="#f7f4f0" />)
  rects.push(<rect key="eye-r" x="5" y="4" width="1" height="1" fill="#f7f4f0" />)
  rects.push(<rect key="pupil-l" x="2" y="4" width="1" height="1" fill={eye} opacity="0.95" />)
  rects.push(<rect key="pupil-r" x="5" y="4" width="1" height="1" fill={eye} opacity="0.95" />)
  // Cheek shade
  rects.push(<rect key="shade-l" x="1" y="5" width="1" height="2" fill={shade} />)
  rects.push(<rect key="shade-r" x="6" y="5" width="1" height="2" fill={shade} />)
  // Nose
  rects.push(<rect key="nose" x="3" y="5" width="2" height="1" fill="rgba(95, 55, 32, 0.28)" />)
  // Mouth
  rects.push(<rect key="mouth" x="3" y="6" width="2" height="1" fill="rgba(92, 42, 38, 0.8)" />)
  if (beard) {
    rects.push(<rect key="beard" x="1" y="6" width="6" height="1" fill={hair} opacity="0.85" />)
    rects.push(<rect key="mouth-cut" x="3" y="6" width="2" height="1" fill="rgba(120, 55, 45, 0.9)" />)
    rects.push(<rect key="beard2" x="2" y="7" width="4" height="1" fill={hair} opacity="0.65" />)
  }
  // Shirt collar hint at bottom
  rects.push(<rect key="shirt" x="0" y="7" width="8" height="1" fill={shirt} opacity="0.9" />)
  rects.push(<rect key="collar" x="3" y="7" width="2" height="1" fill="rgba(255,255,255,0.25)" />)

  return (
    <div className={`avatar ${className}`} style={{ background: shirt }}>
      <svg viewBox="0 0 8 8" shapeRendering="crispEdges" aria-hidden="true">
        {rects}
      </svg>
    </div>
  )
}
