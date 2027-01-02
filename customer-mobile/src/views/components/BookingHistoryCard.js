import React, { memo } from 'react';
import { TouchableOpacity, View } from 'react-native';
import { CalendarDays, ChevronRight } from 'lucide-react-native';
import { formatCompactDuration, formatHistoryDate, formatHistoryTime, formatSessionRange } from '../../utils/bookingHistory';
import Text from './AppText';
import { formatShare, GroupHoldCountdown } from './GroupInvitationUI';
import { paymentDisplay } from '../../features/payments/paymentStatus';

const BOOKING_STATUS = {
  CONFIRMED: ['Confirmed', '#B6FF00'], COMPLETED: ['Completed', '#4ADE80'],
  PENDING: ['Pending', '#FB923C'], CANCELLED: ['Cancelled', '#F87171'], EXPIRED: ['Expired', '#F87171'],
};
const paymentColors = { lime: '#B6FF00', amber: '#FB923C', yellow: '#FACC15', red: '#F87171', grey: '#A0A0A0' };

const BookingHistoryCard = memo(({ booking, onOpen, offset }) => {
  const [status, statusColor] = BOOKING_STATUS[booking.status] || [booking.status || 'Status unavailable', '#A0A0A0'];
  const { label: payment, tone } = paymentDisplay(booking.viewer_payment_status ?? booking.payment_status);
  const paymentColor = paymentColors[tone] ?? paymentColors.grey;
  const type = booking.booking_type === 'SOLO' ? 'Individual' : booking.booking_type === 'SHARED' ? 'Group Booking' : 'Type unavailable';
  const progress = booking.status === 'PENDING' ? booking.group_progress : null;
  const location = booking.pod_location?.trim() || 'Location unavailable';
  const sessionDate = formatHistoryDate(booking.start_time, true);
  const bookedDate = formatHistoryDate(booking.created_at);
  const amount = booking.total_amount == null || booking.total_amount === '' ? NaN : Number(booking.total_amount);

  return (
    <TouchableOpacity onPress={() => onOpen(booking.id)} accessibilityRole="button" activeOpacity={0.85} className="mb-2 rounded-2xl border border-[#303030] bg-[#171717] px-3 py-2.5">
      <View className="flex-row items-start gap-2">
        <View className="h-[30px] w-[30px] shrink-0 items-center justify-center rounded-lg bg-[#B6FF00]/10">
          <CalendarDays size={16} color="#B6FF00" />
        </View>
        <View className="min-w-0 flex-1">
          <Text className="text-[14px] font-bold text-white">{booking.pod_name || 'Fitness pod'}</Text>
          <Text className="text-[11px] text-[#A0A0A0]">{location} · {type}</Text>
        </View>
        <View className="max-w-[32%] shrink-0">
          <Text className="text-right text-[11px] font-bold" style={{ color: statusColor }} accessibilityLabel={`Booking status: ${status}`}>{status}</Text>
          <Text className="text-right text-[11px] font-semibold" style={{ color: paymentColor }} accessibilityLabel={`Booking payment status: ${payment}`}>{payment}</Text>
        </View>
      </View>

      <View className="mt-2 flex-row flex-wrap items-center gap-x-2 gap-y-1">
        <View className="min-w-0 grow" style={{ flexBasis: 116 }}>
          <Text className="text-xs font-semibold text-white">{sessionDate || 'Session date unavailable'}</Text>
          <Text className="text-[11px] text-[#A0A0A0]">{formatSessionRange(booking.start_time, booking.end_time)}</Text>
        </View>
        <View className="rounded-md bg-[#222222] px-2 py-1">
          <Text className="text-[11px] font-semibold text-white">{formatCompactDuration(booking.start_time, booking.end_time)}</Text>
        </View>
        <View className="ml-auto max-w-full shrink" style={{ minWidth: 70 }}>
          <Text className="text-right text-[14px] font-bold text-[#B6FF00]">{Number.isFinite(amount) ? `LKR ${amount.toLocaleString('en-LK')}` : '—'}</Text>
          <Text className="text-right text-[10px] text-[#A0A0A0]">Booking total</Text>
        </View>
      </View>

      {progress && (
        <View className="mt-2 gap-1">
          {!!booking.group_round && !booking.group_ready && (
            <Text className="text-xs font-semibold text-[#FB923C]">{booking.group_round === 2 ? 'Booking Review' : 'Awaiting Responses'}</Text>
          )}
          {booking.group_ready && <Text className="text-xs text-[#B6FF00]">Settling wallet payments</Text>}
          <GroupHoldCountdown expiresAt={booking.group_deadline || booking.hold_expires_at} offset={offset} />
          <Text className="text-[11px] text-[#A0A0A0]">{progress.accepted} accepted · {progress.pending} pending · {progress.declined} rejected · {progress.expired} expired</Text>
          <Text className="text-[11px] text-[#A0A0A0]">Estimated share {formatShare(progress.estimated_share)}</Text>
        </View>
      )}
      {!progress && booking.booking_type === 'SHARED' && booking.viewer_share != null && (
        <Text className="mt-1 text-[11px] text-[#A0A0A0]">Your share {formatShare(booking.viewer_share)}</Text>
      )}
      <View className="mt-1.5 flex-row items-center gap-2">
        <Text className="min-w-0 flex-1 text-[11px] text-[#A0A0A0]">
          Booked on {bookedDate ? `${bookedDate} · ${formatHistoryTime(booking.created_at)}` : '—'}
        </Text>
        <ChevronRight size={15} color="#A0A0A0" />
      </View>
    </TouchableOpacity>
  );
});

export default BookingHistoryCard;
