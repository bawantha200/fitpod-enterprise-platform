import { useState } from 'react';
import { Download, Printer } from 'lucide-react';
import useReports, { REPORT_TYPES } from '../../viewmodels/useReports';
import useInventory from '../../viewmodels/useInventory';
import { downloadCSV, fmtLKR, fmtDateFull, TODAY_ISO } from '../../models/inventoryHelpers';
import { Button, Card, PageHeader, Segmented, Table, inputCls } from '../components/ui';

export default function ReportsPage({ operationalPreview = false }) {
  const { notify } = useInventory();
  const [type, setType] = useState('stock');
  const [days, setDays] = useState(30);
  const meta = REPORT_TYPES.find((r) => r.key === type);
  const report = useReports(type, days);
  const rows = report.rows.map((r, i) => ({ ...r, _k: i }));

  const exportCsv = () => {
    downloadCSV(`fitpod-${type}-report-${TODAY_ISO}.csv`, report.columns, report.rows);
    notify('CSV downloaded');
  };

  return (
    <div>
      <PageHeader eyebrow={operationalPreview ? 'Inventory operations' : 'Profit analysis'} title={operationalPreview ? 'Inventory Reports' : 'Reports'} subtitle="Preview a report, then export it to CSV or print it."
        actions={<><Button icon={Printer} onClick={() => window.print()}>Print</Button><Button variant="primary" icon={Download} onClick={exportCsv} disabled={!report.rows.length}>Export CSV</Button></>} />
      <div className="mb-4 flex flex-wrap items-center gap-3 print:hidden">
        <Segmented label="Report type" value={type} onChange={setType}
          options={REPORT_TYPES.filter(reportType => !operationalPreview || reportType.key !== 'profit').map((r) => ({ value: r.key, label: r.label }))} />
        {meta.dated && (
          <select aria-label="Period" className={`${inputCls} w-auto`} value={days} onChange={(e) => setDays(Number(e.target.value))}>
            <option value={7}>Last 7 days</option><option value={30}>Last 30 days</option><option value={90}>Last 90 days</option>
          </select>
        )}
      </div>
      <Card flush title={`${meta.label} report`} subtitle={`${meta.dated ? `Last ${days} days · ` : ''}Generated ${fmtDateFull(TODAY_ISO)} · ${report.rows.length} rows`}>
        <Table
          rowKey="_k" rows={rows} empty="No data for this period."
          columns={report.columns.map((c) => ({ ...c, align: /LKR|Units|Cost|Total/.test(c.header) ? 'right' : undefined, render: typeof rows[0]?.[c.key] === 'number' ? (r) => r[c.key].toLocaleString('en-US') : undefined }))}
        />
        {report.total && rows.length > 0 && (
          <div className="flex justify-between border-t border-adm-line px-4 py-3 text-sm"><span className="text-adm-muted">{report.total.label}</span><b className="text-adm-lime">{fmtLKR(report.total.value)}</b></div>
        )}
      </Card>
    </div>
  );
}
