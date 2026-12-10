import { ConfigurableTable } from '@/components/Shared/ConfigurableTable'
import { useEffect, useId, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Eraser, ExternalLink, Grid3x3, X } from 'lucide-react'
import { downloadFile, emptyFilters, EXPORT_NAME, scopeParams, sod, type ActivityColumn, type Filters, type GroupCell, type MatrixResult, type RiskColumn } from '@/api/sod'
import { Button, ButtonGroup } from '@/components/Shared/Button'
import { ScopeBadge } from '@/components/Shared/DashboardPrimitives'
import { DisclosureChevron } from '@/components/Shared/DisclosureChevron'
import { ExportCSVButton } from '@/components/Shared/ExportCSVButton'
import { SortControl } from '@/components/Shared/FilterLayout'
import { InfoTip } from '@/components/Shared/InfoTip'
import { EmptyState, ErrorState, LoadingState } from '@/components/Shared/Presentation'
import { useViewHistory, type SodView } from '@/hooks/useViewHistory'
import { announceExport } from '@/lib/exportNotice'
import { useLocalPreference } from '@/lib/localPreference'
import { SodPill } from '@/lib/sodAppearance'
import { PAGE_FIELDS, readFilters, useSodContext, writeFilters, type FilterField } from './SodShared'

type Kind = 'risk' | 'activity'
type Heat = MatrixResult<RiskColumn | ActivityColumn, GroupCell>
const MAX_COLUMNS = 25
const defaultKindForView = (view: SodView): Kind | null =>
  view === 'activity-matrix' ? 'activity' : view === 'risk-matrix' || view === 'overview' ? 'risk' : null
const sortsForKind = (risk: boolean) => [
  { value: 'name', label: 'SAP user group' },
  { value: 'users', label: 'Distinct users' },
  risk ? { value: 'risks', label: 'Distinct risks' } : { value: 'activities', label: 'Distinct activities' },
  { value: 'findings', label: 'Findings' },
  { value: 'items', label: risk ? 'Most risks' : 'Most activities' },
]
export const HEATMAP_PREFERENCE = 'sap-lens-sod-heatmap'
/** Pages that apply a group and risk/activity filter themselves, and the saved-filter slot each one reads. */
const FILTERABLE: Partial<Record<SodView, string>> = { 'risk-matrix': 'riskMatrix', 'activity-matrix': 'activityMatrix', explorer: 'explorer', reviews: 'queue' }
const list = (filters: Filters, key: string) => (Array.isArray(filters[key]) ? (filters[key] as string[]) : [])
/** BUG-015: the heatmap follows its page's applied population. On the Overview that is the SubjectSelection population of /api/sod/overview
 *  (population=overview); on matrix, Explorer and queue pages the page's own filters. The heatmap's own group and risk/activity selection, paging
 *  and sorting are left out, so every group stays selectable. */
const OVERVIEW_FIELDS: FilterField[] = ['functional_group', 'manager', 'username']
const OVERVIEW_KEYS = ['search', 'functional_groups', 'managers', 'usernames', 'username']
const OWN_KEYS = new Set(['group', 'groups', 'risk', 'risks', 'activity', 'activities', 'sort', 'descending', 'offset', 'limit', 'group_by', 'queue_sort'])
const pick = (filters: Filters, keys: string[]): Filters => Object.fromEntries(keys.filter((key) => key in filters).map((key) => [key, filters[key]])) as Filters
const withoutOwn = (filters: Filters): Filters => Object.fromEntries(Object.entries(filters).filter(([key]) => !OWN_KEYS.has(key))) as Filters
const hasValue = (filters: Filters) => Object.values(filters).some((value) => (Array.isArray(value) ? value.length > 0 : typeof value === 'string' ? value !== '' : value === true))

/**
 * Distinct users, detected risks and detected activities per SAP user group for the active review context (SOD-01).
 * On SoD Overview it renders directly below the primary Risk KPI cards; on Matrix and Explorer views it renders directly under Review Context.
 * On pages that filter by group and risk or activity it reads and writes those same filters; on Overview a selection opens the matching matrix.
 */
export function SodGroupHeatmap() {
  const { view: history, change } = useViewHistory(), [context] = useSodContext(), panel = useId()
  const sodView: SodView = history.sodView || 'overview', slot = FILTERABLE[sodView], stored = history.sodFilters
  const [kind, setKind] = useState<Kind>(() => defaultKindForView(sodView) ?? 'risk'), [sort, setSort] = useState('users'), [descending, setDescending] = useState(true), [busy, setBusy] = useState(false)
  const [preference, setPreference] = useLocalPreference(HEATMAP_PREFERENCE, 'open', 'session'), expanded = preference !== 'closed'
  const previousView = useRef<SodView>(sodView)
  // RC-BUG-18: synchronize heatmap mode when navigating into Overview, Risk Matrix, or Activity Matrix while preserving manual toggles on the same view and preserving Explorer mode.
  useEffect(() => {
    if (previousView.current === sodView) return
    previousView.current = sodView
    const target = defaultKindForView(sodView)
    if (!target) return
    setKind(target)
    setSort((currentSort) => (target === 'risk' && currentSort === 'activities' ? 'risks' : target === 'activity' && currentSort === 'risks' ? 'activities' : currentSort))
  }, [sodView])
  const readSlot = slot ?? (sodView === 'overview' ? 'riskMatrix' : undefined)  // Review Periods, Reports and Settings do not inherit investigation filters
  const current: Filters = readSlot ? readFilters(stored, readSlot) : emptyFilters
  const risk = kind === 'risk', itemKey = risk ? 'risks' : 'activities', singleKey = risk ? 'risk' : 'activity'
  const groups = [...list(current, 'groups'), ...(typeof current.group === 'string' && current.group ? [current.group] : [])]
  const items = [...list(current, itemKey), ...(typeof current[singleKey] === 'string' && current[singleKey] ? [current[singleKey] as string] : [])]
  const onOverview = sodView === 'overview'
  const population: Filters = onOverview ? pick(readFilters(stored, 'overview', OVERVIEW_FIELDS), OVERVIEW_KEYS) : slot ? withoutOwn(current) : emptyFilters
  const filtered = hasValue(population), scope: Record<string, string> = onOverview && filtered ? { population: 'overview' } : {}
  const params = scopeParams(context, population, { group_by: 'group', limit: 200, summary: 'true', ...scope })
  const query = useQuery({ queryKey: ['sod-matrix', 'heatmap', kind, params.toString()], queryFn: () => sod<Heat>(`/api/sod/matrix/${kind}`, params), enabled: expanded })
  const data = query.data
  if (data && data.coverage.status !== 'available') return null // the page's own notice explains an unavailable analysis
  const idOf = (column: RiskColumn | ActivityColumn) => (risk ? (column as RiskColumn).risk_id : (column as ActivityColumn).activity)
  const columns = (data?.columns || []).slice().sort((a, b) => b.users - a.users || idOf(a).localeCompare(idOf(b))).slice(0, MAX_COLUMNS)
  const rows = (data?.rows || []).slice().sort((a, b) => {
    const order = sort === 'name' ? a.user.localeCompare(b.user)
      : sort === 'users' ? (a.users ?? 0) - (b.users ?? 0)
      : sort === 'risks' ? (a.risks ?? 0) - (b.risks ?? 0)
      : sort === 'activities' ? (a.activities ?? 0) - (b.activities ?? 0)
      : sort === 'findings' ? (a.findings ?? 0) - (b.findings ?? 0)
      : Object.keys(a.cells).length - Object.keys(b.cells).length
    return (descending ? -order : order) || a.user.localeCompare(b.user)
  })
  const max = Math.max(1, ...rows.flatMap((row) => Object.values(row.cells).map((cell) => (cell as GroupCell).users)))
  const heat = (users: number) => `color-mix(in srgb, var(--error) ${Math.round(8 + (users / max) * 27)}%, var(--surface))`
  /** Apply a group and item selection, keeping every other filter. Pages without these filters hand the selection to the matching matrix. */
  const apply = (nextGroups: string[], nextItems: string[]) => {
    const target = slot ?? (risk ? 'riskMatrix' : 'activityMatrix')
    const base = readFilters(stored, target)
    const next: Filters = { ...base, group: '', groups: nextGroups, [singleKey]: '', [itemKey]: nextItems }
    change({ sodFilters: writeFilters(stored, target, PAGE_FIELDS[target], next), ...(slot ? {} : { sodView: risk ? 'risk-matrix' as const : 'activity-matrix' as const }) })
  }
  /** Open or filter the Risk Matrix or Activity Matrix for one SAP user group from the Risks or Activities summary counter. */
  const openGroupCounter = (targetKind: Kind, groupName: string) => {
    const targetView: SodView = targetKind === 'risk' ? 'risk-matrix' : 'activity-matrix'
    const targetSlot = targetKind === 'risk' ? 'riskMatrix' : 'activityMatrix'
    const base = readFilters(stored, targetSlot)
    const next: Filters = { ...base, group: '', groups: [groupName] }
    change({ sodFilters: writeFilters(stored, targetSlot, PAGE_FIELDS[targetSlot], next), sodView: targetView })
  }
  const toggle = (values: string[], value: string) => (values.includes(value) ? values.filter((item) => item !== value) : [...values, value])
  const exportCsv = async () => {
    setBusy(true)
    try {
      const name = await downloadFile(`/api/sod/matrix/${kind}/group-export`, { params: scopeParams(context, population, scope), namePattern: EXPORT_NAME })
      announceExport(name ? { kind: 'success', message: `Exported ${name}.` } : { kind: 'info', message: 'Export cancelled.' })
    } catch (error) {
      announceExport({ kind: 'error', message: error instanceof Error ? error.message : 'Export failed.' })
    } finally { setBusy(false) }
  }
  const handleKindChange = (value: string) => {
    const nextKind = value as Kind
    setKind(nextKind)
    if (nextKind === 'risk' && sort === 'activities') setSort('risks')
    else if (nextKind === 'activity' && sort === 'risks') setSort('activities')
  }
  const active = groups.length > 0 || items.length > 0
  return (
    <section className="dashboard-section dashboard-card sod-heatmap-section min-w-0" aria-label="SAP user group heatmap" data-expanded={expanded}>
      <div className="sod-heatmap-bar">
        <h2 className="sod-heatmap-title">
          <button type="button" className="sod-heatmap-toggle" aria-expanded={expanded} aria-controls={panel} onClick={() => setPreference(expanded ? 'closed' : 'open')}>
            <DisclosureChevron open={expanded} />
            <Grid3x3 size={18} aria-hidden="true" />Conflicts by SAP user group
          </button>
        </h2>
        <div className="dashboard-section-meta">
          <span role="status" aria-label="Heatmap population">
            <ScopeBadge kind={filtered ? 'filtered' : 'global'} label={filtered ? 'Filtered population' : 'Global'} />
          </span>
          {expanded && (
            <div className="sod-heatmap-controls" role="toolbar" aria-label="Heatmap controls">
              <ButtonGroup label="Heatmap columns" value={kind} onChange={handleKindChange} options={[{ value: 'risk', label: 'Risks' }, { value: 'activity', label: 'Activities' }]} />
              <SortControl label="Sort groups" value={sort} options={sortsForKind(risk)} descending={descending} onChange={setSort} onDescending={setDescending} />
              <ExportCSVButton label="Export heatmap CSV" loading={busy} disabled={!data?.rows.length} onClick={() => void exportCsv()} title={`Exports distinct users, ${risk ? 'risks' : 'activities'}, and findings per SAP user group, including deduplicated totals.`} />
            </div>
          )}
          <InfoTip label="About Conflicts by SAP user group">
            <p><strong>Users</strong> counts unique SAP users with detected conflicts in each SAP user group.</p>
            <p><strong>{risk ? 'Risks' : 'Activities'}</strong> counts unique detected {risk ? 'risk' : 'activity'} identifiers in each group (configured definitions without detected evidence are not counted).</p>
            <p><strong>Findings</strong> counts distinct {risk ? '(SAP user, Risk ID)' : '(SAP user, Activity)'} pairs in each group. Multiple role assignments producing the same finding count once.</p>
            <p>The <strong>Totals</strong> row computes unique users, {risk ? 'risks' : 'activities'}, and distinct findings across the complete applicable scope — never by summing overlapping group counts.</p>
            <p>{slot ? 'Selections filter this page.' : `Selections open the ${risk ? 'Risk' : 'Activity'} Matrix with the filter applied.`}</p>
          </InfoTip>
        </div>
      </div>
      {active && (
        <div className="active-filter-row sod-heatmap-filters" role="group" aria-label="Active heatmap filters">
          {groups.map((group) => <HeatChip key={`g-${group}`} label={`SAP user group ${group}`} onRemove={() => apply(groups.filter((item) => item !== group), items)}>SAP user group: {group}</HeatChip>)}
          {items.map((item) => <HeatChip key={`i-${item}`} label={`${risk ? 'Risk' : 'Activity'} ${item}`} onRemove={() => apply(groups, items.filter((value) => value !== item))}>{risk ? 'Risk' : 'Activity'}: {item}</HeatChip>)}
          <Button size="compact" variant="ghost" onClick={() => apply([], [])}><Eraser size={14} aria-hidden="true" />Clear heatmap filters</Button>
        </div>
      )}
      <div id={panel} hidden={!expanded}>
        {expanded && (query.isError ? <ErrorState error={query.error} onRetry={() => void query.refetch()} title="Heatmap unavailable" />
          : !data ? <LoadingState />
          : !rows.length ? <EmptyState>No potential conflicts in the selected evidence. Results describe imported evidence only.</EmptyState>
          : <>
            <div className="overflow-x-auto sod-heatmap-scroll" tabIndex={0} role="region" aria-label="SAP user group heatmap table">
              <ConfigurableTable key={kind} className="sod-heatmap">
                <caption className="sr-only">Unique users, {risk ? 'risks' : 'activities'}, and distinct {risk ? 'user-risk' : 'user-activity'} findings per SAP user group. A user in several groups counts in each group. Select a group, a {risk ? 'risk' : 'activity'} or a cell to filter.</caption>
                <thead>
                  <tr>
                    <th scope="col" data-column-key="SAP User Group">SAP user group</th>
                    <th scope="col" data-align="end" title="Unique SAP users with detected conflicts in this SAP user group">Users</th>
                    {risk
                      ? <th scope="col" data-align="end" title="Unique detected risk identifiers in this SAP user group">Risks</th>
                      : <th scope="col" data-align="end" title="Unique detected activity identifiers in this SAP user group">Activities</th>}
                    <th scope="col" data-align="end" title={risk ? 'Distinct (SAP user, Risk ID) pairs in this SAP user group. Multiple role assignments producing the same risk count once.' : 'Distinct (SAP user, Activity) pairs in this SAP user group. Multiple role assignments producing the same activity count once.'}>Findings</th>
                    {columns.map((column) => {
                      const id = idOf(column), selected = items.includes(id)
                      return <th scope="col" key={id} data-selected={selected || undefined}>
                        <button type="button" className="sod-heat-head" aria-pressed={selected} aria-label={`${id}: ${selected ? 'remove ' : 'filter to this '}${risk ? 'risk' : 'activity'}${selected ? ' filter' : ''}`} onClick={() => apply(groups, toggle(items, id))}><SodPill kind={kind} value={id} details={false} /></button>
                      </th>
                    })}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => {
                    const rowSelected = groups.includes(row.user)
                    const rowRisks = row.risks ?? 0
                    const rowActivities = row.activities ?? 0
                    const rowFindings = row.findings ?? (risk ? row.risk_findings : row.activity_findings) ?? 0
                    return (
                      <tr key={row.user} data-selected={rowSelected || undefined}>
                        <th scope="row"><button type="button" className="sod-heat-group" aria-pressed={rowSelected} title={row.user} aria-label={`${row.user}: ${rowSelected ? 'remove SAP user group filter' : 'filter to this SAP user group'}`} onClick={() => apply(toggle(groups, row.user), items)}>{row.user}</button></th>
                        <td data-align="end">{(row.users ?? 0).toLocaleString()}</td>
                        {risk ? (
                          <td data-align="end">
                            {rowRisks > 0
                              ? <button type="button" className="text-link" aria-label={`${rowRisks} distinct detected ${rowRisks === 1 ? 'risk' : 'risks'} in ${row.user}. Open Risk Matrix for this group.`} onClick={() => openGroupCounter('risk', row.user)}>{rowRisks.toLocaleString()}</button>
                              : '0'}
                          </td>
                        ) : (
                          <td data-align="end">
                            {rowActivities > 0
                              ? <button type="button" className="text-link" aria-label={`${rowActivities} distinct detected ${rowActivities === 1 ? 'activity' : 'activities'} in ${row.user}. Open Activity Matrix for this group.`} onClick={() => openGroupCounter('activity', row.user)}>{rowActivities.toLocaleString()}</button>
                              : '0'}
                          </td>
                        )}
                        <td data-align="end">{rowFindings.toLocaleString()}</td>
                        {columns.map((column) => {
                          const id = idOf(column), cell = row.cells[id] as GroupCell | undefined, exact = rowSelected && items.includes(id)
                          return <td key={id}>{cell
                            ? <button type="button" className="sod-heat-cell" aria-pressed={exact} style={{ ['--heat' as string]: heat(cell.users) }} aria-label={`${cell.users} ${cell.users === 1 ? 'user' : 'users'} in group ${row.user} with ${id}. Show these users.`}
                                onClick={() => (exact && groups.length === 1 && items.length === 1 ? apply([], []) : apply([row.user], [id]))}>{cell.users}</button>
                            : <span className="sod-heat-empty" aria-label="No users">·</span>}</td>
                        })}
                      </tr>
                    )
                  })}
                </tbody>
                <tfoot>
                  <tr>
                    <th scope="row" title={`Unique users, ${risk ? 'risks' : 'activities'}, and distinct ${risk ? 'user-risk' : 'user-activity'} findings across the complete applicable scope (never summed from group rows)`}>Totals</th>
                    <td data-align="end">{data.totals.users.toLocaleString()}</td>
                    {risk
                      ? <td data-align="end">{(data.totals.risks ?? 0).toLocaleString()}</td>
                      : <td data-align="end">{(data.totals.activities ?? 0).toLocaleString()}</td>}
                    <td data-align="end">{(data.totals.findings ?? (risk ? data.totals.user_risk : data.totals.user_activity) ?? 0).toLocaleString()}</td>
                    {columns.map((column) => <td key={idOf(column)}>{column.users.toLocaleString()}</td>)}
                  </tr>
                </tfoot>
              </ConfigurableTable>
            </div>
            {(filtered || data.columns.length > MAX_COLUMNS) && (
              <p className="ui-description">
                {filtered ? `Filtered to the current page population${onOverview ? ' (matches overview figures)' : ''}.` : ''}
                {data.columns.length > MAX_COLUMNS ? `${filtered ? ' ' : ''}Showing top ${MAX_COLUMNS} of ${data.columns.length} ${risk ? 'risks' : 'activities'}.` : ''}
              </p>
            )}
            {data.total_rows > rows.length && !slot && <Button size="compact" variant="ghost" onClick={() => apply([], [])}><ExternalLink size={14} aria-hidden="true" />Open full matrix</Button>}
          </>)}
      </div>
    </section>
  )
}

function HeatChip({ children, label, onRemove }: { children: React.ReactNode; label: string; onRemove: () => void }) {
  return <span className="transaction-chip">{children}<button type="button" aria-label={`Remove filter ${label}`} onClick={onRemove}><X size={13} aria-hidden="true" /></button></span>
}
