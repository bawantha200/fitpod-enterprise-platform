import { useCallback } from 'react';
import { useParams } from 'react-router-dom';
import { validId } from '../../bookings/models/booking';
import { useBookingResume, useQuery } from '../../bookings/viewmodels/useBookings';
import { loadReceipt } from '../services/receipt';

export default function useReceipt() {
  const id = useParams().bookingId?.toLowerCase();
  const valid = validId(id);
  const read = useCallback(signal => loadReceipt(id, signal), [id]);
  const { data, loading, error, status, refresh } = useQuery(read, valid && id);
  useBookingResume(refresh, valid);
  const denied = !valid || [401, 403, 404].includes(status);
  return {
    receipt: data, refresh, loading, denied, error,
    back: denied ? '/customer/bookings' : '/customer/bookings/' + id,
  };
}
