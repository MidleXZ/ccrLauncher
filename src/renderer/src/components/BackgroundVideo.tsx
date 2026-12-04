import backgroundVideo from '../../../../other/background.mp4'

export default function BackgroundVideo({
  className = ''
}: {
  className?: string
}): React.JSX.Element {
  return (
    <video
      className={`background-video ${className}`}
      autoPlay
      muted
      loop
      playsInline
      preload="auto"
      aria-hidden="true"
      tabIndex={-1}
    >
      <source src={backgroundVideo} type="video/mp4" />
    </video>
  )
}
