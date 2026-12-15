/**
 * cafePaymentService.js  (Service layer)
 * ------------------------------------------------------------------
 * TEMPORARY pretend online payment (PayHere card). The real PayHere
 * payment needs the PayHere SDK in a development build (it does not run
 * in Expo Go), and a backend endpoint that creates the payment for a
 * cafe order - see how src/services/paymentService.js does it for
 * wallet top-ups (create the order on the backend, open PayHere, then
 * wait until the backend confirms). When that exists, payOnline()
 * becomes the same three steps and the screens do not change.
 *
 * Like the wallet top-up service, it can end three ways:
 *   - returns { status: 'success', reference }   the payment worked
 *   - throws PaymentCancelledError               the customer closed the payment screen
 *   - throws an Error                            the payment failed (for example declined)
 *
 * DEVELOPMENT ONLY: setSimulatedOutcome() lets the review screen pick
 * which of these happens next (see DEV_PAYMENT_SIMULATION).
 * ------------------------------------------------------------------
 */
import { FAKE_NETWORK_DELAY_MS } from '../constants/cafeConfig';

export const PAYMENT_OUTCOMES = { SUCCESS: 'success', DECLINED: 'declined', CANCELLED: 'cancelled' };

/** Thrown when the customer closes the payment screen without paying. */
export class PaymentCancelledError extends Error {
  constructor() {
    super('Payment cancelled. Your order was not placed and you have not been charged.');
    this.name = 'PaymentCancelledError';
    this.code = 'PAYMENT_CANCELLED';
  }
}

let simulatedOutcome = PAYMENT_OUTCOMES.SUCCESS;

const wait = () => new Promise((resolve) => setTimeout(resolve, FAKE_NETWORK_DELAY_MS));

const cafePaymentService = {
  /** DEVELOPMENT ONLY: what the next pretend online payment does. */
  setSimulatedOutcome(outcome) {
    if (Object.values(PAYMENT_OUTCOMES).includes(outcome)) simulatedOutcome = outcome;
  },
  getSimulatedOutcome: () => simulatedOutcome,

  /** Pretends to take `amount` from the customer's card. */
  async payOnline(amount) {
    await wait();
    if (!(amount > 0)) throw new Error('The payment amount is not valid.');
    if (simulatedOutcome === PAYMENT_OUTCOMES.DECLINED) {
      throw new Error('Your card was declined. Please try again or choose another way to pay.');
    }
    if (simulatedOutcome === PAYMENT_OUTCOMES.CANCELLED) throw new PaymentCancelledError();
    return { status: 'success', reference: `PH-SIM-${Date.now()}` };
  },

  /** For automated tests only. */
  resetMockData() {
    simulatedOutcome = PAYMENT_OUTCOMES.SUCCESS;
  },
};

export default cafePaymentService;
