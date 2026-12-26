export const PAGE_SETTINGS_IMAGE_FIELDS = Object.freeze({
  home: Object.freeze({
    'sections.hero.backgroundImage': true,
    'sections.ourPod.image': true,
    'sections.cafe.image': true,
  }),
  about: Object.freeze({
    'sections.hero.image': true,
    'sections.cafePromotion.image': true,
  }),
  'our-pod': Object.freeze({
    'sections.hero.image': true,
    'sections.stepInside.images[0].image': true,
    'sections.stepInside.images[1].image': true,
    'sections.builtAroundYou.image': true,
  }),
  services: Object.freeze({ 'sections.hero.image': true }),
  cafe: Object.freeze({
    'sections.hero.image': true,
    'sections.cafeExperience.image': true,
  }),
  'shared-header': Object.freeze({ 'sections.brand.logoReference': true }),
});

export const MAX_PAGE_SETTINGS_IMAGE_BYTES = 5 * 1024 * 1024;
const MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const EXTENSION_MIME_TYPES = Object.freeze({ jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' });

export const getPageSettingsImageFieldPath = (contentKey, sectionId, fieldKey, index) => {
  if (contentKey === 'our-pod' && sectionId === 'stepInside' && fieldKey === 'image'
    && Number.isInteger(index) && index >= 0 && index < 2) {
    return `sections.stepInside.images[${index}].image`;
  }
  if (typeof contentKey !== 'string' || typeof sectionId !== 'string' || typeof fieldKey !== 'string') return null;
  const path = `sections.${sectionId}.${fieldKey}`;
  return Object.hasOwn(PAGE_SETTINGS_IMAGE_FIELDS[contentKey] || {}, path) ? path : null;
};

export const getPageSettingsImageMimeType = (file) => {
  if (typeof file?.type === 'string' && file.type) return file.type.toLowerCase();
  const extension = typeof file?.name === 'string' ? file.name.split('.').at(-1)?.toLowerCase() : '';
  return EXTENSION_MIME_TYPES[extension] || '';
};

export const validatePageSettingsImageFile = (file) => {
  if (!file || typeof file !== 'object' || typeof file.arrayBuffer !== 'function'
    || !Number.isSafeInteger(file.size) || file.size <= 0) {
    return { valid: false, error: 'Select a non-empty image file.' };
  }
  if (file.size > MAX_PAGE_SETTINGS_IMAGE_BYTES) {
    return { valid: false, error: 'Images must be 5 MiB or smaller.' };
  }
  const mimeType = getPageSettingsImageMimeType(file);
  if (!MIME_TYPES.has(mimeType)) {
    return { valid: false, error: 'Choose a JPEG, PNG, or WebP image.' };
  }
  return { valid: true, mimeType };
};

export const createPageSettingsImageUploadGuard = (initialTarget = null) => {
  let selectedTarget = initialTarget;
  let selectionGeneration = 0;
  const pending = new Set();
  const keyFor = (target, fieldPath) => `${target}\u0000${fieldPath}`;
  return {
    select(target) {
      if (target !== selectedTarget) {
        selectedTarget = target;
        selectionGeneration += 1;
      }
    },
    begin(target, fieldPath) {
      const key = keyFor(target, fieldPath);
      if (pending.has(key)) return null;
      pending.add(key);
      return Object.freeze({ target, fieldPath, generation: selectionGeneration, key });
    },
    isCurrent(ticket) {
      return Boolean(ticket && selectedTarget === ticket.target && selectionGeneration === ticket.generation);
    },
    isPending(target, fieldPath) {
      return pending.has(keyFor(target, fieldPath));
    },
    hasPending(target) {
      for (const key of pending) if (target === undefined || key.startsWith(`${target}\u0000`)) return true;
      return false;
    },
    end(ticket) { if (ticket) pending.delete(ticket.key); },
  };
};
