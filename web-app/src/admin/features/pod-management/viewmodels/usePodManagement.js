import { useCallback, useEffect, useMemo, useState } from 'react';
import { listPods } from '../services/podService';

const getErrorMessage = (error) => error.response?.data?.message || error.message || 'Unable to load pods.';
const filterPods = (pods, query, status) => pods.filter((pod) => {
  if (status !== 'all' && pod.status !== status) return false;
  const normalized = query.trim().toLowerCase();
  return !normalized || [pod.name, pod.location, pod.id].some((value) => String(value || '').toLowerCase().includes(normalized));
});

function usePodManagement() {
  const [pods, setPods] = useState([]);
  const [selectedId, setSelectedId] = useState('');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const refreshPods = useCallback(async () => {
    setLoading(true);
    setError('');
    setSuccess('');
    try {
      const data = await listPods();
      setPods(data);
      const visiblePods = filterPods(data, search, statusFilter);
      setSelectedId((current) => visiblePods.some((pod) => pod.id === current) ? current : visiblePods[0]?.id || '');
      setSuccess(data.length ? `${data.length} pod${data.length === 1 ? '' : 's'} loaded.` : 'Pod list loaded.');
    } catch (requestError) {
      setError(getErrorMessage(requestError));
      setPods([]);
      setSelectedId('');
    } finally {
      setLoading(false);
    }
  }, [search, statusFilter]);

  useEffect(() => {
    let active = true;
    listPods().then((data) => {
      if (!active) return;
      setPods(data);
      setSelectedId(data[0]?.id || '');
      setSuccess(data.length ? `${data.length} pod${data.length === 1 ? '' : 's'} loaded.` : 'Pod list loaded.');
    }).catch((requestError) => {
      if (!active) return;
      setError(getErrorMessage(requestError));
      setPods([]);
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, []);

  const filteredPods = useMemo(() => filterPods(pods, search, statusFilter), [pods, search, statusFilter]);
  const selectedPod = pods.find((pod) => pod.id === selectedId) || null;

  const updateSearch = (value) => {
    setSearch(value);
    const matches = filterPods(pods, value, statusFilter);
    if (!matches.some((pod) => pod.id === selectedId)) setSelectedId(matches[0]?.id || '');
  };
  const updateStatusFilter = (value) => {
    setStatusFilter(value);
    const matches = filterPods(pods, search, value);
    if (!matches.some((pod) => pod.id === selectedId)) setSelectedId(matches[0]?.id || '');
  };

  return {
    pods, filteredPods, selectedId, selectedPod, search, statusFilter,
    updateSearch, updateStatusFilter, selectPod: setSelectedId,
    loading, error, success, refreshPods,
  };
}

export default usePodManagement;
