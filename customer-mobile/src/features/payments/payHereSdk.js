const { diagnosticPrefix, isPayHereStage, sdkErrorStage } = require('./payHereDiagnosticStages.cjs');

const simpleLan = process.env.EXPO_PUBLIC_FITPOD_PROFILE === 'lan';
const metroUrl = process.env.EXPO_PUBLIC_FITPOD_LAN_METRO_URL;
const metroHost = /^http:\/\/([\d.]+):8098$/.exec(metroUrl)?.[1];
const diagnosticsEnabled = simpleLan && typeof __DEV__ !== 'undefined' && __DEV__;
const reportToMetro = diagnosticsEnabled &&
  metroHost && require('../../config/apiUrl.cjs').isPrivateIPv4(metroHost) && require('react-native').Platform?.OS === 'android';
const trace = stage => {
  if (!diagnosticsEnabled || !isPayHereStage(stage)) return;
  console.info('PayHere checkout', stage);
  if (reportToMetro) {
    void fetch(`${metroUrl}${diagnosticPrefix}${stage}`, {
      method: 'POST', credentials: 'omit', redirect: 'error',
    }).catch(() => {});
  }
};
if (reportToMetro) trace('SDK_WRAPPER_READY');

export function requirePayHere() {
  const { NativeModules } = require('react-native');
  if (typeof NativeModules?.PayhereOfficial?.startPayment !== 'function') {
    trace('MODULE_UNAVAILABLE');
    throw new Error('PayHere is unavailable in this app. Open the FitPod development build.');
  }
  const PayHere = require('@payhere/payhere-mobilesdk-reactnative').default;
  if (typeof PayHere?.startPayment !== 'function') {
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
        typeof order.amount !== 'string' || !/^\d+\.\d{2}$/.test(order.amount) ||
        Number(order.amount) <= 0 || order.currency !== 'LKR') {
      trace('INVALID_CHECKOUT');
      throw new Error('The sandbox checkout details are incomplete. Check your profile and payment setup.');
    }
  }
  const PayHere = requirePayHere();

  return new Promise((resolve) => {
    let finished = false;
    const finish = (type, stage = type) => {
      if (finished) return;
      finished = true;
      trace(stage);
      resolve(diagnosticsEnabled && type !== 'completed' ? { type, diagnostic: stage } : { type });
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
          ...(!simpleLan && { hash: order.hash }),
          first_name: order.firstName,
          last_name: order.lastName,
          email: order.email,
          phone: order.phone,
          address: order.address,
          city: order.city,
          country: order.country,
        },
        () => finish('completed'),
        errorData => finish('error', diagnosticsEnabled ? sdkErrorStage(errorData) : undefined),
        () => finish('dismissed')
      );
    } catch {
      finish('error', 'SDK_START_FAILED');
    }
  });
};
