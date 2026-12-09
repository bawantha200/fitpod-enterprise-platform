import apiClient from '../../shared/services/api/apiClient';

export const podStatuses = {
  AVAILABLE: { label: 'Available', style: 'bg-[#20301A] text-[#52D98B]' },
  OCCUPIED: { label: 'Occupied', style: 'bg-[#352A1C] text-[#FFAF55]' },
  MAINTENANCE: { label: 'Maintenance', style: 'bg-neutral-800 text-neutral-400' },
};

export const mapPod = (pod) => ({
  ...pod,
  capacity: pod.capacity == null ? 1 : Number(pod.capacity),
  hourlyRate: pod.hourlyRate == null
    ? (pod.hourly_rate == null ? null : Number(pod.hourly_rate))
    : Number(pod.hourlyRate),
  equipment: Array.isArray(pod.equipment) ? pod.equipment : [],
});

export const listPods = async () => {
  const response = await apiClient.get('/pods');
  return response.data.data.map(mapPod);
};
