/**
 * cafeTheme.js
 * ------------------------------------------------------------------
 * Colours and small helpers for the cafe screens of the customer app.
 * The colours match the Figma design and the rest of the app
 * (HomeScreen): black, white and the FitPod lime.
 * ------------------------------------------------------------------
 */
export const COLORS = {
  GREEN: '#B6FF00',
  BACKGROUND: '#000000',
  CARD: '#171717',
  INPUT: '#222222',
  TILE: '#252525',
  BORDER: '#303030',
  MUTED: '#A0A0A0',
  FAINT: '#777777',
  WHITE: '#FFFFFF',
  DANGER: '#FF6B6B',
};

/** 1250 -> "Rs. 1,250" (same format as HomeScreen). */
export const formatPrice = (price) => `Rs. ${Number(price).toLocaleString('en-US')}`;
