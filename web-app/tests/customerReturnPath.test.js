import assert from 'node:assert/strict';
import test from 'node:test';
import { customerLoginPath, requestedCustomerReturnPath, safeCustomerReturnPath } from '../src/customer/auth/returnPath.js';

globalThis.window = { location: { origin: 'https://fitpod.example.invalid' } };

test('customer booking intent survives Login, Registration and Google return-path parsing', () => {
  const path = '/customer/booking/new?date=2027-01-10#time';
  const login = customerLoginPath(path);
  assert.equal(requestedCustomerReturnPath(login.slice('/login'.length)), path);
  assert.equal(requestedCustomerReturnPath(''), '/customer/home');
});

test('customer return paths reject unsupported routes and cross-origin destinations', () => {
  for (const path of ['/login', '/register', '/admin/dashboard', '/staff/profile', '//example.invalid',
    'https://example.invalid/wallet', '/\\example.invalid', '/%2fexample.invalid', '/wallet/../admin']) {
    assert.equal(safeCustomerReturnPath(path), '/customer/home', path);
  }
});

test('customer return paths keep existing booking details, wallet, invitations and Café destinations', () => {
  for (const path of ['/customer/bookings/test/payment', '/customer/invitations/test', '/wallet/history?view=topups',
    '/cafe-order/orders/test', '/profile', '/friends', '/contact']) {
    assert.equal(safeCustomerReturnPath(path), path);
  }
});
