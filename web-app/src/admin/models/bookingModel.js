export const mockBookings = [
  { id: 'FP-1042', customer: 'Nimal Perera', date: '2026-11-02', start: '18:30', end: '20:00', type: 'group', participants: 4, total: 3600, payment: 'paid', status: 'confirmed' },
  { id: 'FP-1041', customer: 'Kavindi Silva', date: '2026-11-02', start: '16:00', end: '18:00', type: 'individual', participants: 1, total: 4800, payment: 'paid', status: 'confirmed' },
  { id: 'FP-1040', customer: 'Sahan Dias', date: '2026-11-02', start: '09:00', end: '11:00', type: 'group', participants: 2, total: 4800, payment: 'paid', status: 'confirmed' },
  { id: 'FP-1039', customer: 'Dinuka Jay', date: '2026-11-01', start: '18:00', end: '19:00', type: 'individual', participants: 1, total: 2400, payment: 'paid', status: 'confirmed' },
  { id: 'FP-1038', customer: 'Nimal Perera', date: '2026-10-30', start: '17:00', end: '18:30', type: 'individual', participants: 1, total: 3600, payment: 'paid', status: 'completed' },
  { id: 'FP-1031', customer: 'Nimal Perera', date: '2026-10-28', start: '08:00', end: '09:00', type: 'individual', participants: 1, total: 2400, payment: 'refund_requested', status: 'cancelled' },
];

export const statusOptions = [
  { value: 'all', label: 'All statuses' },
  { value: 'confirmed', label: 'Confirmed' },
  { value: 'completed', label: 'Completed' },
  { value: 'cancelled', label: 'Cancelled' },
];

export const typeOptions = [
  { value: 'all', label: 'Individual + Group' },
  { value: 'individual', label: 'Individual' },
  { value: 'group', label: 'Group' },
];

export const paymentOptions = [
  { value: 'all', label: 'All payments' },
  { value: 'paid', label: 'Paid' },
  { value: 'pending', label: 'Pending' },
  { value: 'refund_requested', label: 'Refund requested' },
];

// How each payment value is shown in the table
export const paymentDisplay = {
  paid: { label: 'Paid', tone: 'green' },
  pending: { label: 'Pending', tone: 'amber' },
  refund_requested: { label: 'Refund requested', tone: 'amber' },
};

export const groupMembers = {
  'FP-1042': [
    { name: 'Nimal Perera', status: 'Accepted', paid: 900 },
    { name: 'Kavindi Silva', status: 'Accepted', paid: 900 },
    { name: 'Sahan Dias', status: 'Accepted', paid: 900 },
    { name: 'Dinuka Jay', status: 'Accepted', paid: 900 },
  ],
};