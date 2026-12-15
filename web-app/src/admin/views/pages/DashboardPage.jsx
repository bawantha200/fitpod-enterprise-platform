
import { Download } from 'lucide-react';

import useDashboard from '../../viewmodels/useDashboard';
import StatCard from '../components/StatCard';
import AdminScrollRegion from '../components/AdminScrollRegion';

// Reusable bar chart
function MiniBarChart({ data, labelKey, highlightLast = false }) {
  return (
    <div>
      <div className="flex h-24 items-end gap-2 px-2">
        {data.map((item, index) => (
          <div
            key={index}
            className="flex h-full flex-1 items-end"
          >
            <div
              className={`w-full rounded-t-sm ${
                highlightLast && index === data.length - 1
                  ? 'bg-[#B6FF00]'
                  : 'bg-[#526D24]'
              }`}
              style={{ height: `${item.value}%` }}
            />
          </div>
        ))}
      </div>

      <div className="mt-2 flex gap-2 px-2">
        {data.map((item, index) => (
          <span
            key={index}
            className="min-w-0 flex-1 text-center text-[10px] text-adm-muted [overflow-wrap:anywhere]"
          >
            {item[labelKey]}
          </span>
        ))}
      </div>
    </div>
  );
}

// Reusable chart card
function ChartCard({ title, value, data, labelKey }) {
  return (
    <div className="min-w-0 rounded-xl border border-adm-line bg-adm-card p-4">

      <h3 className="text-sm font-semibold text-white">
        {title}
      </h3>

      <p className="mb-5 mt-3 text-xl font-bold text-white">
        {value}
      </p>

      <MiniBarChart
        data={data}
        labelKey={labelKey}
        highlightLast
      />

    </div>
  );
}

// Booking trends chart
function TrendChart({ data }) {
  const points = data
    .map((item, index) => {
      const x = (index / (data.length - 1)) * 100;
      const y = 100 - item.value;

      return `${x},${y}`;
    })
    .join(' ');

  return (
    <div className="mt-5">

      <svg
        viewBox="0 0 100 100"
        className="h-24 w-full overflow-visible"
        preserveAspectRatio="none"
      >
        {[25, 50, 75].map((line) => (
          <line
            key={line}
            x1="0"
            y1={line}
            x2="100"
            y2={line}
            stroke="#303030"
            strokeWidth="0.8"
          />
        ))}

        <polyline
          points={points}
          fill="none"
          stroke="#B6FF00"
          strokeWidth="2.5"
          strokeLinejoin="round"
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
        />

      </svg>

      <div className="mt-2 flex flex-wrap justify-between gap-x-2 text-[10px] text-adm-muted">
        {data.map((item) => (
          <span key={item.date}>{item.date}</span>
        ))}
      </div>

    </div>
  );
}

// Recent activity table
function RecentActivity({ activities }) {
  return (
    <div className="rounded-xl border border-adm-line bg-adm-card p-4">

      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-base font-semibold text-white">
          Recent activity
        </h3>

        <span className="text-xs text-adm-muted">
          All times · Asia/Colombo
        </span>
      </div>

      <AdminScrollRegion label="Recent activity table">

        <table className="w-full min-w-[750px] text-left">

          <thead>
            <tr className="bg-adm-chip text-[11px] text-adm-muted">
              <th className="rounded-l-lg px-3 py-3">Time</th>
              <th className="px-3 py-3">Event</th>
              <th className="px-3 py-3">Reference</th>
              <th className="px-3 py-3">Customer / Actor</th>
              <th className="px-3 py-3">Amount</th>
              <th className="rounded-r-lg px-3 py-3">Result</th>
            </tr>
          </thead>

          <tbody>
            {activities.map((activity, index) => (
              <tr
                key={index}
                className="border-b border-adm-line text-xs"
              >
                <td className="px-3 py-4 font-semibold text-white">
                  {activity.time}
                </td>

                <td className="px-3 py-4 text-adm-muted">
                  {activity.event}
                </td>

                <td className="px-3 py-4 text-adm-muted">
                  {activity.reference}
                </td>

                <td className="px-3 py-4 text-adm-muted">
                  {activity.customer}
                </td>

                <td className="px-3 py-4 text-adm-muted">
                  {activity.amount}
                </td>

                <td className="px-3 py-4">
                  <span
                    className={`rounded-md px-2 py-1 text-[10px] font-semibold ${
                      activity.result === 'Denied'
                        ? 'bg-[#341C20] text-[#FF646B]'
                        : 'bg-[#20301A] text-[#52D98B]'
                    }`}
                  >
                    ● {activity.result}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>

        </table>

      </AdminScrollRegion>

      <div className="mt-4 flex flex-wrap justify-between gap-2 text-[10px] text-adm-muted">
        <p>
          Door events are simulated. Revenue includes booking
          revenue and cafe sales.
        </p>

        <button className="text-[#B6FF00] hover:underline">
          View audit log ↗
        </button>
      </div>

    </div>
  );
}

function DashboardPage() {
  const {
    summaryRowOne,
    summaryRowTwo,
    monthlyRevenue,
    dailyBookings,
    peakHours,
    cafeSales,
    bookingTrends,
    recentActivities,
  } = useDashboard();

  return (
    <div className="w-full space-y-5 text-white">

      {/* PAGE HEADING */}

      <div className="flex flex-wrap items-center justify-between gap-4">

        <div>
          <h2 className="text-2xl font-bold md:text-3xl">
            Every detail. One clear view.
          </h2>

          <p className="mt-2 text-xs text-adm-muted">
            Your single-pod operation at a glance · November 2026 ·
            Illustrative demo data
          </p>
        </div>

        <button
          type="button"
          onClick={() => window.print()}
          className="flex w-full items-center justify-center gap-2 rounded-lg border border-adm-line bg-adm-chip px-4 py-3 text-sm font-semibold hover:border-[#B6FF00] sm:w-auto"
        >
          <Download size={16} />
          Export summary
        </button>

      </div>


      {/* SUMMARY CARDS */}

      <div className="space-y-3">

        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
          {summaryRowOne.map((card) => (
            <StatCard key={card.label} {...card} />
          ))}
        </div>

        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {summaryRowTwo.map((card) => (
            <StatCard key={card.label} {...card} />
          ))}
        </div>

      </div>


      {/* ANALYTICS CHARTS */}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-5">

        <ChartCard
          title="Monthly revenue"
          value="LKR 248.4k"
          data={monthlyRevenue}
          labelKey="month"
        />

        <ChartCard
          title="Daily bookings"
          value="8 today"
          data={dailyBookings}
          labelKey="day"
        />

        <ChartCard
          title="Peak hours"
          value="18:00–20:00"
          data={peakHours}
          labelKey="hour"
        />

        <ChartCard
          title="Cafe sales"
          value="LKR 42k"
          data={cafeSales}
          labelKey="category"
        />

        <div className="min-w-0 rounded-xl border border-adm-line bg-adm-card p-4">

          <h3 className="text-sm font-semibold">
            Booking trends
          </h3>

          <p className="mt-3 text-xl font-bold">
            +18.4%
          </p>

          <TrendChart data={bookingTrends} />

        </div>

      </div>


      {/* RECENT ACTIVITY */}

      <RecentActivity activities={recentActivities} />

    </div>
  );
}

export default DashboardPage;
