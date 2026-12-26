import { mapPod } from '../models/podModel.js';

const unwrap = (response) => {
  if (response?.success !== true || response.data == null) throw new Error('Invalid pod response');
  return response.data;
};

export function createAdminPodApi(request) {
  const send = async (path, method = 'GET', data, signal) => unwrap(
    (await request({ path, method, ...(data === undefined ? {} : { data }), signal })).data
  );
  return {
    async listPods(signal) { return (await send('/pods', 'GET', undefined, signal)).map(mapPod); },
    async createPod(fields, signal) { return mapPod(await send('/pods', 'POST', fields, signal)); },
    async updatePod(id, fields, signal) { return mapPod(await send(`/pods/${encodeURIComponent(id)}`, 'PATCH', fields, signal)); },
    async setMaintenance(id, maintenance, signal) { return mapPod(await send(`/pods/${encodeURIComponent(id)}/maintenance`, 'POST', { maintenance }, signal)); },
  };
}
