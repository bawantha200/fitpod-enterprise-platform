export const summaryRowOne = [
  { label: 'Total revenue · November', value: 'LKR 248,400', note: '+12.8% vs prior period', tone: 'good' },
  { label: 'Total bookings', value: '86', note: 'Single pod · This month', tone: 'good' },
  { label: "Today's bookings", value: '8', note: '11 hours reserved', tone: 'good' },
  { label: 'Upcoming bookings', value: '14', note: 'Next 7 days', tone: 'good' },
  { label: 'Registered customers', value: '248', note: '+18 this month', tone: 'good' },
];

export const summaryRowTwo = [
  { label: 'Active users', value: '126', note: 'Last 30 days', tone: 'good' },
  { label: 'Cafe sales', value: 'LKR 42,000', note: 'Included in total revenue', tone: 'good' },
  { label: 'Pending orders', value: '3', note: '2 pending · 1 preparing', tone: 'warn' },
  { label: 'Pending refunds', value: '2', note: 'LKR 4,800 to review', tone: 'warn' },
];

// Monthly revenue
export const monthlyRevenue = [
  { month: 'Jun', value: 42 },
  { month: 'Jul', value: 60 },
  { month: 'Aug', value: 49 },
  { month: 'Sep', value: 74 },
  { month: 'Oct', value: 63 },
  { month: 'Nov', value: 88 },
];

// Daily bookings
export const dailyBookings = [
  { day: 'M', value: 52 },
  { day: 'T', value: 61 },
  { day: 'W', value: 40 },
  { day: 'T', value: 68 },
  { day: 'F', value: 79 },
  { day: 'S', value: 88 },
  { day: 'S', value: 75 },
];

// Peak hours
export const peakHours = [
  { hour: '06', value: 24 },
  { hour: '10', value: 45 },
  { hour: '14', value: 38 },
  { hour: '18', value: 92 },
  { hour: '20', value: 66 },
];

// Cafe sales
export const cafeSales = [
  { category: 'Shakes', value: 88 },
  { category: 'Meals', value: 66 },
  { category: 'Coffee', value: 52 },
  { category: 'Bars', value: 26 },
];

// Booking trends
export const bookingTrends = [
  { date: '01 Nov', value: 25 },
  { date: '07 Nov', value: 42 },
  { date: '14 Nov', value: 38 },
  { date: '21 Nov', value: 68 },
  { date: '30 Nov', value: 85 },
];

// Recent activity
export const recentActivities = [
  {
    time: '10:43',
    event: 'Smart access attempt',
    reference: 'FP-1042',
    customer: 'Nimal Perera',
    amount: '—',
    result: 'Denied',
  },
  {
    time: '10:42',
    event: 'Cafe order confirmed',
    reference: 'CF-1048',
    customer: 'Kasun · Cafe staff',
    amount: 'LKR 2,655',
    result: 'Completed',
  },
  {
    time: '10:15',
    event: 'Group booking payment',
    reference: 'FP-1042',
    customer: 'Nimal + 3 participants',
    amount: 'LKR 3,600',
    result: 'Success',
  },
];