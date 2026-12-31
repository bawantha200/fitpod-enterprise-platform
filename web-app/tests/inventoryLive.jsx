// Served only by the disposable M05 browser test.
import React from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { staffRequest } from '../src/staff/auth/staffApi';
import { StaffSessionContext } from '../src/staff/auth/staffSessionContext';
import StaffInventoryProvider from '../src/staff/features/inventory-management/viewmodels/StaffInventoryProvider';
import Stock from '../src/staff/features/inventory-management/views/pages/StockPage';
import Materials from '../src/staff/features/inventory-management/views/pages/RawMaterialsPage';

async function check() {
  const session = await staffRequest('/auth/me');
  // Simulate a tab opened before the administrator granted adjustment access.
  session.permissions = session.permissions.filter(code=>code!=='inventory.stock.adjust');
  const root = createRoot(document.getElementById('root'));
  root.render(
    <React.StrictMode><MemoryRouter><StaffSessionContext.Provider value={{session}}>
      <StaffInventoryProvider page="materials"><Materials /></StaffInventoryProvider>
    </StaffSessionContext.Provider></MemoryRouter></React.StrictMode>
  );
  async function until(find) {
    for (let i = 0; i < 150; i++) {
      const result = find();
      if (result) return result;
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    throw new Error('UI timeout');
  }
  const trigger = await until(() => document.querySelector('[aria-label="Restock Protein"]'));
  trigger.click();
  const qty = await until(() => document.querySelector('dialog input[type="number"]'));
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(qty,'2');
  qty.dispatchEvent(new Event('input',{bubbles:true}));
  const save = await until(() => [...document.querySelectorAll('dialog button')].find(b=>b.textContent==='Save' && !b.disabled));
  save.click();
  await until(() => !document.querySelector('dialog[open]'));
  const data = await staffRequest('/inventory/samples/materials');
  if (data.materials.find(m=>m.name==='Protein')?.stock !== 3) throw new Error('Missing restock');
  root.render(<MemoryRouter initialEntries={[{pathname:'/staff/inventory/stock',state:{tab:'orders'}}]}>
    <StaffSessionContext.Provider value={{session}}>
      <StaffInventoryProvider page="stock"><Stock /></StaffInventoryProvider>
    </StaffSessionContext.Provider>
  </MemoryRouter>);
  await until(() => ['#101','#102','Mint shake'].every(text=>document.body.innerText.includes(text)));
  if (document.body.innerText.includes('#103')) throw new Error('Cancelled order shown');
  const button = label => [...document.querySelectorAll('button')].find(b=>b.textContent.trim()===label && !b.disabled);
  (await until(()=>button('Current stock'))).click();
  const adjust = await until(()=>[...document.querySelectorAll('tr')].find(row=>row.innerText.includes('Protein'))
    ?.querySelector('button:not(:disabled)'));
  adjust.click();
  const input = await until(()=>document.querySelector('dialog input[type="number"]'));
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,'2');
  input.dispatchEvent(new Event('input',{bubbles:true}));
  await until(()=>document.querySelector('dialog')?.innerText.includes('5 scoop'));
  (await until(()=>button('Save adjustment'))).click();
  await until(()=>!document.querySelector('dialog[open]'));
  const stock = await staffRequest('/inventory/samples/stock');
  if (stock.materials.find(m=>m.name==='Protein')?.stock !== 5) throw new Error('Adjustment missing');
  document.title = 'M05 verified';
}
check().catch(error => { document.title = 'Failed ' + error.message; });
