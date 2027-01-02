import React, { useCallback, useMemo, useState } from 'react';
import { AppState, TouchableOpacity, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { detailReader } from '../../features/payments/topupDetails';
import Text from './AppText';

export function useTopupDetails(orderId) {
  const [result, setResult] = useState(null);
  const reader = useMemo(() => detailReader(setResult), []);
  const refresh = useCallback(() => reader.refresh(orderId), [reader,orderId]);
  useFocusEffect(useCallback(() => {
    refresh();
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') refresh();
      else reader.clear();
    });
    return () => { subscription.remove(); reader.clear(); };
  }, [reader,refresh]));
  return { result, refresh };
}

export function PaymentFields({ result, refresh }) {
  return <View className="my-3 w-full rounded-xl bg-[#171717] p-4">
    <Text className="font-bold text-white">Top-up payment details</Text>
    {!result && <Text className="text-gray-300">Checking payment…</Text>}
    {result?.error && <Text className="text-amber-200">{result.error}</Text>}
    {result?.fields?.map(([name,value]) => <View key={name} className="mt-2">
      <Text className="text-xs text-gray-400">{name}</Text>
      <Text selectable className="text-white">{value}</Text>
    </View>)}
    {result && <TouchableOpacity onPress={refresh} className="py-3">
      <Text className="font-bold text-[#B6FF00]">{result.error ? 'Retry' : 'Refresh details'}</Text>
    </TouchableOpacity>}
  </View>;
}

export default function TopupDetails({ orderId }) {
  const details = useTopupDetails(orderId);
  return <PaymentFields {...details}/>;
}
