import { cafeCartStore } from './cafeCartStore';

// Kitchen notes remain in memory, tied to the current cart instance.
const notes = new WeakMap();
export const cafeCheckoutStore = {
  get() {
    const draft = cafeCartStore.draft();
    return draft.pickupAt ? {...draft,note:notes.get(cafeCartStore.getSnapshot()) || ''} : null;
  },
  set({pickupAt,paymentMethod,note}) {
    notes.set(cafeCartStore.getSnapshot(),note);
    cafeCartStore.remember({pickupAt,paymentMethod});
  },
  clear() { notes.delete(cafeCartStore.getSnapshot()); },
};
