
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
import BookingReceiptScreen from '../views/screens/BookingReceiptScreen';
import PaymentScreen from '../views/screens/PaymentScreen';
import BookingConfirmationScreen from '../views/screens/BookingConfirmationScreen';
import ReviewPaymentScreen from '../views/screens/ReviewPaymentScreen';
import PaymentSuccessScreen from '../views/screens/PaymentSuccessScreen';
import AccessPassScreen from '../views/screens/AccessPassScreen';
import BookingDetailsScreen from '../views/screens/BookingDetailsScreen';
import UnavailableTabScreen from '../views/screens/UnavailableTabScreen';

// Providers
import { useAuthSession } from '../viewmodels/AuthSessionProvider';
import { BookingStateProvider } from '../viewmodels/useBookingViewModel';

// Cafe screens (Module 04)
import CafeScreen from '../views/screens/CafeScreen';
import CafeItemDetailsScreen from '../views/screens/CafeItemDetailsScreen';
import CafeCartScreen from '../views/screens/CafeCartScreen';
import CafeOrderTrackingScreen from '../views/screens/CafeOrderTrackingScreen';
import CafeReviewPaymentScreen from '../views/screens/CafeReviewPaymentScreen';
import CafeOrderSuccessScreen from '../views/screens/CafeOrderSuccessScreen';
import CafeOrdersScreen from '../views/screens/CafeOrdersScreen';

const Stack = createNativeStackNavigator();
const Tab = createBottomTabNavigator();
const BookingHistoryStack = createNativeStackNavigator();

const darkContent = { backgroundColor: '#000000' };

// ==========================================
// BOOKING HISTORY NAVIGATION
// ==========================================
const BookingHistoryNavigator = () => (
  <BookingHistoryStack.Navigator
    screenOptions={{
      headerShown: false,
      contentStyle: darkContent,
    }}
  >
    <BookingHistoryStack.Screen
      name="MyBookings"
      component={MyBookingsScreen}
    />

    <BookingHistoryStack.Screen
      name="BookingDetails"
      component={BookingDetailsScreen}
    />

    <BookingHistoryStack.Screen
      name="GroupInvitations"
      component={GroupInvitationsListScreen}
    />

    <BookingHistoryStack.Screen
      name="GroupInvitationDetails"
      component={GroupInvitationDetailsScreen}
    />
  </BookingHistoryStack.Navigator>
);

// ==========================================
// MAIN BOTTOM TAB NAVIGATION
// ==========================================
const MainTabs = () => {
  return (
    <Tab.Navigator
      initialRouteName="Home"
      tabBar={(props) => <Navbar {...props} />}
      screenOptions={{
        headerShown: false,
      }}
    >
      <Tab.Screen name="Home" component={HomeScreen} />

      <Tab.Screen
        name="BookingHistory"
        component={BookingHistoryNavigator}
        options={{
          popToTopOnBlur: true,
          sceneStyle: darkContent,
        }}
      />

      <Tab.Screen
        name="Bookings"
        component={BookingScreen}
      />

      <Tab.Screen
        name="GroupInvitation"
        component={GroupInvitationScreen}
        options={{
          tabBarButton: () => null,
          sceneStyle: darkContent,
        }}
      />

      <Tab.Screen
        name="Cafe"
        component={CafeScreen}
      />

      <Tab.Screen
        name="Profile"
        component={ProfileScreen}
      />

      <Tab.Screen
        name="Wallet"
        component={WalletScreen}
        options={{
          tabBarButton: () => null,
        }}
      />

      <Tab.Screen
        name="BookingConfirmation"
        component={BookingConfirmationScreen}
        options={{
          tabBarButton: () => null,
        }}
      />

      <Tab.Screen
        name="PodDetails"
        component={PodDetailsScreen}
        options={{
          tabBarButton: () => null,
        }}
      />
    </Tab.Navigator>
  );
};

// ==========================================
// MAIN APPLICATION STACK NAVIGATION
// ==========================================
const AppNavigator = () => {
  const { status } = useAuthSession();

  const isAuthenticated = status === 'authenticated';

  const stack = (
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
          <Stack.Screen
            name="MainTabs"
            component={MainTabs}
            options={{
              contentStyle: darkContent,
            }}
          />

          {/* Profile actions */}
          <Stack.Screen
            name="LinkProvider"
            component={LinkProviderScreen}
          />

          <Stack.Screen
            name="Friends"
            component={FriendsScreen}
          />

          {/* Booking Screens */}
          <Stack.Screen
            name="PodDetials"
            component={PodDetailsScreen}
          />

          <Stack.Screen
            name="Booking"
            component={BookingScreen}
          />

          {/* Group Booking */}
          <Stack.Screen
            name="GroupInvitation"
            component={GroupInvitationScreen}
          />

          {/* Payment Screens */}
          <Stack.Screen name="BookingReceipt" component={BookingReceiptScreen} />
          <Stack.Screen
            name="Payment"
            component={PaymentScreen}
          />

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

          <Stack.Screen
            name="AccessPass"
            component={AccessPassScreen}
          />


          {/* Cafe screens that open on top of the tabs (no bottom nav bar) */}
          <Stack.Screen
              name="CafeItemDetails"
              component={CafeItemDetailsScreen} />
          <Stack.Screen
              name="CafeCart"
              component={CafeCartScreen} />
          <Stack.Screen
              name="CafeOrderTracking"
              component={CafeOrderTrackingScreen} />
          <Stack.Screen
              name="CafeReviewPayment"
              component={CafeReviewPaymentScreen} />
          <Stack.Screen
              name="CafeOrderSuccess"
              component={CafeOrderSuccessScreen}
              options={{ gestureEnabled: false }}
          />
          <Stack.Screen
              name="CafeOrders"
              component={CafeOrdersScreen} />

          {/* Wallet and Booking History */}
          <Stack.Screen
            name="WalletHistory"
            component={WalletHistoryScreen}
          />

          <Stack.Screen
            name="MyBookings"
            component={MyBookingsScreen}
          />
        </>
      ) : (
        <>
          {/* Authentication */}
          <Stack.Screen
            name="Login"
            component={LoginScreen}
          />

          <Stack.Screen
            name="Registration"
            component={RegistrationScreen}
          />
        </>
      )}
    </Stack.Navigator>
  );

  return isAuthenticated ? <BookingStateProvider>{stack}</BookingStateProvider> : stack;
};

export default AppNavigator;
