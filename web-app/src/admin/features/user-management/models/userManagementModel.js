export const methods = {
  google: 'Google',
  password: 'Email/password',
  both: 'Google + email/password',
  unknown: 'Unknown',
};
export const statuses = { ACTIVE: 'Active', SUSPENDED: 'Suspended', DEACTIVATED: 'Deactivated' };
export const actions = { ACTIVE: 'Activate', SUSPENDED: 'Suspend', DEACTIVATED: 'Deactivate', RESET_PASSWORD: 'Reset password' };
export const initial = {
  search: '',
  status: '',
  type: '',
  method: '',
  sort: 'registered',
  direction: 'desc',
  page: 1,
  limit: 10,
};
export const verification = (value) =>
  ({ verified: 'Verified', unverified: 'Unverified' })[value?.toLowerCase()] ?? 'Unknown';
export const date = (value) =>
  value ? new Date(value).toLocaleDateString('en-GB', { timeZone: 'Asia/Colombo' }) : 'Unavailable';
export async function customers(session, path, options = {}) {
  try {
    const { data } = await session.request({ path: '/users' + path, ...options });
    if (data?.success !== true || !data.data) throw new Error();
    return data.data;
  } catch (error) {
    throw new Error(
      {
        400: 'Check the request and try again.',
        401: 'Log in again to continue.',
        403: 'You do not have access to this operation.',
        404: 'Customer or service unavailable.',
        409: 'The account changed. Close and reopen the details.',
        429: 'Too many requests. Try again shortly.',
      }[error.status] ?? 'Unable to complete the request. Please try again.',
      { cause: error },
    );
  }
}
