/**
 * cafePaymentService.js  (Service layer)
 * ------------------------------------------------------------------
 * TEMPORARY pretend online payment (PayHere card). The real PayHere
 * payment needs the PayHere SDK in a custom build (it does not run in
 * Expo Go) and is owned by the Wallet module (Module 03). When that is
 * ready, payOnline() opens the real payment and returns its reference.
 * ------------------------------------------------------------------
 */
import { FAKE_NETWORK_DELAY_MS } from '../constants/cafeConfig';

const wait = () => new Promise((resolve) => setTimeout(resolve, FAKE_NETWORK_DELAY_MS));

const cafePaymentService = {
  /** Pretends to take `amount` from the customer's card. Always succeeds for now. */
  async payOnline(amount) {
    await wait();
    if (!(amount > 0)) throw new Error('The payment amount is not valid.');
    return { reference: `PH-SIM-${Date.now()}` };
  },
};

export default cafePaymentService;
