import { useId } from 'react';
import Dialog from '../../../../../shared/components/Dialog';

export default function CustomerDialog({ title, onClose, children }) {
  const titleId = useId();
  return (
    <Dialog labelledBy={titleId} onDismiss={onClose}>
      <div className="rounded-xl border border-[#303030] bg-[#171717] p-5">
        <div className="mb-4 flex items-center justify-between gap-4">
          <h2 id={titleId} className="text-lg font-bold">{title}</h2>
          <button type="button" data-dialog-focus onClick={onClose} className="rounded px-2 py-1 text-sm text-[#a0a0a0] hover:text-white">
            Close
          </button>
        </div>
        {children}
      </div>
    </Dialog>
  );
}
