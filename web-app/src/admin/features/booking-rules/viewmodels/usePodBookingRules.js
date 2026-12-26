import { useEffect, useMemo, useRef, useState } from 'react';
import { useAdminSession } from '../../../auth/adminSessionContext';
import { errorText, publicationReviewed, rulesApi, sameRevision } from '../services/bookingRulesApi';
import { delta, normalizePeriod, podSectionUpdate, validate } from '../models/bookingRules';

const weekdays = [0, 1, 2, 3, 4, 5, 6];

const normalize = configuration => ({
  ...configuration,
  hours: Object.fromEntries(weekdays.map(day => [day, (configuration.hours?.[day] || []).map(normalizePeriod)])),
  durations: { ...(configuration.durations || {}) },
  cleaning: Object.fromEntries(Object.entries(configuration.cleaning || {}).map(([id, window]) =>
    [id, { ...window, period: normalizePeriod(window.period) }])),
  exceptions: Object.fromEntries(Object.entries(configuration.exceptions || {}).map(([date, exception]) =>
    [date, exception && { ...exception, period: normalizePeriod(exception.period) }])),
});

export default function usePodBookingRules(section, scopedPublication, onPublished) {
  const { session } = useAdminSession();
  const publication = useMemo(() => rulesApi(session.request), [session]);
  const [pods, setPods] = useState([]);
  const [podId, setPodId] = useState('');
  const [podLoadStatus, setPodLoadStatus] = useState('loading');
  const [podLoadError, setPodLoadError] = useState('');
  const [podRetryVersion, setPodRetryVersion] = useState(0);
  const [configurationRetry, setConfigurationRetry] = useState(0);
  const [root, setRoot] = useState(null);
  const [base, setBase] = useState(null);
  const [draft, setDraft] = useState(null);
  const [status, setStatus] = useState('loading');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [review, setReview] = useState({ date: '' });
  const requestId = useRef(0);
  const mutation = useRef(false);
  const pendingDraft = useRef(null);

  useEffect(() => {
    let active = true;
    session.request({ path: '/pods', method: 'GET' }).then(response => {
      const list = response?.data?.data;
      if (active && Array.isArray(list)) {
        setPods(list);
        setPodId(current => current && list.some(pod => pod.id === current) ? current : list[0]?.id || '');
        setPodLoadStatus(list.length ? 'ready' : 'empty');
      } else if (active) {
        setPodLoadStatus('error'); setPodLoadError('Could not load pods for booking configuration.');
      }
    }).catch(requestError => {
      if (active && requestError?.kind !== 'cancelled') {
        setPodLoadStatus('error');
        setPodLoadError(requestError?.status === 401 ? 'Your Admin session has expired. Sign in again to continue.' : 'Could not load pods for booking configuration.');
      }
    });
    return () => { active = false; };
  }, [session, podRetryVersion]);

  useEffect(() => {
    if (!podId || scopedPublication === null) return undefined;
    if (!scopedPublication) {
      setStatus('error');
      setError('Pod publication is unavailable until scoped booking revisions are enabled.');
      return undefined;
    }
    const controller = new AbortController();
    const current = ++requestId.current;
    const request = publication.current(controller.signal, podId);
    request.then(record => {
      if (controller.signal.aborted || current !== requestId.current) return;
      const configuration = normalize(record.configuration);
      setRoot(record);
      setBase(configuration); setDraft(structuredClone({ ...configuration, ...pendingDraft.current }));
      pendingDraft.current = null;
      setStatus('ready');
    }).catch(requestError => {
      if (controller.signal.aborted || current !== requestId.current) return;
      setStatus('error'); setError(requestError?.status === 503 ? 'Per-pod configuration is not installed yet. Apply the reviewed database migration first.' : 'Could not load this pod configuration.');
    });
    return () => controller.abort();
  }, [publication, podId, configurationRetry, scopedPublication]);

  const changes = base && draft ? delta(base, draft) : {};
  const update = base && draft ? podSectionUpdate(section, base, draft) : null;
  const validationOptions = { allowTodayException: true };
  const errors = update && root ? validate(update.configuration, delta(base, update.configuration), undefined, root.localDate, validationOptions) : {};
  delete errors.date;
  const edit = callback => {
    setReview({ date: '' });
    setDraft(current => { const next = structuredClone(current); callback(next); return next; });
  };

  const amendment = update ? delta(base, update.configuration) : {};
  const reviewErrors = root && update ? validate(update.configuration, amendment, review.date || undefined, root.localDate, validationOptions) : {};
  if (!review.date) delete reviewErrors.date;
  const canReview = Boolean(update?.dirty && !Object.keys(reviewErrors).length && !saving);

  async function previewDraft() {
    if (!canReview || mutation.current) return;
    mutation.current = true;
    setSaving(true);
    const command = review.command ?? {
      type: 'PUBLISH', id: crypto.randomUUID(), change: crypto.randomUUID(),
      podId, expectedVersion: root.revision, changes: structuredClone(amendment),
      ...(review.date && { effectiveDate: review.date }),
    };
    for (const periods of Object.values(command.changes.hours ?? {})) periods.sort();
    try {
      const [report, effective] = await Promise.all([
        publication.preview(command),
        review.date ? publication.effective(review.date, undefined, podId) : null,
      ]);
      sameRevision(root, report, ...(effective ? [effective] : []));
      setReview({ date: review.date, command, preview: report, comparisonBase: effective?.configuration });
    } catch (failure) {
      setReview({ date: review.date, error: errorText(failure) });
    } finally {
      mutation.current = false;
      setSaving(false);
    }
  }

  const canPublish = () => !saving && publicationReviewed(review.command, review.preview);

  async function publish() {
    if (!canPublish() || mutation.current) return false;
    mutation.current = true;
    setSaving(true);
    let committed;
    try {
      committed = await publication.commit(review.command, review.preview);
    } catch (failure) {
      setReview(current => ({ ...current, error: errorText(failure) }));
      return false;
    } finally {
      mutation.current = false;
      setSaving(false);
    }
    setReview({ date: '' });
    setStatus('loading');
    // Rebase unsaved edits from the other sections onto the committed record.
    pendingDraft.current = update.pending;
    setConfigurationRetry(value => value + 1);
    onPublished?.(review.command.expectedVersion, committed.version);
    return true;
  }

  function retry() {
    if (mutation.current) return;
    setError('');
    setReview({ date: '' });
    if (podLoadStatus === 'error') {
      setPodLoadStatus('loading');
      setPodRetryVersion(value => value + 1);
    } else {
      setStatus('loading');
      setConfigurationRetry(value => value + 1);
    }
  }

  function discard() {
    if (mutation.current || !base) return;
    pendingDraft.current = null;
    setReview({ date: '' });
    setError('');
    setStatus('loading');
    setConfigurationRetry(value => value + 1);
  }

  function selectPod(nextPodId) {
    if (mutation.current || nextPodId === podId) return;
    pendingDraft.current = null;
    setStatus('loading'); setError(''); setRoot(null); setBase(null); setDraft(null);
    setReview({ date: '' });
    setPodId(nextPodId);
  }

  return {
    pods, podId, setPodId: selectPod, podLoadStatus, podLoadError, root, base, draft, errors, edit,
    loading: status === 'loading', ready: status === 'ready', saving, error, retry, discard,
    dirty: Boolean(update?.dirty), hasDraft: Object.keys(changes).length > 0, allowTodayException: true,
    review: {
      ...review, scopedPublication, base, draft: update?.configuration, root, amendment,
      errors: reviewErrors, canReview, previewDraft, canPublish, publish, loading: saving,
      setDate: date => setReview({ date }),
    },
  };
}
