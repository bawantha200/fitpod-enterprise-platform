import { useState } from 'react';
import { Download, Printer } from 'lucide-react';
import useReports, { REPORT_TYPES } from '../../viewmodels/useReports';
import useInventory from '../../viewmodels/useInventory';
import ReportCharts, { ActivityCharts } from '../components/ReportCharts';
import './reports.css';
import { downloadCSV, fmtLKR, dayOffset, TODAY_ISO } from '../../models/inventoryHelpers';
import { Button, Card, PageHeader, Segmented, Table, inputCls } from '../components/ui';

export default function ReportsPage() {
  const { available, notify, materials, movements, allowExport } = useInventory();
  const [type, setType] = useState('stock');
  const [from, setFrom] = useState(dayOffset(-29));
  const [to, setTo] = useState(TODAY_ISO);
  const [material, setMaterial] = useState('');
  const meta = REPORT_TYPES.find((r) => r.key === type);
  const invalid = meta.dated && (!from || !to || from > to || to > TODAY_ISO);
  const report = useReports(type, from, to, material);
  const rows = report.rows.map((r, i) => ({ ...r, _k: i }));
  const disabled = !available || !allowExport || invalid || !rows.length;
  const [failure, setFailure] = useState('');

  const exportCsv = () => {
    if (disabled) return;
    setFailure('');
    try {
      downloadCSV(`fitpod-${type}-report-${TODAY_ISO}.csv`, report.columns, report.rows);
      notify?.('CSV download started');
    } catch {
      setFailure('Could not download CSV. Check your browser download settings and retry.');
    }
  };

  return (
    <div className="inventory-report">
      <PageHeader eyebrow="Inventory operations" title="Inventory Reports" subtitle="Choose a report and period to review inventory activity."
        actions={<div className="flex gap-2 print:hidden">
          <Button icon={Printer} disabled={disabled} onClick={() => window.print()}>Print</Button>
          <Button variant="primary" icon={Download} onClick={exportCsv} disabled={disabled}>Export CSV</Button>
        </div>} />
      {failure && <p role="alert" className="mb-3 text-sm text-adm-red print:hidden">{failure}</p>}
      <p className="mb-4 hidden print:block">FitPod · {meta.label} · {materials.find(m => m.id === material)?.name ?? 'All materials'} · {meta.dated ? from + ' – ' + to : TODAY_ISO}</p>
      <div className="mb-4 flex flex-wrap items-center gap-3 print:hidden">
        <Segmented label="Report type" value={type} onChange={setType}
          options={REPORT_TYPES.map((r) => ({ value: r.key, label: r.label }))} />
        <select aria-label="Filter by material" className={inputCls + ' max-w-xs'} value={material} onChange={e => setMaterial(e.target.value)}>
          <option value="">All materials</option>
          {materials.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
        </select>
        {meta.dated && <>
          <label className="text-xs text-adm-muted">From<input className={inputCls} type="date" max={to} value={from} onChange={e => setFrom(e.target.value)} /></label>
          <label className="text-xs text-adm-muted">Through<input className={inputCls} type="date" min={from} max={TODAY_ISO} value={to} onChange={e => setTo(e.target.value)} /></label>
        </>}
        <Button onClick={() => { setFrom(dayOffset(-29)); setTo(TODAY_ISO); setMaterial(''); }}>Reset filters</Button>
      </div>
      {available && !invalid && (type === 'stock' ? <ReportCharts materials={materials} movements={movements} material={material}
        from="" to={TODAY_ISO} /> : <ActivityCharts key={type} charts={report.charts} />)}
      {type === 'purchases' && material && <p className="mb-3 text-xs text-adm-muted">Totals include the full receipt for each matching purchase.</p>}
      {invalid ? <p role="alert" className="text-adm-red">Choose a valid date range ending no later than today.</p> :
      <Card flush title={meta.label + ' report'} subtitle={available ? rows.length + ' results' : 'Awaiting inventory data'}>
        <Table
          rowKey="_k" rows={rows} empty={available ? "No data for this period." : "Inventory reporting data is unavailable."}
          columns={report.columns.map((c) => ({ ...c, align: /LKR|Units|Cost|Total/.test(c.header) ? 'right' : undefined, render: typeof rows[0]?.[c.key] === 'number' ? (r) => r[c.key].toLocaleString('en-US') : undefined }))}
        />
        {report.total && rows.length > 0 && (
          <div className="flex justify-between border-t border-adm-line px-4 py-3 text-sm"><span className="text-adm-muted">{report.total.label}</span><b className="text-adm-lime">{fmtLKR(report.total.value)}</b></div>
        )}
      </Card>}
    </div>
  );
}
