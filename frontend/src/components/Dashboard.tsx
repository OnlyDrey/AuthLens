import {Fragment,useState,type ReactNode} from 'react'
import {type SubjectFiltersValue} from '@/components/Shared/OrganizationFilter'
import {DashboardFilterControls,DashboardFilterSummary,activeFilterCount,dashboardFilterParams,emptyDashboardFilters,usesDashboardOnlyDimensions,type DashboardFilterValue} from '@/components/DashboardFilters'
import {Button} from '@/components/Shared/Button'
import {FilterLayout,PageToolbar} from '@/components/Shared/FilterLayout'
import {useModules} from '@/hooks/useModules'
import {ModuleBadge} from '@/components/Modules/ModuleBadge'
import {useSourceEvidence} from '@/components/Settings/SourceStatus'
import { EmptyState, PageHeader, SectionHeader, StatusBadge, Toolbar } from '@/components/Shared/Presentation'
import { ModeBadge } from '@/components/Shared/StatusBadges'
import { RefreshCw, AlertTriangle, CheckCircle2, Loader2, CircleDashed, LayoutDashboard, ShieldAlert, ShieldCheck, HeartPulse, BarChart3, SlidersHorizontal, UsersRound as ConflictUsers, Layers, ExternalLink, Eraser } from 'lucide-react'
import { formatTimestamp } from '@/lib/dateFormat'
import { useQuery } from '@tanstack/react-query'
import {
  ArrowUpRight,
  BookUser,
  ClipboardCheck,
  Database,
  LibraryBig,
  Tag,
  Terminal,
  UsersRound,
  Network,
  FileCheck2,
  CalendarDays,
  MailCheck,
  UserCog,
} from 'lucide-react'
import { apiRequest } from '@/api/client'
import { useViewHistory } from '@/hooks/useViewHistory'
import { kpiTone } from '@/lib/kpiTone'
import { useApplicationData } from '@/state/ApplicationData'
import { InfoList, InfoRow } from '@/components/Shared/InfoList'
import { BarChart, DonutChart, StackedBar } from '@/components/Shared/Charts'
import { DashboardKpiRow, DashboardSection, ScopeBadge } from '@/components/Shared/DashboardPrimitives'
import { Kpi } from '@/components/Shared/Kpi'
import { Dialog } from '@/components/Shared/Dialog'
import { MATCH_HEALTH_LEGEND } from '@/lib/health'
import { ASSIGNMENT_BANDS } from '@/lib/assignmentBands'
import { sourceState } from '@/lib/sourceState'
import { fetchConfiguration } from '@/api/configuration'
import { useAuthentication } from '@/components/Auth/Authentication'
/** Cards below the primary KPI strip, in reading order (DSH-02). Reordering this list reorders the rendered elements. */
export const DASHBOARD_CARDS = ['access-landscape', 'directory-health', 'role-distribution', 'assignment-distribution', 'account-review', 'sod'] as const
type DashboardCard = (typeof DASHBOARD_CARDS)[number]
const SOURCE_NAMES: Record<string, string> = { roles: 'Role Catalogue', role_suffixes: 'Role Suffixes', role_tcodes: 'Role Transactions', users: 'User–Role Mapping', employees: 'Employee Directory', sod: 'SoD Matrix' }
const SOURCE_ICONS: Record<string, typeof Database> = { roles: LibraryBig, role_suffixes: Tag, role_tcodes: Terminal, users: UsersRound, employees: BookUser, sod: ShieldCheck }
/** Account Review filter applied when a Dashboard metric opens it. Each value is a real finding the review list can filter by. */
const REVIEW_FINDING: Record<string, string> = {
  outdated: 'stale', position_changes: 'position_change', reviewed: 'reviewed', pending: 'pending', ad_disabled_open: 'ad_disabled_open',
  unresolved: 'directory_match', directory_missing: 'directory_missing', directory_ambiguous: 'directory_ambiguous', email_matches: 'matched',
}
type Lifecycle = 'loading' | 'no-source' | 'initial-load' | 'ready' | 'refreshing' | 'refresh-failed' | 'unavailable'
/** Data lifecycle shown above the cards; previously validated data is never hidden by a refresh. */
function dashboardLifecycle({ fetching, failed, loading, hasValidatedData, hasEnabledSource }: { fetching: boolean; failed: boolean; loading: boolean; hasValidatedData: boolean; hasEnabledSource: boolean }): Lifecycle {
  if (fetching) return 'loading'
  if (!hasEnabledSource && !hasValidatedData) return 'no-source'
  if (loading && !hasValidatedData) return 'initial-load'
  if (failed && hasValidatedData) return 'refresh-failed'
  if (loading) return 'refreshing'
  return hasValidatedData ? 'ready' : 'unavailable'
}
function DataLifecycleStatus({ state, validatedAt, warning, onConfigure, canAdmin }: { state: Lifecycle; validatedAt?: string | null; warning?: string | null; onConfigure: () => void; canAdmin: boolean }) {
  const stamp = validatedAt ? formatTimestamp(validatedAt) : null
  if (state === 'no-source') return (
    <div className="dashboard-status" data-state={state} role="status">
      <Database size={18} aria-hidden="true" />
      <p><strong>No SAP source is configured yet.</strong> {canAdmin ? 'Connect a role catalogue and a user access export to see metrics; nothing is shown as zero until data exists.' : 'Contact an administrator to configure SAP data sources.'}</p>
      {canAdmin && <Button size="compact" onClick={onConfigure}><Database size={14} aria-hidden="true"/>Configure data sources</Button>}
    </div>
  )
  const text: Record<Exclude<Lifecycle, 'no-source'>, string> = {
    loading: 'Loading overview…',
    'initial-load': 'Loading and validating SAP data…',
    refreshing: `Refreshing in the background. Showing data validated ${stamp ?? 'earlier'}.`,
    'refresh-failed': `The latest refresh did not complete. Showing previously validated data${stamp ? ` from ${stamp}` : ''}${warning ? `: ${warning}` : '.'}`,
    unavailable: canAdmin ? 'Source data is unavailable. Review Health & Diagnostics.' : 'Source data is currently unavailable.',
    ready: stamp ? `Data validated ${stamp}.` : '',
  }
  if (!text[state]) return null
  return (
    <p className="dashboard-status" data-state={state} role={state === 'refresh-failed' ? 'alert' : 'status'} aria-live="polite">
      {(state === 'refreshing' || state === 'initial-load' || state === 'loading') && <Loader2 size={14} className="dashboard-status-icon animate-spin" aria-hidden="true" />}
      {state === 'ready' && <CheckCircle2 size={14} className="dashboard-status-icon" data-tone="success" aria-hidden="true" />}
      {(state === 'refresh-failed' || state === 'unavailable') && <AlertTriangle size={14} className="dashboard-status-icon" data-tone="warning" aria-hidden="true" />}
      <span>{text[state]}</span>
    </p>
  )
}
interface Metric {
  id: string
  label: string
  value: number | null
  destination: 'roles' | 'users' | 'releases' | 'employees' | 'review'
  context: string
  unavailable_reason: string | null
}
interface Source {
  id: 'roles' | 'role_suffixes' | 'role_tcodes' | 'users' | 'employees'
  name: string
  enabled: boolean
  configured: boolean
  available: boolean
  last_import?:string|null
  last_checked?:string|null
}
interface SodOverviewResponse {
  governance: {
    available: boolean
    reason?: string | null
    missing?: string[]
    users_with_conflicts?: number
    user_risk_findings?: number
    activities?: Record<string, number>
    acceptance?: Record<string, number>
    review_coverage?: Record<string, { total: number; reviewed: number }>
    remediation?: { open_actions: number; overdue: number }
  }
}
interface DashboardResponse {
  metrics: Metric[]
  sources?: Source[] | null
  role_distribution?: Record<string, number> | null
  assignment_distribution?: Record<string, number> | null
  review_population?: number | null
  scope?: { user_filters_applied: boolean; access_scope_empty?: boolean; access_semantics?: string; role_distribution?: string; global_metrics?: string[] }
  population_usernames?: string[] | null
  coverage_total?: number
  last_successful_refresh?: string | null
  coordinated_refresh?: {
    status?: string | null
    last_attempted_at?: string | null
    last_successful_at?: string | null
    previous_preserved?: boolean
    generation_consistency?: string | null
    skew_status?: string | null
    timestamp_skew_seconds?: number | null
    skew_message?: string | null
  } | null
  source_warning?: string | null
  notice: string
}
export function Dashboard() {
  const { canAdmin, canReview, user } = useAuthentication()
  const { view, change } = useViewHistory(),
    { loading } = useApplicationData()
  const [filters,setFilters]=useState<DashboardFilterValue>(emptyDashboardFilters)
  const subjectParameters=dashboardFilterParams(filters).toString(),activeCount=activeFilterCount(filters),filtered=activeCount>0
  const userScopeKey = user ? `${user.id}:${user.role}:${user.access_scope ?? 'all'}:${(user.access_groups ?? []).join(',')}` : 'local'
  const sourceEvidence=useSourceEvidence('roles', canAdmin)
  const configuration=useQuery({queryKey:['configuration'],queryFn:fetchConfiguration})
  const sodEnabled=configuration.data?.settings.features?.sod===true
  const sodSummary=useQuery<SodOverviewResponse>({queryKey:['sod-overview',subjectParameters,userScopeKey],enabled:sodEnabled,placeholderData:(prev,prevQuery)=>prevQuery?.queryKey[2]===userScopeKey?prev:undefined,queryFn:({signal})=>apiRequest<SodOverviewResponse>('/api/sod/overview'+(subjectParameters?'?'+subjectParameters:''),'GET',undefined,signal)})
  const openSod=(sodView:'overview'|'risk-matrix'|'activity-matrix'|'reviews')=>change({page:'sod',sodView,settings:false,detailRole:null,sodFilters:{...view.sodFilters,shared:{...view.sodFilters?.shared,...subjectFilters}}})
  const openReviews=(reviewsView:'overview'|'queue'|'remediation')=>change({page:'reviews',reviewsView,settings:false,detailRole:null,sodFilters:{...view.sodFilters,shared:{...view.sodFilters?.shared,...subjectFilters}}})
  const query = useQuery<DashboardResponse>({
    queryKey: ['dashboard',subjectParameters,userScopeKey],
    placeholderData: (prev, prevQuery) => (prevQuery?.queryKey[2] === userScopeKey ? prev : undefined),
    queryFn: ({ signal }) =>
      apiRequest<DashboardResponse>('/api/dashboard'+(subjectParameters?'?'+subjectParameters:''), 'GET', undefined, signal),
  })
  type DashboardData = NonNullable<typeof query.data>
  /** Drill-down context. Dimensions that only the dashboard knows are carried as the resolved usernames (up to 500); otherwise the organization filters travel as they are. */
  const dashboardOnly=usesDashboardOnlyDimensions(filters),population=query.data?.population_usernames
  const subjectFilters:SubjectFiltersValue=dashboardOnly&&population?{functional_groups:[],managers:[],usernames:population}:{functional_groups:filters.functional_groups,managers:filters.managers,usernames:filters.usernames}
  const globalMetrics=filtered?query.data?.scope?.global_metrics??[]:[]
  const open = (metric: Metric, area='') =>
    metric.destination === 'review'
      ? change({
          page: 'reviews',
          // Position changes have their own page (pending changes by default); the other review metrics filter Account Review (both in Reviews, NAV-3).
          reviewsView: metric.id === 'position_changes' ? 'position-changes' : 'account-review',
          accountReviewFilters:{search:'',licenses:[],states:[],sort:'username',descending:false,groups:subjectFilters.functional_groups,managers:subjectFilters.managers,usernames:subjectFilters.usernames},
          kpiNavigation:{...view.kpiNavigation,users:(view.kpiNavigation?.users||0)+1},
          user: '',
          reviewFindings: [
            REVIEW_FINDING[metric.id] ?? 'any'],
          settings: false,
          detailRole: null,
        })
      : metric.destination === 'employees'
        ? (canAdmin ? change({ settings: true, settingsTarget: 'employees' }) : undefined)
        : change({
            page: metric.destination,
            accessSubjectFilters: metric.destination==='users'||metric.destination==='releases'?subjectFilters:undefined,
            kpiNavigation: {
              ...view.kpiNavigation,
              [metric.destination]:
                (view.kpiNavigation?.[metric.destination] || 0) + 1,
            },
            ...(metric.destination === 'users'
              ? { user: '', userContext: {}, accessMode: 'directory' as const }
              : {}),
            ...(metric.destination === 'releases' ? { release: null } : {}),
            ...(metric.destination === 'roles' ? { comparison: false, catalogueArea:area } : {}),
            detailRole: null,
            settings: false,
          })
  const iconFor = (metric: Metric) => metric.id === 'account_review' ? ClipboardCheck
    : metric.id === 'position_changes' ? UserCog
    : metric.id === 'areas' ? Network
    : metric.id === 'releases' ? FileCheck2
    : metric.id === 'expired' || metric.id === 'future' ? CalendarDays
    : metric.id.includes('match') || metric.id === 'unresolved' ? MailCheck
    : metric.destination === 'users' ? UsersRound : Database
  /** Displayed value of one metric: a skeleton while loading, a stated reason when unavailable. */
  const present = (metric: Metric, coverage = 0) => {
    const unavailable = metric.value === null
    const value: ReactNode = unavailable
      ? (loading && !metric.unavailable_reason?.toLowerCase().includes('disabled') ? <><span className="dashboard-skeleton" aria-hidden="true"/><span className="sr-only">Loading</span></> : 'Unavailable')
      : coverage ? `${metric.value!.toLocaleString()} / ${coverage.toLocaleString()}` : metric.value!.toLocaleString()
    return { unavailable, value }
  }
  /** One metric as an information row. `primary` gives the figure more weight; `label` overrides the API wording. */
  const row = (metric: Metric, opts: { primary?: boolean; label?: string; disabled?: boolean; note?: string } = {}) => {
    const Icon = iconFor(metric), { unavailable, value } = present(metric)
    return <InfoRow key={metric.id} primary={opts.primary} icon={<Icon size={opts.primary ? 18 : 16} aria-hidden="true" />} label={opts.label ?? metric.label} ariaLabel={opts.label ?? metric.label} title={metric.context} value={value} data={{ metric: metric.id }}
      tone={kpiTone(metric.id, metric.value)}
      note={opts.note ?? (unavailable ? metric.unavailable_reason : globalMetrics.includes(metric.id) ? 'Global: not limited by the dashboard filters' : undefined)}
      onClick={opts.disabled ? undefined : () => open(metric)} navigates={!opts.disabled} />
  }
  const [allAreas,setAllAreas]=useState(false)
  const modules=useModules()
  const lifecycle = dashboardLifecycle({
    fetching: query.isLoading,
    failed: query.isError || !!query.data?.source_warning,
    loading,
    hasValidatedData: !!query.data?.metrics.some(metric => metric.value !== null),
    hasEnabledSource: canAdmin
      ? (!query.data?.sources || query.data.sources.some(source => source.configured && source.enabled))
      : Boolean(configuration.data?.has_usable_data || query.data?.metrics.some(metric => metric.value !== null)),
  })
  const metricOf = (d: DashboardData, id: string) => d.metrics.find(m => m.id === id)
  const list = (d: DashboardData, ids: readonly string[]) => ids.map(id => metricOf(d, id)).filter((m): m is Metric => !!m)
  const sodGovernance = sodSummary.data?.governance
  const sodPendingCount = sodGovernance?.available
    ? (sodGovernance.review_coverage
        ? Object.values(sodGovernance.review_coverage).reduce((total, item) => total + Math.max(0, item.total - item.reviewed), 0)
        : (sodGovernance.activities?.Pending || 0) + (sodGovernance.activities?.Outdated || 0) + (sodGovernance.acceptance?.Pending || 0) + (sodGovernance.acceptance?.Outdated || 0))
    : null
  const sodBusy = sodEnabled && (!sodGovernance || (!sodGovernance.available && loading)) && !sodSummary.isError

  /** B. Primary KPI cards: global access volume plus SoD/review operational signals when enabled. Never zero-fills loading or unavailable states. */
  const renderPrimaryKpis = (d: DashboardData) => {
    const users = metricOf(d, 'users'), assignments = metricOf(d, 'assignments')
    const metricKpi = (metric: Metric | undefined, fallbackLabel: string, icon: ReactNode) => {
      if (!metric) return null
      const { unavailable, value } = present(metric)
      return (
        <Kpi layout="expanded" icon={icon} label={metric.label || fallbackLabel} value={value}
          tone={kpiTone(metric.id, metric.value)}
          note={unavailable ? metric.unavailable_reason : filtered ? 'Filtered population' : 'All validated SAP users'}
          title={metric.context} data={{ metric: metric.id }} onClick={() => open(metric)} navigates />
      )
    }
    const sodKpiValue = (readyValue: number | null) =>
      sodSummary.isError && !sodGovernance ? 'Error'
        : sodBusy ? <><span className="dashboard-skeleton" aria-hidden="true" /><span className="sr-only">Loading</span></>
        : sodGovernance?.available && readyValue !== null ? readyValue.toLocaleString()
        : 'Unavailable'
    const sodKpiNote = (readyNote: string) =>
      sodSummary.isError && !sodGovernance ? 'SoD analysis could not be loaded'
        : sodBusy ? 'Preparing SoD analysis…'
        : sodGovernance?.available ? readyNote
        : 'SoD analysis unavailable'
    return (
      <DashboardKpiRow label="Dashboard key figures" count={sodEnabled ? 4 : 2}>
        {metricKpi(users, 'SAP users', <UsersRound size={16} />)}
        {metricKpi(assignments, 'Role assignment records', <Layers size={16} />)}
        {sodEnabled && (
          <Kpi layout="expanded" icon={<ConflictUsers size={16} />} label="Users with potential conflicts"
            value={sodKpiValue(sodGovernance?.users_with_conflicts ?? 0)}
            tone={sodGovernance?.available ? kpiTone('users_with_conflicts', sodGovernance.users_with_conflicts ?? 0) : 'neutral'}
            note={sodKpiNote('Potential conflicts in scope')}
            data={{ metric: 'sod_conflicts' }}
            onClick={sodGovernance?.available ? () => openSod('risk-matrix') : undefined}
            navigates={!!sodGovernance?.available} />
        )}
        {sodEnabled && (
          <Kpi layout="expanded" icon={<CircleDashed size={16} />} label="Outstanding access-review items"
            value={sodKpiValue(sodPendingCount)}
            tone={sodGovernance?.available ? kpiTone('sod_reviews_pending', sodPendingCount ?? 0) : 'neutral'}
            note={sodKpiNote('Pending or outdated SoD reviews')}
            data={{ metric: 'sod_reviews_pending' }}
            onClick={sodGovernance?.available ? () => openReviews('queue') : undefined}
            navigates={!!sodGovernance?.available} />
        )}
      </DashboardKpiRow>
    )
  }

  /** C. Access Landscape: catalogue, release, mapping and account-access source counts. */
  const renderAccessLandscape = (d: DashboardData) => (
    <DashboardSection key="access-landscape" title="Access Landscape" icon={<Database size={18} aria-hidden="true" />}
      footnote="Counts describe source evidence, not effective SAP authorization.">
      <InfoList label="Access Landscape">
        {list(d, ['roles', 'releases', 'mappings', 'ad_disabled_open', ...(filtered ? ['assigned_roles', 'assigned_tcodes'] : [])]).map(m =>
          row(m, m.id === 'ad_disabled_open' ? { label: 'AD disabled / SAP active' } : {}))}
      </InfoList>
    </DashboardSection>
  )

  /** D. Directory & Identity Health (R6-01): administrator and reviewer identity match donut (mutually exclusive, scoped by SAP User Group) plus separate position changes. */
  const renderDirectory = (d: DashboardData) => {
    // R6-01: visible to administrators and reviewers only (omitted on both backend and frontend for viewers; no unused grid space).
    if (!canReview) return null
    const matched = metricOf(d, 'email_matches'), missing = metricOf(d, 'directory_missing'), ambiguous = metricOf(d, 'directory_ambiguous'), positions = metricOf(d, 'position_changes')
    const total = d.coverage_total ?? 0
    const percent = matched?.value != null && total > 0 ? (matched.value / total) * 100 : null
    const emptyScope = d.scope?.access_scope_empty === true
    const emptyPopulation = emptyScope || (total === 0 && (d.review_population ?? 0) === 0)
    return (
      <DashboardSection key="directory-health" title="Directory & Identity Health" icon={<HeartPulse size={18} aria-hidden="true" />}
        tip={<><p>Shows how SAP identities in your authorized scope match records in the Employee Directory, together with pending department or job title changes for account review. Does not measure SAP authorization.</p><p>{MATCH_HEALTH_LEGEND} The percentage is always shown as text.</p><p>Position changes are tracked separately from identity matching and never affect the matching percentage.</p></>}>
        {percent !== null && matched?.value != null && missing?.value != null && ambiguous?.value != null ? (
          <div data-metric="directory_match_quality">
            <DonutChart
              label="SAP identity match coverage"
              total={total}
              centerValue={`${percent.toFixed(1)}%`}
              centerLabel="matched"
              segments={[
                { key: 'matched', label: 'Matched identities', value: matched.value, tone: 'success', title: matched.context, onOpen: () => open(matched) },
                { key: 'missing', label: 'Missing matches', value: missing.value, tone: 'warning', title: missing.context, onOpen: () => open(missing) },
                { key: 'ambiguous', label: 'Ambiguous matches', value: ambiguous.value, tone: 'error', title: ambiguous.context, onOpen: () => open(ambiguous) },
              ]}
              caption={`${matched.value.toLocaleString()} of ${total.toLocaleString()} SAP identities matched to the Employee Directory.`}
            />
          </div>
        ) : (
          <EmptyState>{matched?.unavailable_reason || 'Directory matching is unavailable.'}</EmptyState>
        )}
        {positions && (
          <div className="mt-auto border-t border-[var(--border)] pt-2">
            <InfoList label="Position changes">
              {row(positions, {
                label: 'Position changes',
                disabled: emptyPopulation || positions.value === null,
                note: emptyScope ? 'No authorized SAP users in scope' : undefined,
              })}
            </InfoList>
          </div>
        )}
      </DashboardSection>
    )
  }

  /** E. Role Distribution: catalogue roles by canonical SAP area (percentage-accurate bar scale, DSH-01). */
  const renderRoleDistribution = (d: DashboardData) => {
    const entries = d.role_distribution ? Object.entries(d.role_distribution).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])) : []
    const roleTotal = entries.reduce((sum, [, count]) => sum + count, 0)
    const datum = ([area, count]: [string, number]) => ({
      key: area, label: <ModuleBadge moduleId={area} variant="compact" showUnclassified/>, value: count, note: roleTotal ? `${Math.round((count / roleTotal) * 100)}%` : undefined,
      title: `${modules.data?.find(module => module.function_key === area)?.module_name || area}: ${count} catalogue roles${roleTotal ? ` (${((count / roleTotal) * 100).toFixed(1)}% of ${roleTotal})` : ''}`,
      ariaLabel: `Investigate ${area} catalogue roles`, onOpen: () => { setAllAreas(false); const metric = metricOf(d, 'roles'); if (metric) open(metric, area) } })
    return (
      <DashboardSection key="role-distribution" title="Role Distribution" icon={<BarChart3 size={18} aria-hidden="true" />}
        scope={filtered && d.scope?.role_distribution !== 'population' ? 'global' : undefined}
        actions={entries.length > 5 ? <Button size="compact" aria-haspopup="dialog" onClick={() => setAllAreas(true)}><BarChart3 size={14} aria-hidden="true" />All {entries.length} areas</Button> : undefined}
        footnote={d.scope?.role_distribution === 'population' ? 'Roles currently assigned to the filtered user population.' : undefined}
        tip={<p>Distinct catalogue roles by canonical SAP area. Bar lengths represent percentage of total roles shown. With dashboard filters, only roles currently assigned to the selected users are counted.</p>}>
        {d.role_distribution == null ? <p className="ui-description">Role catalogue unavailable.</p> : (
          <>
            <BarChart label="Catalogue roles by SAP area" max={Math.max(1, roleTotal)} data={entries.slice(0, 5).map(datum)} />
            {allAreas && <Dialog title="Role Distribution by SAP area" onClose={() => setAllAreas(false)}>
              <p className="ui-description">Distinct catalogue roles by canonical SAP area (bar lengths scaled to total roles). Select an area to investigate its roles.</p>
              <BarChart label="Catalogue roles by SAP area (all areas)" max={Math.max(1, roleTotal)} data={entries.map(datum)} />
            </Dialog>}
          </>
        )}
      </DashboardSection>
    )
  }

  /** F. Assignment Distribution: five non-overlapping ranges covering every applicable SAP user (percentage-accurate bar scale, DSH-01). */
  const renderAssignmentDistribution = (d: DashboardData) => {
    const counts = ASSIGNMENT_BANDS.map(band => d.assignment_distribution?.[band] || 0), total = counts.reduce((sum, count) => sum + count, 0)
    return (
      <DashboardSection key="assignment-distribution" title="Assignment Distribution" icon={<UsersRound size={18} aria-hidden="true" />}
        tip={<><p>SAP users by the number of distinct currently valid assigned roles. Bar lengths represent percentage of all users in scope. Users without any valid role are in the first range; every user is counted once.</p><p>Historical and unknown intervals are excluded. High counts are not security findings.</p></>}>
        {d.assignment_distribution ? (
          <BarChart label="Users by currently valid role count" max={Math.max(1, total)} data={ASSIGNMENT_BANDS.map((band, index) => ({
            key: band, label: `${band} roles`, value: counts[index], note: total ? `${Math.round((counts[index] / total) * 100)}%` : undefined,
            title: `${counts[index]} users with ${band} currently valid roles${total ? ` (${((counts[index] / total) * 100).toFixed(1)}% of ${total} SAP users)` : ''}`,
            ariaLabel: `Investigate users with ${band} currently valid roles`, onOpen: () => change({ page: 'users', accessMode: 'directory', user: '', userContext: {}, assignmentBand: band, settings: false, detailRole: null }) }))} />
        ) : <p className="ui-description">User–Role Mapping unavailable.</p>}
      </DashboardSection>
    )
  }

  /** G. Account Review (renamed from Review Progress, DSH-02): independent of SoD access reviews. */
  const renderAccountReview = (d: DashboardData) => {
    const reviewed = metricOf(d, 'reviewed'), pending = metricOf(d, 'pending'), outdated = metricOf(d, 'outdated')
    const ready = d.review_population != null && reviewed?.value != null && pending?.value != null && outdated?.value != null
    const population = d.review_population ?? 0, done = reviewed?.value ?? 0
    return (
      <DashboardSection key="account-review" title="Account Review" icon={<ClipboardCheck size={18} aria-hidden="true" />}
        scope="independent"
        tip="Account Review checks SAP accounts against Employee Directory and license evidence. It is separate from SoD access reviews and is not affected by the SoD feature switch.">
        {ready ? (
          <>
            <div className="progress-summary" data-metric="review_completion">
              <strong className="progress-summary-value">{population ? `${((done / population) * 100).toFixed(1)}%` : '0.0%'}</strong>
              <span className="progress-summary-caption">{done.toLocaleString()} of {population.toLocaleString()} accounts reviewed</span>
            </div>
            <StackedBar label="Account review progress" total={population} segments={[
              { key: 'completed', label: 'Completed reviews', value: done, tone: 'success', onOpen: () => open(reviewed!) },
              { key: 'pending', label: 'Not yet reviewed', value: Math.max(0, pending!.value! - outdated!.value!), tone: 'neutral', title: 'Accounts without a current decision (excluding outdated reviews)', onOpen: () => open(pending!) },
              { key: 'outdated', label: 'Outdated reviews', value: outdated!.value!, tone: 'warning', title: 'The decision was recorded against evidence that has since changed', onOpen: () => open(outdated!) },
            ]} caption={`All ${population.toLocaleString()} imported SAP accounts${filtered ? ' in the filtered scope' : ''}. Outdated reviews remain pending until reviewed again.`} />
          </>
        ) : <p className="ui-description">{reviewed?.unavailable_reason ?? 'Account review progress needs the User Access data and account-review annotations.'}</p>}
      </DashboardSection>
    )
  }

  /** H. Segregation of Duties summary: findings, remediation and workspace links; explicit loading/error/unavailable states. */
  const renderSod = () => {
    if (!sodEnabled) return null
    const footnote = 'Potential transaction-derived conflicts, not effective SAP authorization.'
    const g = sodGovernance
    if (sodSummary.isError && !g) return (
      <DashboardSection key="sod" title="Segregation of Duties" icon={<ShieldAlert size={18} aria-hidden="true" />} footnote={footnote}>
        <div className="dashboard-card-state" role="alert">
          <p className="text-sm">SoD analysis could not be loaded.</p>
          <Button size="compact" onClick={() => void sodSummary.refetch()}><RefreshCw size={14} aria-hidden="true"/>Try again</Button>
        </div>
      </DashboardSection>
    )
    if (!g || (!g.available && loading)) return (
      <DashboardSection key="sod" title="Segregation of Duties" icon={<ShieldAlert size={18} aria-hidden="true" />} footnote={footnote}>
        <p className="dashboard-card-state ui-description" role="status"><Loader2 size={14} className="animate-spin" aria-hidden="true"/>Preparing SoD analysis…</p>
      </DashboardSection>
    )
    if (g.available) return (
      <DashboardSection key="sod" title="Segregation of Duties" icon={<ShieldAlert size={18} aria-hidden="true" />}
        scope={filtered ? 'filtered' : 'current'} footnote={footnote}>
        <InfoList label="Segregation of Duties">
          <InfoRow icon={<ShieldAlert size={16} aria-hidden="true"/>} label="User-risk findings" value={(g.user_risk_findings ?? 0).toLocaleString()} tone={kpiTone('user_risk_findings', g.user_risk_findings ?? 0)} onClick={() => openSod('risk-matrix')} navigates />
          <InfoRow icon={<ShieldCheck size={16} aria-hidden="true"/>} label="Open remediation actions" value={(g.remediation?.open_actions ?? 0).toLocaleString()} tone={kpiTone('open_actions', g.remediation?.open_actions ?? 0)} onClick={() => openReviews('remediation')} navigates />
          <InfoRow icon={<AlertTriangle size={16} aria-hidden="true"/>} label="Overdue remediation actions" value={(g.remediation?.overdue ?? 0).toLocaleString()} tone={kpiTone('overdue_actions', g.remediation?.overdue ?? 0)} onClick={() => openReviews('remediation')} navigates />
        </InfoList>
        <Toolbar aria-label="SoD and Reviews shortcuts" className="dashboard-card-footer">
          <Button size="compact" onClick={() => openSod('overview')}><ExternalLink size={14} aria-hidden="true" />Open SoD Overview</Button>
          <Button size="compact" onClick={() => openReviews('overview')}><ExternalLink size={14} aria-hidden="true" />Open Reviews Overview</Button>
        </Toolbar>
      </DashboardSection>
    )
    const names: Record<string, { label: string; target: 'roles' | 'users' | 'sod' }> = { roles: { label: 'Role Catalogue', target: 'roles' }, users: { label: 'User Access', target: 'users' }, sod: { label: 'SoD matrix', target: 'sod' } }
    const missing = (g.missing ?? []).filter(key => names[key]), first = names[missing[0] ?? 'sod']
    const cause = g.reason === 'mapping_disabled' ? 'User–Role Mapping is disabled.' : g.reason === 'sod_disabled' ? 'The SoD feature is disabled.'
      : missing.length ? `The ${missing.map(key => names[key].label).join(', ')} ${missing.length === 1 ? 'is' : 'are'} not loaded.` : 'A supported SoD matrix and a validated role catalogue are required.'
    return (
      <DashboardSection key="sod" title="Segregation of Duties" icon={<ShieldAlert size={18} aria-hidden="true" />} footnote={footnote}>
        <div className="dashboard-card-state">
          <p className="text-sm text-[var(--muted)]">SoD analysis is not available. {cause}</p>
          {g.reason !== 'sod_disabled' && canAdmin && <Button size="compact" onClick={() => change({ settings: true, settingsTarget: `data-sources/${first.target}` })}><Database size={14} aria-hidden="true"/>Open {first.label === 'SoD matrix' ? 'SoD' : first.label} source</Button>}
        </div>
      </DashboardSection>
    )
  }

  /** I. Data Sources & Configuration (RC-BUG-11: administrator-only; omitted completely for non-administrators). */
  const renderSources = (d: DashboardData) => {
    if (!canAdmin) return null
    const relevant = (sourceEvidence.data?.sources ?? []).filter(source => source.enabled !== false || source.configured)
    const records = (source: NonNullable<typeof sourceEvidence.data>['sources'][number]) => {
      if (source.records === undefined) return null
      const count = (value: number, unit: string) => `${value.toLocaleString()} ${unit}`
      return source.id === 'roles' ? count(source.records, source.records === 1 ? 'composite role' : 'composite roles')
        : source.id === 'role_suffixes' ? count(source.records, source.records === 1 ? 'role variant' : 'role variants')
        : source.id === 'role_tcodes' ? count(source.records, 'T-code mappings')
        : source.id === 'users' ? `${count(source.records, source.records === 1 ? 'user' : 'users')} · ${count(source.assignments ?? 0, 'assignment records')}`
        : source.id === 'sod' ? count(source.records, 'matrix records') : count(source.records, 'directory records')
    }
    const coord = d.coordinated_refresh
    const coordBadge = !coord?.status || coord.status === 'not_run' || coord.status === 'skipped' ? null
      : coord.status === 'held' ? { tone: 'warning' as const, label: 'Coordinated SAP held — previous retained' }
      : coord.status === 'failed' ? { tone: 'error' as const, label: 'Coordinated SAP failed — previous retained' }
      : coord.skew_status === 'warning' ? { tone: 'warning' as const, label: 'SAP timestamp skew warning' }
      : coord.status === 'unverified_individual_change' ? { tone: 'neutral' as const, label: 'Individual SAP change' }
      : { tone: 'success' as const, label: 'Coordinated SAP active' }
    return (
      <section key="sources" aria-label="Data Sources & Configuration" className="dashboard-section dashboard-card dashboard-sources-section">
        <SectionHeader title="Data Sources & Configuration" icon={<SlidersHorizontal size={18}/>}>
          <div className="flex flex-wrap items-center gap-2">
            {coordBadge && <StatusBadge tone={coordBadge.tone}>{coordBadge.label}</StatusBadge>}
            <span className="text-xs text-[var(--muted)]">Last successful refresh: {formatTimestamp(d.last_successful_refresh)}</span>
          </div>
        </SectionHeader>
        {d.source_warning && <p role="status" className="text-sm text-[var(--warning)]">{d.source_warning}</p>}
        {coord?.skew_message && (coord.skew_status === 'warning' || coord.skew_status === 'blocked') && (
          <p role="status" className="text-xs text-[var(--warning)]">{coord.skew_message}</p>
        )}
        {sourceEvidence.isError ? <p role="alert" className="text-sm">Source status could not be checked.</p> : !sourceEvidence.data ? <p role="status" className="ui-description">Checking source status…</p> : (
          <ul className="dashboard-sources" aria-label="Data sources">
            {relevant.map(source => {
              const state = sourceState(source), line = records(source), SourceIcon = SOURCE_ICONS[source.id] ?? Database
              const body = (
                <>
                  <span className="dashboard-source-head"><SourceIcon size={16} aria-hidden="true" className="text-[var(--muted)] shrink-0"/><strong>{SOURCE_NAMES[source.id] ?? source.name}</strong>{canAdmin && <ArrowUpRight size={14} aria-hidden="true" className="dashboard-source-arrow"/>}</span>
                  <span className="dashboard-source-badges">
                    <StatusBadge tone={state.tone}>{state.label}</StatusBadge>
                    {source.mode && <ModeBadge mode={source.mode} />}
                  </span>
                  {state.key !== 'not_configured' && <span className="dashboard-source-meta">{line ?? 'No records'}</span>}
                  <span className="dashboard-source-meta">{source.last_successful_load ? `Last import ${formatTimestamp(source.last_successful_load)}` : 'No successful import'}</span>
                  {state.detail && <span className="dashboard-source-meta" data-tone={state.tone}>{state.detail}</span>}
                </>
              )
              return (
                <li key={source.id}>
                  {canAdmin ? (
                    <button type="button" className="dashboard-source" data-state={state.key} data-source={source.id} aria-label={`${SOURCE_NAMES[source.id] ?? source.name}: ${state.label}. Open source settings`} onClick={() => change({ settings: true, settingsTarget: `data-sources/${source.id}` as 'data-sources/roles' | 'data-sources/role_suffixes' | 'data-sources/role_tcodes' | 'data-sources/users' | 'data-sources/employees' | 'data-sources/sod' })}>
                      {body}
                    </button>
                  ) : (
                    <div className="dashboard-source" data-state={state.key} data-source={source.id}>
                      {body}
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
        )}
      </section>
    )
  }
  // Reading and keyboard order follow DASHBOARD_CARDS; the grid only wraps columns.
  const cards: Record<DashboardCard, (d: DashboardData) => ReactNode> = {
    'access-landscape': renderAccessLandscape,
    'directory-health': renderDirectory,
    'role-distribution': renderRoleDistribution,
    'assignment-distribution': renderAssignmentDistribution,
    'account-review': renderAccountReview,
    sod: renderSod,
  }
  return (
    <section aria-label="Dashboard" className="space-y-4">
      <PageHeader title="Dashboard" icon={<LayoutDashboard size={22} aria-hidden="true"/>}/>
      <FilterLayout workspace="dashboard" label="Filters" storageKey="authlens-dashboard-filter-sidebar" defaultOpen={false} persistOpen={false} activeCount={activeCount}
        onClear={()=>setFilters(emptyDashboardFilters())} clearDisabled={!filtered} clearLabel="Reset dashboard filters"
        toolbar={<PageToolbar lead={<div className="flex flex-wrap items-center gap-2"><ScopeBadge kind={filtered ? 'filtered' : 'global'} /><p className="ui-description dashboard-scope" role="status" aria-label="Dashboard scope">{filtered
          ? `Filtered overview: user metrics count the selected user population${dashboardOnly&&query.data&&!population?'; drill-down opens with the organization filters only because the population has more than 500 users':''}. Global totals are marked.`
          : 'Global overview: all users in the validated SAP data.'}</p></div>}>{filtered&&<Button size="compact" variant="ghost" onClick={()=>setFilters(emptyDashboardFilters())}><Eraser size={14} aria-hidden="true"/>Reset filters</Button>}</PageToolbar>}
        sidebar={<DashboardFilterControls value={filters} onApply={setFilters}/>}>
      <DashboardFilterSummary value={filters} onChange={setFilters}/>
      <DataLifecycleStatus state={lifecycle} validatedAt={query.data?.last_successful_refresh} warning={query.data?.source_warning} onConfigure={()=>change({settings:true,settingsTarget:'roles'})} canAdmin={canAdmin}/>
      {query.data && (
        <div className="dashboard-workspace grid min-w-0 gap-4" aria-busy={query.isPlaceholderData || undefined}>
          {renderPrimaryKpis(query.data)}
          <div className="dashboard-cards">
            {DASHBOARD_CARDS.map(id => <Fragment key={id}>{cards[id](query.data!)}</Fragment>)}
            {renderSources(query.data)}
          </div>
        </div>
      )}
      </FilterLayout>
    </section>
  )
}
