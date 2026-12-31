import { hasAdminPermission } from '../../../auth/adminPermissions.js';

const resources = [
  { key: 'pods', workspace: 'gym', permission: 'pods.monitor', title: 'Pod status', fields: { id: 'Pod ID', status: 'Status' } },
  { key: 'bookings', workspace: 'gym', permission: 'bookings.monitor', title: 'Current and upcoming bookings',
    fields: { pod_id: 'Pod ID', status: 'Status', start_time: 'Starts', end_time: 'Ends' } },
  { key: 'booking-configuration', workspace: 'gym', permission: 'booking_config.monitor', title: 'Booking configuration',
    fields: { timezone: 'Timezone', availability_interval_minutes: 'Availability interval (min)', changeover_duration_minutes: 'Changeover (min)' } },
  { key: 'orders', workspace: 'cafe', permission: 'cafe_orders.monitor', title: 'Orders by status (last 24 hours)',
    fields: { status: 'Status', count: 'Orders' } },
  { key: 'inventory', workspace: 'cafe', permission: 'inventory.monitor', title: 'Inventory stock',
    fields: { id: 'Item ID', current_quantity: 'Current quantity', minimum_quantity: 'Minimum quantity' } },
  { key: 'health', permission: 'system.health', title: 'Service health', fields: { api: 'API responding', database: 'Database responding' } },
  { key: 'events', permission: 'system.events', title: 'Session revocations (last 24 hours)', fields: { event: 'Reason', count: 'Events' } },
  { key: 'settings', permission: 'system.settings', title: 'Service settings', fields: { chatbot_enabled: 'Chatbot enabled', support_configured: 'Support configured' } },
  { key: 'integrations', permission: 'system.integrations', title: 'Database schema availability',
    fields: { cafe_schema: 'Cafe orders', inventory_schema: 'Inventory', chatbot_schema: 'Chatbot' } },
];

export function monitoringResources(user, workspace) {
  if (!hasAdminPermission(user, 'portal.access')) return [];
  return resources.filter(resource => (!resource.workspace || resource.workspace === workspace)
    && hasAdminPermission(user, resource.permission));
}

export async function readMonitoringResource(request, user, workspace, key, signal) {
  const resource = monitoringResources(user, workspace).find(item => item.key === key);
  if (!resource) throw new Error('Monitoring access denied');
  const { data } = await request({ path: '/monitoring/' + resource.key, signal });
  if (data?.success !== true || !Array.isArray(data.data)) throw new Error('Monitoring unavailable');
  return data.data;
}

export async function changePodMaintenance(request, user, pod, signal) {
  if (!['portal.access', 'pods.monitor', 'pods.maintenance'].every(permission => hasAdminPermission(user, permission))
    || !/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(pod.id)
    || !['AVAILABLE', 'MAINTENANCE'].includes(pod.status)) throw new Error('Maintenance access denied');
  const { data } = await request({
    path: '/pods/' + pod.id + '/maintenance', method: 'POST', signal,
    data: { maintenance: pod.status === 'AVAILABLE' },
  });
  if (data?.success !== true) throw new Error('Maintenance unavailable');
}
