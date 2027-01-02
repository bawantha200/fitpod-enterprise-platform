import { canOpenAdminPath } from '../../auth/adminPermissions.js';

export const canReadWallets = user => user?.role === 'SUPER_ADMIN' && canOpenAdminPath(user, '/admin/wallets');

const currency = new Intl.NumberFormat('en-LK', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export function money(value) {
  return typeof value === 'string' && /^\d{1,10}\.\d{2}$/.test(value)
    ? 'LKR ' + currency.format(Number(value)) : 'Unavailable';
}

export function walletApi(request) {
  async function get(path, params, signal) {
    const { data } = await request({ path: '/wallets' + path, params, signal });
    if (!data?.success || !data.data) throw new Error('Wallet unavailable');
    return data.data;
  }
  return {
    list: ({ search, cursor, status }, signal) => get('', { search, ...(cursor && { cursor }), ...(status && { status }) }, signal),
    async transition(id, body) {
      const { data } = await request({ path: '/wallets/' + encodeURIComponent(id) + '/status', method: 'PATCH', data: body });
      if (!data?.success || typeof data.data?.changed !== 'boolean') throw new Error('Unverified transition');
      return data.data.changed;
    },
    details: ({ id }, signal) => get('/' + encodeURIComponent(id), undefined, signal),
    history: ({ id, cursor }, signal) =>
      get('/' + encodeURIComponent(id) + '/transactions', cursor ? { cursor } : {}, signal),
  };
}
