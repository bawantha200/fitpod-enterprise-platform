import React, { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { MessageCircle } from 'lucide-react-native';
import { useAuthSession } from '../../../viewmodels/AuthSessionProvider';
import { getAuthenticatedChatbotIdentity } from '../models/chatbotModel';
import { createChatbotApi } from '../services/chatbotApi';
import ChatbotPanel from './ChatbotPanel';

const GREEN = '#B6FF00';
const BACKGROUND = '#090909';

const CustomerChatbotHost = () => {
  const { status, user } = useAuthSession();
  const insets = useSafeAreaInsets();
  const identity = getAuthenticatedChatbotIdentity(status, user);
  const authenticated = identity !== null;
  const [settingsState, setSettingsState] = useState({ identity: null, status: 'loading', settings: null });
  const [open, setOpen] = useState(false);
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
    if (settingsState.status !== 'ready') return;
    setOpen(true);
    void refreshSettings();
  };

  if (!authenticated || !identity || settingsState.identity !== identity
    || settingsState.status !== 'ready' || !settingsState.settings) return null;

  return (
    <View pointerEvents="box-none" style={StyleSheet.absoluteFill}>
      <TouchableOpacity
        accessibilityRole="button"
        accessibilityLabel={`Open ${settingsState.settings.displayName}`}
        accessibilityHint="Opens customer support chat"
        onPress={openChat}
        activeOpacity={0.88}
        style={{ position: 'absolute', right: Math.max(insets.right, 16), bottom: insets.bottom + 76, minHeight: 54, borderRadius: 18, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', gap: 9, backgroundColor: GREEN, borderWidth: 1, borderColor: '#D9FF73', shadowColor: '#000000', shadowOffset: { width: 0, height: 5 }, shadowOpacity: 0.28, shadowRadius: 8, elevation: 8 }}
      >
        <MessageCircle size={21} color={BACKGROUND} strokeWidth={2.2} />
        <Text numberOfLines={1} style={{ color: BACKGROUND, fontSize: 14, fontWeight: '800', maxWidth: 190 }}>{settingsState.settings.launcherText}</Text>
      </TouchableOpacity>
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
