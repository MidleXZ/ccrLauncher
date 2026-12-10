export default function LiquidDefs(): React.JSX.Element {
  return (
    <svg className="liquid-defs" width="0" height="0" aria-hidden="true" focusable="false">
      <defs>
        <filter id="lg-goo" colorInterpolationFilters="sRGB">
          <feGaussianBlur in="SourceGraphic" stdDeviation="6.5" result="lg-blur" />
          <feColorMatrix
            in="lg-blur"
            type="matrix"
            values="1 0 0 0 0
                    0 1 0 0 0
                    0 0 1 0 0
                    0 0 0 19 -8"
            result="lg-goo"
          />
          <feComposite in="SourceGraphic" in2="lg-goo" operator="atop" />
        </filter>
        <filter id="lg-goo-soft" colorInterpolationFilters="sRGB">
          <feGaussianBlur in="SourceGraphic" stdDeviation="3.5" result="lg-blur-soft" />
          <feColorMatrix
            in="lg-blur-soft"
            type="matrix"
            values="1 0 0 0 0
                    0 1 0 0 0
                    0 0 1 0 0
                    0 0 0 16 -6"
            result="lg-goo-soft"
          />
          <feComposite in="SourceGraphic" in2="lg-goo-soft" operator="atop" />
        </filter>
      </defs>
    </svg>
  )
}
