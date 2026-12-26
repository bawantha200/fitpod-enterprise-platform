import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { resetBookingHolds } from '../services/bookingHoldService';
import apiClient from '../services/api/apiClient';
import { indexBookingTimes } from './bookingTimeOptions';

const BOOKING_TIME_ZONE = 'Asia/Colombo';
const BookingStateContext = createContext(null);
const EMPTY_OPTIONS = [];

const logLoadError = (resource, requestPath, error, response) => {
  if (typeof __DEV__ !== 'undefined' && !__DEV__) return;

  const baseUrl = error.config?.baseURL || apiClient.defaults.baseURL || '';
  const configuredPath = error.config?.url || requestPath;
  const requestUrl = `${baseUrl.replace(/\/+$/, '')}/${configuredPath.replace(/^\/+/, '')}`;
  console.error(`Failed to load ${resource}.`, {
    requestUrl,
    status: error.response?.status ?? response?.status ?? null,
    backendError: error.response?.data ?? response?.data ?? null,
    message: error.message,
  });
};

const formatDateInColombo = (date) => {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: BOOKING_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${values.year}-${values.month}-${values.day}`;
};

// The calendar deals in civil dates. Keep that date key separate from the Date
// object used by the existing calendar UI so device timezone offsets cannot
// change the date sent to the backend.
const formatCalendarDate = (date) => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

const dateFromKey = (dateKey) => {
  const [year, month, day] = dateKey.split('-').map(Number);
  return new Date(year, month - 1, day);
};

const useBookingState = () => {
  const initialDateKey = formatDateInColombo(new Date());
  const initialDate = dateFromKey(initialDateKey);
  const [selectedDate, setSelectedDate] = useState(initialDate);
  const [selectedDateKey, setSelectedDateKey] = useState(initialDateKey);
  const [selectedTime, setSelectedTime] = useState(null);
  const [selectedDurationId, setSelectedDurationId] = useState(null);
  const [selectedPodId, setSelectedPodId] = useState(null);
  const [bookingType, setBookingType] = useState('Individual');
  const [currentMonth, setCurrentMonth] = useState(
    new Date(initialDate.getFullYear(), initialDate.getMonth(), 1)
  );
  const [durations, setDurations] = useState([]);
  const [durationsLoading, setDurationsLoading] = useState(true);
  const [durationsError, setDurationsError] = useState(null);
  const [pods, setPods] = useState([]);
  const [podsLoading, setPodsLoading] = useState(true);
  const [podsError, setPodsError] = useState(null);
  const [availability, setAvailability] = useState(null);
  const [clockTick, setClockTick] = useState(0);
  const [availabilityRefreshKey, setAvailabilityRefreshKey] = useState(0);
  const stateRef = useRef({});
  const durationsRef = useRef([]);
  const pendingLegacyDurationMinutesRef = useRef(null);
  const availabilityLoadingRef = useRef(false);
  const availabilityRefreshPendingRef = useRef(false);
  const availabilityKey = `${selectedDateKey}:${selectedPodId}:${availabilityRefreshKey}`;
  const [options, setOptions] = useState(null);
  const [selectionNotice, setSelectionNotice] = useState('');
  const [requested, setRequested] = useState(undefined);
  const [podsAttempt, setPodsAttempt] = useState(0);
  const canLoadAvailability = Boolean(options?.date === selectedDateKey && options.refresh === availabilityRefreshKey && options.allowed && selectedPodId && durations.length
    && !podsLoading && !durationsLoading && !podsError && !durationsError);
  const currentAvailability = canLoadAvailability && availability?.key === availabilityKey ? availability : null;
  const availabilityLoading = canLoadAvailability && !currentAvailability;
  const availabilityError = currentAvailability?.error || null;

  const selectedDuration = useMemo(
    () => durations.find((item) => item.id === selectedDurationId) || null,
    [durations, selectedDurationId]
  );
  const selectedPod = useMemo(
    () => pods.find((item) => item.id === selectedPodId) || null,
    [pods, selectedPodId]
  );

  useEffect(() => {
    durationsRef.current = durations;
  }, [durations]);

  useEffect(() => {
    stateRef.current = {
      selectedDateKey,
      selectedTime,
      selectedDurationId,
      selectedPodId,
      bookingType,
    };
  }, [selectedDateKey, selectedTime, selectedDurationId, selectedPodId, bookingType]);

  useEffect(() => {
    let active = true;

    const loadDurations = async () => {
      if (!selectedPodId) return;
      let response;
      try {
        setDurationsLoading(true);
        setDurationsError(null);
        response = await apiClient.get('/bookings/durations', { params: { includeOptions: 1, date: requested, podId: selectedPodId } });
        if (!response.data?.success) throw new Error('Duration request was unsuccessful.');
        if (!Array.isArray(response.data?.data)) {
          throw new Error('Duration response data must be an array.');
        }
        if (!active) return;

        const { data: result, options: next } = response.data;
        if (!next?.selectionKey || !next.today || !next.date || (requested && requested !== next.date)) {
          throw new Error('Booking options unavailable.');
        }
        setOptions({ ...next, refresh: availabilityRefreshKey });
        if (!requested) {
          setSelectedDateKey(next.date);
          setSelectedDate(dateFromKey(next.date));
        }
        if (!next.allowed) setDurationsError('Outside the current booking period. Choose another date.');
        durationsRef.current = result;
        setDurations(result);
        const previous = stateRef.current.selectedDurationId;
        const matched = result.find(item => previous ? item.id === previous :
          item.durationMinutes === pendingLegacyDurationMinutesRef.current);
        pendingLegacyDurationMinutesRef.current = null;
        if ((previous && !matched) || (stateRef.current.selectedTime && options?.selectionKey !== next.selectionKey)) {
          setSelectedTime(null);
          setSelectionNotice('Booking options changed. Select a session again.');
        }
        setSelectedDurationId(matched?.id || null);
      } catch (error) {
        logLoadError('booking durations', '/bookings/durations', error, response);
        if (active) {
          durationsRef.current = [];
          setDurations([]);
          setSelectedTime(null);
          setDurationsError('Unable to load booking durations. Please try again.');
        }
      } finally {
        if (active) setDurationsLoading(false);
      }
    };

    loadDurations();
    return () => { active = false; };
  }, [requested, availabilityRefreshKey, selectedPodId]);

  useEffect(() => {
    let active = true;

    const loadPods = async () => {
      let response;
      try {
        setPodsLoading(true);
        setPodsError(null);
        response = await apiClient.get('/pods');
        if (!response.data?.success) throw new Error('Pod request was unsuccessful.');
        if (!Array.isArray(response.data?.data)) {
          throw new Error('Pod response data must be an array.');
        }
        if (!active) return;

        const eligiblePods = response.data.data
          .filter((pod) => pod.status !== 'MAINTENANCE' && pod.isAvailable !== false);
        setPods(eligiblePods);
        setSelectedPodId((current) => eligiblePods.find((pod) => pod.id === current)?.id
          || eligiblePods[0]?.id
          || null);
      } catch (error) {
        logLoadError('pods', '/pods', error, response);
        if (active) {
          setPods([]);
          setSelectedPodId(null);
          setPodsError('Unable to load pods. Please try again.');
        }
      } finally {
        if (active) setPodsLoading(false);
      }
    };

    loadPods();
    return () => { active = false; };
  }, [podsAttempt]);

  useEffect(() => {
    if (!canLoadAvailability) {
      availabilityLoadingRef.current = false;
      availabilityRefreshPendingRef.current = false;
      return undefined;
    }

    let active = true;
    const controller = new AbortController();

    const loadAvailability = async () => {
      availabilityLoadingRef.current = true;
      availabilityRefreshPendingRef.current = false;
      try {
        const responses = await Promise.all(durations.map((duration) => apiClient.get('/bookings/availability', {
          params: { date: selectedDateKey, podId: selectedPodId, durationId: duration.id },
          signal: controller.signal,
        })));
        if (!active) return;
        if (responses.some((response) => !response.data?.success)) throw new Error('Availability request was unsuccessful.');

        const nextAvailability = Object.fromEntries(responses.map((response, index) => [
          durations[index].id,
          response.data.data,
        ]));
        const serverTime = Date.parse(responses[0]?.data.data.serverNow);
        if (!Number.isFinite(serverTime)) throw new Error('Server time unavailable.');
        setAvailability({
          key: availabilityKey,
          byDuration: nextAvailability,
          byStart: indexBookingTimes(durations, nextAvailability, options),
          clockOffset: Number.isFinite(serverTime) ? serverTime - Date.now() : 0,
        });
      } catch (error) {
        if (active && error.name !== 'CanceledError' && error.name !== 'AbortError') {
          setSelectedTime(null);
          setAvailability({ key: availabilityKey, error: 'Availability changed or could not load. Refresh to try again.' });
        }
      } finally {
        if (active) {
          availabilityLoadingRef.current = false;
        }
      }
    };

    loadAvailability();
    return () => {
      active = false;
      controller.abort();
      availabilityLoadingRef.current = false;
    };
  }, [availabilityKey, canLoadAvailability, selectedDateKey, selectedPodId, durations, options]);

  const clockOffset = currentAvailability?.clockOffset || 0;
  const byStart = currentAvailability?.byStart;
  const startOptions = useMemo(() => {
    const now = Date.now() + clockOffset;
    return byStart ? [...byStart.keys()].filter((start) => start > now).map((start) => new Date(start)) : [];
  }, [byStart, clockOffset, clockTick]);
  const nextStart = startOptions[0]?.getTime();
  useEffect(() => {
    if (nextStart === undefined) return undefined;
    const timeout = Math.min(2147483647, Math.max(1, nextStart - (Date.now() + clockOffset)));
    const timer = setTimeout(() => setClockTick((tick) => tick + 1), timeout);
    return () => clearTimeout(timer);
  }, [nextStart, clockOffset, clockTick]);

  const selectedStart = selectedTime?.getTime();
  const endOptions = selectedStart > Date.now() + clockOffset ? byStart?.get(selectedStart) || EMPTY_OPTIONS : EMPTY_OPTIONS;
  const selectedSlot = endOptions.find((option) => option.duration.id === selectedDurationId)?.slot || null;
  const isSelectedSlotCurrent = () => Boolean(selectedSlot && selectedStart > Date.now() + clockOffset
    && !availabilityRefreshPendingRef.current && !availabilityLoadingRef.current);
  const slots = currentAvailability?.byDuration?.[selectedDurationId]?.slots || [];
  const changeoverDurationMinutes = Number(currentAvailability?.byDuration?.[selectedDurationId]?.changeoverDurationMinutes || 0);

  const endTime = selectedSlot ? new Date(selectedSlot.endTime) : null;
  const cleaningEndTime = useMemo(() => {
    if (!endTime) return null;
    return new Date(endTime.getTime() + changeoverDurationMinutes * 60000);
  }, [endTime, changeoverDurationMinutes]);
  const duration = selectedDuration ? selectedDuration.durationMinutes / 60 : null;
  const totalPrice = selectedSlot?.price ?? null;

  const refreshAvailability = useCallback(() => {
    if (availabilityLoadingRef.current) return;

    const current = stateRef.current;
    if (!current.selectedPodId) setPodsAttempt(value => value + 1);
    if (durationsRef.current.length || current.selectedTime) setRequested(current.selectedDateKey);
    availabilityRefreshPendingRef.current = true;
    setAvailabilityRefreshKey((value) => value + 1);
  }, []);

  const syncBookingParams = useCallback((params = {}) => {
    const current = stateRef.current;
    const incomingDate = params.selectedDateKey
      || (params.selectedDate ? formatDateInColombo(new Date(params.selectedDate)) : null);

    if (incomingDate && incomingDate !== current.selectedDateKey) {
      setRequested(incomingDate);
      setSelectedDateKey(incomingDate);
      setSelectedDate(dateFromKey(incomingDate));
      setCurrentMonth((month) => {
        const nextDate = dateFromKey(incomingDate);
        return new Date(nextDate.getFullYear(), nextDate.getMonth(), 1);
      });
      setSelectedTime(null);
      setAvailability(null);
    }

    if (params.durationId && params.durationId !== current.selectedDurationId) {
      setSelectedDurationId(params.durationId);
      setSelectedTime(null);
    } else if (!params.durationId && (params.durationMinutes || params.duration)) {
      const minutes = Number(params.durationMinutes)
        || Number(params.duration) * 60;
      const durationMatch = durationsRef.current.find(
        (item) => Number(item.durationMinutes) === minutes
      );
      if (!durationMatch) pendingLegacyDurationMinutesRef.current = minutes;
      if (durationMatch && durationMatch.id !== current.selectedDurationId) {
        setSelectedDurationId(durationMatch.id);
        setSelectedTime(null);
      }
    }

    const incomingPodId = params.selectedPodId || params.selectedPod?.id;
    if (incomingPodId && incomingPodId !== current.selectedPodId) {
      setSelectedPodId(incomingPodId);
      setSelectedTime(null);
      setAvailability(null);
    }

    if (params.selectedTime) {
      const incomingTime = new Date(params.selectedTime);
      if (!Number.isNaN(incomingTime.getTime())
        && incomingTime.getTime() !== current.selectedTime?.getTime()) {
        setSelectedTime(incomingTime);
      }
    }

    if (params.bookingType && params.bookingType !== current.bookingType) {
      setBookingType(params.bookingType);
    }
  }, []);

  const formatDate = (date, options) => {
    if (!date) return '';
    return date.toLocaleDateString('en-GB', options || {
      day: '2-digit', month: 'short', year: 'numeric',
    });
  };

  const formatTime = (date) => {
    if (!date) return '--:--';
    return new Date(date).toLocaleTimeString('en-US', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
      timeZone: BOOKING_TIME_ZONE,
    });
  };

  const getPaymentNavigationParams = () => ({
    selectedPod,
    selectedPodId,
    selectedDate: formatDate(selectedDate, {
      day: '2-digit', month: '2-digit', year: 'numeric',
    }),
    selectedDateKey,
    selectedTime: selectedTime ? formatTime(selectedTime) : null,
    selectionKey: options?.selectionKey,
    startTime: selectedSlot?.startTime || null,
    endTime: selectedSlot?.endTime || null,
    sessionEndTime: cleaningEndTime?.toISOString() || null,
    duration,
    durationId: selectedDuration?.id || null,
    durationMinutes: selectedDuration?.durationMinutes || null,
    durationLabel: selectedDuration?.displayLabel || null,
    bookingType,
    totalPrice,
    currency: selectedSlot?.currency || null,
    selectedSlot,
  });

  const changeMonth = (direction) => {
    setCurrentMonth((previous) => new Date(
      previous.getFullYear(), previous.getMonth() + direction, 1
    ));
  };

  const selectDate = (date) => {
    const dateKey = formatCalendarDate(date);
    if (!options || dateKey < options.today || (options.lastDate && dateKey > options.lastDate)) return;
    if (dateKey === selectedDateKey) return;
    setSelectedDate(dateFromKey(dateKey));
    setRequested(dateKey);
    setSelectedDateKey(dateKey);
    setSelectedTime(null);
    setAvailability(null);
    setCurrentMonth(new Date(date.getFullYear(), date.getMonth(), 1));
  };

  const selectTime = useCallback((value) => {
    const startTime = new Date(value?.startTime || value);
    const start = startTime.getTime();
    const ends = byStart?.get(start);
    if (!ends?.length || start <= Date.now() + clockOffset || availabilityRefreshPendingRef.current) return;
    setSelectionNotice('');
    setSelectedTime((current) => current?.getTime() === start ? current : startTime);
    setSelectedDurationId((current) => ends.some((option) => option.duration.id === current)
      ? current : ends.length === 1 && !current ? ends[0].duration.id : null);
  }, [byStart, clockOffset]);

  const reconcileBookingTime = useCallback(() => {
    if (!byStart || availabilityRefreshPendingRef.current || availabilityLoadingRef.current) return;
    if (selectedStart !== undefined && (selectedStart <= Date.now() + clockOffset ||
        !byStart.has(selectedStart) || (selectedDurationId && !byStart.get(selectedStart).some(item => item.duration.id === selectedDurationId)))) {
      setSelectedTime(null);
      setSelectionNotice('That session is no longer available. Select another time.');
    }
  }, [byStart, clockOffset, clockTick, selectedStart, selectedDurationId]);

  const clearSelectedTime = useCallback(() => setSelectedTime(null), []);
  const selectDuration = (durationId) => {
    if (!durationsRef.current.some((option) => option.id === durationId)) return;
    setSelectedDurationId(durationId);
    setSelectedTime(null);
  };
  const selectEndTime = (durationId) => {
    if (!availabilityRefreshPendingRef.current && selectedStart > Date.now() + clockOffset
      && endOptions.some((option) => option.duration.id === durationId)) {
      setSelectedDurationId(durationId);
    }
  };
  const selectPod = (podId) => {
    if (podId === selectedPodId) return;
    setSelectedPodId(podId);
    setSelectedTime(null);
    setAvailability(null);
  };
  const selectBookingType = (type) => setBookingType(type);

  return {
    selectedDate,
    selectedDateKey,
    selectedTime,
    selectedSlot,
    selectedPod,
    selectedPodId,
    pods,
    selectedDuration,
    selectedDurationId,
    durations,
    durationsLoading,
    durationsError,
    podsLoading,
    podsError,
    availabilityLoading,
    availabilityError,
    slots,
    startOptions,
    selectionNotice,
    minDate: options && dateFromKey(options.today),
    maxDate: options?.lastDate && dateFromKey(options.lastDate),
    endOptions,
    timeSlots: slots,
    duration,
    bookingType,
    currentMonth,
    totalPrice,
    totalCurrency: selectedSlot?.currency || 'LKR',
    endTime,
    cleaningEndTime,
    changeoverDurationMinutes,
    selectedSlotIsValid: !!selectedSlot,
    isSelectedSlotCurrent,
    reconcileBookingTime,
    formatDate,
    formatTime,
    getPaymentNavigationParams,
    changeMonth,
    selectDate,
    selectTime,
    clearSelectedTime,
    selectDuration,
    selectEndTime,
    selectPod,
    selectBookingType,
    handleDateChange: selectDate,
    handleDurationChange: selectDuration,
    handleTimeSelect: selectTime,
    setBookingType,
    syncBookingParams,
    refreshAvailability,
  };
};

export const BookingStateProvider = ({ children }) => {
  const state = useBookingState();
  useEffect(() => resetBookingHolds, []);
  return <BookingStateContext.Provider value={state}>{children}</BookingStateContext.Provider>;
};

const useBookingViewModel = () => {
  const state = useContext(BookingStateContext);
  if (!state) {
    throw new Error('useBookingViewModel must be used inside BookingStateProvider.');
  }
  return state;
};

export default useBookingViewModel;
