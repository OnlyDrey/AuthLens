import { UserManagement } from './UserManagement'
import { useAuthentication } from '@/components/Auth/Authentication'
import { notifySessionPolicyUpdated } from '@/components/Auth/SessionTimeout'
import type { ReactNode } from 'react'
import { Dialog } from '@/components/Shared/Dialog'
import { Button } from '@/components/Shared/Button'
import { BackupRestore } from './BackupRestore'
import { useApplicationData } from '@/state/ApplicationData'
import { ScheduledRefresh } from './ScheduledRefresh'
import { FormField, controlClass } from '@/components/Shared/Controls'
import { ContentTabList } from '@/components/Shared/Navigation'
import { DataHealth } from './DataHealth'
import { About } from './About'
import { Notification } from '@/components/Shared/Notification'
import { hasExplicitInitialRoute, useHistoryValue, useViewHistory } from '@/hooks/useViewHistory'
import {
  normalizeSettingsTab,
  resolveSettingsRoute,
  type SettingsDestination,
  type UsersSecurityTab,
} from '@/lib/settingsNavigation'
import { DirectoryDiagnostics, DirectorySnapshotRecovery, EmployeeBrowser, FeatureSettings } from './EmployeeDirectory'
import { SodRiskSettings } from './SodRiskSettings'
import { FunctionalGroupSettings } from './FunctionalGroupSettings'
import { ImportChecksSettings } from './ImportChecksSettings'
import { SourceManager } from './SourceManager'
import { ApprovedFoldersAdmin } from './ApprovedFoldersAdmin'
import { SodImportEditor } from './SodImportEditor'
import { rebaseSourceDraft, type CSVSource, type SourceActivation } from '@/api/sources'
import { settingsEqual } from '@/lib/sourceDraft'
import { MappingField, ImportPreview } from './ImportControls'
import { RefreshHistory } from '@/components/Shared/RefreshReport'
import { ImportSection } from './ImportSection'
import { SettingsSelect } from './Controls'
import { isHex } from '@/lib/theme'
import { useEffect, useRef, useState, lazy, Suspense } from 'react'
import {
  ArrowLeft,
  Menu,
  Save,
  RotateCcw,
  Image,
  Building2,
  Database,
  LibraryBig,
  UsersRound,
  Layers,
  Palette,
  Activity,
  CheckCircle,
  X,
  BookUser,
  ShieldCheck,
  Info,
  Clock,
  Archive,
  FolderCheck,
  Server,
  SlidersHorizontal,
  Tag,
  Terminal,
  type LucideIcon,
} from 'lucide-react'
import { ModuleEditor } from './ModuleEditor'
import { UserSourceEditor, PresetActions } from './ImportPresets'
import { ThemeEditor } from './ThemeEditor'
import { paletteErrors, defaultThemeColors } from '@/lib/theme'
import { Diagnostics } from './Diagnostics'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { apiRequest } from '@/api/client'
import {
  fetchConfiguration,
  fetchRegistry,
  saveConfiguration,
  detectHeaders,
  previewImport,
  type Configuration,
  type ConfigurationResponse,
  type ImportReport,
  type ImportProfile,
} from '@/api/configuration'
import { ReportBranding } from './ReportBranding'
import { DISCARD_PROMPT, setSettingsDirty } from '@/lib/settingsGuard'

const ComponentLibrary = lazy(() => import('./ComponentLibrary').then((module) => ({ default: module.ComponentLibrary })))

interface DestinationMeta {
  id: SettingsDestination
  label: string
  description: string
  icon: LucideIcon
}

const DESTINATION_META: Record<SettingsDestination, DestinationMeta> = {
  organization: {
    id: 'organization',
    label: 'Organization',
    description: 'Organization identity, footer metadata and SAP system details.',
    icon: Building2,
  },
  appearance: {
    id: 'appearance',
    label: 'Appearance & Branding',
    description: 'Personalize application appearance, header logo and report branding.',
    icon: Palette,
  },
  'data-integrations': {
    id: 'data-integrations',
    label: 'Data & Integrations',
    description: 'Connect SAP exports, customize SAP modules and schedule background refreshes.',
    icon: Database,
  },
  'users-security': {
    id: 'users-security',
    label: 'Users & Security',
    description: 'Manage application accounts, session inactivity timeout and security audit logs.',
    icon: UsersRound,
  },
  'access-governance': {
    id: 'access-governance',
    label: 'Access Governance',
    description: 'Configure Functional Groups and local SoD risk rules and guidance.',
    icon: ShieldCheck,
  },
  'system-maintenance': {
    id: 'system-maintenance',
    label: 'System & Maintenance',
    description: 'Backups, service health diagnostics, configuration recovery and optional features.',
    icon: SlidersHorizontal,
  },
  about: {
    id: 'about',
    label: 'About AuthLens',
    description: 'Version, build and runtime information.',
    icon: Info,
  },
  'component-library': {
    id: 'component-library',
    label: 'Component Library',
    description: 'Developer reference for shared UI components using isolated synthetic previews.',
    icon: Layers,
  },
}

/**
 * RC-UX-09: Consolidated Settings sidebar — 6 primary destinations under 3 category headings plus About AuthLens in the footer.
 * Users & Security is shown only for administrators of a sign-in server. Component Library is intentionally omitted from the
 * ordinary sidebar and remains reachable directly at `#/settings/component-library` for authorized administrators/developers.
 */
const NAVIGATION_GROUPS: { label: string; destinations: SettingsDestination[] }[] = [
  { label: 'General', destinations: ['organization', 'appearance'] },
  { label: 'Data & Governance', destinations: ['data-integrations', 'users-security', 'access-governance'] },
  { label: 'System', destinations: ['system-maintenance'] },
]
const FOOTER_DESTINATION: SettingsDestination = 'about'

const fieldLabels: Record<string, string> = {
  FUNCTION_KEY: 'SAP module or area',
  ROLE_BASE: 'Composite role base (required)',
  ROLE_TEXT: 'Composite role description',
  CHILD_BASE: 'Child role base',
  CHILD_TEXT: 'Child role description',
  PARENT_ROLE: 'Parent role',
  EFFECTIVE_ROLE: 'Effective role',
}
const fields = [
  'FUNCTION_KEY',
  'ROLE_BASE',
  'ROLE_TEXT',
  'CHILD_BASE',
  'CHILD_TEXT',
  'PARENT_ROLE',
  'EFFECTIVE_ROLE',
]
const inputClass = controlClass
const buttonClass = 'ui-button ui-button-secondary ui-button-default'
const Field = FormField

export function SettingsView({
  applicationFooter,
  open,
  dataSourceRequest = 0,
  onClose,
  onDataChanged,
  onSaved,
}: {
  applicationFooter?: ReactNode
  open: boolean
  dataSourceRequest?: number
  onOpen?: () => void
  onClose: () => void
  onDataChanged: () => void
  onSaved: () => void
}) {
  const auth = useAuthentication()
  const showUsersSecurity = Boolean(auth.session && auth.canAdmin)
  const visibleDestination = (id: SettingsDestination) => id !== 'users-security' || showUsersSecurity
  const groups = NAVIGATION_GROUPS.map((group) => ({
    ...group,
    destinations: group.destinations.filter(visibleDestination),
  })).filter((group) => group.destinations.length > 0)
  const navigationOrder: SettingsDestination[] = [...groups.flatMap((group) => group.destinations), FOOTER_DESTINATION]

  const applicationData = useApplicationData()
  const { view, change: changeView } = useViewHistory()
  const [settingsTarget] = useHistoryValue('settingsTarget')

  const rawDestination: SettingsDestination = view.settingsSection || 'organization'
  const destination: SettingsDestination = rawDestination === 'users-security' && !showUsersSecurity ? 'organization' : rawDestination
  const activeTab = normalizeSettingsTab(destination, view.settingsTab)

  const navigateSettings = (nextDestination: SettingsDestination, nextTab?: string, nextImportSource?: CSVSource) => {
    const resolvedDest = nextDestination === 'users-security' && !showUsersSecurity ? 'organization' : nextDestination
    const resolvedTab = normalizeSettingsTab(resolvedDest, nextTab)
    if (nextImportSource) setImportSource(nextImportSource)
    changeView({ settings: true, settingsSection: resolvedDest, settingsTab: resolvedTab, settingsTarget: undefined }, true)
    setError(null)
    setMessage(null)
  }

  const [importSource, setImportSource] = useState<CSVSource | 'approved-folders'>('roles')
  const runtimeCapabilities = useQuery({
    queryKey: ['runtime-capabilities'],
    queryFn: () => apiRequest<{ deployment_mode: string; browser_upload: boolean }>('/api/runtime'),
    staleTime: Infinity,
  })
  const isServerHost = runtimeCapabilities.data?.deployment_mode === 'server'
  const canManageFolders = isServerHost && (auth.canAdmin || !auth.session)
  const [advancedSource, setAdvancedSource] = useState(false)
  const [candidatePaths, setCandidatePaths] = useState<Partial<Record<CSVSource, string>>>({})
  const scrollPane = useRef<HTMLDivElement>(null)
  useEffect(() => {
    scrollPane.current?.scrollTo({ top: 0 })
  }, [destination, activeTab, open])

  const [draft, setDraft] = useState<Configuration | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (open && settingsTarget) {
      const resolved = resolveSettingsRoute(settingsTarget, undefined, false)
      const dest = resolved.destination === 'users-security' && !showUsersSecurity ? 'organization' : resolved.destination
      if (resolved.importSource) setImportSource(resolved.importSource)
      changeView({ settings: true, settingsSection: dest, settingsTab: resolved.tab, settingsTarget: undefined }, true)
    }
  }, [open, settingsTarget, showUsersSecurity])

  const [message, setMessage] = useState<string | null>(null)
  const [columns, setColumns] = useState<string[]>([])
  const [inspectionMessage, setInspectionMessage] = useState('')
  const [inspecting, setInspecting] = useState(false)
  const [inspectionRetry, setInspectionRetry] = useState(0)
  const draftRef = useRef(draft)
  draftRef.current = draft
  const [importResult, setImportResult] = useState<ImportReport | null>(null)
  const csvPathInput = useRef<HTMLInputElement>(null)
  const handledDataSourceRequest = useRef(0)
  const headingDataSourceRequest = useRef(0)
  const focusDataSource = useRef(false)

  useEffect(() => {
    if (open && dataSourceRequest > handledDataSourceRequest.current) {
      handledDataSourceRequest.current = dataSourceRequest
      focusDataSource.current = true
      navigateSettings('data-integrations', 'data-sources', 'roles')
    }
  }, [open, dataSourceRequest])

  useEffect(() => {
    if (open && destination === 'data-integrations' && activeTab === 'data-sources' && draft && focusDataSource.current) {
      csvPathInput.current?.focus({ preventScroll: true })
      csvPathInput.current?.scrollIntoView({ block: 'nearest' })
      focusDataSource.current = false
    }
  }, [open, destination, activeTab, draft])

  const [moduleSearch, setModuleSearch] = useState('')
  const [logoPath, setLogoPath] = useState('')
  const [logoPreview, setLogoPreview] = useState<string | null>(null)
  const [dismissedNotice, setDismissedNotice] = useState<string | null>(() => {
    try {
      return sessionStorage.getItem('sap-lens-dismissed-notice')
    } catch {
      return null
    }
  })
  const [includePrivate, setIncludePrivate] = useState(false)
  const autoOpened = useRef(false)
  const qc = useQueryClient()
  const config = useQuery({
    queryKey: ['configuration'],
    queryFn: fetchConfiguration,
    retry: false,
  })
  const registry = useQuery({
    queryKey: ['registry'],
    queryFn: fetchRegistry,
    staleTime: Infinity,
  })
  const logo = useQuery({
    queryKey: ['logo', config.data?.settings.logo_id],
    queryFn: () => apiRequest<{ data_url: string }>('/api/branding/logo'),
    enabled: Boolean(config.data?.settings.logo_id),
    retry: false,
    staleTime: Infinity,
  })

  useEffect(() => {
    if (config.data) {
      setDraft((previous) => previous || structuredClone(config.data.settings))
    }
    // RC-BUG-19: Wait for startup CSV loading to settle before evaluating first-run onboarding so a running refresh
    // is never misclassified as missing data. Only auto-open Settings on genuine first-run (no usable activated data)
    // or explicit invalid-configuration recovery, and never hijack an explicit route.
    if (!config.data || config.data.loading || autoOpened.current) return
    autoOpened.current = true
    const hasUsableData =
      typeof config.data.has_usable_data === 'boolean'
        ? config.data.has_usable_data
        : Boolean(
            config.data.settings.data_csv_path ||
              config.data.settings.user_csv_path ||
              (config.data.data_revision && /[1-9]/.test(config.data.data_revision.split('.').slice(1).join('.')))
          )
    const invalidNotice = Boolean(config.data.notice?.includes('invalid'))
    if (!open && !hasExplicitInitialRoute() && (!hasUsableData || invalidNotice)) {
      changeView(
        {
          settings: true,
          settingsSection: invalidNotice ? 'system-maintenance' : 'data-integrations',
          settingsTab: invalidNotice ? 'diagnostics' : 'data-sources',
          settingsTarget: undefined,
        },
        true
      )
    } else if (open && !settingsTarget && !view.settingsSection && (config.data.error || invalidNotice)) {
      changeView(
        {
          settings: true,
          settingsSection: invalidNotice ? 'system-maintenance' : 'data-integrations',
          settingsTab: invalidNotice ? 'diagnostics' : 'data-sources',
          settingsTarget: undefined,
        },
        true
      )
    }
  }, [config.data])

  const run = async (action: () => Promise<void>) => {
    setBusy(true)
    setError(null)
    setMessage(null)
    try {
      await action()
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : 'The operation failed. Your saved configuration is retained.'
      )
    } finally {
      setBusy(false)
    }
  }

  const accepted = async (result: ConfigurationResponse) => {
    const previous = qc.getQueryData<ConfigurationResponse>(['configuration'])?.settings
    const dataKeys = [
      'data_csv_path',
      'import_profiles',
      'active_import',
      'user_csv_path',
      'user_import_profiles',
      'active_user_import',
      'module_overrides',
    ] as const
    const dataChanged =
      !previous ||
      dataKeys.some((k) => JSON.stringify(previous[k]) !== JSON.stringify(result.settings[k]))
    await qc.cancelQueries({ queryKey: ['configuration'] })
    setDraft(structuredClone(result.settings))
    setImportResult(null)
    qc.setQueryData(['configuration'], result)
    await qc.invalidateQueries({
      predicate: (q) => q.queryKey[0] !== 'configuration',
    })
    if (JSON.stringify(previous?.session_inactivity) !== JSON.stringify(result.settings.session_inactivity)) {
      notifySessionPolicyUpdated()
    }
    if (dataChanged) onDataChanged()
  }

  const dirty = Boolean(draft && config.data && !settingsEqual(draft, config.data.settings))
  useEffect(() => {
    setSettingsDirty(dirty && open)
    return () => setSettingsDirty(false)
  }, [dirty, open])

  const show = (value: boolean) => {
    if (busy) return
    if (!value && dirty && !window.confirm(DISCARD_PROMPT)) return
    if (!value) {
      if (config.data) setDraft(structuredClone(config.data.settings))
      setError(null)
      setMessage(null)
      setLogoPreview(null)
      setImportResult(null)
      setColumns([])
      onClose()
    }
  }

  useEffect(() => {
    if (open) {
      if (dataSourceRequest > headingDataSourceRequest.current) {
        headingDataSourceRequest.current = dataSourceRequest
        return
      }
      document.getElementById('settings-heading')?.focus()
    }
  }, [open, dataSourceRequest])

  useEffect(() => {
    if (!open && config.data) setDraft(structuredClone(config.data.settings))
  }, [open, config.data?.settings.revision])

  useEffect(() => {
    if (!dirty || !open) return
    const protect = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', protect)
    return () => window.removeEventListener('beforeunload', protect)
  }, [dirty, open])

  const dismissNotice = () => {
    const notice = config.data?.notice
    if (notice) {
      try {
        sessionStorage.setItem('sap-lens-dismissed-notice', notice)
      } catch {
        /* optional session hint */
      }
      setDismissedNotice(notice)
    }
  }

  const update = <K extends keyof Configuration>(key: K, value: Configuration[K]) => {
    setDraft((prev) => (prev ? { ...prev, [key]: value } : prev))
  }

  const imports = draft?.import_profiles.find((p) => p.id === draft.active_import)
  const editImport = (patch: Partial<ImportProfile>) =>
    draft &&
    imports &&
    update(
      'import_profiles',
      draft.import_profiles.map((p) => (p.id === imports.id ? { ...p, ...patch } : p))
    )

  const roleInspectionPath = candidatePaths.roles ?? draft?.data_csv_path ?? ''
  const onRoleDataSourceTab = destination === 'data-integrations' && activeTab === 'data-sources' && importSource === 'roles'

  useEffect(() => {
    if (!advancedSource || !open || !onRoleDataSourceTab || !roleInspectionPath || !imports) {
      setInspecting(false)
      if (!draft?.data_csv_path) {
        setColumns([])
        setImportResult(null)
        setInspectionMessage('Select a CSV file to inspect its columns and preview the import.')
      }
      return
    }
    let cancelled = false
    const path = roleInspectionPath
    const profileId = imports.id
    setInspecting(true)
    // eslint-disable-next-line @typescript-eslint/no-misused-promises -- the whole body is wrapped in try/catch/finally
    const timer = window.setTimeout(async () => {
      try {
        const result = await detectHeaders(path, {
          ...imports,
          mapping: imports.mapping,
        })
        if (cancelled) return
        setColumns(result.detected_columns)
        const current = draftRef.current
        if (!current || current.active_import !== profileId) return
        const currentProfile = current.import_profiles.find((p) => p.id === profileId)!
        // Detection is observational: never discard deliberate mappings, even on a new file.
        const mapping = currentProfile.mapping
        const missing = Object.values(mapping).filter((source) => !result.detected_columns.includes(source))
        const mappingNotice = missing.length
          ? 'Some manual mappings reference missing columns. Review them before applying. '
          : ''
        setInspectionMessage(
          mappingNotice +
            (result.issues.length
              ? result.issues.join(' ')
              : 'Columns detected automatically. Optional preview does not replace active data.')
        )
        const preview = await previewImport(path, {
          ...currentProfile,
          mapping,
        })
        if (
          !cancelled &&
          JSON.stringify(draftRef.current?.import_profiles.find((p) => p.id === profileId)?.mapping) ===
            JSON.stringify(mapping)
        )
          setImportResult(preview)
      } catch (e) {
        if (!cancelled)
          setInspectionMessage((previous) =>
            (previous.startsWith('Some manual mappings')
              ? previous + ' '
              : Object.keys(imports.mapping).length
                ? 'Manual mappings retained; review the selected columns. '
                : '') +
            (e instanceof Error ? e.message : 'Could not inspect this file. Check its location and try again.')
          )
      } finally {
        if (!cancelled) setInspecting(false)
      }
    }, 450)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [
    open,
    onRoleDataSourceTab,
    roleInspectionPath,
    draft?.active_import,
    imports?.delimiter,
    imports?.encoding,
    JSON.stringify(imports?.mapping),
    inspectionRetry,
    advancedSource,
  ])

  const sourceActivated = (result: SourceActivation) => {
    setCandidatePaths((previous) => ({
      ...previous,
      [result.source]:
        result.source === 'roles'
          ? result.settings.data_csv_path
          : result.source === 'role_suffixes'
            ? result.settings.role_suffix_csv_path || ''
            : result.source === 'role_tcodes'
              ? result.settings.role_tcode_csv_path || ''
              : result.source === 'users'
                ? result.settings.user_csv_path
                : result.source === 'sod'
                  ? result.settings.sod_csv_path || ''
                  : result.settings.employee_csv_path || '',
    }))
    setDraft((previous) => (previous ? rebaseSourceDraft(previous, result.settings, result.source) : previous))
  }

  const clearSource = async (source: CSVSource) => {
    const current = await fetchConfiguration()
    if (source === 'employees')
      await apiRequest('/api/employees/clear', 'POST', {
        path: current.settings.employee_csv_path || '',
        revision: current.settings.revision,
      })
    else {
      const pathKey =
        source === 'roles'
          ? 'data_csv_path'
          : source === 'role_suffixes'
            ? 'role_suffix_csv_path'
            : source === 'role_tcodes'
              ? 'role_tcode_csv_path'
              : source === 'sod'
                ? 'sod_csv_path'
                : 'user_csv_path'
      await saveConfiguration({
        ...current.settings,
        [pathKey]: '',
      })
    }
    const saved = await fetchConfiguration()
    setCandidatePaths((previous) => ({ ...previous, [source]: '' }))
    qc.setQueryData(['configuration'], saved)
    setDraft((previous) => (previous ? rebaseSourceDraft(previous, saved.settings, source) : previous))
    await qc.invalidateQueries({ predicate: (query) => query.queryKey[0] !== 'configuration' })
    if (source !== 'employees') onDataChanged()
  }

  const previewLogo = (path: string) =>
    run(async () => {
      const result = await apiRequest<{ logo_id: string; data_url: string }>('/api/branding/preview', 'POST', { path })
      update('logo_id', result.logo_id)
      setLogoPreview(result.data_url)
    })

  const exportConfig = () =>
    run(async () => {
      const packageData = await apiRequest(`/api/configuration/export?include_private=${includePrivate}`, 'POST')
      const url = URL.createObjectURL(
        new Blob([JSON.stringify(packageData, null, 2)], { type: 'application/json' })
      )
      const link = document.createElement('a')
      link.href = url
      link.download = 'AuthLens.authlens.json'
      link.click()
      URL.revokeObjectURL(url)
      setMessage('Configuration exported; keep private packages secure.')
    })

  const [sectionsOpen, setSectionsOpen] = useState(false)
  useEffect(() => {
    if (!open) setSectionsOpen(false)
  }, [open])
  useEffect(() => {
    const media = window.matchMedia('(min-width: 768px)')
    const close = () => {
      if (media.matches) setSectionsOpen(false)
    }
    media.addEventListener('change', close)
    return () => media.removeEventListener('change', close)
  }, [])

  const currentMeta = DESTINATION_META[destination]

  const renderSidebarTab = (id: SettingsDestination, drawer = false) => {
    const meta = DESTINATION_META[id]
    const Icon = meta.icon
    const position = navigationOrder.indexOf(id)
    const active = destination === id
    const anySidebarSelected = navigationOrder.includes(destination)
    return (
      <button
        key={id}
        role={drawer ? undefined : 'tab'}
        aria-current={drawer && active ? 'page' : undefined}
        aria-label={meta.label}
        title={meta.label}
        id={`settings-${drawer ? 'drawer' : 'tab'}-${id}`}
        aria-selected={drawer ? undefined : active}
        aria-controls={`settings-panel-${id}`}
        tabIndex={drawer ? 0 : active || (!anySidebarSelected && position === 0) ? 0 : -1}
        onKeyDown={(event) => {
          if (!drawer && ['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
            event.preventDefault()
            const next =
              event.key === 'Home'
                ? navigationOrder[0]
                : event.key === 'End'
                  ? navigationOrder[navigationOrder.length - 1]
                  : navigationOrder[(position + (event.key === 'ArrowDown' ? 1 : navigationOrder.length - 1)) % navigationOrder.length]
            navigateSettings(next)
            document.getElementById(`settings-tab-${next}`)?.focus()
          }
        }}
        onClick={() => {
          navigateSettings(id)
          if (drawer) {
            setSectionsOpen(false)
            requestAnimationFrame(() => document.getElementById('settings-heading')?.focus())
          }
        }}
        className={`settings-nav-item ${active ? 'active' : ''}`}
      >
        <Icon size={19} aria-hidden="true" />
        <span>{meta.label}</span>
      </button>
    )
  }

  const isDraftEditingView =
    destination === 'organization' ||
    destination === 'appearance' ||
    destination === 'data-integrations' ||
    (destination === 'users-security' && activeTab === 'session') ||
    (destination === 'system-maintenance' && activeTab === 'features')

  const hideActionsBar = !dirty && !isDraftEditingView

  return (
    <section aria-label="AuthLens settings" className={open ? 'settings-workspace' : 'hidden'}>
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-line bg-surface p-3 md:hidden">
        <Button disabled={busy} onClick={() => show(false)}>
          <ArrowLeft size={16} aria-hidden="true" />Back to AuthLens
        </Button>
        <Button
          aria-label={`Settings sections: ${currentMeta.label}`}
          aria-haspopup="dialog"
          aria-expanded={sectionsOpen}
          onClick={() => setSectionsOpen(true)}
          disabled={busy}
        >
          <Menu size={18} aria-hidden="true" />Settings sections
          <span className="sr-only">: {currentMeta.label}</span>
        </Button>
      </div>
      {open && sectionsOpen && (
        <Dialog title="Settings sections" presentation="drawer" footer={null} onClose={() => setSectionsOpen(false)}>
          <nav aria-label="Settings pages" className="settings-nav">
            {groups.map((group) => (
              <div key={group.label} className="settings-nav-group">
                <p className="settings-nav-category">{group.label}</p>
                {group.destinations.map((id) => renderSidebarTab(id, true))}
              </div>
            ))}
            {renderSidebarTab(FOOTER_DESTINATION, true)}
          </nav>
        </Dialog>
      )}
      <aside className="settings-sidebar">
        <button
          className={`${buttonClass} settings-back`}
          onClick={() => show(false)}
          disabled={busy}
          aria-label="Back to AuthLens"
        >
          <ArrowLeft size={16} /> Back to AuthLens
        </button>
        {/* One tablist: the 6 consolidated destinations across 3 groups plus the About AuthLens footer share arrow-key navigation (navigationOrder). */}
        <nav role="tablist" aria-label="Settings sections" aria-orientation="vertical" className="settings-nav">
          <div className="settings-nav-scroll">
            {groups.map((group) => (
              <div key={group.label} className="settings-nav-group">
                <p className="settings-nav-category" aria-hidden="true">
                  {group.label}
                </p>
                {group.destinations.map((id) => renderSidebarTab(id))}
              </div>
            ))}
          </div>
          <div className="settings-nav-footer">
            {renderSidebarTab(FOOTER_DESTINATION)}
            <p className="settings-nav-note">One active SAP system. Settings stay on this computer.</p>
          </div>
        </nav>
      </aside>
      <div className="settings-main">
        <div className="settings-scroll" ref={scrollPane}>
          <div className="settings-content">
            <p className="text-xs uppercase tracking-widest text-[var(--muted)] mb-2">Settings</p>
            <h1 id="settings-heading" tabIndex={-1} className="text-2xl font-semibold outline-none">
              {currentMeta.label}
            </h1>
            <p className="text-sm text-[var(--muted)] mt-2 mb-7">{currentMeta.description}</p>
            {config.data?.notice && dismissedNotice !== config.data.notice && (
              <div
                role="status"
                className={`settings-notice ${config.data.notice.includes('invalid') ? 'recovery' : ''}`}
              >
                <CheckCircle size={18} className="shrink-0" />
                <span>{config.data.notice}</span>
                <button
                  aria-label="Dismiss configuration notice"
                  onClick={dismissNotice}
                  className="ml-auto p-1"
                >
                  <X size={16} />
                </button>
              </div>
            )}
            {config.data?.loading && (
              <div className="text-sm mb-3">
                <p role="status">
                  Loading role data… You can cancel a stalled read and choose another file.
                </p>
                <button
                  className={buttonClass}
                  onClick={() =>
                    void apiRequest('/api/data/cancel', 'POST')
                      .then(() => {
                        setBusy(false)
                        setMessage('Load canceled. Choose a local file or another share.')
                        void qc.invalidateQueries({ queryKey: ['configuration'] })
                      })
                      .catch(() => setError('Could not cancel the read. Close and reopen AuthLens.'))
                  }
                >
                  Cancel data load
                </button>
              </div>
            )}
            {error && (
              <div className="mb-3">
                <Notification variant="error" onDismiss={() => setError(null)}>
                  {error}
                </Notification>
              </div>
            )}
            {config.isError && (
              <p role="alert" className="text-[var(--error)]">
                Unable to load application configuration. Retry; Backup &amp; Restore remains available independently.
                <Button variant="ghost" onClick={() => void config.refetch()}>
                  Retry configuration
                </Button>
              </p>
            )}
            {message && (
              <div className="mb-3">
                <Notification variant="success" onDismiss={() => setMessage(null)}>
                  {message}
                </Notification>
              </div>
            )}
            <div
              role="tabpanel"
              id={`settings-panel-${destination}`}
              aria-labelledby={navigationOrder.includes(destination) ? `settings-tab-${destination}` : 'settings-heading'}
              className="space-y-5 min-w-0"
            >
              {destination === 'users-security' ? (
                <UserManagement
                  draft={draft}
                  saved={config.data?.settings}
                  onChange={setDraft}
                  tab={(activeTab as UsersSecurityTab) || 'users'}
                  onTabChange={(nextTab) => navigateSettings('users-security', nextTab)}
                />
              ) : destination === 'system-maintenance' && activeTab === 'backup' ? (
                <>
                  <ContentTabList
                    label="System and maintenance sections"
                    value={activeTab}
                    onChange={(nextTab) => navigateSettings('system-maintenance', nextTab)}
                    idPrefix="system-tab"
                    panelId={(value) => `system-panel-${value}`}
                    items={[
                      { value: 'backup', label: 'Backup & Restore', icon: <Archive size={16} aria-hidden="true" /> },
                      { value: 'diagnostics', label: 'Health & Diagnostics', icon: <Activity size={16} aria-hidden="true" /> },
                      { value: 'features', label: 'Features', icon: <BookUser size={16} aria-hidden="true" /> },
                    ]}
                  />
                  <div id="system-panel-backup" role="tabpanel" aria-labelledby="system-tab-backup" className="space-y-5 min-w-0">
                    <BackupRestore />
                  </div>
                </>
              ) : !draft ? (
                <p>Loading settings…</p>
              ) : (
                <>
                  {/* 1. Organization (Organization | SAP System) */}
                  {destination === 'organization' && (
                    <>
                      <ContentTabList
                        label="Organization sections"
                        value={activeTab || 'organization'}
                        onChange={(nextTab) => navigateSettings('organization', nextTab)}
                        idPrefix="org-tab"
                        panelId={(value) => `org-panel-${value}`}
                        items={[
                          { value: 'organization', label: 'Organization', icon: <Building2 size={16} aria-hidden="true" /> },
                          { value: 'sap-system', label: 'SAP System', icon: <Server size={16} aria-hidden="true" /> },
                        ]}
                      />
                      {activeTab === 'organization' && (
                        <div id="org-panel-organization" role="tabpanel" aria-labelledby="org-tab-organization" className="grid md:grid-cols-2 gap-5 max-w-3xl">
                          <Field label="Organization name">
                            <input
                              className={inputClass}
                              value={draft.organization.name}
                              maxLength={120}
                              onChange={(e) =>
                                update('organization', { ...draft.organization, name: e.target.value })
                              }
                            />
                          </Field>
                          <Field label="Footer text" description="Leave blank to use the organization name and current year.">
                            <input
                              className={inputClass}
                              value={draft.organization.footer}
                              maxLength={240}
                              onChange={(e) =>
                                update('organization', { ...draft.organization, footer: e.target.value })
                              }
                            />
                          </Field>
                        </div>
                      )}
                      {activeTab === 'sap-system' && (
                        <div id="org-panel-sap-system" role="tabpanel" aria-labelledby="org-tab-sap-system" className="grid md:grid-cols-2 gap-5 max-w-3xl">
                          <Field label="SAP platform">
                            <SettingsSelect
                              className={inputClass}
                              value={draft.organization.platform}
                              onChange={(e) =>
                                update('organization', { ...draft.organization, platform: e.target.value })
                              }
                            >
                              {['SAP S/4HANA', 'SAP ECC', 'Other / Custom'].map((v) => (
                                <option key={v}>{v}</option>
                              ))}
                            </SettingsSelect>
                          </Field>
                          {draft.organization.platform === 'Other / Custom' && (
                            <Field label="Custom platform label">
                              <input
                                className={inputClass}
                                value={draft.organization.custom_platform}
                                maxLength={80}
                                onChange={(e) =>
                                  update('organization', { ...draft.organization, custom_platform: e.target.value })
                                }
                              />
                            </Field>
                          )}
                          <Field label="SAP system ID">
                            <input
                              className={inputClass}
                              value={draft.organization.system_id}
                              maxLength={20}
                              onChange={(e) =>
                                update('organization', { ...draft.organization, system_id: e.target.value })
                              }
                            />
                          </Field>
                          <Field label="SAP client">
                            <input
                              className={inputClass}
                              value={draft.organization.client}
                              maxLength={10}
                              onChange={(e) =>
                                update('organization', { ...draft.organization, client: e.target.value })
                              }
                            />
                          </Field>
                          <Field label="System description (optional)">
                            <input
                              className={inputClass}
                              value={draft.organization.description}
                              maxLength={200}
                              onChange={(e) =>
                                update('organization', { ...draft.organization, description: e.target.value })
                              }
                            />
                          </Field>
                        </div>
                      )}
                    </>
                  )}

                  {/* 2. Appearance & Branding (Appearance | Branding) */}
                  {destination === 'appearance' && (
                    <ContentTabList
                      label="Appearance and branding sections"
                      value={activeTab || 'appearance'}
                      onChange={(nextTab) => navigateSettings('appearance', nextTab)}
                      idPrefix="appearance-tab"
                      panelId={(value) => `appearance-panel-${value}`}
                      items={[
                        { value: 'appearance', label: 'Appearance', icon: <Palette size={16} aria-hidden="true" /> },
                        { value: 'branding', label: 'Branding', icon: <Image size={16} aria-hidden="true" /> },
                      ]}
                    />
                  )}
                  <div
                    id="appearance-panel-appearance"
                    role={destination === 'appearance' && activeTab === 'appearance' ? 'tabpanel' : undefined}
                    aria-labelledby={destination === 'appearance' && activeTab === 'appearance' ? 'appearance-tab-appearance' : undefined}
                    className={destination === 'appearance' && activeTab === 'appearance' ? 'grid min-w-0 grid-cols-1 gap-5' : 'hidden'}
                  >
                    <div className="min-w-0">
                      <ThemeEditor
                        key={`${open}-${config.data?.settings.revision}`}
                        draft={draft}
                        logoSrc={draft.logo_id ? logoPreview || logo.data?.data_url || '/logo.png' : '/logo.png'}
                        onChange={(patch) => setDraft({ ...draft, ...patch })}
                      />
                    </div>
                  </div>
                  {destination === 'appearance' && activeTab === 'branding' && (
                    <div id="appearance-panel-branding" role="tabpanel" aria-labelledby="appearance-tab-branding" className="grid min-w-0 grid-cols-1 gap-6">
                      <div className="space-y-3">
                        <h2 className="settings-subheading">Header logo</h2>
                        <p className="text-sm">
                          Currently active:{' '}
                          {config.data?.settings.logo_id ? 'Custom organization logo' : 'AuthLens default logo'}.{' '}
                          {draft.logo_id !== config.data?.settings.logo_id
                            ? 'A pending change will be applied when you save.'
                            : ''}
                        </p>
                        <p className="text-sm">
                          A custom logo changes only this header, never the Windows icon, README or product identity.
                          Use PNG/JPEG/WebP up to 2 MB and 4096 pixels per side; SVG is rejected.
                        </p>
                        <div className="branding-logo-grid">
                          <div className="flex min-h-32 items-center justify-center rounded-card border border-line bg-elevated p-4">
                            <img
                              alt="Selected header logo preview"
                              src={draft.logo_id ? logoPreview || logo.data?.data_url || '/logo.png' : '/logo.png'}
                              className="max-h-24 max-w-full object-contain"
                              onError={(event) => {
                                if (!event.currentTarget.src.endsWith('/logo.png')) event.currentTarget.src = '/logo.png'
                              }}
                            />
                          </div>
                          <div className="branding-logo-controls">
                            {logo.isError && (
                              <p role="status" className="text-[var(--warning)] text-sm">
                                The saved custom logo is unavailable; AuthLens uses its default logo.
                              </p>
                            )}
                            <Field label="Logo file location">
                              <input
                                className={inputClass}
                                value={logoPath}
                                onChange={(e) => setLogoPath(e.target.value)}
                              />
                            </Field>
                            <div className="branding-actions">
                              <button
                                className={buttonClass}
                                disabled={!logoPath || busy}
                                onClick={() => void previewLogo(logoPath)}
                              >
                                <Image size={16} aria-hidden="true" /> Preview logo
                              </button>
                              <button
                                className={buttonClass}
                                aria-label="Remove custom logo / restore AuthLens default"
                                title="Remove custom logo and restore the AuthLens default"
                                onClick={() => {
                                  update('logo_id', null)
                                  setLogoPreview(null)
                                }}
                              >
                                <RotateCcw size={16} aria-hidden="true" /> Restore default
                              </button>
                            </div>
                            <p className="text-xs">
                              Previewed files are copied into managed local storage. Apply settings to activate the
                              logo; moving the original will not break it.
                            </p>
                          </div>
                        </div>
                      </div>
                      <div>
                        <ReportBranding />
                      </div>
                    </div>
                  )}

                  {/* 3. Data & Integrations (Data Sources | SAP Modules | Runtime & Scheduling) */}
                  {destination === 'data-integrations' && (
                    <ContentTabList
                      label="Data and integrations sections"
                      value={activeTab || 'data-sources'}
                      onChange={(nextTab) => navigateSettings('data-integrations', nextTab)}
                      idPrefix="data-tab"
                      panelId={(value) => `data-panel-${value}`}
                      items={[
                        { value: 'data-sources', label: 'Data Sources', icon: <Database size={16} aria-hidden="true" /> },
                        { value: 'sap-modules', label: 'SAP Modules', icon: <Layers size={16} aria-hidden="true" /> },
                        { value: 'runtime', label: 'Runtime & Scheduling', icon: <Clock size={16} aria-hidden="true" /> },
                      ]}
                    />
                  )}
                  {destination === 'data-integrations' && activeTab === 'data-sources' && imports && (
                    <div id="data-panel-data-sources" role="tabpanel" aria-labelledby="data-tab-data-sources" className="space-y-5 min-w-0">
                      <DataHealth
                        onSource={(key) => {
                          setImportSource(key)
                          requestAnimationFrame(() => document.getElementById(`source-tab-${key}`)?.focus())
                        }}
                      />
                      <details className="settings-advanced">
                        <summary>Recent refresh reports</summary>
                        <RefreshHistory />
                      </details>
                      <div className="ui-actions">
                        <Button size="compact" onClick={() => navigateSettings('system-maintenance', 'diagnostics')}>
                          <Activity size={15} aria-hidden="true" />View data source diagnostics
                        </Button>
                      </div>
                      <ContentTabList
                        label="Import source"
                        value={importSource}
                        onChange={(value) => setImportSource(value as CSVSource | 'approved-folders')}
                        idPrefix="source-tab"
                        panelId={(value) => `source-panel-${value}`}
                        className="source-navigation"
                        items={[
                          ...(
                            [
                              ['roles', 'Role Catalogue', LibraryBig],
                              ['role_suffixes', 'Role Suffixes', Tag],
                              ['role_tcodes', 'Role Transactions', Terminal],
                              ['users', 'User Access', UsersRound],
                              ['employees', 'Employee Directory', BookUser],
                              ['sod', 'SoD Matrix', ShieldCheck],
                            ] as const
                          ).map(([value, label, Icon]) => ({
                            value,
                            label,
                            icon: <Icon size={16} aria-hidden="true" />,
                          })),
                          ...(canManageFolders
                            ? [{ value: 'approved-folders', label: 'Approved Folders', icon: <FolderCheck size={16} aria-hidden="true" /> }]
                            : []),
                        ]}
                      />
                      {config.data?.error && !applicationData.importPhase && <p role="alert">{config.data.error}</p>}
                      <div id={`source-panel-${importSource}`} role="tabpanel" aria-labelledby={`source-tab-${importSource}`} className="space-y-4">
                        {importSource === 'approved-folders' ? (
                          <ApprovedFoldersAdmin
                            canAdmin={auth.canAdmin || !auth.session}
                            onSelectSource={(source) => {
                              setImportSource(source)
                              requestAnimationFrame(() => document.getElementById(`source-tab-${source}`)?.focus())
                            }}
                          />
                        ) : (
                          <>
                            <SourceManager
                              key={importSource}
                              source={importSource}
                              draft={draft}
                              candidatePath={candidatePaths[importSource]}
                              inputRef={csvPathInput}
                              onMode={(mode) =>
                                setDraft((previous) =>
                                  previous
                                    ? {
                                        ...previous,
                                        source_modes: {
                                          roles: 'dynamic',
                                          role_suffixes: 'dynamic',
                                          role_tcodes: 'dynamic',
                                          users: 'dynamic',
                                          employees: 'static',
                                          sod: 'static',
                                          ...previous.source_modes,
                                          [importSource]: mode,
                                        },
                                      }
                                    : previous
                                )
                              }
                              onCandidate={(path) => setCandidatePaths((previous) => ({ ...previous, [importSource]: path }))}
                              onActivated={sourceActivated}
                              onClear={() => clearSource(importSource)}
                              onFeatures={() => navigateSettings('system-maintenance', 'features')}
                            />
                            {importSource === 'employees' && (
                              <>
                                <DirectorySnapshotRecovery
                                  onPersisted={async () => {
                                    const saved = await fetchConfiguration()
                                    qc.setQueryData(['configuration'], saved)
                                    setDraft((previous) =>
                                      previous ? rebaseSourceDraft(previous, saved.settings, 'employees') : previous
                                    )
                                    await qc.invalidateQueries({
                                      predicate: (query) =>
                                        ['diagnostics', 'data-health', 'dashboard'].includes(String(query.queryKey[0])),
                                    })
                                    setMessage(
                                      'Validated directory records saved locally. The original CSV is no longer required for restart.'
                                    )
                                  }}
                                />
                                <DirectoryDiagnostics
                                  sourceView
                                  onFeatureSettings={() => navigateSettings('system-maintenance', 'features')}
                                />
                                <details className="settings-advanced mt-4">
                                  <summary>Employee Directory data preview</summary>
                                  <EmployeeBrowser />
                                </details>
                              </>
                            )}
                            <ImportChecksSettings
                              draft={draft}
                              onChange={(value) =>
                                setDraft((previous) => (previous ? { ...previous, import_checks: value } : previous))
                              }
                            />
                            {(importSource === 'roles' || importSource === 'role_suffixes' || importSource === 'role_tcodes' || importSource === 'users' || importSource === 'sod') && (
                              <details
                                className="settings-advanced"
                                onToggle={(event) => setAdvancedSource(event.currentTarget.open)}
                              >
                                <summary>Advanced import format and column mapping</summary>
                                <p className="ui-description">
                                  Optional inspection and mapping. Selecting a file imports automatically using the
                                  selected format. Apply settings to save format-only changes.
                                </p>
                                {advancedSource && (importSource === 'role_suffixes' || importSource === 'role_tcodes') && (() => {
                                  const key = importSource === 'role_suffixes' ? 'role_suffix_import' : 'role_tcode_import'
                                  const current = draft[key] ?? { id: 'default', name: importSource === 'role_suffixes' ? 'Standard SAP role suffix CSV' : 'Standard SAP role TCode CSV', version: 1, delimiter: 'auto', encoding: 'auto', mapping: {} }
                                  const updateProfile = (patch: Partial<typeof current>) =>
                                    setDraft((previous) => (previous ? { ...previous, [key]: { ...current, ...patch } } : previous))
                                  return (
                                    <div className="grid sm:grid-cols-2 gap-3 mt-2">
                                      <Field label="Delimiter">
                                        <SettingsSelect
                                          className={inputClass}
                                          value={current.delimiter}
                                          onChange={(e) => updateProfile({ delimiter: e.target.value })}
                                        >
                                          <option value="auto">Auto-detect</option>
                                          <option value=",">Comma (,)</option>
                                          <option value=";">Semicolon (;)</option>
                                          <option value={'\t'}>Tab</option>
                                          <option value="|">Pipe (|)</option>
                                        </SettingsSelect>
                                      </Field>
                                      <Field label="Encoding">
                                        <SettingsSelect
                                          className={inputClass}
                                          value={current.encoding}
                                          onChange={(e) => updateProfile({ encoding: e.target.value })}
                                        >
                                          <option value="auto">Auto-detect</option>
                                          <option value="utf-8-sig">UTF-8 (with BOM)</option>
                                          <option value="utf-8">UTF-8</option>
                                          <option value="cp1252">Windows-1252</option>
                                          <option value="latin-1">ISO-8859-1</option>
                                        </SettingsSelect>
                                      </Field>
                                    </div>
                                  )
                                })()}
                                {advancedSource && importSource === 'sod' && (
                                  <SodImportEditor
                                    draft={draft}
                                    path={candidatePaths.sod ?? draft.sod_csv_path ?? ''}
                                    onChange={(profile) =>
                                      setDraft((previous) => (previous ? { ...previous, sod_import: profile } : previous))
                                    }
                                  />
                                )}
                                {advancedSource && importSource === 'users' && (
                                  <UserSourceEditor
                                    draft={{ ...draft, user_csv_path: candidatePaths.users ?? draft.user_csv_path }}
                                    onChange={(value) =>
                                      setDraft((previous) =>
                                        previous ? { ...value, user_csv_path: previous.user_csv_path } : previous
                                      )
                                    }
                                    active
                                  />
                                )}
                                {advancedSource && importSource === 'roles' && (
                                  <div className="import-source-panel space-y-4">
                                    <ImportSection
                                      step={2}
                                      title="CSV Import Format"
                                      description="Choose a built-in format or create a reusable custom preset."
                                    >
                                      <div className="import-preset-toolbar">
                                        <Field label="CSV Import Format">
                                          <SettingsSelect
                                            className={inputClass}
                                            value={draft.active_import}
                                            onChange={(e) => update('active_import', e.target.value)}
                                          >
                                            {draft.import_profiles.map((p) => (
                                              <option key={p.id} value={p.id}>
                                                {p.name} · {p.id === 'default' ? 'Built-in' : 'Custom'} · v{p.version}
                                              </option>
                                            ))}
                                          </SettingsSelect>
                                        </Field>
                                        <PresetActions draft={draft} onChange={setDraft} />
                                      </div>
                                      <Field label="Import preset name">
                                        <input
                                          className={inputClass}
                                          value={imports.name}
                                          disabled={imports.id === 'default'}
                                          onChange={(e) => editImport({ name: e.target.value })}
                                        />
                                      </Field>
                                      <details className="settings-advanced">
                                        <summary>Advanced CSV options</summary>
                                        <div className="grid sm:grid-cols-2 gap-3">
                                          <Field label="Delimiter">
                                            <SettingsSelect
                                              className={inputClass}
                                              value={imports.delimiter}
                                              onChange={(e) => editImport({ delimiter: e.target.value })}
                                            >
                                              {[
                                                ['auto', 'Auto detect'],
                                                [',', 'Comma'],
                                                [';', 'Semicolon'],
                                                ['\t', 'Tab'],
                                                ['|', 'Pipe'],
                                              ].map(([v, l]) => (
                                                <option key={v} value={v}>
                                                  {l}
                                                </option>
                                              ))}
                                            </SettingsSelect>
                                          </Field>
                                          <Field label="Encoding">
                                            <SettingsSelect
                                              className={inputClass}
                                              value={imports.encoding}
                                              onChange={(e) => editImport({ encoding: e.target.value })}
                                            >
                                              {['auto', 'utf-8-sig', 'utf-16', 'cp1252'].map((v) => (
                                                <option key={v}>{v}</option>
                                              ))}
                                            </SettingsSelect>
                                          </Field>
                                        </div>
                                      </details>
                                    </ImportSection>
                                    <ImportSection
                                      step={3}
                                      title="Column mapping"
                                      description="Columns are inspected automatically. Manual mappings are preserved."
                                    >
                                      <p role="status" className="text-sm text-[var(--text2)]">
                                        {inspecting ? 'Inspecting columns and updating the preview…' : inspectionMessage}
                                      </p>
                                      <button
                                        className={buttonClass}
                                        disabled={busy || inspecting || !roleInspectionPath}
                                        onClick={() => setInspectionRetry((n) => n + 1)}
                                      >
                                        Detect columns
                                      </button>
                                      <p className="text-xs">
                                        ROLE_BASE is required. Other fields are optional with warnings; preserve
                                        parent/effective fields when present. Blank mappings auto-detect standard
                                        headers.
                                      </p>
                                      <div className="import-mapping-grid">
                                        {fields.map((field) => (
                                          <MappingField
                                            key={field}
                                            field={field}
                                            label={fieldLabels[field]}
                                            accessibleLabel={field === 'ROLE_BASE' ? 'ROLE_BASE (required)' : field}
                                            required={field === 'ROLE_BASE'}
                                            value={imports.mapping[field] || ''}
                                            columns={columns}
                                            disabled={busy || inspecting}
                                            onChange={(value) => {
                                              setImportResult(null)
                                              const mapping = { ...imports.mapping }
                                              if (value) mapping[field] = value
                                              else delete mapping[field]
                                              editImport({ mapping })
                                            }}
                                          />
                                        ))}
                                      </div>
                                    </ImportSection>
                                    <ImportSection
                                      step={4}
                                      title="Optional preview"
                                      description="Inspect parsing without replacing active data. File selection imports automatically."
                                    >
                                      <button
                                        className={buttonClass}
                                        disabled={busy || !roleInspectionPath}
                                        onClick={() =>
                                          void run(async () => {
                                            const result = await previewImport(roleInspectionPath, imports)
                                            setImportResult(result)
                                            setColumns(result.detected_columns)
                                          })
                                        }
                                      >
                                        Preview import
                                      </button>
                                      {importResult && (
                                        <ImportPreview
                                          fileName={importResult.file_name}
                                          metrics={[
                                            { label: 'Parsed rows', value: importResult.parsed_rows },
                                            { label: 'Catalogue roles', value: importResult.unique_roles },
                                            { label: 'Unique transactions', value: importResult.unique_transactions },
                                            { label: 'Role/T-code mappings', value: importResult.transaction_assignments },
                                          ]}
                                          warnings={importResult.warnings}
                                          errors={importResult.errors}
                                          samples={importResult.samples}
                                        >
                                          <p className="ui-description">
                                            Assignments count distinct composite/child/parent/effective-role/T-code
                                            tuples.
                                          </p>
                                        </ImportPreview>
                                      )}
                                    </ImportSection>
                                  </div>
                                )}
                              </details>
                            )}
                          </>
                        )}
                      </div>
                    </div>
                  )}
                  <div
                    id="data-panel-sap-modules"
                    role={destination === 'data-integrations' && activeTab === 'sap-modules' ? 'tabpanel' : undefined}
                    aria-labelledby={destination === 'data-integrations' && activeTab === 'sap-modules' ? 'data-tab-sap-modules' : undefined}
                    className={destination === 'data-integrations' && activeTab === 'sap-modules' ? '' : 'hidden'}
                  >
                    <ModuleEditor
                      modules={registry.data?.modules || []}
                      overrides={draft.module_overrides}
                      savedOverrides={config.data?.settings.module_overrides || {}}
                      onChange={(value) => update('module_overrides', value)}
                      search={moduleSearch}
                      onSearch={setModuleSearch}
                    />
                  </div>
                  {destination === 'data-integrations' && activeTab === 'runtime' && (
                    <div id="data-panel-runtime" role="tabpanel" aria-labelledby="data-tab-runtime" className="min-w-0">
                      <ScheduledRefresh draft={draft} onChange={setDraft} />
                    </div>
                  )}

                  {/* 5. Access Governance (Functional Groups | SoD Risk Configuration) */}
                  {destination === 'access-governance' && (
                    <>
                      <ContentTabList
                        label="Access governance sections"
                        value={activeTab || 'functional-groups'}
                        onChange={(nextTab) => navigateSettings('access-governance', nextTab)}
                        idPrefix="governance-tab"
                        panelId={(value) => `governance-panel-${value}`}
                        items={[
                          { value: 'functional-groups', label: 'Functional Groups', icon: <UsersRound size={16} aria-hidden="true" /> },
                          { value: 'sod-risks', label: 'SoD Risk Configuration', icon: <ShieldCheck size={16} aria-hidden="true" /> },
                        ]}
                      />
                      {activeTab === 'functional-groups' && (
                        <div id="governance-panel-functional-groups" role="tabpanel" aria-labelledby="governance-tab-functional-groups" className="min-w-0">
                          <FunctionalGroupSettings />
                        </div>
                      )}
                      {activeTab === 'sod-risks' && (
                        <div id="governance-panel-sod-risks" role="tabpanel" aria-labelledby="governance-tab-sod-risks" className="min-w-0">
                          <SodRiskSettings />
                        </div>
                      )}
                    </>
                  )}

                  {/* 6. System & Maintenance (Backup & Restore | Health & Diagnostics | Features) */}
                  {destination === 'system-maintenance' && (
                    <>
                      <ContentTabList
                        label="System and maintenance sections"
                        value={activeTab || 'backup'}
                        onChange={(nextTab) => navigateSettings('system-maintenance', nextTab)}
                        idPrefix="system-tab"
                        panelId={(value) => `system-panel-${value}`}
                        items={[
                          { value: 'backup', label: 'Backup & Restore', icon: <Archive size={16} aria-hidden="true" /> },
                          { value: 'diagnostics', label: 'Health & Diagnostics', icon: <Activity size={16} aria-hidden="true" /> },
                          { value: 'features', label: 'Features', icon: <BookUser size={16} aria-hidden="true" /> },
                        ]}
                      />
                      {activeTab === 'diagnostics' && (
                        <div id="system-panel-diagnostics" role="tabpanel" aria-labelledby="system-tab-diagnostics" className="space-y-5 min-w-0">
                          <Diagnostics
                            onSource={(source) => navigateSettings('data-integrations', 'data-sources', source)}
                            onEmployeeFeatures={() => navigateSettings('system-maintenance', 'features')}
                            onEmployeeSettings={() => navigateSettings('data-integrations', 'data-sources', 'employees')}
                            recovery={
                              <>
                                <h2 className="settings-subheading">Configuration export &amp; recovery</h2>
                                <p className="text-sm text-[var(--text2)]">
                                  Export saved settings before an update, or restore a previously exported package.
                                  Import and reset keep a local backup.
                                </p>
                                <label className="block text-sm">
                                  <input
                                    type="checkbox"
                                    checked={includePrivate}
                                    onChange={(e) => setIncludePrivate(e.target.checked)}
                                  />{' '}
                                  Include private organization details, profiles and branding in export
                                </label>
                                <p className="text-xs">
                                  Exports exclude CSV data and paths. The default export is redacted; a private export
                                  may disclose naming conventions and organization details. Store it securely.
                                </p>
                                <button className={buttonClass} disabled={busy} onClick={() => void exportConfig()}>
                                  <Save size={16} aria-hidden="true" /> Export saved configuration
                                </button>
                                <Field label="Import configuration package">
                                  <input
                                    type="file"
                                    accept="application/json,.json"
                                    disabled={busy}
                                    onChange={(e) => {
                                      const file = e.target.files?.[0]
                                      if (file)
                                        void run(async () => {
                                          if (file.size > 4_000_000)
                                            throw Error('Configuration package exceeds 4 MB.')
                                          if (
                                            !window.confirm(
                                              'Validate and apply this configuration package? A local backup will be retained.'
                                            )
                                          )
                                            return
                                          const payload: unknown = JSON.parse(await file.text())
                                          const result = await apiRequest<ConfigurationResponse>(
                                            '/api/configuration/import',
                                            'POST',
                                            payload
                                          )
                                          await accepted(result)
                                          setMessage('Configuration imported. Your local CSV path is retained.')
                                        })
                                    }}
                                  />
                                </Field>
                                <button
                                  className={buttonClass}
                                  disabled={busy}
                                  onClick={() =>
                                    void run(async () => {
                                      if (
                                        !window.confirm(
                                          'Reset configuration to generic defaults and unload the dataset? A backup will be kept; source files are never deleted.'
                                        )
                                      )
                                        return
                                      await accepted(
                                        await apiRequest<ConfigurationResponse>('/api/configuration/reset', 'POST')
                                      )
                                      setMessage(
                                        'Defaults restored. Previous configuration is backed up locally.'
                                      )
                                    })
                                  }
                                >
                                  <RotateCcw size={16} aria-hidden="true" /> Reset to defaults
                                </button>
                              </>
                            }
                          />
                        </div>
                      )}
                      {activeTab === 'features' && (
                        <div id="system-panel-features" role="tabpanel" aria-labelledby="system-tab-features" className="min-w-0">
                          <FeatureSettings
                            draft={draft}
                            onChange={setDraft}
                            onConfigure={(source) => navigateSettings('data-integrations', 'data-sources', source)}
                          />
                        </div>
                      )}
                    </>
                  )}

                  {/* Footer destination: About AuthLens */}
                  {destination === 'about' && <About />}

                  {/* Hidden authorized developer route: Component Library (#/settings/component-library) */}
                  {destination === 'component-library' && (
                    <Suspense fallback={<p role="status">Loading component previews…</p>}>
                      <ComponentLibrary />
                    </Suspense>
                  )}
                </>
              )}
              {applicationFooter}
            </div>
          </div>
        </div>
        <div className={hideActionsBar ? 'hidden' : 'settings-actions'}>
          <p role="status" className="text-xs text-[var(--muted)] mr-auto">
            {draft &&
            (['dark', 'light'] as const).some(
              (mode) => paletteErrors((draft.theme_colors || defaultThemeColors)[mode]).length
            ) ? (
              <button className="underline" onClick={() => navigateSettings('appearance', 'appearance')}>
                Review invalid theme colors in Appearance &amp; Branding
              </button>
            ) : dirty ? (
              'Unsaved changes'
            ) : (
              'All changes saved'
            )}
          </p>
          <button className={buttonClass} disabled={busy} onClick={() => show(false)}>
            Cancel
          </button>
          <button
            className="ui-button ui-button-primary ui-button-default"
            disabled={
              busy ||
              applicationData.loading ||
              inspecting ||
              !dirty ||
              !draft ||
              Boolean(draft && Object.values(draft.module_overrides).some((m) => m.color != null && !isHex(m.color))) ||
              config.data?.loading ||
              Boolean(
                draft &&
                  ['dark', 'light'].some(
                    (mode) =>
                      paletteErrors((draft.theme_colors || defaultThemeColors)[mode as 'dark' | 'light']).length
                  )
              )
            }
            onClick={() =>
              draft &&
              void run(async () => {
                await accepted(await saveConfiguration(draft))
                setMessage('Settings saved successfully.')
                onSaved()
              })
            }
          >
            <Save size={16} aria-hidden="true" />
            {busy ? 'Working…' : 'Apply settings'}
          </button>
        </div>
      </div>
    </section>
  )
}
