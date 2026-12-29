import { walletPages } from '../../wallet/services/pages';
import { paymentHistory } from '../models/history';

export const loadPaymentHistory = signal => walletPages(paymentHistory, signal);
