export const ADMIN_PASSWORD_MINIMUM = 8;

export const setupReasons = ['Staff onboarding', 'Operational coverage'];

export function validateAdministratorDraft(draft) {
  const name = draft.name.trim();
  const email = draft.email.trim().toLowerCase();
  const employeeCode = draft.employeeCode.trim().toUpperCase();
  if (name.length < 2 || name.length > 150 || /[\p{Cc}\p{Cf}]/u.test(name)) return 'Enter a valid name.';
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return 'Enter a valid email address.';
  if (!/^[A-Z0-9][A-Z0-9_-]{1,49}$/.test(employeeCode)) return 'Enter a valid employee code.';
  if (!setupReasons.includes(draft.reason)) return 'Select a reason.';
  return '';
}

export function validSetupPassword(password, confirmation) {
  return password === confirmation && [...password.trim()].length >= ADMIN_PASSWORD_MINIMUM
    && new TextEncoder().encode(password).length <= 72
    && !/[\p{Cc}\p{Cf}]/u.test(password) && !/^(.+?)\1+$/su.test(password);
}

export function readSetupFragment(location, history) {
  const code = location.hash.slice(1);
  if (location.hash) history.replaceState(history.state, '', location.pathname + location.search);
  return /^[A-Za-z0-9_-]{43}$/.test(code) ? code : '';
}
