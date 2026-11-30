/**
 * cafeConfig.js
 * ------------------------------------------------------------------
 * Settings of the cafe in one place.
 * ------------------------------------------------------------------
 */

/** Pickup is possible from 6:00 AM until the last slot at 9:45 PM. */
export const CAFE_HOURS = { openHour: 6, closeHour: 22 };

/** Pickup times are offered every 15 minutes, starting at least 15 minutes from now. */
export const PICKUP_STEP_MINUTES = 15;
export const MIN_PICKUP_LEAD_MINUTES = 15;

/** How long a pretend network call takes (the fake services wait this long). */
export const FAKE_NETWORK_DELAY_MS = 300;

/** The order tracking screen asks for fresh news this often. */
export const TRACKING_POLL_MS = 3000;

/**
 * DEVELOPMENT ONLY - there is no real cafe kitchen yet, so when this is
 * true a new order moves along BY ITSELF: accepted, then preparing, then
 * ready (one step every DEV_STEP_SECONDS). Set it to false once the
 * backend and the staff web app are connected.
 */
export const DEV_KITCHEN_SIMULATION = true;
export const DEV_STEP_SECONDS = 6;

/**
 * TEMPORARY: the customer's first name for "Nethmi, make your break a
 * little better." Replace with the logged-in customer (Module 01).
 */
export const MOCK_CUSTOMER = { firstName: 'Nethmi' };
