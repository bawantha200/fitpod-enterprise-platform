import TopupDetails from '../components/TopupDetails';
import { paymentLabel } from '../../features/payments/paymentStatus';
import { CafeRefundDetail } from './CafeCancellation';
import React, { useCallback, useRef, useState } from 'react';
import {
  ActivityIndicator, TextInput,
  Alert,
  ScrollView,
  StatusBar,
  TouchableOpacity,
  View,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ArrowDownLeft, ArrowLeft, ArrowUpRight } from 'lucide-react-native';
import Text from '../components/AppText';
import apiClient from '../../services/api/apiClient';

const GREEN = '#B6FF00';
const BACKGROUND = '#000000';
const WHITE = '#FFFFFF';

const WalletHistoryScreen = ({ navigation, route }) => {
  const initial = { kind: route.params?.kind || 'all', search: route.params?.reference || '', method:'all', status:'all', from:'', to:'' };
  const [draft, setDraft] = useState(initial);
  const [filters, apply] = useState(initial);
  const [expanded, expand] = useState(route.params?.reference);
  const [visible, setTransactions] = useState([]);
  const [cursor, setCursor] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const revision = useRef(0);
  const loadTransactions = useCallback(async (next = null) => {
    const version = ++revision.current;
    setLoading(true);
    setError('');
    if (!next) { setTransactions([]); setCursor(null); }
    try {
      const response = await apiClient.get('/wallet/transactions', {
        params: { ...filters, page:1, limit:25, cursor:next || undefined }, timeout:12000,
      });
      if (revision.current !== version) return;
      const data = response.data?.data;
      if (!response.data?.success || !Array.isArray(data?.transactions)) throw new Error();
      const rows = data.transactions.map(({id,type,kind,method,referenceId,paymentReference,bookingId,cafeOrderId,title,createdAt,amount,status,posted}) =>
        ({id,type,kind,method,referenceId,paymentReference,bookingId,cafeOrderId,title,createdAt,amount,status,posted}));
      setTransactions(previous => next ? [...previous,...rows] : rows);
      setCursor(data.nextCursor);
    } catch {
      if (revision.current === version) setError('Activity unavailable. Check dates and retry.');
    } finally {
      if (revision.current === version) setLoading(false);
    }
  }, [filters]);
  useFocusEffect(useCallback(() => {
    loadTransactions();
    return () => { revision.current++; };
  }, [loadTransactions]));

  const formatPrice = (value) =>
    value == null || !Number.isFinite(Number(value)) ? "Unavailable" : `Rs. ${Number(value).toLocaleString('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;

  const viewAccessPass = async (bookingId) => {
    try {
      const response = await apiClient.get(`/bookings/${bookingId}`);
      const booking = response.data?.data;
      if (!booking) throw new Error('Could not load this booking.');

      navigation.navigate('AccessPass', { bookingId: booking.id });
    } catch (requestError) {
      Alert.alert(
        'Access pass unavailable',
        requestError.response?.data?.message || requestError.message
      );
    }
  };

  return (
    <SafeAreaView
      style={{ flex: 1, backgroundColor: BACKGROUND }}
      edges={['top', 'bottom', 'left', 'right']}
    >
      <StatusBar barStyle="light-content" backgroundColor={BACKGROUND} />
      <View className="flex-1 bg-black">
        <ScrollView
          style={{ flex: 1, backgroundColor: BACKGROUND }}
          contentContainerStyle={{ paddingBottom: 32 }}
          showsVerticalScrollIndicator={false}
        >
          <View className="flex-row items-center justify-between px-6 pt-4">
            <TouchableOpacity
              className="h-10 w-10 items-center justify-center rounded-full bg-[#1A1A1A]"
              onPress={() => navigation.goBack()}
              activeOpacity={0.85}
            >
              <ArrowLeft size={21} color={WHITE} strokeWidth={1.8} />
            </TouchableOpacity>
            <Text className="text-xl font-bold text-white">FitPod</Text>
            <View className="h-10 w-10" />
          </View>

          <View className="px-6 pb-6 pt-9">
            <Text className="text-[32px] font-extrabold text-white">
              Transaction history.
            </Text>
            <Text className="mt-2 text-sm text-gray-400">
              Latest first. Times in Colombo. Card attempts are not Wallet entries.
            </Text>
          </View>

          <View className="mx-6 mb-4 gap-3">
            {Object.entries({kind:['all','topup','booking','cafe','refund','credit','debit','card'],
              method:['all','WALLET','PAYHERE'], status:['all','success','pending','failed','cancelled','expired','refunded']}).map(([field, choices]) =>
              <View key={field} className="flex-row flex-wrap gap-2">
                {choices.map(choice => <TouchableOpacity key={choice} accessibilityRole="button"
                  accessibilityState={{selected:draft[field] === choice}}
                  onPress={() => setDraft({...draft,[field]:choice})}
                  className="rounded-full bg-[#202020] px-3 py-2">
                  <Text style={{color:draft[field] === choice ? GREEN : WHITE}}>{choice === 'all' ? (field === 'kind' ? 'All activity' : field === 'method' ? 'All methods' : 'All statuses') : choice}</Text>
                </TouchableOpacity>)}
              </View>)}
            {['search','from','to'].map(field => <TextInput key={field} accessibilityLabel={field}
              className="rounded-xl bg-[#171717] p-3 text-white" placeholderTextColor="#aaa"
              placeholder={field === 'search' ? 'Search reference' : field + ' YYYY-MM-DD'}
              value={draft[field]} onChangeText={v => setDraft({...draft,[field]:v})} />)}
            <TouchableOpacity className="rounded-xl bg-[#B6FF00] p-3" onPress={() => apply({...draft})}>
              <Text className="text-center font-bold text-black">Apply filters</Text>
            </TouchableOpacity>
          </View>
          {loading ? (
            <View className="items-center py-10">
              <ActivityIndicator color={GREEN} />
            </View>
          ) : null}

          {error ? (
            <View className="mx-6 mb-4 flex-row items-center justify-between rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3">
              <Text className="mr-3 flex-1 text-xs text-red-200">{error}</Text>
              <TouchableOpacity onPress={() => loadTransactions(cursor)}>
                <Text className="text-xs font-bold text-white">Retry</Text>
              </TouchableOpacity>
            </View>
          ) : null}

          {!loading && !error && visible.length === 0 ? (
            <View className="mx-6 rounded-[20px] border border-[#262626] bg-[#111111] px-6 py-10">
              <Text className="text-center text-sm text-gray-400">
                No matching activity in the latest records.
              </Text>
            </View>
          ) : null}

          {visible.map((item, index) => {
            const isExpanded = expanded === item.id || (!!expanded && expanded === item.referenceId);
            const isCredit = item.type === 'credit';
            const receiptId = item.bookingId || (isCredit && item.title === 'Booking cancellation refund' &&
              /^[a-f0-9-]{36}$/i.test(item.referenceId) ? item.referenceId : null);
            const Icon = isCredit ? ArrowDownLeft : ArrowUpRight;
            const date = item.createdAt
              ? new Date(item.createdAt).toLocaleString('en-LK', {
                  timeZone:'Asia/Colombo', dateStyle: 'medium',
                  timeStyle: 'short',
                })
              : 'Date unavailable';

            return (
              <View
                key={item.id || item.referenceId || `${item.createdAt}-${index}`}
                className="mx-6 mb-3 rounded-[20px] border border-[#262626] bg-[#111111] p-4"
              >
                <View className="flex-row items-center">
                  <View
                    className={`mr-3 h-11 w-11 items-center justify-center rounded-full ${
                      isCredit ? 'bg-[#B6FF00]/10' : 'bg-[#262626]'
                    }`}
                  >
                    <Icon size={18} color={isCredit ? GREEN : WHITE} strokeWidth={1.8} />
                  </View>
                  <View className="flex-1">
                    <Text className="text-sm font-bold text-white">
                      {item.title || 'Wallet transaction'}
                    </Text>
                    <Text className="mt-1 text-xs text-gray-500">{date}</Text>
                  </View>
                  <Text
                    className={`text-sm font-bold ${
                      isCredit ? 'text-[#B6FF00]' : 'text-white'
                    }`}
                  >
                    {item.posted ? (isCredit ? '+' : '-') : ''} {formatPrice(item.amount)}
                  </Text>
                </View>

                <Text className="ml-14 mt-2 text-[11px] text-gray-500">
                  {item.referenceId || item.id} · {paymentLabel(item.status)}
                </Text>
                <TouchableOpacity className="ml-14 py-3" onPress={() => expand(isExpanded ? null : item.id)}>
                  <Text className="font-bold text-[#B6FF00]">{isExpanded ? 'Hide details' :
                    item.kind === 'topup' && item.posted ? 'Top-up receipt' : 'Transaction details'}</Text>
                </TouchableOpacity>
                {isExpanded && <View className="rounded-xl bg-black p-3">
                  <Text className="text-white">{item.posted ? 'Wallet entry' : 'Payment activity'} / {item.kind} / {item.method}</Text>
                  {[['Transaction',item.id],['Reference',item.referenceId],['Payment',item.paymentReference],
                    ['Pod booking',item.bookingId],['Cafe order',item.cafeOrderId]].map(([label,value]) =>
                    value ? <Text key={label} selectable className="mt-2 text-gray-300">{label}: {value}</Text> : null)}
                  {item.kind === 'topup' && <TopupDetails key={item.id} orderId={item.referenceId}/>}
                  {item.cafeOrderId && item.method === 'PAYHERE' && <CafeRefundDetail key={item.id} transaction={item} />}
                  {item.kind === 'refund' && item.posted && <Text className="mt-2 text-[#B6FF00]">Refund credited to Wallet</Text>}
                </View>}

                {receiptId && item.status === 'success' &&
                  <TouchableOpacity className="ml-14 mt-3 py-2" onPress={() => navigation.navigate('BookingReceipt', { bookingId: receiptId })}>
                    <Text className="font-bold text-[#B6FF00]">Payment details & receipt</Text>
                  </TouchableOpacity>}
                {item.bookingId && item.status === 'success' ? (
                  <TouchableOpacity
                    className="ml-14 mt-3 self-start rounded-lg border border-[#B6FF00]/40 px-3 py-2"
                    onPress={() => viewAccessPass(item.bookingId)}
                    activeOpacity={0.8}
                  >
                    <Text className="text-xs font-bold text-[#B6FF00]">
                      View access pass
                    </Text>
                  </TouchableOpacity>
                ) : null}
              </View>
            );
          })}
          {cursor && !loading && !error && <TouchableOpacity className="py-4" onPress={() => loadTransactions(cursor)}>
            <Text className="text-center font-bold text-[#B6FF00]">Load more</Text>
          </TouchableOpacity>}
        </ScrollView>
      </View>
    </SafeAreaView>
  );
};

export default WalletHistoryScreen;
