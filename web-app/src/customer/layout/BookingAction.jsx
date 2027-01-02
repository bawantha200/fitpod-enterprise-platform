import { useContext } from 'react';
import { BookingIntentContext } from './bookingIntent';

export default function BookingAction({ children, className }) {
  const { open, ready } = useContext(BookingIntentContext);
  return (
    <button type="button" data-booking-intent disabled={!ready}
      className={className + ' disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#B6FF00]'}
      onClick={event => {
        event.currentTarget.focus({ preventScroll: true });
        open();
      }}>
      {children}
    </button>
  );
}
