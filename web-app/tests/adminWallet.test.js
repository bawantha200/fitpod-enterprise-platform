import test from 'node:test';
import assert from 'node:assert/strict';
import { canReadWallets, money, walletApi } from '../src/admin/features/wallet-management/walletApi.js';
import { mockCustomers } from '../src/admin/features/user-management/models/userManagementModel.js';

test('Wallet directory and Users link need effective super admin read access', () => {
  const permissions = ['admin.portal.access', 'admin.portal.full_access', 'admin.wallets.read'];
  assert.equal(canReadWallets({ role: 'SUPER_ADMIN', permissions }), true);
  for (const role of ['ADMIN','SYSTEM_ADMIN','CUSTOMER']) assert.equal(canReadWallets({ role, permissions }), false);
  assert.equal(canReadWallets({ role:'SUPER_ADMIN', permissions:permissions.slice(0,2) }), false);
  assert.ok(mockCustomers.every(customer => !('wallet' in customer)));
});

test('missing and malformed balances cannot become zero', () => {
  for (const value of [null, undefined, '', 'invalid', '-1.00']) assert.equal(money(value),'Unavailable');
  assert.equal(money('0.00'),'LKR 0.00');
  assert.equal(money('1234.56'),'LKR 1,234.56');
});

test('session transport scopes history to selected wallet and keeps search separate', async () => {
  const calls = [];
  const api = walletApi(async options => {
    calls.push(options);
    return { data: { success:true, data:{ items:[] } } };
  });
  await api.list({ search:'a&b', cursor:'next' });
  await api.details({ id:'a/b' });
  await api.history({ id:'a/b', cursor:'entry' });
  assert.deepEqual(calls.map(x => x.path), ['/wallets','/wallets/a%2Fb','/wallets/a%2Fb/transactions']);
  assert.deepEqual(calls[0].params,{search:'a&b',cursor:'next'});
  assert.deepEqual(calls[2].params,{cursor:'entry'});
  await assert.rejects(walletApi(async () => ({data:{success:false}})).list({}));
});
