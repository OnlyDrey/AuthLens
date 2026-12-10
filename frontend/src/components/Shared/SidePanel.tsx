import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import { openListOwnsEscape } from '@/lib/openListOwnsEscape'
import { createPortal } from 'react-dom'
import { Maximize2, Minimize2, X } from 'lucide-react'
import { IconButton } from './Button'

const REVIEW_DEFAULT_WIDTH = 880
const REVIEW_MIN_WIDTH = 560
const REVIEW_MAX_WIDTH = 1280
const REVIEW_EXPANDED_WIDTH = 1120

function clampReviewWidth(value: number) {
  const viewportCap = typeof window !== 'undefined' ? Math.max(REVIEW_MIN_WIDTH, Math.min(REVIEW_MAX_WIDTH, window.innerWidth - 32)) : REVIEW_MAX_WIDTH
  return Math.round(Math.max(REVIEW_MIN_WIDTH, Math.min(viewportCap, value)))
}

function readStoredWidth(storageKey?: string): number | null {
  if (!storageKey) return null
  try {
    const raw = window.localStorage.getItem(storageKey)
    if (!raw) return null
    const parsed = Number(raw)
    return Number.isFinite(parsed) && parsed >= REVIEW_MIN_WIDTH ? clampReviewWidth(parsed) : null
  } catch {
    return null
  }
}

/** Docked detail panel. Non-modal so the list or matrix behind it keeps its scroll position and filters.
 *  R5-04: size="review" provides a wider default layout, accessible pointer/keyboard width adjustment, and full role-name visibility without affecting unrelated panels. */
export function SidePanel({
  title,
  subtitle,
  children,
  onClose,
  footer,
  headerActions,
  className = '',
  size = 'default',
  resizable,
  storageKey,
}: {
  title: string
  subtitle?: ReactNode
  children: ReactNode
  onClose: () => void
  footer?: ReactNode
  headerActions?: ReactNode
  className?: string
  size?: 'default' | 'review'
  resizable?: boolean
  storageKey?: string
}) {
  const id = useId(),
    panel = useRef<HTMLElement>(null),
    close = useRef(onClose)
  close.current = onClose
  const isReview = size === 'review'
  const canResize = resizable ?? isReview
  const [width, setWidth] = useState<number>(() => (isReview ? readStoredWidth(storageKey) ?? REVIEW_DEFAULT_WIDTH : 680))
  const [resizing, setResizing] = useState(false)
  const dragRef = useRef<{ startX: number; startWidth: number } | null>(null)

  const applyWidth = useCallback(
    (next: number) => {
      const clamped = clampReviewWidth(next)
      setWidth(clamped)
      if (storageKey) {
        try {
          window.localStorage.setItem(storageKey, String(clamped))
        } catch {
          /* storage unavailable */
        }
      }
    },
    [storageKey],
  )

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null
    panel.current?.focus()
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !document.querySelector('.ui-dialog') && !openListOwnsEscape(event)) {
        event.preventDefault()
        close.current()
      }
    }
    document.addEventListener('keydown', key)
    return () => {
      document.removeEventListener('keydown', key)
      if (previous?.isConnected) previous.focus()
    }
  }, [])

  useEffect(() => {
    if (!canResize) return
    const onResize = () => setWidth((current) => clampReviewWidth(current))
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [canResize])

  const startDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!canResize) return
    event.preventDefault()
    dragRef.current = { startX: event.clientX, startWidth: panel.current?.getBoundingClientRect().width || width }
    setResizing(true)
    const onMove = (moveEvent: PointerEvent) => {
      if (!dragRef.current) return
      const delta = dragRef.current.startX - moveEvent.clientX
      applyWidth(dragRef.current.startWidth + delta)
    }
    const onUp = () => {
      dragRef.current = null
      setResizing(false)
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onUp)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onUp)
  }

  const onHandleKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (!canResize) return
    const step = event.shiftKey ? 80 : 40
    if (event.key === 'ArrowLeft') {
      event.preventDefault()
      applyWidth(width + step)
    } else if (event.key === 'ArrowRight') {
      event.preventDefault()
      applyWidth(width - step)
    } else if (event.key === 'Home') {
      event.preventDefault()
      applyWidth(REVIEW_MIN_WIDTH)
    } else if (event.key === 'End') {
      event.preventDefault()
      applyWidth(REVIEW_MAX_WIDTH)
    }
  }

  const expanded = width >= REVIEW_EXPANDED_WIDTH - 20
  const panelStyle = isReview ? ({ '--side-panel-width': `${width}px` } as React.CSSProperties) : undefined

  return createPortal(
    <aside
      role="dialog"
      aria-modal="false"
      aria-labelledby={id}
      tabIndex={-1}
      ref={panel}
      data-size={size}
      data-resizing={resizing || undefined}
      style={panelStyle}
      className={`ui-side-panel ${isReview ? 'ui-side-panel-review' : ''} ${className}`.trim()}
    >
      {canResize && (
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize side panel"
          aria-valuemin={REVIEW_MIN_WIDTH}
          aria-valuemax={REVIEW_MAX_WIDTH}
          aria-valuenow={width}
          tabIndex={0}
          className="ui-side-panel-resize-handle"
          title="Drag or use Left/Right arrow keys to resize panel"
          onPointerDown={startDrag}
          onKeyDown={onHandleKeyDown}
        />
      )}
      <header>
        <div className="min-w-0">
          <h2 id={id}>{title}</h2>
          {subtitle && <div className="ui-description">{subtitle}</div>}
        </div>
        <div className="ui-side-panel-actions">
          {headerActions}
          {canResize && (
            <IconButton
              label={expanded ? 'Reset panel width' : 'Expand panel width'}
              tooltip={expanded ? 'Reset panel width' : 'Widen panel'}
              variant="ghost"
              onClick={() => applyWidth(expanded ? REVIEW_DEFAULT_WIDTH : REVIEW_EXPANDED_WIDTH)}
            >
              {expanded ? <Minimize2 size={16} aria-hidden="true" /> : <Maximize2 size={16} aria-hidden="true" />}
            </IconButton>
          )}
          <IconButton label="Close panel" onClick={onClose}>
            <X size={16} />
          </IconButton>
        </div>
      </header>
      <div className="ui-side-panel-body">{children}</div>
      {footer && <footer>{footer}</footer>}
    </aside>,
    document.body,
  )
}
