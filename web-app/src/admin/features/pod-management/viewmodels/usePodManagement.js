import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAdminSession } from '../../../auth/adminSessionContext.js';
import { createAdminPodApi } from '../services/podService.js';

const emptyForm = () => ({ name: '', location: '', description: '', capacity: '1', equipment: [], equipmentDraft: '', image_url: '' });
const getErrorMessage = (error) => error?.kind === 'forbidden' ? 'Your account is not authorized to manage pods.'
  : error?.kind === 'unauthorized' ? 'Your Admin session has expired. Sign in again to continue.'
    : error?.status === 409 ? (error.message || 'This pod cannot be changed while protected booking records exist.')
      : error?.message || 'Unable to load pods.';
const filterPods = (pods, query, status) => pods.filter((pod) => {
  if (status !== 'all' && pod.status !== status) return false;
  const normalized = query.trim().toLowerCase();
  return !normalized || [pod.name, pod.location, pod.id].some((value) => String(value || '').toLowerCase().includes(normalized));
});
function validate(form) {
  const errors = {};
  if (!form.name.trim()) errors.name = 'Pod name is required.';
  else if (form.name.trim().length > 100) errors.name = 'Use 100 characters or fewer.';
  if (!/^\d+$/.test(form.capacity) || Number(form.capacity) < 1) errors.capacity = 'Capacity must be a positive whole number.';
  if (form.image_url && !/^https?:\/\/[^\s]+$/i.test(form.image_url)) errors.image_url = 'Use an absolute HTTP or HTTPS URL.';
  if (form.equipment.some((item) => item.length > 100)) errors.equipment = 'Each equipment item must be 100 characters or fewer.';
  return errors;
}
const toFields = (form) => ({ name: form.name.trim(), location: form.location.trim() || null, description: form.description.trim() || null,
  capacity: Number(form.capacity), equipment: form.equipment, image_url: form.image_url.trim() || null });

export default function usePodManagement() {
  const { session } = useAdminSession();
  const api = useMemo(() => createAdminPodApi(session.request), [session]);
  const [pods, setPods] = useState([]); const [selectedId, setSelectedId] = useState('');
  const [search, setSearch] = useState(''); const [statusFilter, setStatusFilter] = useState('all');
  const [loadStatus, setLoadStatus] = useState('loading'); const [error, setError] = useState(''); const [notice, setNotice] = useState('');
  const [form, setForm] = useState(emptyForm); const [formOpen, setFormOpen] = useState(false); const [editingId, setEditingId] = useState(null); const [formErrors, setFormErrors] = useState({});
  const [formError, setFormError] = useState(''); const [saving, setSaving] = useState(false); const mutationLock = useRef(false); const requestId = useRef(0);
  const refreshPods = useCallback(async () => { const current = ++requestId.current; setLoadStatus('loading'); setError('');
    try { const data = await api.listPods(); if (current !== requestId.current) return; setPods(data); setSelectedId((id) => data.some((pod) => pod.id === id) ? id : data[0]?.id || ''); setLoadStatus('ready'); }
    catch (requestError) { if (current !== requestId.current) return; setError(getErrorMessage(requestError)); setLoadStatus('error'); }
  }, [api]);
  useEffect(() => { const timer = window.setTimeout(() => { void refreshPods(); }, 0); return () => { window.clearTimeout(timer); requestId.current += 1; }; }, [refreshPods]);
  const filteredPods = useMemo(() => filterPods(pods, search, statusFilter), [pods, search, statusFilter]);
  const selectedPod = pods.find((pod) => pod.id === selectedId) || null;
  const summary = useMemo(() => ({ total: pods.length, available: pods.filter((p) => p.status === 'AVAILABLE').length,
    occupied: pods.filter((p) => p.status === 'OCCUPIED').length, maintenance: pods.filter((p) => p.status === 'MAINTENANCE').length }), [pods]);
  const openAddForm = () => { setFormOpen(true); setEditingId(null); setForm(emptyForm()); setFormErrors({}); setFormError(''); };
  const openEditForm = (pod) => { setFormOpen(true); setEditingId(pod.id); setForm({ name: pod.name || '', location: pod.location || '', description: pod.description || '', capacity: String(pod.capacity || 1), equipment: [...pod.equipment], equipmentDraft: '', image_url: pod.image_url || '' }); setFormErrors({}); setFormError(''); };
  const closeForm = () => { if (!saving) { setFormOpen(false); setEditingId(null); setFormError(''); setFormErrors({}); } };
  const updateForm = (field, value) => { setForm((current) => ({ ...current, [field]: value })); setFormErrors((current) => ({ ...current, [field]: undefined })); setFormError(''); };
  const addEquipment = () => { const value = form.equipmentDraft.trim(); if (!value || form.equipment.some((item) => item.toLowerCase() === value.toLowerCase())) return false; updateForm('equipment', [...form.equipment, value]); setForm((current) => ({ ...current, equipmentDraft: '' })); return true; };
  const removeEquipment = (value) => updateForm('equipment', form.equipment.filter((item) => item !== value));
  const save = async () => { if (mutationLock.current) return false; const errors = validate(form); setFormErrors(errors); if (Object.keys(errors).length) return false;
    mutationLock.current = true; setSaving(true); setFormError('');
    try { const result = editingId ? await api.updatePod(editingId, toFields(form)) : await api.createPod(toFields(form));
      setPods((current) => editingId ? current.map((pod) => pod.id === result.id ? result : pod) : [...current, result]); setSelectedId(result.id); await refreshPods(); setFormOpen(false); setEditingId(null); setNotice(editingId ? 'Pod updated successfully.' : 'Pod created successfully.'); return true;
    } catch (saveError) { setFormError(getErrorMessage(saveError)); return false; } finally { mutationLock.current = false; setSaving(false); }
  };
  const setMaintenance = async (maintenance) => {
    if (!selectedPod || mutationLock.current || selectedPod.status === 'OCCUPIED') return false;
    mutationLock.current = true; setSaving(true); setFormError('');
    try { const result = await api.setMaintenance(selectedPod.id, maintenance); setPods((current) => current.map((pod) => pod.id === result.id ? result : pod)); setNotice(maintenance ? 'Pod placed in maintenance.' : 'Pod reopened.'); await refreshPods(); return true; }
    catch (requestError) { setFormError(getErrorMessage(requestError)); return false; }
    finally { mutationLock.current = false; setSaving(false); }
  };
  return { pods, filteredPods, selectedId, selectedPod, summary, search, statusFilter, setSearch, setStatusFilter, selectPod: setSelectedId,
    loadStatus, loading: loadStatus === 'loading', error, notice, clearNotice: () => setNotice(''), refreshPods, editingId, form, formErrors, formError,
    saving, formOpen, openAddForm, openEditForm, closeForm, updateForm, addEquipment, removeEquipment, save, setMaintenance };
}
