import React, { useEffect, useRef, useState } from 'react';
import { Animated, AppState, Clipboard, ScrollView, TouchableOpacity, View } from 'react-native';
import { useAuthSession } from '../../viewmodels/AuthSessionProvider';
import { useIsFocused } from '@react-navigation/native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ArrowLeft, Lock, LockOpen } from 'lucide-react-native';
import Text from '../components/AppText';
import AccessPassCard from '../components/AccessPassCard';
import { useDemoPass, message, stamp } from '../../features/booking/useDemoPass';
import { ACCESS_DEMO } from '../../config/api';

function Action({ children, onPress, disabled }) {
  return <TouchableOpacity accessibilityRole="button" disabled={disabled} onPress={onPress}
    style={{ opacity: disabled ? 0.45 : 1 }} className="mt-4 rounded-2xl bg-[#B6FF00] p-4">
    <Text className="text-center font-bold text-black">{children}</Text>
  </TouchableOpacity>;
}

function Session({ id }) {
  const { pass, state, countdown, active, phase, history, request, retry, enabled, outcome, toggle } = useDemoPass(id);
  const visible = Boolean(active && pass?.passcode);
  const [notice, notify] = useState('');
  function show() { notify(''); toggle(); }
  async function copy() {
    if (!visible || Date.now() + pass.offset >= pass.end) return;
    try {
      await Clipboard.setString(pass.passcode);
      if (ACCESS_DEMO) {
        // The isolated USB rehearsal checks the system clipboard without displaying its contents.
        if (await Clipboard.getString() !== pass.passcode) return notify('Clipboard check failed');
        await Clipboard.setString('');
        notify(await Clipboard.getString() === '' ? 'Copy verified and cleared' : 'Clear clipboard manually');
      } else notify('Copied to clipboard');
    }
    catch { notify('Clipboard unavailable.'); }
  }
  const windowText = Number.isFinite(pass?.start) && Number.isFinite(pass?.end)
    ? stamp(pass.start) + ' – ' + stamp(pass.end) : 'Unavailable';
  const [detail, expand] = useState(null);
  const motion = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const animation = Animated.timing(motion, {
      toValue: ['UNLOCKING', 'UNLOCKED'].includes(phase) ? 1 : 0,
      duration: 550, useNativeDriver: true,
    });
    animation.start();
    return () => animation.stop();
  }, [motion, phase]);
  if (!pass) return <Text className="mt-5 text-white">Checking access…</Text>;
  const Icon = phase === 'UNLOCKED' ? LockOpen : Lock;
  return <>
    <Text className="mt-4 font-bold text-white">{message(state)} {countdown}</Text>
    {pass.podName && <AccessPassCard demoOnly bookingId={id} guestName="FitPod member"
      podName={pass.podName + ' · ' + (pass.podNumber ?? pass.podId)}
      statusLabel={state} passStatus={state}
      passcode={active ? pass.passcode : ''} canRevealPasscode={active}
      passcodeVisible={visible} onTogglePasscode={show}
      validOn="Asia/Colombo" accessTime={windowText}
      duration={countdown || message(state)} unavailableMessage={message(state)} showQrPlaceholder={false} />}
    {active && <Text className="mt-3 text-white">Enter every digit on the pod keypad, including leading zeros. Simulated code only.</Text>}
    {visible && <><Action onPress={copy}>Copy passcode</Action><Text accessibilityLiveRegion="polite" className="text-white">{notice}</Text></>}
    <View className="mt-5 flex-row items-center">
      <Animated.View style={{ transform: [{ rotate: motion.interpolate({ inputRange: [0,1], outputRange: ['0deg','-18deg'] }) }] }}>
        <Icon color="#B6FF00" size={30} />
      </Animated.View>
      <Text className="ml-3 font-bold text-white">{pass.provider === 'MOCK' ? 'Simulated keypad' : 'Demo - ' + phase}</Text>
    </View>
    <Text accessibilityLiveRegion="polite" className="mt-2 text-white">{outcome}</Text>
    {pass.provider === 'DEMO' && <Action disabled={!enabled} onPress={request}>Request Pod Access</Action>}
    <Action disabled={phase === 'VERIFYING'} onPress={retry}>Refresh access & history</Action>
    <Text className="mt-6 text-lg font-bold text-white">My access history</Text>
    <Text className="mt-2 text-gray-300">This booking · current demo session</Text>
    {!history?.length ? <Text className="mt-3 text-white">{history === null ? 'Loading history…'
      : history === false ? 'History unavailable. Refresh to retry.' : 'No access requests yet.'}</Text>
      : history.map(row => <TouchableOpacity key={row.id} accessibilityRole="button"
        className="mt-3 rounded-2xl bg-[#171717] p-4" onPress={() => expand(detail === row.id ? null : row.id)}>
        <Text className="text-white">{stamp(row.at)} · {message(row.result)} · Details</Text>
        {detail === row.id && <Text className="mt-2 text-gray-300">Demo · {row.podName} · {row.bookingId} · {message(row.reason)} · Colombo time</Text>}
      </TouchableOpacity>)}
  </>;
}

export default function AccessPassScreen({ navigation, route }) {
  const focused = useIsFocused();
  const { status, user } = useAuthSession();
  const [foreground, setForeground] = useState(AppState.currentState);
  useEffect(() => {
    const listener = AppState.addEventListener('change', setForeground);
    return () => listener.remove();
  }, []);
  const id = route.params?.bookingId;
  return <SafeAreaView className="flex-1 bg-black">
    <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 60 }}>
      <TouchableOpacity accessibilityLabel="Back" onPress={() => navigation.goBack()} className="py-3">
        <ArrowLeft color="white" />
      </TouchableOpacity>
      <Text className="text-2xl font-bold text-white">My access pass</Text>
      <Text className="mt-3 font-bold text-[#B6FF00]">DEMO MODE · Simulated door only</Text>
      <Text className="mt-2 text-gray-300">Booking {id}</Text>
      {!id ? <Text className="text-white">Access denied</Text> :
        focused && foreground === 'active' && status === 'authenticated' && user?.id &&
        <Session key={id + ':' + user.id} id={id} />}
    </ScrollView>
  </SafeAreaView>;
}
