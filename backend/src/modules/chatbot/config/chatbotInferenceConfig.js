'use strict';

const INFERENCE_ENVIRONMENT_KEYS = Object.freeze({
  allowCustomerLiveInference: 'CHATBOT_ALLOW_CUSTOMER_LIVE_INFERENCE',
  allowAdminKnowledgeInference: 'CHATBOT_ALLOW_ADMIN_KNOWLEDGE_INFERENCE',
  allowAdminSyntheticInference: 'CHATBOT_ALLOW_ADMIN_SYNTHETIC_INFERENCE',
});

// Only the exact lowercase string "true" opts in. Missing, empty, malformed,
// and unsupported values all leave the corresponding capability disabled.
const readChatbotInferenceConfig = (env = process.env) => {
  const source = env && typeof env === 'object' ? env : {};
  return Object.freeze(Object.fromEntries(Object.entries(INFERENCE_ENVIRONMENT_KEYS)
    .map(([property, key]) => [property, source[key] === 'true'])));
};

module.exports = { INFERENCE_ENVIRONMENT_KEYS, readChatbotInferenceConfig };
