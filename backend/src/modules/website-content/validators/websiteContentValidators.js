const {
  APPROVED_HOME_FEATURE_ICONS,
  CONTENT_KEYS,
  MAX_CONTENT_BYTES,
  defaultContentByKey,
  hasContentKey,
} = require('../content/websiteContentContracts');

const fixedContactPaths = new Set([
  'sections.formContent.privacyNotice',
  'sections.contactDetails.phoneLabel', 'sections.contactDetails.phoneValue',
  'sections.contactDetails.emailLabel', 'sections.contactDetails.emailValue',
  'sections.contactDetails.addressLabel', 'sections.contactDetails.addressLine1',
  'sections.contactDetails.addressLine2', 'sections.location.placeholder',
]);

const isSafeImageReference = (value) => {
  if (typeof value !== 'string' || !value.trim() || value.length > 2048) return false;
  if (/[\\\u0000-\u0020\u007f]/.test(value) || value.startsWith('//')) return false;
  if (value.startsWith('/')) return !value.startsWith('/\\');
  try {
    const parsed = new URL(value);
    return ['http:', 'https:'].includes(parsed.protocol)
      && !parsed.username && !parsed.password;
  } catch {
    return false;
  }
};

const isPlainText = (value) => !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value)
  && !/<\/?[a-z][^>]*>/i.test(value);

const getTextLimit = (contentKey, path) => {
  if (['image', 'backgroundImage', 'logoReference'].includes(path.split('.').at(-1))) return 2048;
  if (contentKey === 'shared-header') return 60;
  if (contentKey === 'shared-footer') {
    if (path === 'sections.brand.description') return 500;
    if (path === 'sections.getInTouch.messageLines.0' || path === 'sections.getInTouch.messageLines.1') return 240;
    if (path === 'sections.bottomRow.copyrightWording' || path === 'sections.bottomRow.slogan') return 120;
    return 80;
  }
  if (contentKey === 'home') {
    if (/sections\.features\.cards\.\d+\.(title|description)$/.test(path)) return 500;
    if (/sections\.howItWorks\.steps\.\d+\.(title|description)$/.test(path)) return 500;
    if (/sections\.ourPod\.items\.\d+\.text$/.test(path)) return 200;
    return 2000;
  }
  if (path.endsWith('.description') || path.endsWith('.answer')) return 2000;
  return 500;
};

const addError = (errors, field, message) => errors.push({ field: field || 'content', message });

const validateNode = (contentKey, value, expected, path, errors) => {
  if (Array.isArray(expected)) {
    if (!Array.isArray(value) || value.length !== expected.length) {
      addError(errors, path, `Expected exactly ${expected.length} items in the configured order.`);
      return;
    }
    value.forEach((item, index) => validateNode(contentKey, item, expected[index], `${path}.${index}`, errors));
    return;
  }

  if (expected && typeof expected === 'object') {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      addError(errors, path, 'Expected an object.');
      return;
    }
    const expectedKeys = Object.keys(expected).sort();
    const actualKeys = Object.keys(value).sort();
    if (expectedKeys.length !== actualKeys.length || expectedKeys.some((key, index) => key !== actualKeys[index])) {
      addError(errors, path, 'Object fields do not match the approved content structure.');
      return;
    }
    Object.keys(expected).forEach((key) => validateNode(contentKey, value[key], expected[key], path ? `${path}.${key}` : key, errors));
    return;
  }

  if (typeof expected === 'string') {
    if (typeof value !== 'string' || !value.trim()) {
      addError(errors, path, 'A non-empty text value is required.');
      return;
    }
    if (value.length > getTextLimit(contentKey, path)) {
      addError(errors, path, `Text exceeds the ${getTextLimit(contentKey, path)} character limit.`);
      return;
    }
    if (!isPlainText(value)) {
      addError(errors, path, 'Content must be plain text without markup or control characters.');
      return;
    }
    const leaf = path.split('.').at(-1);
    if (['image', 'backgroundImage', 'logoReference'].includes(leaf)
      && (!isSafeImageReference(value) || (leaf === 'logoReference' && /%(?![0-9a-f]{2})/i.test(value)))) {
      addError(errors, path, 'Use an http(s) URL or a safe root-relative image path.');
      return;
    }
    if (fixedContactPaths.has(path) && value !== expected) {
      addError(errors, path, 'This Contact value is read-only.');
      return;
    }
    if (['id', 'pageId', 'contentId', 'number', 'categoryId'].includes(leaf) && value !== expected) {
      addError(errors, path, 'Identifiers, category assignments, and order are fixed.');
      return;
    }
    if (leaf === 'icon') {
      const isHomeFeatureIcon = contentKey === 'home' && /^sections\.features\.cards\.\d+\.icon$/.test(path);
      if (isHomeFeatureIcon ? !APPROVED_HOME_FEATURE_ICONS.includes(value) : value !== expected) {
        addError(errors, path, 'This icon is not in the approved mapping.');
      }
    }
    return;
  }

  if (value !== expected) addError(errors, path, 'This value does not match the approved content contract.');
};

const validateContentKey = (contentKey) => {
  if (typeof contentKey !== 'string' || !hasContentKey(contentKey)) {
    return [{ field: 'contentKey', message: `contentKey must be one of: ${CONTENT_KEYS.join(', ')}.` }];
  }
  return [];
};

const validateContent = (contentKey, content) => {
  const errors = validateContentKey(contentKey);
  if (errors.length) return errors;
  let size;
  try {
    size = Buffer.byteLength(JSON.stringify(content), 'utf8');
  } catch {
    return [{ field: 'content', message: 'Content must be valid JSON data.' }];
  }
  if (size > MAX_CONTENT_BYTES) return [{ field: 'content', message: `Content exceeds ${MAX_CONTENT_BYTES} bytes.` }];
  if (!content || typeof content !== 'object' || Array.isArray(content)) {
    return [{ field: 'content', message: 'Content must be an object.' }];
  }
  if (contentKey === 'faq') {
    const errors = [];
    const questions = content.sections?.questions;
    if (!questions || !Array.isArray(questions.categories) || !Array.isArray(questions.items)) return [{ field: 'sections.questions', message: 'FAQ categories and items are required.' }];
    const categoryIds = new Set();
    questions.categories.forEach((category, index) => {
      if (!category || typeof category.id !== 'string' || !category.id.trim() || categoryIds.has(category.id)) addError(errors, `sections.questions.categories.${index}.id`, 'Category IDs must be unique and non-empty.');
      else categoryIds.add(category.id);
      if (typeof category?.label !== 'string' || !category.label.trim() || category.label.length > 120) addError(errors, `sections.questions.categories.${index}.label`, 'Enter a category label of 120 characters or fewer.');
    });
    const itemIds = new Set();
    questions.items.forEach((item, index) => {
      if (!item || typeof item.id !== 'string' || !item.id.trim() || itemIds.has(item.id)) addError(errors, `sections.questions.items.${index}.id`, 'Question IDs must be unique and non-empty.');
      else itemIds.add(item.id);
      if (typeof item?.question !== 'string' || !item.question.trim() || item.question.length > 500) addError(errors, `sections.questions.items.${index}.question`, 'Enter a question of 500 characters or fewer.');
      if (typeof item?.answer !== 'string' || !item.answer.trim() || item.answer.length > 2000) addError(errors, `sections.questions.items.${index}.answer`, 'Enter an answer of 2,000 characters or fewer.');
      if (typeof item?.categoryId !== 'string' || !categoryIds.has(item.categoryId)) addError(errors, `sections.questions.items.${index}.categoryId`, 'Choose an existing category.');
    });
    const compatible = { ...content, sections: { ...content.sections, questions: defaultContentByKey.faq.sections.questions } };
    const compatibilityErrors = [];
    validateNode(contentKey, compatible, defaultContentByKey.faq, '', compatibilityErrors);
    return [...errors, ...compatibilityErrors.filter(({ field }) => !field.startsWith('sections.questions.'))];
  }
  const expected = defaultContentByKey[contentKey];
  const errorsForTree = [];
  validateNode(contentKey, content, expected, '', errorsForTree);
  return errorsForTree;
};

const validateExpectedVersion = (expectedVersion) => Number.isSafeInteger(expectedVersion) && expectedVersion > 0
  ? []
  : [{ field: 'expectedVersion', message: 'expectedVersion must be a positive safe integer.' }];

const exactBodyKeys = (body, expectedKeys) => body
  && typeof body === 'object'
  && !Array.isArray(body)
  && Object.keys(body).length === expectedKeys.length
  && expectedKeys.every((key) => Object.hasOwn(body, key));

const validateDraftRequest = (body, contentKey) => {
  if (!exactBodyKeys(body, ['expectedVersion', 'content'])) {
    return [{ field: 'body', message: 'Body must contain only expectedVersion and content.' }];
  }
  return [...validateExpectedVersion(body.expectedVersion), ...validateContent(contentKey, body.content)];
};

const validatePublishRequest = (body) => {
  if (!exactBodyKeys(body, ['expectedVersion'])) {
    return [{ field: 'body', message: 'Body must contain only expectedVersion.' }];
  }
  return validateExpectedVersion(body.expectedVersion);
};

const createValidationMiddleware = (validate) => (req, res, next) => {
  const errors = validate(req);
  if (errors.length) {
    return res.status(400).json({ success: false, message: 'Validation failed.', errors });
  }
  return next();
};

const validateContentKeyParam = createValidationMiddleware((req) => validateContentKey(req.params.contentKey));
const validateDraftBody = createValidationMiddleware((req) => validateDraftRequest(req.body, req.params.contentKey));
const validatePublishBody = createValidationMiddleware((req) => validatePublishRequest(req.body));

module.exports = {
  CONTENT_KEYS,
  MAX_CONTENT_BYTES,
  createValidationMiddleware,
  isSafeImageReference,
  validateContent,
  validateContentKey,
  validateContentKeyParam,
  validateDraftBody,
  validateDraftRequest,
  validateExpectedVersion,
  validatePublishBody,
  validatePublishRequest,
};
