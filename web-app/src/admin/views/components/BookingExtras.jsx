
import { useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  CalendarDays,
  Users
} from 'lucide-react';

import { groupMembers } from '../../models/bookingModel';
import StatusPill from './StatusPill';


// -----------------------------
// Selected Group Details
// -----------------------------

export function SelectedGroupDetails({ booking }) {

  if (!booking) {
    return (
      <div className="rounded-xl border border-adm-line bg-adm-card p-4">
        <p className="text-sm text-adm-muted">
          Select a reservation to view its details.
        </p>
      </div>
    );
  }

  const members = groupMembers[booking.id] || [];

  return (
    <div className="rounded-xl border border-adm-line bg-adm-card p-4">

      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">

        <div>
          <h3 className="text-sm font-semibold text-white">
            Selected {booking.type === 'group' ? 'group' : 'booking'} · {booking.id}
          </h3>

          <p className="mt-1 text-xs text-adm-muted">
            {booking.customer} · {booking.participants} participant(s)
          </p>
        </div>

        <div className="flex items-center gap-2">
          <StatusPill
            tone={booking.status === 'confirmed' ? 'green' : 'grey'}
          >
            {booking.status}
          </StatusPill>

          <StatusPill
            tone={booking.payment === 'paid' ? 'green' : 'amber'}
          >
            {booking.payment === 'paid' ? 'Paid' : 'Payment pending'}
          </StatusPill>
        </div>

      </div>


      {booking.type === 'group' ? (

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">

          {members.map((member, index) => (

            <div key={index} className="min-w-0">

              <p className="truncate text-xs font-semibold text-white">
                {member.name}
              </p>

              <p className="mt-1 text-[10px] text-adm-green">
                {member.status} · LKR {member.paid.toLocaleString()} paid
              </p>

            </div>

          ))}

          {members.length === 0 && (
            <p className="col-span-full text-xs text-adm-muted">
              No participant details available.
            </p>
          )}

        </div>

      ) : (

        <div className="flex items-center gap-2 text-xs text-adm-muted">
          <Users size={14} />
          Individual booking · {booking.customer}
        </div>

      )}


      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-adm-line pt-3">

        <p className="text-[11px] text-adm-muted">
          {booking.start} – {booking.end} · LKR {booking.total.toLocaleString()}
        </p>

        <p className="text-[10px] text-adm-muted">
          {booking.date}
        </p>

      </div>

    </div>
  );
}



// -----------------------------
// Calendar Overview
// -----------------------------

const timeSlots = [
  { start: '06:00', end: '09:00' },
  { start: '09:00', end: '11:00' },
  { start: '11:00', end: '16:00' },
  { start: '16:00', end: '18:00' },
  { start: '18:30', end: '20:00' },
  { start: '20:00', end: '22:00' }
];


function getDateString(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');

  return `${year}-${month}-${day}`;
}


function formatDay(date) {
  return date.toLocaleDateString('en-GB', {
    weekday: 'long',
    day: '2-digit',
    month: 'long'
  });
}


function CalendarOverview({
  bookings,
  selectedDate,
  onDateSelect
}) {

  const [view, setView] = useState('day');

  const initialDate = bookings[0]?.date
    ? new Date(`${bookings[0].date}T00:00:00`)
    : new Date();

  const activeDate = selectedDate
    ? new Date(`${selectedDate}T00:00:00`)
    : initialDate;


  const changeDate = (amount) => {
    const nextDate = new Date(activeDate);
    nextDate.setDate(nextDate.getDate() + amount);

    onDateSelect(getDateString(nextDate));
  };


  const getBookingsForDate = (date) => {
    const dateString = getDateString(date);

    return bookings.filter(
      (booking) => booking.date === dateString
    );
  };


  const renderSchedule = (date) => {

    const dayBookings = getBookingsForDate(date);

    return (
      <div className="space-y-2">

        {timeSlots.map((slot, index) => {

          const matchingBookings = dayBookings.filter((booking) => (
            booking.start < slot.end &&
            booking.end > slot.start
          ));

          return (
            <div
              key={index}
              className={`rounded-lg border px-3 py-2 ${
                matchingBookings.length > 0
                  ? 'border-adm-line bg-adm-chip'
                  : 'border-transparent bg-[#1d2b19]'
              }`}
            >

              <p className="text-[10px] text-adm-muted">
                {slot.start}–{slot.end}
              </p>

              {matchingBookings.length > 0 ? (

                matchingBookings.map((booking) => (

                  <div key={booking.id} className="mt-1">

                    <p className="text-xs font-medium text-white">
                      {booking.id} · {booking.customer}
                      {booking.type === 'group' && ` + ${booking.participants - 1}`}
                    </p>

                    <p className="mt-0.5 text-[10px] text-adm-lime">
                      {booking.start}–{booking.end}
                    </p>

                  </div>

                ))

              ) : (

                <p className="mt-1 text-[10px] font-medium text-adm-lime">
                  Available
                </p>

              )}

            </div>
          );
        })}

      </div>
    );
  };


  return (

    <div className="rounded-xl border border-adm-line bg-adm-card p-4">

      {/* Header */}

      <div className="flex items-center justify-between">

        <div>
          <h3 className="text-sm font-semibold text-white">
            Calendar Overview
          </h3>

          <p className="mt-1 text-[10px] text-adm-muted">
            One pod · Daily availability
          </p>
        </div>

        <CalendarDays size={19} className="text-adm-lime" />

      </div>


      {/* Day / Week tabs */}

      <div className="mt-4 flex rounded-lg bg-adm-chip p-1">

        <button
          onClick={() => setView('day')}
          className={`flex-1 rounded-md py-1.5 text-xs font-semibold ${
            view === 'day'
              ? 'bg-adm-side text-adm-lime'
              : 'text-adm-muted hover:text-white'
          }`}
        >
          Day
        </button>

        <button
          onClick={() => setView('week')}
          className={`flex-1 rounded-md py-1.5 text-xs font-semibold ${
            view === 'week'
              ? 'bg-adm-side text-adm-lime'
              : 'text-adm-muted hover:text-white'
          }`}
        >
          Week
        </button>

      </div>


      {/* Date navigation */}

      <div className="my-4 flex items-center justify-between">

        <button
          onClick={() => changeDate(-1)}
          className="rounded-md p-1.5 text-adm-muted hover:bg-adm-chip hover:text-white"
        >
          <ChevronLeft size={17} />
        </button>

        <div className="text-center">

          <p className="text-xs font-semibold text-white">
            {formatDay(activeDate)}
          </p>

          <p className="mt-0.5 text-[10px] text-adm-muted">
            {getBookingsForDate(activeDate).length} bookings
          </p>

        </div>

        <button
          onClick={() => changeDate(1)}
          className="rounded-md p-1.5 text-adm-muted hover:bg-adm-chip hover:text-white"
        >
          <ChevronRight size={17} />
        </button>

      </div>


      {/* Schedule */}

      {view === 'day' ? (

        renderSchedule(activeDate)

      ) : (

        <div className="space-y-3">

          {Array.from({ length: 7 }, (_, index) => {

            const date = new Date(activeDate);
            date.setDate(date.getDate() + index);

            const dayBookings = getBookingsForDate(date);

            return (

              <button
                key={index}
                onClick={() => {
                  onDateSelect(getDateString(date));
                  setView('day');
                }}
                className={`w-full rounded-lg border p-3 text-left transition ${
                  getDateString(date) === getDateString(activeDate)
                    ? 'border-adm-lime bg-adm-chip'
                    : 'border-adm-line bg-adm-chip hover:border-adm-lime'
                }`}
              >

                <div className="flex items-center justify-between">

                  <p className="text-xs font-semibold text-white">
                    {date.toLocaleDateString('en-GB', {
                      weekday: 'short',
                      day: '2-digit',
                      month: 'short'
                    })}
                  </p>

                  <span className="text-[10px] text-adm-muted">
                    {dayBookings.length} bookings
                  </span>

                </div>

                <div className="mt-2 flex flex-wrap gap-1">

                  {dayBookings.length > 0 ? (

                    dayBookings.map((booking) => (

                      <span
                        key={booking.id}
                        className="rounded bg-[#29391d] px-2 py-1 text-[10px] text-adm-lime"
                      >
                        {booking.start} · {booking.id}
                      </span>

                    ))

                  ) : (

                    <span className="text-[10px] text-adm-green">
                      Available
                    </span>

                  )}

                </div>

              </button>

            );
          })}

        </div>

      )}


      {/* Footer */}

      <div className="mt-4 border-t border-adm-line pt-3">

        <p className="text-[10px] text-adm-muted">
          One pod calendar · Overlapping confirmed bookings should be checked before approval.
        </p>

      </div>

    </div>

  );
}

export { CalendarOverview };
