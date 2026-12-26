import {
  createInitialFooterContent,
  createInitialHeaderContent,
  createInitialHomePageContent,
  customerPageFactories,
  footerSections,
  hasExactKeys,
  headerNavigationDefinitions,
  headerSections,
  homePageSections,
  validateContentTarget,
  validateCustomerPageContent,
  validateFooterContent,
  validateHeaderContent,
  validateHomePageContent,
  validateHomeSection,
} from '../../../../shared/models/website-content/websiteContentContract.js';

export {
  approvedFeatureIcons,
  createInitialAboutContent,
  createInitialFooterContent,
  createInitialHeaderContent,
  createInitialHomePageContent,
  createInitialCafeContent,
  createInitialContactContent,
  createInitialFaqContent,
  createInitialOurPodContent,
  createInitialServicesContent,
  footerSections,
  headerNavigationDefinitions,
  headerSections,
  homePageSections,
  isSafeHeaderLogoReference,
  isSafeImageReference,
  validateContentTarget,
  validateCustomerPageContent,
  validateFooterContent,
  validateHeaderContent,
  validateHomePageContent,
  validateHomeSection,
} from '../../../../shared/models/website-content/websiteContentContract.js';

export const DEVELOPMENT_DRAFT_KEY = 'fitpod.admin.page-settings.home.draft.v1';
export const HOME_PAGE_DRAFT_KEY = DEVELOPMENT_DRAFT_KEY;
export const FOOTER_DRAFT_KEY = 'fitpod.admin.page-settings.footer.draft.v1';
export const HEADER_DRAFT_KEY = 'fitpod.admin.page-settings.header.draft.v1';
export const ABOUT_DRAFT_KEY = 'fitpod.admin.page-settings.about.draft.v1';
export const OUR_POD_DRAFT_KEY = 'fitpod.admin.page-settings.our-pod.draft.v1';
export const SERVICES_DRAFT_KEY = 'fitpod.admin.page-settings.services.draft.v1';
export const CAFE_DRAFT_KEY = 'fitpod.admin.page-settings.cafe.draft.v1';
export const FAQ_DRAFT_KEY = 'fitpod.admin.page-settings.faq.draft.v1';
export const CONTACT_DRAFT_KEY = 'fitpod.admin.page-settings.contact.draft.v1';

export const headerRouteMap = Object.fromEntries(
  headerNavigationDefinitions.map(({ id, href }) => [id, href])
);

export const HEADER_BOOKING_CTA_ROUTE = '/our-pod';

export const footerRouteMap = {
  home: '/',
  about: '/about',
  services: '/services',
  ourPod: '/our-pod',
  cafe: '/cafe',
  contact: '/contact',
  booking: '/booking',
  login: '/login',
};

export const footerFieldDefinitions = {
  brand: [
    { key: 'wordmark', label: 'Wordmark' },
    { key: 'description', label: 'Brand description', type: 'textarea' },
  ],
  explore: [{ key: 'heading', label: 'Section heading' }],
  discover: [{ key: 'heading', label: 'Section heading' }],
  getInTouch: [
    { key: 'heading', label: 'Section heading' },
    { key: 'ctaLabel', label: 'Contact button label' },
  ],
  bottomRow: [
    { key: 'copyrightWording', label: 'Copyright wording', hint: 'Business confirmation required before live publication.' },
    { key: 'slogan', label: 'Footer slogan' },
  ],
};

export const headerFieldDefinitions = {
  brand: [
    { key: 'wordmark', label: 'Wordmark' },
    { key: 'logoReference', label: 'Logo image reference', type: 'image', hint: 'Development preview only. Approval of the logo reference and media policy is required before publication.' },
  ],
  bookingCta: [{ key: 'label', label: 'Booking button label' }],
};

export const aboutSections = [
  { id: 'hero', label: 'Hero', description: 'Opening message, image, and fixed pod destination.' },
  { id: 'concept', label: 'Our Concept', description: 'FitPod positioning and experience copy.' },
  { id: 'missionVision', label: 'Mission and Vision', description: 'Two fixed company statement cards.' },
  { id: 'cafePromotion', label: 'Cafe Promotion', description: 'Cafe marketing copy and image.' },
  { id: 'closingCta', label: 'Closing CTA', description: 'Closing copy with an application-controlled destination.' },
];

export const ourPodSections = [
  { id: 'hero', label: 'Hero', description: 'Pod marketing introduction and image.' },
  { id: 'stepInside', label: 'Step Inside', description: 'Two fixed image and caption entries.' },
  { id: 'equipmentFeatures', label: 'Equipment Features', description: 'Three fixed marketing cards; not operational inventory.' },
  { id: 'builtAroundYou', label: 'Built Around You', description: 'Group-session marketing copy and fixed CTA destination.' },
  { id: 'closingCta', label: 'Closing CTA', description: 'Closing message and fixed CTA destination.' },
];

export const servicesSections = [
  { id: 'hero', label: 'Hero', description: 'Services page introduction and image.' },
  { id: 'podRental', label: 'Private Gym Pod Rental', description: 'Marketing copy with session policy controlled by the application.' },
  { id: 'connectedExperience', label: 'Connected Experience', description: 'Three fixed feature cards.' },
  { id: 'bookingProcess', label: 'Booking Process', description: 'Three fixed informational steps; booking behavior is not editable.' },
  { id: 'closingCta', label: 'Closing CTA', description: 'Closing message and fixed application route.' },
];

export const faqSections = [
  { id: 'hero', label: 'Hero', description: 'FAQ introduction.' },
  { id: 'questions', label: 'Questions and Answers', description: 'Eight fixed questions with protected categories and ordering.' },
  { id: 'contactCta', label: 'Contact CTA', description: 'Support message and fixed Contact route.' },
];

export const contactSections = [
  { id: 'hero', label: 'Hero', description: 'Contact page introduction.' },
  { id: 'formContent', label: 'Form Content', description: 'Editable labels only; form behavior and privacy notice remain fixed.' },
  { id: 'contactDetails', label: 'Contact Details', description: 'Placeholder details are read-only until verified.' },
  { id: 'location', label: 'Location', description: 'Location copy only; no map service or address is configured.' },
  { id: 'faq', label: 'FAQ', description: 'Two fixed questions and answers.' },
  { id: 'faqCta', label: 'FAQ CTA', description: 'Button label with fixed FAQ route.' },
];

export const cafeSections = [
  { id: 'hero', label: 'Hero', description: 'Cafe marketing introduction and image overlay.' },
  { id: 'menuIntroduction', label: 'Menu Introduction', description: 'Marketing copy only; sample menu records are excluded.' },
  { id: 'cafeExperience', label: 'Cafe Experience', description: 'Cafe marketing copy and image.' },
  { id: 'closingCta', label: 'Closing CTA', description: 'Closing marketing copy with fixed in-page scroll behavior.' },
];

export const customerPageFieldDefinitions = {
  about: {
    hero: [
      { key: 'eyebrow', label: 'Eyebrow' }, { key: 'headingLine1', label: 'Heading line 1' }, { key: 'headingLine2', label: 'Heading line 2' },
      { key: 'description', label: 'Description', type: 'textarea' }, { key: 'ctaLabel', label: 'CTA label' },
      { key: 'image', label: 'Image reference', type: 'image' }, { key: 'imageAlt', label: 'Image alt text' },
    ],
    concept: [
      { key: 'eyebrow', label: 'Eyebrow' }, { key: 'heading', label: 'Heading', type: 'textarea' }, { key: 'description', label: 'Description', type: 'textarea' },
      { key: 'secondaryStatement', label: 'Secondary statement', type: 'textarea', hint: 'Line breaks are preserved.' },
      { key: 'supportingDescription', label: 'Supporting description', type: 'textarea', hint: 'Includes smart access and facility claims; confirm before publication.' },
    ],
    missionVision: [{ key: 'eyebrow', label: 'Eyebrow' }, { key: 'heading', label: 'Heading', type: 'textarea' }],
    cafePromotion: [
      { key: 'image', label: 'Image reference', type: 'image' }, { key: 'imageAlt', label: 'Image alt text' },
      { key: 'eyebrow', label: 'Eyebrow' }, { key: 'heading', label: 'Heading' }, { key: 'description', label: 'Description', type: 'textarea', hint: 'Cafe offering claims require confirmation.' }, { key: 'ctaLabel', label: 'CTA label' },
    ],
    closingCta: [
      { key: 'eyebrow', label: 'Eyebrow' }, { key: 'headingLine1', label: 'Heading line 1' }, { key: 'headingLine2', label: 'Heading line 2' },
      { key: 'description', label: 'Description', type: 'textarea' }, { key: 'buttonLabel', label: 'Button label' },
    ],
  },
  'our-pod': {
    hero: [
      { key: 'eyebrow', label: 'Eyebrow', hint: 'Facility and smart-access claims require business confirmation.' }, { key: 'headingLine1', label: 'Heading line 1' }, { key: 'headingLine2', label: 'Heading line 2' },
      { key: 'description', label: 'Description', type: 'textarea' }, { key: 'image', label: 'Image reference', type: 'image' }, { key: 'imageAlt', label: 'Image alt text' },
    ],
    stepInside: [{ key: 'eyebrow', label: 'Eyebrow' }, { key: 'headingLine1', label: 'Heading line 1' }, { key: 'headingLine2', label: 'Heading line 2' }],
    equipmentFeatures: [{ key: 'eyebrow', label: 'Eyebrow', hint: 'Marketing copy only; this does not edit equipment inventory.' }, { key: 'headingLine1', label: 'Heading line 1' }, { key: 'headingLine2', label: 'Heading line 2' }],
    builtAroundYou: [
      { key: 'image', label: 'Image reference', type: 'image' }, { key: 'imageAlt', label: 'Image alt text' }, { key: 'eyebrow', label: 'Eyebrow' },
      { key: 'headingLine1', label: 'Heading line 1' }, { key: 'headingLine2', label: 'Heading line 2' },
      { key: 'description', label: 'Description', type: 'textarea', hint: 'Access, facility, and cleaning-buffer claims require business confirmation.' }, { key: 'ctaLabel', label: 'CTA label' },
    ],
    closingCta: [{ key: 'eyebrow', label: 'Eyebrow' }, { key: 'headingLine1', label: 'Heading line 1' }, { key: 'headingLine2', label: 'Heading line 2' }, { key: 'buttonLabel', label: 'Button label' }],
  },
  services: {
    hero: [
      { key: 'eyebrow', label: 'Eyebrow' }, { key: 'headingLine1', label: 'Heading line 1' }, { key: 'headingLine2', label: 'Heading line 2' },
      { key: 'description', label: 'Description', type: 'textarea' }, { key: 'image', label: 'Image reference', type: 'image' }, { key: 'imageAlt', label: 'Image alt text' },
    ],
    podRental: [
      { key: 'eyebrow', label: 'Section eyebrow' }, { key: 'headingLine1', label: 'Heading line 1' }, { key: 'headingLine2', label: 'Heading line 2' },
      { key: 'descriptionBeforePolicy', label: 'Marketing copy before fixed policy text', type: 'textarea' }, { key: 'descriptionAfterPolicy', label: 'Marketing copy after fixed policy text', type: 'textarea' },
    ],
    connectedExperience: [{ key: 'eyebrow', label: 'Eyebrow' }, { key: 'headingLine1', label: 'Heading line 1' }, { key: 'headingLine2', label: 'Heading line 2' }],
    bookingProcess: [{ key: 'eyebrow', label: 'Eyebrow' }, { key: 'headingLine1', label: 'Heading line 1' }, { key: 'headingLine2', label: 'Heading line 2' }],
    closingCta: [{ key: 'eyebrow', label: 'Eyebrow' }, { key: 'headingLine1', label: 'Heading line 1' }, { key: 'headingLine2', label: 'Heading line 2' }, { key: 'buttonLabel', label: 'Button label' }],
  },
  cafe: {
    hero: [
      { key: 'eyebrow', label: 'Eyebrow' }, { key: 'headingLine1', label: 'Heading line 1' }, { key: 'headingLine2', label: 'Heading line 2' }, { key: 'description', label: 'Description', type: 'textarea' },
      { key: 'image', label: 'Image reference', type: 'image' }, { key: 'imageAlt', label: 'Image alt text' }, { key: 'overlayEyebrow', label: 'Image overlay eyebrow' }, { key: 'overlayHeading', label: 'Image overlay heading' },
    ],
    menuIntroduction: [{ key: 'eyebrow', label: 'Eyebrow' }, { key: 'heading', label: 'Heading' }, { key: 'description', label: 'Description', type: 'textarea' }],
    cafeExperience: [
      { key: 'image', label: 'Image reference', type: 'image' }, { key: 'imageAlt', label: 'Image alt text' }, { key: 'eyebrow', label: 'Eyebrow' },
      { key: 'headingLine1', label: 'Heading line 1' }, { key: 'headingLine2', label: 'Heading line 2' }, { key: 'paragraphOne', label: 'First paragraph', type: 'textarea' }, { key: 'paragraphTwo', label: 'Second paragraph', type: 'textarea' }, { key: 'ctaLabel', label: 'CTA label' },
    ],
    closingCta: [{ key: 'eyebrow', label: 'Eyebrow' }, { key: 'headingLine1', label: 'Heading line 1' }, { key: 'headingLine2', label: 'Heading line 2' }, { key: 'buttonLabel', label: 'Button label' }],
  },
  faq: {
    hero: [{ key: 'eyebrow', label: 'Eyebrow' }, { key: 'headingLine1', label: 'Heading line 1' }, { key: 'headingLine2', label: 'Heading line 2' }, { key: 'description', label: 'Description', type: 'textarea' }],
    questions: [],
    contactCta: [{ key: 'eyebrow', label: 'Eyebrow' }, { key: 'heading', label: 'Heading' }, { key: 'description', label: 'Description', type: 'textarea' }, { key: 'buttonLabel', label: 'Button label' }],
  },
  contact: {
    hero: [{ key: 'eyebrow', label: 'Eyebrow' }, { key: 'headingLine1', label: 'Heading line 1' }, { key: 'headingLine2', label: 'Heading line 2' }, { key: 'description', label: 'Description', type: 'textarea' }],
    formContent: [{ key: 'heading', label: 'Form heading' }, { key: 'submitLabel', label: 'Submit button label' }, { key: 'privacyNotice', label: 'Privacy notice (read-only)', type: 'readonly', hint: 'Requires legal/privacy approval before any change.' }],
    contactDetails: [
      { key: 'heading', label: 'Contact details heading', type: 'textarea' }, { key: 'introduction', label: 'Introduction', type: 'textarea' },
      { key: 'phoneValue', label: 'Phone placeholder (unconfirmed, read-only)', type: 'readonly' }, { key: 'emailValue', label: 'Email placeholder (unconfirmed, read-only)', type: 'readonly' },
      { key: 'addressLine1', label: 'Address placeholder (unconfirmed, read-only)', type: 'readonly' }, { key: 'addressLine2', label: 'City placeholder (unconfirmed, read-only)', type: 'readonly' },
    ],
    location: [{ key: 'eyebrow', label: 'Eyebrow' }, { key: 'heading', label: 'Heading' }, { key: 'placeholder', label: 'Location placeholder', type: 'readonly' }],
    faq: [], faqCta: [{ key: 'buttonLabel', label: 'Button label' }],
  },
};

export const customerPageRepeatedDefinitions = {
  about: {
    missionVision: { collection: 'cards', label: 'Fixed statement cards', fields: [{ key: 'label', label: 'Card label' }, { key: 'title', label: 'Card title' }, { key: 'description', label: 'Card description', type: 'textarea' }], fixedCount: 2, fixedOrder: true },
    concept: { collection: 'featureLabels', label: 'Fixed feature labels', fields: [{ key: null, label: 'Feature label' }], fixedCount: 2, fixedOrder: true },
  },
  'our-pod': {
    stepInside: { collection: 'images', label: 'Fixed images and captions', fields: [{ key: 'image', label: 'Image reference', type: 'image' }, { key: 'imageAlt', label: 'Image alt text' }, { key: 'caption', label: 'Image caption' }], fixedCount: 2, fixedOrder: true },
    equipmentFeatures: { collection: 'cards', label: 'Fixed marketing feature cards', fields: [{ key: 'label', label: 'Card label' }, { key: 'title', label: 'Card title' }, { key: 'description', label: 'Card description', type: 'textarea' }], fixedCount: 3, fixedOrder: true },
  },
  services: {
    podRental: { collection: 'cards', label: 'Fixed rental cards', fields: [{ key: 'eyebrow', label: 'Card label' }, { key: 'title', label: 'Card title' }, { key: 'description', label: 'Card description', type: 'textarea' }], fixedCount: 2, fixedOrder: true },
    connectedExperience: { collection: 'cards', label: 'Fixed experience cards', fields: [{ key: 'eyebrow', label: 'Card label' }, { key: 'title', label: 'Card title' }, { key: 'description', label: 'Card description', type: 'textarea' }], fixedCount: 3, fixedOrder: true },
    bookingProcess: { collection: 'steps', label: 'Fixed booking information steps', fields: [{ key: 'title', label: 'Step title' }, { key: 'description', label: 'Step description', type: 'textarea' }], fixedCount: 3, fixedOrder: true },
  },
  faq: {
    questions: {
      collections: [
        { collection: 'categories', label: 'Category labels', fields: [{ key: 'label', label: 'Category label' }], fixedCount: 3, fixedOrder: true },
        { collection: 'items', label: 'Questions and answers', fields: [{ key: 'question', label: 'Question' }, { key: 'answer', label: 'Answer', type: 'textarea' }], fixedCount: 8, fixedOrder: true },
      ],
      hint: 'Existing booking, access, wallet, cancellation, refund, session, and Cafe claims require business review before publication.',
    },
  },
  contact: {
    formContent: { collection: 'fields', label: 'Form labels and placeholders', fields: [{ key: 'label', label: 'Field label' }, { key: 'placeholder', label: 'Field placeholder' }], fixedCount: 4, fixedOrder: true, hint: 'Field IDs, input types, required behavior, validation, and submission remain fixed.' },
    faq: { collection: 'items', label: 'Fixed FAQ items', fields: [{ key: 'question', label: 'Question' }, { key: 'answer', label: 'Answer', type: 'textarea' }], fixedCount: 2, fixedOrder: true, hint: 'Booking and session-duration claims require business review.' },
  },
};

export const customerPageWarnings = {
  about: {
    hero: 'Company and facility claims require business confirmation. The CTA route stays fixed at /our-pod.',
    concept: 'Confirm the company, facility, smart-access, and session claims before publication.',
    missionVision: 'Mission and vision statements require company approval. Both cards, their icons, and order are fixed.',
    cafePromotion: 'Cafe offerings require business confirmation. The CTA route stays fixed at /cafe.',
    closingCta: 'The CTA route is application-controlled at /login.',
  },
  'our-pod': {
    hero: 'Facility, equipment, and access claims require confirmation. This editor does not manage pod records.',
    stepInside: 'Verify that images and captions match current facilities.',
    equipmentFeatures: 'Marketing content only. Actual equipment inventory belongs to Pod Management.',
    builtAroundYou: 'Facility, access, and cleaning-buffer claims require confirmation. CTA route remains /login.',
    closingCta: 'CTA route remains /login; this editor does not alter booking behavior.',
  },
  services: {
    hero: 'Technology and booking claims require business confirmation.',
    podRental: 'The fixed “60-minute” session policy is application-controlled; editable copy around it does not change booking policy.',
    connectedExperience: 'Secure-entry and booking claims require business confirmation.',
    bookingProcess: 'These are informational copy only. Session duration, buffer, booking rules, availability, and access behavior are controlled elsewhere.',
    closingCta: 'CTA route remains /login.',
  },
  cafe: { hero: 'Cafe marketing copy only. Product examples, prices, availability, and ordering data are excluded.', menuIntroduction: 'The visible menu content is explicitly sample data and is not edited here.', cafeExperience: 'Marketing claims require business confirmation; the in-page menu scroll remains fixed.', closingCta: 'The in-page menu scroll action remains fixed.' },
  faq: { questions: 'Business review is required before publication. Filtering, category membership, item count, ordering, and accordion behavior remain fixed.', contactCta: 'The destination remains /contact.' },
  contact: {
    formContent: 'Field IDs, input types, required rules, validation, submission, recipient routing, and privacy notice remain fixed. Contact form backend integration is not present.',
    contactDetails: 'Business contact values are unconfirmed placeholders and read-only.', location: 'No verified address or map service is configured.', faq: 'Booking and session-duration claims require review.', faqCta: 'The destination remains /faq.',
  },
};

export const customerPageDestinations = {
  about: { hero: '/our-pod', cafePromotion: '/cafe', closingCta: '/login' },
  'our-pod': { builtAroundYou: '/login', closingCta: '/login' },
  services: { closingCta: '/login' },
  faq: { contactCta: '/contact' },
  contact: { faqCta: '/faq' },
  cafe: { cafeExperience: '#menu', closingCta: '#menu' },
};

export const homeSectionFields = {
  hero: [
    { key: 'eyebrow', label: 'Eyebrow text' },
    { key: 'headingLine1', label: 'Main heading — line 1' },
    { key: 'headingLine2', label: 'Main heading — line 2' },
    { key: 'description', label: 'Description', type: 'textarea' },
    { key: 'primaryCtaLabel', label: 'Primary button label' },
    { key: 'secondaryCtaLabel', label: 'Secondary button label' },
    { key: 'backgroundImage', label: 'Background image reference', type: 'image' },
    { key: 'microcopyPrimary', label: 'Marketing microcopy — first line' },
    { key: 'microcopySecondary', label: 'Marketing microcopy — second line', hint: 'Business confirmation required for the 60-minute claim.' },
    { key: 'scrollPrompt', label: 'Scroll prompt' },
  ],
  about: [
    { key: 'eyebrow', label: 'Eyebrow text' },
    { key: 'headingLine1', label: 'Heading — line 1' },
    { key: 'headingLine2', label: 'Heading — line 2' },
    { key: 'description', label: 'Description', type: 'textarea' },
  ],
  howItWorks: [
    { key: 'eyebrow', label: 'Eyebrow text' },
    { key: 'headingLine1', label: 'Heading — line 1' },
    { key: 'headingLine2', label: 'Heading — line 2' },
  ],
  ourPod: [
    { key: 'eyebrow', label: 'Eyebrow text', hint: 'Equipment and access claims require business confirmation.' },
    { key: 'headingLine1', label: 'Section heading — line 1' },
    { key: 'headingLine2', label: 'Section heading — line 2' },
    { key: 'detailHeadingLine1', label: 'Detail heading — line 1' },
    { key: 'detailHeadingLine2', label: 'Detail heading — line 2' },
    { key: 'image', label: 'Image reference', type: 'image' },
    { key: 'imageAlt', label: 'Accessible image description' },
    { key: 'ctaLabel', label: 'Button label' },
  ],
  cafe: [
    { key: 'eyebrow', label: 'Eyebrow text' },
    { key: 'headingLine1', label: 'Heading — line 1' },
    { key: 'headingLine2', label: 'Heading — line 2' },
    { key: 'description', label: 'Description', type: 'textarea' },
    { key: 'image', label: 'Image reference', type: 'image' },
    { key: 'imageAlt', label: 'Accessible image description' },
    { key: 'ctaLabel', label: 'Button label' },
  ],
  closingCta: [
    { key: 'eyebrow', label: 'Eyebrow text' },
    { key: 'headingLine1', label: 'Heading — line 1' },
    { key: 'headingLine2', label: 'Heading — line 2' },
    { key: 'buttonLabel', label: 'Button label' },
  ],
};

export const pendingWebsitePages = [];
export const excludedWebsitePages = [{ id: 'wallet', label: 'Wallet', reason: 'Application-managed financial data and payment operations.' }];

export const validateCustomerPageSection = (targetId, sectionId, value) => {
  const factory = customerPageFactories[targetId];
  const sections = factory?.().sections;
  if (!sections || !Object.hasOwn(sections, sectionId)) return { section: 'Unknown content section.' };
  const content = factory();
  content.sections[sectionId] = value;
  const errors = validateCustomerPageContent(targetId, content);
  const prefix = `${sectionId}.`;
  return Object.fromEntries(Object.entries(errors)
    .filter(([key]) => key.startsWith(prefix))
    .map(([key, message]) => [key.slice(prefix.length), message]));
};

export const validateContentSection = (targetId, sectionId, value) => {
  const target = contentTargetDefinitions.find(({ id }) => id === targetId);
  if (!target || !target.sectionDefinitions.some((section) => section.id === sectionId)) {
    return { section: 'Unknown content section.' };
  }
  return target.validateSection(sectionId, value);
};

const validateFooterSection = (sectionId, value) => {
  const content = createInitialFooterContent();
  content.sections[sectionId] = value;
  const errors = validateFooterContent(content);
  const prefix = `${sectionId}.`;
  return Object.fromEntries(Object.entries(errors)
    .filter(([key]) => key.startsWith(prefix))
    .map(([key, message]) => [key.slice(prefix.length), message]));
};

const validateHeaderSection = (sectionId, value) => {
  const content = createInitialHeaderContent();
  content.sections[sectionId] = value;
  const errors = validateHeaderContent(content);
  const prefix = `${sectionId}.`;
  return Object.fromEntries(Object.entries(errors)
    .filter(([key]) => key.startsWith(prefix))
    .map(([key, message]) => [key.slice(prefix.length), message]));
};

export const contentTargetDefinitions = [
  {
    id: 'home',
    label: 'Home Page',
    category: 'page',
    sectionDefinitions: homePageSections,
    fieldDefinitions: homeSectionFields,
    draftKey: HOME_PAGE_DRAFT_KEY,
    createInitialContent: createInitialHomePageContent,
    validateContent: validateHomePageContent,
    validateSection: validateHomeSection,
    previewKind: 'home',
  },
  {
    id: 'shared-footer',
    label: 'Footer',
    category: 'shared',
    sectionDefinitions: footerSections,
    fieldDefinitions: footerFieldDefinitions,
    draftKey: FOOTER_DRAFT_KEY,
    sharedPageCount: 8,
    createInitialContent: createInitialFooterContent,
    validateContent: validateFooterContent,
    validateSection: validateFooterSection,
    previewKind: 'footer',
  },
  {
    id: 'shared-header',
    label: 'Header',
    category: 'shared',
    sectionDefinitions: headerSections,
    fieldDefinitions: headerFieldDefinitions,
    draftKey: HEADER_DRAFT_KEY,
    sharedPageCount: 8,
    createInitialContent: createInitialHeaderContent,
    validateContent: validateHeaderContent,
    validateSection: validateHeaderSection,
    previewKind: 'header',
  },
  ...[
    { id: 'about', label: 'About Us', draftKey: ABOUT_DRAFT_KEY, sections: aboutSections, previewKind: 'about' },
    { id: 'our-pod', label: 'Our Pod', draftKey: OUR_POD_DRAFT_KEY, sections: ourPodSections, previewKind: 'our-pod' },
    { id: 'services', label: 'Services', draftKey: SERVICES_DRAFT_KEY, sections: servicesSections, previewKind: 'services' },
    { id: 'cafe', label: 'Cafe', draftKey: CAFE_DRAFT_KEY, sections: cafeSections, previewKind: 'cafe' },
    { id: 'faq', label: 'FAQ', draftKey: FAQ_DRAFT_KEY, sections: faqSections, previewKind: 'faq' },
    { id: 'contact', label: 'Contact Us', draftKey: CONTACT_DRAFT_KEY, sections: contactSections, previewKind: 'contact' },
  ].map((page) => ({
    id: page.id,
    label: page.label,
    category: 'page',
    sectionDefinitions: page.sections,
    fieldDefinitions: customerPageFieldDefinitions[page.id],
    repeatedDefinitions: customerPageRepeatedDefinitions[page.id] || {},
    sectionWarnings: customerPageWarnings[page.id],
    protectedDestinations: customerPageDestinations[page.id] || {},
    draftKey: page.draftKey,
    createInitialContent: customerPageFactories[page.id],
    validateContent: (content) => validateCustomerPageContent(page.id, content),
    validateSection: (sectionId, value) => validateCustomerPageSection(page.id, sectionId, value),
    previewKind: page.previewKind,
  })),
];

export const createInitialContentForTarget = (targetId) => {
  const target = contentTargetDefinitions.find(({ id }) => id === targetId);
  if (!target) throw new Error(`Unknown Page Settings content target: ${targetId}`);
  return target.createInitialContent();
};

export const parseDevelopmentDraft = (targetId, raw) => {
  const initialContent = createInitialContentForTarget(targetId);
  if (raw == null) return { content: initialContent, savedAt: '', error: '' };
  try {
    const payload = JSON.parse(raw);
    const expectedPayloadKeys = targetId === 'home' ? ['pageId', 'sections', 'savedAt'] : ['contentId', 'sections', 'savedAt'];
    const versioned = hasExactKeys(payload, [...expectedPayloadKeys, 'base']);
    if (!versioned && !hasExactKeys(payload, expectedPayloadKeys)) {
      return { content: initialContent, savedAt: '', error: 'The local development draft structure was invalid and was not loaded.' };
    }
    const content = targetId === 'home'
      ? { pageId: payload.pageId, sections: payload.sections }
      : { contentId: payload.contentId, sections: payload.sections };
    const errors = validateContentTarget(targetId, content);
    if (Object.keys(errors).length) {
      return { content: initialContent, savedAt: '', error: 'The local development draft was invalid and was not loaded.' };
    }
    if (typeof payload.savedAt !== 'string' || !Number.isFinite(Date.parse(payload.savedAt))) {
      return { content: initialContent, savedAt: '', error: 'The local development draft timestamp was invalid and the draft was not loaded.' };
    }
    const base = versioned ? payload.base : null;
    if (base !== null && (!hasExactKeys(base, ['id', 'version', 'draft_content'])
      || typeof base.id !== 'string' || !base.id || !Number.isSafeInteger(base.version) || base.version < 1
      || Object.keys(validateContentTarget(targetId, base.draft_content)).length)) {
      return { content: initialContent, savedAt: '', error: 'The local development draft baseline was invalid and was not loaded.' };
    }
    return { content, base, savedAt: payload.savedAt, error: '' };
  } catch {
    return { content: initialContent, savedAt: '', error: 'The local development draft could not be read.' };
  }
};
