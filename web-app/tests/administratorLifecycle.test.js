import test from 'node:test';
import assert from 'node:assert/strict';
import { availableLifecycleActions } from '../src/admin/features/administrator-accounts/lifecyclePolicy.js';

const account = { id:'target', role:'SYSTEM_ADMIN', status:'ACTIVE', version:'current', credentialUsable:true };
const enabled = { lifecycle:true, reset:true };

test('lifecycle controls follow target role, identity and enabled capabilities', () => {
  assert.deepEqual(availableLifecycleActions(account,enabled,'operator'),['profile','reset','suspend','revoke-sessions']);
  assert.deepEqual(availableLifecycleActions(account,{lifecycle:true,reset:false},'operator'),['profile','suspend','revoke-sessions']);
  assert.deepEqual(availableLifecycleActions(account,enabled,'target'),[]);
  assert.deepEqual(availableLifecycleActions({ ...account,role:'SUPER_ADMIN' },enabled,'operator'),[]);
  assert.deepEqual(availableLifecycleActions({ ...account,status:'DEACTIVATED' },enabled,'operator'),[]);
  assert.deepEqual(availableLifecycleActions(account,null,'operator'),[]);
});

test('pending setup and credential lock do not expose activation or session controls', () => {
  const suspended = { ...account,status:'SUSPENDED' };
  assert.deepEqual(availableLifecycleActions(suspended,enabled,'operator'),['profile','reset','reactivate']);
  assert.deepEqual(availableLifecycleActions({ ...suspended,setup:{status:'PENDING'},credentialUsable:false },enabled,'operator'),['profile']);
  assert.deepEqual(availableLifecycleActions({ ...suspended,reset:{status:'EXPIRED'},credentialUsable:false },enabled,'operator'),['profile','reset']);
});
