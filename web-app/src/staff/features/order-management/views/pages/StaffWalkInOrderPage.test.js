import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const pagePath = fileURLToPath(new URL('./StaffWalkInOrderPage.jsx', import.meta.url));
const viewModelPath = fileURLToPath(new URL('../../viewmodels/useWalkInOrderViewModel.js', import.meta.url));
const dialogPath = fileURLToPath(new URL('../components/ReviewWalkInOrderDialog.jsx', import.meta.url));
const adapterPath = fileURLToPath(new URL('../../services/cafeStaffOrderApi.js', import.meta.url));

test('Staff POS wires the controlled promotion field through view-model state to the walk-in API', async () => {
  const [page, viewModel, dialog, adapter] = await Promise.all([
    readFile(pagePath, 'utf8'),
    readFile(viewModelPath, 'utf8'),
    readFile(dialogPath, 'utf8'),
    readFile(adapterPath, 'utf8'),
  ]);

  assert.match(page, /<ReviewWalkInOrderDialog[\s\S]*?promoCode=\{vm\.promoCode\}[\s\S]*?onPromoCodeChange=\{vm\.setPromoCode\}/);
  assert.match(dialog, /value=\{promoCode\}[\s\S]*?onChange=\{\(event\) => onPromoCodeChange\?\.\(event\.target\.value\)\}/);
  assert.match(viewModel, /const \[promoCode, setPromoCode\] = useState\(''\)/);
  assert.match(viewModel, /setPromoCode: updatePromoCode/);
  assert.match(viewModel, /promoCode: promoCode\.trim\(\)/);
  assert.match(adapter, /createWalkInOrder:\s*sharedApi\.createWalkInOrder/);
});
