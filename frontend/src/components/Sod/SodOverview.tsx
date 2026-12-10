import { useState, type ReactNode } from 'react'
import { Permission, useAuthentication } from '@/components/Auth/Authentication'
import { useQuery } from '@tanstack/react-query'
import { AlertTriangle, BarChart3, CheckCircle2, CircleDashed, ClipboardCheck, ExternalLink, Grid3x3, ListChecks, Settings2, ShieldAlert, ShieldCheck, ShieldX, UserMinus, UsersRound, Wrench } from 'lucide-react'
import { sod, scopeParams, type Filters, type GroupCell, type MatrixResult, type RiskColumn } from '@/api/sod'
import { useHistoryValue, useViewHistory, type SodView } from '@/hooks/useViewHistory'
import { Card, ErrorState, LoadingState, StatusBadge, Toolbar } from '@/components/Shared/Presentation'
import { BarChart, SegmentedProgress } from '@/components/Shared/Charts'
import { DashboardKpiRow, DashboardSection, ScopeBadge } from '@/components/Shared/DashboardPrimitives'
import { Dialog } from '@/components/Shared/Dialog'
import { InfoList, InfoRow } from '@/components/Shared/InfoList'
import { Kpi } from '@/components/Shared/Kpi'
import { Button } from '@/components/Shared/Button'
import { formatDate, formatTimestamp } from '@/lib/dateFormat'
import { kpiTone } from '@/lib/kpiTone'
import { SodPill } from '@/lib/sodAppearance'
import { AlertNote, PAGE_FIELDS, pageOnlyFilters, readFilters, writeFilters, SodFilters, useSodContext, useSodFilters } from './SodShared'
import { OpenInReviewsButton } from '@/components/Reviews/OpenInReviewsButton'

interface Governance {
  available: boolean; reason?: string | null
  users_with_conflicts?: number; user_risk_findings?: number
  activities?: Record<string, number>; assignments?: Record<string, number>; acceptance?: Record<string, number>
  review_coverage?: Record<string,{total:number;reviewed:number}>
  assignments_marked_remove?: number
  concentration?: { multi_risk_users: number; top_roles: { role: string; users: number; findings: number }[]; top_roles_total: number }
  remediation?: { open_actions: number; overdue: number; removal_without_action: number; verification?: { tracked: number; verified: number; still_present: number; awaiting_evidence: number; not_assessable: number; available: boolean; reason: string | null } }
  periods?: { id: string; name: string; state: string; decided: number; total: number; blocking: number }[]
  change?: { new?: number; no_longer_detected?: number; previous_total?: number; total?: number; since?: string; unavailable?: boolean } | null
  as_of?: string
  latest_approval?: { id: string; name: string; state: string; approval_date: string; approver: string } | null
}
interface Overview {
  counts: Record<string, number | null>
  source: { loaded: boolean; imported_at: string | null; checked_at: string | null }
  coverage: { status: string; eligible_assignment_records?: number; mapped_assignment_records?: number; unmapped_assignment_records?: number }
  governance: Governance
}

const OVERVIEW_KEYS = ['search', 'functional_groups', 'managers', 'usernames', 'username'] as const
const hasOverviewFilters = (filters: Filters) => OVERVIEW_KEYS.some((key) => {
  const value = filters[key]
  return Array.isArray(value) ? value.length > 0 : typeof value === 'string' && value !== ''
})

export function SodOverview() {
  const [filters, setFilters] = useSodFilters('overview', ['functional_group', 'manager', 'username'])
  const [context] = useSodContext()
  const { canAdmin } = useAuthentication()
  const [showAllRisks, setShowAllRisks] = useState(false)
  const parameters = scopeParams('current', filters)
  const result = useQuery({ queryKey: ['sod-overview', parameters.toString()], queryFn: () => sod<Overview>('/api/sod/overview', parameters) }),
    { change } = useViewHistory(),
    [stored] = useHistoryValue('sodFilters')
  const filtered = hasOverviewFilters(filters)
  // Authoritative risk-level distinct-user counts: shares the exact query key with SodGroupHeatmap so no duplicate fetch runs when expanded.
  const riskMatrixParams = scopeParams(context, filters, { group_by: 'group', limit: 200, summary: 'true', ...(filtered ? { population: 'overview' } : {}) })
  const riskExposure = useQuery({
    queryKey: ['sod-matrix', 'heatmap', 'risk', riskMatrixParams.toString()],
    queryFn: () => sod<MatrixResult<RiskColumn, GroupCell>>('/api/sod/matrix/risk', riskMatrixParams),
    enabled: result.data?.governance.available === true,
  })

  if (result.isError) return <ErrorState error={result.error} onRetry={() => void result.refetch()} title="The SoD overview could not be loaded" />
  if (!result.data) return <LoadingState />
  const { counts, source, coverage, governance: g } = result.data
  const go = (view: SodView, name?: string, patch: Filters = {}, extra: Record<string, unknown> = {}) =>
    change({ sodView: view, ...(name ? { sodFilters: writeFilters(stored, name, PAGE_FIELDS[name], { ...readFilters(stored, name), ...patch }) } : {}), ...extra })  // an investigation link adds its own selections to the existing filters instead of replacing them
  const openReviews = (reviewsView: 'overview' | 'remediation' | 'periods') => change({ page: 'reviews', reviewsView, settings: false, detailRole: null })
  const Tile = ({ icon, label, value, onOpen, metric, note, title }: { icon: ReactNode; label: string; value: number | string | undefined; onOpen?: () => void; metric: string; note?: ReactNode; title?: string }) => (
    <InfoRow icon={icon} label={label} note={note} title={title} value={value === undefined ? '—' : typeof value === 'number' ? value.toLocaleString() : value} onClick={onOpen} navigates tone={kpiTone(metric, value)} />
  )
  const concentration = g.concentration
  const activities = g.activities || {}, acceptance = g.acceptance || {}
  const pageOnly = pageOnlyFilters(filters, ['functional_group', 'manager', 'username']) // overview-only filters the Work Queue does not apply
  const scopeKind = filtered ? 'filtered' : 'current'
  const riskColumns = (riskExposure.data?.columns ?? []).slice().sort((a, b) => b.users - a.users || a.risk_id.localeCompare(b.risk_id))
  const riskScale = Math.max(1, ...riskColumns.map(column => column.users))
  const conflictedUsers = g.users_with_conflicts ?? 0
  const exposureMax = conflictedUsers > 0 ? Math.max(conflictedUsers, riskScale) : riskScale
  const riskDatum = (column: RiskColumn) => {
    const labelText = column.display_name || column.source_text
    const share = conflictedUsers > 0 ? `${Math.round((column.users / conflictedUsers) * 100)}%` : undefined
    const fullTitle = `${column.risk_id}${labelText ? ` — ${labelText}` : ''}: ${column.users.toLocaleString()} distinct users${share ? ` (${share} of conflicted users)` : ''}`
    return {
      key: column.risk_id,
      label: (
        <>
          <SodPill kind="risk" value={column.risk_id} details={false} />
          {labelText && <span className="chart-label-text" title={labelText}>{labelText}</span>}
        </>
      ),
      value: column.users,
      note: share,
      title: fullTitle,
      ariaLabel: `Investigate risk ${column.risk_id}${labelText ? ` ${labelText}` : ''}: ${column.users.toLocaleString()} distinct users`,
      onOpen: () => { setShowAllRisks(false); go('risk-matrix', 'riskMatrix', { risk: '', risks: [column.risk_id] }) },
    }
  }
  const reviewedTotal = g.review_coverage ? Object.values(g.review_coverage).reduce((sum, item) => sum + item.reviewed, 0) : 0
  const coverageTotal = g.review_coverage ? Object.values(g.review_coverage).reduce((sum, item) => sum + item.total, 0) : 0
  const eligible = coverage.eligible_assignment_records ?? 0
  const mapped = coverage.mapped_assignment_records ?? 0
  const unmapped = coverage.unmapped_assignment_records ?? 0

  return (
    <section className="grid min-w-0 gap-3" aria-label="SoD overview">
      <SodFilters view="sod_overview" storageKey="authlens-sod-overview-filters" defaultOpen={false} persistOpen={false} filters={filters} setFilters={setFilters} fields={['functional_group', 'manager', 'username']} searchLabel="Search SAP users"
        actions={<><OpenInReviewsButton label="Open Work Queue" />{pageOnly.length > 0 && <span className="ui-description" data-testid="work-queue-scope-note">Not applied in the Work Queue: {pageOnly.join(', ')}</span>}</>}>
        <div className="flex flex-wrap items-center gap-2">
          <ScopeBadge kind={scopeKind} />
          <p className="ui-description">User findings and review metrics follow the selected current population. Risk definitions, source quality, change detection and period history remain global.</p>
        </div>
        {!g.available && (
          <Card>
            <AlertNote>Conflict analysis is unavailable ({g.reason === 'sod_disabled' ? 'SoD is turned off in Features' : g.reason === 'mapping_disabled' ? 'User–Role Mapping is disabled' : 'a supported SoD matrix, validated role catalogue and User–Role Mapping data are required'}). Missing evidence is not proof that no conflict exists.</AlertNote>
            <Permission permission="admin"><Toolbar><Button onClick={() => change({ settings: true, settingsTarget: g.reason === 'mapping_disabled' || g.reason === 'sod_disabled' ? 'features' : 'sod' })}><Settings2 size={15} aria-hidden="true" />Review configuration</Button></Toolbar></Permission>
          </Card>
        )}

        <div className="dashboard-workspace grid min-w-0 gap-4">
          {/* Primary Risk KPI cards */}
          {g.available && (
            <DashboardKpiRow label="SoD key figures">
              <Kpi layout="expanded" icon={<UsersRound size={16} />} label="Users with potential conflicts"
                value={(g.users_with_conflicts ?? 0).toLocaleString()} tone={kpiTone('users_with_conflicts', g.users_with_conflicts)}
                note="Open Risk Matrix" onClick={() => go('risk-matrix', 'riskMatrix')} navigates data={{ metric: 'users_with_conflicts' }} />
              <Kpi layout="expanded" icon={<ShieldAlert size={16} />} label="Users with more than one risk"
                value={concentration?.multi_risk_users !== undefined ? concentration.multi_risk_users.toLocaleString() : '—'}
                tone={kpiTone('multi_risk_users', concentration?.multi_risk_users)}
                note="Distinct users with 2+ risk IDs" title="SAP users with at least two different risk IDs. Several activities or roles for the same risk count once."
                onClick={() => go('explorer', 'explorer', { multiple_risks: 'true' }, { sodExplorer: 'user_risk' })} navigates data={{ metric: 'multi_risk_users' }} />
              <Kpi layout="expanded" icon={<Grid3x3 size={16} />} label="Detected user-risk findings"
                value={(g.user_risk_findings ?? 0).toLocaleString()} tone={kpiTone('user_risk_findings', g.user_risk_findings)}
                note="Distinct user-risk pairs" onClick={() => go('explorer', 'explorer', {}, { sodExplorer: 'user_risk' })} navigates data={{ metric: 'user_risk_findings' }} />
              <Kpi layout="expanded" icon={<ListChecks size={16} />} label="Enabled risk definitions"
                value={counts.enabled != null ? counts.enabled.toLocaleString() : '—'} tone="neutral"
                note="Global · configured ruleset"
                onClick={canAdmin ? () => change({ settings: true, settingsTarget: 'sod-risks' }) : undefined} navigates={canAdmin} data={{ metric: 'enabled_risks' }} />
            </DashboardKpiRow>
          )}

          {/* Unified 2-column independent-stack layout (RC-UX-07): Left (2/3) = Risk Exposure + Evidence freshness and coverage; Right (1/3) = Reviews + Remediation + Review period and approval */}
          <div className="sod-overview-main">
            <div className="sod-overview-primary">
              {g.available && (
                <DashboardSection title="Risk Exposure" icon={<BarChart3 size={18} aria-hidden="true" />} className="sod-overview-exposure"
                  tip="Shows the most prevalent detected risks ranked by distinct affected SAP users in scope. Bar widths represent share of users with potential conflicts. One user can appear in multiple risks, so risk bars must never be summed."
                  actions={riskColumns.length > 8 ? <Button size="compact" aria-haspopup="dialog" onClick={() => setShowAllRisks(true)}><BarChart3 size={14} aria-hidden="true" />Show all {riskColumns.length}</Button> : undefined}>
                  {riskExposure.isError ? <ErrorState error={riskExposure.error} onRetry={() => void riskExposure.refetch()} title="Risk exposure could not be loaded" />
                    : !riskExposure.data ? <LoadingState />
                    : !riskColumns.length ? <p className="ui-description">No detected risks match the selected scope.</p>
                    : <BarChart layout="detailed" label="Most prevalent detected risks by distinct users" max={exposureMax} data={riskColumns.slice(0, 8).map(riskDatum)} />}
                  {showAllRisks && (
                    <Dialog title="Risk Exposure — all detected risks" onClose={() => setShowAllRisks(false)}>
                      <p className="ui-description">Distinct SAP users per detected risk in the current scope (scaled to users with potential conflicts). Select any risk to inspect it in the Risk Matrix.</p>
                      <BarChart layout="detailed" label="All detected risks by distinct users" max={exposureMax} data={riskColumns.map(riskDatum)} />
                    </Dialog>
                  )}
                </DashboardSection>
              )}
              <DashboardSection title="Evidence freshness and coverage" icon={<ShieldCheck size={18} aria-hidden="true" />} scope="global"
                actions={<Permission permission="admin"><Button size="compact" onClick={() => change({ settings: true, settingsTarget: 'sod-risks' })}><Settings2 size={14} aria-hidden="true" />Configure risks</Button></Permission>}
                footnote="Potential transaction-derived conflicts, not effective authorization. Review decisions never change what is detected.">
                <div className="evidence-freshness-sections">
                  <div className="evidence-freshness-block" aria-label="Evidence timestamps">
                    <h3 className="evidence-freshness-heading">Evidence timestamps</h3>
                    <dl className="overview-facts">
                      <div><dt>SoD matrix imported</dt><dd>{formatTimestamp(source.imported_at)}</dd></div>
                      <div><dt>Last checked</dt><dd>{formatTimestamp(source.checked_at)}</dd></div>
                    </dl>
                  </div>
                  <div className="evidence-freshness-block" aria-label="Changes since previous refresh">
                    <h3 className="evidence-freshness-heading">Changes since previous refresh</h3>
                    {!g.change ? (
                      <p className="ui-description">No earlier baseline yet.</p>
                    ) : g.change.unavailable ? (
                      <p className="ui-description">Change summary unavailable (baseline too large).</p>
                    ) : (
                      <div className="evidence-change-summary">
                        <div className="evidence-change-metrics">
                          <span className="evidence-change-pill" data-tone={g.change.new ? 'warning' : 'neutral'}>
                            <span>Newly detected</span>
                            <strong>{(g.change.new ?? 0).toLocaleString()}</strong>
                          </span>
                          <span className="evidence-change-pill" data-tone={g.change.no_longer_detected ? 'success' : 'neutral'}>
                            <span>No longer detected</span>
                            <strong>{(g.change.no_longer_detected ?? 0).toLocaleString()}</strong>
                          </span>
                        </div>
                        <p className="ui-description">
                          User-risk findings: <strong>{(g.change.previous_total ?? 0).toLocaleString()}</strong> → <strong>{(g.change.total ?? 0).toLocaleString()}</strong>
                        </p>
                      </div>
                    )}
                  </div>
                  <div className="evidence-freshness-block" aria-label="Catalogue coverage">
                    <h3 className="evidence-freshness-heading">Catalogue coverage</h3>
                    {coverage.status === 'available' ? (
                      <SegmentedProgress
                        label="Eligible assignments matched"
                        summary={`${mapped.toLocaleString()} / ${eligible.toLocaleString()} matched`}
                        percent={eligible > 0 ? `${Math.round((mapped / eligible) * 100)}%` : undefined}
                        total={eligible}
                        segments={[
                          { key: 'mapped', label: 'Matched', value: mapped, tone: 'success' },
                          { key: 'unmapped', label: 'Unmatched', value: unmapped, tone: unmapped ? 'warning' : 'neutral' },
                        ]}
                        detail={
                          <>
                            <span className="chart-segmented-legend"><span className="chart-swatch" data-tone="success" aria-hidden="true" />Matched {mapped.toLocaleString()}</span>
                            <span className="chart-segmented-legend"><span className="chart-swatch" data-tone={unmapped ? 'warning' : 'neutral'} aria-hidden="true" />Unmatched {unmapped.toLocaleString()}</span>
                          </>
                        }
                      />
                    ) : (
                      <p className="ui-description">Catalogue coverage: Incomplete</p>
                    )}
                  </div>
                </div>
              </DashboardSection>
            </div>
            <div className="sod-overview-side">
              {g.available && (
                <>
                  <DashboardSection title="Reviews" icon={<ClipboardCheck size={18} aria-hidden="true" />}
                    actions={<Button size="compact" onClick={() => openReviews('overview')}><ExternalLink size={14} aria-hidden="true" />Reviews</Button>}
                    tip="Manual and derived coverage count each item once. Formal risk acceptance and evidence-verified remediation remain separate."
                    footnote="Derived coverage reduces duplicate work but does not represent formal risk acceptance.">
                    {g.review_coverage && (
                      <div className="sod-reviews-progress" aria-label="Access review completion">
                        <SegmentedProgress
                          label="Overall review coverage"
                          summary={`${reviewedTotal.toLocaleString()} / ${coverageTotal.toLocaleString()} covered`}
                          percent={coverageTotal > 0 ? `${Math.round((reviewedTotal / coverageTotal) * 100)}%` : '0%'}
                          total={coverageTotal}
                          segments={[
                            { key: 'covered', label: 'Covered', value: reviewedTotal, tone: 'success' },
                            { key: 'uncovered', label: 'Uncovered', value: Math.max(0, coverageTotal - reviewedTotal), tone: 'neutral' },
                          ]}
                        />
                      </div>
                    )}
                    <InfoList>
                      <Tile icon={<CircleDashed size={16} aria-hidden="true" />} label="Activities pending or outdated" metric="activities_pending" value={(activities.Pending || 0) + (activities.Outdated || 0)} onOpen={() => go('activity-matrix', 'activityMatrix', { activity_decision: 'Pending' })} />
                      <Tile icon={<CheckCircle2 size={16} aria-hidden="true" />} label="Activities approved or conditional" metric="activities_approved" value={(activities.Approved || 0) + (activities.Conditional || 0)} onOpen={() => go('activity-matrix', 'activityMatrix', { activity_decision: 'Approved' })} />
                      <Tile icon={<UserMinus size={16} aria-hidden="true" />} label="Activities marked for removal" metric="activities_removal" value={activities['Removal required'] || 0} onOpen={() => go('activity-matrix', 'activityMatrix', { activity_decision: 'Removal required' })} />
                      <Tile icon={<ShieldCheck size={16} aria-hidden="true" />} label="Risks accepted" metric="risks_accepted" value={acceptance.Accepted || 0} onOpen={() => go('risk-matrix', 'riskMatrix', { acceptance: 'Accepted' })} />
                      <Tile icon={<ShieldX size={16} aria-hidden="true" />} label="Risks rejected" metric="risks_rejected" value={acceptance.Rejected || 0} onOpen={() => go('risk-matrix', 'riskMatrix', { acceptance: 'Rejected' })} />
                      <Tile icon={<CircleDashed size={16} aria-hidden="true" />} label="Risk decisions pending" metric="risk_decisions_pending" value={(acceptance.Pending || 0) + (acceptance.Outdated || 0)} onOpen={() => go('risk-matrix', 'riskMatrix', { acceptance: 'Pending' })} />
                    </InfoList>
                  </DashboardSection>
                  <DashboardSection title="Remediation" icon={<Wrench size={18} aria-hidden="true" />}
                    actions={<Button size="compact" onClick={() => openReviews('remediation')}><ExternalLink size={14} aria-hidden="true" />Remediation</Button>}
                    footnote="Recommendations, tracked actions and SAP-verified removals remain distinct.">
                    <InfoList>
                      <Tile icon={<UserMinus size={16} aria-hidden="true" />} label="Assignments marked for removal" title="Role assignments recommended for removal by access-review decisions." metric="assignments_removal" value={g.assignments_marked_remove} onOpen={() => go('reviews', undefined, {}, { sodReviews: 'remediation' })} />
                      <Tile icon={<ListChecks size={16} aria-hidden="true" />} label="Open actions" metric="open_actions" value={g.remediation?.open_actions} onOpen={() => go('reviews', undefined, {}, { sodReviews: 'remediation' })} />
                      <Tile icon={<AlertTriangle size={16} aria-hidden="true" />} label="Overdue actions" metric="overdue_actions" value={g.remediation?.overdue} onOpen={() => go('reviews', undefined, {}, { sodReviews: 'remediation' })} />
                      <Tile icon={<Wrench size={16} aria-hidden="true" />} label="Remediation awaiting action" metric="remediation_awaiting" value={g.remediation?.removal_without_action} title="Role assignments recommended for removal that have no tracked remediation action yet."
                        onOpen={() => go('reviews', 'remediation', { tracking: 'untracked' }, { sodReviews: 'remediation' })} />
                      {g.remediation?.verification?.available && (
                        <Tile icon={<CheckCircle2 size={16} aria-hidden="true" />} label="Verified SAP removals" metric="verified_removals" value={g.remediation.verification.verified} title="Removals confirmed by newer imported SAP evidence."
                          onOpen={() => go('reviews', 'remediation', { tracking: 'verified' }, { sodReviews: 'remediation' })} />
                      )}
                    </InfoList>
                  </DashboardSection>
                </>
              )}
              <DashboardSection title="Review period and approval" icon={<ClipboardCheck size={18} aria-hidden="true" />} scope="global"
                actions={<Button size="compact" onClick={() => openReviews('periods')}><ExternalLink size={14} aria-hidden="true" />Periods</Button>}>
                {g.latest_approval
                  ? <p className="ui-description">Last approved: <strong>{g.latest_approval.name}</strong> ({g.latest_approval.state}) on {formatDate(g.latest_approval.approval_date)}, approver {g.latest_approval.approver} (self-reported).</p>
                  : !g.periods?.length && <div className="overview-empty" role="status"><StatusBadge tone="neutral">No approved period</StatusBadge><span className="ui-description">No review period is open either. Create one to capture a snapshot and record approval.</span></div>}
                {!g.latest_approval && !!g.periods?.length && <p className="ui-description">No period has been approved yet.</p>}
                {g.periods?.length ? <ul className="overview-periods" aria-label="Open review periods">{g.periods.map((period) => (
                  <li key={period.id} className="overview-period-item">
                    <div className="overview-period-head">
                      <span className="overview-period-name">{period.name}</span>
                      <StatusBadge>{period.state}</StatusBadge>
                    </div>
                    <div className="overview-period-progress">
                      <progress max={Math.max(period.total, 1)} value={period.decided} aria-label={`${period.name} decided ${period.decided} of ${period.total}`} />
                      <span className="overview-period-count">{period.decided.toLocaleString()} / {period.total.toLocaleString()}</span>
                    </div>
                    {period.blocking > 0 && (
                      <p className="overview-period-blocker">{period.blocking.toLocaleString()} blocking approval</p>
                    )}
                  </li>))}</ul> : null}
              </DashboardSection>
            </div>
          </div>
        </div>
      </SodFilters>
    </section>
  )
}
