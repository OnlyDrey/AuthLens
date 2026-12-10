import { AlertTriangle, BarChart3, Building2, CalendarRange, CheckCircle2, ClipboardCheck, ClipboardList, Clock, ExternalLink, ListChecks, Settings2, ShieldCheck, Table2, UserCheck, UsersRound, Wrench } from 'lucide-react'
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { fetchConfiguration } from '@/api/configuration'
import { apiRequest } from '@/api/client'
import { scopeParams, sod, type ContextInfo, type Filters } from '@/api/sod'
import { useHistoryValue, useViewHistory, reviewsHref, type ReviewsView } from '@/hooks/useViewHistory'
import { availableReviewsViews, REVIEWS_VIEWS } from '@/lib/navigationItems'
import { SecondaryNavigation } from '@/components/Shared/Navigation'
import { Card, DataTable, EmptyState, ErrorState, LoadingState, PageHeader, StatusBadge, Toolbar } from '@/components/Shared/Presentation'
import { BarChart, DonutChart, SegmentedProgress } from '@/components/Shared/Charts'
import { CollapsibleDashboardSection, DashboardGrid, DashboardKpiRow, DashboardSection, ScopeBadge } from '@/components/Shared/DashboardPrimitives'
import { InfoList, InfoRow } from '@/components/Shared/InfoList'
import { SortControl } from '@/components/Shared/FilterLayout'
import { FormField } from '@/components/Shared/Controls'
import { Select } from '@/components/Shared/Select'
import { Button, ButtonGroup } from '@/components/Shared/Button'
import { Kpi } from '@/components/Shared/Kpi'
import { useAuthentication } from '@/components/Auth/Authentication'
import { stateTone } from '@/lib/kpiTone'
import { ContextBar, CoverageNotice, PAGE_FIELDS, readFilters, SodFilters, useSodContext, useSodFilters, writeFilters } from '@/components/Sod/SodShared'
import { SodReviews } from '@/components/Sod/SodReviews'
import { SodPeriods } from '@/components/Sod/SodPeriods'
import { AccountReview } from '@/components/Access/AccountReview'
import { MappingAvailability } from '@/components/Access/MappingAvailability'
import { UserDetails } from '@/components/Access/UserAccess'

/**
 * Application-level review workspace. SoD access reviews (Work Queue, Bulk Review, Remediation, Review Periods) reuse the existing review engine,
 * decisions, periods and frozen evidence unchanged and follow the SoD feature switch. Position Changes and Account Review (NAV-3) are the existing
 * account and license review on their shared implementation; they never depend on the SoD switch and their decisions are never merged with SoD
 * access-review decisions. Reports moved to the Reports module (NAV-4).
 * The review context and filters are the same shared state the SoD pages use, so moving between SoD and Reviews never broadens or changes scope.
 */
export function ReviewsWorkspace() {
  const configuration = useQuery({ queryKey: ['configuration'], queryFn: fetchConfiguration }),
    [selected] = useHistoryValue('reviewsView'),
    { change } = useViewHistory(),
    // Unknown (still loading or unreadable) keeps SoD reviews; only an explicit saved "off" turns them off, as in the main navigation.
    sodEnabled = configuration.data?.settings.features?.sod !== false,
    views = availableReviewsViews(sodEnabled),
    view: ReviewsView = selected || 'overview',
    sodPage = REVIEWS_VIEWS.find(item => item.value === view)?.sod === true,
    accountPage = view === 'account-review' || view === 'position-changes'
  return (
    <section className="sod-workspace grid min-w-0 gap-3" aria-label="Access reviews">
      <PageHeader title="Reviews" icon={<ClipboardList size={22} aria-hidden="true" />} />
      <SecondaryNavigation label="Review views" items={views.map(({ value, label, icon }) => ({ value, label, icon, href: reviewsHref(value), active: view === value, onSelect: () => change({ reviewsView: value }) }))} />
      {sodEnabled && !accountPage && <ContextBar />}
      {accountPage ? <AccountReviewPage key={view} positions={view === 'position-changes'} />
        : sodPage && !sodEnabled ? <SodReviewsOff /> : view === 'overview' ? <ReviewsOverview sodEnabled={sodEnabled} /> : view === 'queue' || view === 'bulk' || view === 'remediation' ? <SodReviews tab={view} /> : <SodPeriods />}
    </section>
  )
}

/** SoD access reviews are turned off: decisions, periods, frozen snapshots and reports are kept; nothing is enabled from here. */
function SodReviewsOff() {
  const { change } = useViewHistory(), { canAdmin } = useAuthentication()
  return (
    <Card aria-label="SoD access reviews are turned off">
      <StatusBadge tone="neutral">Turned off</StatusBadge>
      <p>SoD access reviews use SoD evidence, which is turned off in Features. Review decisions, periods, frozen snapshots and reports are kept and return when it is turned on. Account Review is not affected.</p>
      <Toolbar>
        <AccountReviewLink />
        {canAdmin && <Button onClick={() => change({ settings: true, settingsTarget: 'features' })}><Settings2 size={15} aria-hidden="true" />Open Features</Button>}
      </Toolbar>
    </Card>
  )
}

/** Account Review or Position Changes (one shared implementation, NAV-3). Opening an account shows its details here; Back returns to the list. */
function AccountReviewPage({ positions }: { positions: boolean }) {
  const [selected] = useHistoryValue('user'), { change } = useViewHistory()
  const none = { index: -1, total: 0, loading: false, error: null, missing: false, onPrevious: undefined, onNext: undefined }
  // min-w-0: inside the workspace grid the page (and an opened account's details) must not grow wider than the viewport
  return <div className="min-w-0"><MappingAvailability>
    <div hidden={!!selected}><AccountReview onUser={username => change({ user: username, userTrail: [] })} mode={positions ? 'positions' : undefined} /></div>
    {selected && <UserDetails username={selected} parent={positions ? 'Position Changes' : 'Account Review'} navigation={none}
      onBack={() => change({ user: '', userTrail: [] })}
      onCompare={() => change({ page: 'users', accessMode: 'compare', user: '', userContext: {}, userComparison: { a: selected, b: '', validity: 'active', kind: 'roles', difference: '', search: '', areas: [] } })}
      onRole={role => change({ detailRole: role })}
      onRelease={role => change({ page: 'releases', release: { role, status: 'all' }, releaseContext: role, user: '', detailRole: null })} />}
  </MappingAvailability></div>
}

/** Link to Account Review in Reviews (its filters and decisions are unchanged). */
function AccountReviewLink({ primary = false, compact = false }: { primary?: boolean; compact?: boolean }) {
  const { change } = useViewHistory()
  return <a className={`ui-button ${primary ? 'ui-button-primary' : 'ui-button-secondary'} ${compact ? 'ui-button-compact' : 'ui-button-default'}`} href={reviewsHref('account-review')} onClick={event => { if (event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return; event.preventDefault(); change({ page: 'reviews', reviewsView: 'account-review', user: '' }) }}><UserCheck size={compact ? 14 : 16} aria-hidden="true" />Open Account Review</a>
}

type ReviewKind = 'assignment' | 'activity' | 'acceptance'
interface ReviewCoverage { total: number; covered: number; manual: number; derived: number; pending: number; outdated: number; investigate: number; outstanding: number }
interface GroupRow { key: string; label: string; users: number; complete: number; requiring_review: number }
interface ReviewsOverviewData extends ContextInfo {
  progress: { users: number; complete: number; requiring_review: number; partial: number; not_started: number; with_outdated: number; with_removal: number; historical_items: number }
  review_coverage: Record<ReviewKind, ReviewCoverage>
  decisions: Record<ReviewKind, Record<string, number>>
  remediation: { removal_recommended: number; awaiting_action: number; open_actions: number; overdue: number; completed_actions: number; verified_removals: number; investigate: number; compensating_controls: number }
  periods: { scope: 'global'; total: number; open: number; awaiting_approval: number; approved: number; closed: number; rejected: number }
  groups: { group_by: string; available: boolean; reason: string | null; rows: GroupRow[]; distinct_users?: number }
  filtered: boolean
}
/** Review types in the order the Work Queue shows them, with the labels Reports and Evidence uses. */
const KINDS: { kind: ReviewKind; label: string }[] = [{ kind: 'assignment', label: 'Role reviews' }, { kind: 'activity', label: 'Activity reviews' }, { kind: 'acceptance', label: 'Risk reviews' }]
/** Recorded review states per type (the existing decision model; no new states). */
const DECISIONS: Record<ReviewKind, [string, string, 'success' | 'warning' | 'error' | 'neutral'][]> = {
  assignment: [['Keep', 'Keep', 'success'], ['Removal required', 'Removal recommended', 'error'], ['Investigate', 'Investigate (not final)', 'warning']],
  activity: [['Approved', 'Approved', 'success'], ['Conditional', 'Conditional', 'warning'], ['Removal required', 'Removal recommended', 'error'], ['Investigate', 'Investigate (not final)', 'warning']],
  acceptance: [['Accepted', 'Risk accepted', 'success'], ['Rejected', 'Risk rejected', 'error']],
}
const GROUPINGS = [{ value: 'sap_user_group', label: 'SAP user group' }, { value: 'functional_group', label: 'Functional Group' }, { value: 'manager', label: 'Manager' }, { value: 'department', label: 'Department' }, { value: 'site', label: 'Site' }]
const GROUP_SORTS = [{ value: 'name', label: 'Group name' }, { value: 'completion', label: 'Completion' }, { value: 'outstanding', label: 'Users requiring review' }, { value: 'users', label: 'Total users' }]
const percent = (value: number, max: number) => (max ? `${Math.floor((value / max) * 100)}%` : 'No applicable items')

/** Landing page: the SoD access-review dashboard (WP37 / DSH-03) and the separate Account Review card. */
function ReviewsOverview({ sodEnabled }: { sodEnabled: boolean }) {
  return (
    <section className="grid min-w-0 gap-4" aria-label="Reviews overview">
      {sodEnabled ? <AccessReviewsOverview /> : (
        <>
          <SodReviewsOff />
          <AccountReviewsOverview />
        </>
      )}
    </section>
  )
}

/**
 * REV-01 / WP37: operational SoD access-review dashboard for the selected review context. Every figure comes from /api/sod/reviews/overview, which
 * reuses the Work Queue items, the Remediation rows and the period index; filters are the Work Queue's own filters (shared slot), so a drill-down
 * opens a destination with the same population. Period lifecycle figures are global and explicitly marked.
 */
function AccessReviewsOverview() {
  const [context] = useSodContext(),
    [filters, setFilters] = useSodFilters('queue'),
    [stored] = useHistoryValue('sodFilters'),
    { change } = useViewHistory(),
    [groupBy, setGroupBy] = useState('sap_user_group'),
    [groupSort, setGroupSort] = useState('name'),
    [groupDescending, setGroupDescending] = useState(false),
    [groupView, setGroupView] = useState<'table' | 'visual'>('table')
  const params = scopeParams(context, filters, { group_by: groupBy })
  const result = useQuery({ queryKey: ['sod-reviews-overview', params.toString()], queryFn: () => sod<ReviewsOverviewData>('/api/sod/reviews/overview', params) })
  const data = result.data
  // Drill-down keeps the review context and every applied filter, and adds the metric's own constraint.
  const openQueue = (queueProgress: '' | 'outstanding' | 'complete' | 'removal', extra: Filters = {}) =>
    change({ reviewsView: 'queue', queueProgress, ...(Object.keys(extra).length ? { sodFilters: writeFilters(stored, 'queue', PAGE_FIELDS.queue, { ...filters, ...extra }) } : {}) })
  const openRemediation = (tracking: '' | 'untracked' | 'verified') =>
    change({ reviewsView: 'remediation', sodFilters: writeFilters(stored, 'remediation', PAGE_FIELDS.remediation, { ...readFilters(stored, 'remediation'), tracking }) })
  const p = data?.progress, r = data?.remediation, periods = data?.periods
  const outstandingTotal = data ? KINDS.reduce((sum, { kind }) => sum + data.review_coverage[kind].outstanding, 0) : 0
  const outdatedTotal = data ? KINDS.reduce((sum, { kind }) => sum + data.review_coverage[kind].outdated, 0) : 0
  const investigateTotal = data ? KINDS.reduce((sum, { kind }) => sum + data.review_coverage[kind].investigate, 0) : 0
  const recordedTotal = data ? KINDS.reduce((sum, { kind }) => sum + data.review_coverage[kind].manual, 0) : 0
  const derivedTotal = data ? KINDS.reduce((sum, { kind }) => sum + data.review_coverage[kind].derived, 0) : 0
  const rows = (data?.groups.rows ?? []).slice().sort((a, b) => {
    const ratio = (row: GroupRow) => (row.users ? row.complete / row.users : 0)
    const order = groupSort === 'name' ? a.label.localeCompare(b.label) : groupSort === 'completion' ? ratio(a) - ratio(b) : groupSort === 'outstanding' ? a.requiring_review - b.requiring_review : a.users - b.users
    return (groupDescending ? -order : order) || a.label.localeCompare(b.label)
  })
  const groupFilter = (row: GroupRow): Filters | null =>
    groupBy === 'sap_user_group' && row.key ? { group: '', groups: [row.key] }
      : groupBy === 'functional_group' ? { functional_group: '', functional_groups: [row.key] }
      : groupBy === 'manager' ? { manager: '', managers: [row.key] } : null   // department and site have no Work Queue filter
  const scopeKind = data?.frozen ? 'frozen' : data?.filtered ? 'filtered' : 'current'
  return (
    <section className="grid min-w-0 gap-3" aria-label="SoD access reviews">
      <SodFilters view="sod_queue" workspace="reviews-overview" filters={filters} setFilters={setFilters} storageKey="authlens-reviews-overview-filter-sidebar" defaultOpen={false} persistOpen={false}
        fields={['group', 'username', 'risk', 'activity', 'role', 'role_suffix', 'tcode', 'category', 'validity']}
        actions={<Button variant="primary" onClick={() => openQueue('')}><ExternalLink size={15} aria-hidden="true" />Open Work Queue</Button>}>
        <CoverageNotice info={data} />
        <div className="flex flex-wrap items-center gap-2" data-testid="access-review-scope">
          <ScopeBadge kind={scopeKind} />
          <p className="ui-description">
            SoD access reviews (roles, activities and risks) in the selected review context{data?.filtered ? ' and applied Work Queue filters' : ''}.{' '}
            {data?.frozen ? 'Frozen snapshot (read only).' : 'Live evidence (updates with imports).'} Account Review is counted separately below.
          </p>
        </div>
        {result.isError ? <ErrorState error={result.error} onRetry={() => void result.refetch()} title="The Reviews Overview could not be loaded" /> : !data || !p || !r || !periods ? <LoadingState /> : (
          <div className="dashboard-workspace grid min-w-0 gap-4">
            {/* Primary KPI cards */}
            <DashboardKpiRow label="Review key figures">
              <Kpi layout="expanded" icon={<UsersRound size={16} />} label="Users in scope" value={p.users.toLocaleString()}
                note={data.filtered ? 'Filtered population' : 'All users in review context'}
                onClick={() => openQueue('')} navigates data={{ metric: 'users_in_scope' }} />
              <Kpi layout="expanded" icon={<CheckCircle2 size={16} />} label="Users with completed reviews" value={p.complete.toLocaleString()}
                tone={p.complete ? 'success' : 'neutral'} note={p.users ? `${percent(p.complete, p.users)} of users in scope` : 'No applicable items'}
                onClick={() => openQueue('complete')} navigates data={{ metric: 'users_complete' }} />
              <Kpi layout="expanded" icon={<Clock size={16} />} label="Users requiring review" value={p.requiring_review.toLocaleString()}
                tone={p.requiring_review ? 'warning' : 'neutral'} note={`${p.not_started.toLocaleString()} not started · ${p.partial.toLocaleString()} partly reviewed`}
                onClick={() => openQueue('outstanding')} navigates data={{ metric: 'users_requiring_review' }} />
              <Kpi layout="expanded" icon={<AlertTriangle size={16} />} label="Outstanding review items" value={outstandingTotal.toLocaleString()}
                tone={outstandingTotal ? 'warning' : 'neutral'} note="Pending, under investigation and outdated (deduplicated)"
                onClick={() => openQueue('outstanding')} navigates data={{ metric: 'outstanding_items' }} />
            </DashboardKpiRow>

            {/* Row 1 (3 columns on desktop, DSH-03): Access Review Progress + Review Coverage + Requires Attention */}
            <DashboardGrid columns={3}>
              <DashboardSection title="Access Review Progress" icon={<UsersRound size={18} aria-hidden="true" />}
                tip="Each user in scope is in exactly one mutually exclusive state: Completed, Partly reviewed or Not started. Removal recommendations and outdated decisions overlap with these states and are shown under Requires Attention.">
                <DonutChart
                  label="Access Review Progress"
                  total={p.users}
                  centerValue={p.users ? percent(p.complete, p.users) : '—'}
                  centerLabel={p.users ? 'complete' : 'no users'}
                  segments={[
                    { key: 'complete', label: 'Completed', value: p.complete, tone: 'success', onOpen: () => openQueue('complete'), title: `Users with completed reviews: ${p.complete.toLocaleString()} of ${p.users.toLocaleString()}` },
                    { key: 'partial', label: 'Partly reviewed', value: p.partial, tone: 'warning', onOpen: () => openQueue('outstanding'), title: `Partly reviewed users: ${p.partial.toLocaleString()} of ${p.users.toLocaleString()}` },
                    { key: 'not_started', label: 'Not started', value: p.not_started, tone: 'neutral', onOpen: () => openQueue('outstanding'), title: `Users not yet started: ${p.not_started.toLocaleString()} of ${p.users.toLocaleString()}` },
                  ]}
                  caption={p.users ? `${p.complete.toLocaleString()} of ${p.users.toLocaleString()} users have all review items covered.` : 'No SAP users have applicable review items in this scope.'}
                />
              </DashboardSection>

              <DashboardSection title="Review Coverage" icon={<ShieldCheck size={18} aria-hidden="true" />}
                tip="Covered means decided by a recorded decision or derived from other decisions (each item counted once). Derived risk coverage is not formal risk acceptance, and coverage is not verified remediation. Review types are never combined into one percentage.">
                <div className="grid gap-3">
                  {KINDS.map(({ kind, label }) => {
                    const c = data.review_coverage[kind]
                    const uncovered = Math.max(0, c.total - c.covered)
                    return (
                      <SegmentedProgress
                        key={kind}
                        label={label}
                        summary={c.total ? `${c.covered.toLocaleString()} / ${c.total.toLocaleString()}` : 'No applicable items'}
                        percent={c.total ? percent(c.covered, c.total) : undefined}
                        total={c.total}
                        segments={[
                          { key: 'recorded', label: 'Recorded', value: c.manual, tone: 'success' },
                          { key: 'derived', label: 'Derived', value: c.derived, tone: 'info' },
                          { key: 'uncovered', label: 'Uncovered', value: uncovered, tone: 'neutral' },
                        ]}
                        detail={c.total > 0 ? (
                          <>
                            <span><span className="chart-swatch" data-tone="success" aria-hidden="true" /> Recorded {c.manual.toLocaleString()}</span>
                            <span><span className="chart-swatch" data-tone="info" aria-hidden="true" /> Derived {c.derived.toLocaleString()}</span>
                            <span><span className="chart-swatch" data-tone="neutral" aria-hidden="true" /> Uncovered {uncovered.toLocaleString()}</span>
                            {kind === 'acceptance' && c.derived > 0 && <span>· Derived risk coverage is not formal risk acceptance</span>}
                          </>
                        ) : undefined}
                      />
                    )
                  })}
                </div>
              </DashboardSection>

              <DashboardSection title="Requires Attention" icon={<ListChecks size={18} aria-hidden="true" />}
                tip={`Actionable follow-up categories in the current scope. Categories can overlap (for example, an outdated decision or a user with removal recommendations), so do not sum them; the authoritative deduplicated total is ${outstandingTotal.toLocaleString()} outstanding review items.`}>
                <InfoList>
                  {KINDS.map(({ kind, label }) => {
                    const c = data.review_coverage[kind]
                    const pendingAndInvestigate = c.pending + c.investigate
                    return (
                      <InfoRow key={kind} label={`Pending ${label.toLowerCase()}`} value={pendingAndInvestigate.toLocaleString()}
                        tone={pendingAndInvestigate ? 'warning' : 'neutral'} onClick={() => openQueue('outstanding')} navigates
                        note={c.investigate ? `${c.investigate.toLocaleString()} under investigation` : undefined} />
                    )
                  })}
                  <InfoRow label="Outdated decisions" value={outdatedTotal.toLocaleString()} tone={outdatedTotal ? 'warning' : 'neutral'}
                    onClick={() => openQueue('outstanding')} navigates
                    note={p.with_outdated ? `${p.with_outdated.toLocaleString()} users affected · evidence changed` : undefined} />
                  <InfoRow label="Items under investigation" value={investigateTotal.toLocaleString()} tone={investigateTotal ? 'warning' : 'neutral'}
                    onClick={() => openQueue('outstanding')} navigates />
                  <InfoRow label="Users with removal recommendations" value={p.with_removal.toLocaleString()} tone={p.with_removal ? 'error' : 'neutral'}
                    onClick={() => openQueue('removal')} navigates />
                </InfoList>
              </DashboardSection>
            </DashboardGrid>

            {/* Row 2: Organizational review progress (full-width for table legibility) */}
            <DashboardSection title="Organizational review progress" icon={<Building2 size={18} aria-hidden="true" />}
              actions={data.groups.available && rows.length > 0 ? (
                <ButtonGroup label="Organizational progress display" value={groupView} onChange={value => setGroupView(value as 'table' | 'visual')}
                  options={[{ value: 'table', label: 'Table', icon: <Table2 size={14} aria-hidden="true" /> }, { value: 'visual', label: 'Visual', icon: <BarChart3 size={14} aria-hidden="true" /> }]} />
              ) : undefined}>
              <Toolbar aria-label="Organizational grouping">
                <FormField label="Group by"><Select value={groupBy} onChange={(event) => setGroupBy(event.target.value)}>{GROUPINGS.map((g) => <option key={g.value} value={g.value}>{g.label}</option>)}</Select></FormField>
                <SortControl label="Sort groups" value={groupSort} options={GROUP_SORTS} descending={groupDescending} onChange={setGroupSort} onDescending={setGroupDescending} />
              </Toolbar>
              {!data.groups.available ? <p role="status" className="ui-description">{data.groups.reason}</p>
                : !rows.length ? <EmptyState>No SAP users with access-review items match the selected scope.</EmptyState>
                : groupView === 'visual' ? (
                  <div className={rows.length > 12 ? 'max-h-[26rem] overflow-y-auto pr-1' : undefined}>
                    <BarChart label="Organizational review completion" max={100} data={rows.map(row => {
                      const pct = row.users ? Math.floor((row.complete / row.users) * 100) : 0
                      const filter = groupFilter(row)
                      return {
                        key: row.key || '__none__',
                        label: row.label,
                        value: pct,
                        note: `% (${row.complete.toLocaleString()}/${row.users.toLocaleString()})`,
                        title: `${row.label}: ${row.complete.toLocaleString()} of ${row.users.toLocaleString()} users complete (${pct}%), ${row.requiring_review.toLocaleString()} requiring review`,
                        ariaLabel: `${row.label}: ${pct}% complete, ${row.complete.toLocaleString()} of ${row.users.toLocaleString()} users`,
                        onOpen: filter ? () => openQueue('', filter) : undefined,
                      }
                    })} />
                  </div>
                ) : (
                  <DataTable caption="Users and completed access reviews per group" regionLabel="Organizational review progress table" density="compact" sticky={rows.length > 10}>
                    <thead>
                      <tr>
                        <th scope="col">{GROUPINGS.find((g) => g.value === groupBy)?.label}</th>
                        <th scope="col" data-align="end">Users</th>
                        <th scope="col" data-align="end">Complete</th>
                        <th scope="col" data-align="end">Requiring review</th>
                        <th scope="col">Completion</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((row) => {
                        const filter = groupFilter(row)
                        const pct = row.users ? Math.floor((row.complete / row.users) * 100) : 0
                        return (
                          <tr key={row.key || '__none__'}>
                            <th scope="row">{filter ? <button type="button" className="text-link" onClick={() => openQueue('', filter)} aria-label={`Open the Work Queue for ${row.label}`}>{row.label}</button> : row.label}</th>
                            <td data-align="end">{row.users.toLocaleString()}</td>
                            <td data-align="end">{row.complete.toLocaleString()}</td>
                            <td data-align="end">{filter && row.requiring_review ? <button type="button" className="text-link" onClick={() => openQueue('outstanding', filter)} aria-label={`Open users requiring review in ${row.label}`}>{row.requiring_review.toLocaleString()}</button> : row.requiring_review.toLocaleString()}</td>
                            <td>
                              <div className="org-progress-bar">
                                <div className="org-progress-bar-track" role="progressbar" aria-valuenow={row.complete} aria-valuemin={0} aria-valuemax={row.users || 1} aria-label={`${row.complete} of ${row.users} users complete in ${row.label}`}>
                                  <span className="org-progress-bar-fill" style={{ width: `${row.users ? (row.complete / row.users) * 100 : 0}%` }} />
                                </div>
                                <span className="org-progress-bar-pct">{row.users ? `${pct}%` : '—'}</span>
                              </div>
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </DataTable>
                )}
              {data.groups.available && rows.length > 0 && (
                <p className="ui-description">A user in several groups counts in each group; {(data.groups.distinct_users ?? 0).toLocaleString()} distinct users in total. Users without a value are listed in their own row.{groupBy === 'department' || groupBy === 'site' ? ' Department and site have no Work Queue filter, so their rows do not open the Work Queue.' : ''}</p>
              )}
            </DashboardSection>

            {/* Row 3: Review Decision Details (collapsed by default) */}
            <CollapsibleDashboardSection title="Review Decision Details" icon={<ClipboardCheck size={18} aria-hidden="true" />}
              summary={`${recordedTotal.toLocaleString()} recorded · ${derivedTotal.toLocaleString()} derived · ${outdatedTotal.toLocaleString()} outdated`}
              tip="Recorded decision states separated by review type (roles, activities and risks), alongside derived coverage and outdated items.">
              <DashboardGrid columns={3}>
                {KINDS.map(({ kind, label }) => (
                  <div key={kind} className="grid gap-1.5">
                    <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">{label}</h3>
                    <InfoList label={`${label} decisions`}>
                      {DECISIONS[kind].map(([state, name, tone]) => (
                        <InfoRow key={state} label={name} value={(data.decisions[kind][state] ?? 0).toLocaleString()} tone={data.decisions[kind][state] ? tone : 'neutral'} />
                      ))}
                      {data.review_coverage[kind].derived > 0 && <InfoRow label="Derived coverage (no own decision)" value={data.review_coverage[kind].derived.toLocaleString()} />}
                      {data.review_coverage[kind].outdated > 0 && <InfoRow label="Outdated (superseded evidence)" value={data.review_coverage[kind].outdated.toLocaleString()} tone="warning" />}
                    </InfoList>
                  </div>
                ))}
              </DashboardGrid>
            </CollapsibleDashboardSection>

            {/* Row 4 (3 columns on desktop, DSH-03): Remediation + Review Periods + Account Reviews */}
            <DashboardGrid columns={3}>
              <DashboardSection title="Remediation" icon={<Wrench size={18} aria-hidden="true" />}
                tip="Removal recommendations are decisions, not proof of removal. Verified removals confirm newer imported SAP data no longer contains the assignment.">
                <InfoList>
                  <InfoRow primary label="Assignments recommended for removal" value={r.removal_recommended.toLocaleString()} tone={r.removal_recommended ? 'error' : 'neutral'} onClick={() => openRemediation('')} navigates note="Recommendation, not proof of removal." />
                  <InfoRow label="Awaiting a remediation action" value={r.awaiting_action.toLocaleString()} tone={r.awaiting_action ? 'warning' : 'neutral'} onClick={() => openRemediation('untracked')} navigates />
                  <InfoRow label="Open remediation actions" value={r.open_actions.toLocaleString()} onClick={() => openRemediation('')} navigates />
                  <InfoRow label="Overdue actions" value={r.overdue.toLocaleString()} tone={r.overdue ? 'error' : 'neutral'} />
                  <InfoRow label="Actions recorded as completed" value={r.completed_actions.toLocaleString()} note="Manually recorded, not proof of removal." />
                  <InfoRow label="Removals confirmed by SAP evidence" value={r.verified_removals.toLocaleString()} tone={r.verified_removals ? 'success' : 'neutral'} onClick={() => openRemediation('verified')} navigates note="Newer SAP evidence no longer contains the assignment." />
                </InfoList>
              </DashboardSection>
              <DashboardSection title="Review Periods" icon={<CalendarRange size={18} aria-hidden="true" />} scope="global"
                tip="Global: counts every review period you can open, independent of the selected review context or filters."
                footnote="Global: every review period you can open, not limited by the review context or filters.">
                <InfoList>
                  <InfoRow label="Open periods (Draft, In review)" value={periods.open.toLocaleString()} onClick={() => change({ reviewsView: 'periods' })} navigates />
                  <InfoRow label="Awaiting approval" value={periods.awaiting_approval.toLocaleString()} tone={periods.awaiting_approval ? 'warning' : 'neutral'} onClick={() => change({ reviewsView: 'periods' })} navigates />
                  <InfoRow label="Approved" value={periods.approved.toLocaleString()} tone={periods.approved ? 'success' : 'neutral'} />
                  <InfoRow label="Closed" value={periods.closed.toLocaleString()} />
                  {periods.rejected > 0 && <InfoRow label="Rejected (returned for review)" value={periods.rejected.toLocaleString()} tone="warning" />}
                </InfoList>
              </DashboardSection>
              <AccountReviewsOverview compact />
            </DashboardGrid>
          </div>
        )}
      </SodFilters>
    </section>
  )
}

interface AccountReviewSummary { loaded: boolean; summary: Record<string, number | null> }

/**
 * Account Review counters for the whole SAP account population (Account Review page filters do not apply here). Account Review records account
 * and license findings; its decisions are separate from SoD access-review decisions and are counted separately.
 */
function AccountReviewsOverview({ compact = false }: { compact?: boolean }) {
  const result = useQuery({ queryKey: ['account-review', 'reviews-overview'], queryFn: () => apiRequest<AccountReviewSummary>('/api/account-review?limit=1') })
  const data = result.data, value = (key: string) => (data?.summary[key] ?? 0).toLocaleString()
  return (
    <DashboardSection title="Account reviews" icon={<UserCheck size={18} aria-hidden="true" />} scope="independent"
      actions={<AccountReviewLink primary={!compact} compact={compact} />}
      tip="Account Review checks SAP accounts against Employee Directory and license evidence (validity, locks, technical users, position changes). Its decisions are separate from SoD access-review decisions and are not included in access-review counters.">
      <p className="ui-description" data-testid="account-review-scope">Separate from SoD access reviews; Account Review page filters do not apply here.</p>
      {result.isError ? <ErrorState error={result.error} onRetry={() => void result.refetch()} title="Account Review progress could not be loaded" />
        : !data ? <LoadingState />
        : !data.loaded ? <p className="ui-description" role="status">No SAP user data is loaded yet.</p>
        : compact ? (
          <InfoList label="Account review progress">
            <InfoRow label="SAP accounts" value={value('total')} />
            <InfoRow label="Requiring review" value={value('requiring_review')} tone={stateTone('Needs review', data.summary.requiring_review ?? 0)} />
            <InfoRow label="Completed" value={value('completed')} tone={stateTone('Complete', data.summary.completed ?? 0)} />
          </InfoList>
        ) : (
          <section className="sod-tiles" aria-label="Account review progress">
            <Kpi layout="expanded" label="SAP accounts" value={value('total')} />
            <Kpi layout="expanded" label="Requiring review" value={value('requiring_review')} tone={stateTone('Needs review', data.summary.requiring_review ?? 0)} />
            <Kpi layout="expanded" label="Completed" value={value('completed')} tone={stateTone('Complete', data.summary.completed ?? 0)} />
          </section>
        )}
    </DashboardSection>
  )
}
