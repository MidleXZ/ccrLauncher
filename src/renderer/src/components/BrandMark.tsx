export default function BrandMark({ className = '' }: { className?: string }): React.JSX.Element {
  return (
    <div className={`brand-mark ${className}`} aria-hidden="true">
      <svg viewBox="0 0 24 24" fill="none">
        <path
          d="M12 2.6 21 7.2v9.6L12 21.4 3 16.8V7.2l9-4.6Z"
          fill="rgba(10, 7, 22, 0.14)"
          stroke="rgba(10, 7, 22, 0.72)"
          strokeWidth="1.25"
          strokeLinejoin="round"
        />
        <path
          d="M3.3 7.35 12 11.95l8.7-4.6M12 11.95v9.1"
          stroke="rgba(10, 7, 22, 0.6)"
          strokeWidth="1.15"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M7.7 5.2 16.3 9.7"
          stroke="rgba(255, 255, 255, 0.42)"
          strokeWidth="1.1"
          strokeLinecap="round"
        />
      </svg>
    </div>
  )
}
