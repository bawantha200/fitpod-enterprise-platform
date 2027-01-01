const statuses = new Set(['PENDING', 'SUCCESS', 'FAILED', 'CANCELLED', 'EXPIRED']);
const providerOutcomes = new Map([
  ['0', 'PENDING'], ['2', 'SUCCESS'], ['-1', 'CANCELLED'], ['-2', 'FAILED'], ['-3', 'CHARGEBACK'],
]);

function payhereOutcome(code) {
  return providerOutcomes.get(String(code)) ?? null;
}

function canonicalStatus(status) {
  return statuses.has(status) ? status : null;
}

function canApplyPayhereOutcome(current, outcome) {
  if (!canonicalStatus(current) || !canonicalStatus(outcome) || outcome === 'PENDING' || outcome === 'EXPIRED') return false;
  return current === 'PENDING' || (current !== 'SUCCESS' && outcome === 'SUCCESS');
}

module.exports = { canonicalStatus, payhereOutcome, canApplyPayhereOutcome };
