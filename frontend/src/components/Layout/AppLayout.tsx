import { useHeaderHeight } from '@/components/Shared/TableRegion'
import {LocalReviewerProfile} from '@/components/Auth/LocalReviewerProfile'
import {useAuthentication,MyProfile} from '@/components/Auth/Authentication'
import { ApplicationFooter } from '@/components/Shared/ApplicationFooter'
import { Button, IconButton, Tooltip } from '@/components/Shared/Button'
import { Popover } from '@/components/Shared/Popover'
import { Dialog } from '@/components/Shared/Dialog'
import { NavigationPresentation } from '@/components/Shared/Navigation'
import { ExportNotice } from '@/components/Shared/ExportNotice'
import { RefreshBanner } from '@/components/Shared/RefreshReport'
import { useApplicationData } from '@/state/ApplicationData'
import { Notification } from '@/components/Shared/Notification'
import { useHistoryValue, useViewHistory, pageHref } from '@/hooks/useViewHistory'
import { type ReactNode, lazy, Suspense, useEffect, useState, useRef } from 'react'
import { RefreshCw, Sun, Moon, Settings, Loader2, Database, Menu, UserRound, LogOut } from 'lucide-react'
import { useQuery } from '@tanstack/react-query'
import { apiRequest, ApiError, recoverTrustedSession } from '@/api/client'
import { useSession } from '@/api/session'
import { useUiVersionMismatch } from '@/hooks/useUiVersionMismatch'
import { SessionNotice } from './SessionNotice'
import { fetchConfiguration } from '@/api/configuration'
const SettingsView = lazy(() => import('@/components/Settings/SettingsView').then((module) => ({ default: module.SettingsView })))

interface Props {
  navigation: ReactNode
  children: ReactNode
  onDataChanged: () => void
  onNavigateDashboard?: () => void
  isDark: boolean
  onToggleTheme: () => Promise<void>
}

export function AppLayout({
  children,
  navigation,
  onDataChanged,
  onNavigateDashboard,
  isDark,
  onToggleTheme
}: Props) {
  const auth=useAuthentication(),[profileOpen,setProfileOpen]=useState(false)
  const [navigationOpen,setNavigationOpen]=useState(false)
  useEffect(()=>{
    const desktop=window.matchMedia('(min-width: 1024px)')
    const close=()=>setNavigationOpen(false)
    const resize=()=>{if(desktop.matches)close()}
    window.addEventListener('hashchange',close);desktop.addEventListener('change',resize)
    return()=>{window.removeEventListener('hashchange',close);desktop.removeEventListener('change',resize)}
  },[])
  const dataState=useApplicationData()
  const uiMismatch = useUiVersionMismatch()
  const sessionIssue = ['manual', 'failed', 'reconnecting', 'disconnected'].includes(useSession().phase) // SessionNotice owns every connection or session message
  const configurationQuery = useQuery({
    queryKey: ['configuration'], queryFn: fetchConfiguration, retry:false
  })
  const configuration = configurationQuery.data
  const { data: application } = useQuery({
    queryKey: ['application-version'],
    queryFn: () => apiRequest<{ app: string; version: string; mode: string }>('/api/version'),
    staleTime: Infinity
  })
  const organization = configuration?.settings.organization
  const { data: customLogo } = useQuery({
    queryKey: ['logo', configuration?.settings.logo_id],
    queryFn: () => apiRequest<{ data_url: string }>('/api/branding/logo'),
    enabled: Boolean(configuration?.settings.logo_id),
    retry: false,
    staleTime: Infinity
  })
  const [savedFeedback, setSavedFeedback] = useState(false)
  const [accessDeniedNotice, setAccessDeniedNotice] = useState(false)
  const { change: changeView } = useViewHistory()
  const [settingsOpen, setSettingsOpen] = useHistoryValue('settings')
  useEffect(()=>{
    if(!auth.can('admin')&&settingsOpen){
      setAccessDeniedNotice(true)
      changeView({settings:false,settingsTarget:undefined},true)
    }
  },[auth,settingsOpen,changeView])
  // Settings is large but must exist early (it opens itself on first launch and listens for the native bridge). It loads as its own chunk right after the first render instead of inside the entry bundle, and then stays mounted so drafts survive.
  const [settingsMounted, setSettingsMounted] = useState(false)
  useEffect(() => { setSettingsMounted(true) }, [])
  const [dataSourceRequest, setDataSourceRequest] = useState(0)
  const reviewDataSource = () => {
    setDataSourceRequest((request) => request + 1)
    setSettingsOpen(true)
  }
  const [themeBusy, setThemeBusy] = useState(false)
  const busy = dataState.loading
  const [err, setErr] = useState<string | null>(null)

  const refreshLock=useRef(false)
  const [headerNode,setHeaderNode]=useState<HTMLElement|null>(null)
  useHeaderHeight(headerNode) // sticky table heads (TBL-02) sit directly beneath the sticky header
  const handleRefresh = async () => {
    if(refreshLock.current||busy)return
    refreshLock.current=true
    setErr(null)
    try {
      await dataState.refresh()
    } catch (e) {
      setErr(e instanceof ApiError&&e.kind==='session'?null:e instanceof Error ? e.message : 'Refresh failed')
    } finally {refreshLock.current=false}
  }

  return (
    <div className="app-shell transition-colors duration-300">
      {/* Header */}
      <header
        ref={setHeaderNode}
        className="app-header sticky top-0 z-30 shrink-0"
        style={{
          backgroundColor: 'var(--primary)',
          color: 'var(--on-primary)'
        }}
        role="banner"
      >
        <div className="app-header-row max-w-screen-2xl mx-auto px-3 sm:px-4 min-h-[3.5rem] lg:min-h-[4.5rem] flex flex-wrap lg:flex-nowrap items-center justify-between gap-2 lg:gap-3">
          <div className="app-navigation-trigger lg:hidden"><IconButton label="Open navigation" variant="ghost" aria-haspopup="dialog" aria-expanded={navigationOpen} disabled={settingsOpen} onClick={()=>setNavigationOpen(true)}><Menu size={22} aria-hidden="true"/></IconButton></div>
          {/* Brand: clickable organization logo navigating to Dashboard; organization name and system metadata stay non-interactive (RC-BUG-14) */}
          <div className="app-brand">
            <a
              href={pageHref('dashboard')}
              aria-label="Go to Dashboard"
              className="app-brand-logo-link"
              onClick={(event) => {
                if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return
                event.preventDefault()
                onNavigateDashboard?.()
              }}
            >
              <img
                src={
                  organization?.name.trim()
                    ? customLogo?.data_url || '/logo.png'
                    : '/logo.png'
                }
                alt={
                  organization?.name.trim() && customLogo?.data_url
                    ? `${organization.name} logo`
                    : 'AuthLens'
                }
                className="h-12 w-auto max-w-40 object-contain flex-shrink-0"
                onError={(e) => {
                  if (!e.currentTarget.src.endsWith('/logo.png'))
                    e.currentTarget.src = '/logo.png'
                }}
              />
            </a>
            <div className="min-w-0">
              <p
                className="text-[var(--on-primary)] text-md leading-tight font-semibold truncate max-w-[38vw]"
                title={organization?.name.trim() || 'AuthLens'}
              >
                {organization?.name.trim() || 'AuthLens'}
              </p>
              <p
                className="text-[10px] font-semibold tracking-widest uppercase"
                style={{ color: 'var(--on-primary)' }}
              >
                {organization?.platform === 'Other / Custom'
                  ? organization.custom_platform || 'Other / Custom'
                  : organization?.platform || 'SAP S/4HANA'}{' '}
                &middot; {organization?.system_id || 'DEMO'}{' '}
                {organization?.client || '100'}
              </p>
            </div>
          </div>

          <div className="hidden min-w-0 lg:block">{navigation}</div>

          <div className="app-utilities">
            <div><IconButton label={isDark?'Switch to light mode':'Switch to dark mode'} variant="ghost" disabled={themeBusy||settingsOpen} loading={themeBusy} onClick={()=>{setErr(null);setThemeBusy(true);void onToggleTheme().catch(e=>setErr(e instanceof Error?e.message:'Could not save the theme.')).finally(()=>setThemeBusy(false))}}>{!themeBusy&&(isDark?<Sun size={17} aria-hidden="true"/>:<Moon size={17} aria-hidden="true"/>)}</IconButton></div>
            <Tooltip label={auth.session?'My Profile':'Reviewer profile'}><Popover label={auth.session?'My Profile':'Reviewer profile'} triggerLabel={auth.session?'My Profile':'Reviewer profile'} trigger={<UserRound size={20} aria-hidden="true"/>} triggerSize="icon" triggerVariant="ghost" preferredWidth={240} className="ui-popover-menu">
              {close=><div className="grid gap-2"><Button className="justify-start text-left" onClick={()=>{close();setProfileOpen(true)}}><UserRound size={16} aria-hidden="true"/>{auth.session?'Profile & sessions':'Edit reviewer profile'}</Button>{auth.session&&<Button className="justify-start text-left" onClick={()=>{close();void auth.logout().catch(e=>setErr(e instanceof Error?e.message:'Could not sign out.'))}}><LogOut size={16} aria-hidden="true"/>Sign out</Button>}</div>}
            </Popover></Tooltip>
            {auth.can('admin')&&<div><IconButton label="Open settings" tooltip="Settings" variant="ghost" onClick={()=>setSettingsOpen(true)}><Settings size={17} aria-hidden="true"/></IconButton></div>}
            {auth.can('admin')&&<div><IconButton label={busy?'Refreshing data':'Refresh role data from CSV'} tooltip="Refresh data" variant="ghost" disabled={busy||settingsOpen} loading={busy} onClick={()=>void handleRefresh()}>{!busy&&<RefreshCw size={17} aria-hidden="true"/>}</IconButton></div>}
          </div>
        </div>

        {savedFeedback && !settingsOpen && <Notification variant="success" onDismiss={()=>setSavedFeedback(false)}>Settings saved successfully.</Notification>}
        {accessDeniedNotice && !auth.canAdmin && <Notification variant="warning" onDismiss={()=>setAccessDeniedNotice(false)}>Administrator access is required to open Settings and Data Sources &amp; Configuration.</Notification>}
        {err && <Notification variant="error" onDismiss={()=>setErr(null)}>{err}</Notification>}
      </header>

      {sessionIssue && settingsOpen && (
        <div className="w-full max-w-screen-2xl mx-auto px-4 sm:px-6 pt-3 shrink-0">
          <SessionNotice onRetry={() => void configurationQuery.refetch()} retrying={configurationQuery.isFetching} />
        </div>
      )}

      {navigationOpen&&<Dialog title="Navigation" presentation="drawer" footer={null} onClose={()=>setNavigationOpen(false)}>
        <div className="mobile-navigation" onClick={event=>{const target=event.target as HTMLElement;if(target.closest('a[href]'))setNavigationOpen(false)}}>
          <NavigationPresentation.Provider value="drawer">{navigation}</NavigationPresentation.Provider>
        </div>
      </Dialog>}

      {profileOpen&&(auth.session?<MyProfile onClose={()=>setProfileOpen(false)}/>:<LocalReviewerProfile onClose={()=>setProfileOpen(false)}/>)}
      {auth.canAdmin&&(settingsOpen || settingsMounted) && <Suspense fallback={null}>
      <SettingsView
        applicationFooter={<ApplicationFooter version={application?.version} mode={application?.mode} note={organization?.footer}/>}
        open={settingsOpen}
        dataSourceRequest={dataSourceRequest}
        onOpen={() => setSettingsOpen(true)}
        onClose={() => {
          setSettingsOpen(false)
          const target=[...document.querySelectorAll<HTMLButtonElement>('[aria-label="Open settings"],[aria-label="Open navigation"]')].find(button=>button.getClientRects().length>0&&!button.disabled)
          target?.focus()
        }}
        onSaved={() => setSavedFeedback(false)}
        onDataChanged={onDataChanged}
      />
      </Suspense>}
      <div
        className={settingsOpen ? 'hidden' : 'app-scroll-region'}
        data-app-scroll-container={settingsOpen ? undefined : 'true'}
      >
        {sessionIssue && !settingsOpen && (
          <div className="w-full max-w-screen-2xl mx-auto px-4 sm:px-6 pt-3">
            <SessionNotice onRetry={() => void configurationQuery.refetch()} retrying={configurationQuery.isFetching} />
          </div>
        )}
        {configuration?.error && !configuration.loading && !settingsOpen && (
          <div className="w-full max-w-screen-2xl mx-auto px-4 sm:px-6 mt-4">
          <div
            role="alert"
            className="p-4 rounded-lg border border-[var(--warning)] text-[var(--text)] flex flex-wrap items-center gap-3"
          >
            <span className="text-sm mr-auto">{configuration.error}</span>
            {auth.canAdmin && (
              <button
                type="button"
                onClick={reviewDataSource}
                className="settings-secondary-button data-source-action"
              >
                <Database size={16} aria-hidden="true" className="shrink-0"/>
                Review data source
              </button>
            )}
          </div>
          </div>
        )}
        {uiMismatch && (
          <div className="w-full max-w-screen-2xl mx-auto px-4 sm:px-6 mt-4">
            <div role="alert" className="service-notice" data-ui-version-mismatch="true">
              <strong>Application update available.</strong><span>AuthLens was updated on the server. Reload to load the matching interface; unsaved form edits are kept until you reload.</span>
              <button type="button" className="settings-secondary-button" onClick={recoverTrustedSession}>Reload application</button>
            </div>
          </div>
        )}
        {configurationQuery.isError && !sessionIssue && (
          <div className="w-full max-w-screen-2xl mx-auto px-4 sm:px-6 mt-4">
            <div role="alert" className="service-notice">
              <strong>{configurationQuery.error instanceof ApiError&&configurationQuery.error.kind==='session'?'Local session changed.':configurationQuery.error instanceof ApiError&&['authentication','permission'].includes(configurationQuery.error.kind)?'Access needs attention.':'Local service unavailable.'}</strong><span>{configurationQuery.error instanceof Error?configurationQuery.error.message:'The current view is retained. Retry the connection.'}</span>
              <button className="settings-secondary-button" onClick={() => void configurationQuery.refetch()} disabled={configurationQuery.isFetching}>Retry connection</button>
            </div>
          </div>
        )}
        {dataState.loading && !configurationQuery.isError && (
          <div className="w-full max-w-screen-2xl mx-auto px-4 sm:px-6 mt-4">
            <div role="status" className="service-notice">
              <Loader2 size={20} className="animate-spin shrink-0" aria-hidden="true"/>
              <div><h2 className="font-semibold">Loading CSV data…</h2><p className="text-sm text-[var(--muted)]">Previous data remains visible while replacements are validated.{auth.canAdmin ? ' Review or cancel a slow read in Settings.' : ''}</p></div>
              {auth.canAdmin && <button className="settings-secondary-button" onClick={reviewDataSource}>Review data source</button>}
            </div>
          </div>
        )}
        <main
          className="flex-1 min-w-0 max-w-screen-2xl mx-auto w-full px-4 sm:px-6 py-5"
          id="main-content" tabIndex={-1}
        >
          {auth.canAdmin&&dataState.report&&<RefreshBanner report={dataState.report} onDismiss={dataState.dismissReport}/>}
          {children}
        </main>
        <ApplicationFooter version={application?.version} mode={application?.mode} note={organization?.footer}/>
      </div>

      <ExportNotice />
      {!configuration?.loading && !configuration?.error && (
        <p role="status" className="sr-only">
          Ready
        </p>
      )}
    </div>
  )
}
