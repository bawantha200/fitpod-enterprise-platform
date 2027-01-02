import { useState, useEffect, useRef } from 'react';
import { useAdminSession } from '../../../auth/adminSessionContext';
import { customers, initial, statuses } from '../models/userManagementModel';

function useResource(session, path, params, revision) {
  const [state, setState] = useState(null);
  const key = JSON.stringify({ path, params, revision });
  useEffect(() => {
    const { path, params } = JSON.parse(key);
    if (path === null) return;
    const controller = new AbortController();
    const save = (result) => {
      if (!controller.signal.aborted) setState({ key, ...result });
    };
    const timer = setTimeout(
      () =>
        customers(session, path, { params, signal: controller.signal }).then(
          (data) => save({ data }),
          (error) => save({ error: error.message }),
        ),
      params?.search ? 300 : 0,
    );
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [session, key]);
  return state?.key === key ? state : {};
}
export default function useUserManagement() {
  const { session } = useAdminSession();
  const [filters, setFilters] = useState(initial);
  const [revision, setRevision] = useState(0);
  const [selection, setSelection] = useState(0);
  const [id, setId] = useState(null);
  const [target, setTarget] = useState('');
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState('');
  const lock = useRef(false);
  const stats = useResource(session, '/stats', undefined, revision);
  const list = useResource(session, '', filters, revision);
  const detail = useResource(session, id ? '/' + id : null, undefined, selection + ':' + revision);
  const retry = () => setRevision((n) => n + 1);
  function select(value) {
    if (lock.current) return;
    setId(value);
    setTarget('');
    setError('');
    if (value) {
      setNotice('');
      setSelection((n) => n + 1);
    }
  }
  async function submit(event) {
    event.preventDefault();
    if (lock.current) return;
    const reason = new FormData(event.currentTarget).get('reason');
    lock.current = true;
    setPending(true);
    setError('');
    try {
      if (target === 'RESET_PASSWORD') {
        const result = await customers(session, '/' + id + '/password-reset', {
          method: 'POST',
          data: { version: detail.data.version, reason },
        });
        if (result.status !== 'ACCEPTED') throw new Error('Unable to confirm the reset request.');
        setNotice('Password reset email accepted for delivery. Existing sessions are revoked when the customer completes the reset.');
        setId(null);
        setTarget('');
        retry();
        return;
      }
      const result = await customers(session, '/' + id + '/status', {
        method: 'PATCH',
        data: { status: target, version: detail.data.version, ...(reason && { reason }) },
      });
      if (result.status !== target) throw new Error('Unable to confirm the change.');
      setNotice('Account status updated to ' + statuses[target] + '.');
      setId(null);
      setTarget('');
      if (list.data?.items.length === 1 && filters.page > 1 && filters.status)
        setFilters({ ...filters, page: filters.page - 1 });
      retry();
    } catch (e) {
      setError(e.message);
    } finally {
      lock.current = false;
      setPending(false);
    }
  }
  return {
    stats,
    list,
    detail,
    filters,
    update: (patch) => {
      setNotice('');
      setFilters({ ...filters, page: 1, ...patch });
    },
    retry,
    id,
    select,
    target,
    setTarget,
    error,
    submit,
    pending,
    notice,
  };
}
