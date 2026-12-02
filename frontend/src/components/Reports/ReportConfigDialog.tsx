import { useEffect, useId, useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Bookmark, BookmarkPlus, Check, CheckSquare, Download, Eraser, Eye, RotateCcw, Square } from 'lucide-react'
import {
  createReportTemplate,
  downloadReport,
  fetchReportTemplates,
  previewReport,
  updateReportTemplate,
  type ReportDefinition,
  type ReportPreviewResponse,
  type ReportRunPayload,
  type ReportTemplate,
} from '@/api/reports'
import { sod } from '@/api/sod'
import { useAuthentication } from '@/components/Auth/Authentication'
import { Button, ButtonGroup } from '@/components/Shared/Button'
import { Checkbox, FormField, Input } from '@/components/Shared/Controls'
import { Dialog } from '@/components/Shared/Dialog'
import { DisclosureChevron } from '@/components/Shared/DisclosureChevron'
import { InfoTip } from '@/components/Shared/InfoTip'
import { NorwegianDateInput, parseNorwegianDate } from '@/components/Shared/NorwegianDateInput'
import { OrganizationFilter } from '@/components/Shared/OrganizationFilter'
import { DataTable, StatusBadge } from '@/components/Shared/Presentation'
import { Select } from '@/components/Shared/Select'
import { ScopeBadge } from '@/components/Shared/DashboardPrimitives'
import { readFilters, useSodContext } from '@/components/Sod/SodShared'
import { useViewHistory } from '@/hooks/useViewHistory'
import { announceExport } from '@/lib/exportNotice'
import { reportColumnLabel } from '@/lib/fieldLabels'
import { rememberedReviewer } from '@/lib/reviewer'
import { parseUsernameList } from '@/lib/usernameList'

const FROZEN = ['Approved', 'Closed', 'Approved / closed']
const VALIDITY_OPTIONS: [string, string][] = [
  ['active', 'Currently valid'],
  ['all', 'All validity states'],
  ['expired', 'Expired'],
  ['future', 'Future'],
]
const RELEASE_TYPES: [string, string][] = [
  ['', 'PR and PO'],
  ['PR', 'PR'],
  ['PO', 'PO'],
]
const REMEDIATION_GROUPS = [
  'Remove assignment',
  'Investigate assignment',
  'Apply compensating control',
  'Maintain access',
  'No action required',
  'Awaiting review',
]
const FORMAL_SECTIONS: Record<string, string> = {
  executive: 'Executive Summary',
  methodology: 'Scope and Evaluation Period',
  risk_overview: 'Overall Findings and Risk Exposure',
  activity_results: 'Review Progress: Activity Decisions',
  assignment_results: 'Review Progress: Role Assignment Decisions',
  risk_acceptance: 'Review Progress: Risk Acceptance Decisions',
  controls: 'Compensating Controls and Conditions',
  outstanding: 'Outstanding Risks and Actions',
  remediation: 'Remediation Responsibilities and Status',
  sources: 'Evidence Freshness and Limitations',
  changes: 'Changes Since Previous Review',
  conclusion: 'Conclusion and Approval',
  appendices: 'Technical Appendices',
}

interface PeriodItem { id: string; name: string; state: string }

interface LocalFilters {
  functional_groups: string[]
  managers: string[]
  usernames: string[]
  search: string
  group: string
  role: string
  tcodes: string
  department: string
  site: string
  risk: string
  activity: string
  document_type: string
  release_area: string
  release_group: string
  strategy: string
  status: string
}

const EMPTY_FILTERS: LocalFilters = {
  functional_groups: [],
  managers: [],
  usernames: [],
  search: '',
  group: '',
  role: '',
  tcodes: '',
  department: '',
  site: '',
  risk: '',
  activity: '',
  document_type: '',
  release_area: '',
  release_group: '',
  strategy: '',
  status: 'active',
}

const todayText = () => new Date().toLocaleDateString('nb-NO', { day: '2-digit', month: '2-digit', year: 'numeric' })

function hasAnyFilter(f: LocalFilters): boolean {
  return (
    f.functional_groups.length > 0 ||
    f.managers.length > 0 ||
    f.usernames.length > 0 ||
    Boolean(f.search || f.group || f.role || f.tcodes || f.department || f.site || f.risk || f.activity || f.document_type || f.release_area || f.release_group || f.strategy) ||
    f.status !== 'active'
  )
}

function asStringList(value: unknown): string[] {
  if (Array.isArray(value)) return value.filter((v): v is string => typeof v === 'string' && v.length > 0)
  if (typeof value === 'string' && value.trim()) return [value.trim()]
  return []
}

/** Deterministic workspace filter inheritance: copies operational filters into report-local state without mutating the workspace. */
function inheritWorkspaceFilters(workspace: string, historyView: ReturnType<typeof useViewHistory>['view']): LocalFilters {
  const base: LocalFilters = { ...EMPTY_FILTERS }
  if (workspace === 'users') {
    const subj = historyView.accessSubjectFilters
    if (subj) {
      base.functional_groups = [...subj.functional_groups]
      base.managers = [...subj.managers]
      base.usernames = [...subj.usernames]
    }
    if (historyView.userContext?.role) base.role = historyView.userContext.role
    if (historyView.userContext?.tcode) base.tcodes = historyView.userContext.tcode
    return base
  }
  if (workspace === 'releases') {
    const rel = historyView.release
    if (rel) {
      base.functional_groups = [...(rel.functional_groups ?? [])]
      base.managers = [...(rel.managers ?? [])]
      base.usernames = [...(rel.usernames ?? [])]
      base.document_type = rel.document_type ?? ''
      base.release_area = rel.release_areas?.[0] ?? ''
      base.release_group = rel.release_group ?? rel.release_groups?.[0] ?? ''
      base.strategy = rel.strategy ?? rel.strategies?.[0] ?? ''
      base.group = rel.group ?? rel.user_groups?.[0] ?? ''
      base.role = rel.role ?? rel.role_search ?? ''
      if (rel.status) base.status = rel.status
    }
    return base
  }
  // SoD / Reviews slots
  const slot = ['overview', 'riskMatrix', 'activityMatrix', 'explorer', 'queue', 'remediation'].includes(workspace) ? workspace : 'overview'
  const sodF = readFilters(historyView.sodFilters, slot)
  base.functional_groups = asStringList(sodF.functional_groups)
  base.managers = asStringList(sodF.managers)
  base.usernames = asStringList(sodF.usernames)
  if (typeof sodF.search === 'string') base.search = sodF.search
  const groups = asStringList(sodF.groups)
  base.group = groups[0] ?? (typeof sodF.group === 'string' ? sodF.group : '')
  const risks = asStringList(sodF.risks)
  base.risk = risks[0] ?? (typeof sodF.risk === 'string' ? sodF.risk : '')
  const acts = asStringList(sodF.activities)
  base.activity = acts[0] ?? (typeof sodF.activity === 'string' ? sodF.activity : '')
  const roles = asStringList(sodF.roles)
  base.role = roles[0] ?? (typeof sodF.role === 'string' ? sodF.role : '')
  if (typeof sodF.validity === 'string' && sodF.validity) base.status = sodF.validity
  return base
}

function serializeFilters(reportId: string, f: LocalFilters): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  if (f.functional_groups.length) out.functional_groups = f.functional_groups
  if (f.managers.length) out.managers = f.managers
  if (f.usernames.length) out.usernames = f.usernames
  if (f.search.trim()) out.search = f.search.trim()
  if (f.group.trim()) {
    if (reportId === 'release_access') out.user_groups = [f.group.trim()]
    else out.groups = [f.group.trim()]
  }
  if (f.role.trim()) out.role = f.role.trim()
  if (f.tcodes.trim()) out.tcodes = f.tcodes.split(/[\s,;]+/).map(s => s.trim()).filter(Boolean)
  if (f.department.trim()) out.departments = [f.department.trim()]
  if (f.site.trim()) out.sites = [f.site.trim()]
  if (f.risk.trim()) out.risk = f.risk.trim()
  if (f.activity.trim()) out.activity = f.activity.trim()
  if (f.document_type) out.document_type = f.document_type
  if (f.release_area.trim()) out.release_areas = [f.release_area.trim()]
  if (f.release_group.trim()) out.release_group = f.release_group.trim()
  if (f.strategy.trim()) out.strategy = f.strategy.trim()
  if (f.status) {
    if (reportId === 'user_access_profile' || reportId === 'release_access') out.status = f.status
    else out.validity = f.status
  }
  return out
}

function hydrateFilters(raw: Record<string, unknown> | undefined): LocalFilters {
  if (!raw) return { ...EMPTY_FILTERS }
  return {
    functional_groups: asStringList(raw.functional_groups),
    managers: asStringList(raw.managers),
    usernames: asStringList(raw.usernames),
    search: typeof raw.search === 'string' ? raw.search : '',
    group: asStringList(raw.groups)[0] ?? asStringList(raw.user_groups)[0] ?? (typeof raw.group === 'string' ? raw.group : ''),
    role: typeof raw.role === 'string' ? raw.role : asStringList(raw.roles)[0] ?? '',
    tcodes: asStringList(raw.tcodes).join(', '),
    department: asStringList(raw.departments)[0] ?? '',
    site: asStringList(raw.sites)[0] ?? '',
    risk: typeof raw.risk === 'string' ? raw.risk : asStringList(raw.risks)[0] ?? '',
    activity: typeof raw.activity === 'string' ? raw.activity : asStringList(raw.activities)[0] ?? '',
    document_type: typeof raw.document_type === 'string' ? raw.document_type : '',
    release_area: asStringList(raw.release_areas)[0] ?? '',
    release_group: typeof raw.release_group === 'string' ? raw.release_group : asStringList(raw.release_groups)[0] ?? '',
    strategy: typeof raw.strategy === 'string' ? raw.strategy : asStringList(raw.strategies)[0] ?? '',
    status: typeof raw.status === 'string' ? raw.status : typeof raw.validity === 'string' ? raw.validity : 'active',
  }
}

export function ReportConfigDialog({
  report,
  initialTemplate,
  onClose,
}: {
  report: ReportDefinition
  initialTemplate?: ReportTemplate | null
  onClose: () => void
}) {
  const { view: historyView } = useViewHistory()
  const [sodContext] = useSodContext()
  const { canAdmin } = useAuthentication()
  const queryClient = useQueryClient()

  const datasets = report.datasets.length ? report.datasets : [{ id: report.id, label: report.title, description: report.description, formats: report.formats, contexts: report.contexts, source_workspace: report.source_workspace ?? '', columns: report.columns }]
  const [datasetId, setDatasetId] = useState<string>(() => initialTemplate?.dataset && datasets.some(d => d.id === initialTemplate.dataset) ? initialTemplate.dataset : datasets[0].id)
  const activeDataset = datasets.find(d => d.id === datasetId) ?? datasets[0]
  const allowedFormats = activeDataset.formats.length ? activeDataset.formats : report.formats
  const allowedContexts = activeDataset.contexts.length ? activeDataset.contexts : report.contexts
  const supportsPeriod = allowedContexts.includes('period')
  const supportsCurrent = allowedContexts.includes('current')

  const [format, setFormat] = useState<string>(() => {
    const tf = initialTemplate?.config.format
    return tf && allowedFormats.includes(tf) ? tf : allowedFormats[0] ?? 'csv'
  })
  const [contextMode, setContextMode] = useState<'dynamic' | 'fixed'>(() => initialTemplate?.config.context_mode ?? 'dynamic')
  const [context, setContext] = useState<string>(() => {
    if (initialTemplate?.config.context_mode === 'fixed' && initialTemplate.config.context) return initialTemplate.config.context
    if (supportsCurrent) return sodContext && supportsPeriod ? sodContext : 'current'
    return sodContext && sodContext !== 'current' ? sodContext : ''
  })

  const inherited = useMemo(() => inheritWorkspaceFilters(activeDataset.source_workspace || report.source_workspace || '', historyView), [activeDataset.source_workspace, report.source_workspace, historyView])
  const [filters, setFilters] = useState<LocalFilters>(() => initialTemplate ? hydrateFilters(initialTemplate.config.filters) : inherited)
  const [inheritedActive, setInheritedActive] = useState<boolean>(() => !initialTemplate && hasAnyFilter(inherited))

  // Report-specific parameters
  const [exportScope, setExportScope] = useState<'matching' | 'all_assignments'>(() => (initialTemplate?.config.parameters?.export_scope === 'all_assignments' ? 'all_assignments' : 'matching'))
  const [heatmapMode, setHeatmapMode] = useState<'risk' | 'activity'>(() => (initialTemplate?.config.parameters?.heatmap_mode === 'activity' ? 'activity' : 'risk'))
  const [recommended, setRecommended] = useState<string[]>(() => Array.isArray(initialTemplate?.config.parameters?.recommended) ? (initialTemplate!.config.parameters.recommended as string[]) : REMEDIATION_GROUPS)

  // Columns & delimiter
  const defaultColsFor = (ds: typeof activeDataset) => (ds.columns ?? []).filter(c => c.default).map(c => c.key)
  const [columns, setColumns] = useState<string[]>(() => initialTemplate?.config.columns?.length ? initialTemplate.config.columns : defaultColsFor(activeDataset))
  const [delimiter, setDelimiter] = useState<string>(() => initialTemplate?.config.delimiter ?? 'semicolon')

  // Document options (PDF / DOCX)
  const initDoc = initialTemplate?.config.document_options ?? {}
  const [docTitle, setDocTitle] = useState<string>(() => typeof initDoc.title === 'string' && initDoc.title ? initDoc.title : report.title)
  const [preparedBy, setPreparedBy] = useState<string>(() => typeof initDoc.prepared_by === 'string' ? initDoc.prepared_by : rememberedReviewer())
  const [docVersion, setDocVersion] = useState<string>(() => typeof initDoc.document_version === 'string' && initDoc.document_version ? initDoc.document_version : '1.0')
  const [reportDate, setReportDate] = useState<string>(todayText)
  const [formalStatus, setFormalStatus] = useState<string>(() => typeof initDoc.status === 'string' && initDoc.status ? initDoc.status : 'Draft')
  const [reviewer, setReviewer] = useState<string>(() => typeof initDoc.reviewer === 'string' ? initDoc.reviewer : '')
  const [reviewerRole, setReviewerRole] = useState<string>(() => typeof initDoc.reviewer_role === 'string' ? initDoc.reviewer_role : '')
  const [approver, setApprover] = useState<string>(() => typeof initDoc.approver === 'string' ? initDoc.approver : '')
  const [approverRole, setApproverRole] = useState<string>(() => typeof initDoc.approver_role === 'string' ? initDoc.approver_role : '')
  const [previousPeriod, setPreviousPeriod] = useState<string>(() => typeof initDoc.previous_period_id === 'string' ? initDoc.previous_period_id : '')
  const [comments, setComments] = useState<string>(() => typeof initDoc.management_comments === 'string' ? initDoc.management_comments : '')
  const [formalSections, setFormalSections] = useState<string[]>(() => Array.isArray(initDoc.sections) ? (initDoc.sections as string[]) : Object.keys(FORMAL_SECTIONS))
  const [includeAppendices, setIncludeAppendices] = useState<boolean>(() => initDoc.include_appendices !== false)

  // Template management state inside dialog
  const [loadedTemplate, setLoadedTemplate] = useState<ReportTemplate | null>(initialTemplate ?? null)
  const [showSaveTemplate, setShowSaveTemplate] = useState(false)
  const [templateName, setTemplateName] = useState(initialTemplate?.name ?? '')
  const [templateDesc, setTemplateDesc] = useState(initialTemplate?.description ?? '')
  const [templateScope, setTemplateScope] = useState<'personal' | 'shared'>(initialTemplate?.scope ?? 'personal')
  const [templateBusy, setTemplateBusy] = useState(false)
  const [templateNotice, setTemplateNotice] = useState('')

  // Preview / Export execution state
  const [preview, setPreview] = useState<ReportPreviewResponse | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [exactDraftDirty, setExactDraftDirty] = useState(false)

  const periodsQuery = useQuery({
    queryKey: ['sod-periods', false],
    queryFn: () => sod<{ items: PeriodItem[] }>('/api/sod/periods'),
    enabled: supportsPeriod,
  })
  const templatesQuery = useQuery({
    queryKey: ['report-templates', report.id],
    queryFn: () => fetchReportTemplates(report.id),
  })

  const periods = periodsQuery.data?.items ?? []
  const selectedPeriod = periods.find(p => p.id === context)
  const isPeriodFrozen = !!selectedPeriod && FROZEN.includes(selectedPeriod.state)

  useEffect(() => { setPreview(null); setError('') }, [datasetId, format, context, filters, columns, delimiter, exportScope, heatmapMode, recommended])

  // Deterministic dataset change: reset dataset columns & format validity, refresh workspace inheritance if no template loaded
  const handleDatasetChange = (nextId: string) => {
    setDatasetId(nextId)
    const nextDs = datasets.find(d => d.id === nextId) ?? datasets[0]
    const nextFmts = nextDs.formats.length ? nextDs.formats : report.formats
    if (!nextFmts.includes(format)) setFormat(nextFmts[0] ?? 'csv')
    setColumns(defaultColsFor(nextDs))
    if (!nextDs.contexts.includes('period') && context !== 'current') {
      setContext('current')
      setContextMode('dynamic')
    }
    const nextInherited = inheritWorkspaceFilters(nextDs.source_workspace || report.source_workspace || '', historyView)
    if (!loadedTemplate) {
      setFilters(nextInherited)
      setInheritedActive(hasAnyFilter(nextInherited))
    }
  }

  const applyTemplate = (tpl: ReportTemplate) => {
    setLoadedTemplate(tpl)
    setTemplateName(tpl.name)
    setTemplateDesc(tpl.description)
    setTemplateScope(tpl.scope)
    if (datasets.some(d => d.id === tpl.dataset)) {
      setDatasetId(tpl.dataset)
      const ds = datasets.find(d => d.id === tpl.dataset)!
      if (tpl.config.columns?.length) setColumns(tpl.config.columns)
      else setColumns(defaultColsFor(ds))
      const fmts = ds.formats.length ? ds.formats : report.formats
      if (tpl.config.format && fmts.includes(tpl.config.format)) setFormat(tpl.config.format)
    }
    setContextMode(tpl.config.context_mode || 'dynamic')
    if (tpl.config.context_mode === 'fixed' && tpl.config.context) setContext(tpl.config.context)
    else setContext(supportsCurrent ? 'current' : context)
    setFilters(hydrateFilters(tpl.config.filters))
    setInheritedActive(false)
    if (tpl.config.delimiter) setDelimiter(tpl.config.delimiter)
    if (tpl.config.parameters?.export_scope === 'all_assignments' || tpl.config.parameters?.export_scope === 'matching') setExportScope(tpl.config.parameters.export_scope)
    if (tpl.config.parameters?.heatmap_mode === 'activity' || tpl.config.parameters?.heatmap_mode === 'risk') setHeatmapMode(tpl.config.parameters.heatmap_mode)
    if (Array.isArray(tpl.config.parameters?.recommended)) setRecommended(tpl.config.parameters.recommended as string[])
    const d = tpl.config.document_options ?? {}
    if (typeof d.title === 'string' && d.title) setDocTitle(d.title)
    if (typeof d.prepared_by === 'string') setPreparedBy(d.prepared_by)
    if (typeof d.document_version === 'string' && d.document_version) setDocVersion(d.document_version)
    setTemplateNotice(`Loaded template "${tpl.name}".`)
  }

  const buildPayload = (): ReportRunPayload => {
    const parameters: Record<string, unknown> = {}
    if (report.id === 'user_access_profile') parameters.export_scope = exportScope
    if (report.id === 'sod_matrix' && datasetId === 'group_heatmap') parameters.heatmap_mode = heatmapMode
    if (report.id === 'access_remediation' && datasetId === 'remediation_recommendations') parameters.recommended = recommended

    const parsedDate = parseNorwegianDate(reportDate)
    const document_options: Record<string, unknown> = {
      title: docTitle,
      prepared_by: preparedBy,
      document_version: docVersion,
      ...(parsedDate ? { report_date: parsedDate } : {}),
      ...(report.id === 'formal_access_review' ? {
        status: formalStatus,
        reviewer,
        reviewer_role: reviewerRole,
        approver,
        approver_role: approverRole,
        previous_period_id: previousPeriod || null,
        management_comments: comments,
        sections: formalSections,
        include_appendices: includeAppendices,
      } : {}),
    }

    return {
      dataset: datasetId,
      format,
      context_mode: context !== 'current' && contextMode === 'fixed' ? 'fixed' : 'dynamic',
      context: context || 'current',
      filters: serializeFilters(report.id, filters),
      parameters,
      columns: activeDataset.columns ? columns : [],
      delimiter: format === 'csv' ? delimiter : '',
      document_options,
      xlsx_options: {},
    }
  }

  const missingRequirements: string[] = []
  if (report.id === 'formal_access_review' && (!context || context === 'current')) missingRequirements.push('Review period')
  if (report.id === 'access_remediation' && datasetId === 'remediation_recommendations' && recommended.length === 0) missingRequirements.push('At least one handling group')
  if (activeDataset.columns && columns.length === 0) missingRequirements.push('At least one column')
  if ((format === 'pdf' || format === 'docx') && !parseNorwegianDate(reportDate)) missingRequirements.push('Valid report date (DD.MM.YYYY)')
  if (exactDraftDirty) missingRequirements.push('Apply or clear edited exact usernames')
  const canSubmit = missingRequirements.length === 0 && !busy

  const handlePreview = async () => {
    if (!canSubmit) return
    setBusy(true); setError('')
    try {
      setPreview(await previewReport(report.id, buildPayload()))
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Preview could not be generated.')
    } finally { setBusy(false) }
  }

  const handleExport = async () => {
    if (!canSubmit) return
    setBusy(true); setError('')
    try {
      const name = await downloadReport(report.id, buildPayload())
      announceExport(name ? { kind: 'success', message: `Exported ${name}.` } : { kind: 'info', message: 'Export cancelled.' })
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The report could not be exported.')
    } finally { setBusy(false) }
  }

  const saveTemplate = async (mode: 'new' | 'update') => {
    if (!templateName.trim()) { setTemplateNotice('Enter a template name.'); return }
    setTemplateBusy(true); setTemplateNotice('')
    try {
      const p = buildPayload()
      const config = {
        format: p.format,
        context_mode: contextMode,
        context: contextMode === 'fixed' ? p.context : 'current',
        filters: p.filters,
        parameters: p.parameters,
        columns: p.columns,
        delimiter: p.delimiter,
        document_options: p.document_options,
        xlsx_options: p.xlsx_options,
      }
      if (mode === 'update' && loadedTemplate?.can_edit) {
        const updated = await updateReportTemplate(loadedTemplate.id, {
          name: templateName.trim(),
          description: templateDesc.trim(),
          dataset: datasetId,
          config,
          expected_modified: loadedTemplate.modified_utc,
        })
        setLoadedTemplate(updated)
        setTemplateNotice(`Updated template "${updated.name}".`)
      } else {
        const created = await createReportTemplate({
          scope: canAdmin ? templateScope : 'personal',
          report_id: report.id,
          dataset: datasetId,
          name: templateName.trim(),
          description: templateDesc.trim(),
          config,
        })
        setLoadedTemplate(created)
        setTemplateNotice(`Saved ${created.scope} template "${created.name}".`)
      }
      setShowSaveTemplate(false)
      void queryClient.invalidateQueries({ queryKey: ['report-templates'] })
    } catch (cause) {
      setTemplateNotice(cause instanceof Error ? cause.message : 'Template could not be saved.')
    } finally { setTemplateBusy(false) }
  }

  const showDocumentOptions = format === 'pdf' || format === 'docx'
  const showColumns = !!activeDataset.columns && (format === 'csv' || format === 'xlsx' || report.id === 'user_access_profile' || datasetId === 'role_removal_list')
  const showOrgFilters = report.id !== 'formal_access_review'

  return (
    <Dialog
      title={report.title}
      description={report.description}
      size="wide"
      onClose={onClose}
      footer={
        <div className="flex flex-wrap items-center justify-between gap-2 w-full">
          <div className="flex flex-wrap items-center gap-2">
            <Button disabled={!canSubmit} loading={busy} onClick={() => void handlePreview()}>
              <Eye size={16} aria-hidden="true" />Preview
            </Button>
            <Button variant="primary" disabled={!canSubmit} loading={busy} onClick={() => void handleExport()}>
              <Download size={16} aria-hidden="true" />Export {format.toUpperCase()}
            </Button>
          </div>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
        </div>
      }
    >
      <div className="report-config-body">
        {/* Saved templates quick bar */}
        <section className="report-config-section" aria-label="Report templates">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <FormField label="Load saved template">
              <Select
                value={loadedTemplate?.id ?? ''}
                onChange={event => {
                  const found = templatesQuery.data?.items.find(t => t.id === event.target.value)
                  if (found) applyTemplate(found)
                  else setLoadedTemplate(null)
                }}
              >
                <option value="">No template selected</option>
                {(templatesQuery.data?.items ?? []).map(t => (
                  <option key={t.id} value={t.id}>{t.scope === 'shared' ? '[Shared] ' : '[Personal] '}{t.name}{!t.compatible ? ' (needs review)' : ''}</option>
                ))}
              </Select>
            </FormField>
            <Button size="compact" onClick={() => setShowSaveTemplate(v => !v)}>
              <BookmarkPlus size={15} aria-hidden="true" />{showSaveTemplate ? 'Close template form' : 'Save as template'}
            </Button>
          </div>
          {loadedTemplate && !loadedTemplate.compatible && (
            <p role="status" className="text-sm text-[var(--warning)]">{loadedTemplate.warnings.join(' ')}</p>
          )}
          {templateNotice && <p role="status" className="ui-description">{templateNotice}</p>}
          {showSaveTemplate && (
            <div className="grid gap-3 rounded-card border border-[var(--border)] bg-[var(--surface2)] p-3 sm:grid-cols-2">
              <FormField label="Template name *"><Input value={templateName} maxLength={120} onChange={e => setTemplateName(e.target.value)} placeholder="e.g. Monthly FIN Exposure" /></FormField>
              <FormField label="Description"><Input value={templateDesc} maxLength={500} onChange={e => setTemplateDesc(e.target.value)} placeholder="Optional purpose note" /></FormField>
              {canAdmin && (
                <FormField label="Template scope">
                  <Select value={templateScope} onChange={e => setTemplateScope(e.target.value as 'personal' | 'shared')}>
                    <option value="personal">Personal (only you)</option>
                    <option value="shared">Shared (all authorized users)</option>
                  </Select>
                </FormField>
              )}
              {supportsPeriod && (
                <FormField label="Context behavior">
                  <Select value={contextMode} onChange={e => setContextMode(e.target.value as 'dynamic' | 'fixed')}>
                    <option value="dynamic">Dynamic (resolve current evidence at run time)</option>
                    <option value="fixed" disabled={!context || context === 'current'}>Fixed review period ({selectedPeriod?.name || 'select a period first'})</option>
                  </Select>
                </FormField>
              )}
              <div className="sm:col-span-2 flex flex-wrap gap-2">
                <Button size="compact" variant="primary" loading={templateBusy} onClick={() => void saveTemplate('new')}>
                  <Bookmark size={14} aria-hidden="true" />Save as new template
                </Button>
                {loadedTemplate?.can_edit && (
                  <Button size="compact" loading={templateBusy} onClick={() => void saveTemplate('update')}>Update "{loadedTemplate.name}"</Button>
                )}
              </div>
            </div>
          )}
        </section>

        {/* Dataset & Export Format & Context */}
        <section className="report-config-section" aria-label="Dataset and format">
          <div className="report-config-meta-row">
            {datasets.length > 1 && (
              <FormField label="Report dataset" description={activeDataset.description}>
                <Select value={datasetId} onChange={e => handleDatasetChange(e.target.value)}>
                  {datasets.map(d => <option key={d.id} value={d.id}>{d.label}</option>)}
                </Select>
              </FormField>
            )}
            <FormField label="Export format" className="report-format-field">
              <ButtonGroup
                label="Export format"
                value={format}
                onChange={setFormat}
                options={allowedFormats.map(f => ({ value: f, label: f.toUpperCase() }))}
              />
            </FormField>
            {supportsPeriod && (
              <FormField label={report.id === 'formal_access_review' ? 'Review period *' : 'Data context'}>
                <Select value={context} onChange={e => { setContext(e.target.value); if (e.target.value === 'current') setContextMode('dynamic') }}>
                  {supportsCurrent ? <option value="current">Current evidence</option> : <option value="">Choose review period</option>}
                  {periods.map(p => <option key={p.id} value={p.id}>{p.name} · {p.state}</option>)}
                </Select>
              </FormField>
            )}
            {format === 'csv' && (
              <FormField label="CSV delimiter">
                <Select value={delimiter} onChange={e => setDelimiter(e.target.value)}>
                  <option value="semicolon">Semicolon (;)</option>
                  <option value="comma">Comma (,)</option>
                </Select>
              </FormField>
            )}
          </div>
        </section>

        {/* Report-local filters (copied from operational workspace; never mutating workspace state) */}
        {showOrgFilters && (
          <section className="report-config-section" aria-label="Report filters">
            <h3>
              <span className="inline-flex items-center gap-2">
                Report filters
                {inheritedActive && <ScopeBadge kind="filtered" label="Inherited from workspace" />}
              </span>
              <span className="ui-actions">
                {hasAnyFilter(inherited) && (
                  <Button size="compact" variant="ghost" onClick={() => { setFilters(inherited); setInheritedActive(true); setExactDraftDirty(false) }}>
                    <RotateCcw size={14} aria-hidden="true" />Restore inherited filters
                  </Button>
                )}
                {hasAnyFilter(filters) && (
                  <Button size="compact" variant="ghost" onClick={() => { setFilters({ ...EMPTY_FILTERS }); setInheritedActive(false); setExactDraftDirty(false) }}>
                    <Eraser size={14} aria-hidden="true" />Clear report filters
                  </Button>
                )}
              </span>
            </h3>
            <p className="ui-description">Filters edited here apply only to this report and never change your operational workspace or saved filters.</p>
            <div className="report-filter-grid" aria-label="Primary population filters">
              <FormField label="SAP user group">
                <Input value={filters.group} onChange={e => { setFilters(p => ({ ...p, group: e.target.value })); setInheritedActive(false) }} placeholder="Exact SAP user group" />
              </FormField>
              <FormField label="Functional Group">
                <OrganizationFilter kind="functional_group" values={filters.functional_groups} onChange={values => { setFilters(prev => ({ ...prev, functional_groups: values })); setInheritedActive(false) }} />
              </FormField>
              <FormField label="Manager">
                <OrganizationFilter kind="manager" hideEmptyNote values={filters.managers} onChange={values => { setFilters(prev => ({ ...prev, managers: values })); setInheritedActive(false) }} />
              </FormField>
            </div>
            <div className="report-filter-grid" aria-label="Report-specific filters">
              {(report.id === 'user_access_profile' || report.id === 'release_access' || report.id === 'sod_analysis' || report.id === 'sod_matrix') && (
                <FormField label="Role name">
                  <Input value={filters.role} onChange={e => { setFilters(p => ({ ...p, role: e.target.value })); setInheritedActive(false) }} placeholder="Role name or pattern" />
                </FormField>
              )}
              {report.id === 'user_access_profile' && (
                <>
                  <FormField label="Transaction code">
                    <Input value={filters.tcodes} onChange={e => { setFilters(p => ({ ...p, tcodes: e.target.value })); setInheritedActive(false) }} placeholder="e.g. MIGO, ME23N" />
                  </FormField>
                  <FormField label="Department">
                    <Input value={filters.department} onChange={e => { setFilters(p => ({ ...p, department: e.target.value })); setInheritedActive(false) }} placeholder="Directory department" />
                  </FormField>
                  <FormField label="Site">
                    <Input value={filters.site} onChange={e => { setFilters(p => ({ ...p, site: e.target.value })); setInheritedActive(false) }} placeholder="Directory site" />
                  </FormField>
                  <FormField label="Assignment rows" description="Matching: only assignments matching role/T-code filters. All: every assignment of matching users.">
                    <Select value={exportScope} onChange={e => setExportScope(e.target.value as 'matching' | 'all_assignments')}>
                      <option value="matching">Matching role assignments</option>
                      <option value="all_assignments">All assignments for matching users</option>
                    </Select>
                  </FormField>
                </>
              )}
              {report.id === 'release_access' && (
                <>
                  <FormField label="PR/PO">
                    <Select value={filters.document_type} onChange={e => { setFilters(p => ({ ...p, document_type: e.target.value })); setInheritedActive(false) }}>
                      {RELEASE_TYPES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                    </Select>
                  </FormField>
                  <FormField label="Release area">
                    <Input value={filters.release_area} onChange={e => { setFilters(p => ({ ...p, release_area: e.target.value })); setInheritedActive(false) }} placeholder="e.g. E" />
                  </FormField>
                  <FormField label="Release group">
                    <Input value={filters.release_group} onChange={e => { setFilters(p => ({ ...p, release_group: e.target.value })); setInheritedActive(false) }} placeholder="e.g. E2" />
                  </FormField>
                  <FormField label="Release strategy">
                    <Input value={filters.strategy} onChange={e => { setFilters(p => ({ ...p, strategy: e.target.value })); setInheritedActive(false) }} placeholder="e.g. S1" />
                  </FormField>
                </>
              )}
              {(report.id === 'sod_matrix' || report.id === 'sod_analysis' || report.id === 'sod_risk_summary') && (
                <>
                  <FormField label="Risk ID">
                    <Input value={filters.risk} onChange={e => { setFilters(p => ({ ...p, risk: e.target.value })); setInheritedActive(false) }} placeholder="e.g. R1" />
                  </FormField>
                  <FormField label="Activity">
                    <Input value={filters.activity} onChange={e => { setFilters(p => ({ ...p, activity: e.target.value })); setInheritedActive(false) }} placeholder="Activity identifier" />
                  </FormField>
                </>
              )}
              {report.id === 'sod_matrix' && datasetId === 'group_heatmap' && (
                <FormField label="Heatmap columns">
                  <ButtonGroup label="Heatmap columns" value={heatmapMode} onChange={v => setHeatmapMode(v as 'risk' | 'activity')}
                    options={[{ value: 'risk', label: 'Risks' }, { value: 'activity', label: 'Activities' }]} />
                </FormField>
              )}
              <FormField label="Assignment validity">
                <Select value={filters.status} onChange={e => { setFilters(p => ({ ...p, status: e.target.value })); setInheritedActive(false) }}>
                  {VALIDITY_OPTIONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </Select>
              </FormField>
            </div>
            <ReportExactUsernames
              values={filters.usernames}
              max={100}
              onDirtyChange={setExactDraftDirty}
              onChange={usernames => { setFilters(prev => ({ ...prev, usernames })); setInheritedActive(false) }}
            />
            {report.id === 'access_remediation' && datasetId === 'remediation_recommendations' && (
              <fieldset className="min-w-0">
                <legend className="mb-1 text-sm font-semibold">Included handling</legend>
                <div className="report-columns-grid">
                  {REMEDIATION_GROUPS.map(g => (
                    <Checkbox key={g} checked={recommended.includes(g)} onChange={e => setRecommended(prev => e.target.checked ? [...prev, g] : prev.filter(x => x !== g))}>{g}</Checkbox>
                  ))}
                </div>
              </fieldset>
            )}
          </section>
        )}

        {/* Export Columns */}
        {showColumns && activeDataset.columns && (
          <section className="report-config-section" aria-label="Export columns">
            <h3>
              <span>Export columns ({columns.length} selected)</span>
              <span className="ui-actions">
                <Button size="compact" variant="ghost" onClick={() => setColumns(activeDataset.columns!.map(c => c.key))}>
                  <CheckSquare size={14} aria-hidden="true" />Select all
                </Button>
                <Button size="compact" variant="ghost" onClick={() => setColumns(activeDataset.columns!.filter(c => c.required).map(c => c.key))}>
                  <Square size={14} aria-hidden="true" />Clear optional
                </Button>
              </span>
            </h3>
            <div className="report-columns-grid">
              {activeDataset.columns.map(col => (
                <Checkbox
                  key={col.key}
                  checked={columns.includes(col.key)}
                  disabled={col.required}
                  onChange={() => setColumns(prev => prev.includes(col.key) ? prev.filter(k => k !== col.key) : activeDataset.columns!.map(c => c.key).filter(k => k === col.key || prev.includes(k)))}
                >
                  {reportColumnLabel(col.key, col.label)}{col.required ? ' (required)' : ''}
                </Checkbox>
              ))}
            </div>
          </section>
        )}

        {/* Document Options (PDF / DOCX) */}
        {showDocumentOptions && (
          <section className="report-config-section" aria-label="Document options">
            <h3>Document options</h3>
            {report.id === 'formal_access_review' ? (
              <div className="grid gap-3">
                <div className="report-formal-group">
                  <h4>Document identity</h4>
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    <FormField label="Report title"><Input value={docTitle} maxLength={160} onChange={e => setDocTitle(e.target.value)} /></FormField>
                    <FormField label="Prepared by"><Input value={preparedBy} maxLength={120} onChange={e => setPreparedBy(e.target.value)} /></FormField>
                    <FormField label="Document version"><Input value={docVersion} maxLength={80} onChange={e => setDocVersion(e.target.value)} /></FormField>
                    <NorwegianDateInput label="Report date" value={reportDate} onChange={setReportDate} />
                  </div>
                </div>
                <div className="report-formal-group">
                  <h4>Review and approval</h4>
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    <FormField label="Report status">
                      <Select value={formalStatus} onChange={e => setFormalStatus(e.target.value)}>
                        <option value="Draft">Draft</option>
                        <option value="Reviewed">Reviewed</option>
                        {isPeriodFrozen && <option value="Approved">Approved</option>}
                        {isPeriodFrozen && <option value="Externally signed">Externally signed</option>}
                      </Select>
                    </FormField>
                    <FormField label="Report reviewer"><Input value={reviewer} maxLength={120} onChange={e => setReviewer(e.target.value)} /></FormField>
                    <FormField label="Reviewer role"><Input value={reviewerRole} maxLength={120} onChange={e => setReviewerRole(e.target.value)} /></FormField>
                    <FormField label="Report approver"><Input value={approver} maxLength={120} onChange={e => setApprover(e.target.value)} /></FormField>
                    <FormField label="Approver role"><Input value={approverRole} maxLength={120} onChange={e => setApproverRole(e.target.value)} /></FormField>
                    <FormField label="Previous approved period">
                      <Select value={previousPeriod} onChange={e => setPreviousPeriod(e.target.value)}>
                        <option value="">No comparison</option>
                        {periods.filter(p => FROZEN.includes(p.state) && p.id !== context).map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                      </Select>
                    </FormField>
                  </div>
                </div>
                <div className="report-formal-group">
                  <h4>Management comments</h4>
                  <FormField label="Management comments">
                    <textarea className="ui-control min-h-20" value={comments} maxLength={12000} onChange={e => setComments(e.target.value)} />
                  </FormField>
                </div>
                <div className="report-formal-group">
                  <h4>Included sections &amp; appendices</h4>
                  <details>
                    <summary>Included report sections ({formalSections.length} of {Object.keys(FORMAL_SECTIONS).length})</summary>
                    <div className="report-columns-grid py-2">
                      {Object.entries(FORMAL_SECTIONS).map(([k, lbl]) => (
                        <Checkbox key={k} checked={formalSections.includes(k)} onChange={e => setFormalSections(prev => e.target.checked ? [...prev, k] : prev.filter(x => x !== k))}>{lbl}</Checkbox>
                      ))}
                    </div>
                  </details>
                  <Checkbox checked={includeAppendices} onChange={e => setIncludeAppendices(e.target.checked)}>Include detailed appendices</Checkbox>
                </div>
              </div>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <FormField label="Report title"><Input value={docTitle} maxLength={160} onChange={e => setDocTitle(e.target.value)} /></FormField>
                <FormField label="Prepared by"><Input value={preparedBy} maxLength={120} onChange={e => setPreparedBy(e.target.value)} /></FormField>
                <FormField label="Document version"><Input value={docVersion} maxLength={80} onChange={e => setDocVersion(e.target.value)} /></FormField>
                <NorwegianDateInput label="Report date" value={reportDate} onChange={setReportDate} />
              </div>
            )}
          </section>
        )}

        {missingRequirements.length > 0 && (
          <p className="ui-description" role="status">Required before generating: {missingRequirements.join(', ')}.</p>
        )}
        {error && <p role="alert" className="text-sm text-[var(--error)]">{error}</p>}

        {/* Optional Preview Panel */}
        {preview && (
          <section className="report-config-section" aria-label="Report preview">
            <h3>
              <span>Preview</span>
              <StatusBadge tone="neutral">{preview.total_rows.toLocaleString()} {preview.total_rows === 1 ? 'row' : 'rows'}</StatusBadge>
            </h3>
            {preview.scope_note && <p className="ui-description" role="status">{preview.scope_note}</p>}
            {preview.model_checksum && (
              <p className="text-xs text-[var(--muted)]">
                {preview.snapshot_checksum ? `Snapshot ${preview.snapshot_checksum.slice(0, 12)} · ` : ''}Model {preview.model_checksum.slice(0, 12)}
              </p>
            )}
            {preview.summary && (
              <dl className="grid gap-2 sm:grid-cols-3 lg:grid-cols-4">
                {Object.entries(preview.summary)
                  .filter(([k]) => !(k === 'user_risk_findings' && 'total_risk_findings' in preview.summary!))
                  .map(([k, v]) => {
                    const labels: Record<string, string> = {
                      configured_enabled_risks: 'Configured enabled risks',
                      configured_total_risks: 'Configured total risks',
                      total_risk_findings: 'Total Risk Findings',
                      total_activity_findings: 'Total Activity Findings',
                      distinct_affected_users: 'Distinct affected users',
                      distinct_detected_risks: 'Distinct detected risks',
                      distinct_detected_activities: 'Distinct detected activities',
                      users_with_multiple_risks: 'Users with 2+ risks',
                      users_with_conflicts: 'Users with conflicts',
                      distinct_users: 'Distinct users',
                      distinct_risks: 'Distinct risks',
                      distinct_activities: 'Distinct activities',
                      removal_recommended: 'Removal recommended',
                      open_remediation_actions: 'Open remediation actions',
                      overdue_remediation_actions: 'Overdue remediation actions',
                      verified_removals: 'Verified removals',
                      eligible_role_removals: 'Eligible role removals',
                      remediation_rows: 'Remediation rows',
                    }
                    return (
                      <div key={k} className="rounded-control border border-[var(--border)] bg-[var(--surface2)] px-3 py-2">
                        <dt className="text-xs text-[var(--muted)]">{labels[k] ?? k.replace(/_/g, ' ')}</dt>
                        <dd className="text-base font-semibold">{v.toLocaleString()}</dd>
                      </div>
                    )
                  })}
              </dl>
            )}
            {preview.findings_comparison && (
              <dl className="grid gap-2 sm:grid-cols-3 lg:grid-cols-6" aria-label="Findings comparison against previous baseline">
                <div className="rounded-control border border-[var(--border)] bg-[var(--surface2)] px-3 py-2">
                  <dt className="text-xs text-[var(--muted)]">Previous findings</dt>
                  <dd className="text-base font-semibold">{preview.findings_comparison.previous_findings.toLocaleString()}</dd>
                </div>
                <div className="rounded-control border border-[var(--border)] bg-[var(--surface2)] px-3 py-2">
                  <dt className="text-xs text-[var(--muted)]">Current findings</dt>
                  <dd className="text-base font-semibold">{preview.findings_comparison.current_findings.toLocaleString()}</dd>
                </div>
                <div className="rounded-control border border-[var(--border)] bg-[var(--surface2)] px-3 py-2">
                  <dt className="text-xs text-[var(--muted)]">Newly detected</dt>
                  <dd className="text-base font-semibold">{preview.findings_comparison.newly_detected.toLocaleString()}</dd>
                </div>
                <div className="rounded-control border border-[var(--border)] bg-[var(--surface2)] px-3 py-2">
                  <dt className="text-xs text-[var(--muted)]">No longer detected</dt>
                  <dd className="text-base font-semibold">{preview.findings_comparison.no_longer_detected.toLocaleString()}</dd>
                </div>
                <div className="rounded-control border border-[var(--border)] bg-[var(--surface2)] px-3 py-2">
                  <dt className="text-xs text-[var(--muted)]">Net reduction</dt>
                  <dd className="text-base font-semibold">{preview.findings_comparison.net_reduction.toLocaleString()}</dd>
                </div>
                <div className="rounded-control border border-[var(--border)] bg-[var(--surface2)] px-3 py-2">
                  <dt className="text-xs text-[var(--muted)]">Reduction %</dt>
                  <dd className="text-base font-semibold">
                    {preview.findings_comparison.reduction_pct !== null
                      ? `${preview.findings_comparison.reduction_pct.toFixed(1)}%`
                      : 'N/A'}
                  </dd>
                </div>
              </dl>
            )}
            {preview.sections && preview.sections.length > 0 && (
              <ul className="grid gap-1 text-sm">
                {preview.sections.map(s => <li key={s.key}><strong>{s.title}</strong> — {s.rows} table rows</li>)}
              </ul>
            )}
            {preview.columns && preview.rows && preview.rows.length > 0 && (
              <DataTable caption={`${report.title} preview`} regionLabel={`${report.title} preview`} density="compact">
                <thead><tr>{preview.columns.map(c => <th key={c.key}>{reportColumnLabel(c.key, c.label)}</th>)}</tr></thead>
                <tbody>{preview.rows.map((row, idx) => <tr key={idx}>{row.map((cell, ci) => <td key={ci}>{cell}</td>)}</tr>)}</tbody>
              </DataTable>
            )}
            {preview.columns && preview.rows && preview.rows.length === 0 && (
              <p className="ui-description">No rows match the current report filters.</p>
            )}
          </section>
        )}
      </div>
    </Dialog>
  )
}

/**
 * Dedicated full-width collapsible Exact usernames section for report configuration (RPT-03).
 * Never placed inside a 3-column filter grid; guards against accidental export with unapplied input.
 */
function ReportExactUsernames({
  values,
  max = 100,
  onChange,
  onDirtyChange,
}: {
  values: string[]
  max?: number
  onChange: (values: string[]) => void
  onDirtyChange: (dirty: boolean) => void
}) {
  const contentId = useId()
  const [open, setOpen] = useState(values.length > 0)
  const [draft, setDraft] = useState(() => values.join('\n'))
  const [error, setError] = useState('')
  const selectedKey = values.join('\n')

  useEffect(() => {
    setDraft(selectedKey)
    setError('')
    onDirtyChange(false)
    if (values.length > 0) setOpen(true)
  }, [selectedKey, values.length, onDirtyChange])

  const parsedDraft = useMemo(() => parseUsernameList(draft), [draft])
  const isDirty = parsedDraft.join('\n') !== selectedKey

  useEffect(() => {
    onDirtyChange(isDirty)
  }, [isDirty, onDirtyChange])

  const apply = () => {
    if (parsedDraft.length > max) {
      setError(`Select at most ${max} exact usernames.`)
      return
    }
    setError('')
    onChange(parsedDraft)
  }

  const clear = () => {
    setDraft('')
    setError('')
    onChange([])
  }

  return (
    <div className="report-exact-usernames" data-exact-usernames-report>
      <div className="report-exact-head">
        <button
          type="button"
          className="report-exact-toggle"
          aria-expanded={open}
          aria-controls={contentId}
          onClick={() => setOpen(v => !v)}
        >
          <DisclosureChevron open={open} />
          <span>Exact usernames</span>
          {values.length > 0 && (
            <StatusBadge tone="info">{values.length} applied</StatusBadge>
          )}
          {isDirty && (
            <StatusBadge tone="warning">Unapplied changes</StatusBadge>
          )}
        </button>
        <InfoTip label="About exact usernames">
          <p>Paste exact SAP account names separated by new lines, commas, semicolons or whitespace (up to {max}). Matching is exact and separate from general search.</p>
        </InfoTip>
      </div>
      {open && (
        <div id={contentId} className="report-exact-body">
          <textarea
            className="ui-control min-h-20"
            aria-label="Exact usernames"
            placeholder="Paste exact SAP usernames (one per line, or separated by commas or semicolons)"
            value={draft}
            maxLength={50000}
            onChange={event => { setDraft(event.target.value); setError('') }}
          />
          <div className="ui-actions">
            <Button size="compact" variant={isDirty ? 'primary' : 'secondary'} onClick={apply}>
              <Check size={14} aria-hidden="true" />
              Apply exact usernames
            </Button>
            <Button size="compact" variant="ghost" disabled={!draft && !values.length} onClick={clear}>
              <Eraser size={14} aria-hidden="true" />
              Clear exact usernames
            </Button>
            {values.length > 0 && !isDirty && (
              <span role="status" className="ui-description">{values.length} exact {values.length === 1 ? 'username' : 'usernames'} applied</span>
            )}
          </div>
          {isDirty && (
            <p role="status" className="text-xs text-[var(--warning)]">
              You have unapplied exact usernames. Apply them to include in the report, or clear to discard.
            </p>
          )}
          {error && <p role="alert" className="text-xs text-[var(--error)]">{error}</p>}
        </div>
      )}
    </div>
  )
}
