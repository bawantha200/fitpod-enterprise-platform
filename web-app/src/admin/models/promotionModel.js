
export const mockPromotions = [
  {
    id: 'PR-001',
    title: 'Your space. Your pace.',
    type: 'Homepage hero',
    validity: '01–30 Nov 2026',
    status: 'Active',
    image: 'https://placehold.co/600x220/202020/B6FF00?text=Your+Space+Your+Pace',
    action: 'Edit banner',
  },
  {
    id: 'PR-002',
    title: 'FIT10 · Fuel your session',
    type: '10% off cafe orders',
    validity: '01–30 Nov 2026',
    status: 'Active',
    image: 'https://placehold.co/600x220/202020/B6FF00?text=FIT10+Cafe+Offer',
    action: 'Edit cafe discount',
  },
];

export const mockCampaigns = [
  {
    id: 'CMP-001',
    name: 'FIT10 · 10% cafe discount',
    audience: 'All customers',
    validity: '01–30 Nov',
    status: 'Active',
  },
  {
    id: 'CMP-002',
    name: 'December movement challenge',
    audience: 'All customers',
    validity: '01–31 Dec',
    status: 'Pending',
  },
  {
    id: 'CMP-003',
    name: 'October recovery menu',
    audience: 'Cafe customers',
    validity: '01–31 Oct',
    status: 'Expired',
  },
];

export const mockNotifications = [
  {
    id: 'NT-001',
    sent: '01 Nov · 09:00',
    title: 'November cafe offer is live',
    audience: '248 customers',
    delivered: '241 / 248',
  },
  {
    id: 'NT-002',
    sent: '31 Oct · 16:00',
    title: '05 Nov maintenance notice',
    audience: '14 booking holders',
    delivered: '14 / 14',
  },
];

export const audienceOptions = [
  'All customers',
  'Cafe customers',
  'Booking holders',
];

export const channelOptions = [
  'In-app + Email',
  'In-app only',
  'Email only',
];

export const deliveryOptions = [
  'Send now',
  'Schedule for later',
];
