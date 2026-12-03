import cover261 from '../assets/covers/26.1.png'
import cover117 from '../assets/covers/1.17.png'
import cover118 from '../assets/covers/1.18.png'
import cover119 from '../assets/covers/1.19.png'
import cover120 from '../assets/covers/1.20.png'
import cover121 from '../assets/covers/1.21.png'
import cover1216 from '../assets/covers/1.21.6.png'
import coverOther from '../assets/covers/other.png'

export const VERSION_COVERS: { version: string; image: string; label: string }[] = [
  { version: '26.1', image: cover261, label: 'Tiny Takeover' },
  { version: '1.21.6', image: cover1216, label: 'Chase the Skies' },
  { version: '1.21', image: cover121, label: 'Tricky Trials' },
  { version: '1.20', image: cover120, label: 'Trails & Tales' },
  { version: '1.19', image: cover119, label: 'The Wild Update' },
  { version: '1.18', image: cover118, label: 'Caves & Cliffs' },
  { version: '1.17', image: cover117, label: 'Caves & Cliffs' }
]

function isTinyTakeover(version: string): boolean {
  return version === '26.1' || version.startsWith('26.1.')
}

export function coverFor(version: string): string | null {
  if (!version) return null
  if (isTinyTakeover(version)) return cover261
  if (version.startsWith('1.21.6') || version.startsWith('1.21.7') || version.startsWith('1.21.8')) {
    return cover1216
  }
  if (version.startsWith('1.21')) return cover121
  if (version.startsWith('1.20')) return cover120
  if (version.startsWith('1.19')) return cover119
  if (version.startsWith('1.18')) return cover118
  if (version.startsWith('1.17')) return cover117
  return coverOther
}

export function coverLabel(version: string): string {
  if (isTinyTakeover(version)) return 'Tiny Takeover'
  if (version.startsWith('1.21.6')) return 'Chase the Skies'
  if (version.startsWith('1.21')) return 'Tricky Trials'
  if (version.startsWith('1.20')) return 'Trails & Tales'
  if (version.startsWith('1.19')) return 'The Wild Update'
  if (version.startsWith('1.18') || version.startsWith('1.17')) return 'Caves & Cliffs'
  return 'Minecraft Java Edition'
}

export function variantImageFor(version: string): string | null {
  return coverFor(version) ?? coverOther
}
