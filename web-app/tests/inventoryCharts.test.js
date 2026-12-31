import test from 'node:test';
import { reportCSV } from '../src/staff/features/inventory-management/models/inventoryHelpers.js';
import assert from 'node:assert/strict';
import { activityCharts, reportCharts } from '../src/staff/features/inventory-management/models/reportCharts.js';

test('CSV exports selected columns, escapes quotes and protects against formulas', () => {
  const columns = [{key:'item',header:'Item'}, {key:'qty',header:'Qty'}];
  assert.equal(reportCSV(columns, [{item:'Café, "large"', qty:-2, hidden:42}, {item:' =1+2'}]),
    '"Item","Qty"\r\n"Café, ""large""","-2"\r\n"\' =1+2",""');
});

const materials = [8, 2, 0, 0].map((stock, id) => ({ id: String(id), stock, minStock: 2, active: id !== 3 }));
const order = { type:'order', ref:'A', qty:-10, note:'3 × Latte', date:'2026-12-20', materialId:'0' };
const movements = [order, { ...order, materialId:'1' }, { ...order, note:'2 × Shake' },
  { ...order, ref:'B', date:'2026-12-21' }, { ...order, type:'wastage' }, { ...order, note:'unknown' }];

test('stock includes active materials and servings count once per order item', () => {
  const charts = reportCharts(materials, movements, '', '', '2026-12-21');
  assert.deepEqual(charts.stock, { ok:1, low:1, out:1 });
  assert.equal(charts.servings, 8);
  assert.deepEqual(charts.ranked, [{label:'Latte',value:6},{label:'Shake',value:2}]);
  assert.deepEqual(charts.trend.map(day => day.value), [5,3]);
});

test('ingredient filters apply before grouping and date limits are inclusive', () => {
  const charts = reportCharts(materials, movements, '1', '2026-12-20', '2026-12-20');
  assert.deepEqual(charts.stock, { ok:0, low:1, out:0 });
  assert.equal(charts.servings, 3);
  assert.equal(reportCharts(materials, movements, '', '2026-12-22', '2026-12-23').servings, 0);
});

test('activity charts use spend, losses and movement counts on sorted dates', () => {
  const rows = [{date:'2026-12-20',supplier:'A',total:10,cost:3,material:'Milk',reason:'Expired',type:'order'},
    {date:'2026-12-19',supplier:'A',total:20,cost:2,material:'Milk',reason:'Spill',type:'order'}];
  const purchases = activityCharts('purchases', rows);
  assert.deepEqual(purchases[0].items, [{label:'A',value:30}]);
  assert.deepEqual(purchases[1].items.map(i => i.value), [20,10]);
  const waste = activityCharts('wastage', rows);
  assert.equal(waste[0].items[0].value, 5);
  assert.equal(waste[1].items.length, 2);
  assert.deepEqual(waste[2].items.map(i => i.value), [2,3]);
  assert.equal(activityCharts('movements', rows)[0].items[0].value, 2);
  assert.deepEqual(activityCharts('stock', rows), []);
  assert.deepEqual(activityCharts('purchases', []), []);
});

test('quantity comparisons separate units and show the shortfall to minimum', () => {
  const rows = [{name:'Milk',unit:'ml',qty:9,stock:2,minStock:10},{name:'Tea',unit:'g',qty:4,stock:3,minStock:3}];
  assert.deepEqual(activityCharts('consumption', rows).map(c => c.items[0].value), [9,4]);
  assert.deepEqual(activityCharts('low', rows).map(c => c.items[0].value), [8,0]);
});
