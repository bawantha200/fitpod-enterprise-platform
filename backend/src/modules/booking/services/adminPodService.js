const podRepository = require('../repositories/podRepository');

const createAdminPodService = (repository = podRepository) => {
  const requirePod = async (id) => {
    const pod = await repository.getPodById(id);
    if (!pod) {
      const error = new Error('Pod not found.');
      error.statusCode = 404;
      throw error;
    }
    return pod;
  };

  return {
    async listPods() {
      try { return (await repository.getAdminPods()).map(normalizePod); }
      catch (error) { throw mapDatabaseError(error); }
    },
    async getPod(id) {
      try { return normalizePod(await requirePod(id)); }
      catch (error) { throw mapDatabaseError(error); }
    },
    async createPod(fields) {
      try {
        return normalizePod(await repository.createPod(fields));
      } catch (error) {
        throw mapDatabaseError(error);
      }
    },
    async updatePod(id, fields) {
      const existing = await requirePod(id);
      if (Object.hasOwn(fields, 'capacity') && Number(fields.capacity) !== Number(existing.capacity)) {
        const evidence = await repository.getPodMutationEvidence?.(id);
        if (evidence?.has_active_bookings || evidence?.has_issued_booking_snapshots) {
          const error = new Error('Capacity cannot change while this pod has active bookings or issued booking snapshots.');
          error.statusCode = 409;
          throw error;
        }
      }
      try {
        const pod = await repository.updatePod(id, fields);
        if (!pod) {
          const error = new Error('Pod not found.');
          error.statusCode = 404;
          throw error;
        }
        return normalizePod(pod);
      } catch (error) {
        throw mapDatabaseError(error);
      }
    },
    async setMaintenance(id, maintenance) {
      try {
        await requirePod(id);
        const pod = await repository.setOperationalMaintenance?.(id, maintenance);
        if (!pod) {
          const error = new Error('Pod is occupied or unavailable for this operation.');
          error.statusCode = 409;
          throw error;
        }
        return normalizePod(pod);
      } catch (error) { throw mapDatabaseError(error); }
    },
  };
};

const normalizePod = (pod) => ({
  ...pod,
  capacity: pod.capacity == null ? null : Number(pod.capacity),
  hourly_rate: pod.hourly_rate == null ? null : Number(pod.hourly_rate),
  equipment: Array.isArray(pod.equipment) ? pod.equipment : [],
});

const mapDatabaseError = (error) => {
  if (error.statusCode) return error;
  if (error.code === '23505' && error.constraint === 'pods_tuya_device_id_key') {
    const conflict = new Error('This Tuya device is already assigned to a pod.');
    conflict.statusCode = 409;
    return conflict;
  }
  if (error.code === '23505') {
    const conflict = new Error('A pod with one of these unique values already exists.');
    conflict.statusCode = 409;
    return conflict;
  }
  const unavailable = new Error('Unable to process the pod request.');
  unavailable.statusCode = 500;
  return unavailable;
};

module.exports = { ...createAdminPodService(), createAdminPodService, normalizePod };
