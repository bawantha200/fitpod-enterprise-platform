/**
 * CustomerDialog.jsx  (View component)
 * The pop-up box used on the customer pages (item details, pickup
 * times, payment methods): a title, a close button, Escape and a click
 * outside close it. On a phone it slides up from the bottom edge.
 */
import { useEffect, useId, useRef } from 'react';
import { X } from 'lucide-react';

export default function CustomerDialog({ title, onClose, children, maxWidth = 'max-w-md' }) {
  const closeButtonRef = useRef(null);
  const titleId = useId();

  // Move keyboard focus into the dialog when it opens.
  useEffect(() => {
    closeButtonRef.current?.focus();
  }, []);

  // Escape closes the dialog.
  useEffect(() => {
    const handleKey = (event) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4">
      <div className="absolute inset-0 bg-black/70" onClick={onClose} />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className={`relative max-h-[90vh] w-full overflow-y-auto rounded-t-3xl border border-[#303030] bg-[#171717] p-6 sm:rounded-3xl ${maxWidth}`}
      >
        <div className="flex items-start justify-between gap-3">
          <h2 id={titleId} className="text-lg font-bold">
            {title}
          </h2>
          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="rounded-lg border border-[#303030] p-2 hover:border-[#b6ff00] focus-visible:outline-2 focus-visible:outline-[#b6ff00]"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>
        <div className="mt-4">{children}</div>
      </div>
    </div>
  );
}
