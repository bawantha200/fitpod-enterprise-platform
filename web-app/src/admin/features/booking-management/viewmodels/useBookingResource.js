import { useEffect, useState } from 'react';

export default function useBookingResource(load, params, delay = 0, { retainOnRefresh = false, cache } = {}) {
  const key = params === null ? null : JSON.stringify(params);
  const [request, setRequest] = useState(() => ({ key, load }));
  const [result, setResult] = useState(null);
  if (request.key !== key || request.load !== load) setRequest({ key, load });

  useEffect(() => {
    if (request.key === null) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const saved = request.refresh ? null : cache?.get(request.key);
        const data = saved && Date.now() - saved.at < 15_000
          ? saved.data : await request.load(JSON.parse(request.key), controller.signal);
        if (!controller.signal.aborted) {
          if (cache && data !== saved?.data) {
            if (cache.size >= 8) cache.delete(cache.keys().next().value);
            cache.set(request.key, { data, at: Date.now() });
          }
          setResult({ request, status: 'ready', data });
        }
      } catch (error) {
        if (!controller.signal.aborted) setResult(previous => ({
          request, status: 'error', error,
          ...(retainOnRefresh && previous?.request.key === request.key && previous.request.load === request.load
            ? { data: previous.data } : {}),
        }));
      }
    }, delay);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [request, delay, retainOnRefresh, cache]);

  const retained = retainOnRefresh && key !== null && result?.request.key === key && result.request.load === load
    ? result.data : undefined;

  return {
    ...(result?.request === request && request.key === key ? result : {
      status: key === null ? 'idle' : 'loading', ...(retained === undefined ? {} : { data: retained }),
    }),
    retry: () => setRequest({ key, load, refresh: true }),
  };
}
