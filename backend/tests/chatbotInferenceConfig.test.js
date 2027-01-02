'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { readChatbotInferenceConfig, INFERENCE_ENVIRONMENT_KEYS } = require('../src/modules/chatbot/config/chatbotInferenceConfig');

test('chatbot inference flags default off and accept only exact lowercase true', () => {
  const defaults = { allowCustomerLiveInference: false, allowAdminKnowledgeInference: false,
    allowAdminSyntheticInference: false };
  assert.deepEqual(readChatbotInferenceConfig({}), defaults);
  assert.deepEqual(readChatbotInferenceConfig(), {
    allowCustomerLiveInference: process.env[INFERENCE_ENVIRONMENT_KEYS.allowCustomerLiveInference] === 'true',
    allowAdminKnowledgeInference: process.env[INFERENCE_ENVIRONMENT_KEYS.allowAdminKnowledgeInference] === 'true',
    allowAdminSyntheticInference: process.env[INFERENCE_ENVIRONMENT_KEYS.allowAdminSyntheticInference] === 'true',
  });
  assert.deepEqual(readChatbotInferenceConfig({
    CHATBOT_ALLOW_CUSTOMER_LIVE_INFERENCE: 'false',
    CHATBOT_ALLOW_ADMIN_KNOWLEDGE_INFERENCE: '',
    CHATBOT_ALLOW_ADMIN_SYNTHETIC_INFERENCE: 'TRUE',
  }), defaults);
  assert.deepEqual(readChatbotInferenceConfig({
    CHATBOT_ALLOW_CUSTOMER_LIVE_INFERENCE: ' true ',
    CHATBOT_ALLOW_ADMIN_KNOWLEDGE_INFERENCE: 'yes',
    CHATBOT_ALLOW_ADMIN_SYNTHETIC_INFERENCE: true,
  }), defaults);
  assert.deepEqual(readChatbotInferenceConfig({
    CHATBOT_ALLOW_CUSTOMER_LIVE_INFERENCE: 'true',
    CHATBOT_ALLOW_ADMIN_KNOWLEDGE_INFERENCE: 'true',
    CHATBOT_ALLOW_ADMIN_SYNTHETIC_INFERENCE: 'true',
  }), { allowCustomerLiveInference: true, allowAdminKnowledgeInference: true,
    allowAdminSyntheticInference: true });
});
