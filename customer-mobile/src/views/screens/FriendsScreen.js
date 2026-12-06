import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Platform,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import friendService from '../../services/friendService';

const FILTERS = [
  { key: 'friends', label: 'Friends' },
  { key: 'received', label: 'Received' },
  { key: 'sent', label: 'Sent' },
];

const getErrorMessage = (error, fallback) =>
  error.response?.data?.message || error.message || fallback;

const FriendsScreen = ({ navigation }) => {
  const [section, setSection] = useState('friends');
  const [query, setQuery] = useState('');
  const [friends, setFriends] = useState([]);
  const [received, setReceived] = useState([]);
  const [sent, setSent] = useState([]);
  const [searchResults, setSearchResults] = useState([]);
  const [loading, setLoading] = useState(true);
  const [workingId, setWorkingId] = useState(null);
  const [error, setError] = useState('');
  const searchSequence = useRef(0);
  const previousSearch = useRef('');
  const isSearching = query.trim().length > 0;

  const loadSection = useCallback(async (target = section) => {
    setLoading(true);
    setError('');
    try {
      const result = target === 'received' ? await friendService.received()
        : target === 'sent' ? await friendService.sent()
          : await friendService.friends();
      const rows = result || [];
      if (target === 'received') setReceived(rows);
      else if (target === 'sent') setSent(rows);
      else setFriends(rows);
    } catch (requestError) {
      setError(getErrorMessage(requestError, 'Could not load your friends.'));
    } finally {
      setLoading(false);
    }
  }, [section]);

  useEffect(() => {
    loadSection(section);
  }, [loadSection, section]);

  useEffect(() => {
    const trimmedQuery = query.trim();
    const sequence = ++searchSequence.current;
    if (!trimmedQuery) {
      setSearchResults([]);
      setError('');
      if (previousSearch.current) {
        setLoading(false);
        setSection('friends');
      }
      previousSearch.current = '';
      return undefined;
    }
    previousSearch.current = trimmedQuery;

    const timer = setTimeout(async () => {
      setLoading(true);
      setError('');
      try {
        const results = await friendService.search(trimmedQuery);
        if (sequence === searchSequence.current) setSearchResults(results || []);
      } catch (requestError) {
        if (sequence === searchSequence.current) {
          setError(getErrorMessage(requestError, 'Customer search failed.'));
        }
      } finally {
        if (sequence === searchSequence.current) setLoading(false);
      }
    }, 350);

    return () => clearTimeout(timer);
  }, [query]);

  const refreshCurrent = async () => {
    if (isSearching) {
      const results = await friendService.search(query.trim());
      setSearchResults(results || []);
    } else {
      await loadSection(section);
    }
  };

  const runAction = async (id, action) => {
    setWorkingId(id);
    setError('');
    try {
      await action();
      await refreshCurrent();
    } catch (requestError) {
      setError(getErrorMessage(requestError, 'That action could not be completed.'));
    } finally {
      setWorkingId(null);
    }
  };

  const confirmRemove = item => {
    const remove = () => runAction(item.request_id, () => friendService.remove(item.request_id));
    if (Platform.OS === 'web') {
      if (window.confirm(`Remove ${item.name} from your friends?`)) remove();
      return;
    }
    Alert.alert('Remove friend', `Remove ${item.name} from your friends?`, [
      { text: 'Keep friend', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: remove },
    ]);
  };

  const selectSection = key => {
    previousSearch.current = '';
    setQuery('');
    setSection(key);
  };

  const actionButton = (id, label, onPress, primary = false, icon) => (
    <TouchableOpacity
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={!!workingId}
      onPress={onPress}
      activeOpacity={0.78}
      className={`min-h-10 flex-row items-center justify-center rounded-xl px-3 ${primary ? 'bg-[#C6F135]' : 'bg-[#242424]'}`}
    >
      {icon && <Ionicons name={icon} size={15} color={primary ? '#090909' : '#FFFFFF'} />}
      <Text className={`text-xs font-bold ${icon ? 'ml-1.5' : ''} ${primary ? 'text-[#090909]' : 'text-white'}`}>
        {workingId === id ? 'Please wait' : label}
      </Text>
    </TouchableOpacity>
  );

  const personRow = (item, mode) => {
    const id = item.request_id || item.customer_id;
    const onAdd = () => runAction(id, () => friendService.send(item.customer_id));
    return (
      <View key={`${mode}-${id}`} className="flex-row items-center py-4 border-b border-[#292929]">
        <View className="h-12 w-12 rounded-full bg-[#252D17] items-center justify-center">
          <Ionicons name="person-outline" size={22} color="#C6F135" />
        </View>
        <View className="flex-1 min-w-0 ml-3 mr-2">
          <Text numberOfLines={1} className="text-white text-sm font-semibold">{item.name}</Text>
          {!!item.phone && <Text numberOfLines={1} className="text-gray-400 text-xs mt-1">{item.phone}</Text>}
        </View>

        {mode === 'friends' && (
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel={`Remove ${item.name} from friends`}
            disabled={!!workingId}
            onPress={() => confirmRemove(item)}
            className="h-10 w-10 items-center justify-center rounded-xl bg-[#242424]"
          >
            <Ionicons name="person-remove-outline" size={18} color="#C6F135" />
          </TouchableOpacity>
        )}
        {mode === 'sent' && actionButton(id, 'Cancel', () => runAction(id, () => friendService.cancel(item.request_id)))}
        {mode === 'received' && (
          <View className="flex-row items-center gap-2">
            {actionButton(id, 'Accept', () => runAction(id, () => friendService.accept(item.request_id)), true)}
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel={`Reject request from ${item.name}`}
              disabled={!!workingId}
              onPress={() => runAction(id, () => friendService.reject(item.request_id))}
              className="h-10 w-10 items-center justify-center rounded-xl bg-[#242424]"
            >
              <Ionicons name="close" size={19} color="#FFFFFF" />
            </TouchableOpacity>
          </View>
        )}
        {mode === 'search' && (
          item.relationship_status === 'SENT'
            ? <Text className="text-gray-400 text-xs font-semibold">Request sent</Text>
            : item.relationship_status === 'RECEIVED'
              ? actionButton(id, 'Accept request', () => runAction(id, () => friendService.accept(item.request_id)), true)
              : item.relationship_status === 'ACCEPTED'
                ? <Text className="text-[#C6F135] text-xs font-semibold">Friends</Text>
                : actionButton(id, 'Add friend', onAdd, true, 'person-add-outline')
        )}
      </View>
    );
  };

  const shownItems = isSearching
    ? searchResults
    : section === 'received' ? received
      : section === 'sent' ? sent : friends;
  const mode = isSearching ? 'search' : section;
  const emptyMessage = isSearching
    ? 'No customers found. Try another name or phone number.'
    : section === 'received' ? 'You have no received requests.'
      : section === 'sent' ? 'You have no sent requests.'
        : 'Your friend list is empty. Search by name or phone to connect.';

  return (
    <View className="flex-1 bg-[#090909]">
      <View className="px-5 pt-12 pb-5">
        <View className="flex-row items-center">
          {navigation?.canGoBack?.() && (
            <TouchableOpacity accessibilityRole="button" accessibilityLabel="Go back" onPress={() => navigation.goBack()} className="mr-3 h-10 w-10 items-center justify-center rounded-full bg-[#171717]">
              <Ionicons name="arrow-back" size={20} color="#FFFFFF" />
            </TouchableOpacity>
          )}
          <View className="flex-1">
            <Text className="text-white text-2xl font-extrabold">Friends</Text>
            <Text className="text-gray-500 text-xs mt-1">Your FitPod community</Text>
          </View>
          <Ionicons name="people-outline" size={23} color="#C6F135" />
        </View>

        <View className="mt-5 min-h-12 flex-row items-center rounded-2xl border border-[#303030] bg-[#171717] px-4">
          <Ionicons name="search-outline" size={19} color="#888888" />
          <TextInput
            accessibilityLabel="Search customers by name or phone number"
            value={query}
            onChangeText={setQuery}
            placeholder="Search by name or phone number"
            placeholderTextColor="#777777"
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="search"
            className="flex-1 py-3 ml-3 text-sm text-white"
          />
          {!!query && (
            <TouchableOpacity accessibilityRole="button" accessibilityLabel="Clear search" onPress={() => { setQuery(''); setSection('friends'); }} className="h-8 w-8 items-center justify-center">
              <Ionicons name="close-circle" size={19} color="#999999" />
            </TouchableOpacity>
          )}
        </View>

        <View className="mt-4 flex-row rounded-2xl bg-[#151515] p-1">
          {FILTERS.map(filter => {
            const selected = !isSearching && section === filter.key;
            return (
              <TouchableOpacity
                key={filter.key}
                accessibilityRole="tab"
                accessibilityState={{ selected }}
                onPress={() => selectSection(filter.key)}
                className={`min-h-10 flex-1 items-center justify-center rounded-xl px-2 ${selected ? 'bg-[#252D17]' : ''}`}
              >
                <Text className={`text-xs font-semibold ${selected ? 'text-[#C6F135]' : 'text-gray-400'}`}>
                  {filter.key === 'received' ? `Received${received.length ? ` ${received.length}` : ''}` : filter.key === 'sent' ? `Sent${sent.length ? ` ${sent.length}` : ''}` : filter.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </View>

      <View className="flex-1 px-5 pb-5">
        <View className="mb-3 flex-row items-center justify-between">
          <Text className="text-white text-base font-bold">
            {isSearching ? 'Search results' : section === 'received' ? 'Received requests' : section === 'sent' ? 'Sent requests' : 'Your friends'}
          </Text>
          {!isSearching && section === 'friends' && (
            <Text className="text-gray-500 text-xs">{friends.length} {friends.length === 1 ? 'friend' : 'friends'}</Text>
          )}
        </View>

        {!!error && (
          <View className="mb-3 flex-row items-center rounded-xl border border-[#303030] bg-[#151515] p-3">
            <Ionicons name="alert-circle-outline" size={18} color="#C6F135" />
            <Text accessibilityRole="alert" className="flex-1 ml-2 text-sm text-gray-300">{error}</Text>
          </View>
        )}

        <ScrollView
          className="flex-1 rounded-2xl border border-[#242424] bg-[#151515] px-4"
          contentContainerStyle={{ flexGrow: 1, paddingBottom: 4 }}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {loading ? (
            <View className="flex-1 items-center justify-center py-12">
              <ActivityIndicator color="#C6F135" size="large" />
              <Text className="mt-3 text-sm text-gray-400">{isSearching ? 'Searching customers…' : 'Loading friends…'}</Text>
            </View>
          ) : shownItems.length ? (
            shownItems.map(item => personRow(item, mode))
          ) : (
            <View className="flex-1 items-center justify-center px-5 py-12">
              <View className="h-16 w-16 items-center justify-center rounded-full bg-[#252D17]">
                <Ionicons name={isSearching ? 'search-outline' : section === 'friends' ? 'people-outline' : 'mail-open-outline'} size={28} color="#C6F135" />
              </View>
              <Text className="mt-4 text-center text-base font-semibold text-white">
                {isSearching ? 'No matches yet' : section === 'friends' ? 'Meet your FitPod people' : 'All caught up'}
              </Text>
              <Text className="mt-2 text-center text-sm leading-5 text-gray-400">{emptyMessage}</Text>
            </View>
          )}
        </ScrollView>
      </View>
    </View>
  );
};

export default FriendsScreen;
