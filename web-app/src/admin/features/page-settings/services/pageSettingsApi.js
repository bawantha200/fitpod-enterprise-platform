import apiClient from '../../../../shared/services/api/apiClient';
import { createPageSettingsApi } from './pageSettingsApiService';

export const pageSettingsApi = createPageSettingsApi(apiClient);

// Enable only after the backend Admin CMS routes are mounted behind verified Admin authorization.
export const pageSettingsApiAvailable = false;
