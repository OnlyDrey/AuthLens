import { lazy, Suspense, useState } from 'react'
import { ChevronRight, UsersRound } from 'lucide-react'
import { Dialog } from './Dialog'
import { useAuthentication } from '@/components/Auth/Authentication'

const GroupMembersDialog = lazy(() => import('@/components/Settings/GroupMembersDialog').then(module => ({ default: module.GroupMembersDialog })))
type Group = { id?: string; name: string; status?: string; needsReview?: boolean }

/** BUG-013 / USR-01: shared Functional Group pills. In default table mode (`wrap = false`), one compact line shows the first group plus a `+X`
 *  overflow pill. In `wrap = true` mode (User details), all assigned groups render as a responsive wrapping collection of the same `.fg-chip` pills. */
export function FunctionalGroupPills({ groups, username, wrap = false }: { groups: Group[]; username: string; wrap?: boolean }) {
  const [open, setOpen] = useState(false), [members, setMembers] = useState<Group | null>(null)
  const { canAdmin } = useAuthentication()
  const label = (group: Group) => group.name + (group.status === 'archived' ? ' (archived)' : '')
  if (!groups.length) return <span className="text-muted">Unassigned</span>
  const renderChip = (group: Group, index: number) => {
    const text = label(group)
    const reviewHint = group.needsReview ? ' — needs review' : ''
    return (
      <span key={group.id || index} role="listitem" className="fg-chip-item">
        {group.id
          ? <button type="button" className="fg-chip" data-needs-review={group.needsReview ? 'true' : undefined} title={`${text}${reviewHint}`} aria-label={`Show members of ${text}${reviewHint}`} onClick={() => setMembers(group)}><span className="fg-chip-label">{text}</span></button>
          : <span className="fg-chip" data-needs-review={group.needsReview ? 'true' : undefined} title={`${text}${reviewHint}`}><span className="fg-chip-label">{text}</span></span>}
      </span>
    )
  }
  const [first] = groups, additional = groups.length - 1
  return <span data-export-value={groups.map(label).join('; ')} className={wrap ? 'fg-chips fg-chips-wrap' : 'fg-chips'} role="list" aria-label={`Functional Groups of ${username}`}>
    {wrap ? groups.map(renderChip) : (
      <>
        {renderChip(first, 0)}
        {additional > 0 && <span role="listitem" className="fg-chip-item fg-chip-item-more">
          <button type="button" className="fg-chip fg-chip-more" title={`${additional} more: ${groups.slice(1).map(label).join(', ')}`} aria-label={`Show all ${groups.length} Functional Groups of ${username}`} onClick={() => setOpen(true)}>+{additional}</button>
        </span>}
      </>
    )}
    {open && <Dialog title={`Functional Groups of ${username}`} size="narrow" onClose={() => setOpen(false)}><ul className="grid gap-1">{groups.map((group, index) => <li key={group.id || index} className="min-w-0">
      {group.id ? <button type="button" className="fg-group-link" aria-label={`Show members of ${label(group)}`} onClick={() => { setOpen(false); setMembers(group) }}><UsersRound size={16} aria-hidden="true" className="shrink-0"/><span className="fg-group-name">{label(group)}</span><ChevronRight size={16} aria-hidden="true" className="shrink-0"/></button>
        : <span className="flex min-w-0 items-start gap-2 px-2 py-1"><UsersRound size={16} aria-hidden="true" className="mt-1 shrink-0"/><span className="fg-group-name">{label(group)}</span></span>}</li>)}</ul></Dialog>}
    {members?.id && <Suspense fallback={null}><GroupMembersDialog group={{ id: members.id, name: members.name, status: members.status === 'archived' ? 'archived' : 'active' }} readOnly={!canAdmin} onClose={() => setMembers(null)} /></Suspense>}
  </span>
}
