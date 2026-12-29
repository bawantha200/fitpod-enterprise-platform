import React, { useEffect, useRef, useState } from 'react';
import { Modal, ScrollView, TouchableOpacity } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Text from '../components/AppText';
import api from '../../services/cafeOrderApi';
import { cancellationInfo, cancellationReasons } from '../../models/cancellation';

export default function CafeCancellation({ order, reload }) {
  const [preview, setPreview] = useState(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const lock = useRef(false);
  const info = cancellationInfo(preview || order);
  function close() {
    if (lock.current) return;
    setPreview(null);
    setFailed(false);
    setReason('');
    if (failed) reload();
  }
  async function confirm() {
    if (!preview || !reason || lock.current || failed) return;
    lock.current = true;
    setBusy(true);
    try {
      const result = await api.cancelCustomerOrder(preview, reason);
      if (result.id !== preview.id || result.status !== 'cancelled') throw new Error();
      setPreview(null);
      reload();
    } catch {
      setFailed(true);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  const warning = 'Cancellation could not be confirmed. Refresh the order before trying again.';

  if (!info.summary) return info.message ? <Text className="my-3 text-white">{info.message}</Text> : null;
  return <>
    <TouchableOpacity accessibilityRole="button" className="mb-4 min-h-12 justify-center items-center rounded-xl border border-[#B6FF00]"
      onPress={() => setPreview(order)}><Text className="font-bold text-[#B6FF00]">Cancel Order</Text></TouchableOpacity>
    {preview && <Modal animationType="slide" onRequestClose={close}>
      <SafeAreaView style={{ flex:1, backgroundColor:'#121212' }}>
        <ScrollView contentContainerStyle={{ padding:20 }}>
          <Text className="mb-4 text-xl font-bold text-white">Cancel order #{preview.orderNumber}?</Text>
          {preview.items.map((item,i) => <Text className="text-white" key={i}>{item.quantity} x {item.name}</Text>)}
          <Text className="mt-4 text-white">Total {info.summary}</Text>
          <Text className="my-4 text-[#B6FF00]">{info.refund}</Text>
          <Text className="text-white">{failed ? warning : 'Cancellation reason'}</Text>
          {!failed && cancellationReasons.map(value => <TouchableOpacity key={value} disabled={busy}
            accessibilityRole="radio" accessibilityState={{checked:reason === value}} onPress={() => setReason(value)}
            className="min-h-12 justify-center border-b border-[#393939]">
            <Text style={{color:reason === value ? '#B6FF00' : 'white'}}>{reason === value ? '(+) ' : '( ) '}{value}</Text>
          </TouchableOpacity>)}
          <TouchableOpacity className="mt-4 min-h-12 justify-center items-center" disabled={busy} onPress={close}>
            <Text className="text-white">{failed ? 'Refresh order' : 'Keep Order'}</Text>
          </TouchableOpacity>
          {!failed && <TouchableOpacity className="min-h-12 rounded-xl bg-[#B6FF00] justify-center items-center"
            style={{opacity:reason && !busy ? 1 : 0.45}} onPress={confirm} disabled={!reason || busy}>
            <Text className="text-black font-bold">{busy ? 'Cancelling...' : 'Confirm Cancellation'}</Text>
          </TouchableOpacity>}
        </ScrollView>
      </SafeAreaView>
    </Modal>}
  </>;
}

export function CafeRefundDetail({ transaction }) {
  const [message, setMessage] = useState('');
  const { cafeOrderId, referenceId } = transaction;
  useEffect(() => {
    if (!cafeOrderId || !referenceId) return;
    let stopped = false;
    let timer;
    async function check() {
      try {
        const data = await api.getCustomerOrder(cafeOrderId);
        if (stopped || data.id !== cafeOrderId || data.paymentReference !== referenceId) return;
        setMessage(data.status === 'cancelled' ? cancellationInfo(data).message : '');
        if (['REFUND_REQUESTED','REFUND_PENDING','REFUND_PROCESSING'].includes(data.cardRefundStatus)) {
          timer = setTimeout(check, 15000);
        }
      } catch {
        if (!stopped) setMessage('Refund status unavailable. Check My Orders.');
      }
    }
    check();
    return () => { stopped = true; clearTimeout(timer); };
  }, [cafeOrderId, referenceId]);
  return message ? <Text className="mt-2 text-[#B6FF00]">{message}</Text> : null;
}
