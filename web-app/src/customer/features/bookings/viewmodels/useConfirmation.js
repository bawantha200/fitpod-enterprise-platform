import { details } from '../../group-booking/services/groupService';
import { useCallback } from 'react';
import { useParams } from 'react-router-dom';
import { accessStatus, validId } from '../models/booking';
import { confirmationState } from '../models/confirmation';
import { loadBooking } from '../services/bookingService';
import { useBookingResume, useClock, useQuery } from './useBookings';

export default function useConfirmation() {
  const id = useParams().bookingId?.toLowerCase();
  const load = useCallback(async signal => {
    const booking = await loadBooking(id,signal);
    if (booking.booking_type === 'SHARED') return {...booking, group:await details(id,signal)};
    return booking;
  }, [id]);
  const { data, loading, error, status, started, refresh } = useQuery(load, validId(id) && id);
  useBookingResume(refresh);
  const { tick } = useClock();
  const elapsed = Math.max(0, tick - started);
  const state = !validId(id) || [401,403,404].includes(status) ? 'denied'
    : loading ? 'loading' : error ? 'error' : confirmationState(data, id, elapsed, data?.group);
  const booking = state === 'denied' ? null : data;
  const active = state === 'confirmed' && accessStatus(data, Date.parse(data.server_now) + elapsed) === 'ACTIVE';
  return { booking, state, active, refresh, path: '/customer/bookings/' + id };
}
