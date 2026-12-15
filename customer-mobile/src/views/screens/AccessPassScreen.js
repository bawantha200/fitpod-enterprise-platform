import React from 'react';
import { View, ScrollView, TouchableOpacity, StatusBar } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ArrowLeft, Lock } from 'lucide-react-native';

import Text from '../components/AppText';
import AccessPassCard from '../components/AccessPassCard';

const GREEN = '#B6FF00';
const WHITE = '#FFFFFF';
const BACKGROUND = '#000000';

const AccessPassScreen = ({ navigation, route }) => {
  // Values come from route.params (PaymentScreen / booking backend).
  // No fake demo data here: missing values show a neutral placeholder.
  const {
    guestName = 'Guest',
    bookingId = '--',
    otp = '',
    passcodeStatus = 'DEMO_ONLY',
    validOn = '--',
    accessTime = '--',
    duration = '--',
    status = 'PAID',
  } = route?.params || {};

  const steps = [
    '1. Open your confirmed booking’s access pass.',
    '2. Use the door reader or enter your OTP.',
    '3. Need help? Open AI Customer Support.',
  ];

  return (
    <SafeAreaView
      style={{ flex: 1, backgroundColor: BACKGROUND }}
      edges={['top', 'left', 'right', 'bottom']}
    >
      <StatusBar barStyle="light-content" backgroundColor={BACKGROUND} />

      {/* Header */}
      <View className="h-[60px] flex-row items-center justify-between px-5">
        <View className="flex-row items-center">
          <TouchableOpacity
            onPress={() => navigation?.goBack()}
            activeOpacity={0.7}
          >
            <ArrowLeft size={22} color={WHITE} strokeWidth={1.8} />
          </TouchableOpacity>

          <Text className="ml-3 text-base font-semibold text-white">
            Your access pass
          </Text>
        </View>

        <Text className="text-xs font-extrabold text-[#B6FF00]">.FitPod</Text>
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerClassName="px-5 pt-2.5 pb-7"
      >
        {/* Title */}
        <Text className="text-[26px] font-bold text-white">
          Your key to private.
        </Text>
        <Text className="mt-1 text-[13px] text-[#A0A0A0]">
          Keep your pass private. Use it at the pod door.
        </Text>

        <AccessPassCard
          guestName={guestName}
          bookingId={bookingId}
          statusLabel={status}
          passStatus={passcodeStatus}
          passcode={otp}
          canRevealPasscode={Boolean(otp)}
          validOn={validOn}
          accessTime={accessTime}
          duration={duration}
          demoOnly={passcodeStatus !== 'ACTIVE'}
          showQrPlaceholder
          unavailableMessage="OTP will be available once your booking is confirmed."
        />

        {/* Access scheduled notice */}
        <View className="mt-4 flex-row items-start rounded-xl border border-[#303030] p-[13px]">
          <Lock size={19} color={GREEN} strokeWidth={1.8} />

          <View className="ml-2.5 flex-1">
            <Text className="text-xs font-semibold text-[#B6FF00]">
              Access scheduled · Door locked
            </Text>
            <Text className="mt-[3px] text-[11px] leading-[15px] text-[#A0A0A0]">
              This future booking does not unlock the pod now. Access is valid
              only during your reserved interval.
            </Text>
          </View>
        </View>

        {/* At the pod */}
        <View className="mt-4 rounded-[18px] bg-[#171717] p-4">
          <Text className="text-sm font-semibold text-white">At the pod</Text>

          {steps.map((step) => (
            <Text key={step} className="mt-[9px] text-xs text-[#A0A0A0]">
              {step}
            </Text>
          ))}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
};

export default AccessPassScreen;
