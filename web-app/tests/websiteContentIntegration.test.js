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
let apiFactory;
let pages;
let cafePage;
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
  ({ createWebsiteContentApi: apiFactory } = await vite.ssrLoadModule('/src/customer/features/website/services/websiteContentApi.js'));
  pages = await Promise.all([
    'HomePage', 'AboutUsPage', 'OurPodPage', 'ServicesPage', 'FAQPage', 'ContactUsPage',
  ].map(async (name) => (await vite.ssrLoadModule(`/src/customer/features/website/views/pages/${name}.jsx`)).default));
  cafePage = (await vite.ssrLoadModule('/src/customer/features/cafe-storefront/views/pages/CafePage.jsx')).default;
  ({ getCustomerRoutes } = await vite.ssrLoadModule('/src/customer/routes.jsx'));
  ({ createCafeCustomerMenuApi } = await vite.ssrLoadModule(
    '/src/customer/features/cafe-storefront/services/cafeCustomerMenuApi.js'
  ));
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
      React.createElement(Page)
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
  assert.match(renderPage(pages[0], contents), /PUBLISHED_HOME_ONLY/);
  assert.match(renderPage(pages[1], contents), /ABOUT FITPOD/);
  assert.match(renderPage(pages[4], contents), /PUBLISHED_FAQ_ONLY/);
});

test('each customer page and shared component renders its own published target', () => {
  const contents = Object.fromEntries(contentTargetDefinitions.map(({ id }) => [id, createInitialContentForTarget(id)]));
  const targetFields = [
    ['home', 'hero.eyebrow', 'CMS_HOME'],
    ['about', 'hero.eyebrow', 'CMS_ABOUT'],
    ['our-pod', 'hero.eyebrow', 'CMS_POD'],
    ['services', 'hero.eyebrow', 'CMS_SERVICES'],
    ['faq', 'hero.eyebrow', 'CMS_FAQ'],
    ['contact', 'hero.eyebrow', 'CMS_CONTACT'],
    ['shared-header', 'bookingCta.label', 'CMS_HEADER'],
    ['shared-footer', 'brand.description', 'CMS_FOOTER'],
  ];
  targetFields.forEach(([key, path, value]) => {
    const [section, field] = path.split('.');
    contents[key].sections[section][field] = value;
  });

  targetFields.slice(0, 6).forEach(([, , marker], index) => {
    assert.match(renderPage(pages[index], contents), new RegExp(marker));
  });
  assert.match(renderPage(pages[0], contents), /CMS_HEADER/);
  assert.match(renderPage(pages[0], contents), /CMS_FOOTER/);
});

test('public /cafe route renders the Café storefront and uses the public catalogue API', async () => {
  const routeMatches = matchRoutes(createRoutesFromElements(getCustomerRoutes()), '/cafe');
  assert.ok(routeMatches, 'the public Café route should match');
  assert.equal(routeMatches.at(-1).route.path, '/cafe');
  assert.equal(routeMatches.at(-1).route.element.type, cafePage);

  const html = renderPage(cafePage, {});
  assert.match(html, /Good energy\./);
  assert.match(html, /Fresh choices\./);
  assert.match(html, /Menu items and prices come from the current/);
  assert.match(html, /Loading the Caf/);
  assert.match(html, /href="\/cafe-order"/);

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
  const contactFallback = renderPage(pages[5], emptyContents);
  assert.ok(contactFallback.includes('LET’S CONNECT'));
  assert.ok(contactFallback.includes('WE’RE HERE'));
  const aboutFallback = renderPage(pages[1], emptyContents);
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
  const fallbackMarkers = [
    /PRIVATE SMART GYM \/ SRI LANKA/,
    /ABOUT FITPOD/,
    /THE FITPOD EXPERIENCE/,
    /FITNESS, WITHOUT THE FRICTION/,
    /A LITTLE MORE CLARITY/,
    /A question about your booking/,
  ];
  pages.forEach((Page, index) => {
    const html = renderPage(Page, {});
    assert.match(html, fallbackMarkers[index]);
    assert.match(html, /href="\/our-pod"/);
    assert.doesNotMatch(html, /admin\/website-contents|draft_content/);
  });
  const home = renderPage(pages[0], {});
  assert.match(home, /YOUR SPACE\./);
  assert.match(home, /href="\/login"/);
  assert.doesNotMatch(home, /href="\/customer\/login"/);
  const faq = renderPage(pages[4], {});
  assert.match(faq, /All questions/);
  assert.match(faq, /How does private pod booking work\?/);
  const contact = renderPage(pages[5], {});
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
