const podPath = podId => `/pod-booking-configurations/${encodeURIComponent(podId)}`;

function debugPodRulesFailure(stage, error) {
  if (import.meta.env?.DEV) console.debug('[Admin Pod Booking Rules]', {
    stage, kind: error?.kind || error?.name || 'unknown', status: error?.status,
  });
}

export function createPodBookingRulesApi(request) {
  async function call(podId, method = 'GET', data, signal) {
    const path = podPath(podId);
    let result;
    try {
      result = await request({ path, method, data, signal });
    } catch (error) {
      debugPodRulesFailure(`${method} ${path} transport`, error);
      throw error;
    }
    if (!result?.data?.success) {
      const error = Object.assign(new Error('Pod booking configuration request failed.'), { status: result?.status });
      debugPodRulesFailure(`${method} ${path} response`, error);
      throw error;
    }
    return result.data.data;
  }
  return {
    get: (podId, signal) => call(podId, 'GET', undefined, signal),
    update: (podId, expectedVersion, configuration, signal) => call(podId, 'PATCH', {
      expected_version: expectedVersion, configuration,
    }, signal),
  };
}
