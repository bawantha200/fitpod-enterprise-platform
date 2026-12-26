import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAdminSession } from '../../../auth/adminSessionContext.js';
import {
  createAdminBookingPricingApi, bookingPricingErrorMessage,
} from '../services/adminBookingPricingApi.js';
import {
  filterPricingRules, summarizePricingRules, toPricingRuleForm, validatePricingRule,
  emptyPricingRuleForm,
} from '../models/bookingPricingModel.js';

const EMPTY_RULES = [];

function orderRules(rules) {
  return [...rules].sort((left, right) => Number(right.is_default) - Number(left.is_default)
    || left.created_at.localeCompare(right.created_at) || left.id.localeCompare(right.id));
}

function replaceRule(rules, rule) {
  const found = rules.some((item) => item.id === rule.id);
  return orderRules(found ? rules.map((item) => item.id === rule.id ? rule : item) : [...rules, rule]);
}

export default function useBookingPrices() {
  const { session } = useAdminSession();
  const api = useMemo(() => createAdminBookingPricingApi(session.request), [session]);
  const [dataApi, setDataApi] = useState(api);
  const [formApi, setFormApi] = useState(api);
  const [rules, setRules] = useState([]);
  const [pods, setPods] = useState([]);
  const [podId, setPodId] = useState('');
  const [podLoadStatus, setPodLoadStatus] = useState('loading');
  const [podLoadError, setPodLoadError] = useState('');
  const [podRetryVersion, setPodRetryVersion] = useState(0);
  const [loadStatus, setLoadStatus] = useState('loading');
  const [loadError, setLoadError] = useState('');
  const [refreshError, setRefreshError] = useState('');
  const [retryVersion, setRetryVersion] = useState(0);
  const hasLoaded = useRef(false);
  const lastApi = useRef(api);
  const loadRequestId = useRef(0);
  const loadController = useRef(null);
  const mutationLock = useRef(false);
  const [isMutating, setIsMutating] = useState(false);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [typeFilter, setTypeFilter] = useState('all');
  const [editingId, setEditingId] = useState(null);
  const [editingVersion, setEditingVersion] = useState(null);
  const [form, setForm] = useState(emptyPricingRuleForm);
  const [validationErrors, setValidationErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [saveConfirmation, setSaveConfirmation] = useState(null);
  const [activationTarget, setActivationTarget] = useState(null);
  const [activationError, setActivationError] = useState('');
  const [notice, setNotice] = useState('');

  const loadRules = useCallback(async () => {
    loadController.current?.abort();
    const controller = new AbortController();
    loadController.current = controller;
    const requestId = ++loadRequestId.current;
    const hadData = hasLoaded.current;
    if (hadData) {
      setLoadStatus('refreshing');
      setRefreshError('');
    } else {
      setLoadStatus('loading');
      setLoadError('');
    }
    try {
      const result = await api.listPricingRules(controller.signal, podId || undefined);
      if (controller.signal.aborted || requestId !== loadRequestId.current) return false;
      setDataApi(api);
      setRules(orderRules(result));
      hasLoaded.current = true;
      setLoadStatus('ready');
      setLoadError('');
      setRefreshError('');
      return true;
    } catch (error) {
      if (controller.signal.aborted || requestId !== loadRequestId.current || error?.kind === 'cancelled') return false;
      if (import.meta.env?.DEV) console.debug('[Admin Booking Pricing]', {
        stage: 'load-rules', kind: error?.kind || error?.name || 'unknown', status: error?.status,
      });
      const message = bookingPricingErrorMessage(error);
      if (hadData) {
        setLoadStatus('ready');
        setRefreshError(message);
      } else {
        setLoadStatus('error');
        setLoadError(message);
      }
      return false;
    } finally {
      if (requestId === loadRequestId.current) loadController.current = null;
    }
  }, [api, podId]);

  useEffect(() => {
    let active = true;
    session.request({ path: '/pods', method: 'GET' }).then((response) => {
      if (!active) return;
      const list = response?.data?.success === true && Array.isArray(response.data.data) ? response.data.data : null;
      if (!list) { setPodLoadStatus('error'); setPodLoadError('Could not load pods for booking pricing.'); return; }
      setPods(list);
      setPodId((current) => current && list.some(pod => pod.id === current) ? current : list[0]?.id || '');
      setPodLoadStatus(list.length ? 'ready' : 'empty');
    }).catch((error) => {
      if (active && error?.kind !== 'cancelled') {
        setPodLoadStatus('error');
        setPodLoadError(error?.status === 401 ? 'Your Admin session has expired. Sign in again to continue.' : 'Could not load pods for booking pricing.');
      }
    });
    return () => { active = false; };
  }, [session, podRetryVersion]);

  useEffect(() => {
    if (podLoadStatus !== 'ready' || !podId) return undefined;
    const timer = window.setTimeout(() => {
      if (lastApi.current !== api) {
        lastApi.current = api;
        hasLoaded.current = false;
        setRules([]);
        setLoadStatus('loading');
        setLoadError('');
        setRefreshError('');
        setDataApi(api);
        setEditingId(null);
        setEditingVersion(null);
        setForm(emptyPricingRuleForm());
        setValidationErrors({});
        setFormError('');
        setSaveConfirmation(null);
        setActivationTarget(null);
        setActivationError('');
        setNotice('');
        setFormApi(null);
      }
      void loadRules();
    }, 0);
    return () => {
      window.clearTimeout(timer);
      loadController.current?.abort();
      loadRequestId.current += 1;
    };
  }, [api, loadRules, retryVersion, podLoadStatus, podId]);

  const sessionReady = dataApi === api;
  const sessionRules = sessionReady ? rules : EMPTY_RULES;
  const visibleLoadStatus = sessionReady ? loadStatus : 'loading';
  const filteredRules = useMemo(() => filterPricingRules(sessionRules, {
    search, status: statusFilter, type: typeFilter,
  }), [sessionRules, search, statusFilter, typeFilter]);
  const statistics = useMemo(() => summarizePricingRules(sessionRules), [sessionRules]);

  const openAddForm = () => {
    setFormApi(api);
    setEditingId(null);
    setEditingVersion(null);
    setForm(emptyPricingRuleForm());
    setValidationErrors({});
    setFormError('');
  };
  const openEditForm = (rule) => {
    setFormApi(api);
    setEditingId(rule.id);
    setEditingVersion(rule.updated_at);
    setForm(toPricingRuleForm(rule));
    setValidationErrors({});
    setFormError('');
  };
  const closeForm = () => {
    if (mutationLock.current) return;
    setSaveConfirmation(null);
    setEditingId(null);
    setEditingVersion(null);
    setForm(emptyPricingRuleForm());
    setValidationErrors({});
    setFormError('');
  };
  const updateForm = (field, value) => {
    setForm((current) => ({ ...current, [field]: value }));
    setValidationErrors((current) => ({ ...current, [field]: undefined, time: undefined }));
    setFormError('');
  };
  const toggleDay = (day) => {
    const next = form.applicable_days.includes(day)
      ? form.applicable_days.filter((value) => value !== day)
      : [...form.applicable_days, day].sort((a, b) => a - b);
    updateForm('applicable_days', next);
  };

  const requestSaveConfirmation = () => {
    if (visibleLoadStatus !== 'ready' || isMutating) return false;
    const editing = sessionRules.find((rule) => rule.id === editingId);
    const errors = validatePricingRule(form, {
      isDefault: Boolean(editing?.is_default), rules, excludeId: editingId,
    });
    setValidationErrors(errors);
    setFormError('');
    if (Object.keys(errors).length) return false;
    setSaveConfirmation(editingId ? 'edit' : 'add');
    return true;
  };

  const confirmSave = async () => {
    if (!saveConfirmation || mutationLock.current || visibleLoadStatus !== 'ready') return false;
    const editing = sessionRules.find((rule) => rule.id === editingId);
    const errors = validatePricingRule(form, {
      isDefault: Boolean(editing?.is_default), rules, excludeId: editingId,
    });
    setValidationErrors(errors);
    if (Object.keys(errors).length) {
      setSaveConfirmation(null);
      return false;
    }
    mutationLock.current = true;
    setIsMutating(true);
    setFormError('');
    loadController.current?.abort();
    loadRequestId.current += 1;
    const fields = {
      rule_name: form.rule_name.trim(),
      price_per_hour: form.price_per_hour.trim(),
      ...(editing?.is_default ? {} : {
        start_time: form.start_time,
        end_time: form.end_time,
        applicable_days: [...form.applicable_days],
      }),
    };
    try {
      const rule = editingId
        ? await api.updatePricingRule(editingId, fields, editingVersion, undefined, podId || undefined)
        : await api.createPricingRule(fields, undefined, podId || undefined);
      setDataApi(api);
      setRules((current) => replaceRule(current, rule));
      setLoadStatus('ready');
      setLoadError('');
      setRefreshError('');
      setNotice(editingId ? 'Pricing rule updated. The change applies to newly priced bookings only.'
        : 'Pricing rule created. The change applies to newly priced bookings only.');
      setSaveConfirmation(null);
      return true;
    } catch (error) {
      if (error?.kind !== 'cancelled') setFormError(bookingPricingErrorMessage(error));
      setSaveConfirmation(null);
      return false;
    } finally {
      mutationLock.current = false;
      setIsMutating(false);
    }
  };

  const requestActivationChange = (rule) => {
    if (!rule.is_default && !mutationLock.current) {
      setActivationError('');
      setActivationTarget(rule);
    }
  };
  const confirmActivationChange = async () => {
    if (!activationTarget || mutationLock.current) return false;
    mutationLock.current = true;
    setIsMutating(true);
    setActivationError('');
    loadController.current?.abort();
    loadRequestId.current += 1;
    const target = activationTarget;
    try {
      const rule = await api.setPricingRuleActivation(target.id, !target.is_active, target.updated_at, undefined, podId || undefined);
      setDataApi(api);
      setRules((current) => replaceRule(current, rule));
      setLoadStatus('ready');
      setRefreshError('');
      setNotice(`Pricing rule ${rule.is_active ? 'activated' : 'deactivated'}. The change applies to newly priced bookings only.`);
      setActivationTarget(null);
      return true;
    } catch (error) {
      if (error?.kind !== 'cancelled') setActivationError(bookingPricingErrorMessage(error));
      return false;
    } finally {
      mutationLock.current = false;
      setIsMutating(false);
    }
  };

  const retry = () => setRetryVersion((version) => version + 1);
  const retryPods = () => setPodRetryVersion((version) => version + 1);
  const refreshRules = () => loadRules();
  const clearFilters = () => { setSearch(''); setStatusFilter('all'); setTypeFilter('all'); };

  return {
    rules: sessionRules, filteredRules, statistics, search, statusFilter, typeFilter,
    setSearch, setStatusFilter, setTypeFilter, clearFilters,
    loadStatus: visibleLoadStatus, sessionReady,
    loadError: sessionReady ? loadError : '', refreshError: sessionReady ? refreshError : '', retry, refreshRules,
    editingId, form, validationErrors, formError, formSessionReady: sessionReady && formApi === api,
    openAddForm, openEditForm, closeForm,
    updateForm, toggleDay, requestSaveConfirmation, saveConfirmation,
    confirmSave, cancelSaveConfirmation: () => setSaveConfirmation(null), isMutating,
    activationTarget: sessionReady ? activationTarget : null, requestActivationChange, confirmActivationChange,
    activationError: sessionReady ? activationError : '',
    cancelActivationChange: () => { if (!mutationLock.current) { setActivationTarget(null); setActivationError(''); } },
    notice, clearNotice: () => setNotice(''), pods, podId, setPodId, podLoadStatus, podLoadError, retryPods,
    integrationAvailable: sessionReady && loadStatus === 'ready',
  };
}
