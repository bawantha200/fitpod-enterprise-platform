/** Pickup is possible from 6:00 AM until the last slot at 9:45 PM. */
export const CAFE_HOURS = { openHour: 6, closeHour: 22 };

/** Pickup times are offered every 15 minutes, starting at least 15 minutes from now. */
export const PICKUP_STEP_MINUTES = 15;
export const MIN_PICKUP_LEAD_MINUTES = 15;

/** Delay used only by the legacy Café demo services. */
export const FAKE_NETWORK_DELAY_MS = 300;
