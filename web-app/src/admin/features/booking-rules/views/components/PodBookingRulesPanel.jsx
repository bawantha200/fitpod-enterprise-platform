import { Check } from 'lucide-react';
import RuleFields from './RuleFields';

export default function PodBookingRulesPanel({ vm, section, selectPod, confirmDiscard }) {
  return <div className="pod-rules-panel rule-panel">
    <div className="panel-heading pod-rules-panel-heading">
      <label>Pod<select value={vm.podId} onChange={event => selectPod(event.target.value)} disabled={vm.loading || vm.saving || vm.podLoadStatus !== 'ready'} aria-label="Select pod">
        {vm.pods.map(pod => <option key={pod.id} value={pod.id}>{pod.name}</option>)}
      </select></label>
    </div>
    {vm.podLoadStatus === 'loading' && <p role="status" className="empty">Loading pods…</p>}
    {vm.podLoadStatus === 'error' && <p role="alert" className="issue">{vm.podLoadError}<button type="button" onClick={vm.retry} className="ml-3 font-semibold underline">Retry</button></p>}
    {vm.podLoadStatus === 'empty' && <p role="status" className="empty">No pods are available for booking configuration.</p>}
    {vm.podLoadStatus === 'ready' && vm.loading && <p role="status" className="empty">Loading this pod’s configuration…</p>}
    {vm.podLoadStatus === 'ready' && vm.error && <p role="alert" className="issue">{vm.error}<button type="button" onClick={() => vm.hasDraft ? confirmDiscard(vm.retry) : vm.retry()} className="ml-3 font-semibold underline">{vm.ready ? 'Reload' : 'Retry'}</button></p>}
    {vm.ready && <>
      <fieldset className="settings-fields" disabled={vm.saving}><RuleFields vm={vm} section={section} /></fieldset>
    </>}
    {vm.ready && <p className="pod-rules-note"><Check aria-hidden="true" size={14} /> Existing booking and payment snapshots are never rewritten. Changes affect future availability for this pod only.</p>}
  </div>;
}
