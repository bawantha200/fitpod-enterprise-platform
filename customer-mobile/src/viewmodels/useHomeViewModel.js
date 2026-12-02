import { useEffect, useState } from 'react';
import apiClient from '../services/api/apiClient';

const useHomeViewModel = () => {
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
