import { usePageSize } from '@/lib/pageSize'
import { MultiSelectFilter } from '@/components/Shared/MultiSelectFilter'
import { Popover } from '@/components/Shared/Popover'
import { announceExport } from '@/lib/exportNotice'
import { FilterLayout, FilterSection, PageToolbar, SortControl } from '@/components/Shared/FilterLayout'
import { FormField, SearchInput } from '@/components/Shared/Controls'
import { AssignmentStatus } from '@/components/Shared/InvestigationNavigation'
import { FilterChip } from '@/components/Shared/FilterChip'
import { Button, IconButton } from '@/components/Shared/Button'
import { SAPUserSelector } from '@/components/Shared/SAPUserSelector'
import { FIELD } from '@/lib/fieldLabels'
import { fetchOrganizationOptions, type OrganizationOption } from '@/api/functionalGroups'
import { RoleIdentifier } from '@/components/Shared/RoleIdentifier'
import { RoleModuleBadge } from '@/components/Shared/RoleModuleBadge'
import { RoleEntry } from '@/components/Shared/RoleEntry'
import { presentRoleDescription } from '@/lib/rolePresentation'
import { useModuleDefinitions } from '@/components/Modules/ModuleRegistry'
import { moduleOfRoles, useRoleModules } from '@/hooks/useRoleModules'
import {
  Card,
  Toolbar,
  PageHeader,
  EvidenceDisclosure,
  DataTable,
} from '@/components/Shared/Presentation'
import { useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ArrowLeftRight, Download, ArrowUpRight, Eraser } from 'lucide-react'
import { apiRequest } from '@/api/client'
import {
  accessQuery,
  type Assignment,
  type Page,
  type UserRow,
} from '@/api/access'
import { Select } from '@/components/Shared/Select'
import { AccountStatus } from '@/components/Shared/AccountStatus'
import { SavedFilters } from '@/components/Shared/SavedFilters'
import { formatDate } from '@/lib/dateFormat'
import { inputClass, PageSizeControl, Pagination, QueryState } from './Shared'
import { downloadFile } from '@/api/sod'
interface Row {
  identifier: string
  difference: string
  a: Assignment[] | string[]
  b: Assignment[] | string[]
  description?: string
  areas: string[]
  assignment_evidence?: Partial<Record<'a' | 'b', Record<string, {items: Assignment[]; total: number}>>>
  a_total: number
  b_total: number
}
interface Result extends Page<Row> {
  assignment_evidence?: Row['assignment_evidence']
  users: (UserRow & { identity_ambiguous?: boolean })[]
  summary: Record<string, Record<string, number>>
  areas: string[]
  catalogue_available: boolean
  data_revision: string
  as_of: string
}
function UserSelector({
  label,
  value,
  selectedUser,
  other,
  onChange,
  sapUserGroups,
  functionalGroups,
  managers,
}: {
  label: string
  value: string
  selectedUser?: UserRow
  other: string
  onChange: (s: string, row?: UserRow) => void
  sapUserGroups: string[]
  functionalGroups: string[]
  managers: string[]
}) {
  const [search, setSearch] = useState(''),
    [term, setTerm] = useState('')
  useEffect(() => {
    const timer = setTimeout(() => setTerm(search), 200)
    return () => clearTimeout(timer)
  }, [search])
  const result = useQuery({
    queryKey: ['compare-users', term, sapUserGroups, functionalGroups, managers],
    queryFn: () =>
      accessQuery<Page<UserRow>>('users', {
        search: term,
        groups: sapUserGroups,
        functional_groups: functionalGroups,
        managers,
        limit: 25,
      }),
  })
  const rows =
    search === term
      ? result.data?.items.filter(
          (u) => u.username.trim().toUpperCase() !== other.trim().toUpperCase(),
        ) || []
      : []
  return (
    <>
      <SAPUserSelector
        label={label}
        value={value}
        selectedUser={selectedUser}
        options={rows}
        onSearch={setSearch}
        onChange={(username) => onChange(username, rows.find((u) => u.username === username))}
        loading={result.isFetching || search !== term}
        hasMore={(result.data?.total || 0) > 25}
      />
      {result.error && <p role="alert">{result.error.message}</p>}
    </>
  )
}
/** Standard role presentation for the compared role: module badge, description, copyable identifier. Module comes from matched catalogue evidence only. */
function ComparisonRole({ row }: { row: Row }) {
  const modules = useRoleModules(), areas = Object.keys(useModuleDefinitions())
  const first = [...row.a, ...row.b].find((item): item is Assignment => typeof item !== 'string')
  const code = first && ['exact', 'wildcard'].includes(first.match_status) ? moduleOfRoles(modules, first.catalogue_roles) : undefined
  const description = presentRoleDescription(row.description, areas).description
  return <RoleEntry density="compact" moduleCode={code} showUnclassified title={description || (code ? '' : 'Unclassified role')} identifier={row.identifier} />
}
function EvidenceCell({
  row,
  side,
  params,
  revision,
  asOf,
  onRole,
  onAssignedRole,
}: {
  row: Row
  side: 'a' | 'b'
  params: URLSearchParams
  revision: string
  asOf: string
  onRole: (s: string) => void
  onAssignedRole: (s: string) => void
}) {
  const [offset, setOffset] = useState(0),
    key = params.toString()
  useEffect(() => setOffset(0), [key, row.identifier, side, revision, asOf])
  const query = new URLSearchParams(params)
  query.set('identifier', row.identifier)
  query.set('side', side)
  query.set('offset', String(offset))
  const result = useQuery({
    queryKey: [
      'comparison-evidence',
      key,
      row.identifier,
      side,
      offset,
      revision,
      asOf,
    ],
    queryFn: async () => {
      const page = await apiRequest<
        Page<Assignment | string> & { data_revision: string; as_of: string; assignment_evidence?: Record<string,{items: Assignment[];total:number}> }
      >(`/api/user-comparison/evidence?${query}`)
      if (page.data_revision !== revision || page.as_of !== asOf)
        throw Error(
          'Source changed. Refresh the comparison before opening more evidence.',
        )
      return page
    },
    enabled: offset > 0,
  })
  const items = offset ? result.data?.items || [] : row[side],
    total = row[(side + '_total') as 'a_total' | 'b_total']
  return (
    <>
      <QueryState
        loading={offset > 0 && result.isFetching}
        error={result.error}
      />
      {!total
        ? <span className="ui-description">No matching evidence</span>
        : items.map((e, i) =>
            typeof e === 'string' ? (
              <div key={e} className="comparison-evidence-item">
                <button className="text-link" onClick={() => onAssignedRole(e)}>{e}</button>
                <p className="ui-description">Role-derived transaction mapping</p>
                {(() => {
                  const evidence = offset ? result.data?.assignment_evidence?.[e] : row.assignment_evidence?.[side]?.[e]
                  const roleParams = new URLSearchParams(params); roleParams.set('kind','roles')
                  return evidence ? <EvidenceCell
                    row={{identifier:e,difference:row.difference,a:side==='a'?evidence.items:[],b:side==='b'?evidence.items:[],a_total:side==='a'?evidence.total:0,b_total:side==='b'?evidence.total:0,areas:[]}}
                    side={side} params={roleParams} revision={revision} asOf={asOf} onRole={onRole} onAssignedRole={onAssignedRole}
                  /> : <span className="ui-description">Assignment details unavailable</span>
                })()}
              </div>
            ) : (
              <div key={i} className="comparison-evidence-item">
                {e.role_name!==row.identifier&&<><RoleModuleBadge catalogueRoles={e.match_status==='exact'||e.match_status==='wildcard'?e.catalogue_roles:undefined}/>
                <RoleIdentifier value={e.role_name} onOpen={e.catalogue_roles.length===1&&['exact','wildcard'].includes(e.match_status)?()=>onRole(e.catalogue_roles[0]):undefined} openLabel={`Open catalogue details for ${e.role_name}`}/></>}
                <div className="assignment-status-control"><Popover label={`Assignment validity for ${e.role_name}`} trigger={<AssignmentStatus value={e.status}/>}><dl className="ui-metadata-list"><div><dt>Valid from</dt><dd>{formatDate(e.valid_from)}</dd></div><div><dt>Valid to</dt><dd>{formatDate(e.valid_to)}</dd></div><div><dt>Evaluated assignment status</dt><dd><AssignmentStatus value={e.status}/></dd></div></dl></Popover></div>
                <p className="ui-description whitespace-nowrap">SAP user group: {e.user_group || 'Unknown'}</p>

              </div>
            ),
          )}
      <Pagination
        label={`${row.identifier} User ${side.toUpperCase()} evidence`}
        offset={offset}
        total={total}
        limit={25}
        onChange={setOffset}
      />
    </>
  )
}
export interface ComparisonContext {
  sort?: string
  descending?: boolean
  a: string
  b: string
  validity: string
  kind: string
  difference: string
  search: string
  areas: string[]
}
export function UserComparison({
  initialUser = '',
  context,
  onContext,
  onUser,
  onRole,
  onTransaction,
}: {
  initialUser?: string
  context?: ComparisonContext
  onContext: (state: ComparisonContext) => void
  onUser: (s: string) => void
  onRole: (s: string) => void
  onTransaction: (s: string) => void
}) {
  const [sapUserGroups, setSapUserGroups] = useState<string[]>([])
  const [functionalGroups, setFunctionalGroups] = useState<string[]>([])
  const [managers, setManagers] = useState<string[]>([])
  const [rememberedUsers, setRememberedUsers] = useState<Record<string, UserRow>>({})
  const facetedOptions = useQuery({
    queryKey: ['functional-group-options', 'compare', sapUserGroups, functionalGroups, managers],
    queryFn: () =>
      fetchOrganizationOptions({
        groups: sapUserGroups,
        functional_groups: functionalGroups,
        managers,
      }),
    staleTime: 15_000,
    placeholderData: (previous) => previous,
  })
  const filterFaceted = (items: OrganizationOption[], selected: string[]) =>
    items.filter((item) => item.count > 0 || selected.includes(item.value))
  const sapUserGroupItems = filterFaceted(facetedOptions.data?.sap_user_groups ?? [], sapUserGroups)
  const functionalGroupItems = filterFaceted(facetedOptions.data?.functional_groups ?? [], functionalGroups)
  const managerItems = filterFaceted(facetedOptions.data?.managers ?? [], managers)
  const formatOptionLabel = (items: OrganizationOption[]) => (value: string) => {
    const item = items.find((entry) => entry.value === value)
    return item ? `${item.label} (${item.count})` : value
  }
  const hasSelectionFilters = sapUserGroups.length > 0 || functionalGroups.length > 0 || managers.length > 0
  const matchingUsersCount = facetedOptions.data?.matching_users
  const hasConflictingSelection = hasSelectionFilters && typeof matchingUsersCount === 'number' && matchingUsersCount === 0
  const clearSelectionFilters = () => {
    setSapUserGroups([])
    setFunctionalGroups([])
    setManagers([])
  }
  const selectSide = (setter: (value: string) => void) => (username: string, row?: UserRow) => {
    if (row) setRememberedUsers((previous) => ({ ...previous, [row.username]: row }))
    setter(username)
  }
  const [a, setA] = useState(initialUser || context?.a || ''),
    [b, setB] = useState(context?.b || ''),
    [validity, setValidity] = useState(context?.validity || 'active'),
    [kind, setKind] = useState(context?.kind || 'roles'),
    [difference, setDifference] = useState(context?.difference || ''),
    [search, setSearch] = useState(context?.search || ''),
    [term, setTerm] = useState(context?.search || ''),
    [areas, setAreas] = useState<string[]>(context?.areas || []),
    [offset, setOffset] = useState(0),
    [sort, setSort] = useState(context?.sort || 'identifier'),
    [descending, setDescending] = useState(context?.descending || false),
    [busy, setBusy] = useState(false)
  useEffect(() => {
    if (initialUser) {
      setA(initialUser)
      setB((previous) =>
        previous.trim().toUpperCase() === initialUser.trim().toUpperCase()
          ? ''
          : previous,
      )
    }
  }, [initialUser])
  useEffect(() => {
    // The same SAP user can never sit on both sides of a comparison.
    if (a && b && a.trim().toUpperCase() === b.trim().toUpperCase()) setB('')
  }, [a, b])
  useEffect(() => {
    const t = setTimeout(() => setTerm(search), 200)
    return () => clearTimeout(t)
  }, [search])
  useEffect(
    () =>
      onContext({
        a,
        b,
        validity,
        kind,
        difference,
        search,
        areas,
        sort,
        descending,
      }),
    [
      a,
      b,
      validity,
      kind,
      difference,
      search,
      areas,
      sort,
      descending,
      onContext,
    ],
  )
  const state = { validity, kind, difference, search, areas, sort, descending }
  const params = new URLSearchParams({
    user_a: a,
    user_b: b,
    validity,
    kind,
    difference,
    search: term,
    sort,
    descending: String(descending),
  })
  areas.forEach(value => params.append('areas', value))
  const key = params.toString(),
    operationKey = JSON.stringify([
      a,
      b,
      validity,
      kind,
      difference,
      search,
      areas,
      sort,
      descending,
    ]),
    current = useRef(operationKey)
  current.current = operationKey
  useEffect(
    () => () => {
      current.current = ''
    },
    [],
  )
  const [pageSize, storePageSize] = usePageSize('compare-users') // TBL-03
  useEffect(() => setOffset(0), [key, pageSize])
  const result = useQuery({
    queryKey: ['user-comparison', key, offset, pageSize],
    queryFn: () =>
      apiRequest<Result>(`/api/user-comparison?${params}&offset=${offset}&limit=${pageSize}`),
    enabled: !!a && !!b && a !== b,
  })
  const data = result.data
  const apply = (s: Record<string, unknown>) => {
    if (
      ['active', 'expired', 'future', 'unknown', 'all'].includes(
        String(s.validity),
      )
    )
      setValidity(String(s.validity))
    if (['roles', 'transactions'].includes(String(s.kind)))
      setKind(String(s.kind))
    if (['', 'shared', 'a', 'b'].includes(String(s.difference)))
      setDifference(String(s.difference))
    if (typeof s.search === 'string') setSearch(s.search)
    // Filters saved before multi-select stored one area string.
    if (Array.isArray(s.areas)) setAreas(s.areas.filter((item: unknown): item is string => typeof item === 'string'))
    else if (typeof s.area === 'string') setAreas(s.area ? [s.area] : [])
    if (['identifier', 'difference', 'a', 'b'].includes(String(s.sort)))
      setSort(String(s.sort))
    if (typeof s.descending === 'boolean') setDescending(s.descending)
  }
  const clear = () => {
    setValidity('active')
    setKind('roles')
    setDifference('')
    setSearch('')
    setAreas([])
    setSort('identifier')
    setDescending(false)
  }
  /** NAV-4: the comparison CSV is generated by the backend (GET /api/user-comparison/export) from the same parameters as this view, the implementation
   *  Reports uses too; its default columns and comma format are those of the earlier browser export. */
  const exportCSV = async () => {
    if (!data) return
    setBusy(true)
    try {
      const started = operationKey
      const name = await downloadFile('/api/user-comparison/export', { params: new URLSearchParams(params), namePattern: /^authlens-user-comparison-review-\d{4}-\d{2}-\d{2}\.csv$/, isCurrent: () => current.current === started })
      announceExport(name ? { kind: 'success', message: 'Comparison CSV exported.' } : { kind: 'info', message: 'Export cancelled because the comparison changed.' })
    } catch (e) {
      announceExport({ kind: 'error', message: (e as Error).message })
    } finally {
      setBusy(false)
    }
  }
  return (
    <section aria-label="User Comparison" className="space-y-4">
      <PageHeader title="Compare Users" icon={<IconButton label="Swap users" variant="ghost" disabled={!a||!b} onClick={()=>{setA(b);setB(a)}}><ArrowLeftRight size={20} aria-hidden="true"/></IconButton>}/>
      <EvidenceDisclosure title="About comparison evidence">
        Role-derived transactions are investigation evidence, not proof of
        effective SAP authorization. Missing dates never establish active
        access; account status and lock state are separate.
      </EvidenceDisclosure>
      <div className="comparison-user-panels">
        <div className="col-span-full grid min-w-0 gap-2" role="group" aria-label="User selection filters">
          <div className="grid min-w-0 grid-cols-1 items-start gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <FormField label={FIELD.sapUserGroup}>
              <MultiSelectFilter
                label={FIELD.sapUserGroup}
                values={sapUserGroups}
                options={sapUserGroupItems.map((item) => item.value)}
                optionLabel={formatOptionLabel(sapUserGroupItems)}
                onChange={setSapUserGroups}
                maxSelected={50}
                loading={facetedOptions.isFetching && !facetedOptions.data}
                placeholder={sapUserGroupItems.length ? 'All groups · type to search' : 'No matching SAP user groups'}
              />
            </FormField>
            <FormField label={FIELD.functionalGroup}>
              <MultiSelectFilter
                label={FIELD.functionalGroup}
                values={functionalGroups}
                options={functionalGroupItems.map((item) => item.value)}
                optionLabel={formatOptionLabel(functionalGroupItems)}
                onChange={setFunctionalGroups}
                maxSelected={50}
                loading={facetedOptions.isFetching && !facetedOptions.data}
                placeholder={functionalGroupItems.length ? 'All Functional Groups' : 'No matching Functional Groups'}
              />
            </FormField>
            <FormField label={FIELD.manager}>
              <MultiSelectFilter
                label={FIELD.manager}
                values={managers}
                options={managerItems.map((item) => item.value)}
                optionLabel={formatOptionLabel(managerItems)}
                onChange={setManagers}
                maxSelected={50}
                loading={facetedOptions.isFetching && !facetedOptions.data}
                placeholder={managerItems.length ? 'All managers' : 'No manager mappings available'}
              />
            </FormField>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="ui-description">
              Narrows User A and User B selection choices only (OR within each selector, AND across selectors). Selected accounts and their comparison and exports remain unchanged.
            </p>
            {hasSelectionFilters && (
              <Button size="compact" variant="ghost" onClick={clearSelectionFilters}>
                <Eraser size={14} aria-hidden="true" />
                Clear selection filters
              </Button>
            )}
          </div>
          {hasConflictingSelection && !facetedOptions.isFetching && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-control border border-[var(--warning)] bg-[color-mix(in_srgb,var(--warning)_10%,var(--surface))] px-3 py-2 text-sm" role="status">
              <span>No SAP users match the combined selection filters. Existing selections are preserved — remove a filter or clear selection filters to restore matching candidates.</span>
              <Button size="compact" onClick={clearSelectionFilters}>
                <Eraser size={14} aria-hidden="true" />
                Clear selection filters
              </Button>
            </div>
          )}
        </div>
        {[
          { label: 'User A', value: a, other: b, change: selectSide(setA) },
          { label: 'User B', value: b, other: a, change: selectSide(setB) },
        ].map((side, index) => {
          const user = data?.users[index]
          return (
            <Card key={side.label}>
              <div className="flex items-end gap-2">
                <div className="flex-1 min-w-0">
                  <UserSelector
                    label={side.label}
                    value={side.value}
                    selectedUser={user ?? (side.value ? rememberedUsers[side.value] : undefined)}
                    other={side.other}
                    onChange={side.change}
                    sapUserGroups={sapUserGroups}
                    functionalGroups={functionalGroups}
                    managers={managers}
                  />
                </div>
                {user && (
                  <IconButton
                    label={`Open ${side.label}`}
                    variant="ghost"
                    onClick={() => onUser(user.username)}
                  >
                    <ArrowUpRight size={17} aria-hidden="true" />
                  </IconButton>
                )}
              </div>
              {user && (
                <>
                  <p className="text-sm">
                    {[user.first_name, user.last_name]
                      .filter(Boolean)
                      .join(' ') || 'Name unavailable'}{' '}
                    · {user.email || 'Email unavailable'}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <AccountStatus value={user.account_status} />
                    <AccountStatus kind="lock" value={user.lock_status} />
                  </div>
                  {user.identity_ambiguous && (
                    <p className="text-xs text-[var(--muted)]">
                      Multiple source identities; inspect User Details before
                      interpreting this account.
                    </p>
                  )}
                </>
              )}
            </Card>
          )
        })}
      </div>
      <FilterLayout workspace="compare-users" label="Filters" activeCount={[validity !== 'active', kind !== 'roles', search, areas.length > 0, difference].filter(Boolean).length} onClear={clear}
        clearDisabled={validity === 'active' && kind === 'roles' && !search && !areas.length && !difference && sort === 'identifier' && !descending}
        utility={<SavedFilters showClear={false} view="comparison" state={state} apply={apply} clear={clear} />}
        toolbar={<PageToolbar>
          <SortControl label="Sort comparison" value={sort} descending={descending} onChange={setSort} onDescending={setDescending}
            options={[{ value: 'identifier', label: 'Role / transaction' }, { value: 'difference', label: 'Difference' }, { value: 'a', label: 'User A evidence count' }, { value: 'b', label: 'User B evidence count' }]} />
          <Button disabled={busy || !data || result.isFetching || term !== search} onClick={() => void exportCSV()}>
            <Download size={16} />
            Export comparison CSV
          </Button>
        </PageToolbar>}
        sidebar={<div className="grid min-w-0 gap-3" role="search" aria-label="Comparison filters">
          <FilterSection title="Search">
            <SearchInput className={inputClass} aria-label={kind === 'roles' ? 'Search comparison roles' : 'Search comparison transactions'} placeholder="Search" value={search} maxLength={256} onChange={(e) => setSearch(e.target.value)} onClear={() => setSearch('')} />
          </FilterSection>
          <FilterSection title="Comparison">
            <FormField label="Assignment validity">
              <Select aria-label="Assignment validity" className={inputClass} value={validity} onChange={(e) => setValidity(e.target.value)}>
                {['active', 'expired', 'future', 'unknown', 'all'].map((v) => (
                  <option key={v} value={v}>{v === 'active' ? 'Currently valid' : v === 'all' ? 'All intervals' : v.charAt(0).toUpperCase() + v.slice(1)}</option>
                ))}
              </Select>
            </FormField>
            <FormField label="Comparison section">
              <Select aria-label="Comparison section" className={inputClass} value={kind} onChange={(e) => { setKind(e.target.value); setSearch('') }}>
                <option value="roles">Roles</option>
                <option value="transactions">Role-derived transactions</option>
              </Select>
            </FormField>
            <FormField label="Comparison SAP area">
              <MultiSelectFilter label="Comparison SAP area" values={areas} options={data?.areas || []} onChange={setAreas} placeholder="All · type to search" />
            </FormField>
          </FilterSection>
        </div>}>
      <QueryState loading={result.isFetching} error={result.error} />
      {(!a || !b) && (
        <p>
          Select two different SAP users to compare their imported assignments.
        </p>
      )}
      {data && (
        <>
          <p className="text-xs text-[var(--muted)]">
            Whole comparison · selected assignment validity · before result
            filters
          </p>
          <div className="comparison-metrics" aria-label="Comparison summary">
            {(kind === 'roles'
              ? [
                  ['Shared roles', 'shared', data.summary.roles.shared],
                  ['Only User A', 'a', data.summary.roles.a],
                  ['Only User B', 'b', data.summary.roles.b],
                ]
              : [
                  [
                    'Shared mapped transactions',
                    'shared',
                    data.summary.transactions.shared,
                  ],
                  [
                    'Mapped transactions only A',
                    'a',
                    data.summary.transactions.a,
                  ],
                  [
                    'Mapped transactions only B',
                    'b',
                    data.summary.transactions.b,
                  ],
                ]
            ).map(([label, value, count]) => (
              <Button
                key={label}
                variant="ghost"
                aria-pressed={difference === value}
                className="comparison-metric" data-difference={value}
                onClick={() =>
                  setDifference(difference === value ? '' : String(value))
                }
              >
                <span>{label}</span>
                <strong>{count}</strong>
              </Button>
            ))}
          </div>
          {difference && (
            <FilterChip
              removeLabel="Clear comparison difference"
              onRemove={() => setDifference('')}
            >
              Difference:{' '}
              {difference === 'shared'
                ? 'Shared'
                : difference === 'a'
                  ? 'Only User A'
                  : 'Only User B'}
            </FilterChip>
          )}
          {!data.catalogue_available && (
            <p role="status">
              Role catalogue unavailable. Transaction coverage is incomplete,
              not evidence of no access.
            </p>
          )}
          <Toolbar className="comparison-results">
            <span>
              {data.total} matching {kind}
            </span>
          </Toolbar>
          {!data.total && (
            <p>
              No matching {kind}. Check validity and source coverage; absence is
              not proof of no effective SAP access.
            </p>
          )}
          <DataTable
            toolbar={<PageSizeControl label="Comparison pages" limit={pageSize} onPageSize={storePageSize} />}
            caption="User comparison evidence"
            tableClassName="comparison-table"
            regionLabel="Scrollable comparison evidence"
          >
            <thead>
              <tr>
                <th>Role / transaction</th>
                <th>Difference</th>
                <th>User A evidence</th>
                <th>User B evidence</th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((row) => (
                <tr key={row.identifier}>
                  <td>
                    {/* COR-1: a bounded subject column; long descriptions and identifiers end in an ellipsis (BUG-09) instead of widening the table */}
                    <div className="comparison-subject">
                      {kind === 'roles' ? (
                        <ComparisonRole row={row} />
                      ) : (
                        <>
                          <p className="comparison-row-title">{row.description || 'Transaction'}</p>
                          <button className="text-link" onClick={() => onTransaction(row.identifier)}>{row.identifier}</button>
                          {!!row.areas.length && <small>{row.areas.join(' · ')}</small>}
                        </>
                      )}
                    </div>
                  </td>
                  <td>
                    <span className="evidence-difference" data-difference={row.difference}>{row.difference === 'shared'
                      ? 'Shared'
                      : row.difference === 'a'
                        ? 'Only User A'
                        : 'Only User B'}</span>
                  </td>
                  {(['a', 'b'] as const).map((side) => (
                    <td key={side} aria-label={`User ${side.toUpperCase()} evidence for ${row.identifier}`}>
                      <EvidenceCell
                        row={{...row,assignment_evidence:data.assignment_evidence}} side={side} params={params}
                        revision={data.data_revision} asOf={data.as_of}
                        onRole={onRole}
                        onAssignedRole={(role) => { setKind('roles'); setSearch(role) }}
                      />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </DataTable>
          <Pagination
            label="Comparison pages"
            offset={offset}
            total={data.total}
            limit={pageSize}
            alwaysShow
            onChange={setOffset}
          />
        </>
      )}
      </FilterLayout>
    </section>
  )
}
