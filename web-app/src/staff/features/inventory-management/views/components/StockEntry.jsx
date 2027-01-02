import { useState } from 'react';
import useInventory from '../../viewmodels/useInventory';
import useInventorySave from '../../viewmodels/useInventorySave';
import { Button, Field, Modal, inputCls } from './ui';

export default function StockEntry({ material, item, ingredients, onClose }) {
  const { actions } = useInventory();
  const [requestId] = useState(() => crypto.randomUUID());
  const [quantity, setQuantity] = useState('');
  const [supplier, setSupplier] = useState(material?.supplier ?? '');
  const [cost, setCost] = useState(material?.unitCost ?? '');
  const { saving, failure, submit, dismiss } = useInventorySave(onClose);
  const positive = value => /^\d{1,9}(?:\.\d{1,3})?$/.test(value) && Number(value) > 0;
  const valid = material ? positive(quantity) && positive(cost) && supplier.trim()
    : /^\d+$/.test(quantity) && Number(quantity) > 0 && Number(quantity) <= 10000;
  const save = () => submit(() => material
    ? actions.restock({ id:material.id, qty:quantity, supplier, unitCost:cost, requestId })
    : actions.recordUsage(item.id, Number(quantity), ingredients, requestId));
  return <Modal title={material ? 'Restock ' + material.name : 'Record usage for ' + item.name}
    subtitle={material ? 'This creates a purchase receipt.' : 'Exclude paid Cafe orders. Their ingredients are already deducted.'}
    onClose={dismiss} footer={<>
      <Button disabled={saving} onClick={dismiss}>Cancel</Button>
      <Button variant="primary" disabled={saving || !valid} onClick={save}>Save</Button>
    </>}>
    <Field label={material ? 'Quantity (' + material.unit + ')' : 'Servings'}>
      <input className={inputCls} type="number" value={quantity} onChange={e=>setQuantity(e.target.value)} />
    </Field>
    {material && <>
      <Field label="Supplier"><input className={inputCls} maxLength={150} value={supplier} onChange={e=>setSupplier(e.target.value)} /></Field>
      <Field label="Unit cost (LKR)"><input className={inputCls} type="number" value={cost} onChange={e=>setCost(e.target.value)} /></Field>
    </>}
    {failure && <p role="alert">{failure}</p>}
  </Modal>;
}
