import type { LoaderKind } from '../../../shared/types'
import { loaderClass, loaderLabel } from '../lib/format'

export default function LoaderBadge({
  loader,
  withDot = true
}: {
  loader: LoaderKind | string
  withDot?: boolean
}): React.JSX.Element {
  return (
    <span className={`loader-pill ${loaderClass(loader)}`}>
      {withDot && <span className="dot" />}
      {loaderLabel(loader)}
    </span>
  )
}
