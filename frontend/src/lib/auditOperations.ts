const AUDIT_OPERATION_LABELS: Record<string, string> = {
  'bootstrap.issued': 'Bootstrap code issued',
  'bootstrap.rejected': 'Bootstrap activation rejected',
  'bootstrap.completed': 'Initial administrator activated',
  'recovery.issued': 'Recovery code issued',
  'recovery.rejected': 'Recovery code rejected',
  'recovery.completed': 'Administrator recovery completed',
  'user.create': 'Account created',
  'user.update': 'Account updated',
  'user.delete': 'Account deleted',
  'session.login': 'Signed in',
  'session.login_denied': 'Sign-in denied',
  'session.logout': 'Signed out',
  'session.logout_all': 'Signed out of all sessions',
  'session.logout_others': 'Signed out of other sessions',
  'session.revoke': 'Sessions revoked',
  'password.change': 'Password changed',
  'password.reset_requested': 'Password reset code issued',
  'password.reset_completed': 'Password reset completed',
  'profile.update': 'Profile updated',
  'policy.update': 'Session policy updated',
  'policy.session_inactivity_update': 'Inactivity timeout updated',
  'system.access_scope_migration': 'SAP User Group access scope migrated',
  'backup.reauthenticated': 'Backup key reauthentication succeeded',
  'backup.reauthentication_denied': 'Backup key reauthentication denied',
  'backup.key_verification_authorized': 'Backup key verification authorized',
}

/** Readable display label for known security audit operation identifiers with a safe fallback for unknown IDs (BUG-08). */
export function describeAuditOperation(operation: string): string {
  if (!operation) return 'Unknown event'
  if (AUDIT_OPERATION_LABELS[operation]) return AUDIT_OPERATION_LABELS[operation]
  const cleaned = operation.replace(/[._-]+/g, ' ').trim()
  return cleaned ? cleaned.charAt(0).toUpperCase() + cleaned.slice(1) : operation
}
