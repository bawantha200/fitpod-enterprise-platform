// Isolated, local Expo smoke test. No HTTP, authentication, or payment routes.
import '../global.css';
import React from 'react';
import { registerRootComponent } from 'expo';
import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import BookingScreen from '../src/views/screens/BookingScreen';
import { BookingStateProvider } from '../src/viewmodels/useBookingViewModel';
import apiClient from '../src/services/api/apiClient';

const Stack = createNativeStackNavigator();
const date = '2090-03-01';
const serverNow = '2090-03-01T01:00:00.000Z';
const options = { date, today:date, lastDate:date, maxAdvanceBookingDays:0, allowed:true,
  availabilityIntervalMinutes:30, serverNow, selectionKey:'fixture' };
const duration = { id:'fixture-45', durationMinutes:45, displayLabel:'45 minutes', sortOrder:1 };
const slots = ['08:00','10:00','10:30'].map(start=>{
  const startTime = new Date(date+'T'+start+':00+05:30').toISOString();
  return {startTime,endTime:new Date(Date.parse(startTime)+45*60000).toISOString(),price:1125,currency:'LKR'};
});
apiClient.defaults.adapter = async config => {
  const resources = {
    '/pods': [{id:'studio',name:'Colombo Studio',status:'AVAILABLE',capacity:3,location:'Colombo'}],
    '/bookings/durations':[duration],
    '/bookings/availability':{ ...options,slots,changeoverDurationMinutes:10 },
  };
  if (config.method !== 'get' || !resources[config.url]) throw Error('Read-only test');
  return {status:200,config,headers:{},data:{success:true,options,data:resources[config.url]}};
};
function Smoke() {
  return <SafeAreaProvider><BookingStateProvider><NavigationContainer>
    <Stack.Navigator screenOptions={{headerShown:false}}>
      <Stack.Screen name="Bookings" component={BookingScreen}/>
    </Stack.Navigator>
  </NavigationContainer></BookingStateProvider></SafeAreaProvider>;
}
registerRootComponent(Smoke);
