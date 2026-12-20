import { navigateBookingTab } from '../../navigation/bookingRoutes';
import React from 'react';
import Text from '../components/AppText';

import {
  View,
  ScrollView,
  TouchableOpacity,
  StatusBar,
  ActivityIndicator,
} from 'react-native';

import { SafeAreaView } from 'react-native-safe-area-context';

import {
  ArrowLeft,
  CalendarDays,
  Dumbbell,
  Users,
  CheckCircle2,
  ChevronRight,
} from 'lucide-react-native';

import usePodDetailsViewModel from '../../viewmodels/usePodDetailsViewModel';

const GREEN = '#B6FF00';
const WHITE = '#FFFFFF';

const PodDetailsScreen = ({ navigation, route }) => {
  const {
    pods,
    selectedPod,
    selectedPodId,
    availablePodCount,
    canContinue,
    loading,
    error,
    selectPod,
    formatPrice,
  } = usePodDetailsViewModel(route?.params?.selectedPodId);

  const handleContinue = () => {
    if (!selectedPod) return;

    const bookingParams = {
      ...route?.params,
      selectedPodId: selectedPod.id,
      selectedPod,
    };

    navigateBookingTab(navigation, 'Bookings', bookingParams);
  };

  return (
    <SafeAreaView
      style={{ flex: 1, backgroundColor: '#000000' }}
      // The tab bar owns the bottom safe area, like it does on BookingScreen.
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
              Pod details
            </Text>
          </View>

          <Text className="text-[#B6FF00] text-base font-extrabold">
            FitPod
          </Text>
        </View>

        <ScrollView
          style={{ flex: 1, backgroundColor: '#000000' }}
          contentContainerStyle={{
            paddingHorizontal: 20,
            paddingTop: 22,
            paddingBottom: 20,
            flexGrow: 1,
          }}
          showsVerticalScrollIndicator={false}
        >

          <View className="mb-6">
            <Text className="text-white text-3xl font-extrabold mb-2">
              Choose your pod.
            </Text>

            <Text className="text-[#999999] text-sm leading-6">
              Select your private fitness space to continue.
            </Text>
          </View>

          {/* Loading State */}
          {loading && (
            <View className="flex-1 items-center justify-center py-16">
              <ActivityIndicator size="large" color={GREEN} />

              <Text className="text-[#AAAAAA] text-sm mt-4">
                Loading available pods...
              </Text>
            </View>
          )}

          {/* Error State */}
          {!loading && error && (
            <View className="bg-[#251515] border border-red-900 rounded-xl p-5 mt-4">
              <Text className="text-red-400 text-base font-bold mb-2">
                Unable to load pods
              </Text>

              <Text className="text-[#CCCCCC] text-sm leading-6">
                {error}
              </Text>
            </View>
          )}

          {/* No Pods State */}
          {!loading && !error && pods.length === 0 && (
            <View className="bg-[#151515] border border-[#303030] rounded-xl p-6 items-center mt-4">
              <Dumbbell size={38} color="#777777" />

              <Text className="text-white text-base font-bold mt-4">
                No pods available
              </Text>

              <Text className="text-[#999999] text-sm text-center mt-2 leading-6">
                There are currently no active fitness pods available.
                Please try again later.
              </Text>
            </View>
          )}

          {/* Pods Content */}
          {!loading && !error && pods.length > 0 && (
            <>
              {/* Availability Summary */}
              <View className="flex-row items-center bg-[#151515] border border-[#292929] rounded-xl px-4 py-3 mb-5">
                <View className="w-2.5 h-2.5 rounded-full bg-[#B6FF00] mr-3" />

                <Text className="text-white text-sm font-semibold">
                  {availablePodCount}{' '}
                  {availablePodCount === 1 ? 'pod' : 'pods'} available for booking
                </Text>
              </View>

              {/* Pod List */}
              <View className="gap-5">

                {pods.map((pod) => {
                  const isSelected = selectedPodId === pod.id;

                  const equipment = Array.isArray(pod.equipment)
                    ? pod.equipment
                    : [];

                  const isAvailable = pod.status === 'AVAILABLE';

                  return (
                    <TouchableOpacity
                      key={pod.id}
                      className={`rounded-2xl overflow-hidden border ${
                        isSelected
                          ? 'border-[#B6FF00]'
                          : 'border-[#303030]'
                      }`}
                      onPress={() => selectPod(pod.id)}
                      activeOpacity={0.85}
                    >

                      {/* Pod Image Placeholder */}
                      <View className="h-44 bg-[#171717] items-center justify-center relative">

                        <View className="w-20 h-20 rounded-full bg-[#242424] items-center justify-center">
                          <Dumbbell
                            size={42}
                            color={GREEN}
                            strokeWidth={1.5}
                          />
                        </View>

                        {/* Status Badge */}
                        <View className="absolute top-4 left-4 flex-row items-center bg-black/80 rounded-full px-3 py-2">
                          <View
                            className={`w-2 h-2 rounded-full mr-2 ${
                              isAvailable ? 'bg-[#B6FF00]' : 'bg-orange-400'
                            }`}
                          />

                          <Text className="text-white text-[10px] font-bold tracking-wider">
                            {isAvailable ? 'AVAILABLE' : 'CURRENTLY OCCUPIED'}
                          </Text>
                        </View>

                        {/* Selected Icon */}
                        {isSelected && (
                          <View className="absolute top-3 right-3">
                            <CheckCircle2
                              size={27}
                              color={GREEN}
                              fill="#000000"
                            />
                          </View>
                        )}
                      </View>

                      {/* Pod Information */}
                      <View className="bg-[#111111] p-4">

                        {/* Name and ID */}
                        <View className="mb-3">
                          <Text className="text-white text-xl font-bold">
                            {pod.name}
                          </Text>

                          <Text className="text-[#777777] text-xs mt-1">
                            {pod.id}
                          </Text>
                        </View>

                        {/* Description */}
                        <Text className="text-[#AAAAAA] text-sm leading-6 mb-4">
                          {pod.description ||
                            'Your private space for a better workout experience.'}
                        </Text>

                        {/* Capacity */}
                        <View className="flex-row items-center mb-5">
                          <Users size={17} color={GREEN} />

                          <Text className="text-white text-sm ml-2">
                            Up to {pod.capacity || 1} people
                          </Text>
                        </View>

                        {/* Equipment */}
                        <Text className="text-[#888888] text-[10px] font-bold tracking-widest mb-3">
                          EQUIPMENT & AMENITIES
                        </Text>

                        <View className="flex-row flex-wrap gap-2 mb-5">
                          {equipment.length > 0 ? (
                            equipment.map((item, index) => (
                              <View
                                key={`${pod.id}-${index}`}
                                className="bg-[#252525] rounded-lg px-3 py-2"
                              >
                                <Text className="text-[#DDDDDD] text-xs">
                                  {item}
                                </Text>
                              </View>
                            ))
                          ) : (
                            <Text className="text-[#777777] text-xs">
                              Equipment details not available
                            </Text>
                          )}
                        </View>

                        {/* Price */}
                        <View className="flex-row items-center justify-between border-t border-[#303030] pt-4">
                          <Text className="text-[#999999] text-sm">
                            Hourly rate
                          </Text>

                          <Text className="text-[#B6FF00] text-lg font-extrabold">
                            {formatPrice(
                              pod.hourlyRate ?? pod.hourly_rate
                            )}
                          </Text>
                        </View>

                      </View>
                    </TouchableOpacity>
                  );
                })}

              </View>

              {/* Information */}
              <View className="flex-row bg-[#151515] border border-[#303030] rounded-2xl p-4 mt-6">

                <View className="w-10 h-10 rounded-xl bg-[#252525] items-center justify-center mr-3">
                  <Users size={20} color={GREEN} />
                </View>

                <View className="flex-1">
                  <Text className="text-white text-base font-bold mb-2">
                    Your privacy matters
                  </Text>

                  <Text className="text-[#999999] text-sm leading-6">
                    Enjoy your workout in a private space without
                    sharing the pod with unfamiliar people.
                  </Text>
                </View>

              </View>
            </>
          )}

        </ScrollView>

        {/* Bottom Continue Button */}
        <View
          style={{
            paddingHorizontal: 20,
            paddingTop: 8,
            paddingBottom: 8,
            backgroundColor: '#000000',
            borderTopWidth: 1,
            borderTopColor: '#303030',
          }}
        >
          <TouchableOpacity
            className={`h-14 rounded-xl flex-row items-center justify-center ${
              canContinue && !loading && !error
                ? 'bg-[#B6FF00]'
                : 'bg-[#555555]'
            }`}
            onPress={handleContinue}
            disabled={!canContinue || loading || !!error}
            activeOpacity={0.85}
          >
            <Text className="text-black text-sm font-extrabold mr-2">
              Continue to Date & Time
            </Text>

            <ChevronRight size={21} color="#000000" />
          </TouchableOpacity>
        </View>

      </View>
    </SafeAreaView>
  );
};

export default PodDetailsScreen;
