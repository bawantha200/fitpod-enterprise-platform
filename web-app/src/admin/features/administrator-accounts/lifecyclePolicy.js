export const lifecycleActions = {
  profile: { label: 'Edit profile' },
  suspend: { label: 'Suspend account', description: 'Signs this account out and prevents it from signing in.' },
  reactivate: { label: 'Reactivate account', description: 'Allows a new sign-in. Previously revoked sessions stay revoked.' },
  reset: { label: 'Reset credentials', description: 'Immediately locks the current password and signs out active sessions. The reset link expires after 15 minutes.' },
  'revoke-sessions': { label: 'Revoke all sessions', description: 'Signs this account out on all devices. The account can sign in again.' },
};

export const lifecycleReasons = ['Access review', 'Employment change', 'Operator request'];
export const resetReasons = ['Credential recovery', 'Suspected exposure'];

export function availableLifecycleActions(account, capability, actorId) {
  if (!capability?.lifecycle || account.role !== 'SYSTEM_ADMIN' || account.id === actorId || !account.version
    || !['ACTIVE', 'SUSPENDED'].includes(account.status)) return [];
  const allowed = ['profile'];
  if (account.setup && account.setup.status !== 'COMPLETE') return allowed;
  if (capability.reset && (account.credentialUsable || account.reset)) allowed.push('reset');
  if (!account.credentialUsable || account.reset) return allowed;
  if (account.status === 'ACTIVE') allowed.push('suspend', 'revoke-sessions');
  else allowed.push('reactivate');
  return allowed;
}
