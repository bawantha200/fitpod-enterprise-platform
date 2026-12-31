export const approvalOperations = {
  promote: 'Promote to Super Admin',
  demote: 'Demote to System Admin',
  suspend: 'Suspend Super Admin',
  reactivate: 'Reactivate Super Admin',
  reset: 'Reset Super Admin credentials',
  'revoke-sessions': 'Revoke Super Admin sessions',
};

export function availableApprovalRequests(account, capability, actor) {
  if (!capability?.approvals || !actor || account.id === actor || !(account.eligibleApprovers >= 2)
    || !account.version || !['ACTIVE','SUSPENDED'].includes(account.status)
    || (account.setup && account.setup.status !== 'COMPLETE')) return [];
  if (account.role === 'SYSTEM_ADMIN') return account.status === 'ACTIVE' && account.credentialUsable && !account.reset ? ['promote'] : [];
  if (account.role !== 'SUPER_ADMIN') return [];
  const operations = [];
  if (account.credentialUsable && !account.reset) {
    operations.push(...(account.status === 'ACTIVE' ? ['demote','suspend','revoke-sessions'] : ['reactivate']));
  }
  if (capability.reset && (account.credentialUsable || account.reset)) operations.push('reset');
  return operations;
}

export function availableApprovalDecisions(record, capability, actor) {
  if (!capability?.approvals || !actor || actor === record.targetId || record.state !== 'pending') return [];
  if (actor === record.requesterId) return ['cancel'];
  const allowed = ['reject'];
  if (record.eligibleApprovers >= 2 && (record.operation !== 'reset' || capability.reset)) allowed.unshift('approve');
  return allowed;
}
