'use strict';

const CONFIGURATION_ERROR = Object.freeze({
  code: 'CHATBOT_PROVIDER_NOT_CONFIGURED',
  statusCode: 503,
  message: 'The chatbot provider is not configured.',
});

const INVALID_CONFIGURATION_ERROR = Object.freeze({
  code: 'CHATBOT_PROVIDER_CONFIGURATION_INVALID',
  statusCode: 503,
  message: 'The chatbot provider configuration is invalid.',
});

const configurationError = (definition) => {
  const error = new Error(definition.message);
  error.code = definition.code;
  error.statusCode = definition.statusCode;
  return error;
};

const parseInteger = (value, minimum, maximum) => {
  if (typeof value !== 'string' || !/^\d+$/.test(value.trim())) return null;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed >= minimum && parsed <= maximum ? parsed : null;
};

const createGeminiConfig = ({ env = process.env } = {}) => {
  let config;

  const getGeminiConfig = () => {
    if (config) return config;
    if (!env || typeof env !== 'object') throw configurationError(INVALID_CONFIGURATION_ERROR);

    const apiKey = env.GEMINI_API_KEY;
    const model = env.GEMINI_MODEL;
    const timeoutMs = parseInteger(env.GEMINI_PROVIDER_TIMEOUT_MS, 100, 60_000);
    const maxOutputTokens = parseInteger(env.GEMINI_MAX_OUTPUT_TOKENS, 1, 8_192);
    const maxConcurrency = parseInteger(env.CHATBOT_PROVIDER_MAX_CONCURRENCY, 1, 2);

    if (typeof apiKey !== 'string' || !apiKey.trim() || typeof model !== 'string' || !model.trim()) {
      throw configurationError(CONFIGURATION_ERROR);
    }
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(model.trim())
      || timeoutMs === null || maxOutputTokens === null || maxConcurrency === null) {
      throw configurationError(INVALID_CONFIGURATION_ERROR);
    }

    config = Object.freeze({
      apiKey: apiKey.trim(),
      model: model.trim(),
      timeoutMs,
      maxOutputTokens,
      maxConcurrency,
    });
    return config;
  };

  return { getGeminiConfig };
};

const defaultConfig = createGeminiConfig();

module.exports = {
  createGeminiConfig,
  getGeminiConfig: defaultConfig.getGeminiConfig,
};
