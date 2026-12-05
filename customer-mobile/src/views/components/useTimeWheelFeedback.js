import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo';
import * as Haptics from 'expo-haptics';

const tickSound = require('../../../assets/picker-tick.wav');
const settleSound = require('../../../assets/picker-settle.wav');

export default function useTimeWheelFeedback(active) {
  const players = useRef(null);
  const soundEnabled = useRef(true);
  const playbackToken = useRef(0);
  const lastTick = useRef(0);
  const lastHaptic = useRef(0);
  const hapticsAvailable = useRef(true);
  const [canPlaySound, setCanPlaySound] = useState(false);
  const [soundOn, setSoundOn] = useState(true);

  useEffect(() => {
    if (!active || !['android', 'ios'].includes(Platform.OS)) return undefined;
    let alive = true;
    const ownedPlayers = [];
    const stop = () => {
      playbackToken.current += 1;
      for (const player of ownedPlayers) {
        try { player.pause(); } catch { /* The native player may already be released. */ }
      }
    };

    const initialize = async () => {
      if (!requireOptionalNativeModule('ExpoAudio')) return;
      const { createAudioPlayer, setAudioModeAsync } = await import('expo-audio');
      await setAudioModeAsync({ playsInSilentMode: false, interruptionMode: 'mixWithOthers', shouldPlayInBackground: false });
      if (!alive) return;
      for (const [source, volume] of [[tickSound, 0.25], [settleSound, 0.32]]) {
        const player = createAudioPlayer(source, { preferredForwardBufferDuration: 0.1, allowsExternalPlayback: false });
        ownedPlayers.push(player);
        player.volume = volume;
      }
      players.current = ownedPlayers;
      setCanPlaySound(true);
    };

    initialize().catch(() => { if (alive) setCanPlaySound(false); });
    const subscription = AppState.addEventListener('change', (state) => {
      if (state !== 'active') stop();
    });
    return () => {
      alive = false;
      stop();
      subscription.remove();
      players.current = null;
      setCanPlaySound(false);
      for (const player of ownedPlayers) {
        try { player.remove(); } catch { /* The native player may already be released. */ }
      }
    };
  }, [active]);

  const toggleSound = () => {
    soundEnabled.current = !soundEnabled.current;
    setSoundOn(soundEnabled.current);
    if (!soundEnabled.current) {
      playbackToken.current += 1;
      for (const player of players.current || []) {
        try { player.pause(); } catch { /* Playback is optional. */ }
      }
    }
  };

  const feedback = useCallback((settled) => {
    if (!active || (AppState.currentState && AppState.currentState !== 'active')) return;
    const now = Date.now();
    if (now - lastHaptic.current >= (settled ? 42 : 64) && hapticsAvailable.current) {
      lastHaptic.current = now;
      Promise.resolve().then(() => {
        if (!requireOptionalNativeModule('ExpoHaptics')) {
          hapticsAvailable.current = false;
          return;
        }
        if (Platform.OS === 'android') {
          return Haptics.performAndroidHapticsAsync(settled
            ? Haptics.AndroidHaptics.Confirm : Haptics.AndroidHaptics.Segment_Frequent_Tick);
        }
        if (Platform.OS === 'ios') {
          return settled ? Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light) : Haptics.selectionAsync();
        }
      }).catch(() => { hapticsAvailable.current = false; });
    }

    if (!soundEnabled.current || !players.current || (!settled && now - lastTick.current < 48)) return;
    lastTick.current = now;
    const player = players.current[settled ? 1 : 0];
    const other = players.current[settled ? 0 : 1];
    const token = ++playbackToken.current;
    Promise.resolve().then(async () => {
      if (token !== playbackToken.current || !player.isLoaded || (!settled && other.playing)) return;
      if (other.playing) other.pause();
      await player.seekTo(0);
      if (token === playbackToken.current) player.play();
    }).catch(() => { /* Native audio is optional. */ });
  }, [active]);

  return { canPlaySound, soundOn, toggleSound, feedback };
}
