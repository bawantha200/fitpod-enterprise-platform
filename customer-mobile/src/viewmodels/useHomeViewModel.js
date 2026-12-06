import { useEffect, useState } from 'react';
import apiClient from '../services/api/apiClient';
import { API_BASE_URL } from '../config/api';

const HOURLY_RATE = 2000;
const CLEANING_MINUTES = 15;
const SLOT_INTERVAL = 75;
const OPEN_HOUR = 4;
const API_ROOT = API_BASE_URL.replace(/\/+$/, '').replace(/\/api$/i, '');
const HEALTH_URL = `${API_ROOT}/api/health`;

const formatDate = (date) =>
  date.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });

const formatTime = (date) =>
  date.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });

const useHomeViewModel = () => {
  const [connectionStatus, setConnectionStatus] = useState('Checking...');

  useEffect(() => {
    const checkBackend = async () => {
      try {
        const response = await apiClient.get(HEALTH_URL);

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

  return {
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
