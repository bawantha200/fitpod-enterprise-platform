const unwrap = (response) => {
  const payload = response?.data;
  if (payload?.success !== true || payload.data === undefined) {
    const error = new Error(payload?.message || 'Chatbot management is unavailable.');
    error.status = response?.status;
    throw error;
  }
  return payload.data;
};

export function mapExternalAiAuthorization(item) {
  const approvedVersion = item?.external_ai_approved_version;
  const publishedVersion = item?.published_version;
  const authorized = approvedVersion !== null && approvedVersion !== undefined
    && Number(approvedVersion) === Number(publishedVersion)
    && item?.external_ai_eligibility === 'eligible';
  return {
    authorized,
    hasStoredAuthorization: approvedVersion !== null && approvedVersion !== undefined,
    approvedVersion: approvedVersion ?? null,
    approvedBy: item?.external_ai_approved_by ?? null,
    approvedAt: item?.external_ai_approved_at ?? null,
    eligibility: item?.external_ai_eligibility || 'unpublished',
    canAuthorize: !authorized && item?.external_ai_eligibility === 'eligible',
  };
}

export function createChatbotAdminApi(request) {
  const send = async (path, method = 'GET', data, params, signal) => {
    try { return unwrap(await request({ path, method, data, params, signal })); }
    catch (cause) {
      const error = new Error(cause?.status === 409
        ? 'This item changed since it was loaded. Reload it before trying again.'
        : cause?.status === 403 ? 'Your Admin account cannot manage chatbot settings.'
          : cause?.status === 401 ? 'Your Admin session expired. Sign in again.'
            : cause?.status === 400 ? 'Review the chatbot fields and correct the invalid values.'
              : 'Chatbot management is temporarily unavailable. Try again.', { cause });
      error.status = cause?.status;
      throw error;
    }
  };
  const settings = (row) => ({ enabled: row.enabled, displayName: row.display_name || 'FitPod Assistant',
    launcherText: row.launcher_text || 'Ask FitPod', subtitle: row.subtitle || 'Your Virtual Assistant',
    welcomeMessage: row.welcome_message,
    suggestedQuestions: row.suggested_questions, fallbackMessage: row.fallback_message,
    signInGuidance: row.sign_in_guidance, supportContact: row.support_contact, rowVersion: row.row_version });
  return {
    async getSettings(signal) { return settings(await send('/chatbot/settings', 'GET', undefined, undefined, signal)); },
    async updateSettings(value) { return settings(await send('/chatbot/settings', 'PUT', value)); },
    listCategories: (signal) => send('/chatbot/categories', 'GET', undefined, undefined, signal),
    createCategory: (value) => send('/chatbot/categories', 'POST', value),
    updateCategory: (id, value) => send(`/chatbot/categories/${encodeURIComponent(id)}`, 'PUT', value),
    listKnowledge: (params, signal) => send('/chatbot/knowledge', 'GET', undefined, params, signal),
    createKnowledge: (value) => send('/chatbot/knowledge', 'POST', value),
    updateKnowledge: (id, value) => send(`/chatbot/knowledge/${encodeURIComponent(id)}/draft`, 'PUT', value),
    approveKnowledge: (id, expectedVersion) => send(`/chatbot/knowledge/${encodeURIComponent(id)}/approve`, 'POST', { expectedVersion }),
    publishKnowledge: (id, expectedVersion) => send(`/chatbot/knowledge/${encodeURIComponent(id)}/publish`, 'POST', { expectedVersion }),
    setKnowledgeActive: (id, isActive, expectedVersion) => send(`/chatbot/knowledge/${encodeURIComponent(id)}/status`, 'PATCH', { isActive, expectedVersion }),
    authorizeExternalAi: (id, expectedVersion) => send(`/chatbot/knowledge/${encodeURIComponent(id)}/external-ai/authorize`,
      'POST', { expectedVersion, confirmedPublicNonConfidential: true }),
    revokeExternalAi: (id, expectedVersion) => send(`/chatbot/knowledge/${encodeURIComponent(id)}/external-ai/revoke`,
      'POST', { expectedVersion }),
    testQuestion: (value) => send('/chatbot/test', 'POST', value),
  };
}
