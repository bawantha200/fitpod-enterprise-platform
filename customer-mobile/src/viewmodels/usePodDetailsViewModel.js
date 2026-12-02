import { useEffect, useState } from 'react';
import useBookingViewModel from './useBookingViewModel';

const usePodDetailsViewModel = (initialPodId = null) => {
  const {
    pods,
    selectedPodId,
    podsLoading,
    podsError,
  } = useBookingViewModel();
  const [previewPodId, setPreviewPodId] = useState(initialPodId || selectedPodId);

  useEffect(() => {
    setPreviewPodId((current) => initialPodId || current || selectedPodId);
  }, [initialPodId, selectedPodId]);

  const selectedPod = pods.find((pod) => pod.id === previewPodId) || null;
  const selectPod = (podId) => {
    const pod = pods.find((item) => item.id === podId);
    if (pod && pod.status !== 'MAINTENANCE' && pod.isAvailable !== false) {
      setPreviewPodId(podId);
    }
  };
  const formatPrice = (price) => {
    if (price === null || price === undefined || price === '') {
      return 'To be confirmed';
    }

    return `Rs. ${Number(price).toLocaleString('en-LK')} / hour`;
  };

  return {
    pods,
    selectedPod,
    selectedPodId: previewPodId,
    availablePodCount: pods.length,
    canContinue: selectedPod !== null,
    loading: podsLoading,
    error: podsError,
    selectPod,
    formatPrice,
  };
};

export default usePodDetailsViewModel;
