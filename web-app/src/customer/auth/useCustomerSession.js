import { useSyncExternalStore } from 'react';
import { snapshot, subscribe } from '../../shared/services/auth/customerSession';

export default function useCustomerSession() {
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}
