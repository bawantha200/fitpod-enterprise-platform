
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
    wallet: 6400,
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
    wallet: 3200,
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
    wallet: 1500,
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
    wallet: 800,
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
    wallet: 0,
    history: [
      { id: 'FP-1037', date: '26 Oct', status: 'Cancelled' },
    ],
  },
];

export const roleOptions = [
  'Customer',
  'Administrator',
  'Cafe manager',
  'Cafe staff',
];

export const roleAccess = [
  {
    role: 'Administrator',
    description: 'Full operational access',
  },
  {
    role: 'Cafe manager',
    description: 'Menu, stock and cafe reports',
  },
  {
    role: 'Cafe staff',
    description: 'POS and order queue only',
  },
];
