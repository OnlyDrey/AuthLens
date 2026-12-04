/** One counting rule for role review progress (BUG-07 / R5-08 / R5-09), shared by the review panel ("Roles 8/16") and the user profile, so both always agree.
 * A row counts as reviewed when the server's review coverage says so (current decisions only: invalidated or outdated decisions are not
 * reviewed), or, for older responses without coverage, when its current decision is a completed outcome. "Removal required" is a completed
 * review recommending removal; it is not a confirmed removal in SAP. Investigate and Pending are not completed reviews. */
export const DECIDED = new Set(['Approved', 'Keep', 'Accepted', 'Conditional', 'Removal required', 'Rejected'])

export const ROLE_REVIEW_STATUS_LABELS = {
  validated: 'Validated',
  removal: 'Removal recommended',
  investigating: 'Under investigation',
  pending: 'Pending',
} as const

export function formatReviewStatusCount(count: number, label: string): string {
  return `${count.toLocaleString()} - ${label}`
}

export type RoleReviewScope = 'business' | 'release' | 'other'

export interface Reviewable {
  decision?: string
  acceptance?: string
  review_coverage?: { reviewed?: boolean }
  scope?: RoleReviewScope
  role?: string
}

export const isReviewed = (row: Reviewable) => row.review_coverage?.reviewed ?? DECIDED.has((row.decision ?? row.acceptance) as string)

export const progressOf = (rows: Reviewable[]) => rows.filter(isReviewed).length

/** Canonical role category classification (R5-08): uses backend RoleNames.Scope when supplied, with identical ZC:/ZO: prefix fallback. */
export function classifyRoleReviewScope(row: Pick<Reviewable, 'scope' | 'role'>): RoleReviewScope {
  if (row.scope === 'business' || row.scope === 'release' || row.scope === 'other') return row.scope
  const normalized = (row.role ?? '').trim().toUpperCase()
  if (normalized.startsWith('ZC:')) return 'business'
  if (normalized.startsWith('ZO:')) return 'release'
  return 'other'
}

export interface AssignmentProgressSummary {
  total: number
  reviewed: number
  /** Canonical count of assignments kept/validated (persisted decision value remains "Keep"). */
  validated: number
  /** Backward-compatible alias for validated. */
  kept: number
  removal: number
  investigating: number
  pending: number
}

/** Role assignment progress with the outcome breakdown the profile shows. Status counts reconcile cleanly to total. */
export function assignmentProgress(rows: Reviewable[]): AssignmentProgressSummary {
  const reviewed = rows.filter(isReviewed)
  const outcome = (value: string) => reviewed.filter((row) => row.decision === value).length
  const validated = outcome('Keep')
  const removal = outcome('Removal required')
  const investigating = rows.filter((row) => !isReviewed(row) && row.decision === 'Investigate').length
  const pending = Math.max(0, rows.length - reviewed.length - investigating)
  return {
    total: rows.length,
    reviewed: reviewed.length,
    validated,
    kept: validated,
    removal,
    investigating,
    pending,
  }
}

export function partitionRoleReviewProgress<T extends Reviewable>(rows: T[]) {
  const business: T[] = []
  const release: T[] = []
  const other: T[] = []
  for (const row of rows) {
    const scope = classifyRoleReviewScope(row)
    if (scope === 'business') business.push(row)
    else if (scope === 'release') release.push(row)
    else other.push(row)
  }
  return {
    all: assignmentProgress(rows),
    business: assignmentProgress(business),
    release: assignmentProgress(release),
    other: assignmentProgress(other),
  }
}
