const root = '/booking-rules';
const token = value => typeof value === 'string' && /^[1-9]\d*$/.test(value);

export function publicationReviewed(command, report) {
  return Boolean(command && token(command.expectedVersion) &&
    report?.advisory === true && report.revision === command.expectedVersion &&
    (report.podId ?? null) === (command.podId ?? null) &&
    report.activation === (command.effectiveDate ?? 'IMMEDIATE') &&
    report.publicationEnabled === true && report.conflictCount === 0 &&
    report.unresolvedCommitments === false);
}

export function rulesApi(request) {
  async function call(path, signal, params, method = 'GET', data) {
    const result = await request({ path: root + path, signal, params, method, data });
    const response = result.data;
    if (!response?.success || !response.data) throw new Error('Invalid response');
    return response.data;
  }
  const detail = (path, id) => path + '/' + encodeURIComponent(id);
  return {
    current: (signal, podId) => call('', signal, podId ? { podId } : undefined),
    effective: (date, signal, podId) => call('/effective', signal, { date, ...(podId && { podId }) }),
    durations: (date, signal) => call('/durations', signal, { date }),
    exceptions: (date, page, signal) => call('/exceptions', signal, { date, page, limit: 50 }),
    scheduled: (page, signal, scope) => call('/scheduled', signal, { page, limit: 8, ...(scope && scope !== 'all' && { scope }) }),
    history: (page, signal, scope) => call('/history', signal, { page, limit: 8, ...(scope && scope !== 'all' && { scope }) }),
    scheduledDetail: (id, signal) => call(detail('/scheduled', id), signal),
    historyDetail: (id, signal) => call(detail('/history', id), signal),
    preview: (draft, signal) => call('/preview', signal, undefined, 'POST', draft),
    async commit(draft, reviewed, signal) {
      if (!publicationReviewed(draft, reviewed)) {
        throw new Error('Publication unavailable');
      }
      const { type, change, ...body } = draft;
      const target = detail('/scheduled', change);
      if (type === 'PUBLISH') return call('/publish', signal, undefined, 'POST', { ...body, change });
      if (type === 'REPLACE') return call(target, signal, undefined, 'PATCH', body);
      if (type === 'CANCEL') return call(target + '/cancel', signal, undefined, 'POST', body);
      throw new Error('Unknown command');
    },
  };
}

export function sameRevision(current, ...responses) {
  if (!token(current.revision) || responses.some(r => r.revision !== current.revision ||
      (r.localDate && r.localDate !== current.localDate))) throw Object.assign(new Error(), { status: 409 });
}

export function errorText(error) {
  return ({
    400: 'Check the dates, periods and dependent scheduled changes before reviewing again.',
    401: 'Your Admin session expired. Sign in to continue.',
    403: 'Your account cannot access gym booking settings.',
    404: 'This change is no longer available. Refresh the settings.',
    409: 'The configuration changed or conflicts with this draft. Refresh and review before continuing.',
    413: 'This draft is too large. Review fewer changes together.',
    422: 'An option is unavailable. Refresh to see qualified values.',
    429: 'Too many requests. Wait a minute and retry.',
    503: 'Gym booking settings are unavailable. Configuration storage or its baseline may not be ready.',
  })[error.status] || 'Could not load booking settings. Check your connection and try again.';
}
