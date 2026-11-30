/**
 * PickupPickerModal.js  (View component)
 * A sheet that slides up with the pickup times (every 15 minutes),
 * grouped under "Today" and "Tomorrow". Tapping a time chooses it.
 */
import React from 'react';
import { Modal, ScrollView, TouchableOpacity, View } from 'react-native';
import { X } from 'lucide-react-native';
import Text from './CafeText';
import { COLORS } from '../../constants/cafeTheme';

const PickupPickerModal = ({ visible, slots, selectedIso, onSelect, onClose }) => {
  // Group the slots by day word, keeping their order.
  const groups = [];
  slots.forEach((slot) => {
    const last = groups[groups.length - 1];
    if (last && last.dayWord === slot.dayWord) last.slots.push(slot);
    else groups.push({ dayWord: slot.dayWord, slots: [slot] });
  });

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.7)' }}>
        <TouchableOpacity style={{ flex: 1 }} onPress={onClose} accessibilityLabel="Close pickup times" />
        <View className="bg-[#171717] rounded-t-3xl border-t border-[#303030] px-5 pt-5 pb-8" style={{ maxHeight: '75%' }}>
          <View className="flex-row items-center justify-between">
            <Text className="text-white text-lg font-bold" accessibilityRole="header">
              Choose pickup time
            </Text>
            <TouchableOpacity onPress={onClose} accessibilityRole="button" accessibilityLabel="Close">
              <X size={22} color={COLORS.MUTED} />
            </TouchableOpacity>
          </View>
          <Text className="text-[#A0A0A0] text-xs mt-1 mb-4">FitPod Cafe counter · every 15 minutes</Text>

          {slots.length === 0 ? (
            <Text className="text-[#A0A0A0] text-sm">No pickup times are available right now. Try again when the cafe opens.</Text>
          ) : (
            <ScrollView showsVerticalScrollIndicator={false}>
              {groups.map((group) => (
                <View key={group.dayWord} className="mb-4">
                  <Text className="text-white text-sm font-semibold mb-2">{group.dayWord}</Text>
                  <View className="flex-row flex-wrap" style={{ gap: 8 }}>
                    {group.slots.map((slot) => {
                      const selected = slot.iso === selectedIso;
                      return (
                        <TouchableOpacity
                          key={slot.iso}
                          className={`py-3 rounded-lg items-center border ${selected ? 'bg-[#B6FF00] border-[#B6FF00]' : 'bg-[#222222] border-[#303030]'}`}
                          style={{ width: '31%' }}
                          onPress={() => onSelect(slot.iso)}
                          accessibilityRole="button"
                          accessibilityState={{ selected }}
                          accessibilityLabel={`${slot.dayWord} ${slot.clock}`}
                        >
                          <Text className={`text-xs font-semibold ${selected ? 'text-black' : 'text-white'}`}>{slot.clock}</Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </View>
              ))}
            </ScrollView>
          )}
        </View>
      </View>
    </Modal>
  );
};

export default PickupPickerModal;
