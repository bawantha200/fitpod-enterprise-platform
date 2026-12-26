import { useState } from 'react';
import AdminDialog from '../../../../../shared/components/Dialog';

export default function PageSettingsDraftReview({ review, onDismiss, onApply, hasUnsavedChanges }) {
  const [selected, setSelected] = useState(() => review.fields
    .filter(({ localChange, remoteChange }) => localChange && !remoteChange)
    .map(({ path }) => path.join('.')));
  const [failed, setFailed] = useState(false);

  return (
    <AdminDialog labelledBy="page-settings-review-title" describedBy="page-settings-review-description" onDismiss={onDismiss}>
      <div className="space-y-4 rounded-xl border border-adm-line bg-adm-card p-5">
        <h2 id="page-settings-review-title" className="text-lg font-semibold">
          {review.source === 'browser' ? 'Review saved browser draft' : 'Review changes against the database draft'}
        </h2>
        <p id="page-settings-review-description" className="text-sm text-adm-muted">
          Review database version {review.record.version}. Choose which local values to carry forward. Unselected fields keep their database values.
          {review.source === 'browser' && hasUnsavedChanges && ' Applying this review replaces the current unsaved editor values.'}
          {!review.knownBase && ' This draft has no verified baseline. Review and select each value you want to keep.'}
        </p>
        {!review.fields.length && <p className="text-sm">The two drafts contain the same values.</p>}
        {review.fields.map(({ path, remote, local, localChange, remoteChange }) => {
          const field = path.join('.');
          return (
            <fieldset key={field} className="min-w-0 space-y-2 rounded-lg border border-adm-line p-3 text-xs [overflow-wrap:anywhere]">
              <legend className="px-1 font-semibold">{field}</legend>
              <p><span className="text-adm-muted">Database </span>{remote}</p>
              <p><span className="text-adm-muted">Local </span>{local}</p>
              {localChange
                ? <label className="flex items-center gap-2">
                    <input type="checkbox" checked={selected.includes(field)} onChange={(event) => {
                      const checked = event.target.checked;
                      setSelected((current) => checked ? [...current, field] : current.filter((item) => item !== field));
                    }} />
                    {remoteChange ? 'Use local value for this difference' : 'Keep my edit'}
                  </label>
                : <p className="text-adm-muted">This field was changed in the database and will be kept.</p>}
            </fieldset>
          );
        })}
        {failed && <p role="alert" className="text-sm text-adm-red">The editor or database version changed during review. Close this dialog and review the latest values.</p>}
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" data-dialog-focus onClick={onDismiss} className="rounded-lg border border-adm-line px-3 py-2 text-sm">Cancel</button>
          <button type="button" disabled={failed} onClick={() => {
            if (onApply(review, selected)) onDismiss();
            else setFailed(true);
          }} className="rounded-lg bg-adm-lime px-3 py-2 text-sm font-semibold text-black disabled:opacity-40">Apply reviewed changes</button>
        </div>
      </div>
    </AdminDialog>
  );
}
