import AddMoneyModal from '../components/AddMoneyModal';
import useWalletViewModel from '../../viewmodels/useWalletViewModel';
import React from 'react';
import Text from '../components/AppText';
import {
  View,
  ScrollView,
  TouchableOpacity,
  StatusBar,
  ActivityIndicator,
  Alert,
} from 'react-native';

import {
  SafeAreaView,
  useSafeAreaInsets,
} from 'react-native-safe-area-context';

import {
  ArrowLeft,
  CreditCard,
  Wallet,
  CalendarDays,
  Clock,
  CheckCircle2,
  XCircle,
} from 'lucide-react-native';

import useBookingPayment from '../../features/booking/useBookingPayment';

const GREEN = '#B6FF00';
const WHITE = '#FFFFFF';
const GREY = '#999999';

const PaymentScreen = ({ navigation, route }) => {
  const funds = useWalletViewModel(navigation, false, true);
  const insets = useSafeAreaInsets();
  const {
    booking, paymentMethod, totalPrice, duration, hourlyRate, endTime, formattedDate,
    loading, loadingMessage, paymentMessage, cancelling, bookingHoldId, remainingSeconds, holdState,
    holdDurationSeconds, walletInactive, walletBalance, balanceLoading, hasSufficientBalance,
    remainingBalance, canConfirmPayment, returnToBooking, cancelBooking, handleConfirmPayment,
    selectPaymentMethod, checkPaymentStatus,
  } = useBookingPayment({ navigation, route });
  const verifyingPayment = holdState === 'payment_pending';

  const podName =
    booking.selectedPod?.name || 'FitPod Private Fitness Pod';

  const bookingType = booking.bookingType || 'Individual';

  const selectedTime = booking.selectedTime || '--:--';

  const confirmCancelBooking = () => {
    if (cancelling) return;
    Alert.alert(
      'Cancel booking',
      'Are you sure you want to cancel this booking?',
      [
        { text: 'Keep Booking', style: 'cancel' },
        { text: 'Yes, Cancel', style: 'destructive', onPress: cancelBooking },
      ]
    );
  };

  return (
    <SafeAreaView
      style={{ flex: 1, backgroundColor: '#000000' }}
      edges={['top', 'left', 'right']}
    >
      <StatusBar barStyle="light-content" backgroundColor="#000000" />

      <View className="flex-1 bg-black">

        {/* Header */}
        <View className="flex-row items-center justify-between px-5 py-4 border-b border-[#252525]">

          <TouchableOpacity
            className="w-10 h-10 rounded-full bg-[#1C1C1C] items-center justify-center"
            onPress={() => navigation.goBack()}
            activeOpacity={0.7}
          >
            <ArrowLeft size={23} color={WHITE} />
          </TouchableOpacity>

          <View className="flex-1 items-center">
            <Text className="text-white text-lg font-bold">
              Payments
            </Text>
          </View>

          <Text className="text-[#B6FF00] text-base font-extrabold">
            .FitPod
          </Text>
        </View>

        <ScrollView
          style={{ flex: 1, backgroundColor: '#000000' }}
          contentContainerStyle={{
            paddingHorizontal: 20,
            paddingTop: 22,
            paddingBottom: 20,
          }}
          showsVerticalScrollIndicator={false}
        >

          <Text className="text-white text-3xl font-extrabold mb-2">
            One step to your space.
          </Text>

          <Text className="text-[#999999] text-sm leading-6 mb-7">
            Review your booking and choose how you want to pay.
          </Text>

          {/* Countdown follows the backend hold expiry and stays with this booking. */}
          <View className="bg-[#171717] border border-[#303030] rounded-2xl px-4 py-3 mb-5">
            <View className="flex-row items-center justify-between">
              <View className="flex-row items-center">
                <Clock size={17} color={remainingSeconds < 60 ? '#FFB020' : GREEN} />
                <Text className="text-white text-xs font-semibold ml-2">
                  {holdState === 'expired' ? 'Reservation expired' : holdState === 'payment_pending' ? 'Payment verification' : 'Reservation held'}
                </Text>
              </View>
              {holdState === 'active' && (
                <Text className={`text-lg font-extrabold ${remainingSeconds < 60 ? 'text-[#FFB020]' : 'text-[#B6FF00]'}`}>
                  {`${String(Math.floor(remainingSeconds / 60)).padStart(2, '0')}:${String(remainingSeconds % 60).padStart(2, '0')}`}
                </Text>
              )}
            </View>
            {holdState === 'active' ? (
              <View className="h-1 rounded-full bg-[#303030] mt-2 overflow-hidden">
                <View style={{ height: '100%', width: `${Math.min(100, Math.max(0, (remainingSeconds / holdDurationSeconds) * 100))}%`, backgroundColor: remainingSeconds < 60 ? '#FFB020' : GREEN }} />
              </View>
            ) : (
              <Text className="text-[#A0A0A0] text-xs leading-5 mt-1">
                {holdState === 'payment_pending'
                  ? 'PayHere is still verifying this transaction. The booking is not confirmed until the server verifies payment.'
                  : 'Select another available time to continue.'}
              </Text>
            )}
          </View>

          {paymentMessage && (
            <View className="bg-[#261919] border border-[#663030] rounded-xl p-3 mb-5">
              <Text className="text-red-300 text-xs leading-5">{paymentMessage}</Text>
            </View>
          )}

          {/* Booking Summary */}
          <View className="mb-7">

            <Text className="text-white text-xs font-bold tracking-widest mb-4">
              BOOKING SUMMARY
            </Text>

            <View className="bg-[#151515] border border-[#303030] rounded-2xl p-4">

              {/* Pod Information */}
              <View className="flex-row items-center mb-4">

                <View className="w-12 h-12 rounded-xl bg-[#252525] items-center justify-center mr-3">
                  <Text className="text-[#B6FF00] text-base font-extrabold">
                    FP
                  </Text>
                </View>

                <View className="flex-1">
                  <Text className="text-white text-base font-bold">
                    {podName}
                  </Text>

                  <Text className="text-[#999999] text-xs mt-1">
                    {bookingType} · {duration} {duration === 1 ? 'hour' : 'hours'}
                  </Text>
                </View>

              </View>

              <View className="h-px bg-[#303030] mb-4" />

              {/* Date */}
              <View className="flex-row items-center justify-between mb-4">

                <View className="flex-row items-center">
                  <CalendarDays size={17} color={GREY} />
                  <Text className="text-[#999999] text-sm ml-2">
                    Date
                  </Text>
                </View>

                <Text className="text-white text-sm font-semibold">
                  {formattedDate}
                </Text>

              </View>

              {/* Time */}
              <View className="flex-row items-center justify-between mb-4">

                <View className="flex-row items-center">
                  <Clock size={17} color={GREY} />
                  <Text className="text-[#999999] text-sm ml-2">
                    Time
                  </Text>
                </View>

                <Text className="text-white text-sm font-semibold">
                  {selectedTime} – {endTime}
                </Text>

              </View>

              <View className="h-px bg-[#303030] mb-4" />

              {/* Price */}
              <View className="flex-row items-center justify-between mb-4">

                <Text className="text-[#999999] text-sm">
                  {!Number.isFinite(hourlyRate) || booking.hourlyRateKnown === false
                    ? 'Rental amount'
                    : `${duration} ${duration === 1 ? 'hour' : 'hours'} × Rs. ${hourlyRate.toLocaleString('en-LK')}`}
                </Text>

                <Text className="text-white text-sm font-semibold">
                  {totalPrice > 0 ? 'Rs. ' + totalPrice.toLocaleString('en-LK') : 'Amount unavailable'}
                </Text>

              </View>

              {/* Total */}
              <View className="flex-row items-center justify-between">
                <Text className="text-white text-sm font-bold tracking-widest">
                  TOTAL
                </Text>

                <Text className="text-[#B6FF00] text-xl font-extrabold">
                  {totalPrice > 0 ? 'Rs. ' + totalPrice.toLocaleString('en-LK') : 'Amount unavailable'}
                </Text>
              </View>

            </View>
          </View>

          {/* Payment Methods */}
          <View className="mb-7">

            <Text className="text-white text-xs font-bold tracking-widest mb-4">
              PAYMENT METHOD
            </Text>

            {/* PayHere */}
            <TouchableOpacity
              className={`flex-row items-center border rounded-2xl p-4 mb-3 ${
                paymentMethod === 'PAYHERE'
                  ? 'border-[#B6FF00] bg-[#191F0C]'
                  : 'border-[#303030] bg-[#151515]'
              }`}
              disabled={loading || cancelling || holdState !== 'active'}
              onPress={() => {
                selectPaymentMethod('PAYHERE');
              }}
              activeOpacity={0.8}
            >

              <View className="w-11 h-11 rounded-xl bg-[#252525] items-center justify-center mr-3">
                <CreditCard size={22} color={WHITE} />
              </View>

              <View className="flex-1">
                <Text className="text-white text-sm font-bold">
                  PayHere Card Payment
                </Text>

                <Text className="text-[#999999] text-xs mt-1">
                  Pay securely by debit or credit card
                </Text>
              </View>

              <View className={`w-5 h-5 rounded-full border-2 items-center justify-center ${
                paymentMethod === 'PAYHERE'
                  ? 'border-[#B6FF00]'
                  : 'border-[#777777]'
              }`}>
                {paymentMethod === 'PAYHERE' && (
                  <View className="w-2.5 h-2.5 rounded-full bg-[#B6FF00]" />
                )}
              </View>

            </TouchableOpacity>

            {/* Wallet */}
            <TouchableOpacity
              className={`flex-row items-center border rounded-2xl p-4 ${
                paymentMethod === 'WALLET'
                  ? 'border-[#B6FF00] bg-[#191F0C]'
                  : 'border-[#303030] bg-[#151515]'
              }`}
              disabled={walletInactive || loading || cancelling || holdState !== 'active'}
              onPress={() => {
                selectPaymentMethod('WALLET');
              }}
              activeOpacity={0.8}
            >

              <View className="w-11 h-11 rounded-xl bg-[#252525] items-center justify-center mr-3">
                <Wallet size={22} color={GREEN} />
              </View>

              <View className="flex-1">
                <Text className="text-white text-sm font-bold">
                  In-App Wallet
                </Text>

                <Text className="text-[#999999] text-xs mt-1">
                  {balanceLoading
                    ? 'Loading balance...'
                    : walletBalance == null ? 'Balance unavailable' : `Balance: Rs. ${walletBalance.toLocaleString('en-LK')}`}
                </Text>

                {!balanceLoading && walletBalance != null && !hasSufficientBalance && (
                  <Text className="text-red-400 text-xs mt-2">
                    Insufficient balance
                  </Text>
                )}
              </View>

              <View className={`w-5 h-5 rounded-full border-2 items-center justify-center ${
                paymentMethod === 'WALLET'
                  ? 'border-[#B6FF00]'
                  : 'border-[#777777]'
              }`}>
                {paymentMethod === 'WALLET' && (
                  <View className="w-2.5 h-2.5 rounded-full bg-[#B6FF00]" />
                )}
              </View>

            </TouchableOpacity>

            {walletInactive && <Text className="text-amber-200">Wallet inactive. Wallet payments are unavailable. Choose card payment.</Text>}
            {!walletInactive && paymentMethod === 'WALLET' && walletBalance != null && !hasSufficientBalance &&
              <TouchableOpacity disabled={loading || cancelling || holdState !== 'active'} onPress={funds.handleAddMoney} className="py-4">
                <Text className="text-center font-bold text-[#B6FF00]">Top Up Wallet</Text>
              </TouchableOpacity>}
            {funds.addMoney.visible && <AddMoneyModal {...funds.addMoney}/>}
            {/* Remaining Balance */}
            {!walletInactive && paymentMethod === 'WALLET' && !balanceLoading && hasSufficientBalance && (
              <View className="bg-[#151515] border border-[#303030] rounded-xl p-4 mt-3">

                <Text className="text-[#999999] text-xs mb-2">
                  Wallet balance after payment
                </Text>

                <Text className="text-[#B6FF00] text-lg font-extrabold">
                  Rs. {remainingBalance.toLocaleString('en-LK')}
                </Text>

              </View>
            )}

          </View>

        </ScrollView>

        {holdState === 'expired' && (
          <TouchableOpacity onPress={returnToBooking} className="mx-5 mb-2 rounded-xl border border-[#B6FF00] py-3 items-center">
            <Text className="text-[#B6FF00] font-bold">Select another time</Text>
          </TouchableOpacity>
        )}

        {/* Bottom Confirm Button */}
        <View
          style={{
            paddingHorizontal: 20,
            paddingTop: 12,
            paddingBottom: insets.bottom + 8,
            backgroundColor: '#000000',
            borderTopWidth: 1,
            borderTopColor: '#303030',
          }}
        >

          <TouchableOpacity
            className={`h-14 rounded-xl flex-row items-center justify-center ${
              (canConfirmPayment || verifyingPayment) && !loading ? 'bg-[#B6FF00]' : 'bg-[#555555]'
            }`}
            onPress={verifyingPayment ? checkPaymentStatus : handleConfirmPayment}
            activeOpacity={0.85}
            disabled={(!canConfirmPayment && !verifyingPayment) || loading || cancelling}
          >
            {loading ? (
              <>
                <ActivityIndicator color="#000000" />
                <Text className="ml-2 text-sm font-extrabold text-black">{loadingMessage}</Text>
              </>
            ) : (
              <>
                <Text className="text-black text-sm font-extrabold mr-2">
                  {verifyingPayment ? 'Check payment status' : paymentMessage ? 'Retry Payment' : 'Confirm Payment'}
                </Text>

                <CheckCircle2 size={20} color="#000000" />
              </>
            )}
          </TouchableOpacity>

          {bookingHoldId && holdState !== 'cancelled' && !verifyingPayment && (
            <TouchableOpacity
              className="h-11 rounded-xl flex-row items-center justify-center border border-[#8F3A3A] mt-3"
              onPress={confirmCancelBooking}
              disabled={cancelling || loading || holdState === 'payment_pending'}
              activeOpacity={0.8}
            >
              {cancelling ? (
                <ActivityIndicator color="#F87171" />
              ) : (
                <>
                  <XCircle size={17} color="#F87171" />
                  <Text className="text-red-300 text-xs font-semibold ml-2">Cancel Booking</Text>
                </>
              )}
            </TouchableOpacity>
          )}

          <Text className="text-[#777777] text-[10px] text-center leading-4 mt-3">
            Only the pod rental is included. Cafe items are not included
            in this payment.
          </Text>

        </View>

      </View>
    </SafeAreaView>
  );
};

export default PaymentScreen;
