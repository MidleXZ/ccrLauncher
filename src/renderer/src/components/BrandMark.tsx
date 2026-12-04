import blackLogo from '../assets/logo/black.png'
import whiteLogo from '../assets/logo/white.png'

export default function BrandMark({
  className = '',
  tone = 'light'
}: {
  className?: string
  tone?: 'light' | 'dark'
}): React.JSX.Element {
  const logo = tone === 'dark' ? blackLogo : whiteLogo

  return (
    <div className={`brand-mark ${className}`} aria-hidden="true">
      <img src={logo} alt="" />
    </div>
  )
}
