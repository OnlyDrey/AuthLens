import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  CheckCircle2,
  FolderCheck,
  FolderOpen,
  FolderPlus,
  HardDrive,
  Network,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Trash2,
} from 'lucide-react'
import {
  approvedFolders,
  approveFolder,
  browseHost,
  isNetworkPath,
  revokeFolder,
  type ApprovedFolderDependency,
} from '@/api/hostFiles'
import { ApiError } from '@/api/client'
import { Button } from '@/components/Shared/Button'
import { Checkbox, FormField, Input } from '@/components/Shared/Controls'
import { Dialog } from '@/components/Shared/Dialog'
import { InfoTip } from '@/components/Shared/InfoTip'
import { Notification } from '@/components/Shared/Notification'
import { DataTable, StatusBadge } from '@/components/Shared/Presentation'
import { HostFilePicker } from './HostFilePicker'

interface AccessCheckResult {
  state: 'checking' | 'ok' | 'error'
  message: string
  category?: string
}

/**
 * SET-07: Discoverable Approved Folders administration under Settings > Data Sources.
 * Reuses existing /api/server/sources/roots and /api/server/sources/browse endpoints
 * without weakening host path validation, service-identity access checks or file authorization.
 */
export function ApprovedFoldersAdmin({
  canAdmin,
  onSelectSource,
}: {
  canAdmin: boolean
  onSelectSource?: (source: 'roles' | 'users' | 'employees' | 'sod') => void
}) {
  const qc = useQueryClient()
  const rootsQuery = useQuery({
    queryKey: ['host-approved-folders'],
    queryFn: approvedFolders,
    enabled: canAdmin,
  })
  const [approveOpen, setApproveOpen] = useState(false)
  const [newPath, setNewPath] = useState('')
  const [confirmed, setConfirmed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [formError, setFormError] = useState('')
  const [banner, setBanner] = useState<{ tone: 'success' | 'error' | 'info'; text: string } | null>(null)
  const [revokeTarget, setRevokeTarget] = useState<string | null>(null)
  const [browseTarget, setBrowseTarget] = useState<string | null>(null)
  const [checks, setChecks] = useState<Record<string, AccessCheckResult>>({})

  const invalidate = async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ['host-approved-folders'] }),
      qc.invalidateQueries({ queryKey: ['host-locations'] }),
      qc.invalidateQueries({ queryKey: ['server-source'] }),
    ])
  }

  const checkAccess = async (path: string) => {
    setChecks((prev) => ({ ...prev, [path]: { state: 'checking', message: 'Checking access…' } }))
    try {
      const listing = await browseHost(path)
      const csvCount = listing.entries.filter((e) => e.kind === 'file' && e.supported).length
      const folderCount = listing.entries.filter((e) => e.kind === 'directory').length
      setChecks((prev) => ({
        ...prev,
        [path]: {
          state: 'ok',
          message: `Accessible (${csvCount} CSV file${csvCount === 1 ? '' : 's'}, ${folderCount} subfolder${folderCount === 1 ? '' : 's'})`,
        },
      }))
    } catch (e) {
      const category = e instanceof ApiError ? (e.body as { category?: string } | undefined)?.category : undefined
      const detail = e instanceof Error ? e.message : 'Folder could not be checked from the AuthLens server.'
      setChecks((prev) => ({
        ...prev,
        [path]: { state: 'error', message: detail, category },
      }))
    }
  }

  const submitApprove = async () => {
    const trimmed = newPath.trim()
    if (!trimmed || !confirmed) return
    setBusy(true)
    setFormError('')
    try {
      const result = await approveFolder(trimmed)
      await invalidate()
      setApproveOpen(false)
      setNewPath('')
      setConfirmed(false)
      setBanner({
        tone: 'success',
        text: `Folder approved for browsing: ${result.path}. No source files were imported or modified.`,
      })
    } catch (e) {
      setFormError(e instanceof Error ? e.message : 'Folder could not be approved.')
    } finally {
      setBusy(false)
    }
  }

  const submitRevoke = async () => {
    if (!revokeTarget) return
    setBusy(true)
    try {
      await revokeFolder(revokeTarget)
      await invalidate()
      setChecks((prev) => {
        const next = { ...prev }
        delete next[revokeTarget]
        return next
      })
      setBanner({
        tone: 'info',
        text: `Approval revoked for ${revokeTarget}. Existing datasets, snapshots and saved configurations were preserved.`,
      })
      setRevokeTarget(null)
    } catch (e) {
      setBanner({
        tone: 'error',
        text: e instanceof Error ? e.message : 'Folder approval could not be revoked.',
      })
      setRevokeTarget(null)
    } finally {
      setBusy(false)
    }
  }

  if (!canAdmin) {
    return (
      <section className="settings-card space-y-3" aria-label="Approved folders">
        <h2 className="settings-subheading">
          <FolderCheck size={18} aria-hidden="true" />
          Approved Folders
        </h2>
        <p className="text-sm text-[var(--muted)]">
          Administrator privileges are required to view or manage approved server folders.
        </p>
      </section>
    )
  }

  const data = rootsQuery.data
  const approved = data?.approved ?? []
  const operatorRoots = data?.operator_roots ?? []
  const dependencies = data?.dependencies ?? {}
  const maxRoots = data?.max ?? 24
  const hostName = data?.host || 'AuthLens server'

  const allFolders: { path: string; kind: 'approved' | 'operator'; network: boolean; deps: ApprovedFolderDependency[] }[] = [
    ...approved.map((path) => ({
      path,
      kind: 'approved' as const,
      network: isNetworkPath(path),
      deps: dependencies[path] ?? [],
    })),
    ...operatorRoots
      .filter((path) => !approved.some((a) => a.toLowerCase() === path.toLowerCase()))
      .map((path) => ({
        path,
        kind: 'operator' as const,
        network: isNetworkPath(path),
        deps: dependencies[path] ?? [],
      })),
  ]

  return (
    <div className="space-y-4">
      <section className="settings-card space-y-4" aria-label="Approved folders">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1 min-w-0">
            <h2 className="settings-subheading">
              <FolderCheck size={18} aria-hidden="true" />
              Approved Folders
              <InfoTip label="How approved folders work">
                Approved folders define which host directories and network shares on the AuthLens server administrators may browse when selecting CSV exports. Approving a folder does not grant Windows NTFS/share permissions, does not import data, and remains separate from per-source exact file authorization.
              </InfoTip>
            </h2>
            <p className="text-sm text-[var(--muted)]">
              Host: <strong className="text-[var(--text)]">{hostName}</strong> · {approved.length} of {maxRoots} administrator-approved folders
              {operatorRoots.length > 0 ? ` · ${operatorRoots.length} server-operator root${operatorRoots.length === 1 ? '' : 's'}` : ''}
            </p>
          </div>
          <div className="ui-actions">
            <Button
              size="compact"
              onClick={() => void rootsQuery.refetch()}
              disabled={rootsQuery.isFetching}
            >
              <RefreshCw size={15} aria-hidden="true" />
              Refresh list
            </Button>
            <Button
              variant="primary"
              onClick={() => {
                setFormError('')
                setConfirmed(false)
                setApproveOpen(true)
              }}
              disabled={approved.length >= maxRoots}
            >
              <FolderPlus size={16} aria-hidden="true" />
              Approve folder
            </Button>
          </div>
        </div>

        {banner && (
          <Notification
            variant={banner.tone}
            label="Approved folders update"
            onDismiss={() => setBanner(null)}
          >
            {banner.text}
          </Notification>
        )}

        {rootsQuery.isLoading && <p role="status" className="text-sm text-[var(--muted)]">Loading approved folders…</p>}
        {rootsQuery.isError && (
          <Notification variant="error" label="Approved folders unavailable">
            {rootsQuery.error instanceof Error ? rootsQuery.error.message : 'Could not load approved folders.'}
          </Notification>
        )}

        {!rootsQuery.isLoading && !rootsQuery.isError && allFolders.length === 0 && (
          <div className="saved-templates-empty">
            <p className="text-sm text-[var(--muted)]">
              No host or network folders are approved yet. Approve an export folder so administrators can browse CSV files on {hostName}, or continue using browser uploads.
            </p>
          </div>
        )}

        {allFolders.length > 0 && (
          <DataTable caption="Approved server folders" density="compact">
            <thead>
              <tr>
                <th>Folder path</th>
                <th>Scope &amp; type</th>
                <th>Dependent sources</th>
                <th>Service access</th>
                <th className="col-actions">Actions</th>
              </tr>
            </thead>
            <tbody>
              {allFolders.map((item) => {
                const check = checks[item.path]
                return (
                  <tr key={`${item.kind}:${item.path}`}>
                    <td>
                      <code className="host-file-path">{item.path}</code>
                    </td>
                    <td>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <StatusBadge tone={item.kind === 'operator' ? 'info' : 'success'}>
                          {item.kind === 'operator' ? 'Operator root' : 'Admin approved'}
                        </StatusBadge>
                        <StatusBadge tone="neutral">
                          {item.network ? (
                            <><Network size={13} aria-hidden="true" /> Network</>
                          ) : (
                            <><HardDrive size={13} aria-hidden="true" /> Local</>
                          )}
                        </StatusBadge>
                      </div>
                    </td>
                    <td>
                      {item.deps.length > 0 ? (
                        <div className="flex flex-wrap gap-1">
                          {item.deps.map((dep) => (
                            <button
                              key={dep.source}
                              type="button"
                              className="fg-chip fg-chip-interactive"
                              title={dep.path}
                              onClick={() =>
                                onSelectSource?.(dep.source as 'roles' | 'users' | 'employees' | 'sod')
                              }
                            >
                              {dep.name}
                            </button>
                          ))}
                        </div>
                      ) : (
                        <span className="text-xs text-[var(--muted)]">No configured sources</span>
                      )}
                    </td>
                    <td>
                      {!check ? (
                        <span className="text-xs text-[var(--muted)]">Not checked</span>
                      ) : check.state === 'checking' ? (
                        <span className="text-xs text-[var(--muted)]" role="status">Checking…</span>
                      ) : check.state === 'ok' ? (
                        <div className="space-y-0.5">
                          <StatusBadge tone="success">
                            <CheckCircle2 size={13} aria-hidden="true" /> Accessible
                          </StatusBadge>
                          <p className="text-xs text-[var(--muted)]">{check.message}</p>
                        </div>
                      ) : (
                        <div className="space-y-0.5">
                          <StatusBadge tone="error">
                            <ShieldAlert size={13} aria-hidden="true" />
                            {check.category === 'access_denied'
                              ? 'Access denied'
                              : check.category === 'missing'
                                ? 'Not found'
                                : check.category === 'network_unavailable'
                                  ? 'Unavailable'
                                  : 'Check failed'}
                          </StatusBadge>
                          <p className="text-xs text-[var(--muted)]">{check.message}</p>
                        </div>
                      )}
                    </td>
                    <td className="col-actions">
                      <div className="ui-actions justify-end">
                        <Button
                          size="compact"
                          onClick={() => void checkAccess(item.path)}
                          disabled={check?.state === 'checking'}
                        >
                          <ShieldCheck size={14} aria-hidden="true" />
                          Check access
                        </Button>
                        <Button
                          size="compact"
                          onClick={() => setBrowseTarget(item.path)}
                        >
                          <FolderOpen size={14} aria-hidden="true" />
                          Browse
                        </Button>
                        {item.kind === 'approved' ? (
                          <Button
                            size="compact"
                            variant="destructive"
                            onClick={() => setRevokeTarget(item.path)}
                          >
                            <Trash2 size={14} aria-hidden="true" />
                            Revoke
                          </Button>
                        ) : (
                          <span className="text-xs text-[var(--muted)]" title="Managed by server operator via AUTHLENS_SOURCE_ROOTS">
                            Managed by host
                          </span>
                        )}
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </DataTable>
        )}

        <div className="settings-boundary-note">
          <ShieldCheck size={16} aria-hidden="true" className="shrink-0 mt-0.5 text-[var(--accent2)]" />
          <p className="text-xs text-[var(--muted)] m-0">
            <strong>Security boundaries:</strong> Volume roots, network share roots, the AuthLens installation directory, and Windows, Program Files, and user-profile directories cannot be approved. The AuthLens service identity still requires Windows NTFS (and share) read permissions to access any approved folder. Revoking approval never deletes imported data, review snapshots, or saved source configurations.
          </p>
        </div>
      </section>

      {approveOpen && (
        <Dialog
          title="Approve server folder"
          onClose={() => !busy && setApproveOpen(false)}
          footer={
            <>
              <Button onClick={() => setApproveOpen(false)} disabled={busy}>
                Cancel
              </Button>
              <Button
                variant="primary"
                disabled={busy || !newPath.trim() || !confirmed}
                onClick={() => void submitApprove()}
              >
                <FolderCheck size={16} aria-hidden="true" />
                {busy ? 'Approving…' : 'Approve folder'}
              </Button>
            </>
          }
        >
          <div className="space-y-4">
            <p className="text-sm text-[var(--muted)]">
              Approve a specific folder on <strong className="text-[var(--text)]">{hostName}</strong> or a network share for read-only CSV browsing by AuthLens administrators.
            </p>
            <FormField
              label="Host or network folder path"
              description="Use a specific export folder such as D:\Exports\SAP or \\fileserver.domain.local\sap-exports\prod."
            >
              <Input
                value={newPath}
                placeholder="D:\Exports\SAP"
                autoFocus
                onChange={(e) => {
                  setNewPath(e.target.value)
                  if (formError) setFormError('')
                }}
              />
            </FormField>
            <div className="host-file-approval-box">
              <Checkbox
                checked={confirmed}
                onChange={(e) => setConfirmed(e.target.checked)}
              >
                I confirm this folder is an authorized SAP export location on{' '}
                <strong>{hostName}</strong>. Approving it permits administrators to browse this folder and its subfolders, does not grant Windows NTFS/share permissions, and does not import or modify any data.
              </Checkbox>
            </div>
            {formError && (
              <p role="alert" className="text-sm text-[var(--error)]">
                {formError}
              </p>
            )}
          </div>
        </Dialog>
      )}

      {revokeTarget && (
        <Dialog
          title="Revoke folder approval"
          onClose={() => !busy && setRevokeTarget(null)}
          footer={
            <>
              <Button onClick={() => setRevokeTarget(null)} disabled={busy}>
                Cancel
              </Button>
              <Button
                variant="destructive"
                disabled={busy}
                onClick={() => void submitRevoke()}
              >
                <Trash2 size={16} aria-hidden="true" />
                {busy ? 'Revoking…' : 'Revoke approval'}
              </Button>
            </>
          }
        >
          <div className="space-y-3">
            <p className="text-sm">
              Revoke browsing approval for <code className="host-file-path">{revokeTarget}</code>?
            </p>
            {(dependencies[revokeTarget]?.length ?? 0) > 0 && (
              <Notification variant="warning" label="Dependent sources notice">
                Configured sources currently reference files inside this folder:{' '}
                <strong>{dependencies[revokeTarget].map((d) => d.name).join(', ')}</strong>.
                Future refreshes for those sources will stop unless the exact file or another parent folder remains authorized.
              </Notification>
            )}
            <p className="text-sm text-[var(--muted)]">
              Existing imported datasets, review snapshots, and saved source configurations are always preserved and never deleted.
            </p>
          </div>
        </Dialog>
      )}

      {browseTarget && (
        <HostFilePicker
          title={`Browse ${browseTarget}`}
          initialPath={browseTarget}
          readOnly
          onCancel={() => setBrowseTarget(null)}
          onSelect={() => setBrowseTarget(null)}
        />
      )}
    </div>
  )
}
