import { portalError } from '../../shared/services/api/portalTransport.js';

export function createAdminRefreshCoordinator(api, tabs, now) {
  let inFlight;

  return function refresh(context, { probeFirst = false } = {}) {
    if (inFlight?.context === context) return inFlight.promise;
    const { selector, controller: { signal } } = context;
    const issue = async () => {
      const startedAt = now();
      const result = await api.refresh(selector, signal);
      return { result, startedAt };
    };
    const promise = Promise.resolve().then(() => tabs.rotate(selector, signal, async () => {
      signal.throwIfAborted();
      if (probeFirst) await api.status(selector, signal);
      signal.throwIfAborted();
      try {
        return await issue();
      } catch (error) {
        const { kind } = portalError(error);
        if (!['refresh-conflict', 'network', 'unavailable'].includes(kind) || signal.aborted) throw error;
        // Check the cookie after an uncertain rotation before allowing one further attempt.
        await api.status(selector, signal);
        signal.throwIfAborted();
        return issue();
      }
    })).finally(() => {
      if (inFlight?.promise === promise) inFlight = undefined;
    });
    inFlight = { context, promise };
    return promise;
  };
}
