import { useEffect, useState } from 'react';
import { AccessibilityInfo } from 'react-native';

export default function useHistoryReducedMotion() {
  const [reduced, setReduced] = useState(true);

  useEffect(() => {
    let live = true;
    let changed = false;
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', (value) => {
      changed = true;
      setReduced(value);
    });
    AccessibilityInfo.isReduceMotionEnabled().then((value) => {
      if (live && !changed) setReduced(value);
    }).catch(() => {});
    return () => {
      live = false;
      subscription.remove();
    };
  }, []);

  return reduced;
}
