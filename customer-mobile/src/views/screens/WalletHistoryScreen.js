import { getAccessPassStatus } from '../../utils/accessPassStatus';
import React, { useCallback, useState } from 'react';
import {
  ActivityIndicator,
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

const WalletHistoryScreen = ({ navigation }) => {
  const [transactions, setTransactions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadTransactions = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const response = await apiClient.get('/wallet/transactions?limit=100');
      setTransactions(response.data?.data?.transactions || []);
    } catch (requestError) {
      setError(
        requestError.response?.data?.message || 'Could not load transaction history.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadTransactions();
    }, [loadTransactions])
  );

  const formatPrice = (value) =>
    `Rs. ${Number(value || 0).toLocaleString('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;

  const viewAccessPass = async (bookingId) => {
    try {
      const response = await apiClient.get(`/bookings/${bookingId}`);
      const booking = response.data?.data;
      if (!booking) throw new Error('Could not load this booking.');

      navigation.navigate('AccessPass', {
        bookingId: booking.id,
        guestName: 'FitPod member',
        otp: booking.access_passcode || '',
        passcodeStatus: booking.passcode_mode || 'DEMO_ONLY',
        validOn: new Date(booking.start_time).toLocaleDateString('en-LK'),
        accessTime: `${new Date(booking.start_time).toLocaleTimeString('en-LK', { hour: '2-digit', minute: '2-digit' })} – ${new Date(booking.end_time).toLocaleTimeString('en-LK', { hour: '2-digit', minute: '2-digit' })}`,
        duration: booking.booking_type,
        status: getAccessPassStatus(booking),
      });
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
      edges={['top', 'left', 'right']}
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
              Your latest wallet activity.
            </Text>
          </View>

          {loading ? (
            <View className="items-center py-10">
              <ActivityIndicator color={GREEN} />
            </View>
          ) : null}

          {error ? (
            <View className="mx-6 mb-4 flex-row items-center justify-between rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3">
              <Text className="mr-3 flex-1 text-xs text-red-200">{error}</Text>
              <TouchableOpacity onPress={loadTransactions}>
                <Text className="text-xs font-bold text-white">Retry</Text>
              </TouchableOpacity>
            </View>
          ) : null}

          {!loading && !error && transactions.length === 0 ? (
            <View className="mx-6 rounded-[20px] border border-[#262626] bg-[#111111] px-6 py-10">
              <Text className="text-center text-sm text-gray-400">
                No wallet transactions yet.
              </Text>
            </View>
          ) : null}

          {transactions.map((item, index) => {
            const isCredit = item.type === 'credit';
            const Icon = isCredit ? ArrowDownLeft : ArrowUpRight;
            const date = item.createdAt
              ? new Date(item.createdAt).toLocaleString('en-LK', {
                  dateStyle: 'medium',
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
                    {isCredit ? '+' : '−'} {formatPrice(item.amount)}
                  </Text>
                </View>

                <Text className="ml-14 mt-2 text-[11px] text-gray-500">
                  {item.referenceId || item.id} · {item.status}
                </Text>
                <View className="ml-14 mt-3 flex-row items-center justify-between">
                  <Text className="text-[11px] text-gray-500">
                    Balance after transaction
                  </Text>
                  <Text className="text-xs font-semibold text-gray-300">
                    {formatPrice(item.balanceAfter)}
                  </Text>
                </View>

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
        </ScrollView>
      </View>
    </SafeAreaView>
  );
};

export default WalletHistoryScreen;
