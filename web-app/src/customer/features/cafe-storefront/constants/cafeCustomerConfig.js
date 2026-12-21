/**
 * cafeCustomerConfig.js
 * ------------------------------------------------------------------
 * Settings of the customer cafe pages (the website version of the
 * mobile app's cafe).
 * ------------------------------------------------------------------
 */

/** Where the customer cafe lives in the website (mounted in App.jsx). */
export const CAFE_ORDER_BASE_PATH = '/cafe-order';

/** Every address of the customer cafe, so no page types a path by hand. */
export const CAFE_ORDER_PATHS = {
  menu: CAFE_ORDER_BASE_PATH,
  cart: `${CAFE_ORDER_BASE_PATH}/cart`,
  pay: `${CAFE_ORDER_BASE_PATH}/pay`,
  success: (orderId) => `${CAFE_ORDER_BASE_PATH}/success/${orderId}`,
  orders: `${CAFE_ORDER_BASE_PATH}/orders`,
  order: (orderId) => `${CAFE_ORDER_BASE_PATH}/orders/${orderId}`,
};

/** The order pages ask for fresh news this often while the cafe is working on an order. */
export const TRACKING_POLL_MS = 3000;
