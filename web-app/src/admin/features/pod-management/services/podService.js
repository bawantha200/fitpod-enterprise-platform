import apiClient from '../../../../shared/services/api/apiClient';
import { mapPod } from '../models/podModel.js';

export const listPods = async () => {
  const response = await apiClient.get('/pods');
  return response.data.data.map(mapPod);
};
