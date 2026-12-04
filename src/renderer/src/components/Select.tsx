import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Check, ChevronDown, Search } from 'lucide-react'

export interface SelectOption {
  value: string
  label: string
  hint?: string
  icon?: React.ReactNode
}

interface SelectProps {
  value: string
  options: SelectOption[]
  onChange: (value: string) => void
  placeholder?: string
  searchable?: boolean
  disabled?: boolean
  className?: string
  triggerContent?: React.ReactNode
  triggerClassName?: string
  align?: 'left' | 'right'
}

interface PopoverStyle {
  top: number | 'auto'
  bottom: number | 'auto'
  left: number
  width: number
}

export default function Select({
  value,
  options,
  onChange,
  placeholder = 'Select an option',
  searchable = false,
  disabled = false,
  className = '',
  triggerContent,
  triggerClassName = '',
  align = 'left'
}: SelectProps): React.JSX.Element {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [style, setStyle] = useState<PopoverStyle>({
    left: 0,
    width: 220,
    top: 0,
    bottom: 'auto'
  })
  const triggerRef = useRef<HTMLButtonElement>(null)
  const popoverRef = useRef<HTMLDivElement>(null)
  const searchRef = useRef<HTMLInputElement>(null)

  const selected = options.find((option) => option.value === value)

  const filtered = useMemo(() => {
    if (!query.trim()) return options
    const q = query.toLowerCase()
    return options.filter(
      (option) => option.label.toLowerCase().includes(q) || option.value.toLowerCase().includes(q)
    )
  }, [options, query])

  const position = useCallback((): void => {
    const trigger = triggerRef.current
    if (!trigger) return
    const rect = trigger.getBoundingClientRect()
    const width = Math.max(rect.width, 220)
    const spaceBelow = window.innerHeight - rect.bottom
    const openUp = spaceBelow < 300 && rect.top > spaceBelow
    let left = align === 'right' ? rect.right - width : rect.left
    left = Math.max(10, Math.min(left, window.innerWidth - width - 10))
    setStyle(
      openUp
        ? {
            left,
            width,
            top: 'auto',
            bottom: window.innerHeight - rect.top + 6
          }
        : {
            left,
            width,
            top: rect.bottom + 6,
            bottom: 'auto'
          }
    )
  }, [align])

  const toggle = (): void => {
    if (disabled) return
    if (!open) {
      position()
      setQuery('')
    }
    setOpen((prev) => !prev)
  }

  useEffect(() => {
    if (!open) return
    const outside = (target: Node): boolean =>
      !popoverRef.current?.contains(target) && !triggerRef.current?.contains(target)
    const onPointerDown = (event: PointerEvent): void => {
      if (outside(event.target as Node)) setOpen(false)
    }
    const onMouseDown = (event: MouseEvent): void => {
      if (outside(event.target as Node)) setOpen(false)
    }
    const onResize = (): void => position()
    const onScroll = (event: Event): void => {
      if (popoverRef.current?.contains(event.target as Node)) return
      position()
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('mousedown', onMouseDown)
    window.addEventListener('resize', onResize)
    window.addEventListener('scroll', onScroll, true)
    if (searchable) {
      window.setTimeout(() => {
        searchRef.current?.focus({ preventScroll: true })
        position()
      }, 30)
    }
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('mousedown', onMouseDown)
      window.removeEventListener('resize', onResize)
      window.removeEventListener('scroll', onScroll, true)
    }
  }, [open, searchable, position])

  useLayoutEffect(() => {
    if (open) position()
  }, [open, position])

  const choose = (next: string): void => {
    onChange(next)
    setOpen(false)
  }

  return (
    <div className={`select-wrap ${className}`}>
      <button
        ref={triggerRef}
        type="button"
        className={`select-trigger ${triggerClassName} ${open ? 'open' : ''}`}
        onClick={toggle}
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
      >
        {triggerContent ?? (
          <span className="select-value">
            {selected ? (
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
                {selected.icon}
                {selected.label}
              </span>
            ) : (
              <span className="faint">{placeholder}</span>
            )}
          </span>
        )}
        <ChevronDown className="chev" />
      </button>

      {open &&
        createPortal(
          <div ref={popoverRef} className="select-popover" style={{ position: 'fixed', ...style }}>
            {searchable && (
              <div className="select-search">
                <Search />
                <input
                  ref={searchRef}
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Search…"
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' && filtered[0]) choose(filtered[0].value)
                    if (event.key === 'Escape') setOpen(false)
                  }}
                />
              </div>
            )}
            <div className="select-options" role="listbox">
              {filtered.length === 0 && (
                <div style={{ padding: '12px 10px', fontSize: 11, color: 'var(--text-faint)' }}>
                  Nothing found
                </div>
              )}
              {filtered.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  className={`select-option ${option.value === value ? 'selected' : ''}`}
                  onClick={() => choose(option.value)}
                  role="option"
                  aria-selected={option.value === value}
                >
                  {option.icon}
                  <span
                    style={{
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                      flex: 1
                    }}
                  >
                    {option.label}
                  </span>
                  {option.hint && <span className="opt-hint">{option.hint}</span>}
                  {option.value === value && <Check style={{ width: 12, height: 12 }} />}
                </button>
              ))}
            </div>
          </div>,
          document.body
        )}
    </div>
  )
}
