
import { useState } from 'react';

import {
  mockPromotions,
  mockCampaigns,
  mockNotifications,
  audienceOptions,
  channelOptions,
  deliveryOptions,
} from '../models/promotionModel';

export default function usePromotionManagement() {
  const [promotions, setPromotions] = useState(mockPromotions);
  const [campaigns, setCampaigns] = useState(mockCampaigns);
  const [notifications, setNotifications] = useState(mockNotifications);

  const [form, setForm] = useState({
    title: 'Fuel your next session',
    audience: 'All customers',
    channel: 'In-app + Email',
    message:
      'Enjoy 10% off your cafe order with FIT10 this November. Refuel after your FitPod session.',
    delivery: 'Send now',
  });

  const [showPreview, setShowPreview] = useState(false);
  const [showPromotionForm, setShowPromotionForm] = useState(false);
  const [editingPromotion, setEditingPromotion] = useState(null);

  const [drafts, setDrafts] = useState([]);

  const updateForm = (field, value) => {
    setForm((previous) => ({
      ...previous,
      [field]: value,
    }));
  };

  const openCreatePromotion = () => {
    setEditingPromotion(null);
    setShowPromotionForm(true);
  };

  const openEditPromotion = (promotion) => {
    setEditingPromotion(promotion);
    setShowPromotionForm(true);
  };

  const savePromotion = (promotionData) => {
    if (editingPromotion) {
      setPromotions((previous) =>
        previous.map((promotion) =>
          promotion.id === editingPromotion.id
            ? { ...promotion, ...promotionData }
            : promotion
        )
      );
    } else {
      const newPromotion = {
        ...promotionData,
        id: `PR-${Date.now()}`,
        status: 'Active',
        image:
          'https://placehold.co/600x220/202020/B6FF00?text=New+Promotion',
        action: 'Edit promotion',
      };

      setPromotions((previous) => [...previous, newPromotion]);
    }

    setShowPromotionForm(false);
    setEditingPromotion(null);
  };

  const saveDraft = () => {
    if (!form.title.trim() || !form.message.trim()) {
      return false;
    }

    setDrafts((previous) => [
      ...previous,
      {
        ...form,
        id: `DR-${Date.now()}`,
        savedAt: new Date().toLocaleString(),
      },
    ]);

    return true;
  };

  const sendAnnouncement = () => {
    if (!form.title.trim() || !form.message.trim()) {
      return false;
    }

    const newNotification = {
      id: `NT-${Date.now()}`,
      sent: new Date().toLocaleDateString(),
      title: form.title,
      audience: form.audience,
      delivered: 'Demo',
    };

    setNotifications((previous) => [
      newNotification,
      ...previous,
    ]);

    setShowPreview(false);

    return true;
  };

  return {
    promotions,
    campaigns,
    notifications,
    drafts,

    form,
    showPreview,
    showPromotionForm,
    editingPromotion,

    audienceOptions,
    channelOptions,
    deliveryOptions,

    updateForm,

    setShowPreview,
    setShowPromotionForm,

    openCreatePromotion,
    openEditPromotion,
    savePromotion,

    saveDraft,
    sendAnnouncement,
  };
}
