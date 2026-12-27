import { useState } from 'react';

export default function useInventorySave(onClose, conflictMessage) {
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState('');
  async function submit(action) {
    if (saving) return;
    setSaving(true);
    setFailure('');
    try {
      await action();
      onClose();
    } catch (error) {
      setFailure(error.status === 409 ? conflictMessage || 'Inventory changed. Refresh and check the current stock or name.'
        : error.status === 403 ? 'Your Staff account cannot save this change.'
        : 'Could not save. Check the values and try again.');
    } finally {
      setSaving(false);
    }
  }
  return { saving, failure, submit, dismiss: () => { if (!saving) onClose(); } };
}
