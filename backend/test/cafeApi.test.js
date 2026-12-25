const { after, before, test } = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const express = require("express");
const pool = require("../src/shared/db/db");
const cafeRepository = require("../src/modules/cafe/repositories/cafeRepository");
const cafeService = require("../src/modules/cafe/services/cafeService");
const cafeRoutes = require("../src/modules/cafe/routes/cafeRoutes");
const { NOW, KEY, compact, identity } = require("./staffQualificationSupport.cjs");

const adminToken = compact();

let server;
let baseUrl;
const originalQuery = pool.query;
let queryCount = 0;

before(async () => {
  pool.query = async (sql) => {
    queryCount += 1;
    const query = String(sql);
    if (query.includes("FROM cafe_categories") && query.includes("WHERE is_active = TRUE")) {
      return { rowCount: 1, rows: [{ id: "cat-1", name: "Smoothies", description: null, is_active: true, sort_order: 1, created_at: "2026-01-01", updated_at: "2026-01-01" }] };
    }
    if (query.includes("FROM cafe_items i") && query.includes("c.is_active = TRUE")) {
      return { rowCount: 1, rows: [{ id: "item-1", category_id: "cat-1", name: "Protein smoothie", description: "Banana and oats", selling_price: "650.00", image_url: "https://images.example.test/smoothie.webp", is_available: true, category_name: "Smoothies", category_description: null, category_sort_order: 1, created_at: "2026-01-01", updated_at: "2026-01-01" }] };
    }
    throw new Error(`Unexpected test query: ${query}`);
  };
  const app = express();
  app.locals.staffAuthorization = {
    signingKey: KEY,
    now: () => NOW,
    revocationRepository: { isRevoked: async () => false },
    identityRepository: { findEligibleStaff: async (userId) => identity(userId) },
  };
  app.use(express.json());
  app.use("/api/cafe", cafeRoutes);
  app.use((error, _req, res, _next) => res.status(error.statusCode || 500).json({ success: false, message: error.message }));
  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  pool.query = originalQuery;
  if (server) await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
});

test("public menu returns active categories and available, non-deleted items with imageUrl", async () => {
  const response = await fetch(`${baseUrl}/api/cafe/menu`);
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.success, true);
  assert.equal(body.data.categories[0].name, "Smoothies");
  assert.equal(body.data.items[0].sellingPrice, 650);
  assert.equal(body.data.items[0].imageUrl, "https://images.example.test/smoothie.webp");
  assert.equal(body.data.items[0].category, "Smoothies");
  assert.equal(body.data.items[0].categoryInfo.id, "cat-1");
});

test("public category listing returns active category data", async () => {
  const response = await fetch(`${baseUrl}/api/cafe/categories`);
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.data[0].id, "cat-1");
  assert.equal(body.data[0].isActive, true);
});

test("all Admin routes reject unauthenticated requests before validation or data queries", async () => {
  const protectedRequests = [
    ["GET", "/api/cafe/admin/categories"],
    ["GET", "/api/cafe/admin/items"],
    ["GET", "/api/cafe/admin/items/123e4567-e89b-42d3-a456-426614174000"],
    ["POST", "/api/cafe/admin/categories", {}],
    ["PATCH", "/api/cafe/admin/categories/123e4567-e89b-42d3-a456-426614174000", { isActive: false }],
    ["PATCH", "/api/cafe/admin/categories/123e4567-e89b-42d3-a456-426614174000/active", { isActive: false }],
    ["POST", "/api/cafe/admin/items", { name: "Tea", categoryId: "123e4567-e89b-42d3-a456-426614174000", sellingPrice: 10 }],
    ["PATCH", "/api/cafe/admin/items/123e4567-e89b-42d3-a456-426614174000", { description: "Changed" }],
    ["PATCH", "/api/cafe/admin/items/123e4567-e89b-42d3-a456-426614174000/availability", { isAvailable: false }],
    ["DELETE", "/api/cafe/admin/categories/123e4567-e89b-42d3-a456-426614174000"],
    ["DELETE", "/api/cafe/admin/items/123e4567-e89b-42d3-a456-426614174000"],
    ["GET", "/api/cafe/admin/promotions"],
    ["GET", "/api/cafe/admin/promotions/123e4567-e89b-42d3-a456-426614174000"],
    ["POST", "/api/cafe/admin/promotions", {}],
    ["PUT", "/api/cafe/admin/promotions/123e4567-e89b-42d3-a456-426614174000", {}],
    ["PATCH", "/api/cafe/admin/promotions/123e4567-e89b-42d3-a456-426614174000/active", { isActive: true }],
  ];
  const beforeRequests = queryCount;
  for (const [method, path, requestBody] of protectedRequests) {
    const response = await fetch(`${baseUrl}${path}`, {
      method,
      headers: requestBody ? { "content-type": "application/json" } : {},
      body: requestBody ? JSON.stringify(requestBody) : undefined,
    });
    const body = await response.json();
    assert.equal(response.status, 401, `${method} ${path}`);
    assert.equal(body.success, false);
    assert.equal(body.data.code, "STAFF_AUTH_REQUIRED");
    assert.equal(response.headers.get("www-authenticate"), "Bearer");
  }
  assert.equal(queryCount, beforeRequests, "unauthenticated Admin requests must not query Café data");
});

test("a valid Admin identity reaches the existing category and menu item handlers", async (t) => {
  const originals = {
    listCategories: cafeRepository.listCategories,
    listItems: cafeRepository.listItems,
  };
  t.after(() => Object.assign(cafeRepository, originals));
  let categoriesCalled = false;
  let itemsCalled = false;
  cafeRepository.listCategories = async () => {
    categoriesCalled = true;
    return [{ id: "cat-admin", name: "Bowls", description: null, is_active: true, sort_order: 2 }];
  };
  cafeRepository.listItems = async () => {
    itemsCalled = true;
    return [{ id: "item-admin", category_id: "cat-admin", category_name: "Bowls", name: "Oat bowl",
      description: null, selling_price: "500.00", image_url: null, is_available: true }];
  };

  const headers = { Authorization: `Bearer ${adminToken}` };
  const categoriesResponse = await fetch(`${baseUrl}/api/cafe/admin/categories`, { headers });
  const categoriesBody = await categoriesResponse.json();
  assert.equal(categoriesResponse.status, 200);
  assert.equal(categoriesBody.success, true);
  assert.equal(categoriesBody.data[0].id, "cat-admin");
  assert.equal(categoriesCalled, true);

  const itemsResponse = await fetch(`${baseUrl}/api/cafe/admin/items`, { headers });
  const itemsBody = await itemsResponse.json();
  assert.equal(itemsResponse.status, 200);
  assert.equal(itemsBody.success, true);
  assert.equal(itemsBody.data[0].id, "item-admin");
  assert.equal(itemsCalled, true);
});

test("authenticated Admin requests still pass through the existing validators", async () => {
  const emptyCategory = await fetch(`${baseUrl}/api/cafe/admin/categories`, {
    method: "POST", headers: { "content-type": "application/json", Authorization: `Bearer ${adminToken}` }, body: JSON.stringify({}),
  });
  assert.equal(emptyCategory.status, 400);

  const badCategory = await fetch(`${baseUrl}/api/cafe/admin/categories`, {
    method: "POST", headers: { "content-type": "application/json", Authorization: `Bearer ${adminToken}` }, body: JSON.stringify({ name: "   " }),
  });
  assert.equal(badCategory.status, 400);

  const emptyItem = await fetch(`${baseUrl}/api/cafe/admin/items`, {
    method: "POST", headers: { "content-type": "application/json", Authorization: `Bearer ${adminToken}` }, body: JSON.stringify({}),
  });
  assert.equal(emptyItem.status, 400);

  const badImage = await fetch(`${baseUrl}/api/cafe/admin/items`, {
    method: "POST", headers: { "content-type": "application/json", Authorization: `Bearer ${adminToken}` },
    body: JSON.stringify({ name: "Tea", categoryId: "123e4567-e89b-42d3-a456-426614174000", sellingPrice: 10, imageUrl: "http://insecure.example.test/tea.jpg" }),
  });
  assert.equal(badImage.status, 400);
});

test("item update preserves its image URL when the request omits imageUrl", async (t) => {
  const saved = {};
  const originals = {
    findItemById: cafeRepository.findItemById,
    findCategoryById: cafeRepository.findCategoryById,
    updateItem: cafeRepository.updateItem,
  };
  t.after(() => Object.assign(cafeRepository, originals));
  cafeRepository.findItemById = async () => ({ id: "item-1", category_id: "cat-1", category: "Smoothies", category_name: "Smoothies", name: "Protein smoothie", description: "Old description", selling_price: "650", image_url: "https://images.example.test/old.webp", is_available: true });
  cafeRepository.findCategoryById = async () => ({ id: "cat-1", name: "Smoothies", is_active: true });
  cafeRepository.updateItem = async (_id, values) => {
    Object.assign(saved, values);
    return { id: "item-1", category_id: values.categoryId, category_name: values.category, name: values.name, description: values.description, selling_price: values.sellingPrice, image_url: values.imageUrl, is_available: values.isAvailable };
  };
  await cafeService.updateItem("item-1", { description: "Updated description" });
  assert.equal(saved.imageUrl, "https://images.example.test/old.webp");
  assert.equal(saved.description, "Updated description");

  cafeRepository.findCategoryById = async (id, { activeOnly } = {}) => activeOnly
    ? null
    : ({ id, name: "Smoothies", is_active: false });
  await cafeService.updateItem("item-1", { description: "Still editable" });
  await assert.rejects(
    cafeService.updateItem("item-1", { categoryId: "cat-2" }),
    (error) => error.statusCode === 404
  );
});

test("category creation trims names, maps database fields, and reports case-insensitive duplicates", async (t) => {
  const originals = { createCategory: cafeRepository.createCategory };
  t.after(() => Object.assign(cafeRepository, originals));
  let received;
  cafeRepository.createCategory = async (values) => {
    received = values;
    return { category: { id: "cat-2", name: values.name, description: values.description, is_active: values.isActive, sort_order: values.sortOrder } };
  };
  const created = await cafeService.createCategory({ name: "  Bowls  ", description: null });
  assert.equal(received.name, "Bowls");
  assert.equal(created.isActive, true);
  assert.equal(created.sortOrder, 0);

  cafeRepository.createCategory = async () => ({ duplicate: true });
  await assert.rejects(cafeService.createCategory({ name: "bowls" }), (error) => error.statusCode === 409);
});

test("category update writes explicit false-to-true and sort order changes", async (t) => {
  const originalConnect = pool.connect;
  const calls = [];
  t.after(() => { pool.connect = originalConnect; });
  pool.connect = async () => ({
    query: async (sql, values = []) => {
      const query = String(sql);
      calls.push({ query, values });
      if (query.startsWith("SELECT id, name, description")) {
        return { rowCount: 1, rows: [{ id: "cat-1", name: "Smoothies", description: null, is_active: false, sort_order: 0 }] };
      }
      if (query.includes("LOWER(BTRIM(name))")) return { rowCount: 0, rows: [] };
      if (query.startsWith("UPDATE cafe_categories")) return { rowCount: 1, rows: [{ id: "cat-1", name: "Smoothies", description: null, is_active: true, sort_order: 4 }] };
      return { rowCount: 0, rows: [] };
    },
    release() {},
  });
  const result = await cafeRepository.updateCategory("cat-1", { name: "Smoothies", description: null, isActive: true, sortOrder: 4 });
  const updateCall = calls.find((call) => call.query.startsWith("UPDATE cafe_categories"));
  assert.equal(result.category.is_active, true);
  assert.equal(updateCall.values[3], true);
  assert.equal(updateCall.values[4], 4);
});

test("menu item creation, administrative listing, availability and soft removal map consistently", async (t) => {
  const originals = {
    findCategoryById: cafeRepository.findCategoryById,
    createItem: cafeRepository.createItem,
    listItems: cafeRepository.listItems,
    updateAvailability: cafeRepository.updateAvailability,
    softDeleteItem: cafeRepository.softDeleteItem,
  };
  t.after(() => Object.assign(cafeRepository, originals));
  const dbItem = {
    id: "item-2", category_id: "cat-1", category_name: "Smoothies", name: "Mango blend",
    description: null, selling_price: "725.50", image_url: "https://images.example.test/mango.webp",
    is_available: true, created_at: "2026-01-01", updated_at: "2026-01-01",
  };
  cafeRepository.findCategoryById = async () => ({ id: "cat-1", name: "Smoothies", is_active: true });
  cafeRepository.createItem = async (_values) => dbItem;
  cafeRepository.listItems = async () => [dbItem];
  cafeRepository.updateAvailability = async (_id, available) => ({ ...dbItem, is_available: available });
  cafeRepository.softDeleteItem = async (id) => ({ id });

  const created = await cafeService.createItem({ name: "Mango blend", categoryId: "cat-1", sellingPrice: "725.50", imageUrl: "https://images.example.test/mango.webp" });
  assert.equal(created.sellingPrice, 725.5);
  assert.equal(created.imageUrl, "https://images.example.test/mango.webp");
  assert.equal((await cafeService.getAdminItems()).length, 1);
  assert.equal((await cafeService.updateAvailability("item-2", false)).isAvailable, false);
  assert.deepEqual(await cafeService.deleteItem("item-2"), { id: "item-2", deleted: true });
});

test("category deletion refuses to remove a category referenced by menu items", async (t) => {
  const originalDelete = cafeRepository.deleteCategory;
  t.after(() => { cafeRepository.deleteCategory = originalDelete; });
  cafeRepository.deleteCategory = async () => ({ referenced: true });
  await assert.rejects(cafeService.deleteCategory("cat-1"), (error) => error.statusCode === 409);
});

test("category deletion checks historical order snapshots before issuing DELETE", async (t) => {
  const originalConnect = pool.connect;
  const statements = [];
  t.after(() => { pool.connect = originalConnect; });
  pool.connect = async () => ({
    async query(sql) {
      const statement = String(sql);
      statements.push(statement);
      if (statement.startsWith("SELECT id FROM cafe_categories")) {
        return { rowCount: 1, rows: [{ id: "cat-1" }] };
      }
      if (statement.startsWith("SELECT 1 FROM cafe_items")) return { rowCount: 0, rows: [] };
      if (statement.startsWith("SELECT 1 FROM public.order_items")) {
        return { rowCount: 1, rows: [{ one: 1 }] };
      }
      return { rowCount: 0, rows: [] };
    },
    release() {},
  });

  const result = await cafeRepository.deleteCategory("cat-1");
  assert.deepEqual(result, { referenced: true });
  assert.ok(statements.some((statement) => statement.startsWith("SELECT 1 FROM public.order_items")));
  assert.equal(statements.some((statement) => statement.startsWith("DELETE FROM cafe_categories")), false);
});
