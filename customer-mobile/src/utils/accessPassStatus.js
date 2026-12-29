export function getAccessPassStatus(booking, now = Date.parse(booking?.server_now) || Date.now()) {
  const passcodeStatus = String(booking?.access_passcode_status || '').toUpperCase();
  const passcodeExpiry = booking?.passcode_valid_until
    ? new Date(booking.passcode_valid_until).getTime()
    : null;
  const paymentComplete = booking?.payment_status === 'COMPLETED'
    && !['CANCELLED', 'EXPIRED'].includes(booking?.status);
  const passExpired = paymentComplete && (
    passcodeStatus === 'EXPIRED'
    || (passcodeExpiry !== null && !Number.isNaN(passcodeExpiry) && passcodeExpiry <= now)
  );
  const passIsActive = paymentComplete
    && booking?.status === 'CONFIRMED'
    && now >= Date.parse(booking.passcode_valid_from) && now < passcodeExpiry
    && !passExpired
    && passcodeStatus === 'ACTIVE'
    && Boolean(booking?.access_passcode);
  const accessPassStatus = passExpired
    ? 'EXPIRED'
    : passIsActive
      ? 'ACTIVE'
      : 'UNAVAILABLE';
  return accessPassStatus;
}
