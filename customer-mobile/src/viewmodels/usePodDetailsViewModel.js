import { useEffect, useState } from 'react';
import apiClient from '../services/api/apiClient';

const usePodDetailsViewModel = (initialPodId = null) => {
  const [pods, setPods] = useState([]);
  const [selectedPodId, setSelectedPodId] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  // Fetch pods from the backend
  useEffect(() => {
    const fetchPods = async () => {
      try {
        setLoading(true);
        setError(null);

        const response = await apiClient.get('/api/pods');

        const fetchedPods = response.data?.data || [];

        // Maintenance pods cannot be selected
        const activePods = fetchedPods.filter(
          (pod) => pod.status !== 'MAINTENANCE'
        );

        setPods(activePods);

        // Automatically select when there is only one pod
        const initialPod = activePods.find((pod) => pod.id === initialPodId);
        setSelectedPodId(initialPod?.id || activePods[0]?.id || null);
      } catch (err) {
      console.log('PODS API ERROR:', err.message);
      console.log('ERROR RESPONSE:', err.response?.data);
      console.log('ERROR STATUS:', err.response?.status);
      console.log('API URL:', err.config?.baseURL);

      setError('Unable to load pods. Please try again.');
      setPods([]);
      setSelectedPodId(null);
    } finally {
            setLoading(false);
          }
        };

    fetchPods();
  }, []);

  // Get selected pod
  const selectedPod =
    pods.find((pod) => pod.id === selectedPodId) || null;

  // Select a pod
  const selectPod = (podId) => {
    const pod = pods.find((item) => item.id === podId);

    if (pod && pod.status !== 'MAINTENANCE') {
      setSelectedPodId(podId);
    }
  };

  // Total selectable pod count
  const availablePodCount = pods.length;

  // Format hourly price
  const formatPrice = (price) => {
    if (price === null || price === undefined || price === '') {
      return 'To be confirmed';
    }

    return `Rs. ${Number(price).toLocaleString('en-LK')} / hour`;
  };

  return {
    pods,
    selectedPod,
    selectedPodId,
    availablePodCount,
    canContinue: selectedPod !== null,
    loading,
    error,
    selectPod,
    formatPrice,
  };
};

export default usePodDetailsViewModel;
