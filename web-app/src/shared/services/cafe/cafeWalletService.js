/**
 * cafeWalletService.js  (Service layer)
 * ------------------------------------------------------------------
 * TEMPORARY pretend wallet, only so the cafe checkout can offer
 * "pay with my wallet" (and so a rejected order can be refunded).
 * The real wallet belongs to the Wallet module (Module 03). When it is
 * connected, replace these three functions with calls to that module's
 * wallet API and nothing else changes.
 * ------------------------------------------------------------------
 */
import { FAKE_NETWORK_DELAY_MS } from '../../constants/cafeSettings.js';

const STARTING_BALANCE = 5000;
let balance = STARTING_BALANCE;

const wait = () => new Promise((resolve) => setTimeout(resolve, FAKE_NETWORK_DELAY_MS));

const cafeWalletService = {
  /** The customer's wallet balance in Rs. */
  async getBalance() {
    await wait();
    return balance;
  },

  /** Takes money out of the wallet. Fails when the balance is too low. */
  async charge(amount) {
    await wait();
    if (amount > balance) throw new Error('Your wallet balance is too low for this order. Choose another way to pay.');
    balance -= amount;
    return balance;
  },

  /** Puts money back (for a rejected or cancelled order). */
  async refund(amount) {
    await wait();
    balance += amount;
    return balance;
  },

  /** For automated tests only. */
  resetMockData() {
    balance = STARTING_BALANCE;
  },
};

export default cafeWalletService;
