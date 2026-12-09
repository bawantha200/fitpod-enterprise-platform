
import React from 'react';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';

// Shared bottom nav bar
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

// Booking and Payment Screens
import GroupInvitationScreen from '../views/screens/GroupInvitationScreen';
import PaymentScreen from '../views/screens/PaymentScreen';
import ReviewPaymentScreen from '../views/screens/ReviewPaymentScreen';
import PaymentSuccessScreen from '../views/screens/PaymentSuccessScreen';
import AccessPassScreen from '../views/screens/AccessPassScreen';
import { useAuthSession } from '../viewmodels/AuthSessionProvider';

const Stack = createNativeStackNavigator();
const Tab = createBottomTabNavigator();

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
      <Tab.Screen
        name="Home"
        component={HomeScreen}
      />

      <Tab.Screen
        name="Bookings"
        component={PodDetailsScreen}
      />

      <Tab.Screen
        name="Wallet"
        component={WalletScreen}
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
        </>
      ) : (
        <>
          {/* Authentication */}
          <Stack.Screen name="Login" component={LoginScreen} />
          <Stack.Screen name="Registration" component={RegistrationScreen} />
        </>
      )}

    </Stack.Navigator>
  );
};

export default AppNavigator;
