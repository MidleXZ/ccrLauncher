import { useEffect, useRef, useState } from 'react'
import PixelAvatar from './PixelAvatar'

export default function MinecraftAvatar({
  name,
  skinUrl,
  className = ''
}: {
  name: string
  skinUrl?: string
  className?: string
}): React.JSX.Element {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [loadedUrl, setLoadedUrl] = useState('')

  useEffect(() => {
    setLoadedUrl('')
    if (!skinUrl) return

    let active = true
    const image = new Image()
    image.onload = () => {
      if (!active) return
      const canvas = canvasRef.current
      const context = canvas?.getContext('2d')
      if (!canvas || !context || image.naturalWidth < 16 || image.naturalHeight < 16) return

      const resolution = 64
      canvas.width = resolution
      canvas.height = resolution
      context.imageSmoothingEnabled = false
      context.clearRect(0, 0, resolution, resolution)
      context.drawImage(image, 8, 8, 8, 8, 0, 0, resolution, resolution)
      if (image.naturalHeight >= 64 && image.naturalWidth >= 48) {
        context.drawImage(image, 40, 8, 8, 8, 0, 0, resolution, resolution)
      }
      setLoadedUrl(skinUrl)
    }
    image.onerror = () => {
      if (active) setLoadedUrl('')
    }
    image.src = skinUrl

    return () => {
      active = false
      image.onload = null
      image.onerror = null
    }
  }, [skinUrl])

  return (
    <div className={`avatar ${className} minecraft-avatar`} role="img" aria-label={`${name}'s Minecraft skin`}>
      <canvas
        ref={canvasRef}
        className={`minecraft-avatar-canvas ${skinUrl && loadedUrl === skinUrl ? 'visible' : ''}`}
      />
      {(!skinUrl || loadedUrl !== skinUrl) && (
        <PixelAvatar name={name} className="minecraft-avatar-fallback" />
      )}
    </div>
  )
}
