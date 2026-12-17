import { useEffect, useRef } from 'react';

const focusableSelector = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

export default function useBookingPricingDialog({
  active,
  dialogRef,
  initialFocusRef,
  onEscape,
  restoreOnDeactivate = true,
}) {
  const onEscapeRef = useRef(onEscape);
  const hasBeenActiveRef = useRef(false);
  useEffect(() => { onEscapeRef.current = onEscape; }, [onEscape]);

  useEffect(() => {
    if (!active) return undefined;

    const dialog = dialogRef.current;
    const previousFocus = document.activeElement;
    const initialFocus = initialFocusRef?.current;
    let focusFrame;
    if (!hasBeenActiveRef.current) {
      focusFrame = requestAnimationFrame(() => {
        (initialFocus || dialog)?.focus();
        hasBeenActiveRef.current = true;
      });
    }

    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onEscapeRef.current();
        return;
      }

      if (event.key !== 'Tab' || !dialog) return;
      const focusable = [...dialog.querySelectorAll(focusableSelector)]
        .filter((element) => element.getClientRects().length > 0);
      if (!focusable.length) {
        event.preventDefault();
        dialog.focus();
        return;
      }

      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && (document.activeElement === first || !dialog.contains(document.activeElement))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (document.activeElement === last || !dialog.contains(document.activeElement))) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      if (focusFrame) cancelAnimationFrame(focusFrame);
      document.removeEventListener('keydown', handleKeyDown);
      if (restoreOnDeactivate && previousFocus?.isConnected && typeof previousFocus.focus === 'function') previousFocus.focus();
    };
  }, [active, dialogRef, initialFocusRef, restoreOnDeactivate]);
}
