import React from 'react';
import { View, Text, TouchableOpacity } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  Home,
  CalendarDays,
  Coffee,
  Plus,
  User,
} from 'lucide-react-native';

const GREEN = '#B6FF00';
const BACKGROUND = '#000000';
const BORDER = '#303030';
const WHITE = '#FFFFFF';

const ICONS = {
  Home,
  BookingHistory: CalendarDays,
  Bookings: Plus,
  Cafe: Coffee,
  Profile: User,
};

const NAVIGATION_ORDER = ['Home', 'BookingHistory', 'Bookings', 'Cafe', 'Profile'];

const NavigationBar = ({ state, navigation }) => {
  const insets = useSafeAreaInsets();
  const activeRoute = state.routes[state.index];
  const selectedTab = activeRoute.name === 'GroupInvitation' ? 'Bookings'
    : activeRoute.name === 'BookingConfirmation' ? 'BookingHistory' : activeRoute.name;

  return (
    <View
      className="flex-row border-t"
      style={{
        backgroundColor: BACKGROUND,
        borderTopColor: BORDER,
        paddingBottom: insets.bottom,
        paddingLeft: insets.left + 4,
        paddingRight: insets.right + 4,
        borderTopWidth: 1,
      }}
    >
      {NAVIGATION_ORDER
        .map((routeName) => state.routes.find((route) => route.name === routeName))
        .filter(Boolean)
        .map((route) => {
          const focused = selectedTab === route.name;
          const Icon = ICONS[route.name];
          const isCreateBooking = route.name === 'Bookings';
          const label = route.name === 'BookingHistory' ? 'Bookings' : route.name;

          const onPress = () => {
            const event = navigation.emit({
              type: 'tabPress',
              target: route.key,
              canPreventDefault: true,
            });

            if (activeRoute.key !== route.key && !event.defaultPrevented) {
              navigation.navigate(route.name);
            }
          };

          return (
            <TouchableOpacity
              key={route.key}
              className="flex-1 h-[62px] items-center justify-center"
              accessibilityRole="tab"
              accessibilityLabel={isCreateBooking ? 'Create booking' : label}
              accessibilityState={{ selected: focused }}
              onPress={onPress}
              activeOpacity={0.8}
            >
              {isCreateBooking ? (
                <View
                  className="h-11 w-11 items-center justify-center rounded-full"
                  style={{ backgroundColor: GREEN }}
                >
                  <Icon size={24} color={BACKGROUND} strokeWidth={2.4} />
                </View>
              ) : (
                <>
                  <Icon size={21} color={focused ? GREEN : WHITE} strokeWidth={1.8} />
                  <Text
                    className="text-[10px] mt-[5px]"
                    style={{
                      color: focused ? GREEN : WHITE,
                      fontWeight: focused ? '600' : '400',
                    }}
                  >
                    {label}
                  </Text>
                </>
              )}
            </TouchableOpacity>
          );
        })}
    </View>
  );
};

export default NavigationBar;
