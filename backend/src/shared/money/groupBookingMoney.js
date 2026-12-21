// PostgreSQL NUMERIC values arrive as decimal strings. Keep allocation in integer cents.
const toCents = (amount) => {
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(String(amount));
  const cents = match && Number(match[1]) * 100 + Number((match[2] || '').padEnd(2, '0'));
  if (!Number.isSafeInteger(cents) || cents < 0) throw new Error('Invalid LKR amount.');
  return cents;
};

const toDecimal = (cents) => `${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, '0')}`;

const splitGroupTotal = (totalCents, organizerId, invitees) => {
  const ids = [organizerId, ...invitees.slice().sort()];
  const base = Math.floor(totalCents / ids.length);
  const remainder = totalCents % ids.length;
  return ids.map((customerId, index) => ({ customerId, amountCents: base + Number(index < remainder) }));
};

module.exports = { toCents, toDecimal, splitGroupTotal };
