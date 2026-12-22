/**
 * cafeBookingService.js  (Service layer)
 * ------------------------------------------------------------------
 * TEMPORARY pretend "next pod booking", only so the cart can offer
 * "Pre-order for my pod booking". Pod bookings belong to the Pod
 * Booking module (Module 02). When it is connected, replace these
 * functions with calls to that module's API.
 * ------------------------------------------------------------------
 */
import { FAKE_NETWORK_DELAY_MS } from '../../constants/cafeSettings.js';
import { formatClock, formatDayWord, formatShortDate } from '../../utils/cafeTime.js';

const wait = () => new Promise((resolve) => setTimeout(resolve, FAKE_NETWORK_DELAY_MS));

/** A booking tomorrow from 6:15 PM to 8:15 PM, worked out from `now`. */
function createMockBooking(now = new Date()) {
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 18, 15);
  const end = new Date(start.getTime() + 2 * 60 * 60 * 1000);
  return {
    id: 'FP-261030-014',
    podName: 'FitPod Private Fitness Pod',
    startAt: start.toISOString(),
    endAt: end.toISOString(),
    label: `${formatDayWord(start, now)} ${formatShortDate(start)} · ${formatClock(start)}–${formatClock(end)}`,
  };
}

const cafeBookingService = {
  /** The customer's next pod booking, or null if they have none. */
  async getUpcomingBooking() {
    await wait();
    return createMockBooking();
  },

  /** One booking by id (used when placing an order), or null. */
  async findBooking(bookingId) {
    await wait();
    const booking = createMockBooking();
    return booking.id === bookingId ? booking : null;
  },
};

export default cafeBookingService;
