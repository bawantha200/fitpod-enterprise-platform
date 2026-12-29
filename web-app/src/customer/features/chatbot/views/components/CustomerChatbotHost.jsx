import { useEffect, useState } from 'react';
import authService from '../../../../../shared/services/auth/authService';
import { customerChatIdentity, isCustomerChatRoute } from '../../models/chatbotModel';
import { createCustomerChatbotApi } from '../../services/chatbotApi';
import apiClient from '../../../../../shared/services/api/apiClient.js';
import CustomerChatbot from './CustomerChatbot';

export default function CustomerChatbotHost({ pathname }) {
  const [settingsState, setSettingsState] = useState({ status: 'loading', settings: null });

  let token = null;
  let user = null;
  try {
    token = authService.getToken();
    user = authService.getCurrentUser();
  } catch {
    // Invalid local session data is treated as guest preview state.
  }
  const identityKey = customerChatIdentity(token, user);
  const customerPath = isCustomerChatRoute(pathname) && !pathname.startsWith('/cafe-order/') && !/^\/wallet(?:\/|$)/.test(pathname)
    && !/^\/customer\/bookings\/[^/]+(?:\/(?:payment|receipt))?\/?$/.test(pathname);

  useEffect(() => {
    if (!customerPath) return undefined;
    const controller = new AbortController();
    createCustomerChatbotApi(apiClient).getSettings(controller.signal)
      .then((settings) => {
        if (!controller.signal.aborted && settings.enabled === true) setSettingsState({ status: 'ready', settings });
        else if (!controller.signal.aborted) setSettingsState({ status: 'disabled', settings: null });
      })
      .catch(() => { if (!controller.signal.aborted) setSettingsState({ status: 'unavailable', settings: null }); });
    return () => controller.abort();
  }, [identityKey, customerPath]);

  if (!customerPath || settingsState.status !== 'ready') return null;
  return <CustomerChatbot key={identityKey} identityKey={identityKey} settings={settingsState.settings} />;
}
