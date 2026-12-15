import { useLayoutEffect, useRef } from 'react';

const centeredDialog = 'inset-0 m-auto max-h-[calc(100dvh-1.5rem)] w-[calc(100%-1.5rem)] overflow-y-auto overscroll-contain rounded-xl sm:max-w-md';

function AdminDialog({ children, className = centeredDialog, id, labelledBy, describedBy, onDismiss, dismissible = true }) {
  const dialogRef = useRef(null);
  const backdropPress = useRef(false);

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    const trigger = document.activeElement;
    dialog.showModal();
    dialog.querySelector('[data-dialog-focus]')?.focus({ preventScroll: true });
    const previousOverflow = document.documentElement.style.overflow;
    document.documentElement.style.overflow = 'hidden';
    return () => {
      dialog.close();
      document.documentElement.style.overflow = previousOverflow;
      if (trigger instanceof HTMLElement && trigger.isConnected && trigger.getClientRects().length) {
        trigger.focus({ preventScroll: true });
      }
    };
  }, []);

  return (
    <dialog
      id={id}
      ref={dialogRef}
      aria-labelledby={labelledBy}
      aria-describedby={describedBy}
      closedby={dismissible ? undefined : 'none'}
      onKeyDown={(event) => {
        if (!dismissible && event.key === 'Escape') event.preventDefault();
      }}
      onCancel={(event) => {
        event.preventDefault();
        if (dismissible) onDismiss();
      }}
      onPointerDown={(event) => { backdropPress.current = event.target === event.currentTarget; }}
      onClick={(event) => {
        if (dismissible && backdropPress.current && event.target === event.currentTarget) onDismiss();
        backdropPress.current = false;
      }}
      className={'fixed max-w-none overflow-x-hidden border-0 bg-transparent p-0 text-white backdrop:bg-black/70 ' + className}
    >
      {children}
    </dialog>
  );
}

export default AdminDialog;
