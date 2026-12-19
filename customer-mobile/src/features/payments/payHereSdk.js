export const openPayHere = (order, unavailableMessage) => {
  // PayHere is a native module and is unavailable in Expo Go. Load it only
  // when a real payment is started so demo mode can still run there.
  const { NativeModules } = require('react-native');
  const PayHere = require('@payhere/payhere-mobilesdk-reactnative').default;

  if (!NativeModules.PayhereOfficial || typeof PayHere?.startPayment !== 'function') {
    throw new Error(
      unavailableMessage || 'PayHere is not available in this app build. Open the app in a PayHere-enabled development build, not Expo Go.'
    );
  }

  return new Promise((resolve) => {
    PayHere.startPayment(
      {
        sandbox: order.sandbox,
        merchant_id: order.merchantId,
        notify_url: order.notifyUrl,
        order_id: order.orderId,
        items: order.items,
        amount: order.amount,
        currency: order.currency,
        hash: order.hash,
        first_name: order.firstName,
        last_name: order.lastName,
        email: order.email,
        phone: order.phone,
        address: order.address,
        city: order.city,
        country: order.country,
      },
      (paymentId) => resolve({ type: 'completed', paymentId }),
      (errorData) => resolve({ type: 'error', errorData }),
      () => resolve({ type: 'dismissed' })
    );
  });
};
