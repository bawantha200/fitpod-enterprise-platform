/**
 * cafeSettings.js
 * ------------------------------------------------------------------
 * Settings of the cafe in one place (shared by the customer pages,
 * the order service and the fake booking service).
 * ------------------------------------------------------------------
 */

/** Pickup is possible from 6:00 AM until the last slot at 9:45 PM. */
export const CAFE_HOURS = { openHour: 6, closeHour: 22 };

/** Pickup times are offered every 15 minutes, starting at least 15 minutes from now. */
export const PICKUP_STEP_MINUTES = 15;
export const MIN_PICKUP_LEAD_MINUTES = 15;

/** How long a pretend network call takes (the fake services wait this long). */
export const FAKE_NETWORK_DELAY_MS = 300;
