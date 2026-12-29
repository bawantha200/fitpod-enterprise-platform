'use strict';

try {
  require('./protected-lan.cjs').loadLan();
} catch {
  // Never propagate a PowerShell exception or its captured output.
  console.error('Protected LAN credential check failed.');
  process.exit(1);
}
