import AsyncStorage from '@react-native-async-storage/async-storage';
import { NativeModules } from 'react-native';
import { USER_KEY } from '../../config/api';
import { paymentRequest } from './paymentRequest';
import { openPayHere, requirePayHere } from './payHereSdk';

const validOrder = value => /^WT-\d{6}-[A-F0-9]{6}$/.test(value);
const validKey = value => /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(value);
const pending = { status: 'pending' };
const active = new Map();

async function storageKey() {
  const user = JSON.parse(await AsyncStorage.getItem(USER_KEY));
  if (!user?.id) throw new Error('Sign in to use your Wallet.');
  return 'fitpod.wallet.request.' + user.id;
}

async function verify(key, attempt, polls) {
  for (let i = 0; i < polls; i++) {
    if (i) await new Promise(resolve => setTimeout(resolve, 1500));
    const id = attempt.orderId || attempt.requestKey;
    if (!validOrder(id) && !validKey(id)) return pending;
    const row = await paymentRequest('/wallet/topups/' + id);
    if (!validOrder(row?.orderId) || (attempt.orderId && row.orderId !== attempt.orderId) ||
        row.amount !== attempt.amount || key !== await storageKey()) return pending;
    if (row.status === 'paid' && (!row.transactionId || row.creditConfirmed !== true || row.verification !== 'credited'))
      return { ...pending,orderId:row.orderId };
    if (['paid','failed','cancelled','expired'].includes(row.status)) {
      const saved = JSON.parse(await AsyncStorage.getItem(key));
      if (saved?.requestKey === attempt.requestKey) await AsyncStorage.removeItem(key);
      return { status: row.status === 'paid' ? 'success' : row.status, orderId: row.orderId,
        amount: row.amount, paidAt: row.paidAt, paymentReference: row.paymentReference,
        newBalance: Number.isFinite(row.newBalance) ? row.newBalance : null };
    }
  }
  return attempt.orderId ? { ...pending, orderId:attempt.orderId } : pending;
}

async function run(amount, onStage, key) {
  const simpleLan = process.env.EXPO_PUBLIC_FITPOD_PROFILE === 'lan';
  let attempt = JSON.parse(await AsyncStorage.getItem(key));
  if (attempt) {
    try {
      const result = await verify(key, attempt, 1);
      return { ...result, recovered: true };
    } catch (error) {
      // Explicit retry after a lost creation response uses only the original key.
      if (error.status !== 404 || !amount || attempt.amount !== amount || attempt.orderId) return pending;
    }
  }
  if (amount === undefined || key !== await storageKey()) return null;
  if (!Number.isInteger(amount) || amount < 1 || amount > 1000000) throw new Error('Invalid amount.');
  if (simpleLan) {
    const prior = await paymentRequest('/wallet/topups/pending');
    if (prior?.orderId) return { ...pending, orderId: prior.orderId };
    requirePayHere();
  }
  if (!NativeModules.PayhereOfficial) return { status: 'unsupported' };
  if (!attempt) {
    const { requestKey, status } = await paymentRequest('/wallet');
    if (status === 'INACTIVE') throw Object.assign(new Error('Wallet inactive'), { code:'WALLET_INACTIVE' });
    if (!validKey(requestKey)) throw new Error('Wallet unavailable.');
    attempt = { requestKey, amount };
    await AsyncStorage.setItem(key, JSON.stringify(attempt));
  }
  if (key !== await storageKey()) return pending;
  let order;
  try {
    order = await paymentRequest('/wallet/topups', {
      method: 'POST', data: { amount, requestKey: attempt.requestKey }, timeout: 15000,
    });
  } catch (error) {
    if (error.code === 'WALLET_INACTIVE') {
      const saved = JSON.parse(await AsyncStorage.getItem(key));
      if (saved?.requestKey === attempt.requestKey && !saved.orderId) await AsyncStorage.removeItem(key);
      throw error;
    }
    if (simpleLan && error.status === 503) throw error;
    if ([400,401,403].includes(error.status)) {
      await AsyncStorage.removeItem(key);
      return { status: 'unavailable' };
    }
    return pending;
  }
  if (simpleLan && order?.replayed && validOrder(order.orderId) && order.status === 'pending') {
    if (key === await storageKey() && Number(order.amount) === amount)
      await AsyncStorage.setItem(key, JSON.stringify({ ...attempt, orderId:order.orderId }));
    return { ...pending, orderId: order.orderId };
  }
  if (!validOrder(order?.orderId) || Number(order.amount) !== amount || key !== await storageKey()) return pending;
  attempt.orderId = order.orderId;
  await AsyncStorage.setItem(key, JSON.stringify(attempt));
  if (!order.replayed && order.currency === 'LKR') {
    try {
      onStage?.('Opening PayHere...');
      const outcome = await openPayHere(order);
      onStage?.('Awaiting payment confirmation...');
      if (simpleLan && outcome.type !== 'completed') {
        const verified = await verify(key, attempt, 1);
        if (verified.status !== 'pending') return verified;
        return { ...pending, orderId: order.orderId, checkout: outcome.type,
          ...(outcome.diagnostic && { diagnostic: outcome.diagnostic }) };
      }
    } catch { /* Even SDK errors require an authenticated read. */ }
  }
  try { return await verify(key, attempt, 6); } catch { return pending; }
}

// Only explicit submission may initiate checkout. Focus and restart use reads only.
export async function walletAttempt(amount, onStage) {
  const key = await storageKey();
  if (!active.has(key)) active.set(key, run(amount, onStage, key).finally(() => active.delete(key)));
  const result = await active.get(key);
  return key === await storageKey() ? result : pending;
}
