import { useQuery } from '@tanstack/react-query'
import { ClipboardCheck, ExternalLink, X } from 'lucide-react'
import { emptyFilters, scopeParams, sod, type Subject } from '@/api/sod'
import { Button } from '@/components/Shared/Button'
import { SegmentedProgress } from '@/components/Shared/Charts'
import { StatusBadge } from '@/components/Shared/Presentation'
import { useSodReviewAction } from '@/hooks/useSodReviewNavigation'
import { useViewHistory } from '@/hooks/useViewHistory'
import {
  formatReviewStatusCount,
  partitionRoleReviewProgress,
  ROLE_REVIEW_STATUS_LABELS,
  type AssignmentProgressSummary,
} from '@/lib/reviewProgress'

function RoleCategoryProgress({
  title,
  emptyMessage,
  progress,
}: {
  title: string
  emptyMessage: string
  progress: AssignmentProgressSummary
}) {
  const pct = progress.total > 0 ? `${Math.round((progress.reviewed / progress.total) * 100)}%` : '0%'
  const segments = [
    { key: 'validated', label: ROLE_REVIEW_STATUS_LABELS.validated, value: progress.validated, tone: 'success' as const },
    { key: 'removal', label: ROLE_REVIEW_STATUS_LABELS.removal, value: progress.removal, tone: 'error' as const },
    ...(progress.investigating > 0
      ? [{ key: 'investigating', label: ROLE_REVIEW_STATUS_LABELS.investigating, value: progress.investigating, tone: 'warning' as const }]
      : []),
    { key: 'pending', label: ROLE_REVIEW_STATUS_LABELS.pending, value: progress.pending, tone: 'neutral' as const },
  ]

  return (
    <div className="grid gap-1.5" aria-label={title}>
      {progress.total === 0 ? (
        <div className="grid gap-1">
          <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs">
            <span className="font-medium text-[var(--text)]">{title}</span>
            <span className="text-[var(--muted)] tabular-nums">0 / 0 reviewed · 0%</span>
          </div>
          <p className="ui-description">{emptyMessage}</p>
        </div>
      ) : (
        <SegmentedProgress
          label={title}
          summary={`${progress.reviewed.toLocaleString()} / ${progress.total.toLocaleString()} reviewed`}
          percent={pct}
          total={progress.total}
          segments={segments}
          detail={
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="chart-segmented-legend">
                <span className="chart-swatch" data-tone="success" aria-hidden="true" />
                {formatReviewStatusCount(progress.validated, ROLE_REVIEW_STATUS_LABELS.validated)}
              </span>
              <span className="chart-segmented-legend">
                <span className="chart-swatch" data-tone="error" aria-hidden="true" />
                {formatReviewStatusCount(progress.removal, ROLE_REVIEW_STATUS_LABELS.removal)}
              </span>
              {progress.investigating > 0 && (
                <span className="chart-segmented-legend">
                  <span className="chart-swatch" data-tone="warning" aria-hidden="true" />
                  {formatReviewStatusCount(progress.investigating, ROLE_REVIEW_STATUS_LABELS.investigating)}
                </span>
              )}
              <span className="chart-segmented-legend">
                <span className="chart-swatch" data-tone="neutral" aria-hidden="true" />
                {formatReviewStatusCount(progress.pending, ROLE_REVIEW_STATUS_LABELS.pending)}
              </span>
            </div>
          }
        />
      )}
    </div>
  )
}

/**
 * BUG-07 / USR-01 / R5-08 / R5-09: compact role review summary card on User Details, backed by the same subject query and
 * canonical backend role scope as the review panel. Separates Business Roles (ZC:*) and Release Roles (ZO:*), shows Other Roles
 * whenever present, and uses count-first "N - Validated" status formatting while preserving persisted "Keep" decision contracts.
 */
export function UserReviewProgress({ username }: { username: string }) {
  const review = useSodReviewAction(username)
  const { view } = useViewHistory(), context = view.sodContext || 'current'
  const params = scopeParams(context, emptyFilters, { user: username.trim().toUpperCase() })
  const query = useQuery({ queryKey: ['sod-subject', params.toString()], enabled: !!review, queryFn: () => sod<Subject>('/api/sod/subject', params) })
  if (!review || !query.data?.overview) return null
  const { all, business, release, other } = partitionRoleReviewProgress(query.data.overview.assignments || [])
  return (
    <section aria-label="Role review progress" className="profile-group profile-review-card">
      <div className="profile-group-header">
        <h2>
          <ClipboardCheck size={18} aria-hidden="true" />
          Role review
          {query.data.frozen && <StatusBadge tone="info">Frozen snapshot</StatusBadge>}
        </h2>
        <Button size="compact" variant={review.active ? 'secondary' : 'primary'} aria-pressed={review.active} onClick={() => review.toggle()}>
          {review.active ? <X size={14} aria-hidden="true" /> : <ExternalLink size={14} aria-hidden="true" />}
          {review.active ? 'Close review' : 'Open review'}
        </Button>
      </div>
      {all.total === 0 ? (
        <p className="ui-description">No reviewable role assignments in this context.</p>
      ) : (
        <div className="grid gap-3">
          <RoleCategoryProgress
            title="Business Roles reviewed"
            emptyMessage="No reviewable Business Roles (ZC:*) in this context."
            progress={business}
          />
          <RoleCategoryProgress
            title="Release Roles reviewed"
            emptyMessage="No reviewable Release Roles (ZO:*) in this context."
            progress={release}
          />
          {other.total > 0 && (
            <RoleCategoryProgress
              title="Other Roles reviewed"
              emptyMessage="No reviewable Other Roles in this context."
              progress={other}
            />
          )}
          {all.removal > 0 && (
            <p className="ui-description">Removal recommendations do not automatically remove access in SAP.</p>
          )}
        </div>
      )}
    </section>
  )
}
