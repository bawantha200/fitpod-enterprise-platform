const simpleLan = process.env.EXPO_PUBLIC_FITPOD_PROFILE === 'lan';
const trace = stage => {
  if (simpleLan) console.info('PayHere checkout', stage);
};

export function requirePayHere() {
  const { NativeModules } = require('react-native');
  const PayHere = require('@payhere/payhere-mobilesdk-reactnative').default;
  if (typeof NativeModules?.PayhereOfficial?.startPayment !== 'function' || typeof PayHere?.startPayment !== 'function') {
    trace('MODULE_UNAVAILABLE');
    throw new Error('PayHere is unavailable in this app. Open the FitPod development build.');
  }
  return PayHere;
}

export const openPayHere = (order) => {
  if (simpleLan && order.sandbox !== true) {
    trace('SANDBOX_REQUIRED');
    throw new Error('Simple LAN accepts only PayHere sandbox orders.');
  }
  if (simpleLan) {
    const fields = ['merchantId', 'orderId', 'items', 'firstName', 'lastName', 'email',
      'phone', 'address', 'city', 'country'];
    if (fields.some(field => typeof order[field] !== 'string' || !order[field].trim()) ||
        !/^(?:0\d{9}|\+[1-9]\d{6,14})$/.test(order.phone) || !/^[^\s@]+@[^\s@]+$/.test(order.email) ||
        !/^https:\/\/[^/@\s]+\/api\/wallet\/payhere\/notify$/.test(order.notifyUrl) ||
        !/^[0-9A-F]{32}$/i.test(order.hash) || !/^\d+\.\d{2}$/.test(order.amount) ||
        Number(order.amount) <= 0 || order.currency !== 'LKR') {
      trace('INVALID_CHECKOUT');
      throw new Error('The sandbox checkout details are incomplete. Check your profile and payment setup.');
    }
  }
  const PayHere = requirePayHere();

  return new Promise((resolve) => {
    const finish = type => {
      trace(type);
      resolve({ type });
    };
    trace('SDK_START');
    try {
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
        () => finish('completed'),
        () => finish('error'),
        () => finish('dismissed')
      );
    } catch {
      trace('SDK_START_FAILED');
      resolve({ type: 'error' });
    }
  });
};
