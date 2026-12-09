import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Modal, ScrollView, TouchableOpacity, View } from 'react-native';
import Text from './AppText';

export function remainingCancellationMs(preview, requestStartedAt, now = performance.now()) {
  const remaining = Date.parse(preview?.deadline) - Date.parse(preview?.server_now) - (now - requestStartedAt);
  return Number.isFinite(remaining) ? Math.max(0, remaining) : 0;
}

export function formatCancellationCountdown(remainingMs) {
  const seconds = Math.ceil(remainingMs / 1000);
  return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
    .map((value) => String(value).padStart(2, '0')).join(':');
}

const amountLabel = (amount, currency = 'LKR') => `${currency} ${Number(amount).toLocaleString('en-LK', {
  minimumFractionDigits: 2, maximumFractionDigits: 2,
})}`;

export default function PaidBookingCancellation({
  preview, requestStartedAt, refreshing, focused, bookingType, bookingDate, sessionTime, totalAmount,
  onCancel, onRefresh,
}) {
  const [, setTick] = useState(0);
  const [confirmation, setConfirmation] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const inFlight = useRef(false);
  const expiredDeadline = useRef(null);
  const remainingMs = remainingCancellationMs(preview, requestStartedAt);
  const eligible = Boolean(focused && !refreshing && remainingMs > 0 && expiredDeadline.current !== preview?.deadline);

  useEffect(() => {
    if (!focused || refreshing || !preview || expiredDeadline.current === preview.deadline) return undefined;
    const update = () => {
      const now = performance.now();
      const remaining = remainingCancellationMs(preview, requestStartedAt, now);
      setTick(now);
      if (remaining === 0) {
        expiredDeadline.current = preview.deadline;
        onRefresh();
      }
      return remaining;
    };
    const remaining = update();
    if (!remaining) return undefined;
    let timer;
    function schedule(value) {
      timer = setTimeout(() => {
        const next = update();
        if (next > 0) schedule(next);
      }, Math.min(value, value % 1000 || 1000));
    }
    schedule(remaining);
    return () => clearTimeout(timer);
  }, [focused, onRefresh, preview, refreshing, requestStartedAt]);

  const canCancelNow = () => eligible && remainingCancellationMs(preview, requestStartedAt) > 0;

  const confirm = async () => {
    if (inFlight.current || !canCancelNow()) return;
    inFlight.current = true;
    setSubmitting(true);
    setError('');
    try {
      await onCancel();
      setConfirmation(null);
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'Could not cancel this booking. Please try again.');
      await onRefresh();
    } finally {
      inFlight.current = false;
      setSubmitting(false);
    }
  };

  const dismiss = () => {
    if (inFlight.current) return;
    setConfirmation(null);
    setError('');
  };

  return (
    <>
      {eligible && (
        <View className="mb-4 rounded-2xl border border-[#303030] bg-[#171717] p-4">
          <Text className="text-sm font-semibold text-white">Cancellation available for</Text>
          <Text className="my-2 text-2xl font-bold text-[#B6FF00]" style={{ fontVariant: ['tabular-nums'] }}>
            {formatCancellationCountdown(remainingMs)}
          </Text>
          <Text className="mb-4 text-xs leading-5 text-[#A0A0A0]">
            You can cancel within 60 minutes of making your booking, up to the start of your session.
          </Text>
          <TouchableOpacity accessibilityRole="button" className="min-h-11 items-center justify-center rounded-xl border border-red-400 px-3"
            onPress={() => { if (canCancelNow()) setConfirmation(preview.expected_refund); }}>
            <Text className="text-sm font-bold text-red-300">Cancel Booking</Text>
          </TouchableOpacity>
        </View>
      )}
      {confirmation && (
        <Modal transparent animationType="fade" visible={focused} onRequestClose={dismiss}>
          <View className="flex-1 justify-center bg-black/80 px-5 py-10">
            <ScrollView className="max-h-full grow-0 rounded-2xl border border-[#303030] bg-[#171717]" contentContainerStyle={{ padding: 20 }}>
              <Text accessibilityRole="header" className="mb-4 text-xl font-bold text-white">Cancel Booking?</Text>
              <Text className="text-sm font-semibold text-white">{bookingType} Booking</Text>
              <Text className="mt-1 text-sm text-[#A0A0A0]">{bookingDate} · {sessionTime}</Text>
              <Text className="mt-3 text-sm text-white">Booking total · {amountLabel(totalAmount)}</Text>
              <Text className="mt-2 text-sm font-semibold text-[#B6FF00]">Expected refund · {amountLabel(confirmation.amount, confirmation.currency)}</Text>
              <Text className="mt-1 text-sm text-white">Refund destination · FitPod Wallet</Text>
              {bookingType === 'Group' && (
                <Text className="mt-3 text-xs leading-5 text-[#A0A0A0]">
                  Cancelling ends the entire Group booking. Once refund processing is available, each payer will receive their own original contribution.
                </Text>
              )}
              <Text className="mt-3 text-xs leading-5 text-[#FBBF24]">
                Isolated development mode. Wallet refund processing is not yet integrated. This cancellation will issue no refund.
              </Text>
              {!eligible && !refreshing && !error && (
                <Text className="mt-2 text-xs text-red-300">Cancellation is no longer available.</Text>
              )}
              {error ? <Text accessibilityRole="alert" className="mt-2 text-xs text-red-300">{error}</Text> : null}
              <TouchableOpacity accessibilityRole="button" accessibilityState={{ disabled: submitting || !eligible, busy: submitting }}
                disabled={submitting || !eligible} onPress={confirm}
                className="mt-5 min-h-11 items-center justify-center rounded-xl bg-red-400 px-3"
                style={{ opacity: submitting || !eligible ? 0.5 : 1 }}>
                {submitting ? <ActivityIndicator color="#000000" /> : <Text className="text-sm font-bold text-black">Confirm Cancellation</Text>}
              </TouchableOpacity>
              <TouchableOpacity accessibilityRole="button" disabled={submitting} onPress={dismiss}
                className="mt-2 min-h-11 items-center justify-center rounded-xl border border-[#454545] px-3">
                <Text className="text-sm font-semibold text-white">Keep Booking</Text>
              </TouchableOpacity>
            </ScrollView>
          </View>
        </Modal>
      )}
    </>
  );
}
