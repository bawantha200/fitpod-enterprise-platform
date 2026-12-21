/**
 * mockOrders.js  (Model layer)
 * ------------------------------------------------------------------
 * TEMPORARY fake orders so the screens can be built and demonstrated
 * before the backend exists. Deleted/replaced when the real API is
 * connected (see cafeOrderService.js).
 * Items and prices follow the Figma menu (see mockMenu.js).
 * ------------------------------------------------------------------
 */
import { ORDER_SOURCE, ORDER_STATUS, calculateOrderTotal } from '../../models/cafe/cafeOrder';

const minutesAgo = (minutes) => new Date(Date.now() - minutes * 60000).toISOString();

const PROTEIN_SMOOTHIE = { menuItemId: 'm1', name: 'Protein smoothie', unitPrice: 650, categoryId: 'c1' };
const ENERGY_BOWL = { menuItemId: 'm2', name: 'Energy bowl', unitPrice: 900, categoryId: 'c2' };
const BERRY_POWER = { menuItemId: 'm3', name: 'Berry Power', unitPrice: 700, categoryId: 'c1' };
const BANANA_OAT = { menuItemId: 'm6', name: 'Banana Oat', unitPrice: 680, categoryId: 'c1' };
const MANGO_PROTEIN = { menuItemId: 'm7', name: 'Mango Protein', unitPrice: 750, categoryId: 'c1' };
const ICED_LATTE = { menuItemId: 'm9', name: 'Iced latte', unitPrice: 550, categoryId: 'c3' };

/** Builds one order and fills in `total` and `createdAt` automatically. */
function buildOrder({ history, items, ...rest }) {
  return {
    notes: '',
    rejectionReason: '',
    ...rest,
    items,
    total: calculateOrderTotal(items),
    createdAt: history[0].at,
    statusHistory: history,
  };
}

/** Returns a FRESH copy every time, so changes never leak between runs. */
export function createMockOrders() {
  return [
    buildOrder({
      id: 'o1042', orderNumber: '1042', source: ORDER_SOURCE.MOBILE, customerName: 'Nimali Perera',
      status: ORDER_STATUS.PENDING, notes: 'Less sugar please',
      items: [{ ...PROTEIN_SMOOTHIE, quantity: 1 }, { ...BERRY_POWER, quantity: 2 }],
      history: [{ status: ORDER_STATUS.PENDING, at: minutesAgo(4), note: 'Order placed from the mobile app' }],
    }),
    buildOrder({
      id: 'o1041', orderNumber: '1041', source: ORDER_SOURCE.MOBILE, customerName: 'Kasun Fernando',
      status: ORDER_STATUS.PENDING,
      items: [{ ...ENERGY_BOWL, quantity: 2 }],
      history: [{ status: ORDER_STATUS.PENDING, at: minutesAgo(9), note: 'Order placed from the mobile app' }],
    }),
    buildOrder({
      id: 'o1040', orderNumber: '1040', source: ORDER_SOURCE.WALK_IN, customerName: 'Amila Rathnayake',
      status: ORDER_STATUS.ACCEPTED,
      items: [{ ...PROTEIN_SMOOTHIE, quantity: 1 }],
      history: [
        { status: ORDER_STATUS.PENDING, at: minutesAgo(14), note: 'Walk-in order created' },
        { status: ORDER_STATUS.ACCEPTED, at: minutesAgo(13), note: '' },
      ],
    }),
    buildOrder({
      id: 'o1039', orderNumber: '1039', source: ORDER_SOURCE.MOBILE, customerName: 'Tharindu Silva',
      status: ORDER_STATUS.PREPARING,
      items: [{ ...BERRY_POWER, quantity: 1 }, { ...ENERGY_BOWL, quantity: 1 }],
      history: [
        { status: ORDER_STATUS.PENDING, at: minutesAgo(22), note: 'Order placed from the mobile app' },
        { status: ORDER_STATUS.ACCEPTED, at: minutesAgo(20), note: '' },
        { status: ORDER_STATUS.PREPARING, at: minutesAgo(17), note: '' },
      ],
    }),
    buildOrder({
      id: 'o1038', orderNumber: '1038', source: ORDER_SOURCE.MOBILE, customerName: 'Ishara Jayasinghe',
      status: ORDER_STATUS.READY, notes: 'Pick-up at 6.30 pm',
      items: [{ ...PROTEIN_SMOOTHIE, quantity: 2 }],
      history: [
        { status: ORDER_STATUS.PENDING, at: minutesAgo(35), note: 'Order placed from the mobile app' },
        { status: ORDER_STATUS.ACCEPTED, at: minutesAgo(33), note: '' },
        { status: ORDER_STATUS.PREPARING, at: minutesAgo(30), note: '' },
        { status: ORDER_STATUS.READY, at: minutesAgo(24), note: '' },
      ],
    }),
    // The finished orders below are NOT "incoming" - they appear in Order History.
    buildOrder({
      id: 'o1037', orderNumber: '1037', source: ORDER_SOURCE.WALK_IN, customerName: 'Sanduni Perera',
      status: ORDER_STATUS.COMPLETED,
      items: [{ ...ENERGY_BOWL, quantity: 1 }],
      history: [
        { status: ORDER_STATUS.PENDING, at: minutesAgo(70), note: 'Walk-in order created' },
        { status: ORDER_STATUS.ACCEPTED, at: minutesAgo(69), note: '' },
        { status: ORDER_STATUS.PREPARING, at: minutesAgo(66), note: '' },
        { status: ORDER_STATUS.READY, at: minutesAgo(61), note: '' },
        { status: ORDER_STATUS.COMPLETED, at: minutesAgo(58), note: '' },
      ],
    }),
    buildOrder({
      id: 'o1036', orderNumber: '1036', source: ORDER_SOURCE.MOBILE, customerName: 'Dilini Wickramasinghe',
      status: ORDER_STATUS.REJECTED, rejectionReason: 'Berry Power is out of stock today',
      items: [{ ...BERRY_POWER, quantity: 1 }],
      history: [
        { status: ORDER_STATUS.PENDING, at: minutesAgo(90), note: 'Order placed from the mobile app' },
        { status: ORDER_STATUS.REJECTED, at: minutesAgo(88), note: 'Berry Power is out of stock today' },
      ],
    }),
    buildOrder({
      id: 'o1035', orderNumber: '1035', source: ORDER_SOURCE.MOBILE, customerName: 'Chamari Gunawardena',
      status: ORDER_STATUS.COMPLETED,
      items: [{ ...MANGO_PROTEIN, quantity: 1 }, { ...BANANA_OAT, quantity: 1 }],
      history: [
        { status: ORDER_STATUS.PENDING, at: minutesAgo(130), note: 'Order placed from the mobile app' },
        { status: ORDER_STATUS.ACCEPTED, at: minutesAgo(128), note: '' },
        { status: ORDER_STATUS.PREPARING, at: minutesAgo(125), note: '' },
        { status: ORDER_STATUS.READY, at: minutesAgo(118), note: '' },
        { status: ORDER_STATUS.COMPLETED, at: minutesAgo(115), note: '' },
      ],
    }),
    buildOrder({
      id: 'o1034', orderNumber: '1034', source: ORDER_SOURCE.WALK_IN, customerName: 'Roshan Peiris',
      status: ORDER_STATUS.COMPLETED, notes: 'Extra ice',
      items: [{ ...ICED_LATTE, quantity: 2 }],
      history: [
        { status: ORDER_STATUS.PENDING, at: minutesAgo(112), note: 'Walk-in order created by staff' },
        { status: ORDER_STATUS.ACCEPTED, at: minutesAgo(112), note: '' },
        { status: ORDER_STATUS.PREPARING, at: minutesAgo(109), note: '' },
        { status: ORDER_STATUS.READY, at: minutesAgo(103), note: '' },
        { status: ORDER_STATUS.COMPLETED, at: minutesAgo(100), note: '' },
      ],
    }),
    buildOrder({
      id: 'o1033', orderNumber: '1033', source: ORDER_SOURCE.MOBILE, customerName: 'Nadeesha Fonseka',
      status: ORDER_STATUS.CANCELLED,
      items: [{ ...ENERGY_BOWL, quantity: 1 }],
      history: [
        { status: ORDER_STATUS.PENDING, at: minutesAgo(150), note: 'Order placed from the mobile app' },
        { status: ORDER_STATUS.CANCELLED, at: minutesAgo(148), note: 'Cancelled by the customer' },
      ],
    }),
    buildOrder({
      id: 'o1031', orderNumber: '1031', source: ORDER_SOURCE.WALK_IN, customerName: 'Pavithra Silva',
      status: ORDER_STATUS.COMPLETED,
      items: [{ ...PROTEIN_SMOOTHIE, quantity: 1 }, { ...ICED_LATTE, quantity: 1 }],
      history: [
        { status: ORDER_STATUS.PENDING, at: minutesAgo(1500), note: 'Walk-in order created by staff' },
        { status: ORDER_STATUS.ACCEPTED, at: minutesAgo(1500), note: '' },
        { status: ORDER_STATUS.PREPARING, at: minutesAgo(1497), note: '' },
        { status: ORDER_STATUS.READY, at: minutesAgo(1491), note: '' },
        { status: ORDER_STATUS.COMPLETED, at: minutesAgo(1488), note: '' },
      ],
    }),
  ];
}
