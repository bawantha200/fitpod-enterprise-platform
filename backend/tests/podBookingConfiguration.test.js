'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { createPodBookingConfigurationService, validateConfiguration } = require('../src/modules/booking/services/podBookingConfigurationService');
const { createAdminPodService } = require('../src/modules/booking/services/adminPodService');
const { schedule } = require('../src/modules/booking/repositories/bookingSchedule');
const { getAvailabilitySnapshotResult } = require('../src/modules/booking/services/bookingService');

const podA = '11111111-1111-4111-8111-111111111111';
const podB = '22222222-2222-4222-8222-222222222222';
const base = {
  timezone: 'Asia/Colombo', availabilityIntervalMinutes: 15, soloHoldMinutes: 5,
  groupSharedDeadlineMinutes: 10, paidCancellationWindowMinutes: 60,
  maxAdvanceBookingDays: 30, changeoverDurationMinutes: 15,
  durations: { d: { minutes: 60, active: true, order: 0 } },
  hours: { 0: [['04:00', '23:00']], 1: [['04:00', '23:00']], 2: [['04:00', '23:00']], 3: [['04:00', '23:00']], 4: [['04:00', '23:00']], 5: [['04:00', '23:00']], 6: [['04:00', '23:00']] },
  cleaning: {}, exceptions: {},
};

test('pod configuration validation accepts migrated midnight windows and rejects invalid durations', () => {
  assert.equal(validateConfiguration(structuredClone(base)).timezone, 'Asia/Colombo');
  const migrated = structuredClone(base);
  migrated.cleaning = { 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa': { weekday: 0, period: ['23:30', '24:00'], active: true } };
  migrated.exceptions = {
    '2030-05-13': { period: ['23:30', '24:00'], reason: 'Maintenance' },
    '2030-05-14': { period: null, reason: 'Full closure' },
  };
  assert.equal(validateConfiguration(migrated).cleaning['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'].period[1], '24:00');
  assert.throws(() => validateConfiguration({ ...migrated, hours: { 0: null } }), { field: 'hours.0' });
  assert.throws(() => validateConfiguration({ ...migrated, cleaning: { invalid: null } }), { field: 'cleaning' });
  assert.throws(() => validateConfiguration({ ...migrated, exceptions: { '2030-05-14': null } }), { field: 'exceptions' });
  assert.throws(() => validateConfiguration({ ...structuredClone(base), durations: { d: { minutes: 45, active: true, order: 0 }, x: { minutes: 45, active: true, order: 1 } } }), { code: 'INVALID_POD_CONFIGURATION' });
});

test('legacy pod PATCH protects the booking date and allows a closure on a different date', async () => {
  let writes = 0;
  const service = createPodBookingConfigurationService({
    executor: {},
    repository: { async getPodMutationEvidence() {
      return { has_active_bookings:true, active_booking_intervals:[{
        start_time:'2030-05-13T04:30:00Z', end_time:'2030-05-13T05:30:00Z', occupied_until:'2030-05-13T05:45:00Z',
      }] };
    } },
    configurationRepository: {
      async getPodConfiguration() { return { configuration:base, configuration_version:'1' }; },
      async savePodConfiguration() { writes++; },
    },
  });
  const submit = date => service.update(podA,{ expected_version:'1', configuration:{
    ...structuredClone(base), exceptions:{[date]:{ period:null, reason:'Maintenance' }},
  } });
  await assert.rejects(submit('2030-05-13'),{code:'BOOKING_CONFLICT'});
  await submit('2030-05-20');
  assert.equal(writes,1);
});

test('PATCH accepts string and safe numeric bigint versions but rejects unsafe or malformed versions', async () => {
  const writes = [];
  const configurationRepository = {
    async getPodConfiguration() { return { configuration: base, configuration_version: '9007199254740993' }; },
    async savePodConfiguration(_executor, _podId, _configuration, expectedVersion) { writes.push(expectedVersion); return { configuration: base, configuration_version: expectedVersion }; },
  };
  const service = createPodBookingConfigurationService({ executor: {}, configurationRepository, repository: { async getPodMutationEvidence() { return { has_active_bookings: false }; } } });
  await service.update(podA, { expected_version: '9007199254740993', configuration: structuredClone(base) });
  await service.update(podA, { expected_version: 1, configuration: structuredClone(base) });
  assert.deepEqual(writes, ['9007199254740993', '1']);
  for (const value of ['-1', '1.0', '01', '9007199254740994x', 1.5, Number.MAX_SAFE_INTEGER + 1]) {
    await assert.rejects(service.update(podA, { expected_version: value, configuration: structuredClone(base) }), error =>
      error.code === 'INVALID_POD_CONFIGURATION' && error.field === 'expected_version');
  }
});

test('pod configuration service keeps pod A and pod B independent', async () => {
  const rows = new Map([[podA, { pod_id: podA, configuration: { ...structuredClone(base), maxAdvanceBookingDays: 7 }, configuration_version: '1' }],
    [podB, { pod_id: podB, configuration: { ...structuredClone(base), maxAdvanceBookingDays: 30 }, configuration_version: '1' }]]);
  const configurationRepository = {
    async getPodConfiguration(_executor, id) { return rows.get(id) || null; },
    async savePodConfiguration(_executor, id, configuration) {
      const next = { pod_id: id, configuration, configuration_version: '2' };
      rows.set(id, next);
      return next;
    },
  };
  const service = createPodBookingConfigurationService({ executor: {}, repository: { async getPodMutationEvidence() { return { has_active_bookings: false, has_issued_booking_snapshots: false }; } }, configurationRepository });
  assert.equal((await service.get(podA)).configuration.maxAdvanceBookingDays, 7);
  await service.update(podA, { expected_version: '1', configuration: { ...structuredClone(base), maxAdvanceBookingDays: 14 } });
  assert.equal((await service.get(podA)).configuration.maxAdvanceBookingDays, 14);
  assert.equal((await service.get(podB)).configuration.maxAdvanceBookingDays, 30);
});

test('pod configuration updates are blocked when issued snapshots or active bookings exist', async () => {
  const service = createPodBookingConfigurationService({ executor: {}, repository: { async getPodMutationEvidence() { return { has_active_bookings: true, has_issued_booking_snapshots: true }; } }, configurationRepository: { async getPodConfiguration() { return { configuration: base, configuration_version: '1' }; }, async savePodConfiguration() { throw new Error('must not write'); } } });
  const changed = structuredClone(base); changed.hours[1] = [['06:00', '22:00']];
  await assert.rejects(service.update(podA, { expected_version: '1', configuration: changed }), { code: 'BOOKING_CONFLICT', statusCode: 409 });
});

test('snapshot-safe scalar policy changes remain allowed with active bookings', async () => {
  let writes = 0;
  const service = createPodBookingConfigurationService({ executor: {}, repository: { async getPodMutationEvidence() { return { has_active_bookings: true, has_issued_booking_snapshots: true }; } }, configurationRepository: { async getPodConfiguration() { return { configuration: base, configuration_version: '1' }; }, async savePodConfiguration() { writes += 1; return { configuration: base, configuration_version: '2' }; } } });
  await service.update(podA, { expected_version: '1', configuration: { ...structuredClone(base), maxAdvanceBookingDays: 14 } });
  assert.equal(writes, 1);
});

test('compatible schedule changes remain allowed when active bookings stay inside the new windows', async () => {
  let writes = 0;
  const service = createPodBookingConfigurationService({
    executor: {},
    repository: { async getPodMutationEvidence() {
      return { has_active_bookings: true, active_booking_intervals: [{
        start_time: '2030-05-13T05:00:00.000Z', end_time: '2030-05-13T06:00:00.000Z', occupied_until: '2030-05-13T06:15:00.000Z',
      }] };
    } },
    configurationRepository: {
      async getPodConfiguration() { return { configuration: base, configuration_version: '1' }; },
      async savePodConfiguration() { writes += 1; return { configuration: base, configuration_version: '2' }; },
    },
  });
  const changed = structuredClone(base); changed.hours[1] = [['04:00', '12:00']];
  await service.update(podA, { expected_version: '1', configuration: changed });
  assert.equal(writes, 1);
});

test('maintenance transitions are explicit and isolated to one pod', async () => {
  const rows = new Map([[podA, { id: podA, status: 'AVAILABLE', capacity: 1, equipment: [] }], [podB, { id: podB, status: 'AVAILABLE', capacity: 1, equipment: [] }]]);
  const repository = {
    async getPodById(id) { return rows.get(id); },
    async getPodMutationEvidence() { return { has_active_bookings: false }; },
    async setOperationalMaintenance(id, maintenance) { const pod = { ...rows.get(id), status: maintenance ? 'MAINTENANCE' : 'AVAILABLE' }; rows.set(id, pod); return pod; },
  };
  const service = createAdminPodService(repository);
  await service.setMaintenance(podA, true);
  assert.equal((await service.getPod(podA)).status, 'MAINTENANCE');
  assert.equal((await service.getPod(podB)).status, 'AVAILABLE');
  await service.setMaintenance(podA, false);
  assert.equal((await service.getPod(podA)).status, 'AVAILABLE');
});

test('migrated per-pod JSON projects independently into customer availability slots and pricing', async () => {
  const pods = [podA, podB];
  const durationIds = ['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2'];
  const configuration = {
    timezone: 'Asia/Colombo', availabilityIntervalMinutes: 15, soloHoldMinutes: 5,
    groupSharedDeadlineMinutes: 10, paidCancellationWindowMinutes: 60,
    maxAdvanceBookingDays: 30, changeoverDurationMinutes: 15,
    hours: Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map(day => [String(day), [['04:00', '23:30']]])),
    durations: Object.fromEntries([60, 90, 120, 150, 180].map((minutes, index) => [durationIds[index] || `bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb${index}`, { minutes, active: true, order: index }])),
    cleaning: {
      'cccccccc-cccc-4ccc-8ccc-cccccccccccc': { weekday: 0, period: ['12:30', '13:00'], active: true },
      'dddddddd-dddd-4ddd-8ddd-dddddddddddd': { weekday: 0, period: ['23:30', '24:00'], active: true },
    },
    exceptions: {},
  };
  const executor = { query: async () => ({ rows: [{ configuration, configuration_version: '1' }] }) };
  for (const podId of pods) {
    const projected = await schedule(executor, '2030-05-13', true, podId);
    assert.deepEqual(projected.operatingHours, [{ open_time: '04:00', close_time: '23:30' }]);
    assert.equal(projected.durations.length, 5);
    const result = getAvailabilitySnapshotResult({
      date: '2030-05-13', podId, durationId: durationIds[0], now: new Date('2030-05-12T00:00:00.000Z'),
      snapshot: {
        ...projected,
        pod: { id: podId, status: 'AVAILABLE' },
        pricingRules: [{ id: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', rule_name: 'Pod default', price_per_hour: '2000.00', is_default: true, is_active: true, applicable_days: [0, 1, 2, 3, 4, 5, 6], start_time: null, end_time: null }],
        bookings: [],
      },
    });
    assert.ok(result.slots.length > 0);
    assert.equal(result.slots[0].currency, 'LKR');
    assert.equal(result.slots[0].price, 2000);
  }
});

test('customer options forwards the selected pod to the canonical duration resolver', async () => {
  const calls = [];
  const repository = { async getDatedDurations(...args) { calls.push(args); return { decision: { at: '2030-05-12T00:00:00.000000Z', version: '1' }, rules: { maxAdvanceBookingDays: 30 }, settings: { server_now: '2030-05-12T00:00:00.000Z', availability_interval_minutes: 15 }, durations: [{ id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', duration_minutes: 60, display_label: '60 minutes', sort_order: 0 }] }; } };
  const { getCustomerOptions } = require('../src/modules/booking/services/bookingService');
  const result = await getCustomerOptions({ date: '2030-05-13', podId: podA, repository });
  assert.equal(result.data[0].durationMinutes, 60);
  assert.equal(calls[0][0], '2030-05-13');
  assert.equal(calls[0][2], true);
  assert.equal(calls[0][3], podA);
});

test('effective pod schedule uses common global policies and selected pod operational settings', async () => {
  const globalConfiguration = { ...structuredClone(base), durations: { global: { minutes: 90, active: true, order: 0 } }, availabilityIntervalMinutes: 30 };
  const podConfiguration = { ...structuredClone(base), durations: { stale: { minutes: 60, active: true, order: 0 } }, hours: { ...base.hours, 1: [['08:00', '12:00']] } };
  const executor = { query: async sql => {
    if (sql.includes('pod_booking_configurations')) return { rows: [{ configuration: podConfiguration, configuration_version: '4' }] };
    if (sql.includes('fitpod_build_pod_booking_configuration')) return { rows: [{ configuration: globalConfiguration }] };
    if (sql.includes('configuration_version')) return { rows: [{ version: '9' }] };
    return { rows: [] };
  } };
  const projected = await schedule(executor, '2030-05-13', true, podA);
  assert.equal(projected.settings.availability_interval_minutes, 30);
  assert.deepEqual(projected.durations.map(item => item.duration_minutes), [90]);
  assert.deepEqual(projected.operatingHours, [{ open_time: '08:00', close_time: '12:00' }]);
  assert.equal(projected.decision.version, '9:4');
});
