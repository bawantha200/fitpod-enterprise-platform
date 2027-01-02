import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Check, MessageCircle, Minus, Plus, Send, X } from 'lucide-react-native';
import useChatbotViewModel from '../viewmodels/useChatbotViewModel';
import { formatSupportContact, MAX_QUESTION_LENGTH } from '../models/chatbotModel';

const GREEN = '#B6FF00';
const BACKGROUND = '#090909';
const SURFACE = '#171717';
const BORDER = '#303030';
const MUTED = '#A0A0A0';
const PRIVACY_NOTICE = 'FitPod Assistant uses AI to answer general questions using approved information. Supported topics may be processed by an external AI provider. Please do not share passwords, payment details, booking identifiers, or personal information.';

const timeLabel = (timestamp) => new Date(timestamp).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

const AgeConfirmation = ({ loading, error, onConfirm, onCancel }) => {
  const [checked, setChecked] = useState(false);
  return (
    <View accessibilityRole="summary" style={{ flex: 1, justifyContent: 'center', padding: 24, gap: 15 }}>
      <View style={{ width: 46, height: 46, borderRadius: 15, backgroundColor: '#181D0E', borderWidth: 1, borderColor: '#52651E', alignItems: 'center', justifyContent: 'center' }}>
        <MessageCircle size={22} color={GREEN} />
      </View>
      <Text accessibilityRole="header" style={{ color: '#FFFFFF', fontSize: 20, fontWeight: '800' }}>Age Confirmation</Text>
      <Text style={{ color: '#C8C8C8', fontSize: 14, lineHeight: 20 }}>You must be 18 years of age or older to use the FitPod AI Assistant.</Text>
      <TouchableOpacity accessibilityRole="checkbox" accessibilityState={{ checked }} onPress={() => setChecked((value) => !value)} style={{ minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 11 }}>
        <View style={{ width: 22, height: 22, borderRadius: 5, borderWidth: 1, borderColor: checked ? GREEN : '#777777', backgroundColor: checked ? GREEN : 'transparent', alignItems: 'center', justifyContent: 'center' }}>
          {checked && <Check size={15} color={BACKGROUND} strokeWidth={3} />}
        </View>
        <Text style={{ flex: 1, color: '#F0F0F0', fontSize: 14, lineHeight: 20 }}>I confirm that I am 18 years of age or older.</Text>
      </TouchableOpacity>
      {!!error && <Text accessibilityRole="alert" style={{ color: '#FFD5CF', fontSize: 13 }}>{error}</Text>}
      <TouchableOpacity accessibilityRole="button" accessibilityState={{ disabled: !checked || loading }} disabled={!checked || loading} onPress={onConfirm}
        style={{ minHeight: 48, borderRadius: 14, paddingHorizontal: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: !checked || loading ? '#46511D' : GREEN }}>
        <Text style={{ color: !checked || loading ? '#AAB77A' : BACKGROUND, fontWeight: '800' }}>{loading ? 'Confirming…' : 'Confirm & Continue'}</Text>
      </TouchableOpacity>
      <TouchableOpacity accessibilityRole="button" disabled={loading} onPress={onCancel} style={{ minHeight: 46, borderRadius: 13, borderWidth: 1, borderColor: BORDER, alignItems: 'center', justifyContent: 'center' }}>
        <Text style={{ color: '#E6E6E6', fontWeight: '700' }}>Cancel</Text>
      </TouchableOpacity>
    </View>
  );
};

const ChatbotPanel = ({ visible, settings, authenticated, onClose }) => {
  const model = useChatbotViewModel(settings, authenticated);
  const scrollRef = useRef(null);
  const supportText = formatSupportContact(settings.supportContact);

  useEffect(() => {
    if (visible) requestAnimationFrame(() => scrollRef.current?.scrollToEnd({ animated: true }));
  }, [visible, model.messages.length, model.isLoading, model.error]);

  const minimize = () => {
    Keyboard.dismiss();
    onClose();
  };
  const close = () => {
    model.resetConversation();
    minimize();
  };

  return (
    <Modal visible={visible} animationType="slide" statusBarTranslucent onRequestClose={minimize}>
      <SafeAreaView edges={['top', 'left', 'right', 'bottom']} style={{ flex: 1, backgroundColor: BACKGROUND }} accessibilityViewIsModal>
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 18, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: BORDER, backgroundColor: SURFACE }}>
            <View style={{ width: 42, height: 42, borderRadius: 15, backgroundColor: GREEN, alignItems: 'center', justifyContent: 'center', marginRight: 11 }}>
              <MessageCircle size={23} color={BACKGROUND} strokeWidth={2.2} />
            </View>
            <View style={{ flex: 1 }}>
              <Text accessibilityRole="header" numberOfLines={1} style={{ color: '#FFFFFF', fontSize: 17, fontWeight: '800' }}>{settings.displayName}</Text>
              <Text numberOfLines={1} style={{ color: MUTED, fontSize: 12, marginTop: 3 }}>{settings.subtitle}</Text>
            </View>
            {model.ageConfirmed && <TouchableOpacity accessibilityRole="button" accessibilityLabel="Start a new conversation" onPress={model.resetConversation} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 14 }}>
              <Plus size={21} color={GREEN} />
            </TouchableOpacity>}
            <TouchableOpacity accessibilityRole="button" accessibilityLabel="Minimize chat" onPress={minimize} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 14 }}>
              <Minus size={22} color="#FFFFFF" />
            </TouchableOpacity>
            <TouchableOpacity accessibilityRole="button" accessibilityLabel="Close chat" onPress={close} style={{ width: 40, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 14 }}>
              <X size={21} color="#FFFFFF" />
            </TouchableOpacity>
          </View>

          <Text accessibilityRole="text" style={{ color: '#D0D0D0', backgroundColor: '#111311', borderBottomWidth: 1, borderBottomColor: BORDER, paddingHorizontal: 16, paddingVertical: 10, fontSize: 11, lineHeight: 16 }}>
            {PRIVACY_NOTICE}
          </Text>

          {!model.ageConfirmed ? <AgeConfirmation loading={model.isConfirmingAge} error={model.ageError}
            onConfirm={model.confirmAge} onCancel={() => { Keyboard.dismiss(); model.clearAgeConfirmation(); onClose(); }} /> : <>
          <ScrollView
            ref={scrollRef}
            style={{ flex: 1 }}
            contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 18, paddingBottom: 14 }}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            onContentSizeChange={() => scrollRef.current?.scrollToEnd({ animated: true })}
          >
            <View style={{ alignSelf: 'center', backgroundColor: '#121212', borderRadius: 16, borderWidth: 1, borderColor: BORDER, paddingHorizontal: 12, paddingVertical: 8, marginBottom: 18 }}>
              <Text style={{ color: MUTED, fontSize: 11 }}>FitPod customer support</Text>
            </View>

            {model.messages.map((message) => {
              const isCustomer = message.role === 'user';
              return (
                <View key={message.id} style={{ alignSelf: isCustomer ? 'flex-end' : 'flex-start', maxWidth: '86%', marginBottom: 12 }}>
                  <View style={{ backgroundColor: isCustomer ? '#283000' : SURFACE, borderWidth: 1, borderColor: isCustomer ? '#536600' : BORDER, borderRadius: 18, borderBottomRightRadius: isCustomer ? 5 : 18, borderBottomLeftRadius: isCustomer ? 18 : 5, paddingHorizontal: 14, paddingVertical: 11 }}>
                    <Text selectable style={{ color: '#FFFFFF', fontSize: 15, lineHeight: 21 }}>{message.text}</Text>
                  </View>
                  <Text style={{ color: '#777777', fontSize: 10, marginTop: 4, alignSelf: isCustomer ? 'flex-end' : 'flex-start' }}>{timeLabel(message.timestamp)}</Text>
                </View>
              );
            })}

            {model.messages.length === 1 && settings.suggestedQuestions.length > 0 && (
              <View style={{ marginTop: 8, marginBottom: 14 }}>
                <Text style={{ color: MUTED, fontSize: 12, marginBottom: 9 }}>Suggested questions</Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                  {settings.suggestedQuestions.map((suggestion, index) => (
                    <TouchableOpacity key={`${index}-${suggestion}`} accessibilityRole="button" accessibilityLabel={`Ask: ${suggestion}`} disabled={model.isLoading} onPress={() => model.sendQuestion(suggestion)} style={{ borderRadius: 18, borderWidth: 1, borderColor: '#536600', backgroundColor: '#151A08', paddingHorizontal: 12, paddingVertical: 10, minHeight: 42, justifyContent: 'center' }}>
                      <Text style={{ color: GREEN, fontSize: 13 }}>{suggestion}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </View>
            )}

            {model.isLoading && (
              <View accessibilityRole="progressbar" accessibilityLabel="Assistant is preparing a response" style={{ alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 9, backgroundColor: SURFACE, borderWidth: 1, borderColor: BORDER, borderRadius: 16, paddingHorizontal: 13, paddingVertical: 11, marginBottom: 12 }}>
                <ActivityIndicator size="small" color={GREEN} />
                <Text style={{ color: MUTED, fontSize: 13 }}>Preparing a response…</Text>
              </View>
            )}

            {!!model.error && (
              <View style={{ borderWidth: 1, borderColor: '#7A3A32', backgroundColor: '#241512', borderRadius: 14, padding: 13, marginBottom: 12 }}>
                <Text accessibilityRole="alert" style={{ color: '#FFD5CF', fontSize: 13, lineHeight: 19 }}>{model.error.message}</Text>
                <TouchableOpacity accessibilityRole="button" accessibilityLabel="Retry sending your question" disabled={model.isLoading} onPress={() => model.retry()} style={{ alignSelf: 'flex-start', minHeight: 42, flexDirection: 'row', alignItems: 'center', gap: 7, marginTop: 6, paddingHorizontal: 7 }}>
                  <Text style={{ color: GREEN, fontWeight: '700' }}>Retry</Text>
                </TouchableOpacity>
              </View>
            )}

            {supportText ? <Text style={{ color: '#888888', fontSize: 12, lineHeight: 18, marginTop: 4 }}>Support contact: {supportText}</Text> : null}
          </ScrollView>

          <View style={{ borderTopWidth: 1, borderTopColor: BORDER, paddingHorizontal: 14, paddingTop: 10, paddingBottom: 8, backgroundColor: SURFACE }}>
            {!!model.validationError && <Text accessibilityRole="alert" style={{ color: '#FFB4A8', fontSize: 12, marginBottom: 6 }}>{model.validationError}</Text>}
            <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 9 }}>
              <TextInput
                accessibilityLabel="Message FitPod Assistant"
                value={model.question}
                onChangeText={model.setQuestion}
                placeholder="Ask a question…"
                placeholderTextColor="#858585"
                multiline
                maxLength={MAX_QUESTION_LENGTH}
                editable={!model.isLoading}
                returnKeyType="send"
                blurOnSubmit={false}
                onSubmitEditing={() => model.sendQuestion()}
                style={{ flex: 1, minHeight: 48, maxHeight: 112, borderRadius: 16, borderWidth: 1, borderColor: BORDER, backgroundColor: '#101010', color: '#FFFFFF', paddingHorizontal: 14, paddingVertical: 12, fontSize: 15 }}
              />
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel="Send message"
                accessibilityState={{ disabled: model.isLoading || !model.question.trim() }}
                disabled={model.isLoading || !model.question.trim()}
                onPress={() => model.sendQuestion()}
                style={{ width: 48, height: 48, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: model.isLoading || !model.question.trim() ? '#46511D' : GREEN }}
              >
                <Send size={19} color={model.isLoading || !model.question.trim() ? '#AAB77A' : BACKGROUND} />
              </TouchableOpacity>
            </View>
            <Text style={{ alignSelf: 'flex-end', color: '#777777', fontSize: 10, marginTop: 5 }}>{model.question.length}/{MAX_QUESTION_LENGTH}</Text>
          </View>
          </>}
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
};

export default ChatbotPanel;
