import test from 'node:test';
import assert from 'node:assert/strict';
import { readSetupFragment, validSetupPassword, validateAdministratorDraft } from '../src/admin/features/administrator-accounts/setupPolicy.js';

test('Administrator setup review validates account fields and restricts reason', () => {
  const draft = { name:'Admin Fixture',email:'setup@example.invalid', employeeCode:'SYS-01', reason:'Staff onboarding' };
  assert.equal(validateAdministratorDraft(draft),'');
  for (const change of [{email:'not-an-address'},{employeeCode:'a b'},{name:'x'},{reason:'other'}]) {
    assert.ok(validateAdministratorDraft({ ...draft,...change }));
  }
});

test('Administrator setup removes credentials from the location and follows the existing password rules', () => {
  const fixtureCode = 'a'.repeat(43);
  const location = { pathname:'/admin/setup',search:'',hash:'#'+fixtureCode };
  const replacements = [];
  const history = { state:{},replaceState:(_state,_title,url) => replacements.push(url) };
  assert.equal(readSetupFragment(location,history),fixtureCode);
  assert.equal(readSetupFragment({ ...location,hash:'#invalid' },history),'');
  assert.deepEqual(replacements,['/admin/setup','/admin/setup']);
  const password = 'Fixture test password!';
  assert.equal(validSetupPassword(password,password),true);
  assert.equal(validSetupPassword(password,'different fixture password'),false);
  assert.equal(validSetupPassword('a'.repeat(16),'a'.repeat(16)),false);
  assert.equal(validSetupPassword('a'.repeat(73),'a'.repeat(73)),false);
});
