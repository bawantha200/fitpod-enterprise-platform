
import React, { useEffect, useState } from 'react';
import {
  Alert,
  BackHandler,
  Modal,
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  Switch,
} from 'react-native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import { useAuthSession } from '../../viewmodels/AuthSessionProvider';

const ProfileScreen = () => {
  const navigation = useNavigation();
  const { user: sessionUser, signOut } = useAuthSession();
  const [logoutVisible, setLogoutVisible] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [logoutError, setLogoutError] = useState('');

  useEffect(() => {
    if (!logoutVisible) return undefined;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!loggingOut) setLogoutVisible(false);
      return true;
    });
    return () => subscription.remove();
  }, [logoutVisible, loggingOut]);

  const [bookingNotifications, setBookingNotifications] = useState(true);
  const [offersNotifications, setOffersNotifications] = useState(false);

  const user = {
    name: sessionUser?.name || 'Customer',
    email: sessionUser?.email || '',
  };

  const handleLogout = async () => {
    if (loggingOut) return;
    setLoggingOut(true);
    setLogoutError('');
    try {
      await signOut();
      setLogoutVisible(false);
    } catch (error) {
      setLogoutError(error?.message || 'Unable to log out. Please check your connection and try again.');
    } finally {
      setLoggingOut(false);
    }
  };

  const SectionTitle = ({ children }) => (
    <Text className="text-white text-lg font-bold mb-4">
      {children}
    </Text>
  );

  const DetailRow = ({ label, value, icon }) => (
    <View className="flex-row items-center justify-between py-4 border-b border-[#242424]">
      <View className="flex-row items-center">
        <View className="w-10 h-10 rounded-xl bg-[#202020] items-center justify-center mr-3">
          <Ionicons name={icon} size={19} color="#C6F135" />
        </View>
        <Text className="text-gray-400 text-sm">{label}</Text>
      </View>

      <Text className="text-white text-sm font-medium flex-1 text-right ml-3">
        {value}
      </Text>
    </View>
  );

  const SettingsRow = ({ title, subtitle, icon }) => (
    <TouchableOpacity
      activeOpacity={0.7}
      className="flex-row items-center py-4 border-b border-[#242424]"
    >
      <View className="w-11 h-11 rounded-xl bg-[#202020] items-center justify-center mr-3">
        <Ionicons name={icon} size={20} color="#C6F135" />
      </View>

      <View className="flex-1">
        <Text className="text-white font-semibold text-sm">{title}</Text>
        <Text className="text-gray-500 text-xs mt-1">{subtitle}</Text>
      </View>

      <Ionicons name="chevron-forward" size={20} color="#777777" />
    </TouchableOpacity>
  );

  return (
    <View className="flex-1 bg-[#090909]">
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: 35 }}
      >
        {/* Header */}
        <View className="px-6 pt-14 pb-6 flex-row items-center justify-between">
          <View className="flex-row items-center">
            <Text className="text-white text-3xl font-extrabold">
              FitPod
            </Text>
            <View className="w-2.5 h-2.5 rounded-full bg-[#C6F135] ml-1 mt-1" />
          </View>

          <View className="flex-row items-center gap-5">
            <TouchableOpacity>
              <Ionicons name="wallet-outline" size={23} color="white" />
            </TouchableOpacity>
            <TouchableOpacity>
              <Ionicons name="notifications-outline" size={23} color="white" />
            </TouchableOpacity>
          </View>
        </View>

        {/* Profile Heading */}
        <View className="px-6 mb-6">
          <Text className="text-white text-3xl font-extrabold">
            My Profile
          </Text>
          <Text className="text-gray-500 text-sm mt-2">
            Your details. Your preferences. Your pace.
          </Text>
        </View>

        {/* Profile Identity */}
        <View className="mx-6 bg-[#151515] border border-[#242424] rounded-2xl p-5">
          <View className="flex-row items-center">
            <View className="w-20 h-20 rounded-full bg-[#282828] items-center justify-center border-2 border-[#C6F135]">
              <Ionicons name="person" size={38} color="#C6F135" />
            </View>

            <View className="flex-1 ml-4">
              <Text className="text-white text-lg font-bold">
                {user.name}
              </Text>
              <Text className="text-gray-400 text-xs mt-1">
                {user.email}
              </Text>
            </View>
          </View>

          <TouchableOpacity
            activeOpacity={0.8}
            className="mt-5 bg-[#C6F135] rounded-xl py-3 flex-row items-center justify-center"
            onPress={() => Alert.alert('Edit Profile', 'Profile editing is not available yet.')}
          >
            <Ionicons name="create-outline" size={18} color="#090909" />
            <Text className="text-black font-bold ml-2">Edit Profile</Text>
          </TouchableOpacity>
        </View>

        {/* Personal Information */}
        <View className="px-6 mt-8">
          <SectionTitle>Personal Information</SectionTitle>

          <View className="bg-[#151515] border border-[#242424] rounded-2xl px-4">
            <DetailRow
              label="Full Name"
              value={user.name}
              icon="person-outline"
            />
            <DetailRow
              label="Email Address"
              value={user.email}
              icon="mail-outline"
            />
          </View>
        </View>

        {/* Customer Friend Requests */}
        <View className="px-6 mt-8">
          <SectionTitle>Friends</SectionTitle>

          <TouchableOpacity
            activeOpacity={0.85}
            onPress={() => navigation.navigate('Friends')}
            className="bg-[#151515] border border-[#343D20] rounded-2xl p-5 flex-row items-center"
          >
            <View className="w-14 h-14 rounded-2xl bg-[#252D17] items-center justify-center">
              <Ionicons name="people-outline" size={27} color="#C6F135" />
            </View>

            <View className="flex-1 ml-4">
              <Text className="text-white text-base font-bold">Find Friends</Text>
              <Text className="text-gray-400 text-xs mt-1">
                Manage requests and see your friends.
              </Text>
            </View>

            <Ionicons name="chevron-forward" size={23} color="#C6F135" />
          </TouchableOpacity>
        </View>

        {/* Group Booking */}
        <View className="px-6 mt-8">
          <SectionTitle>Group Booking</SectionTitle>

          <TouchableOpacity
            activeOpacity={0.85}
            onPress={() => navigation.navigate('GroupBookingChooseFriends')}
            className="bg-[#151515] border border-[#343D20] rounded-2xl p-5"
          >
            <View className="flex-row items-center">
              <View className="w-14 h-14 rounded-2xl bg-[#252D17] items-center justify-center">
                <Ionicons name="people-outline" size={28} color="#C6F135" />
              </View>

              <View className="flex-1 ml-4">
                <Text className="text-white text-base font-bold">
                  Bring Your People
                </Text>
                <Text className="text-gray-400 text-xs mt-1">
                  Book a pod together and split the cost equally.
                </Text>
              </View>

              <Ionicons name="chevron-forward" size={23} color="#C6F135" />
            </View>

            <View className="h-px bg-[#303030] my-4" />

            <View className="flex-row items-center justify-between">
              <View className="flex-row items-center">
                <Ionicons name="people" size={16} color="#C6F135" />
                <Text className="text-gray-300 text-xs ml-2">
                  Up to 4 participants
                </Text>
              </View>

              <Text className="text-[#C6F135] text-xs font-bold">
                Explore Group Booking
              </Text>
            </View>
          </TouchableOpacity>
        </View>

        {/* Account Settings */}
        <View className="px-6 mt-8">
          <SectionTitle>Account Settings</SectionTitle>

          <View className="bg-[#151515] border border-[#242424] rounded-2xl px-4">
            <SettingsRow
              title="Account Preferences"
              subtitle="Manage your language and region"
              icon="settings-outline"
            />
            <SettingsRow
              title="Change Password"
              subtitle="Keep your account secure"
              icon="lock-closed-outline"
            />
            <TouchableOpacity className="py-4" onPress={() => navigation.navigate('LinkProvider')}>
              <Text className="text-white text-sm font-semibold">Link Google or Facebook</Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* Notification Preferences */}
        <View className="px-6 mt-8">
          <SectionTitle>Notification Preferences</SectionTitle>

          <View className="bg-[#151515] border border-[#242424] rounded-2xl px-4">
            <View className="flex-row items-center py-4 border-b border-[#242424]">
              <View className="w-11 h-11 rounded-xl bg-[#202020] items-center justify-center mr-3">
                <Ionicons name="calendar-outline" size={20} color="#C6F135" />
              </View>

              <View className="flex-1">
                <Text className="text-white font-semibold text-sm">
                  Booking & Order Updates
                </Text>
                <Text className="text-gray-500 text-xs mt-1">
                  Sessions, invitations and cafe orders
                </Text>
              </View>

              <Switch
                value={bookingNotifications}
                onValueChange={setBookingNotifications}
                trackColor={{ false: '#444444', true: '#718D20' }}
                thumbColor={bookingNotifications ? '#C6F135' : '#BBBBBB'}
              />
            </View>

            <View className="flex-row items-center py-4">
              <View className="w-11 h-11 rounded-xl bg-[#202020] items-center justify-center mr-3">
                <Ionicons name="gift-outline" size={20} color="#C6F135" />
              </View>

              <View className="flex-1">
                <Text className="text-white font-semibold text-sm">
                  Offers & Fitness Tips
                </Text>
                <Text className="text-gray-500 text-xs mt-1">
                  Occasional news from FitPod
                </Text>
              </View>

              <Switch
                value={offersNotifications}
                onValueChange={setOffersNotifications}
                trackColor={{ false: '#444444', true: '#718D20' }}
                thumbColor={offersNotifications ? '#C6F135' : '#BBBBBB'}
              />
            </View>
          </View>
        </View>

        {/* Logout */}
        <View className="px-6 mt-10">
          <TouchableOpacity
            activeOpacity={0.8}
            onPress={() => { setLogoutError(''); setLogoutVisible(true); }}
            className="flex-row items-center justify-center bg-[#251313] border border-[#512323] rounded-xl py-4"
          >
            <MaterialCommunityIcons
              name="logout"
              size={21}
              color="#FF5555"
            />
            <Text className="text-[#FF5555] font-bold text-base ml-2">
              Logout
            </Text>
          </TouchableOpacity>
        </View>

        {/* Footer */}
        <View className="items-center mt-8">
          <Text className="text-gray-600 text-xs">
            FitPod · Your space. Your pace.
          </Text>
        </View>
      </ScrollView>
      <Modal
        visible={logoutVisible}
        transparent
        animationType="fade"
        onRequestClose={() => { if (!loggingOut) setLogoutVisible(false); }}
      >
        <View className="flex-1 bg-black/75 items-center justify-center px-6">
          <View className="w-full max-w-md bg-[#151515] border border-[#343D20] rounded-3xl p-6">
            <View className="w-14 h-14 rounded-2xl bg-[#252D17] items-center justify-center self-center mb-5">
              <MaterialCommunityIcons name="logout" size={26} color="#C6F135" />
            </View>
            <Text className="text-white text-xl font-bold text-center">Are you sure?</Text>
            <Text className="text-gray-400 text-sm text-center mt-3 leading-5">
              Are you sure you want to log out of your FitPod account?
            </Text>
            {!!logoutError && (
              <Text accessibilityRole="alert" className="text-[#FF7777] text-sm text-center mt-4">
                {logoutError}
              </Text>
            )}
            <View className="flex-row mt-7">
              <TouchableOpacity
                accessibilityRole="button"
                disabled={loggingOut}
                onPress={() => setLogoutVisible(false)}
                className="flex-1 rounded-xl border border-[#383838] py-3.5 items-center mr-3"
              >
                <Text className="text-white font-semibold">Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                accessibilityRole="button"
                disabled={loggingOut}
                onPress={handleLogout}
                className="flex-1 rounded-xl bg-[#C6F135] py-3.5 items-center"
              >
                <Text className="text-[#090909] font-bold">
                  {loggingOut ? 'Logging out…' : 'Yes, Logout'}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
};

export default ProfileScreen;
