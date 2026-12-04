import loadingSrc from '../../../../other/loading.png'

export default function LoadingIcon({
  size = 16,
  className = ''
}: {
  size?: number
  className?: string
}): React.JSX.Element {
  return (
    <img
      src={loadingSrc}
      className={`loading-icon spin ${className}`.trim()}
      style={{ width: size, height: size }}
      alt=""
      aria-hidden="true"
    />
  )
}
