import type { CSVSource } from '@/api/sources'

export type SettingsDestination =
  | 'organization'
  | 'appearance'
  | 'data-integrations'
  | 'users-security'
  | 'access-governance'
  | 'system-maintenance'
  | 'about'
  | 'component-library'

export type OrganizationTab = 'organization' | 'sap-system'
export type AppearanceTab = 'appearance' | 'branding'
export type DataIntegrationsTab = 'data-sources' | 'sap-modules' | 'runtime'
export type UsersSecurityTab = 'users' | 'session' | 'audit'
export type AccessGovernanceTab = 'functional-groups' | 'sod-risks'
export type SystemMaintenanceTab = 'backup' | 'diagnostics' | 'features'

export type SettingsTarget =
  | SettingsDestination
  | 'organization/organization' | 'organization/sap-system' | 'sap-system'
  | 'appearance/appearance' | 'appearance/branding' | 'branding'
  | 'data-integrations/data-sources' | 'data-integrations/sap-modules' | 'data-integrations/runtime'
  | 'data-sources' | 'data-sources/roles' | 'data-sources/role_suffixes' | 'data-sources/role_tcodes' | 'data-sources/users' | 'data-sources/employees' | 'data-sources/sod'
  | 'sap-modules' | 'runtime' | 'runtime-scheduling'
  | 'users-security/users' | 'users-security/session' | 'users-security/audit'
  | 'user-management' | 'session-management' | 'security-audit'
  | 'access-governance/functional-groups' | 'access-governance/sod-risks'
  | 'functional-groups' | 'sod-risks' | 'sod-risk-configuration'
  | 'system-maintenance/backup' | 'system-maintenance/diagnostics' | 'system-maintenance/features'
  | 'backup' | 'backup-restore' | 'diagnostics' | 'health-diagnostics' | 'features'
  // Legacy CSV source targets preserved for backwards compatibility
  | 'roles' | 'role_suffixes' | 'role_tcodes' | 'users' | 'employees' | 'sod'

export interface ResolvedSettingsRoute {
  destination: SettingsDestination
  tab?: string
  importSource?: CSVSource
}

export const SETTINGS_DEFAULT_TAB: Partial<Record<SettingsDestination, string>> = {
  organization: 'organization',
  appearance: 'appearance',
  'data-integrations': 'data-sources',
  'users-security': 'users',
  'access-governance': 'functional-groups',
  'system-maintenance': 'backup',
}

const VALID_TABS: Partial<Record<SettingsDestination, readonly string[]>> = {
  organization: ['organization', 'sap-system'],
  appearance: ['appearance', 'branding'],
  'data-integrations': ['data-sources', 'sap-modules', 'runtime'],
  'users-security': ['users', 'session', 'audit'],
  'access-governance': ['functional-groups', 'sod-risks'],
  'system-maintenance': ['backup', 'diagnostics', 'features'],
}

const CSV_SOURCES = new Set<string>(['roles', 'role_suffixes', 'role_tcodes', 'users', 'employees', 'sod'])

export function isSettingsDestination(value?: string): value is SettingsDestination {
  return (
    value === 'organization' ||
    value === 'appearance' ||
    value === 'data-integrations' ||
    value === 'users-security' ||
    value === 'access-governance' ||
    value === 'system-maintenance' ||
    value === 'about' ||
    value === 'component-library'
  )
}

export function normalizeSettingsTab(destination: SettingsDestination, tab?: string): string | undefined {
  const valid = VALID_TABS[destination]
  if (!valid) return undefined
  if (tab && valid.includes(tab)) return tab
  return SETTINGS_DEFAULT_TAB[destination]
}

export function settingsHref(destination: SettingsDestination = 'organization', tab?: string): string {
  const normalizedTab = normalizeSettingsTab(destination, tab)
  const defaultTab = SETTINGS_DEFAULT_TAB[destination]
  if (normalizedTab && normalizedTab !== defaultTab) return `#/settings/${destination}/${normalizedTab}`
  return `#/settings/${destination}`
}

/**
 * Resolves a Settings route (`#/settings/<seg1>[/<seg2>]`) or internal `settingsTarget` string
 * into its canonical consolidated destination, internal tab, and optional Data Sources CSV source.
 * When `fromUrl` is true, `#/settings/users` resolves to Users & Security (preserving legacy URL aliases);
 * when `fromUrl` is false, legacy target `'users'` from Dashboard/RefreshReport opens Data Sources → User Access.
 */
export function resolveSettingsRoute(
  rawPrimary?: string,
  rawSecondary?: string,
  fromUrl = false
): ResolvedSettingsRoute {
  const parts = (rawPrimary || '').split('/').filter(Boolean)
  const primary = (parts[0] || '').toLowerCase()
  const secondary = (rawSecondary || parts[1] || '').toLowerCase()

  if (!primary) return { destination: 'organization', tab: 'organization' }

  if (primary === 'organization' || primary === 'organization-sap-system') {
    const tab = secondary === 'sap-system' || secondary === 'sap' ? 'sap-system' : 'organization'
    return { destination: 'organization', tab }
  }
  if (primary === 'sap-system') return { destination: 'organization', tab: 'sap-system' }

  if (primary === 'appearance' || primary === 'appearance-branding') {
    const tab = secondary === 'branding' || secondary === 'logo' ? 'branding' : 'appearance'
    return { destination: 'appearance', tab }
  }
  if (primary === 'branding') return { destination: 'appearance', tab: 'branding' }

  if (primary === 'data-integrations') {
    if (secondary === 'sap-modules' || secondary === 'modules') return { destination: 'data-integrations', tab: 'sap-modules' }
    if (secondary === 'runtime' || secondary === 'runtime-scheduling' || secondary === 'scheduling') return { destination: 'data-integrations', tab: 'runtime' }
    return { destination: 'data-integrations', tab: 'data-sources' }
  }
  if (primary === 'data-sources') {
    const importSource = CSV_SOURCES.has(secondary) ? (secondary as CSVSource) : undefined
    return { destination: 'data-integrations', tab: 'data-sources', importSource }
  }
  if (primary === 'roles' || primary === 'employees' || primary === 'sod') {
    return { destination: 'data-integrations', tab: 'data-sources', importSource: primary as CSVSource }
  }
  if (primary === 'users' && !fromUrl) {
    return { destination: 'data-integrations', tab: 'data-sources', importSource: 'users' }
  }
  if (primary === 'sap-modules' || primary === 'modules') {
    return { destination: 'data-integrations', tab: 'sap-modules' }
  }
  if (primary === 'runtime' || primary === 'runtime-scheduling' || primary === 'scheduling') {
    return { destination: 'data-integrations', tab: 'runtime' }
  }

  if (primary === 'users-security' || primary === 'user-management' || (primary === 'users' && fromUrl)) {
    const tab = secondary === 'session' || secondary === 'session-management'
      ? 'session'
      : secondary === 'audit' || secondary === 'security-audit'
        ? 'audit'
        : 'users'
    return { destination: 'users-security', tab }
  }
  if (primary === 'session-management' || primary === 'session') return { destination: 'users-security', tab: 'session' }
  if (primary === 'security-audit' || primary === 'audit') return { destination: 'users-security', tab: 'audit' }

  if (primary === 'access-governance') {
    const tab = secondary === 'sod-risks' || secondary === 'sod' || secondary === 'sod-risk-configuration'
      ? 'sod-risks'
      : 'functional-groups'
    return { destination: 'access-governance', tab }
  }
  if (primary === 'functional-groups') return { destination: 'access-governance', tab: 'functional-groups' }
  if (primary === 'sod-risks' || primary === 'sod-risk-configuration') return { destination: 'access-governance', tab: 'sod-risks' }

  if (primary === 'system-maintenance') {
    if (secondary === 'diagnostics' || secondary === 'health-diagnostics' || secondary === 'health') return { destination: 'system-maintenance', tab: 'diagnostics' }
    if (secondary === 'features') return { destination: 'system-maintenance', tab: 'features' }
    return { destination: 'system-maintenance', tab: 'backup' }
  }
  if (primary === 'backup' || primary === 'backup-restore') return { destination: 'system-maintenance', tab: 'backup' }
  if (primary === 'diagnostics' || primary === 'health-diagnostics' || primary === 'health') return { destination: 'system-maintenance', tab: 'diagnostics' }
  if (primary === 'features') return { destination: 'system-maintenance', tab: 'features' }

  if (primary === 'about' || primary === 'about-authlens') return { destination: 'about' }
  if (primary === 'component-library') return { destination: 'component-library' }

  return { destination: 'organization', tab: 'organization' }
}
