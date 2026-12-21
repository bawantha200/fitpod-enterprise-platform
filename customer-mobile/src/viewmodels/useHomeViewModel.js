import { useEffect, useRef, useState } from 'react';
import apiClient from '../services/api/apiClient';
import { reconcileHomeBookings } from '../features/booking/reconcileHomeBookings';

const useHomeViewModel = (refreshAvailability) => {
  const [userName, setUserName] = useState('');
  const [banner, setBanner] = useState(null);
  const [nextBooking, setNextBooking] = useState(null);
  const [bookingLoading, setBookingLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [connectionStatus, setConnectionStatus] = useState('Checking...');

  useEffect(() => {
    const checkBackend = async () => {
      try {
        const response = await apiClient.get('/health');
        setConnectionStatus(
          response.data.success ? 'Connected to Backend' : 'Backend connection failed'
        );
      } catch (error) {
        console.log('API Error:', error.message);
        setConnectionStatus('Connection failed');
      }
    };

    checkBackend();
  }, []);

  const loadUser = async () => {
    try {
      const response = await apiClient.get('/auth/me');
      setUserName(response.data.data.name || 'Customer');
    } catch (error) {
      console.log('Failed to load user:', error.message);
    }
  };

  const loadBanner = async () => {
    try {
      const response = await apiClient.get('/banners/active');
      setBanner(response.data.data);
    } catch (error) {
      console.log('Failed to load banner:', error.message);
    }
  };

  const bookingRequest = useRef(0);
  const loadNextBooking = async () => {
    const request = ++bookingRequest.current;
    try {
      const response = await apiClient.get('/bookings/my');

      if (request !== bookingRequest.current) return;
      const bookings = response.data?.data?.bookings || [];
      setNextBooking(reconcileHomeBookings(bookings));
    } catch (error) {
      console.log(
        'Failed to load upcoming booking:',
        error.message
      );
      if (request === bookingRequest.current) setNextBooking(null);
    } finally {
      if (request === bookingRequest.current) setBookingLoading(false);
    }
  };

  useEffect(() => {
    loadUser();
    loadBanner();
    loadNextBooking();
    return () => { bookingRequest.current += 1; };
  }, []);

  const onRefresh = async () => {
    setRefreshing(true);
    try {
      await Promise.all([
        loadUser(),
        loadBanner(),
        loadNextBooking(),
      ]);
      if (refreshAvailability) {
        refreshAvailability();
      }
    } catch (error) {
      console.log('Failed to refresh HomeScreen:', error.message);
    } finally {
      setRefreshing(false);
    }
  };

  return {
    userName, banner, nextBooking, bookingLoading, refreshing, onRefresh,
    connectionStatus,
    cafeItems: [
      { id: '1', name: 'Protein Smoothie', price: 'Rs. 650', emoji: 'ðŸ¥¤' },
      { id: '2', name: 'Energy Bowl', price: 'Rs. 900', emoji: 'ðŸ¥—' },
    ],
    updates: [
      {
        id: '1',
        title: 'Your time, down to the minute.',
        description: 'Enjoy your private workout session at your own pace.',
      },
      {
        id: '2',
        title: 'Fuel your next move.',
        description: 'Discover fresh options from our nutrition cafe.',
      },
    ],
  };
};

export default useHomeViewModel;
