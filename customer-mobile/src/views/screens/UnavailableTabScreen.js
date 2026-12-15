import React from 'react';
import { StatusBar } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Text from '../components/AppText';

const UnavailableTabScreen = ({ route }) => (
  <SafeAreaView className="flex-1 bg-black px-5 pt-4" edges={['top', 'left', 'right']}>
    <StatusBar barStyle="light-content" backgroundColor="#000000" />
    <Text className="text-lg font-bold text-white">{route.name}</Text>
    <Text className="mt-2 text-sm text-[#A0A0A0]">
      {route.name} is currently unavailable in the mobile app.
    </Text>
  </SafeAreaView>
);

export default UnavailableTabScreen;
