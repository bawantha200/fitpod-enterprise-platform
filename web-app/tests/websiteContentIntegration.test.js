import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createRoutesFromElements, matchRoutes, MemoryRouter } from 'react-router-dom';
import { createServer } from 'vite';
import {
  contentTargetDefinitions,
  createInitialContentForTarget,
} from '../src/admin/features/page-settings/models/pageSettingsModel.js';
import { resolve } from 'node:path';
import process from 'node:process';

let vite;
let WebsiteContentProvider;
let bookingContext;
let apiFactory;
let pages;
let cafePage;
let cafePresentation;
let getCustomerRoutes;
let createCafeCustomerMenuApi;

before(async () => {
  vite = await createServer({
    mode: 'test',
    configFile: resolve(process.cwd(), 'vite.config.js'),
    appType: 'custom',
    server: { middlewareMode: true },
  });
  ({ WebsiteContentProvider } = await vite.ssrLoadModule('/src/customer/features/website/viewmodels/WebsiteContentProvider.jsx'));
  ({ BookingIntentContext: bookingContext } = await vite.ssrLoadModule('/src/customer/layout/bookingIntent.js'));
  ({ createWebsiteContentApi: apiFactory } = await vite.ssrLoadModule('/src/customer/features/website/services/websiteContentApi.js'));
  pages = Object.fromEntries(await Promise.all([
    'HomePage', 'AboutUsPage', 'OurPodPage', 'ServicesPage', 'FAQPage', 'ContactUsPage',
  ].map(async (name) => [name, (await vite.ssrLoadModule(`/src/customer/features/website/views/pages/${name}.jsx`)).default])));
  cafePage = (await vite.ssrLoadModule('/src/customer/features/cafe-storefront/views/pages/CafePage.jsx')).default;
  cafePresentation = (await vite.ssrLoadModule('/src/customer/features/cafe-storefront/views/components/CafePresentation.jsx')).default;
  ({ getCustomerRoutes } = await vite.ssrLoadModule('/src/customer/routes.jsx'));
  ({ createCafeCustomerMenuApi } = await vite.ssrLoadModule('/src/customer/features/cafe-storefront/services/cafeCustomerMenuApi.js'));
});

after(async () => {
  await vite?.close();
});

const publishedResponse = (contents) => ({
  data: {
    success: true,
    message: 'Published content retrieved.',
    data: Object.entries(contents).map(([content_key, content]) => ({ content_key, content })),
  },
});

const renderPage = (Page, contents) => renderToStaticMarkup(
  React.createElement(
    MemoryRouter,
    null,
    React.createElement(
      WebsiteContentProvider,
      { initialContents: contents },
      React.createElement(bookingContext.Provider, { value: { ready: true } }, React.createElement(Page))
    )
  )
);

test('public API accepts validated published content for all nine targets and caches the list request', async () => {
  const records = Object.fromEntries(contentTargetDefinitions.map(({ id }) => [id, createInitialContentForTarget(id)]));
  const calls = [];
  const api = apiFactory({ get: async (path) => { calls.push(path); return publishedResponse(records); } });

  const [first, second] = await Promise.all([api.getPublishedContents(), api.getPublishedContents()]);
  assert.equal(Object.keys(first).length, 9);
  assert.deepEqual(second, first);
  assert.deepEqual(calls, ['/website-contents']);
});

test('published content retries after an initial failure and preserves last-known-good content', async () => {
  const home = createInitialContentForTarget('home');
  let attempts = 0;
  const api = apiFactory({ get: async () => {
    attempts += 1;
    if (attempts === 1) throw new Error('temporary outage');
    if (attempts === 2) return publishedResponse({ home });
    throw new Error('later outage');
  } });
  assert.deepEqual(await api.getPublishedContents(), {});
  assert.equal((await api.getPublishedContents()).home.pageId, 'home');
  const retained = await api.refreshPublishedContents();
  assert.equal(retained.home.pageId, 'home');
  assert.equal(attempts, 3);
});

test('published branding subscribers share refreshes and a pre-publication read cannot overwrite the new logo', async () => {
  const pending = [];
  const api = apiFactory({ get(path, config) {
    assert.equal(path, '/website-contents');
    assert.equal(config.headers.Authorization, false);
    const response = Promise.withResolvers();
    pending.push(response);
    return response.promise;
  } });
  const publishedHeader = logo => {
    const header = createInitialContentForTarget('shared-header');
    header.sections.brand.logoReference = logo;
    return publishedResponse({ 'shared-header': header });
  };
  const logos = [];
  const unsubscribe = api.subscribeToPublishedLogo(() => logos.push(api.getPublishedLogo()));
  assert.equal(api.getPublishedLogo(), null);
  const original = api.getPublishedContents();
  assert.equal(api.refreshPublishedContents(), original);
  pending[0].resolve(publishedHeader('/images/before.svg'));
  await original;

  const stale = api.refreshPublishedContents();
  const published = api.invalidatePublishedContents();
  pending[2].resolve(publishedHeader('/images/after.svg'));
  await published;
  pending[1].resolve(publishedHeader('/images/stale.svg'));
  await stale;
  assert.equal(api.getPublishedLogo(), '/images/after.svg');
  assert.deepEqual(logos, ['/images/before.svg', '/images/after.svg']);
  unsubscribe();
});

test('only the public content field is consumed and no Admin endpoint is requested', async () => {
  const content = createInitialContentForTarget('home');
  content.sections.hero.eyebrow = 'PUBLISHED_ONLY';
  const calls = [];
  const api = apiFactory({
    get: async (path) => {
      calls.push(path);
      return {
        data: {
          success: true,
          data: [{
            content_key: 'home',
            content,
            draft_content: { sections: { hero: { eyebrow: 'DRAFT_SECRET' } } },
          }],
        },
      };
    },
  });

  const result = await api.getPublishedContents();
  assert.equal(result.home.sections.hero.eyebrow, 'PUBLISHED_ONLY');
  assert.doesNotMatch(JSON.stringify(result), /DRAFT_SECRET|draft_content/);
  assert.deepEqual(calls, ['/website-contents']);
});

test('partial publication overrides only published targets and leaves the other source fallbacks available', async () => {
  const home = createInitialContentForTarget('home');
  home.sections.hero.eyebrow = 'PUBLISHED_HOME_ONLY';
  const faq = createInitialContentForTarget('faq');
  faq.sections.hero.eyebrow = 'PUBLISHED_FAQ_ONLY';
  const api = apiFactory({ get: async () => publishedResponse({ home, faq }) });
  const contents = await api.getPublishedContents();

  assert.deepEqual(Object.keys(contents).sort(), ['faq', 'home']);
  assert.equal(contents.home.sections.hero.eyebrow, 'PUBLISHED_HOME_ONLY');
  assert.equal(contents.faq.sections.hero.eyebrow, 'PUBLISHED_FAQ_ONLY');
  assert.match(renderPage(pages.HomePage, contents), /PUBLISHED_HOME_ONLY/);
  assert.match(renderPage(pages.AboutUsPage, contents), /ABOUT FITPOD/);
  assert.match(renderPage(pages.FAQPage, contents), /PUBLISHED_FAQ_ONLY/);
  const contact = renderPage(pages.ContactUsPage, contents);
  assert.match(contact, /A question about your booking/);
  assert.doesNotMatch(contact, /PUBLISHED_FAQ_ONLY/);
});

test('each customer page and shared component renders its own published target', () => {
  const contents = Object.fromEntries(contentTargetDefinitions.map(({ id }) => [id, createInitialContentForTarget(id)]));
  const targetFields = [
    ['home', 'hero.eyebrow', 'CMS_HOME', pages.HomePage],
    ['about', 'hero.eyebrow', 'CMS_ABOUT', pages.AboutUsPage],
    ['our-pod', 'hero.eyebrow', 'CMS_POD', pages.OurPodPage],
    ['services', 'hero.eyebrow', 'CMS_SERVICES', pages.ServicesPage],
    ['faq', 'hero.eyebrow', 'CMS_FAQ', pages.FAQPage],
    ['contact', 'hero.eyebrow', 'CMS_CONTACT', pages.ContactUsPage],
    ['shared-header', 'bookingCta.label', 'CMS_HEADER', pages.HomePage],
    ['shared-footer', 'brand.description', 'CMS_FOOTER', pages.HomePage],
  ];
  targetFields.forEach(([key, path, value]) => {
    const [section, field] = path.split('.');
    contents[key].sections[section][field] = value;
  });

  targetFields.forEach(([, , marker, Page]) => {
    assert.match(renderPage(Page, contents), new RegExp(marker));
  });
});

test('public /cafe page renders published content and keeps guest ordering protected', () => {
  const cafe = createInitialContentForTarget('cafe');
  cafe.sections.hero.eyebrow = 'CMS_CAFE_PUBLIC';
  const markup = renderPage(cafePage, { cafe });
  assert.match(markup, /CMS_CAFE_PUBLIC/);
  assert.match(markup, /Order now/);
  assert.doesNotMatch(markup, /Cart,|Review order|Confirm order/);
});

test('public contact links only use validated published phone and email values', () => {
  const contact = createInitialContentForTarget('contact');
  contact.sections.contactDetails.phoneValue = '+94 (77) 123-4567';
  contact.sections.contactDetails.emailValue = 'member+support@example.invalid';
  const markup = renderPage(pages.ContactUsPage, { contact });
  assert.match(markup, /href="tel:\+94771234567"/);
  assert.match(markup, /href="mailto:member%2Bsupport@example.invalid"/);
  contact.sections.contactDetails.phoneValue = 'javascript:alert(1)';
  contact.sections.contactDetails.emailValue = 'https://example.invalid';
  const invalid = renderPage(pages.ContactUsPage, { contact });
  assert.doesNotMatch(invalid, /href="(?:tel:|mailto:|#")/);
});

test('shared Café presentation renders all 23 CMS values without guest ordering controls', () => {
  const cafe = createInitialContentForTarget('cafe');
  const values = [
    ['hero', 'eyebrow'], ['hero', 'headingLine1'], ['hero', 'headingLine2'], ['hero', 'description'],
    ['hero', 'imageAlt'], ['hero', 'overlayEyebrow'], ['hero', 'overlayHeading'],
    ['menuIntroduction', 'eyebrow'], ['menuIntroduction', 'heading'], ['menuIntroduction', 'description'],
    ['cafeExperience', 'imageAlt'], ['cafeExperience', 'eyebrow'], ['cafeExperience', 'headingLine1'],
    ['cafeExperience', 'headingLine2'], ['cafeExperience', 'paragraphOne'], ['cafeExperience', 'paragraphTwo'],
    ['cafeExperience', 'ctaLabel'], ['closingCta', 'eyebrow'], ['closingCta', 'headingLine1'],
    ['closingCta', 'headingLine2'], ['closingCta', 'buttonLabel'],
  ];
  values.forEach(([section, field], index) => { cafe.sections[section][field] = `CMS_CAFE_${index}`; });
  cafe.sections.hero.image = 'https://cdn.example.invalid/cafe-hero.jpg';
  cafe.sections.cafeExperience.image = 'https://cdn.example.invalid/cafe-experience.jpg';
  const markup = renderPage(cafePage, { cafe });
  values.forEach(([, ], index) => assert.match(markup, new RegExp(`CMS_CAFE_${index}`)));
  assert.match(markup, /cdn\.example\.invalid\/cafe-hero\.jpg/);
  assert.match(markup, /cdn\.example\.invalid\/cafe-experience\.jpg/);
  assert.doesNotMatch(markup, /Increase quantity|Cart \(|Review order|Confirm order/);
});

test('authenticated Cafe presentation is catalogue-first and does not render public marketing sections', () => {
  const cafe = createInitialContentForTarget('cafe');
  cafe.sections.hero.eyebrow = 'PUBLIC_HERO_SHOULD_NOT_RENDER';
  cafe.sections.cafeExperience.eyebrow = 'PUBLIC_EXPERIENCE_SHOULD_NOT_RENDER';
  cafe.sections.closingCta.eyebrow = 'PUBLIC_CTA_SHOULD_NOT_RENDER';
  const markup = renderToStaticMarkup(
    React.createElement(
      MemoryRouter,
      null,
      React.createElement(
        WebsiteContentProvider,
        { initialContents: { cafe } },
        React.createElement(cafePresentation, { authenticated: true })
      )
    )
  );
  assert.match(markup, /Good fuel, ready when you are/);
  assert.match(markup, /Search coffee, bowls and more/);
  assert.doesNotMatch(markup, /PUBLIC_HERO_SHOULD_NOT_RENDER|PUBLIC_EXPERIENCE_SHOULD_NOT_RENDER|PUBLIC_CTA_SHOULD_NOT_RENDER/);
  assert.doesNotMatch(markup, /Explore menu|Order now/);
});

test('public /cafe route renders the Café storefront and uses the public catalogue API', async () => {
  const routeMatches = matchRoutes(createRoutesFromElements(getCustomerRoutes()), '/cafe');
  assert.ok(routeMatches, 'the public Café route should match');
  assert.equal(routeMatches.at(-1).route.path, '/cafe');
  assert.equal(routeMatches.at(-1).route.element.type, cafePage);

  const html = renderPage(cafePage, {});
  assert.match(html, /Explore menu/);
  assert.match(html, /Order now/);
  assert.match(html, /Loading the Caf/);
  assert.match(html, /href="\/login\?next=/);

  const calls = [];
  const api = createCafeCustomerMenuApi(async (request) => {
    calls.push(request);
    return {
      data: {
        success: true,
        data: {
          categories: [{ id: 'category-1', name: 'Coffee' }],
          items: [{ id: 'item-1', categoryId: 'category-1', name: 'Espresso',
            sellingPrice: '450', description: 'Freshly brewed', imageUrl: null, isAvailable: true }],
        },
      },
    };
  });
  const menu = await api.getMenu();
  assert.deepEqual(calls, [{ path: '/menu' }]);
  assert.equal(menu.categories[0].name, 'Coffee');
  assert.deepEqual(menu.items[0], {
    id: 'item-1', categoryId: 'category-1', name: 'Espresso', price: 450,
    description: 'Freshly brewed', imageUrl: null, isAvailable: true,
  });
});

test('missing, malformed, invalid, and unavailable public responses resolve to safe fallbacks', async () => {
  const emptyApi = apiFactory({ get: async () => publishedResponse({}) });
  const emptyContents = await emptyApi.getPublishedContents();
  assert.deepEqual(emptyContents, {});
  const contactFallback = renderPage(pages.ContactUsPage, emptyContents);
  assert.ok(contactFallback.includes('LET’S CONNECT'));
  assert.ok(contactFallback.includes('WE’RE HERE'));
  const aboutFallback = renderPage(pages.AboutUsPage, emptyContents);
  assert.ok(aboutFallback.includes('Book your preferred session, arrive at your scheduled time, and enjoy your own private workout environment. With smart access and a dedicated space, you can focus on what matters most — your fitness journey.'));

  const invalidApi = apiFactory({ get: async () => ({ data: { success: true, data: 'invalid' } }) });
  assert.deepEqual(await invalidApi.getPublishedContents(), {});

  const invalidContent = createInitialContentForTarget('home');
  invalidContent.sections.hero.headingLine1 = '';
  const invalidTargetApi = apiFactory({ get: async () => publishedResponse({ home: invalidContent }) });
  assert.deepEqual(await invalidTargetApi.getPublishedContents(), {});

  const offlineApi = apiFactory({ get: async () => { throw new Error('offline'); } });
  assert.deepEqual(await offlineApi.getPublishedContents(), {});
});

test('customer pages retain existing default copy and fixed routes when no content is supplied', () => {
  const fallbackMarkers = {
    HomePage: /PRIVATE SMART GYM \/ SRI LANKA/,
    AboutUsPage: /ABOUT FITPOD/,
    OurPodPage: /THE FITPOD EXPERIENCE/,
    ServicesPage: /FITNESS, WITHOUT THE FRICTION/,
    FAQPage: /A LITTLE MORE CLARITY/,
    ContactUsPage: /A question about your booking/,
  };
  Object.entries(fallbackMarkers).forEach(([name, marker]) => {
    const Page = pages[name];
    const html = renderPage(Page, {});
    assert.match(html, marker);
    assert.match(html, /href="\/our-pod"/);
    assert.doesNotMatch(html, /admin\/website-contents|draft_content/);
  });
  const home = renderPage(pages.HomePage, {});
  assert.match(home, /YOUR SPACE\./);
  assert.match(home, /href="\/login"/);
  assert.doesNotMatch(home, /href="\/customer\/login"/);
  const faq = renderPage(pages.FAQPage, {});
  assert.match(faq, /All questions/);
  assert.match(faq, /How does private pod booking work\?/);
  const contact = renderPage(pages.ContactUsPage, {});
  assert.match(contact, /<form/);
  assert.match(contact, /Send Message/);
});

test('all nine frontend and backend CMS defaults stay consistent and free of mojibake', () => {
  const backendDefaults = JSON.parse(readFileSync(resolve(process.cwd(), '../backend/src/modules/website-content/content/websiteContentDefaults.json'), 'utf8'));
  const frontendDefaults = Object.fromEntries(contentTargetDefinitions.map(({ id }) => [id, createInitialContentForTarget(id)]));
  const mojibake = /\u00e2(?:\u20ac[\u2122\u201d\u201c]|\u2020[\u201c\u201d])|\u00c3.|\u00ef\u00bf\u00bd|\ufffd/;

  assert.equal(contentTargetDefinitions.length, 9);
  assert.deepEqual(frontendDefaults, backendDefaults);
  assert.doesNotMatch(JSON.stringify(frontendDefaults), mojibake);
  assert.doesNotMatch(JSON.stringify(backendDefaults), mojibake);
  assert.ok(frontendDefaults.about.sections.concept.supportingDescription.endsWith('what matters most — your fitness journey.'));
  assert.equal(frontendDefaults.cafe.sections.cafeExperience.ctaLabel, 'Explore Our Drinks ↓');
  assert.equal(frontendDefaults.faq.sections.contactCta.heading, 'LET’S TALK.');
  assert.match(frontendDefaults.faq.sections.contactCta.description, /We’re here to help/);
  assert.equal(frontendDefaults.contact.sections.hero.eyebrow, 'LET’S CONNECT');
  assert.equal(frontendDefaults.contact.sections.hero.headingLine1, 'WE’RE HERE');
});
