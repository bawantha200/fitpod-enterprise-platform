import test from 'node:test';
import assert from 'node:assert/strict';
import {
  approvedFeatureIcons,
  contentTargetDefinitions,
  createInitialHomePageContent,
  createInitialFooterContent,
  createInitialHeaderContent,
  createInitialAboutContent,
  createInitialOurPodContent,
  createInitialServicesContent,
  createInitialCafeContent,
  createInitialFaqContent,
  createInitialContactContent,
  ABOUT_DRAFT_KEY,
  OUR_POD_DRAFT_KEY,
  SERVICES_DRAFT_KEY,
  CAFE_DRAFT_KEY,
  FAQ_DRAFT_KEY,
  CONTACT_DRAFT_KEY,
  aboutSections,
  ourPodSections,
  servicesSections,
  cafeSections,
  faqSections,
  contactSections,
  excludedWebsitePages,
  validateCustomerPageContent,
  FOOTER_DRAFT_KEY,
  HEADER_DRAFT_KEY,
  footerRouteMap,
  footerSections,
  headerNavigationDefinitions,
  headerRouteMap,
  headerSections,
  parseDevelopmentDraft,
  homePageSections,
  isSafeImageReference,
  validateFooterContent,
  validateHeaderContent,
  validateHomePageContent,
  validateHomeSection,
} from '../src/admin/features/page-settings/models/pageSettingsModel.js';

test('Home Page editor starts with the current seven homepage section identifiers and source copy', () => {
  const content = createInitialHomePageContent();
  assert.equal(content.pageId, 'home');
  assert.deepEqual(homePageSections.map(({ id }) => id), [
    'hero', 'about', 'features', 'howItWorks', 'ourPod', 'cafe', 'closingCta',
  ]);
  assert.equal(content.sections.hero.headingLine1, 'YOUR SPACE.');
  assert.equal(content.sections.hero.headingLine2, 'YOUR PACE.');
  assert.equal(content.sections.features.cards.length, 6);
  assert.deepEqual(content.sections.features.cards.map(({ number }) => number), ['01', '02', '03', '04', '05', '06']);
  assert.equal(content.sections.howItWorks.steps.length, 4);
  assert.deepEqual(content.sections.howItWorks.steps.map(({ number }) => number), ['01', '02', '03', '04']);
});

test('Initial homepage content validates and feature icons use the explicit approved mapping', () => {
  const content = createInitialHomePageContent();
  assert.deepEqual(validateHomePageContent(content), {});
  assert.deepEqual(Object.keys(approvedFeatureIcons), ['ShieldCheck', 'Smartphone', 'Dumbbell', 'Users', 'CalendarDays', 'Target']);
  assert.ok(content.sections.features.cards.every((card) => Object.hasOwn(approvedFeatureIcons, card.icon)));
});

test('image references reject unsafe schemes and permit HTTPS and local root paths', () => {
  assert.equal(isSafeImageReference('https://images.example.test/photo.jpg'), true);
  assert.equal(isSafeImageReference('/images/photo.jpg'), true);
  assert.equal(isSafeImageReference('//images.example.test/photo.jpg'), false);
  assert.equal(isSafeImageReference('javascript:alert(1)'), false);
  assert.equal(isSafeImageReference('data:image/svg+xml,<svg/>'), false);
  const content = createInitialHomePageContent();
  content.sections.hero.backgroundImage = 'javascript:alert(1)';
  assert.equal(validateHomeSection('hero', content.sections.hero).backgroundImage, 'Use an http(s) URL or a root-relative local image path.');
});

test('fixed repeated collection sizes and unsupported icon values fail validation', () => {
  const content = createInitialHomePageContent();
  content.sections.features.cards[0].icon = 'SomeReactComponent';
  content.sections.howItWorks.steps.pop();
  const errors = validateHomePageContent(content);
  assert.equal(errors['features.cards.0.icon'], 'Select an approved icon.');
  assert.equal(errors['howItWorks.steps'], 'Keep exactly four steps in the existing order.');
});

test('Footer defaults match the customer Footer and define five stable editing sections', () => {
  const footer = createInitialFooterContent();
  assert.equal(footer.contentId, 'shared-footer');
  assert.deepEqual(footerSections.map(({ id }) => id), ['brand', 'explore', 'discover', 'getInTouch', 'bottomRow']);
  assert.deepEqual(validateFooterContent(footer), {});
  assert.deepEqual(footer.sections.brand, {
    wordmark: 'fitpod',
    description: 'Your private fitness space. Train your way, at your pace.',
  });
  assert.deepEqual(footer.sections.explore.links.map(({ id, label }) => [id, label]), [
    ['home', 'Home'], ['about', 'About Us'], ['services', 'Services'], ['ourPod', 'Our Pod'],
  ]);
  assert.deepEqual(footer.sections.discover.links.map(({ id, label }) => [id, label]), [
    ['cafe', 'Cafe'], ['contact', 'Contact Us'], ['booking', 'Book Your Pod'], ['login', 'Sign In'],
  ]);
  assert.deepEqual(footer.sections.getInTouch.messageLines, [
    'Have questions about FitPod?', "We'd love to hear from you.",
  ]);
  assert.equal(footer.sections.bottomRow.copyrightWording, 'FitPod. All rights reserved.');
  assert.equal(footer.sections.bottomRow.slogan, 'YOUR SPACE. YOUR PACE.');
  assert.equal(Object.hasOwn(footer.sections.bottomRow, 'year'), false);
});

test('Footer routes are application-controlled and cannot be overridden through content', () => {
  const footer = createInitialFooterContent();
  assert.deepEqual(footerRouteMap, {
    home: '/', about: '/about', services: '/services', ourPod: '/our-pod',
    cafe: '/cafe', contact: '/contact', booking: '/our-pod', login: '/login',
  });
  assert.ok(footer.sections.explore.links.every((link) => !Object.hasOwn(link, 'route')));
  footer.sections.discover.links[2].route = '/admin';
  assert.ok(validateFooterContent(footer)['discover.links.2.id']);
});

test('Footer validation rejects link changes, malformed message lines, and unexpected year storage', () => {
  const footer = createInitialFooterContent();
  footer.sections.explore.links.reverse();
  footer.sections.getInTouch.messageLines = ['Single line only'];
  footer.sections.bottomRow.year = 2026;
  const errors = validateFooterContent(footer);
  assert.ok(errors['explore.links.0.id']);
  assert.equal(errors['getInTouch.messageLines'], 'The contact message must contain exactly two lines.');
  assert.ok(errors['bottomRow.structure']);
});

test('Home and Footer drafts have independent keys and parse independently', () => {
  const homeTarget = contentTargetDefinitions.find(({ id }) => id === 'home');
  const footerTarget = contentTargetDefinitions.find(({ id }) => id === 'shared-footer');
  assert.equal(homeTarget.draftKey, 'fitpod.admin.page-settings.home.draft.v1');
  assert.equal(FOOTER_DRAFT_KEY, 'fitpod.admin.page-settings.footer.draft.v1');
  assert.notEqual(homeTarget.draftKey, footerTarget.draftKey);

  const footer = createInitialFooterContent();
  const footerDraft = parseDevelopmentDraft('shared-footer', JSON.stringify({ ...footer, savedAt: '2026-01-01T00:00:00.000Z' }));
  assert.equal(footerDraft.content.contentId, 'shared-footer');
  assert.equal(footerDraft.error, '');

  const home = createInitialHomePageContent();
  const homeDraft = parseDevelopmentDraft('home', JSON.stringify({ ...home, savedAt: '2026-01-01T00:00:00.000Z' }));
  assert.equal(homeDraft.content.pageId, 'home');
  assert.equal(homeDraft.error, '');
});

test('invalid or corrupted Footer drafts safely return source defaults', () => {
  const corrupt = parseDevelopmentDraft('shared-footer', '{bad json');
  assert.equal(corrupt.content.contentId, 'shared-footer');
  assert.match(corrupt.error, /could not be read/);

  const edited = createInitialFooterContent();
  edited.sections.discover.links[0].route = '/unexpected';
  const invalid = parseDevelopmentDraft('shared-footer', JSON.stringify({ ...edited, savedAt: '2026-01-01T00:00:00.000Z' }));
  assert.equal(invalid.content.sections.discover.links[0].label, 'Cafe');
  assert.match(invalid.error, /invalid/i);

  const extraField = { ...createInitialFooterContent(), savedAt: '2026-01-01T00:00:00.000Z', published: true };
  assert.match(parseDevelopmentDraft('shared-footer', JSON.stringify(extraField)).error, /structure was invalid/);
});

test('Header defaults match the customer Header and expose the three fixed sections', () => {
  const header = createInitialHeaderContent();
  assert.equal(header.contentId, 'shared-header');
  assert.deepEqual(headerSections.map(({ id }) => id), ['brand', 'navigation', 'bookingCta']);
  assert.deepEqual(validateHeaderContent(header), {});
  assert.deepEqual(header.sections.brand, {
    wordmark: 'fitpod',
    logoReference: '/images/fitpod-logo.jpg',
  });
  assert.deepEqual(header.sections.navigation.items, [
    { id: 'home', label: 'Home' },
    { id: 'bookings', label: 'Bookings' },
    { id: 'about', label: 'About Us' },
    { id: 'services', label: 'Services' },
    { id: 'cafe', label: 'Cafe' },
    { id: 'contact', label: 'Contact Us' },
  ]);
  assert.deepEqual(headerNavigationDefinitions.map(({ id, href }) => [id, href]), [
    ['home', '/'], ['bookings', '/our-pod'], ['about', '/about'],
    ['services', '/services'], ['cafe', '/cafe'], ['contact', '/contact'],
  ]);
  assert.deepEqual(headerRouteMap, {
    home: '/', bookings: '/our-pod', about: '/about', services: '/services', cafe: '/cafe', contact: '/contact',
  });
  assert.equal(headerNavigationDefinitions[0].end, true);
  assert.equal(header.sections.bookingCta.label, 'Book Your Pod');
});

test('Header validation rejects altered IDs, order, protected metadata, and invalid text', () => {
  const header = createInitialHeaderContent();
  header.sections.navigation.items.reverse();
  header.sections.navigation.items[0].href = '/admin';
  header.sections.bookingCta.route = '/wallet';
  header.sections.brand.ariaLabel = 'Different accessibility label';
  header.sections.navigation.items[0].label = '';
  const errors = validateHeaderContent(header);
  assert.ok(errors['navigation.items.0.id']);
  assert.ok(errors['bookingCta.structure']);
  assert.ok(errors['brand.structure']);
});

test('Header validation rejects unsafe or malformed logo references and overlong labels', () => {
  const header = createInitialHeaderContent();
  header.sections.brand.logoReference = 'javascript:alert(1)';
  header.sections.navigation.items[0].label = 'x'.repeat(61);
  assert.equal(validateHeaderContent(header)['brand.logoReference'], 'Use a valid https, http, or root-relative image reference.');
  assert.equal(validateHeaderContent(header)['navigation.items.0.label'], 'Use 60 characters or fewer.');

  for (const reference of ['//example.test/logo.png', '/bad path/logo.png', '/bad%2/logo.png', 'https://']) {
    const invalid = createInitialHeaderContent();
    invalid.sections.brand.logoReference = reference;
    assert.ok(validateHeaderContent(invalid)['brand.logoReference'], `${reference} should be rejected`);
  }
});

test('Header, Footer, and Home drafts use independent keys and Header drafts validate on load', () => {
  const homeTarget = contentTargetDefinitions.find(({ id }) => id === 'home');
  const footerTarget = contentTargetDefinitions.find(({ id }) => id === 'shared-footer');
  const headerTarget = contentTargetDefinitions.find(({ id }) => id === 'shared-header');
  assert.equal(homeTarget.draftKey, 'fitpod.admin.page-settings.home.draft.v1');
  assert.equal(footerTarget.draftKey, 'fitpod.admin.page-settings.footer.draft.v1');
  assert.equal(headerTarget.draftKey, 'fitpod.admin.page-settings.header.draft.v1');
  assert.equal(HEADER_DRAFT_KEY, headerTarget.draftKey);
  assert.equal(headerTarget.category, 'shared');
  assert.deepEqual(headerTarget.sectionDefinitions.map(({ id }) => id), ['brand', 'navigation', 'bookingCta']);

  const content = createInitialHeaderContent();
  const valid = parseDevelopmentDraft('shared-header', JSON.stringify({ ...content, savedAt: '2026-01-01T00:00:00.000Z' }));
  assert.equal(valid.content.contentId, 'shared-header');
  assert.equal(valid.error, '');

  const corrupt = parseDevelopmentDraft('shared-header', '{bad json');
  assert.equal(corrupt.content.contentId, 'shared-header');
  assert.match(corrupt.error, /could not be read/);

  content.sections.navigation.items[0].href = '/admin';
  const manipulated = parseDevelopmentDraft('shared-header', JSON.stringify({ ...content, savedAt: '2026-01-01T00:00:00.000Z' }));
  assert.equal(manipulated.content.sections.navigation.items[0].id, 'home');
  assert.match(manipulated.error, /invalid/i);
});

test('Header content factories do not share mutable objects', () => {
  const first = createInitialHeaderContent();
  const second = createInitialHeaderContent();
  first.sections.navigation.items[0].label = 'Changed';
  first.sections.brand.logoReference = '/custom/logo.png';
  assert.equal(second.sections.navigation.items[0].label, 'Home');
  assert.equal(second.sections.brand.logoReference, '/images/fitpod-logo.jpg');
});

test('all six remaining suitable customer page targets have independent source defaults and draft keys', () => {
  const definitions = [
    ['about', createInitialAboutContent, ABOUT_DRAFT_KEY, aboutSections, 5],
    ['our-pod', createInitialOurPodContent, OUR_POD_DRAFT_KEY, ourPodSections, 5],
    ['services', createInitialServicesContent, SERVICES_DRAFT_KEY, servicesSections, 5],
    ['cafe', createInitialCafeContent, CAFE_DRAFT_KEY, cafeSections, 4],
    ['faq', createInitialFaqContent, FAQ_DRAFT_KEY, faqSections, 3],
    ['contact', createInitialContactContent, CONTACT_DRAFT_KEY, contactSections, 6],
  ];
  const targetIds = contentTargetDefinitions.map(({ id }) => id);
  assert.deepEqual(targetIds, ['home', 'shared-footer', 'shared-header', 'about', 'our-pod', 'services', 'cafe', 'faq', 'contact']);
  assert.equal(new Set(definitions.map(([, , key]) => key)).size, definitions.length);
  assert.ok(definitions.every(([id, factory, key, sections, sectionCount]) => {
    const target = contentTargetDefinitions.find((item) => item.id === id);
    const content = factory();
    return target?.draftKey === key && target?.category === 'page' && target?.createInitialContent().contentId === id
      && sections.length === sectionCount && Object.keys(validateCustomerPageContent(id, content)).length === 0;
  }));
  assert.deepEqual(excludedWebsitePages.map(({ id }) => id), ['wallet']);
  assert.equal(targetIds.includes('wallet'), false);
});

test('new page defaults preserve the fixed repeated collections and FAQ categories', () => {
  assert.equal(createInitialAboutContent().sections.missionVision.cards.length, 2);
  assert.equal(createInitialOurPodContent().sections.stepInside.images.length, 2);
  assert.equal(createInitialOurPodContent().sections.equipmentFeatures.cards.length, 3);
  assert.deepEqual(createInitialOurPodContent().sections.equipmentFeatures.cards.map(({ icon }) => icon), ['Dumbbell', 'Activity', 'Zap']);
  assert.equal(createInitialServicesContent().sections.podRental.cards.length, 2);
  assert.equal(createInitialServicesContent().sections.connectedExperience.cards.length, 3);
  assert.deepEqual(createInitialServicesContent().sections.connectedExperience.cards.map(({ icon }) => icon), ['ShieldCheck', 'CalendarDays', 'Smartphone']);
  assert.equal(createInitialServicesContent().sections.bookingProcess.steps.length, 3);
  assert.equal(createInitialFaqContent().sections.questions.items.length, 8);
  assert.deepEqual(createInitialFaqContent().sections.questions.categories.map(({ id }) => id), ['all', 'bookingsAccess', 'cafeSupport']);
  assert.equal(createInitialContactContent().sections.faq.items.length, 2);
  assert.equal(Object.hasOwn(createInitialCafeContent().sections, 'products'), false);
});

test('new page validation rejects unsafe images, manipulated repeated structures, and protected contact content', () => {
  const about = createInitialAboutContent();
  about.sections.hero.image = 'javascript:alert(1)';
  assert.ok(validateCustomerPageContent('about', about)['hero.image']);

  const faq = createInitialFaqContent();
  faq.sections.questions.items[1].id = faq.sections.questions.items[0].id;
  const faqErrors = validateCustomerPageContent('faq', faq);
  assert.ok(faqErrors['questions.items.1.id']);

  const pod = createInitialOurPodContent();
  pod.sections.equipmentFeatures.cards[0].icon = 'Zap';
  assert.ok(validateCustomerPageContent('our-pod', pod)['equipmentFeatures.cards.0.icon']);

  const contact = createInitialContactContent();
  contact.sections.formContent.fields[0].name = 'untrusted';
  assert.ok(validateCustomerPageContent('contact', contact)['formContent.fields.0.structure']);

  const cafe = createInitialCafeContent();
  cafe.sections.menuIntroduction.products = [{ name: 'Unexpected product', price: 1 }];
  assert.ok(validateCustomerPageContent('cafe', cafe)['menuIntroduction.structure']);
});

test('new customer page defaults are independent and invalid drafts safely fall back to defaults', () => {
  const first = createInitialOurPodContent();
  const second = createInitialOurPodContent();
  first.sections.equipmentFeatures.cards[0].title = 'Changed';
  assert.notEqual(second.sections.equipmentFeatures.cards[0].title, 'Changed');

  const valid = createInitialServicesContent();
  const parsed = parseDevelopmentDraft('services', JSON.stringify({ ...valid, savedAt: '2026-12-06T00:00:00.000Z' }));
  assert.equal(parsed.error, '');
  assert.equal(parsed.content.contentId, 'services');
  const corrupted = parseDevelopmentDraft('services', '{bad json');
  assert.match(corrupted.error, /could not be read/);
  assert.equal(corrupted.content.contentId, 'services');
});
