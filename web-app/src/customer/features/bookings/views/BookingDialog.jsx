import { useLayoutEffect, useRef } from 'react';

export default function BookingDialog({ title, close, children, busy, drawer = false }) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    const dialog = ref.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return <dialog ref={ref} aria-label={title} className={'bk ' + (drawer ? 'bk-drawer' : 'bk-popup')}
    onCancel={e => { e.preventDefault(); if (!busy) close(); }}
    onClick={e => { if (!busy && e.target === ref.current) close(); }}>
    <div>{children}</div>
  </dialog>;
}
