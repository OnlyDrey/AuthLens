import { useQuery } from '@tanstack/react-query'
import { ClipboardCheck, ExternalLink, X } from 'lucide-react'
import { emptyFilters, scopeParams, sod, type Subject } from '@/api/sod'
import { Button } from '@/components/Shared/Button'
import { SegmentedProgress } from '@/components/Shared/Charts'
import { StatusBadge } from '@/components/Shared/Presentation'
import { useSodReviewAction } from '@/hooks/useSodReviewNavigation'
import { useViewHistory } from '@/hooks/useViewHistory'
import { assignmentProgress } from '@/lib/reviewProgress'

/**
 * BUG-07 / USR-01: compact role review summary card on User Details, backed by the same subject query and assignmentProgress rule as the review
 * panel. Uses shared SegmentedProgress and crisp metrics while preserving the distinction between removal recommendations and SAP removal.
 */
export function UserReviewProgress({ username }: { username: string }) {
  const review = useSodReviewAction(username)
  const { view } = useViewHistory(), context = view.sodContext || 'current'
  const params = scopeParams(context, emptyFilters, { user: username.trim().toUpperCase() })
  const query = useQuery({ queryKey: ['sod-subject', params.toString()], enabled: !!review, queryFn: () => sod<Subject>('/api/sod/subject', params) })
  if (!review || !query.data?.overview) return null
  const progress = assignmentProgress(query.data.overview.assignments || [])
  const pct = progress.total > 0 ? `${Math.round((progress.reviewed / progress.total) * 100)}%` : undefined
  const segments = [
    { key: 'kept', label: 'Kept', value: progress.kept, tone: 'success' as const },
    { key: 'removal', label: 'Removal recommended', value: progress.removal, tone: 'error' as const },
    ...(progress.investigating > 0 ? [{ key: 'investigating', label: 'Under investigation', value: progress.investigating, tone: 'warning' as const }] : []),
    { key: 'pending', label: 'Pending', value: progress.pending, tone: 'neutral' as const },
  ]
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
      {progress.total === 0 ? (
        <p className="ui-description">No reviewable role assignments in this context.</p>
      ) : (
        <div className="grid gap-2">
          <SegmentedProgress
            label="Reviewed roles"
            summary={`${progress.reviewed} / ${progress.total} reviewed`}
            percent={pct}
            total={progress.total}
            segments={segments}
            detail={
              <>
                <span className="chart-segmented-legend"><span className="chart-swatch" data-tone="success" aria-hidden="true" />Kept {progress.kept}</span>
                <span className="chart-segmented-legend"><span className="chart-swatch" data-tone="error" aria-hidden="true" />Removal recommended {progress.removal}</span>
                {progress.investigating > 0 && (
                  <span className="chart-segmented-legend"><span className="chart-swatch" data-tone="warning" aria-hidden="true" />Investigating {progress.investigating}</span>
                )}
                <span className="chart-segmented-legend"><span className="chart-swatch" data-tone="neutral" aria-hidden="true" />Pending {progress.pending}</span>
              </>
            }
          />
          {progress.removal > 0 && (
            <p className="ui-description">Removal recommendations do not automatically remove access in SAP.</p>
          )}
        </div>
      )}
    </section>
  )
}
