export const mockCustomers = [
  {
    id: 'CU-0248',
    name: 'Nimal Perera',
    email: 'nimal.perera@email.lk',
    phone: '077 123 4567',
    registered: '12 Sep 2026',
    status: 'Active',
    role: 'Customer',
    bookings: 10,
    history: [
      { id: 'FP-1042', date: '02 Nov', status: 'Confirmed' },
      { id: 'FP-1038', date: '30 Oct', status: 'Completed' },
      { id: 'FP-1031', date: '28 Oct', status: 'Cancelled' },
    ],
  },
  {
    id: 'CU-0247',
    name: 'Kavindi Silva',
    email: 'kavindi@email.lk',
    phone: '077 345 1122',
    registered: '15 Sep 2026',
    status: 'Active',
    role: 'Customer',
    bookings: 7,
    history: [
      { id: 'FP-1041', date: '01 Nov', status: 'Confirmed' },
      { id: 'FP-1035', date: '25 Oct', status: 'Completed' },
    ],
  },
  {
    id: 'CU-0246',
    name: 'Sahan Dias',
    email: 'sahan@email.lk',
    phone: '076 441 2030',
    registered: '21 Sep 2026',
    status: 'Active',
    role: 'Customer',
    bookings: 5,
    history: [
      { id: 'FP-1040', date: '31 Oct', status: 'Confirmed' },
    ],
  },
  {
    id: 'CU-0245',
    name: 'Dinuka Jay',
    email: 'dinuka@email.lk',
    phone: '071 456 9001',
    registered: '03 Oct 2026',
    status: 'Active',
    role: 'Customer',
    bookings: 3,
    history: [
      { id: 'FP-1039', date: '29 Oct', status: 'Completed' },
    ],
  },
  {
    id: 'CU-0244',
    name: 'Ruwan Sen',
    email: 'ruwan@email.lk',
    phone: '077 221 4040',
    registered: '07 Oct 2026',
    status: 'Deactivated',
    role: 'Customer',
    bookings: 2,
    history: [
      { id: 'FP-1037', date: '26 Oct', status: 'Cancelled' },
    ],
  },
];

export const methods = {
  google: 'Google',
  password: 'Email/password',
  both: 'Google + email/password',
  unknown: 'Unknown',
};
export const statuses = { ACTIVE: 'Active', SUSPENDED: 'Suspended', DEACTIVATED: 'Deactivated' };
export const actions = { ACTIVE: 'Activate', SUSPENDED: 'Suspend', DEACTIVATED: 'Deactivate', RESET_PASSWORD: 'Reset password' };
export const initial = {
  search: '',
  status: '',
  type: '',
  method: '',
  sort: 'registered',
  direction: 'desc',
  page: 1,
  limit: 10,
};
export const verification = (value) =>
  ({ verified: 'Verified', unverified: 'Unverified' })[value?.toLowerCase()] ?? 'Unknown';
export const date = (value) =>
  value ? new Date(value).toLocaleDateString('en-GB', { timeZone: 'Asia/Colombo' }) : 'Unavailable';
export async function customers(session, path, options = {}) {
  try {
    const { data } = await session.request({ path: '/users' + path, ...options });
    if (data?.success !== true || !data.data) throw new Error();
    return data.data;
  } catch (error) {
    throw new Error(
      {
        400: 'Check the request and try again.',
        401: 'Log in again to continue.',
        403: 'You do not have access to this operation.',
        404: 'Customer or service unavailable.',
        409: 'The account changed. Close and reopen the details.',
        429: 'Too many requests. Try again shortly.',
      }[error.status] ?? 'Unable to complete the request. Please try again.',
      { cause: error },
    );
  }
}
