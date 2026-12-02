import {
  summaryRowOne,
  summaryRowTwo,
  monthlyRevenue,
  dailyBookings,
  peakHours,
  cafeSales,
  bookingTrends,
  recentActivities,
} from '../models/dashboardModel';

function useDashboard() {
  // Later: Fetch dashboard data from backend using Axios.

  return {
    summaryRowOne,
    summaryRowTwo,
    monthlyRevenue,
    dailyBookings,
    peakHours,
    cafeSales,
    bookingTrends,
    recentActivities,
  };
}

export default useDashboard;