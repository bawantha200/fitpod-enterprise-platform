import test from 'node:test';
import assert from 'node:assert/strict';
import { availableApprovalRequests, availableApprovalDecisions } from '../src/admin/features/administrator-accounts/approvalPolicy.js';

const capability = { approvals:true, reset:true };
const account = { id:'target',role:'SUPER_ADMIN',status:'ACTIVE',credentialUsable:true,eligibleApprovers:2,version:'version' };
const request = { targetId:'target',requesterId:'requester',state:'pending',operation:'reset',eligibleApprovers:2 };

test('protected action controls depend on identity, target state, available approvers and delivery', () => {
  assert.deepEqual(availableApprovalRequests(account,capability,'requester'),['demote','suspend','revoke-sessions','reset']);
  assert.deepEqual(availableApprovalRequests({ ...account,role:'SYSTEM_ADMIN' },capability,'requester'),['promote']);
  assert.deepEqual(availableApprovalRequests(account,capability,'target'),[]);
  assert.deepEqual(availableApprovalRequests({ ...account,eligibleApprovers:1 },capability,'requester'),[]);
  assert.deepEqual(availableApprovalRequests({ ...account,status:'SUSPENDED',credentialUsable:false,reset:{} },capability,'requester'),['reset']);
  assert.deepEqual(availableApprovalRequests(account,{ approvals:true },'requester'),['demote','suspend','revoke-sessions']);
});

test('only independent eligible actors see approval and only the requester sees cancellation', () => {
  assert.deepEqual(availableApprovalDecisions(request,capability,'independent'),['approve','reject']);
  assert.deepEqual(availableApprovalDecisions(request,capability,'requester'),['cancel']);
  assert.deepEqual(availableApprovalDecisions(request,capability,'target'),[]);
  assert.deepEqual(availableApprovalDecisions(request,{ approvals:true },'independent'),['reject']);
  assert.deepEqual(availableApprovalDecisions({ ...request,eligibleApprovers:1 },capability,'independent'),['reject']);
  assert.deepEqual(availableApprovalDecisions({ ...request,state:'expired' },capability,'independent'),[]);
});
