const ignoredKeys = new Set(['Shift', 'Control', 'Alt', 'Meta', 'CapsLock', 'NumLock', 'ScrollLock']);

export function trackAdminForegroundActivity(document, report) {
  const handle = event => {
    if (!event.isTrusted || document.visibilityState !== 'visible' || !document.hasFocus()) return;
    if (event.type === 'keydown' && (event.repeat || ignoredKeys.has(event.key))) return;
    report();
  };
  const events = ['pointerdown', 'keydown', 'click'];
  for (const type of events) document.addEventListener(type, handle, { capture: true, passive: true });
  return () => {
    for (const type of events) document.removeEventListener(type, handle, true);
  };
}
