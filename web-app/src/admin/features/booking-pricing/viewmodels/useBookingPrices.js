import { useMemo, useRef, useState } from 'react';
import {
  addPricingRule, bookingPricingApiAvailable, bookingPricingDemoEnabled,
  createDevelopmentPricingRules, editPricingRule, emptyPricingRuleForm,
  filterPricingRules, setPricingRuleActive, summarizePricingRules,
  toPricingRuleForm, validatePricingRule,
} from '../models/bookingPricingModel';

const unavailableMessage = 'Booking pricing data is unavailable. Admin Pricing API integration is not enabled; no demo data was loaded.';

export default function useBookingPrices() {
  const [rules, setRules] = useState(() => bookingPricingDemoEnabled ? createDevelopmentPricingRules() : []);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [typeFilter, setTypeFilter] = useState('all');
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState(emptyPricingRuleForm);
  const [validationErrors, setValidationErrors] = useState({});
  const [saveConfirmation, setSaveConfirmation] = useState(null);
  const saveConfirmationInProgress = useRef(false);
  const [activationTarget, setActivationTarget] = useState(null);
  const [activationError, setActivationError] = useState('');
  const [notice, setNotice] = useState('');

  const filteredRules = useMemo(() => filterPricingRules(rules, {
    search, status: statusFilter, type: typeFilter,
  }), [rules, search, statusFilter, typeFilter]);
  const statistics = useMemo(() => summarizePricingRules(rules), [rules]);

  const openAddForm = () => {
    setEditingId(null);
    setForm(emptyPricingRuleForm());
    setValidationErrors({});
  };
  const openEditForm = (rule) => {
    setEditingId(rule.id);
    setForm(toPricingRuleForm(rule));
    setValidationErrors({});
  };
  const closeForm = () => {
    setSaveConfirmation(null);
    saveConfirmationInProgress.current = false;
    setEditingId(null);
    setForm(emptyPricingRuleForm());
    setValidationErrors({});
  };
  const updateForm = (field, value) => {
    setForm((current) => ({ ...current, [field]: value }));
    setValidationErrors((current) => ({ ...current, [field]: undefined, time: undefined }));
  };
  const toggleDay = (day) => {
    const next = form.applicable_days.includes(day)
      ? form.applicable_days.filter((value) => value !== day)
      : [...form.applicable_days, day].sort((a, b) => a - b);
    updateForm('applicable_days', next);
  };

  const requestSaveConfirmation = () => {
    if (!bookingPricingDemoEnabled) return false;
    const editing = rules.find((rule) => rule.id === editingId);
    const errors = validatePricingRule(form, {
      isDefault: Boolean(editing?.is_default), rules, excludeId: editingId,
    });
    setValidationErrors(errors);
    if (Object.keys(errors).length) return false;
    saveConfirmationInProgress.current = false;
    setSaveConfirmation(editingId ? 'edit' : 'add');
    return true;
  };

  const confirmSave = () => {
    if (!saveConfirmation || !bookingPricingDemoEnabled || saveConfirmationInProgress.current) return false;
    saveConfirmationInProgress.current = true;
    const editing = rules.find((rule) => rule.id === editingId);
    const errors = validatePricingRule(form, {
      isDefault: Boolean(editing?.is_default), rules, excludeId: editingId,
    });
    if (Object.keys(errors).length) {
      setValidationErrors(errors);
      setSaveConfirmation(null);
      saveConfirmationInProgress.current = false;
      return false;
    }
    setRules((current) => editingId
      ? editPricingRule(current, editingId, form)
      : addPricingRule(current, form));
    setNotice(saveConfirmation === 'edit'
      ? 'Pricing rule updated in browser memory only.'
      : 'Pricing rule added in browser memory only.');
    setSaveConfirmation(null);
    return true;
  };
  const cancelSaveConfirmation = () => {
    saveConfirmationInProgress.current = false;
    setSaveConfirmation(null);
  };

  const requestActivationChange = (rule) => {
    if (!rule.is_default) { setActivationError(''); setActivationTarget(rule); }
  };
  const confirmActivationChange = () => {
    if (!activationTarget || !bookingPricingDemoEnabled) return;
    const nextState = !activationTarget.is_active;
    if (nextState) {
      const errors = validatePricingRule(toPricingRuleForm(activationTarget), { rules, excludeId: activationTarget.id });
      if (Object.keys(errors).length) {
        setActivationError(errors.time || errors.applicable_days || 'This rule is not valid for activation.');
        return;
      }
    }
    setRules((current) => setPricingRuleActive(current, activationTarget.id, nextState));
    setNotice(`Pricing rule ${nextState ? 'activated' : 'deactivated'} in browser memory only.`);
    setActivationTarget(null);
  };
  const clearFilters = () => { setSearch(''); setStatusFilter('all'); setTypeFilter('all'); };

  return {
    rules, filteredRules, statistics, search, statusFilter, typeFilter,
    setSearch, setStatusFilter, setTypeFilter, clearFilters,
    editingId, form, validationErrors, openAddForm, openEditForm, closeForm,
    updateForm, toggleDay, requestSaveConfirmation, saveConfirmation,
    confirmSave, cancelSaveConfirmation, activationTarget, requestActivationChange,
    confirmActivationChange, activationError,
    cancelActivationChange: () => { setActivationTarget(null); setActivationError(''); },
    notice, clearNotice: () => setNotice(''), demoMode: bookingPricingDemoEnabled,
    integrationAvailable: bookingPricingApiAvailable || bookingPricingDemoEnabled,
    error: bookingPricingDemoEnabled ? '' : unavailableMessage,
  };
}
