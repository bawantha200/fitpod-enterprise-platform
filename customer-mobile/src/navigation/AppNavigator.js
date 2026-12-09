import React from 'react';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';

// Shared bottom navigation
import Navbar from '../views/components/NavigationBar';

// Authentication Screens
import LoginScreen from '../views/screens/LoginScreen';
import RegistrationScreen from '../views/screens/RegistrationScreen';

// Main Screens
import HomeScreen from '../views/screens/HomeScreen';
import ProfileScreen from '../views/screens/ProfileScreen';
import LinkProviderScreen from '../views/screens/LinkProviderScreen';
import FriendsScreen from '../views/screens/FriendsScreen';
import BookingScreen from '../views/screens/BookingScreen';
import PodDetailsScreen from '../views/screens/PodDetailsScreen';
import WalletScreen from '../views/screens/WalletScreen';
import WalletHistoryScreen from '../views/screens/WalletHistoryScreen';
import MyBookingsScreen from '../views/screens/MyBookingsScreen';

// Booking and Payment Screens
import GroupInvitationScreen from '../views/screens/GroupInvitationScreen';
import GroupInvitationsListScreen from '../views/screens/GroupInvitationsListScreen';
import GroupInvitationDetailsScreen from '../views/screens/GroupInvitationDetailsScreen';
import PaymentScreen from '../views/screens/PaymentScreen';
import BookingConfirmationScreen from '../views/screens/BookingConfirmationScreen';
import ReviewPaymentScreen from '../views/screens/ReviewPaymentScreen';
import PaymentSuccessScreen from '../views/screens/PaymentSuccessScreen';
import AccessPassScreen from '../views/screens/AccessPassScreen';
import { useAuthSession } from '../viewmodels/AuthSessionProvider';
import WalletScreen from '../views/screens/WalletScreen';
import WalletHistoryScreen from '../views/screens/WalletHistoryScreen';
import MyBookingsScreen from '../views/screens/MyBookingsScreen';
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

// ==========================================
// MAIN BOTTOM TAB NAVIGATION
// ==========================================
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

// ==========================================
// MAIN APPLICATION STACK NAVIGATION
// ==========================================
const AppNavigator = () => {
  const { status } = useAuthSession();
  const isAuthenticated = status === 'authenticated';

  return (
    <Stack.Navigator
      key={isAuthenticated ? 'authenticated' : 'anonymous'}
      initialRouteName={isAuthenticated ? 'MainTabs' : 'Login'}
      screenOptions={{
        headerShown: false,
      }}
    >
      {isAuthenticated ? (
        <>
          {/* Main Application */}
          <Stack.Screen name="MainTabs" component={MainTabs} />

          {/* Profile */}
          <Stack.Screen name="Profile" component={ProfileScreen} />
          <Stack.Screen name="LinkProvider" component={LinkProviderScreen} />
          <Stack.Screen name="Friends" component={FriendsScreen} />

          {/* Booking Screens */}
          <Stack.Screen name="PodDetials" component={PodDetailsScreen} />
          <Stack.Screen name="Booking" component={BookingScreen} />

          {/* Group Booking */}
          <Stack.Screen name="GroupInvitation" component={GroupInvitationScreen} />

          {/* Payment Screens */}
          <Stack.Screen name="Payment" component={PaymentScreen} />
          <Stack.Screen name="ReviewPayment" component={ReviewPaymentScreen} />
          <Stack.Screen
            name="PaymentSuccess"
            component={PaymentSuccessScreen}
            options={{ gestureEnabled: false }}
          />
          <Stack.Screen name="AccessPass" component={AccessPassScreen} />
          <Stack.Screen name="WalletHistory" component={WalletHistoryScreen} />
          <Stack.Screen name="MyBookings" component={MyBookingsScreen} />
        </>
      ) : (
        <>
          {/* Authentication */}
          <Stack.Screen name="Login" component={LoginScreen} />
          <Stack.Screen name="Registration" component={RegistrationScreen} />
        </>
      )}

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

      <Stack.Screen
        name="WalletHistory"
        component={WalletHistoryScreen}
      />

      <Stack.Screen
        name="MyBookings"
        component={MyBookingsScreen}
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
