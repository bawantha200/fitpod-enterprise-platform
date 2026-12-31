import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import JSZip from 'jszip';
import ExcelJS from 'exceljs';
import { generateReports } from '../src/staff/features/inventory-management/models/reportExport.js';

test('ZIP contains filtered Excel and PDF tables for every report including empty ones', async t => {
  const vite = await createServer({configFile:false,envDir:false,server:{middlewareMode:true,hmr:false},optimizeDeps:{noDiscovery:true}});
  t.after(() => vite.close());
  const {buildReport,REPORT_TYPES} = await vite.ssrLoadModule('/src/staff/features/inventory-management/viewmodels/useReports.js');
  const inventory = {
    materials:[{id:'a',name:'Milk',active:true,unit:'L',stock:5,minStock:1,unitCost:2}],
    purchases:[{id:'p',date:'2026-12-15',supplier:'Farm',lines:[{materialId:'a',qty:2,unitCost:3.21},{materialId:'b',qty:5,unitCost:1}]}],
    movements:[],wastage:[],
  };
  const reports = REPORT_TYPES.map(meta => ({...meta,scope:'Milk',period:'December',...buildReport(inventory,meta.key,'2026-12-01','2026-12-31','a')}));
  const {reportCSV} = await vite.ssrLoadModule('/src/staff/features/inventory-management/models/inventoryHelpers.js');
  const filtered = reports.find(r=>r.key==='purchases');
  assert.match(reportCSV(filtered.columns,filtered.rows),/"6.42"/);
  const stock = buildReport({...inventory,materials:[{...inventory.materials[0],unitCost:2.15}]},'stock');
  assert.equal(stock.total.value,10.75);
  const zip = await JSZip.loadAsync(await generateReports('zip',reports),{checkCRC32:true});
  assert.equal(Object.keys(zip.files).length,12);
  for (const r of reports) {
    const pdf = await zip.file(r.key+'.pdf').async('nodebuffer');
    assert.equal(pdf.toString('ascii',0,5),'%PDF-');
    const book = new ExcelJS.Workbook();
    await book.xlsx.load(await zip.file(r.key+'.xlsx').async('nodebuffer'));
    const sheet = book.worksheets[0];
    assert.equal(sheet.name,r.label);
    assert.equal(sheet.getCell('A4').value,r.columns[0].header);
    if (r.key==='purchases') assert.equal(sheet.getCell('F5').value,6.42);
  }
});
