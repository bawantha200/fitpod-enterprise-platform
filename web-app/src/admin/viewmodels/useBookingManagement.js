import { useMemo, useState } from 'react';
import { mockBookings } from '../models/bookingModel';

const emptyFilters = { search: '', date: '', status: 'all', type: 'all', payment: 'all' };

function useBookingManagement() {
  const [bookings] = useState(mockBookings); // Later: load from the backend
  const [filters, setFilters] = useState(emptyFilters);
  const [selectedId, setSelectedId] = useState('FP-1042');

  const updateFilter = (name, value) =>
    setFilters((prev) => ({ ...prev, [name]: value }));
  const resetFilters = () => setFilters(emptyFilters);

  // Recalculated only when the bookings or filters change
  const filteredBookings = useMemo(() => {
    const q = filters.search.trim().toLowerCase();
    return bookings.filter((b) => {
      if (q && !b.id.toLowerCase().includes(q) && !b.customer.toLowerCase().includes(q)) return false;
      if (filters.date && b.date !== filters.date) return false;
      if (filters.status !== 'all' && b.status !== filters.status) return false;
      if (filters.type !== 'all' && b.type !== filters.type) return false;
      if (filters.payment !== 'all' && b.payment !== filters.payment) return false;
      return true;
    });
  }, [bookings, filters]);

  return { bookings, filteredBookings, filters, updateFilter, resetFilters, selectedId, setSelectedId };
}

export default useBookingManagement;