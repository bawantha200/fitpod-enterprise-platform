const podRepository = require('../repositories/podRepository');

const getAllPods = async () => {
  const pods = await podRepository.getAllPods();

  return pods.map((pod) => ({
    ...pod,
    capacity: Number(pod.capacity || 1),
    hourlyRate:
      pod.hourly_rate === null
        ? null
        : Number(pod.hourly_rate),
    equipment: Array.isArray(pod.equipment)
      ? pod.equipment
      : [],
    isAvailable: pod.status === 'AVAILABLE',
  }));
};

module.exports = {
  getAllPods,
};
