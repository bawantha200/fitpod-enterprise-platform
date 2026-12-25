import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAdminSession } from '../../../auth/adminSessionContext.js';
import { createChatbotAdminApi } from '../services/chatbotAdminApi.js';

const initialResource = (data = null) => ({ data, loading: true, error: '' });

async function loadResource(request) {
  try { return { data: await request(), loading: false, error: '' }; }
  catch (failure) { return { data: null, loading: false, error: failure?.message || 'Chatbot management is temporarily unavailable.' }; }
}

export async function loadChatbotManagementSections(api, filters) {
  const [settings, categories, knowledge] = await Promise.all([
    loadResource(() => api.getSettings()),
    loadResource(() => api.listCategories()),
    loadResource(() => api.listKnowledge({ ...filters, limit: 100 })),
  ]);
  return { settings, categories, knowledge };
}

export default function useChatbotManagement() {
  const { session } = useAdminSession();
  const api = useMemo(() => createChatbotAdminApi(session.request), [session]);
  const [settingsState, setSettingsState] = useState(() => initialResource());
  const [categoriesState, setCategoriesState] = useState(() => initialResource([]));
  const [knowledgeState, setKnowledgeState] = useState(() => initialResource([]));
  const [filters, setFilters] = useState({ search: '', categoryId: '', accessLevel: '', status: '' });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [revision, setRevision] = useState(0);

  const reload = useCallback(async () => {
    const results = await loadChatbotManagementSections(api, filters);
    setSettingsState(results.settings);
    setCategoriesState(results.categories);
    setKnowledgeState(results.knowledge);
  }, [api, filters]);
  useEffect(() => {
    const timer = window.setTimeout(() => { void reload(); }, 0);
    return () => window.clearTimeout(timer);
  }, [reload, revision]);

  const mutate = useCallback(async (operation, success) => {
    if (saving) return false;
    setSaving(true); setError(''); setNotice('');
    try { await operation(); setNotice(success); setRevision((value) => value + 1); return true; }
    catch (failure) { setError(failure.message); return false; }
    finally { setSaving(false); }
  }, [saving]);

  return { api, settings: settingsState.data, categories: categoriesState.data || [], knowledge: knowledgeState.data || [],
    settingsLoading: settingsState.loading, settingsError: settingsState.error,
    categoriesLoading: categoriesState.loading, categoriesError: categoriesState.error,
    knowledgeLoading: knowledgeState.loading, knowledgeError: knowledgeState.error,
    filters, setFilters, saving, error, notice, reload, mutate, dismissNotice: () => setNotice('') };
}
