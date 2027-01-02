import React, { useCallback, useEffect, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { PanResponder, StyleSheet, Text, TouchableOpacity, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { MessageCircle } from 'lucide-react-native';
import { useAuthSession } from '../../../viewmodels/AuthSessionProvider';
import {
  CHATBOT_LAUNCHER_POSITION_KEY,
  clampChatbotLauncherPosition,
  createChatbotLauncherResponderConfig,
  defaultChatbotLauncherPosition,
  getAuthenticatedChatbotIdentity,
  parseChatbotLauncherPositionPreference,
} from '../models/chatbotModel';
import { createChatbotApi } from '../services/chatbotApi';
import ChatbotPanel from './ChatbotPanel';

const GREEN = '#B6FF00';
const BACKGROUND = '#090909';

const CustomerChatbotHost = () => {
  const { status, user } = useAuthSession();
  const insets = useSafeAreaInsets();
  const dimensions = useWindowDimensions();
  const identity = getAuthenticatedChatbotIdentity(status, user);
  const authenticated = identity !== null;
  const [settingsState, setSettingsState] = useState({ identity: null, status: 'loading', settings: null });
  const [open, setOpen] = useState(false);
  const [launcherSize, setLauncherSize] = useState({ width: 160, height: 54 });
  const boundsRef = useRef(null);
  const positionRef = useRef(null);
  const userMovedPositionRef = useRef(false);
  const suppressPressRef = useRef(false);
  const bounds = {
    width: dimensions.width,
    height: dimensions.height,
    buttonWidth: launcherSize.width,
    buttonHeight: launcherSize.height,
    insets,
  };
  boundsRef.current = bounds;
  const [position, setPosition] = useState(() => defaultChatbotLauncherPosition(bounds));
  positionRef.current = position;
  const sequenceRef = useRef(0);
  const requestRef = useRef(null);
  const apiRef = useRef(null);
  if (!apiRef.current) apiRef.current = createChatbotApi();

  const refreshSettings = useCallback(async ({ showLoading = false } = {}) => {
    if (!identity) return;
    requestRef.current?.abort();
    const controller = new AbortController();
    const sequence = ++sequenceRef.current;
    requestRef.current = controller;
    if (showLoading) setSettingsState({ identity, status: 'loading', settings: null });
    try {
      const settings = await apiRef.current.getSettings({ authenticated, signal: controller.signal });
      if (sequenceRef.current === sequence && !controller.signal.aborted) {
        setSettingsState({ identity, status: settings.enabled ? 'ready' : 'disabled', settings: settings.enabled ? settings : null });
        if (!settings.enabled) setOpen(false);
      }
    } catch {
      if (sequenceRef.current === sequence && !controller.signal.aborted) {
        setSettingsState({ identity, status: 'unavailable', settings: null });
        setOpen(false);
      }
    } finally {
      if (requestRef.current === controller) requestRef.current = null;
    }
  }, [authenticated, identity]);

  useEffect(() => {
    setOpen(false);
    if (!identity) {
      sequenceRef.current += 1;
      requestRef.current?.abort();
      requestRef.current = null;
      setSettingsState({ identity: null, status: 'loading', settings: null });
      return undefined;
    }
    void refreshSettings({ showLoading: true });
    return () => {
      sequenceRef.current += 1;
      requestRef.current?.abort();
      requestRef.current = null;
    };
  }, [identity, refreshSettings]);

  const openChat = () => {
    if (suppressPressRef.current) { suppressPressRef.current = false; return; }
    if (settingsState.status !== 'ready') return;
    setOpen(true);
    void refreshSettings();
  };

  useEffect(() => {
    let active = true;
    AsyncStorage.getItem(CHATBOT_LAUNCHER_POSITION_KEY).then((stored) => {
      if (!active || userMovedPositionRef.current) return;
      const restored = parseChatbotLauncherPositionPreference(stored, boundsRef.current);
      if (restored) {
        positionRef.current = restored;
        setPosition(restored);
      }
    }).catch(() => {});
    return () => { active = false; };
  }, []);

  useEffect(() => {
    const clamped = clampChatbotLauncherPosition(positionRef.current, boundsRef.current);
    positionRef.current = clamped;
    setPosition(clamped);
  }, [dimensions.width, dimensions.height, insets.top, insets.right, insets.bottom, insets.left, launcherSize.width, launcherSize.height]);

  const panResponderRef = useRef(null);
  if (!panResponderRef.current) {
    panResponderRef.current = PanResponder.create(createChatbotLauncherResponderConfig({
      getPosition: () => positionRef.current,
      getBounds: () => boundsRef.current,
      setPosition: (next) => { positionRef.current = next; setPosition(next); },
      persistPosition: (next) => { AsyncStorage.setItem(CHATBOT_LAUNCHER_POSITION_KEY, JSON.stringify(next)).catch(() => {}); },
      suppressPress: () => {
        suppressPressRef.current = true;
        setTimeout(() => { suppressPressRef.current = false; }, 250);
      },
      onDragStart: () => { userMovedPositionRef.current = true; },
    }));
  }

  if (!authenticated || !identity || settingsState.identity !== identity
    || settingsState.status !== 'ready' || !settingsState.settings) return null;

  return (
    <View pointerEvents="box-none" style={StyleSheet.absoluteFill}>
      <View {...panResponderRef.current.panHandlers} style={{ position: 'absolute', left: position.x, top: position.y }}>
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel={`Open ${settingsState.settings.displayName}`}
          accessibilityHint="Opens customer support chat"
          onPress={openChat}
          activeOpacity={0.88}
          onLayout={({ nativeEvent }) => {
            const nextSize = { width: nativeEvent.layout.width, height: nativeEvent.layout.height };
            if (nextSize.width !== launcherSize.width || nextSize.height !== launcherSize.height) setLauncherSize(nextSize);
          }}
          style={{ minHeight: 54, borderRadius: 18, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', gap: 9, backgroundColor: GREEN, borderWidth: 1, borderColor: '#D9FF73', shadowColor: '#000000', shadowOffset: { width: 0, height: 5 }, shadowOpacity: 0.28, shadowRadius: 8, elevation: 8 }}
        >
          <MessageCircle size={21} color={BACKGROUND} strokeWidth={2.2} />
          <Text numberOfLines={1} style={{ color: BACKGROUND, fontSize: 14, fontWeight: '800', maxWidth: 190 }}>{settingsState.settings.launcherText}</Text>
        </TouchableOpacity>
      </View>
      <ChatbotPanel
        key={identity}
        visible={open}
        settings={settingsState.settings}
        authenticated={authenticated}
        onClose={() => setOpen(false)}
      />
    </View>
  );
};

export default CustomerChatbotHost;
