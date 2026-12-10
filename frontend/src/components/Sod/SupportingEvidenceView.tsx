import { X } from 'lucide-react'
import type { OverviewAssignment, OverviewRisk } from '@/api/sod'
import { IconButton } from '@/components/Shared/Button'
import { AssignmentStatus } from '@/components/Shared/InvestigationNavigation'
import { StatusBadge } from '@/components/Shared/Presentation'
import { RoleIdentifier } from '@/components/Shared/RoleIdentifier'
import { RoleModuleBadge } from '@/components/Shared/RoleModuleBadge'
import { formatDate } from '@/lib/dateFormat'
import { SodPill } from '@/lib/sodAppearance'
import { LifecycleBadge } from './SodShared'

type CommonProps = {
  frozen?: boolean
  describeRole?: (assignment: OverviewAssignment) => string | undefined
  onOpenRole?: (role: string) => void
  onClose?: () => void
}

type ActivityEvidenceProps = CommonProps & {
  mode: 'activity'
  activity: string
  rolesCount: number
  duplicateCoverage: boolean
  tcodes: string[]
  risks: string[]
  assignments: OverviewAssignment[]
}

type RiskEvidenceProps = CommonProps & {
  mode: 'risk'
  risk: OverviewRisk
  allAssignments: OverviewAssignment[]
}

export type SupportingEvidenceProps = ActivityEvidenceProps | RiskEvidenceProps

function sideLabel(side: string, index: number) {
  if (side === 'ACTVT1') return 'Conflict side 1 (ACTVT1)'
  if (side === 'ACTVT2') return 'Conflict side 2 (ACTVT2)'
  return side ? `Conflict side (${side})` : `Conflict side ${index + 1}`
}

function AssignmentEvidenceItem({
  assignment,
  activityName,
  multiActivityNames,
  describeRole,
  onOpenRole,
}: {
  assignment: OverviewAssignment
  activityName?: string
  multiActivityNames?: string[]
  describeRole?: (assignment: OverviewAssignment) => string | undefined
  onOpenRole?: (role: string) => void
}) {
  const description = assignment.role_description || describeRole?.(assignment)
  const activityTcodes =
    (activityName && assignment.supplies?.[activityName]?.length ? assignment.supplies[activityName] : null) ??
    assignment.tcodes ??
    []
  const otherActivities = activityName ? assignment.activities.filter((name) => name !== activityName) : assignment.activities

  return (
    <li className="sod-evidence-item" data-assignment-id={assignment.id}>
      <div className="sod-evidence-item-head">
        <div className="sod-evidence-item-role">
          <div className="flex flex-wrap items-center gap-1.5 min-w-0">
            <RoleModuleBadge catalogueRoles={assignment.catalogue_roles} />
            <RoleIdentifier
              value={assignment.role}
              onOpen={onOpenRole ? () => onOpenRole(assignment.catalogue_roles[0] || assignment.role) : undefined}
              openLabel={`Open catalogue role ${assignment.catalogue_roles[0] || assignment.role}`}
            />
          </div>
          {description && <p className="text-xs text-[var(--text2)] mt-0.5">{description}</p>}
        </div>
        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          {assignment.suffix && <StatusBadge tone="neutral">Suffix: {assignment.suffix}</StatusBadge>}
          <LifecycleBadge value={assignment.decision} />
        </div>
      </div>

      {multiActivityNames && multiActivityNames.length > 1 && (
        <p className="text-xs text-[var(--info-text)]">
          Contributes to {multiActivityNames.length} activities in this risk: {multiActivityNames.join(', ')}
        </p>
      )}

      <dl className="validity-dates sod-evidence-meta">
        <div>
          <dt>SAP user group</dt>
          <dd>{assignment.user_group || 'Unknown'}</dd>
        </div>
        <div>
          <dt>Validity</dt>
          <dd>
            {assignment.interval_status && <AssignmentStatus value={assignment.interval_status} />} {formatDate(assignment.valid_from)} to {formatDate(assignment.valid_to)}
          </dd>
        </div>
        {activityTcodes.length > 0 && (
          <div>
            <dt>Transactions{activityName ? ` (${activityName})` : ''}</dt>
            <dd className="sod-assignment-tcodes font-mono text-xs">{activityTcodes.join(', ')}</dd>
          </div>
        )}
        {assignment.single_roles && assignment.single_roles.length > 0 && (
          <div>
            <dt>Single roles</dt>
            <dd className="sod-assignment-tcodes font-mono text-xs">{assignment.single_roles.join(', ')}</dd>
          </div>
        )}
        {otherActivities.length > 0 && (
          <div>
            <dt>{activityName ? 'Other activities' : 'Activities'}</dt>
            <dd>
              <span className="id-pill-list">
                {otherActivities.map((name) => (
                  <SodPill key={name} kind="activity" value={name} />
                ))}
              </span>
            </dd>
          </div>
        )}
        {assignment.risks.length > 0 && (
          <div>
            <dt>Contributing risks</dt>
            <dd>
              <span className="id-pill-list">
                {assignment.risks.map((riskId) => (
                  <SodPill key={riskId} kind="risk" value={riskId} />
                ))}
              </span>
            </dd>
          </div>
        )}
      </dl>
    </li>
  )
}

/** R5-05 & R5-06: Shared read-only Supporting Evidence component for Activity Review overlap inspection and Risk Review evidence inspection.
 *  Preserves transaction-derived vs effective-SAP-authorization boundaries, historical snapshot integrity, and non-destructive review context. */
export function SupportingEvidenceView(props: SupportingEvidenceProps) {
  if (props.mode === 'activity') {
    const { activity, rolesCount, duplicateCoverage, tcodes, risks, assignments, frozen, describeRole, onOpenRole, onClose } = props
    const distinctRoles = new Set(assignments.map((a) => a.role)).size
    const countSummary =
      assignments.length === distinctRoles
        ? `${rolesCount} contributing role assignment${rolesCount === 1 ? '' : 's'} (${distinctRoles} distinct role${distinctRoles === 1 ? '' : 's'})`
        : `${rolesCount} contributing role assignment${rolesCount === 1 ? '' : 's'} across ${distinctRoles} distinct role${distinctRoles === 1 ? '' : 's'}`

    return (
      <section className="sod-evidence-panel" aria-label={`Supporting evidence for activity ${activity}`}>
        <header className="sod-evidence-header">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <SodPill kind="activity" value={activity} />
            <StatusBadge tone={duplicateCoverage ? 'info' : 'neutral'}>
              {countSummary}
              {duplicateCoverage ? ' · overlapping' : ''}
            </StatusBadge>
          </div>
          {onClose && (
            <IconButton label={`Hide supporting evidence for ${activity}`} variant="ghost" onClick={onClose}>
              <X size={14} aria-hidden="true" />
            </IconButton>
          )}
        </header>

        <p className="text-xs text-[var(--muted)]">
          Role-derived transaction evidence for this activity (not effective SAP authorization).
          {tcodes.length > 0 ? ` Activity transactions: ${tcodes.join(', ')}.` : ''}
          {risks.length > 0 ? ` Associated risks: ${risks.join(', ')}.` : ''}
        </p>
        {frozen && (
          <p className="text-xs text-[var(--info-text)]">
            Frozen historical snapshot evidence: role assignments shown reflect the captured period and are never substituted with live imports.
          </p>
        )}

        {assignments.length === 0 ? (
          <p className="text-xs text-[var(--muted)]">
            Detailed contributing role assignments are not available for this activity in the current snapshot.
          </p>
        ) : (
          <ul className="sod-evidence-list" aria-label={`Contributing role assignments for ${activity}`}>
            {assignments.map((assignment) => (
              <AssignmentEvidenceItem
                key={assignment.id}
                assignment={assignment}
                activityName={activity}
                describeRole={describeRole}
                onOpenRole={onOpenRole}
              />
            ))}
          </ul>
        )}
      </section>
    )
  }

  const { risk, allAssignments, frozen, describeRole, onOpenRole, onClose } = props
  const sideEntries: [string, string[]][] =
    risk.sides && Object.keys(risk.sides).length > 0
      ? Object.entries(risk.sides).sort(([a], [b]) => a.localeCompare(b))
      : risk.activities && risk.activities.length > 0
        ? [['Activities', risk.activities]]
        : []

  const riskActivities = new Set(sideEntries.flatMap(([, names]) => names))
  const assignmentActivitiesInRisk = new Map<string, string[]>()
  for (const assignment of allAssignments) {
    const matched = assignment.activities.filter((name) => riskActivities.has(name))
    if (matched.length > 0) assignmentActivitiesInRisk.set(assignment.id, matched)
  }

  const totalContributingAssignments = new Set(
    allAssignments.filter((a) => a.risks.includes(risk.risk_id) || a.activities.some((act) => riskActivities.has(act))).map((a) => a.id),
  ).size

  return (
    <section className="sod-evidence-panel" aria-label={`Supporting evidence for risk ${risk.risk_id}`}>
      <header className="sod-evidence-header">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <SodPill kind="risk" value={risk.risk_id} />
          {risk.criticality && (
            <StatusBadge tone={risk.criticality.toLowerCase().includes('high') || risk.criticality.toLowerCase().includes('crit') ? 'error' : 'warning'}>
              {risk.criticality}
            </StatusBadge>
          )}
          {risk.category && <StatusBadge tone="neutral">{risk.category}</StatusBadge>}
          <StatusBadge tone="info">
            {totalContributingAssignments} contributing role assignment{totalContributingAssignments === 1 ? '' : 's'}
          </StatusBadge>
        </div>
        {onClose && (
          <IconButton label={`Hide supporting evidence for ${risk.risk_id}`} variant="ghost" onClick={onClose}>
            <X size={14} aria-hidden="true" />
          </IconButton>
        )}
      </header>

      <p className="text-xs text-[var(--text2)]">{risk.display_name || risk.source_text || 'No description in the SoD matrix.'}</p>
      <p className="text-xs text-[var(--muted)]">
        Potential transaction-derived SoD evidence, not effective SAP authorization. Derived review coverage remains separate from formal risk acceptance; no role is recommended for removal automatically.
      </p>
      {frozen && (
        <p className="text-xs text-[var(--info-text)]">
          Frozen historical snapshot evidence: contributing roles and conflict sides reflect the captured period and are never substituted with live imports.
        </p>
      )}

      {sideEntries.length === 0 ? (
        <p className="text-xs text-[var(--muted)]">
          Conflict activity breakdown is not available for this risk in the current snapshot.
        </p>
      ) : (
        <div className="sod-evidence-sides">
          {sideEntries.map(([side, activityNames], idx) => (
            <div key={side} className="sod-evidence-side" aria-label={`${sideLabel(side, idx)} for ${risk.risk_id}`}>
              <h4 className="sod-evidence-side-title">{sideLabel(side, idx)}</h4>
              {activityNames.map((actName) => {
                const contributing = allAssignments.filter((a) => a.activities.includes(actName))
                return (
                  <div key={actName} className="sod-evidence-activity-group">
                    <div className="flex flex-wrap items-center gap-2">
                      <SodPill kind="activity" value={actName} />
                      <span className="text-xs text-[var(--muted)]">
                        {contributing.length} role assignment{contributing.length === 1 ? '' : 's'}
                      </span>
                    </div>
                    {contributing.length === 0 ? (
                      <p className="text-xs text-[var(--muted)]">No contributing role assignment details available for {actName}.</p>
                    ) : (
                      <ul className="sod-evidence-list" aria-label={`Contributing roles for ${actName} in ${risk.risk_id}`}>
                        {contributing.map((assignment) => (
                          <AssignmentEvidenceItem
                            key={`${actName}-${assignment.id}`}
                            assignment={assignment}
                            activityName={actName}
                            multiActivityNames={assignmentActivitiesInRisk.get(assignment.id)}
                            describeRole={describeRole}
                            onOpenRole={onOpenRole}
                          />
                        ))}
                      </ul>
                    )}
                  </div>
                )
              })}
            </div>
          ))}
        </div>
      )}
    </section>
  )
}
