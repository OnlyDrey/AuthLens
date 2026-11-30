import { useId, useState, type ReactNode } from 'react'
import { DisclosureChevron } from './DisclosureChevron'
import { InfoTip } from './InfoTip'
import { SectionHeader } from './Presentation'

export type ScopeKind = 'global' | 'filtered' | 'current' | 'frozen' | 'independent'

const SCOPE_LABELS: Record<ScopeKind, string> = {
  global: 'Global',
  filtered: 'Filtered population',
  current: 'Current evidence',
  frozen: 'Frozen period',
  independent: 'Separate process',
}

/** Compact scope badge distinguishing global, filtered, current, frozen and independent review scopes (DSH-01). */
export function ScopeBadge({ kind, label, title }: { kind: ScopeKind; label?: string; title?: string }) {
  return (
    <span className="dashboard-scope-badge" data-scope={kind} title={title}>
      {label ?? SCOPE_LABELS[kind]}
    </span>
  )
}

/** Prominent primary KPI card strip (4 on desktop by default, 2 on tablet, 1 on mobile). */
export function DashboardKpiRow({ label, count, children, className = '' }: { label: string; count?: 2 | 3 | 4; children: ReactNode; className?: string }) {
  return (
    <section aria-label={label} className={`dashboard-kpi-row ${className}`.trim()} data-count={count}>
      {children}
    </section>
  )
}

/** Responsive dashboard grid (UI-02 / DSH-01: 3 columns by default on wide desktop, adapting by workspace width). */
export function DashboardGrid({ columns = 3, align = 'stretch', label, children, className = '' }: { columns?: 2 | 3; align?: 'stretch' | 'start'; label?: string; children: ReactNode; className?: string }) {
  const Tag = label ? 'section' : 'div'
  return (
    <Tag aria-label={label} className={`dashboard-grid ${className}`.trim()} data-columns={columns} data-align={align === 'start' ? 'start' : undefined}>
      {children}
    </Tag>
  )
}

/** Unified dashboard section card reusing SectionHeader, InfoTip and optional ScopeBadge without card nesting. */
export function DashboardSection({ title, icon, scope, scopeLabel, scopeTitle, tip, actions, footnote, className = '', children }: {
  title: string
  icon?: ReactNode
  scope?: ScopeKind
  scopeLabel?: string
  scopeTitle?: string
  tip?: ReactNode
  actions?: ReactNode
  footnote?: ReactNode
  className?: string
  children: ReactNode
}) {
  return (
    <section aria-label={title} className={`dashboard-section dashboard-card ${className}`.trim()}>
      <SectionHeader title={title} icon={icon}>
        {(scope || tip || actions) && (
          <div className="dashboard-section-meta">
            {scope && <ScopeBadge kind={scope} label={scopeLabel} title={scopeTitle} />}
            {actions}
            {tip && <InfoTip label={`About ${title}`}>{tip}</InfoTip>}
          </div>
        )}
      </SectionHeader>
      {children}
      {footnote && <p className="text-xs text-[var(--muted)]">{footnote}</p>}
    </section>
  )
}

/** Accessible collapsible dashboard section for detailed statistics (default collapsed, DSH-01 / REV-01). */
export function CollapsibleDashboardSection({ title, icon, summary, scope, scopeLabel, tip, defaultOpen = false, className = '', children }: {
  title: string
  icon?: ReactNode
  summary?: ReactNode
  scope?: ScopeKind
  scopeLabel?: string
  tip?: ReactNode
  defaultOpen?: boolean
  className?: string
  children: ReactNode
}) {
  const [open, setOpen] = useState(defaultOpen)
  const contentId = useId()
  return (
    <section aria-label={title} className={`dashboard-section dashboard-card dashboard-collapsible ${className}`.trim()} data-expanded={open}>
      <div className="dashboard-collapsible-head">
        <h2 className="dashboard-collapsible-title">
          <button type="button" className="dashboard-collapsible-toggle" aria-expanded={open} aria-controls={contentId} onClick={() => setOpen(previous => !previous)}>
            <DisclosureChevron open={open} />
            {icon}
            <span>{title}</span>
          </button>
        </h2>
        <div className="dashboard-section-meta">
          {summary && <span className="ui-description">{summary}</span>}
          {scope && <ScopeBadge kind={scope} label={scopeLabel} />}
          {tip && <InfoTip label={`About ${title}`}>{tip}</InfoTip>}
        </div>
      </div>
      <div id={contentId} className="dashboard-collapsible-body" hidden={!open}>
        {children}
      </div>
    </section>
  )
}
