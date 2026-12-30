// Served only by the disposable M05 browser test.
import React from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { staffRequest } from '../src/staff/auth/staffApi';
import { StaffSessionContext } from '../src/staff/auth/staffSessionContext';
import StaffInventoryProvider from '../src/staff/features/inventory-management/viewmodels/StaffInventoryProvider';
import Materials from '../src/staff/features/inventory-management/views/pages/RawMaterialsPage';

async function check() {
  const session = await staffRequest('/auth/me');
  createRoot(document.getElementById('root')).render(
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
  document.title = 'M05 verified';
}
check().catch(error => { document.title = 'Failed ' + error.message; });
