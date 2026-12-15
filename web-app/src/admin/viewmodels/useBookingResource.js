import { useEffect, useState } from 'react';

export default function useBookingResource(load, params, delay = 0) {
  const key = params === null ? null : JSON.stringify(params);
  const [request, setRequest] = useState(() => ({ key, load }));
  const [result, setResult] = useState(null);
  if (request.key !== key || request.load !== load) setRequest({ key, load });

  useEffect(() => {
    if (request.key === null) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const data = await request.load(JSON.parse(request.key), controller.signal);
        if (!controller.signal.aborted) setResult({ request, status: 'ready', data });
      } catch (error) {
        if (!controller.signal.aborted) setResult({ request, status: 'error', error });
      }
    }, delay);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [request, delay]);

  return {
    ...(result?.request === request && request.key === key ? result : { status: key === null ? 'idle' : 'loading' }),
    retry: () => setRequest({ key, load }),
  };
}
