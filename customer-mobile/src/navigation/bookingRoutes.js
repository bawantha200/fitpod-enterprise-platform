// Booking screens can be opened from a tab or through legacy root aliases.
export function navigateBookingTab(navigation, screen, params) {
  if (navigation.getState?.().routeNames?.includes('MainTabs')) {
    navigation.navigate('MainTabs', { screen, params });
  } else if (params === undefined) {
    navigation.navigate(screen);
  } else {
    navigation.navigate(screen, params);
  }
}
