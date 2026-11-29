export interface UiVersionMismatch {
  loaded: string
  server: string
}

const ENTRY_ASSET_PATTERN = /^\/assets\/index-[A-Za-z0-9._-]+\.js$/

let mismatch: UiVersionMismatch | null = null
const listeners = new Set<() => void>()

function emit() {
  for (const listener of [...listeners]) listener()
}

/** Reads the content-hashed Vite entry script loaded by this browser tab (null in Vite dev mode). */
export function currentLoadedUiAsset(doc: Document | undefined = typeof document !== 'undefined' ? document : undefined): string | null {
  if (!doc) return null
  const script = doc.querySelector('script[type="module"][src*="/assets/index-"]')
  const src = script?.getAttribute('src')?.trim() ?? ''
  return ENTRY_ASSET_PATTERN.test(src) ? src : null
}

/** Pure check comparing the loaded SPA asset against the server's X-AuthLens-UI-Asset header. */
export function detectUiVersionMismatch(loaded: string | null, serverHeader: string | null): UiVersionMismatch | null {
  const server = serverHeader?.trim() ?? ''
  if (!loaded || !ENTRY_ASSET_PATTERN.test(loaded) || !ENTRY_ASSET_PATTERN.test(server)) return null
  return loaded === server ? null : { loaded, server }
}

/** Observes the X-AuthLens-UI-Asset response header so an open tab immediately detects an in-place Server upgrade (RPT-02). */
export function observeServerUiAsset(serverHeader: string | null, loaded: string | null = currentLoadedUiAsset()): UiVersionMismatch | null {
  const detected = detectUiVersionMismatch(loaded, serverHeader)
  if (!detected) return mismatch
  if (mismatch?.loaded === detected.loaded && mismatch?.server === detected.server) return mismatch
  mismatch = detected
  emit()
  return mismatch
}

export function getUiVersionMismatch(): UiVersionMismatch | null {
  return mismatch
}

export function subscribeUiVersionMismatch(listener: () => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

/** Test-only reset for isolated unit tests. */
export function resetUiVersionState() {
  mismatch = null
  emit()
}

export const SUPPORTED_REPORT_CATALOG_VERSION = 2
const VALID_REPORT_VIEWS = new Set<string>(['review', 'access', 'sod', 'evidence', 'templates'])

/** Validates the backend /api/reports/availability payload so schema or version mismatches never silently render a blank workspace (RPT-02). */
export function validateReportAvailability(payload: unknown): { valid: boolean; reason: string | null } {
  if (!payload || typeof payload !== 'object') {
    return { valid: false, reason: 'The server returned an invalid report availability response.' }
  }
  const candidate = payload as {
    catalog_version?: unknown
    pages?: unknown
    reports?: unknown
  }
  if (candidate.catalog_version !== undefined && candidate.catalog_version !== SUPPORTED_REPORT_CATALOG_VERSION) {
    return {
      valid: false,
      reason: `This browser tab expects report catalog v${SUPPORTED_REPORT_CATALOG_VERSION}, but the server reported v${String(candidate.catalog_version)}. Reload to load the matching application version.`,
    }
  }
  if (!Array.isArray(candidate.pages) || !Array.isArray(candidate.reports)) {
    return { valid: false, reason: 'The report catalog payload is missing required pages or report definitions.' }
  }
  for (const page of candidate.pages) {
    if (typeof page !== 'string' || !VALID_REPORT_VIEWS.has(page)) {
      return { valid: false, reason: `The server offered an unsupported report section ("${String(page)}"). Reload to load the matching application version.` }
    }
  }
  for (const entry of candidate.reports as Record<string, unknown>[]) {
    if (
      !entry
      || typeof entry !== 'object'
      || typeof entry.id !== 'string'
      || !entry.id
      || typeof entry.title !== 'string'
      || !entry.title
      || typeof entry.page !== 'string'
      || !Array.isArray(entry.formats)
      || !Array.isArray(entry.contexts)
      || !Array.isArray(entry.datasets)
    ) {
      return { valid: false, reason: 'One or more report definitions returned by the server do not match this client version. Reload to update.' }
    }
  }
  return { valid: true, reason: null }
}
