import React, { useEffect, useState } from 'react';
import { ScrollView, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Text from '../components/AppText';
import api from '../../services/api/apiClient';
import { bookingReceipt } from '../../features/booking/receipt.cjs';

const time = value => Number.isFinite(Date.parse(value))
  ? new Date(value).toLocaleString('en-GB', { timeZone: 'Asia/Colombo' }) : null;

export default function BookingReceiptScreen({ route, navigation }) {
  const id = route.params?.bookingId;
  const [receipt, setReceipt] = useState(undefined);
  const [attempt, retry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setReceipt(undefined);
    api.get('/bookings/' + encodeURIComponent(id), { signal: controller.signal, timeout: 10000 })
      .then(({ data }) => {
        if (!controller.signal.aborted) setReceipt(data.success ? bookingReceipt(data.data, id) : null);
      }).catch(() => { if (!controller.signal.aborted) setReceipt(null); });
    return () => controller.abort();
  }, [id, attempt]);
  const r = receipt;
  return <SafeAreaView className="flex-1 bg-black">
    <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 48 }}>
      <TouchableOpacity onPress={() => navigation.goBack()} className="py-4">
        <Text className="font-bold text-[#B6FF00]">Back</Text>
      </TouchableOpacity>
      <Text className="text-2xl font-bold text-white">Payment receipt</Text>
      {r ? <View className="mt-5 rounded-2xl bg-[#171717] p-5">
        <Text className="text-xl font-bold text-[#B6FF00]">{r.group ? 'Your share paid' : 'Paid'} · LKR {r.amount}</Text>
        <Text className="mt-2 text-gray-400">All times in Colombo</Text>
        {[
          ['Booking reference', id], ['Transaction reference', r.reference], ['Pod', r.pod],
          ['Start', time(r.start)], ['End', time(r.end)], ['Duration', r.duration],
          ['Method', r.method === 'PAYHERE' ? 'PayHere' : 'FitPod Wallet'], ['Payment date', time(r.paid)],
          ...(r.refund ? [[r.refund.card ? 'Refund to original payment method' : 'Credited to Wallet', 'LKR ' + r.amount],
            ...(r.refund.card ? [['Refund status', r.refund.status.replaceAll('_', ' ')]] : []),
            ...(r.refund.credited ? [['Refund date', time(r.refund.credited)]] : []),
            ['Refund reference', r.refund.reference]] : []),
        ].map(([label, value]) => <View key={label} className="mt-4">
          <Text className="text-xs text-gray-400">{label}</Text>
          <Text selectable className="mt-1 text-white">{value || 'Not available'}</Text>
        </View>)}
      </View> : <Text className="mt-5 text-white">{r === undefined ? 'Checking payment…' : 'Receipt unavailable. Payment could not be verified.'}</Text>}
      {r === null && <TouchableOpacity onPress={() => retry(n => n + 1)} className="py-4">
        <Text className="text-[#B6FF00]">Try again</Text>
      </TouchableOpacity>}
    </ScrollView>
  </SafeAreaView>;
}
