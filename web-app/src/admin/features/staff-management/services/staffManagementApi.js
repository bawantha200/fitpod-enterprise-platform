export function createStaffManagementApi(request) {
  return async (path, { method = 'GET', data, params, signal } = {}) => {
    try {
      const response = await request({ path, method, data, params, signal });
      if (response?.data?.data === undefined) throw new Error('Staff management is currently unavailable.');
      return response.data.data;
    } catch (error) {
      const message = {
        400: 'Check the account fields, role selections or approved grants.',
        401: 'Sign in again to continue.',
        403: 'Your Admin session cannot make this change, or the record is protected.',
        409: method === 'POST' && (path === '/staff' || path === '/roles' || path === '/administrator-accounts')
          ? 'The email, employee code or role code is already in use.'
          : 'The record changed or the requested transition conflicts with a protected rule. Reopen it before retrying.',
        429: 'Too many requests. Try again shortly.',
      }[error.status];
      throw new Error(message ?? 'Staff management is currently unavailable.', { cause: error });
    }
  };
}
