import { SourceEssentials, SourceTechnicalFacts, SourceDetailsDialog, type SourceEvidence } from './SourceStatus'
import { SourceBadge } from '@/components/Shared/SourceBadge'
import { EnabledBadge } from '@/components/Shared/StatusBadges'
import { StatusBadge } from '@/components/Shared/Presentation'
import { StatusCard } from '@/components/Shared/InvestigationPatterns'
import { RefreshHistory, type CoordinatedSapRefresh } from '@/components/Shared/RefreshReport'
import { Button } from '@/components/Shared/Button'
import { DirectoryDiagnostics } from './EmployeeDirectory'
import { formatTimestamp } from '@/lib/dateFormat'
import { useId, useState, type ReactNode } from 'react'
import { ContentTabs } from '@/components/Shared/Navigation'
import { DisclosureChevron } from '@/components/Shared/DisclosureChevron'
import { useQuery } from '@tanstack/react-query'
import { Activity, BookUser, Database, Download, FileText, FolderOpen, Library, RotateCcw, ShieldCheck, Tag, Terminal, UsersRound, Eye } from 'lucide-react'
import { apiRequest } from '@/api/client'
import type { CSVSource } from '@/api/sources'
const SOURCE_ICONS: Record<string, React.ReactNode> = {
  roles: <Library size={18} aria-hidden="true"/>,
  role_suffixes: <Tag size={18} aria-hidden="true"/>,
  role_tcodes: <Terminal size={18} aria-hidden="true"/>,
  users: <UsersRound size={18} aria-hidden="true"/>,
  employees: <BookUser size={18} aria-hidden="true"/>,
  sod: <ShieldCheck size={18} aria-hidden="true"/>,
}
interface DataSource {
  last_checked?: string|null
  mode?: string
  snapshot_available?: boolean
  dependency?: string
  enabled?: boolean
  id: string
  name: string
  configured: boolean
  loaded: boolean
  configured_path?: string
  loaded_path?: string
  attempted_path?: string
  availability: string
  records: number
  assignments: number
  last_successful_load: string | null
  error: string | null
  loading: boolean
}
interface Snapshot {
  deployment_mode?: string
  last_successful_refresh?: string | null
  sources: DataSource[]
  version: string
  configuration_schema: number
  configuration_revision: number
  backend_status: string
  data_source: string
  application_directory: string
  cached_roles: number
  last_successful_load: string | null
  last_failed_load?: string | null
  storage_available?: boolean
  platform: string
  coordinated_refresh?: CoordinatedSapRefresh
}
const availabilityLabel = (value: string) =>
  (
    ({
      running: 'Running',
      loading: 'Loading',
      available_at_last_load:
        'Available at last successful load; current access not checked',
      not_checked: 'Not checked',
      missing: 'File missing on last attempt',
      access_denied: 'Access denied on last attempt',
      invalid: 'Validation failed on last attempt',
      validation: 'Validation failed on last attempt',
      headers: 'Header validation failed on last attempt',
      encoding: 'Encoding validation failed on last attempt',
      source_in_use: 'File in use on last attempt',
      source_changed: 'File changed during read on last attempt',
      timestamp_skew: 'Held due to timestamp skew',
      coordinated_hold: 'Held by coordinated SAP refresh',
      snapshot: 'Durable snapshot unavailable',
      failed: 'Read failed on last attempt',
    }) as Record<string, string>
  )[value] || value.replace(/_/g, ' ')
export function Diagnostics({
  onEmployeeSettings,
  onEmployeeFeatures,
  onSource,
  recovery,
}: {
  /** Configuration export, import and reset, owned by Settings (it holds the saved configuration). */
  recovery?: ReactNode
  onSource?: (source: CSVSource) => void
  onEmployeeFeatures?: () => void
  onEmployeeSettings?: () => void
}) {
  const query = useQuery({
    queryKey: ['diagnostics'],
    queryFn: () => apiRequest<Snapshot>('/api/diagnostics'),
    refetchInterval: 5000,
  })
  const [detail,setDetail]=useState<DataSource|null>(null)
  // Kept here, above the tab panels: switching tabs never drops the action feedback, the open source dialog or the selected tab.
  const [tab,setTab]=useState('sources')
  const [feedback, setFeedback] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  const [busy, setBusy] = useState(false)
  const act = async (action: () => Promise<void>) => {
    setBusy(true)
    setFeedback(null)
    setFailed(false)
    try {
      await action()
    } catch {
      setFailed(true)
      setFeedback(
        'The action could not be completed. Check access to your application directory.',
      )
    } finally {
      setBusy(false)
    }
  }
  const exportReport = () =>
    act(async () => {
      const report = await apiRequest('/api/diagnostics/export')
      const url = URL.createObjectURL(
        new Blob([JSON.stringify(report, null, 2)], {
          type: 'application/json',
        }),
      )
      const link = document.createElement('a')
      link.href = url
      link.download = 'AuthLens-diagnostics.json'
      link.click()
      URL.revokeObjectURL(url)
      setFeedback(
        'Diagnostics exported without source paths, organization details or file contents.',
      )
    })
  return (
    <div className="space-y-5">
      <section className="settings-card space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="settings-subheading">
            <Activity size={18} aria-hidden="true" /> Application status
          </h2>
          <span className="text-xs">{query.data?.deployment_mode||'desktop'} · {query.data?.platform||'Checking platform'}</span>
          <Button
            size="compact"
            onClick={() => void query.refetch()}
          >
            <RotateCcw size={15} aria-hidden="true"/>Check again
          </Button>
        </div>
        <div className="diagnostic-health-grid"><StatusCard label="Source health" value={query.isError?'Unavailable':!query.data?'Checking…':query.data.sources.some(source=>source.enabled!==false&&source.error)?'Warnings':query.data.sources.some(source=>source.enabled!==false&&source.loaded)?'Ready':'Not configured'} tone={query.isError?'error':query.data?.sources.some(source=>source.enabled!==false&&source.error)?'warning':query.data?.sources.some(source=>source.enabled!==false&&source.loaded)?'success':'neutral'}/><StatusCard label="Local service" value={query.isError?'Unavailable':query.data?.backend_status?availabilityLabel(query.data.backend_status):'Checking…'} tone={query.isError?'error':query.data?.backend_status==='loading'?'info':query.data?'success':'neutral'}/><StatusCard label="Last successful refresh" value={formatTimestamp(query.data?.last_successful_refresh,'No successful refresh yet')}/><StatusCard label="Application storage" value={query.data?.storage_available?'Available':'Not created'} tone={query.data?.storage_available?'success':'neutral'}/></div>
        <p className="ui-description">Imports activate validated datasets; Global Refresh checks Dynamic SAP sources as a coordinated batch and refreshes Active Directory independently. Static sources retain their snapshots.</p>
        {query.data?.coordinated_refresh && (() => {
          const coord = query.data.coordinated_refresh
          const coordTone = coord.status === 'failed' ? 'error'
            : coord.status === 'held' || coord.skew_status === 'warning' || coord.skew_status === 'blocked' ? 'warning'
            : coord.status === 'activated' || coord.status === 'unchanged' ? 'success'
            : 'neutral'
          const coordLabel = coord.status === 'activated' ? 'Activated atomically'
            : coord.status === 'unchanged' ? 'Up to date'
            : coord.status === 'held' ? 'Held — previous dataset retained'
            : coord.status === 'failed' ? 'Failed — previous dataset retained'
            : coord.status === 'unverified_individual_change' ? 'Individual SAP source change'
            : 'Not run yet'
          const consistencyLabel = coord.generation_consistency === 'inferred_within_window' ? 'Inferred within skew window'
            : coord.generation_consistency === 'warning_timestamp_skew' ? 'Timestamp skew warning'
            : coord.generation_consistency === 'mixed_static_dynamic' ? 'Mixed Static & Dynamic'
            : coord.generation_consistency === 'held_previous_retained' ? 'Held — previous active retained'
            : 'Unknown (unverified)'
          const skewText = coord.timestamp_skew_seconds != null ? `${Math.round(coord.timestamp_skew_seconds)}s (${coord.skew_status || 'ok'})` : 'Not applicable'
          return (
            <div className="rounded-lg border border-[var(--border)] bg-[var(--surface2)] p-3 space-y-2" aria-label="Coordinated SAP refresh status">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <strong className="text-sm">Coordinated SAP refresh</strong>
                <StatusBadge tone={coordTone}>{coordLabel}</StatusBadge>
              </div>
              <dl className="settings-status-list">
                <dt>Last successful coordinated SAP refresh</dt>
                <dd>{formatTimestamp(coord.last_successful_at, 'Not run yet')}</dd>
                <dt>Extraction-generation consistency</dt>
                <dd>{consistencyLabel}</dd>
                <dt>Dynamic SAP timestamp skew</dt>
                <dd>{skewText}</dd>
                <dt>Employee Directory (AD, independent)</dt>
                <dd>{coord.employees_independent?.status ? `${coord.employees_independent.status} (${coord.employees_independent.mode || 'static'})` : 'Independent'}</dd>
              </dl>
              {coord.skew_message && <p role="status" className="text-xs text-[var(--warning)]">{coord.skew_message}</p>}
              {coord.limitation_note && <p className="text-xs text-[var(--muted)]">{coord.limitation_note}</p>}
            </div>
          )
        })()}

        <details className="settings-advanced">
          <summary>Health details and refresh history</summary>
          {query.data && (
            <dl className="settings-status-list">
              <dt>Application version</dt>
              <dd>{query.data.version}</dd>
              <dt>Application storage</dt>
              <dd>
                {query.data.storage_available
                  ? 'Directory present'
                  : 'Created on first save'}
              </dd>
              <dt>Last failed refresh</dt>
              <dd>
                {formatTimestamp(
                  query.data.last_failed_load,
                  'No failed refresh in this session',
                )}
              </dd>
              <dt>Last dataset activation</dt>
              <dd>
                {query.data.last_successful_load
                  ? formatTimestamp(query.data.last_successful_load)
                  : 'No successful load yet'}
              </dd>
            </dl>
          )}
        </details>
      </section>
      {detail&&<SourceDetailsDialog source={detail} onClose={()=>setDetail(null)}>{detail.id==='employees'&&<DirectoryDiagnostics onConfigure={()=>{setDetail(null);onEmployeeSettings?.()}} onFeatureSettings={()=>{setDetail(null);onEmployeeFeatures?.()}}/>}</SourceDetailsDialog>}
      <ContentTabs label="Health and diagnostics sections" value={tab} onChange={setTab} items={[{value:'sources',label:'Source Health',icon:<Database size={16} aria-hidden="true"/>},{value:'storage',label:'Storage & Logs',icon:<FolderOpen size={16} aria-hidden="true"/>},...(recovery?[{value:'recovery',label:'Configuration Recovery',icon:<RotateCcw size={16} aria-hidden="true"/>}]:[])]}>
      {tab==='sources'&&<div className="space-y-5">
      <section className="space-y-3" aria-label="Data source health">
        <h2 className="settings-subheading">Data source health</h2>
        <div className="diagnostic-source-grid">
          {(query.data?.sources ?? []).map((source) => (
            <SourceHealthCard key={source.id} source={source} onDetail={() => setDetail(source)} onSource={onSource} />
          ))}
        </div>
      </section>
      <RefreshHistory />
      </div>}
      {tab==='storage'&&<div className="space-y-5">
      <section className="settings-card space-y-3">
        <h2 className="settings-subheading">Data & storage</h2>
        <details className="settings-advanced">
          <summary>Source locations and storage details</summary>
          <p className="text-xs text-[var(--muted)]">
            These locations are shown only in this application and excluded from
            diagnostic exports.
          </p>
          <dl className="settings-status-list">
            <dt>Local application data</dt>
            <dd>{query.data?.application_directory || 'Checking…'}</dd>
          </dl>
        </details>
      </section>
      <section className="settings-card space-y-3">
        <h2 className="settings-subheading">Troubleshooting</h2>
        <p className="text-sm text-[var(--text2)]">
          Export a redacted status report to share with support. Server and
          Desktop logs are in the data directory.
        </p>
        <div className="ui-actions">
          <Button
            disabled={busy}
            onClick={() => void exportReport()}
          >
            <Download size={16} aria-hidden="true" /> Export diagnostics
          </Button>
        </div>
        <p className="text-xs text-[var(--muted)]">
          Diagnostic exports contain versions, status and counts. They exclude
          CSV paths and contents, organization identity, rules, logs and session
          credentials.
        </p>
        {feedback && (
          <p role={failed ? 'alert' : 'status'} className="text-sm">
            {feedback}
          </p>
        )}
        <details className="settings-advanced">
          <summary>Technical details</summary>
          <dl className="settings-status-list">
            <dt>Configuration schema</dt>
            <dd>{query.data?.configuration_schema ?? 'Checking…'}</dd>
            <dt>Configuration revision</dt>
            <dd>{query.data?.configuration_revision ?? 'Checking…'}</dd>
            <dt>Platform</dt>
            <dd>{query.data?.platform ?? 'Checking…'}</dd>
          </dl>
        </details>
      </section>
      </div>}
      {tab==='recovery'&&recovery&&<div className="space-y-4">{recovery}</div>}
      </ContentTabs>
    </div>
  )
}

/** One source card (BUG-07): full-width title, dedicated status row (Enabled + Loaded together), aligned essentials and actions. */
function SourceHealthCard({ source, onDetail, onSource }: { source: SourceEvidence; onDetail: () => void; onSource?: (source: CSVSource) => void }) {
  const [open, setOpen] = useState(false), id = useId()
  return (
    <section className="settings-card source-health-card" aria-label={source.name}>
      <header className="source-health-header">
        <h3 className="font-semibold">{SOURCE_ICONS[source.id] || <FileText size={18} aria-hidden="true"/>}{source.name}</h3>
        <div className="source-health-statuses">
          {source.enabled !== undefined && <EnabledBadge enabled={!!source.enabled} />}
          {source.enabled === false
            ? <StatusBadge tone="neutral">{source.loaded ? 'Retained data' : 'Not loaded'}</StatusBadge>
            : <SourceBadge loaded={source.loaded} loading={source.loading} error={source.error} />}
        </div>
      </header>
      <SourceEssentials source={source} hideStatus />
      <div className="source-health-actions">
        <Button aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}><DisclosureChevron open={open} />Technical details</Button>
        <Button onClick={() => onSource?.(source.id as CSVSource)}><Eye size={16} aria-hidden="true"/>Review source</Button>
      </div>
      {open && <div id={id} className="source-health-technical space-y-2">
        <SourceTechnicalFacts source={source}/>
        <Button onClick={onDetail}><FileText size={16} aria-hidden="true"/>Locations and diagnostics</Button>
      </div>}
    </section>
  )
}
