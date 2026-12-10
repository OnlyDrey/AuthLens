/**
 * Helpers for presenting raw SAP lock metadata (USER_LOCK_RAW) as secondary technical information.
 * Preserves the original raw string without numeric conversion so values such as "0" are never
 * treated as missing.
 */
export function extractRawLockValues(
  accounts: readonly { user_lock_raw?: string | null }[] | undefined | null,
): string[] {
  if (!accounts?.length) return []
  const seen = new Set<string>()
  const values: string[] = []
  for (const account of accounts) {
    const raw = account?.user_lock_raw
    if (typeof raw !== 'string') continue
    const trimmed = raw.trim()
    if (trimmed.length === 0 || seen.has(trimmed)) continue
    seen.add(trimmed)
    values.push(trimmed)
  }
  return values
}

export function formatRawLockSummary(
  accounts: readonly { user_lock_raw?: string | null }[] | undefined | null,
): string | null {
  const values = extractRawLockValues(accounts)
  return values.length > 0 ? values.join(', ') : null
}
