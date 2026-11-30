import { useState } from 'react';
import { mockPods } from '../models/podModel';

function usePodManagement() {
  const [pods, setPods] = useState(mockPods);

  return { pods, setPods };
}

export default usePodManagement;