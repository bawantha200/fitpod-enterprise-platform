const defaultContentByKey = require('./websiteContentDefaults.json');

const CONTENT_KEYS = Object.freeze(Object.keys(defaultContentByKey));
const CONTENT_KEY_SET = new Set(CONTENT_KEYS);
const MAX_CONTENT_BYTES = 256 * 1024;
const APPROVED_HOME_FEATURE_ICONS = Object.freeze([
  'ShieldCheck', 'Smartphone', 'Dumbbell', 'Users', 'CalendarDays', 'Target',
]);

const deepFreeze = (value) => {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.values(value).forEach(deepFreeze);
    Object.freeze(value);
  }
  return value;
};

deepFreeze(defaultContentByKey);

const hasContentKey = (contentKey) => CONTENT_KEY_SET.has(contentKey);
const clone = (value) => JSON.parse(JSON.stringify(value));

const getDefaultContent = (contentKey) => {
  if (!hasContentKey(contentKey)) return null;
  return clone(defaultContentByKey[contentKey]);
};

module.exports = {
  APPROVED_HOME_FEATURE_ICONS,
  CONTENT_KEYS,
  MAX_CONTENT_BYTES,
  defaultContentByKey,
  getDefaultContent,
  hasContentKey,
};
