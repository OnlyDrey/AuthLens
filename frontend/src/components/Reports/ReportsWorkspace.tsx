import { useEffect, useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  AlertTriangle,
  Archive,
  Bookmark,
  ChevronRight,
  Copy,
  Download,
  FileCheck2,
  FileSpreadsheet,
  FileText,
  Grid3x3,
  Pencil,
  RefreshCw,
  Save,
  Search,
  Settings2,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  UserCheck,
  Wrench,
} from 'lucide-react'
import { useHistoryValue, useViewHistory, reportsHref } from '@/hooks/useViewHistory'
import { availableReportsNavigation } from '@/lib/navigationItems'
import { useUiVersionMismatch } from '@/hooks/useUiVersionMismatch'
import { recoverTrustedSession } from '@/api/client'
import { SecondaryNavigation } from '@/components/Shared/Navigation'
import { Card, DataTable, EmptyState, LoadingState, PageHeader, SectionHeader, StatusBadge, Toolbar } from '@/components/Shared/Presentation'
import { Button, ButtonGroup } from '@/components/Shared/Button'
import { FormField, Input, SearchInput } from '@/components/Shared/Controls'
import { Dialog } from '@/components/Shared/Dialog'
import {
  deleteReportTemplate,
  downloadReport,
  duplicateReportTemplate,
  fetchReportTemplates,
  updateReportTemplate,
  useReportAvailability,
  type ReportDefinition,
  type ReportRunPayload,
  type ReportTemplate,
} from '@/api/reports'
import { sod } from '@/api/sod'
import { announceExport } from '@/lib/exportNotice'
import { ContextBar, useSodContext } from '@/components/Sod/SodShared'
import { ReportConfigDialog } from './ReportConfigDialog'

/** Review period states with frozen evidence (SodScope.FrozenStates). */
const FROZEN = ['Approved', 'Closed', 'Approved / closed']

const REPORT_CATEGORIES: { key: 'review' | 'access' | 'sod'; title: string; icon: JSX.Element }[] = [
  { key: 'review', title: 'Review Reports', icon: <FileText size={16} aria-hidden="true" /> },
  { key: 'access', title: 'Access Reports', icon: <FileSpreadsheet size={16} aria-hidden="true" /> },
  { key: 'sod', title: 'SoD Reports', icon: <ShieldCheck size={16} aria-hidden="true" /> },
]

function ReportIcon({ name }: { name?: string }) {
  switch (name) {
    case 'file-check': return <FileCheck2 size={22} aria-hidden="true" />
    case 'wrench': return <Wrench size={22} aria-hidden="true" />
    case 'user-check': return <UserCheck size={22} aria-hidden="true" />
    case 'file-spreadsheet': return <FileSpreadsheet size={22} aria-hidden="true" />
    case 'grid': return <Grid3x3 size={22} aria-hidden="true" />
    case 'search': return <Search size={22} aria-hidden="true" />
    case 'shield-alert': return <ShieldAlert size={22} aria-hidden="true" />
    case 'archive': return <Archive size={22} aria-hidden="true" />
    default: return <FileText size={22} aria-hidden="true" />
  }
}

/**
 * Reports workspace (RPT-01 / RPT-04): consolidated report discovery across Review Reports,
 * Access Reports and SoD Reports alongside Evidence and Saved Templates. Selecting any
 * interactive tile opens the shared configuration dialog.
 */
export function ReportsWorkspace() {
  const [selected] = useHistoryValue('reportsView')
  const { change } = useViewHistory()
  const {
    pages,
    reports,
    sodEnabled,
    canExport,
    features,
    data,
    loading,
    fetching,
    isError,
    error,
    incompatible,
    incompatibleReason,
    refetch,
  } = useReportAvailability()
  const uiMismatch = useUiVersionMismatch()
  const navTabs = useMemo(() => availableReportsNavigation(pages), [pages])
  const normalizedSelected: 'catalog' | 'evidence' | 'templates' | undefined =
    selected === 'evidence' || selected === 'templates'
      ? selected
      : selected
        ? 'catalog'
        : undefined
  const view: 'catalog' | 'evidence' | 'templates' | undefined =
    normalizedSelected && navTabs.some(tab => tab.value === normalizedSelected)
      ? normalizedSelected
      : navTabs[0]?.value
  const [search, setSearch] = useState('')
  const [activeDialog, setActiveDialog] = useState<{ report: ReportDefinition; template?: ReportTemplate | null } | null>(null)

  useEffect(() => {
    if (!loading && !isError && !incompatible && view && view !== selected) change({ reportsView: view }, true)
  }, [loading, isError, incompatible, view, selected, change])

  useEffect(() => {
    setSearch('')
  }, [view])

  const reportsById = useMemo(
    () => Object.fromEntries(reports.map(r => [r.id, r])),
    [reports],
  )

  const catalogReports = useMemo(
    () => reports.filter(report => report.id !== 'evidence_periods' && (report.page === 'review' || report.page === 'access' || report.page === 'sod')),
    [reports],
  )

  const filteredCatalog = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return catalogReports
    return catalogReports.filter(r =>
      r.title.toLowerCase().includes(q)
      || r.description.toLowerCase().includes(q)
      || r.formats.some(f => f.toLowerCase().includes(q))
      || r.datasets.some(d => d.label.toLowerCase().includes(q) || d.description.toLowerCase().includes(q)),
    )
  }, [catalogReports, search])

  const groupedCategories = useMemo(
    () => REPORT_CATEGORIES
      .map(cat => ({ ...cat, items: filteredCatalog.filter(report => report.page === cat.key) }))
      .filter(cat => cat.items.length > 0),
    [filteredCatalog],
  )

  const showContextBar = sodEnabled && (view === 'catalog' || view === 'evidence')

  const disabledExplanation = useMemo(() => {
    const reasons: string[] = []
    if (features && !features.sod) reasons.push('SoD is turned off in Settings → Features')
    if (features && !features.user_role_mapping) reasons.push('User–Role Mapping is turned off in Settings → Features')
    else if (data && !data.users_loaded) reasons.push('no validated User Access dataset is loaded')
    if (reasons.length === 0) return 'No reports are currently enabled with the active feature configuration and loaded datasets.'
    return `No reports are currently available because ${reasons.join(' and ')}.`
  }, [features, data])

  return (
    <section className="sod-workspace grid min-w-0 gap-3" aria-label="Reports">
      <PageHeader title="Reports" icon={<FileText size={22} aria-hidden="true" />} />
      {loading ? <LoadingState /> : (uiMismatch || incompatible) ? (
        <Card className="grid gap-3" role="alert" aria-label="Reports compatibility notice">
          <SectionHeader title="Application reload required" icon={<AlertTriangle size={18} aria-hidden="true" />} />
          <p className="ui-description">
            {uiMismatch
              ? 'This browser tab is running an older AuthLens interface than the upgraded server. Reload to load the matching Reports workspace and templates.'
              : (incompatibleReason || 'The Reports catalog returned by the server does not match this client version. Reload to update.')}
          </p>
          <Toolbar>
            <Button variant="primary" onClick={recoverTrustedSession}>
              <RefreshCw size={15} aria-hidden="true" />
              Reload application
            </Button>
            <Button disabled={fetching} loading={fetching} onClick={() => void refetch()}>
              <RefreshCw size={15} aria-hidden="true" />
              Retry
            </Button>
          </Toolbar>
        </Card>
      ) : isError ? (
        <Card className="grid gap-3" role="alert" aria-label="Reports availability error">
          <SectionHeader title="Reports could not be loaded" icon={<AlertTriangle size={18} aria-hidden="true" />} />
          <p className="ui-description">
            {error?.message || 'AuthLens could not load the report catalog from the server. Retry; if the issue persists, check the server logs.'}
          </p>
          <Toolbar>
            <Button variant="primary" disabled={fetching} loading={fetching} onClick={() => void refetch()}>
              <RefreshCw size={15} aria-hidden="true" />
              Retry
            </Button>
          </Toolbar>
        </Card>
      ) : !canExport ? (
        <EmptyState>
          Your account does not have permission to view or export reports. Contact your AuthLens administrator if you need reporting access.
        </EmptyState>
      ) : !view ? (
        <EmptyState>{disabledExplanation}</EmptyState>
      ) : (
        <>
          <SecondaryNavigation
            label="Report views"
            items={navTabs.map(({ value, label, icon }) => ({
              value,
              label,
              icon,
              href: reportsHref(value),
              active: view === value,
              onSelect: () => change({ reportsView: value }),
            }))}
          />

          {showContextBar && <ContextBar />}

          {view === 'catalog' && (
            <>
              {catalogReports.length > 1 && (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-[14rem] max-w-sm flex-1">
                    <SearchInput
                      aria-label="Find a report"
                      placeholder="Find a report, dataset or format..."
                      value={search}
                      onChange={event => setSearch(event.target.value)}
                      onClear={() => setSearch('')}
                    />
                  </div>
                  <span className="ui-description">
                    {filteredCatalog.length} of {catalogReports.length} {catalogReports.length === 1 ? 'report' : 'reports'}
                  </span>
                </div>
              )}

              {groupedCategories.length === 0 ? (
                <EmptyState>
                  {search.trim()
                    ? `No reports match "${search.trim()}".`
                    : 'No reports are currently available for your account, feature settings and loaded data.'}
                </EmptyState>
              ) : (
                <div className="reports-categories" aria-label="Available reports">
                  {groupedCategories.map(category => (
                    <section key={category.key} className="reports-category" aria-label={category.title}>
                      <h2 className="reports-category-heading">
                        {category.icon}
                        <span>{category.title}</span>
                      </h2>
                      <div className="reports-catalog-grid" role="list" aria-label={category.title}>
                        {category.items.map(report => (
                          <ReportTile
                            key={report.id}
                            report={report}
                            onConfigure={() => setActiveDialog({ report, template: null })}
                          />
                        ))}
                      </div>
                    </section>
                  ))}
                </div>
              )}
            </>
          )}

          {view === 'evidence' && <EvidencePage />}

          {view === 'templates' && (
            <SavedTemplatesPage
              reportsById={reportsById}
              onOpenTemplate={(report, template) => setActiveDialog({ report, template })}
            />
          )}
        </>
      )}

      {activeDialog && (
        <ReportConfigDialog
          report={activeDialog.report}
          initialTemplate={activeDialog.template ?? null}
          onClose={() => setActiveDialog(null)}
        />
      )}
    </section>
  )
}

function ReportTile({ report, onConfigure }: { report: ReportDefinition; onConfigure: () => void }) {
  const supporting = !report.available && report.reason ? report.reason : report.description
  return (
    <div role="listitem" className="min-w-0 flex">
      <button
        type="button"
        className="report-tile"
        data-report-id={report.id}
        data-unavailable={!report.available ? 'true' : undefined}
        disabled={!report.available}
        aria-label={`${report.title} report`}
        onClick={onConfigure}
      >
        <span className="report-tile-top">
          <span className="report-tile-icon"><ReportIcon name={report.icon} /></span>
          <ChevronRight size={18} className="report-tile-chevron" aria-hidden="true" />
        </span>
        <span className="report-tile-body">
          <span className="report-tile-title-row">
            <span className="report-tile-title">{report.title}</span>
            {!report.available && <StatusBadge tone="neutral">Unavailable</StatusBadge>}
          </span>
          {supporting && <span className="report-tile-desc">{supporting}</span>}
        </span>
      </button>
    </div>
  )
}

/** Evidence: frozen review periods and what can be regenerated from them. Generated documents are not stored; nothing here implies an archive. */
function EvidencePage() {
  const periods = useQuery({
    queryKey: ['sod-periods', false],
    queryFn: () => sod<{ items: { id: string; name: string; state: string; snapshot?: string }[] }>('/api/sod/periods'),
  })
  const { change } = useViewHistory()
  const items = periods.data?.items || []
  return (
    <Card aria-label="Review evidence">
      <SectionHeader title="Review periods and frozen evidence" icon={<Archive size={18} aria-hidden="true" />} />
      <p className="ui-description">
        A review period freezes its evidence when it is approved; Formal Access Review and Access Remediation reports can be regenerated from that frozen model and carry its integrity checksum. Reports are generated on request; AuthLens does not store generated report files.
      </p>
      {periods.isLoading ? <LoadingState /> : periods.isError ? (
        <div role="alert" className="grid gap-2">
          <p className="ui-description">
            {periods.error instanceof Error ? periods.error.message : 'Review periods could not be loaded.'}
          </p>
          <div>
            <Button size="compact" disabled={periods.isFetching} loading={periods.isFetching} onClick={() => void periods.refetch()}>
              <RefreshCw size={14} aria-hidden="true" />
              Retry
            </Button>
          </div>
        </div>
      ) : !items.length ? (
        <EmptyState>No review periods exist yet.</EmptyState>
      ) : (
        <DataTable caption="Review periods" density="compact">
          <thead>
            <tr>
              <th>Review period</th>
              <th>State</th>
              <th>Evidence</th>
              <th>Integrity checksum</th>
            </tr>
          </thead>
          <tbody>
            {items.map(item => {
              const frozen = FROZEN.includes(item.state) && !!item.snapshot
              return (
                <tr key={item.id}>
                  <td>{item.name}</td>
                  <td>{item.state}</td>
                  <td>{frozen ? 'Frozen snapshot' : 'Not frozen (current evidence)'}</td>
                  <td>{frozen ? <code title={item.snapshot}>{item.snapshot!.slice(0, 16)}…</code> : '—'}</td>
                </tr>
              )
            })}
          </tbody>
        </DataTable>
      )}
      <Toolbar>
        <Button onClick={() => change({ reportsView: 'catalog' })}>
          <FileText size={15} aria-hidden="true" />
          Open Reports
        </Button>
      </Toolbar>
    </Card>
  )
}

function buildTemplatePayload(template: ReportTemplate, activeSodContext: string): ReportRunPayload {
  const cfg = template.config
  const context = cfg.context_mode === 'fixed'
    ? (cfg.context || '')
    : (activeSodContext || cfg.context || 'current')
  return {
    dataset: template.dataset,
    format: cfg.format,
    context_mode: cfg.context_mode,
    context,
    filters: cfg.filters ?? {},
    parameters: cfg.parameters ?? {},
    columns: cfg.columns ?? [],
    delimiter: cfg.delimiter ?? '',
    document_options: cfg.document_options ?? {},
    xlsx_options: cfg.xlsx_options ?? {},
  }
}

function SavedTemplatesPage({
  reportsById,
  onOpenTemplate,
}: {
  reportsById: Record<string, ReportDefinition>
  onOpenTemplate: (report: ReportDefinition, template: ReportTemplate) => void
}) {
  const queryClient = useQueryClient()
  const [sodContext] = useSodContext()
  const [search, setSearch] = useState('')
  const [scopeFilter, setScopeFilter] = useState<'all' | 'personal' | 'shared'>('all')
  const [busyId, setBusyId] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [renaming, setRenaming] = useState<ReportTemplate | null>(null)
  const [renameName, setRenameName] = useState('')
  const [renameDesc, setRenameDesc] = useState('')
  const [deleting, setDeleting] = useState<ReportTemplate | null>(null)

  const templatesQuery = useQuery({
    queryKey: ['report-templates'],
    queryFn: () => fetchReportTemplates(),
  })

  const filtered = useMemo(() => {
    const items = templatesQuery.data?.items ?? []
    const q = search.trim().toLowerCase()
    return items.filter(t => {
      if (scopeFilter !== 'all' && t.scope !== scopeFilter) return false
      if (!q) return true
      return t.name.toLowerCase().includes(q)
        || t.description.toLowerCase().includes(q)
        || t.report_title.toLowerCase().includes(q)
        || t.dataset.toLowerCase().includes(q)
        || t.config.format.toLowerCase().includes(q)
    })
  }, [templatesQuery.data, search, scopeFilter])

  const personal = filtered.filter(t => t.scope === 'personal')
  const shared = filtered.filter(t => t.scope === 'shared')

  const refresh = () => queryClient.invalidateQueries({ queryKey: ['report-templates'] })

  const handleGenerate = async (template: ReportTemplate) => {
    setBusyId(template.id)
    setError('')
    try {
      const name = await downloadReport(template.report_id, buildTemplatePayload(template, sodContext))
      announceExport({ kind: 'success', message: `Exported ${name} from template "${template.name}".` })
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The report could not be generated from this template.')
    } finally {
      setBusyId(null)
    }
  }

  const handleDuplicate = async (template: ReportTemplate) => {
    setBusyId(template.id)
    setError('')
    try {
      const copy = await duplicateReportTemplate(template.id, { scope: 'personal' })
      await refresh()
      announceExport({ kind: 'success', message: `Duplicated template as "${copy.name}".` })
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The template could not be duplicated.')
    } finally {
      setBusyId(null)
    }
  }

  const handleRenameSubmit = async () => {
    if (!renaming || !renameName.trim()) return
    setBusyId(renaming.id)
    setError('')
    try {
      await updateReportTemplate(renaming.id, {
        name: renameName.trim(),
        description: renameDesc.trim(),
        expected_modified: renaming.modified_utc,
      })
      await refresh()
      setRenaming(null)
      announceExport({ kind: 'success', message: `Renamed template to "${renameName.trim()}".` })
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The template could not be renamed.')
    } finally {
      setBusyId(null)
    }
  }

  const handleDeleteConfirm = async () => {
    if (!deleting) return
    setBusyId(deleting.id)
    setError('')
    try {
      await deleteReportTemplate(deleting.id)
      await refresh()
      const deletedName = deleting.name
      setDeleting(null)
      announceExport({ kind: 'success', message: `Deleted template "${deletedName}".` })
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The template could not be deleted.')
    } finally {
      setBusyId(null)
    }
  }

  const renderGroup = (title: string, description: string, items: ReportTemplate[]) => (
    <Card className="grid min-w-0 content-start gap-3" aria-label={title}>
      <SectionHeader title={title} icon={<Bookmark size={18} aria-hidden="true" />}>
        <span className="ui-tab-count" aria-label={`${items.length} ${items.length === 1 ? 'template' : 'templates'}`}>{items.length}</span>
      </SectionHeader>
      <p className="ui-description">{description}</p>
      {items.length === 0 ? (
        <p className="saved-templates-empty">
          {search.trim()
            ? `No ${title.toLowerCase()} match "${search.trim()}".`
            : `No ${title.toLowerCase()} saved yet. Open a report and use "Save as template".`}
        </p>
      ) : (
        <div className="grid gap-3" role="list" aria-label={title}>
          {items.map(template => {
            const def = reportsById[template.report_id]
            const datasetDef = def?.datasets.find(d => d.id === template.dataset)
            const canRun = template.compatible && !!def?.available
            const isBusy = busyId === template.id
            return (
              <article key={template.id} role="listitem" className="report-template-card" data-template-id={template.id}>
                <div className="report-template-head">
                  <div className="grid min-w-0 gap-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="report-tile-title">{template.name}</h3>
                      <StatusBadge tone={template.scope === 'shared' ? 'info' : 'neutral'}>
                        {template.scope === 'shared' ? 'Shared' : 'Personal'}
                      </StatusBadge>
                      <span className="report-format-pill">{template.config.format.toUpperCase()}</span>
                      <span className="ui-description">
                        {template.config.context_mode === 'fixed' ? 'Fixed period' : 'Dynamic context'}
                      </span>
                    </div>
                    <p className="ui-description">
                      {def?.title || template.report_title}
                      {datasetDef && (def?.datasets.length ?? 0) > 1 ? ` · ${datasetDef.label}` : ''}
                      {template.description ? ` — ${template.description}` : ''}
                    </p>
                  </div>
                </div>

                {(!template.compatible || template.warnings.length > 0) && (
                  <div className="flex items-start gap-2 text-sm" role="status">
                    <AlertTriangle size={16} className="mt-0.5 flex-none text-[var(--warning)]" aria-hidden="true" />
                    <div className="grid gap-0.5">
                      {!template.compatible && <strong>Template requires review before generation</strong>}
                      {template.warnings.map((w, idx) => <span key={idx} className="ui-description">{w}</span>)}
                    </div>
                  </div>
                )}

                <div className="report-template-actions">
                  <Button
                    variant="primary"
                    size="compact"
                    disabled={!canRun || isBusy}
                    loading={isBusy}
                    onClick={() => void handleGenerate(template)}
                  >
                    <Download size={14} aria-hidden="true" />
                    Generate
                  </Button>
                  <Button
                    size="compact"
                    disabled={!def || !def.available || isBusy}
                    onClick={() => def && onOpenTemplate(def, template)}
                  >
                    <Settings2 size={14} aria-hidden="true" />
                    Configure
                  </Button>
                  <Button
                    size="compact"
                    disabled={isBusy}
                    onClick={() => void handleDuplicate(template)}
                  >
                    <Copy size={14} aria-hidden="true" />
                    Duplicate
                  </Button>
                  {template.can_edit && (
                    <>
                      <Button
                        size="compact"
                        disabled={isBusy}
                        onClick={() => {
                          setRenaming(template)
                          setRenameName(template.name)
                          setRenameDesc(template.description)
                        }}
                      >
                        <Pencil size={14} aria-hidden="true" />
                        Rename
                      </Button>
                      <Button
                        size="compact"
                        variant="destructive"
                        disabled={isBusy}
                        onClick={() => setDeleting(template)}
                      >
                        <Trash2 size={14} aria-hidden="true" />
                        Delete
                      </Button>
                    </>
                  )}
                </div>
              </article>
            )
          })}
        </div>
      )}
    </Card>
  )

  return (
    <div className="grid min-w-0 gap-3" aria-label="Saved report templates">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-[14rem] max-w-sm flex-1">
          <SearchInput
            aria-label="Filter saved templates"
            placeholder="Filter saved templates..."
            value={search}
            onChange={event => setSearch(event.target.value)}
            onClear={() => setSearch('')}
          />
        </div>
        <ButtonGroup
          label="Template scope"
          value={scopeFilter}
          options={[
            { value: 'all', label: 'All' },
            { value: 'personal', label: 'Personal' },
            { value: 'shared', label: 'Shared' },
          ]}
          onChange={value => setScopeFilter(value as 'all' | 'personal' | 'shared')}
        />
      </div>

      {error && <p role="alert">{error}</p>}

      {templatesQuery.isLoading ? (
        <LoadingState />
      ) : templatesQuery.isError ? (
        <Card className="grid gap-3" role="alert" aria-label="Saved templates error">
          <SectionHeader title="Saved templates could not be loaded" icon={<AlertTriangle size={18} aria-hidden="true" />} />
          <p className="ui-description">
            {templatesQuery.error instanceof Error ? templatesQuery.error.message : 'AuthLens could not load saved report templates.'}
          </p>
          <Toolbar>
            <Button variant="primary" disabled={templatesQuery.isFetching} loading={templatesQuery.isFetching} onClick={() => void templatesQuery.refetch()}>
              <RefreshCw size={15} aria-hidden="true" />
              Retry
            </Button>
          </Toolbar>
        </Card>
      ) : (
        <div className="saved-templates-grid" data-single={scopeFilter !== 'all' ? 'true' : undefined}>
          {(scopeFilter === 'all' || scopeFilter === 'personal') &&
            renderGroup(
              'Personal templates',
              'Visible and editable only for your account.',
              personal,
            )}
          {(scopeFilter === 'all' || scopeFilter === 'shared') &&
            renderGroup(
              'Shared templates',
              'Visible to all authorized report users; managed by administrators.',
              shared,
            )}
        </div>
      )}

      {renaming && (
        <Dialog
          title="Rename report template"
          size="narrow"
          onClose={() => setRenaming(null)}
          footer={
            <>
              <Button onClick={() => setRenaming(null)}>Cancel</Button>
              <Button
                variant="primary"
                disabled={!renameName.trim() || busyId === renaming.id}
                loading={busyId === renaming.id}
                onClick={() => void handleRenameSubmit()}
              >
                <Save size={15} aria-hidden="true" />
                Save changes
              </Button>
            </>
          }
        >
          <div className="grid gap-3">
            <FormField label="Template name">
              <Input
                value={renameName}
                maxLength={120}
                onChange={event => setRenameName(event.target.value)}
              />
            </FormField>
            <FormField label="Description" description="Optional short note shown in Saved Templates.">
              <Input
                value={renameDesc}
                maxLength={500}
                onChange={event => setRenameDesc(event.target.value)}
              />
            </FormField>
          </div>
        </Dialog>
      )}

      {deleting && (
        <Dialog
          title="Delete report template"
          size="narrow"
          onClose={() => setDeleting(null)}
          footer={
            <>
              <Button onClick={() => setDeleting(null)}>Cancel</Button>
              <Button
                variant="destructive"
                disabled={busyId === deleting.id}
                loading={busyId === deleting.id}
                onClick={() => void handleDeleteConfirm()}
              >
                Delete template
              </Button>
            </>
          }
        >
          <p>
            Delete the {deleting.scope} template <strong>{deleting.name}</strong>? Existing exported files and saved operational filters are unaffected.
          </p>
        </Dialog>
      )}
    </div>
  )
}
