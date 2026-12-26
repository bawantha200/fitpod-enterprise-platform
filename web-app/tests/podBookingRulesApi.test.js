import test from 'node:test';
import assert from 'node:assert/strict';
import { createPodBookingRulesApi } from '../src/admin/features/booking-rules/services/podBookingRulesApi.js';

const podA = '11111111-1111-4111-8111-111111111111';
const podB = '22222222-2222-4222-8222-222222222222';
const configuration = { timezone: 'Asia/Colombo', availabilityIntervalMinutes: 15, soloHoldMinutes: 5,
  groupSharedDeadlineMinutes: 10, paidCancellationWindowMinutes: 60, maxAdvanceBookingDays: 30,
  changeoverDurationMinutes: 15, durations: {}, hours: {}, cleaning: {}, exceptions: {} };

test('per-pod booking rules uses the authenticated Admin relative PATCH contract and returns committed data', async () => {
  const calls = [];
  const api = createPodBookingRulesApi(async options => {
    calls.push(options);
    return { status: 200, data: { success: true, data: { pod_id: podA, configuration, configuration_version: '2' } } };
  });
  const result = await api.update(podA, '1', configuration);
  assert.equal(result.configuration_version, '2');
  assert.deepEqual(calls, [{
    path: `/pod-booking-configurations/${podA}`, method: 'PATCH',
    data: { expected_version: '1', configuration }, signal: undefined,
  }]);
});

test('pod switching and retry remain independent requests', async () => {
  const calls = [];
  const api = createPodBookingRulesApi(async options => {
    calls.push(options);
    const podId = options.path.split('/').at(-1);
    return { status: 200, data: { success: true, data: { pod_id: podId, configuration, configuration_version: '1' } } };
  });
  assert.equal((await api.get(podA)).pod_id, podA);
  assert.equal((await api.get(podA)).pod_id, podA);
  assert.equal((await api.get(podB)).pod_id, podB);
  assert.deepEqual(calls.map(call => call.path), [
    `/pod-booking-configurations/${podA}`, `/pod-booking-configurations/${podA}`, `/pod-booking-configurations/${podB}`,
  ]);
});
