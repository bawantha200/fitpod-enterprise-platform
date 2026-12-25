import { useCallback, useEffect, useState } from 'react';
import useCafeAdminApi from '../../cafe-management/viewmodels/useCafeAdminApi';
import { emptyPromotionForm, promotionToForm, validatePromotionForm } from '../models/promotionForm';
import {
  mockCampaigns,
  mockNotifications,
  audienceOptions,
  channelOptions,
  deliveryOptions,
} from '../models/promotionModel';

export default function usePromotionManagement() {
  const api = useCafeAdminApi();
  const [promotions, setPromotions] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [catalog, setCatalog] = useState({ categories: [], items: [] });
  const [catalogError, setCatalogError] = useState('');
  const [actionError, setActionError] = useState('');
  const [notice, setNotice] = useState('');
  const [busyPromotionId, setBusyPromotionId] = useState(null);
  const [isSaving, setIsSaving] = useState(false);
  const [showPromotionForm, setShowPromotionForm] = useState(false);
  const [editingPromotion, setEditingPromotion] = useState(null);
  const [promotionForm, setPromotionForm] = useState(emptyPromotionForm);
  const [formErrors, setFormErrors] = useState({});
  const [saveError, setSaveError] = useState('');
  const [detailsPromotion, setDetailsPromotion] = useState(null);
  const [isLoadingDetails, setIsLoadingDetails] = useState(false);

  const reloadPromotions = useCallback(async () => {
    setIsLoading(true);
    setLoadError('');
    try {
      setPromotions(await api.getPromotions());
      return true;
    } catch (error) {
      setLoadError(error.message || 'Could not load Café promotions.');
      return false;
    } finally {
      setIsLoading(false);
    }
  }, [api]);

  const reloadCatalog = useCallback(async () => {
    setCatalogError('');
    try {
      const [categories, items] = await Promise.all([api.getCategories(), api.getMenuItems()]);
      setCatalog({ categories, items });
      return true;
    } catch (error) {
      setCatalogError(error.message || 'Could not load Café products and categories.');
      return false;
    }
  }, [api]);

  useEffect(() => {
    let cancelled = false;
    api.getPromotions()
      .then((loadedPromotions) => { if (!cancelled) setPromotions(loadedPromotions); })
      .catch((error) => { if (!cancelled) setLoadError(error.message || 'Could not load Café promotions.'); })
      .finally(() => { if (!cancelled) setIsLoading(false); });
    Promise.all([api.getCategories(), api.getMenuItems()])
      .then(([categories, items]) => { if (!cancelled) setCatalog({ categories, items }); })
      .catch((error) => { if (!cancelled) setCatalogError(error.message || 'Could not load Café products and categories.'); });
    return () => { cancelled = true; };
  }, [api]);

  const closePromotionForm = useCallback(() => {
    setShowPromotionForm(false);
    setEditingPromotion(null);
    setFormErrors({});
    setSaveError('');
  }, []);

  const openCreatePromotion = useCallback(() => {
    setEditingPromotion(null);
    setPromotionForm(emptyPromotionForm());
    setFormErrors({});
    setSaveError('');
    setActionError('');
    setShowPromotionForm(true);
  }, []);

  const openEditPromotion = useCallback(async (promotion) => {
    setIsLoadingDetails(true);
    setActionError('');
    setSaveError('');
    try {
      const fresh = await api.getPromotion(promotion.id);
      setPromotions((current) => current.map((entry) => entry.id === fresh.id ? fresh : entry));
      setEditingPromotion(fresh);
      setPromotionForm(promotionToForm(fresh));
      setFormErrors({});
      setShowPromotionForm(true);
    } catch (error) {
      setActionError(error.message || 'Could not load promotion details.');
    } finally {
      setIsLoadingDetails(false);
    }
  }, [api]);

  const openPromotionDetails = useCallback(async (promotion) => {
    setDetailsPromotion(null);
    setIsLoadingDetails(true);
    setActionError('');
    try {
      const fresh = await api.getPromotion(promotion.id);
      setDetailsPromotion(fresh);
      setPromotions((current) => current.map((entry) => entry.id === fresh.id ? fresh : entry));
    } catch (error) {
      setActionError(error.message || 'Could not load promotion details.');
    } finally {
      setIsLoadingDetails(false);
    }
  }, [api]);

  const refreshPromotion = useCallback(async (promotionId) => {
    const refreshed = await api.getPromotion(promotionId);
    setPromotions((current) => current.map((entry) => entry.id === refreshed.id ? refreshed : entry));
    setDetailsPromotion((current) => current?.id === refreshed.id ? refreshed : current);
    return refreshed;
  }, [api]);

  const savePromotion = async () => {
    const validation = validatePromotionForm(promotionForm);
    setFormErrors(validation.errors);
    if (Object.keys(validation.errors).length) return false;

    setSaveError('');
    setActionError('');
    setNotice('');
    setIsSaving(true);
    try {
      const saved = editingPromotion
        ? await api.updatePromotion(editingPromotion.id, validation.payload)
        : await api.createPromotion(validation.payload);
      setPromotions((current) => current.some((entry) => entry.id === saved.id)
        ? current.map((entry) => entry.id === saved.id ? saved : entry)
        : [saved, ...current]);
      let refreshFailed = false;
      try {
        await refreshPromotion(saved.id);
      } catch {
        refreshFailed = true;
      }
      const listRefreshed = await reloadPromotions();
      setNotice(`Promotion “${saved.name}” ${editingPromotion ? 'updated' : 'created'} and saved.`);
      if (refreshFailed || !listRefreshed) {
        setActionError('The promotion was saved, but its refreshed details could not be loaded. Use Refresh to check the current backend record.');
      }
      closePromotionForm();
      return true;
    } catch (error) {
      setFormErrors(error.fieldErrors || {});
      setSaveError(error.message || 'Could not save the promotion. Please try again.');
      return false;
    } finally {
      setIsSaving(false);
    }
  };

  const togglePromotionActive = useCallback(async (promotion) => {
    setBusyPromotionId(promotion.id);
    setActionError('');
    setNotice('');
    try {
      const updated = await api.setPromotionActive(promotion.id, !promotion.isActive);
      setPromotions((current) => current.map((entry) => entry.id === updated.id ? updated : entry));
      let refreshed = updated;
      let refreshFailed = false;
      try {
        refreshed = await refreshPromotion(promotion.id);
      } catch {
        refreshFailed = true;
      }
      const listRefreshed = await reloadPromotions();
      setNotice(`Promotion “${refreshed.name}” ${refreshed.isActive ? 'activated' : 'deactivated'}.`);
      if (refreshFailed || !listRefreshed) {
        setActionError('The status change was saved, but refreshed details could not be loaded. Use Refresh to check the backend record.');
      }
    } catch (error) {
      setActionError(error.message || 'Could not change promotion status.');
    } finally {
      setBusyPromotionId(null);
    }
  }, [api, refreshPromotion, reloadPromotions]);

  // The existing announcements composer remains local/demo-only until a shared
  // notification delivery API and consent contract are available.
  const [form, setForm] = useState({
    title: '', audience: 'All customers', channel: 'In-app only', message: '', delivery: 'Send now',
  });
  const [showPreview, setShowPreview] = useState(false);
  const [drafts, setDrafts] = useState([]);
  const updateForm = (field, value) => setForm((previous) => ({ ...previous, [field]: value }));
  const saveDraft = () => {
    if (!form.title.trim() || !form.message.trim()) return false;
    setDrafts((previous) => [...previous, { ...form, id: `DR-${Date.now()}`, savedAt: new Date().toLocaleString() }]);
    return true;
  };
  const sendAnnouncement = () => {
    if (!form.title.trim() || !form.message.trim()) return false;
    setShowPreview(false);
    return true;
  };

  return {
    promotions,
    campaigns: mockCampaigns,
    notifications: mockNotifications,
    drafts,
    catalog,
    isLoading,
    loadError,
    catalogError,
    actionError,
    notice,
    busyPromotionId,
    isSaving,
    showPromotionForm,
    editingPromotion,
    promotionForm,
    formErrors,
    saveError,
    detailsPromotion,
    closePromotionDetails: () => setDetailsPromotion(null),
    isLoadingDetails,
    form,
    showPreview,
    audienceOptions,
    channelOptions,
    deliveryOptions,
    setPromotionForm,
    setShowPromotionForm,
    setShowPreview,
    updateForm,
    openCreatePromotion,
    openEditPromotion,
    openPromotionDetails,
    closePromotionForm,
    reloadPromotions,
    reloadCatalog,
    savePromotion,
    togglePromotionActive,
    saveDraft,
    sendAnnouncement,
  };
}
