import type { ReactNode } from 'react'
import { ArrowUpRight } from 'lucide-react'

export interface BarDatum { key: string; label: ReactNode; value: number; /** Compact secondary text beside the value, for example a share. */ note?: string; /** Native tooltip and accessible detail. */ title?: string; ariaLabel?: string; onOpen?: () => void }

/** Horizontal bar chart from real counts: label, proportional bar and value on one row. Rows are buttons only when they can open a filtered view. Bars scale to `max` (or the largest value shown when omitted). */
export function BarChart({ label, data, empty = 'No data', max: scale, layout = 'default' }: { label: string; data: BarDatum[]; empty?: string; /** Common maximum the bars are scaled to (default: the largest value shown). */ max?: number; /** `detailed` allocates structured space for pill + long name + bar without overlap (SOD-03). */ layout?: 'default' | 'detailed' }) {
  const max = Math.max(1, scale ?? 0, ...data.map(item => item.value))
  const hasNotes = data.some(item => Boolean(item.note))
  if (!data.length) return <p className="ui-description">{empty}</p>
  return (
    <ul className="chart-bars" data-layout={layout !== 'default' ? layout : undefined} data-has-notes={hasNotes || undefined} aria-label={label}>
      {data.map(item => {
        const body = (
          <>
            <span className="chart-label">{item.label}</span>
            <span className="chart-track" aria-hidden="true"><span className="chart-fill" style={{ width: `${Math.min(100, (item.value / max) * 100)}%` }} /></span>
            <span className="chart-value" data-has-note={hasNotes || undefined}>
              <strong className="chart-count">{item.value.toLocaleString()}</strong>
              {hasNotes && <small className="chart-share">{item.note ?? ''}</small>}
            </span>
            <span className="chart-arrow-slot" aria-hidden="true">{item.onOpen && <ArrowUpRight size={14} className="chart-arrow" />}</span>
          </>
        )
        return (
          <li key={item.key}>
            {item.onOpen
              ? <button type="button" className="chart-row" title={item.title} aria-label={item.ariaLabel ?? `${item.key}: ${item.value}`} onClick={item.onOpen}>{body}</button>
              : <div className="chart-row" title={item.title} role="img" aria-label={item.ariaLabel ?? `${item.key}: ${item.value}`}>{body}</div>}
          </li>
        )
      })}
    </ul>
  )
}

export type ChartTone = 'success' | 'neutral' | 'warning' | 'error' | 'info' | 'accent'

export interface Segment { key: string; label: string; value: number; tone: ChartTone; title?: string; note?: string; onOpen?: () => void; /** Marks the legend entry as the active filter. */ active?: boolean }

/** One stacked bar of mutually exclusive parts of a known total, with a legend whose entries open the matching list. Parts with no records take no width. */
export function StackedBar({ label, segments, total, caption, inline, trailing }: { label: string; segments: Segment[]; total: number; caption?: ReactNode; /** Legend entries share one wrapping row instead of a list. */ inline?: boolean; /** Plain fact shown after the legend entries (inline only). */ trailing?: ReactNode }) {
  const sum = Math.max(1, total)
  const hasNotes = segments.some(item => Boolean(item.note))
  return (
    <div className="chart-stack" data-inline={inline || undefined}>
      <div className="chart-stack-bar" role="img" aria-label={`${label}: ${segments.map(item => `${item.label} ${item.value}`).join(', ')} of ${total}`}>
        {segments.filter(item => item.value > 0).map(item => <span key={item.key} data-tone={item.tone} title={item.title ?? `${item.label}: ${item.value.toLocaleString()} of ${total.toLocaleString()}`} style={{ width: `${(item.value / sum) * 100}%` }} />)}
      </div>
      <ul className="chart-legend" data-has-share={hasNotes || undefined} aria-label={`${label} legend`}>
        {segments.map(item => {
          const body = (
            <>
              <span className="chart-swatch" data-tone={item.tone} aria-hidden="true" />
              <span className="chart-label">{item.label}</span>
              <strong className="chart-count">{item.value.toLocaleString()}</strong>
              {hasNotes && <small className="chart-share">{item.note ?? ''}</small>}
              <span className="chart-arrow-slot" aria-hidden="true">{item.onOpen && <ArrowUpRight size={14} className="chart-arrow" />}</span>
            </>
          )
          return <li key={item.key}>{item.onOpen ? <button type="button" className="chart-row" aria-label={`${item.label}: ${item.value.toLocaleString()}`} aria-pressed={item.active} data-active={item.active || undefined} title={item.title} onClick={item.onOpen}>{body}</button> : <div className="chart-row">{body}</div>}</li>
        })}
        {trailing && <li className="chart-trailing">{trailing}</li>}
      </ul>
      {caption && <p className="ui-description">{caption}</p>}
    </div>
  )
}

/**
 * Compact flat SVG donut chart for mutually exclusive population states (DSH-01).
 * Never plots overlapping metrics; displays the authoritative center figure alongside an accessible legend with exact counts.
 */
export function DonutChart({ label, segments, total, centerValue, centerLabel, caption }: {
  label: string
  segments: Segment[]
  total: number
  centerValue: string
  centerLabel?: string
  caption?: ReactNode
}) {
  const radius = 42, circumference = 2 * Math.PI * radius
  let offset = 0
  const arcs = total > 0
    ? segments.filter(item => item.value > 0).map(item => {
        const length = (item.value / total) * circumference
        const dashOffset = -offset
        offset += length
        return { ...item, length, dashOffset }
      })
    : []
  return (
    <div className="chart-donut">
      <div className="chart-donut-layout">
        <div className="chart-donut-ring" role="img" aria-label={`${label}: ${centerValue}${centerLabel ? ` ${centerLabel}` : ''}. ${segments.map(item => `${item.label} ${item.value.toLocaleString()}`).join(', ')} of ${total.toLocaleString()}`}>
          <svg viewBox="0 0 108 108" width="108" height="108" aria-hidden="true">
            <circle className="chart-donut-track" cx="54" cy="54" r={radius} fill="none" strokeWidth="12" />
            {arcs.map(arc => (
              <circle key={arc.key} className="chart-donut-seg" data-tone={arc.tone} cx="54" cy="54" r={radius} fill="none" strokeWidth="12"
                strokeDasharray={`${arc.length} ${circumference}`} strokeDashoffset={arc.dashOffset} transform="rotate(-90 54 54)">
                <title>{arc.title ?? `${arc.label}: ${arc.value.toLocaleString()} of ${total.toLocaleString()}`}</title>
              </circle>
            ))}
          </svg>
          <div className="chart-donut-center" aria-hidden="true">
            <strong className="chart-donut-value">{centerValue}</strong>
            {centerLabel && <span className="chart-donut-caption">{centerLabel}</span>}
          </div>
        </div>
        <ul className="chart-legend chart-donut-legend" data-has-share="true" aria-label={`${label} legend`}>
          {segments.map(item => {
            const share = item.note ?? (total > 0 ? `${Math.round((item.value / total) * 100)}%` : '')
            const body = (
              <>
                <span className="chart-swatch" data-tone={item.tone} aria-hidden="true" />
                <span className="chart-label">{item.label}</span>
                <strong className="chart-count">{item.value.toLocaleString()}</strong>
                <small className="chart-share">{share}</small>
                <span className="chart-arrow-slot" aria-hidden="true">{item.onOpen && <ArrowUpRight size={14} className="chart-arrow" />}</span>
              </>
            )
            return (
              <li key={item.key}>
                {item.onOpen
                  ? <button type="button" className="chart-row" aria-label={`${item.label}: ${item.value.toLocaleString()}`} title={item.title} onClick={item.onOpen}>{body}</button>
                  : <div className="chart-row" title={item.title}>{body}</div>}
              </li>
            )
          })}
        </ul>
      </div>
      {caption && <p className="ui-description">{caption}</p>}
    </div>
  )
}

/**
 * Horizontal segmented progress row for multi-part coverage metrics (e.g., recorded, derived and uncovered items, DSH-01).
 * Handles zero denominators explicitly without fabricating percentages.
 */
export function SegmentedProgress({ label, summary, percent, segments, total, detail }: {
  label: string
  summary: string
  percent?: string
  segments: Segment[]
  total: number
  detail?: ReactNode
}) {
  const sum = Math.max(1, total)
  return (
    <div className="chart-segmented">
      <div className="chart-segmented-head">
        <span className="chart-segmented-label">{label}</span>
        <span className="chart-segmented-metric"><strong>{summary}</strong>{percent && <small>{percent}</small>}</span>
      </div>
      <div className="chart-stack-bar" role="img" aria-label={`${label}: ${summary}${percent ? ` (${percent})` : ''}. ${segments.map(item => `${item.label} ${item.value.toLocaleString()}`).join(', ')}`}>
        {total > 0 && segments.filter(item => item.value > 0).map(item => (
          <span key={item.key} data-tone={item.tone} title={item.title ?? `${item.label}: ${item.value.toLocaleString()} of ${total.toLocaleString()}`} style={{ width: `${(item.value / sum) * 100}%` }} />
        ))}
      </div>
      {detail && <div className="chart-segmented-detail">{detail}</div>}
    </div>
  )
}
