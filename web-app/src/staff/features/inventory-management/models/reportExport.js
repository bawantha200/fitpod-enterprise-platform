import { jsPDF } from 'jspdf';
import { autoTable } from 'jspdf-autotable';
import ExcelJS from 'exceljs';
import JSZip from 'jszip';

const headers = report => report.columns.map(c => c.header);
const values = report => report.rows.map(row => report.columns.map(c => row[c.key] ?? ''));
const subtitle = r => [r.scope, r.period, r.rows.length + ' results'].join('  |  ');

function pdf(r) {
  const doc = new jsPDF({ orientation: 'landscape', compress: true });
  doc.setProperties({ title: 'FitPod - ' + r.label });
  doc.setFont('helvetica', 'bold').setFontSize(18).text('FitPod  /  ' + r.label, 14, 17);
  const lines = doc.setFont('helvetica', 'normal').setFontSize(10).splitTextToSize(subtitle(r), 265);
  doc.text(lines, 14, 25);
  autoTable(doc, {
    startY: 28 + lines.length * 5, head: [headers(r)], body: values(r),
    styles: { fontSize: 9, cellPadding: 2.5, overflow: 'linebreak' },
    headStyles: { fillColor: [25, 44, 38] }, rowPageBreak: 'avoid',
    foot: r.total ? [[{ content: r.total.label, colSpan: r.columns.length - 1 },
      'LKR ' + r.total.value.toFixed(2)]] : [],
    footStyles: { fillColor: [218, 245, 168], textColor: [20, 40, 30] }, showFoot: 'lastPage',
    didDrawPage: ({ pageNumber }) => doc.setFontSize(8).text('FitPod Inventory   /   ' + pageNumber, 14, 204),
  });
  return doc.output('arraybuffer');
}

async function excel(r) {
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet(r.label, { views: [{state:'frozen', ySplit:4}] });
  const count = r.columns.length;
  sheet.addRow(['FitPod  /  ' + r.label]);
  sheet.addRow([subtitle(r)]);
  for (const n of [1,2]) sheet.mergeCells(n,1,n,count);
  sheet.getRow(1).font = {bold:true, size:16};
  sheet.getRow(1).height = 26;
  sheet.getRow(2).alignment = {wrapText:true};
  sheet.getRow(2).height = 36;
  sheet.getRow(4).values = headers(r);
  sheet.getRow(4).height = 22;
  sheet.getRow(4).eachCell(cell => {
    cell.fill = {type:'pattern', pattern:'solid', fgColor:{argb:'FF192C26'}};
    cell.font = {bold:true, color:{argb:'FFFFFFFF'}};
  });
  sheet.addRows(values(r));
  sheet.autoFilter = {from:{row:4,column:1},to:{row:4+r.rows.length,column:count}};
  r.columns.forEach(({key,header}, i) => {
    const col = sheet.getColumn(i+1);
    col.width = r.rows.reduce((w,row) => Math.max(w,Math.min(48,String(row[key] ?? '').length+3)), Math.max(19,header.length+4));
    col.eachCell((cell,n) => {
      if (n <= 4) return;
      cell.alignment = {wrapText:true, vertical:'top'};
      if (typeof cell.value === 'number' && header.includes('LKR')) cell.numFmt = '#,##0.00';
    });
  });
  if (r.total) {
    const total = sheet.addRow([r.total.label]);
    total.getCell(count).value = Number(r.total.value.toFixed(2));
    total.getCell(count).numFmt = '"LKR" #,##0.00';
    total.font = {bold:true};
  }
  return book.xlsx.writeBuffer();
}

export async function generateReports(format, reports) {
  if (format === 'pdf') return pdf(reports[0]);
  if (format === 'xlsx') return excel(reports[0]);
  const zip = new JSZip();
  for (const report of reports) {
    zip.file(report.key + '.pdf', pdf(report));
    zip.file(report.key + '.xlsx', await excel(report));
  }
  return zip.generateAsync({type:'uint8array'});
}

export async function downloadReports(format, reports, date) {
  const types = { pdf:'application/pdf', xlsx:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', zip:'application/zip' };
  const bytes = await generateReports(format, reports);
  const url = URL.createObjectURL(new Blob([bytes], {type:types[format]}));
  const link = document.createElement('a');
  link.href = url;
  link.download = `fitpod-${format === 'zip' ? 'all-reports' : reports[0].key}-${date}.${format}`;
  document.body.append(link);
  try { link.click(); } finally {
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  }
}
