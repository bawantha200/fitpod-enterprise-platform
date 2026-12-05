import React from 'react';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';

// Shared bottom navigation
import Navbar from '../views/components/NavigationBar';

// Screens
import LoginScreen from '../views/screens/LoginScreen';
import RegistrationScreen from '../views/screens/RegistrationScreen';

import HomeScreen from '../views/screens/HomeScreen';
import BookingScreen from '../views/screens/BookingScreen';
import PodDetailsScreen from '../views/screens/PodDetailsScreen';
import GroupInvitationScreen from '../views/screens/GroupInvitationScreen';
import GroupInvitationsListScreen from '../views/screens/GroupInvitationsListScreen';
import GroupInvitationDetailsScreen from '../views/screens/GroupInvitationDetailsScreen';
import PaymentScreen from '../views/screens/PaymentScreen';
import BookingConfirmationScreen from '../views/screens/BookingConfirmationScreen';
import WalletScreen from '../views/screens/WalletScreen';
import ReviewPaymentScreen from '../views/screens/ReviewPaymentScreen';
import PaymentSuccessScreen from '../views/screens/PaymentSuccessScreen';
import AccessPassScreen from '../views/screens/AccessPassScreen';
import MyBookingsScreen from '../views/screens/MyBookingsScreen';
import BookingDetailsScreen from '../views/screens/BookingDetailsScreen';
import UnavailableTabScreen from '../views/screens/UnavailableTabScreen';
import { BookingStateProvider } from '../viewmodels/useBookingViewModel';

const Stack = createNativeStackNavigator();
const Tab = createBottomTabNavigator();
const BookingHistoryStack = createNativeStackNavigator();
const darkContent = { backgroundColor: '#000000' };

const BookingHistoryNavigator = () => (
  <BookingHistoryStack.Navigator screenOptions={{ headerShown: false, contentStyle: darkContent }}>
    <BookingHistoryStack.Screen name="MyBookings" component={MyBookingsScreen} />
    <BookingHistoryStack.Screen name="BookingDetails" component={BookingDetailsScreen} />
    <BookingHistoryStack.Screen name="GroupInvitations" component={GroupInvitationsListScreen} />
    <BookingHistoryStack.Screen name="GroupInvitationDetails" component={GroupInvitationDetailsScreen} />
  </BookingHistoryStack.Navigator>
);

// Main screens with bottom navigation
const MainTabs = () => {
  return (
    <BookingStateProvider>
      <Tab.Navigator
        initialRouteName="Home"
        tabBar={(props) => <Navbar {...props} />}
        screenOptions={{
          headerShown: false,
        }}
      >
        <Tab.Screen
          name="Home"
          component={HomeScreen}
        />

        <Tab.Screen
          name="BookingHistory"
          component={BookingHistoryNavigator}
          options={{ popToTopOnBlur: true, sceneStyle: darkContent }}
        />

        <Tab.Screen name="Bookings" component={BookingScreen} />

        <Tab.Screen name="GroupInvitation" component={GroupInvitationScreen}
          options={{ tabBarButton: () => null, sceneStyle: darkContent }} />

        <Tab.Screen name="Cafe" component={UnavailableTabScreen} />

        <Tab.Screen name="Profile" component={UnavailableTabScreen} />

        <Tab.Screen
          name="Wallet"
          component={WalletScreen}
          options={{ tabBarButton: () => null }}
        />

        <Tab.Screen
          name="BookingConfirmation"
          component={BookingConfirmationScreen}
          options={{ tabBarButton: () => null }}
        />

        {/* Hidden from the tab bar; opened only from BookingScreen's Change Pod action. */}
        <Tab.Screen
          name="PodDetails"
          component={PodDetailsScreen}
          options={{ tabBarButton: () => null }}
        />
      </Tab.Navigator>
    </BookingStateProvider>
  );
};

// Main application navigation
const AppNavigator = () => {
  return (
    <Stack.Navigator
      initialRouteName="Login"
      screenOptions={{
        headerShown: false,
      }}
    >
      <Stack.Screen
        name="Login"
        component={LoginScreen}
      />

      <Stack.Screen
        name="Registration"
        component={RegistrationScreen}
      />

      {/* Main application with bottom navigation */}
      <Stack.Screen
        name="MainTabs"
        component={MainTabs}
        options={{ contentStyle: darkContent }}
      />

      <Stack.Screen
        name="Payment"
        component={PaymentScreen}
      />

      <Stack.Screen
        name="AccessPass"
        component={AccessPassScreen}
      />

      {/* Wallet top-up flow */}
      <Stack.Screen
        name="ReviewPayment"
        component={ReviewPaymentScreen}
      />

      <Stack.Screen
        name="PaymentSuccess"
        component={PaymentSuccessScreen}
        options={{
          gestureEnabled: false,
        }}
      />
    </Stack.Navigator>
  );
};

export default AppNavigator;
