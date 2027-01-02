import React from 'react';
import { TouchableOpacity, View } from 'react-native';
import { Eye, EyeOff, QrCode } from 'lucide-react-native';
import Text from './AppText';

const GREEN = '#B6FF00';
const WHITE = '#FFFFFF';

const InfoRow = ({ label, value }) => (
  <View className="flex-row items-start justify-between">
    <Text className="text-[13px] text-[#A0A0A0]">{label}</Text>
    <Text className="ml-4 flex-1 text-right text-[13px] font-medium text-white">{value || '—'}</Text>
  </View>
);

const getStatusStyle = (status) => {
  if (status === 'ACTIVE' || status === 'COMPLETED' || status === 'PAID') {
    return { borderColor: GREEN, color: GREEN };
  }
  if (status === 'EXPIRED' || status === 'CANCELLED' || status === 'FAILED') {
    return { borderColor: '#F87171', color: '#F87171' };
  }
  return { borderColor: '#777777', color: '#A0A0A0' };
};

const AccessPassCard = ({
  podName = 'FitPod Private Fitness Pod',
  guestName = 'Guest',
  bookingId = '--',
  statusLabel = 'UNAVAILABLE',
  passStatus = 'UNAVAILABLE',
  passcode = '',
  passcodeVisible = true,
  onTogglePasscode,
  canRevealPasscode = true,
  validOn = '--',
  accessTime = '--',
  duration = '--',
  validFrom,
  validUntil,
  demoOnly = false,
  showQrPlaceholder = true,
  unavailableMessage = 'Access pass is not available for this booking.',
}) => {
  const hasPasscode = canRevealPasscode && (Boolean(passcode) ||
    (!passcodeVisible && demoOnly && Boolean(onTogglePasscode)));
  const statusStyle = getStatusStyle(statusLabel);
  const digits = hasPasscode && typeof passcode === 'string' ? passcode.split('') : [];
  const hiddenDigitCount = Math.max(digits.length, 6);

  return (
    <View className="mt-4 rounded-[18px] border border-[#303030] bg-[#171717] p-5">
      <View className="flex-row items-start justify-between">
        <Text className="flex-1 text-[11px] font-bold text-[#B6FF00]">FITPOD / DIGITAL PASS</Text>
        <View className="rounded-full border bg-black px-[9px] py-[5px]" style={{ borderColor: statusStyle.borderColor }}>
          <Text className="text-[10px] font-semibold" style={{ color: statusStyle.color }}>{statusLabel}</Text>
        </View>
      </View>

      <Text className="mt-3 text-base font-bold text-white">{podName}</Text>
      <Text className="mt-3 text-[11px] text-[#A0A0A0]">{guestName} · {String(bookingId).slice(0, 8).toUpperCase()}</Text>
      <View className="my-3 h-px bg-[#303030]" />

      {hasPasscode ? (
        <>
          <View className="flex-row items-center justify-center">
            <Text className="text-center text-[10px] text-[#A0A0A0]">
              {demoOnly ? 'DEVELOPMENT DEMO CODE' : 'SMART LOCK PASSCODE'}
            </Text>
            {onTogglePasscode ? (
              <TouchableOpacity
                onPress={onTogglePasscode}
                className="ml-3 flex-row items-center rounded-full border border-[#303030] px-2.5 py-1.5"
                accessibilityRole="button"
                accessibilityLabel={passcodeVisible ? 'Hide access passcode' : 'View access passcode'}
              >
                {passcodeVisible ? <EyeOff size={13} color={WHITE} /> : <Eye size={13} color={GREEN} />}
                <Text className="ml-1.5 text-[10px] font-semibold text-white">{passcodeVisible ? 'Hide' : 'View'}</Text>
              </TouchableOpacity>
            ) : null}
          </View>

          <View className="mt-3 flex-row justify-center">
            {(passcodeVisible ? digits : Array.from({ length: hiddenDigitCount }, () => '•')).map((digit, index) => (
              <View
                key={index}
                className={`h-12 max-w-[40px] flex-1 items-center justify-center rounded-lg bg-black ${index > 0 ? 'ml-[7px]' : ''}`}
              >
                <Text className={passcodeVisible ? 'text-[27px] font-bold text-[#B6FF00]' : 'text-xl font-bold text-[#777777]'}>
                  {digit}
                </Text>
              </View>
            ))}
          </View>
          {demoOnly ? (
            <Text className="mt-2 text-center text-[10px] text-[#FFB86B]">
              Demo only. Tuya is not connected; this code will not unlock the pod.
            </Text>
          ) : null}
        </>
      ) : (
        <Text className="py-3 text-center text-xs text-[#A0A0A0]">
          {unavailableMessage}
        </Text>
      )}

      {hasPasscode && showQrPlaceholder ? (
        <View className="mt-4 items-center">
          <View className="h-[132px] w-[132px] items-center justify-center rounded-xl bg-white">
            <QrCode size={80} color="#000000" strokeWidth={1.8} />
            <Text className="mt-[7px] text-[9px] font-bold text-black">DEMO · NOT SCANNABLE</Text>
          </View>
        </View>
      ) : null}

      <View className="mt-4">
        <InfoRow label="Valid on" value={validOn} />
        <View className="h-3" />
        <InfoRow label="Valid access time" value={accessTime} />
        <View className="h-3" />
        <InfoRow label="Duration" value={duration} />
        {validFrom ? <><View className="h-3" /><InfoRow label="Valid from" value={validFrom} /></> : null}
        {validUntil ? <><View className="h-3" /><InfoRow label="Valid until" value={validUntil} /></> : null}
      </View>
    </View>
  );
};

export default AccessPassCard;
