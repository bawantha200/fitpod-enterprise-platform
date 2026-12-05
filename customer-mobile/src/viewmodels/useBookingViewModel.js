import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import apiClient from '../services/api/apiClient';

const BOOKING_TIME_ZONE = 'Asia/Colombo';
const BookingStateContext = createContext(null);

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
  const [slots, setSlots] = useState([]);
  const [availabilityByDuration, setAvailabilityByDuration] = useState({});
  const [availabilityLoading, setAvailabilityLoading] = useState(false);
  const [availabilityError, setAvailabilityError] = useState(null);
  const [availabilityRefreshKey, setAvailabilityRefreshKey] = useState(0);
  const [changeoverDurationMinutes, setChangeoverDurationMinutes] = useState(0);
  const stateRef = useRef({});
  const durationsRef = useRef([]);
  const pendingLegacyDurationMinutesRef = useRef(null);
  const availabilityLoadingRef = useRef(false);
  const availabilityRefreshPendingRef = useRef(false);
  const lastAvailabilityRequestRef = useRef(null);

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
      let response;
      try {
        setDurationsLoading(true);
        setDurationsError(null);
        response = await apiClient.get('/bookings/durations');
        if (!response.data?.success) throw new Error('Duration request was unsuccessful.');
        if (!Array.isArray(response.data?.data)) {
          throw new Error('Duration response data must be an array.');
        }
        if (!active) return;

        const result = response.data.data;
        durationsRef.current = result;
        setDurations(result);
        const pendingDuration = result.find(
          (item) => Number(item.durationMinutes) === pendingLegacyDurationMinutesRef.current
        );
        pendingLegacyDurationMinutesRef.current = null;
        setSelectedDurationId((current) => result.find((item) => item.id === current)?.id
          || pendingDuration?.id
          || result.find((item) => item.durationMinutes === 120)?.id
          || result[0]?.id
          || null);
      } catch (error) {
        logLoadError('booking durations', '/bookings/durations', error, response);
        if (active) {
          durationsRef.current = [];
          setDurations([]);
          setSelectedDurationId(null);
          setDurationsError('Unable to load booking durations. Please try again.');
        }
      } finally {
        if (active) setDurationsLoading(false);
      }
    };

    loadDurations();
    return () => { active = false; };
  }, []);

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
  }, []);

  useEffect(() => {
    if (!selectedPodId || durations.length === 0 || podsLoading || durationsLoading || podsError || durationsError) {
      availabilityLoadingRef.current = false;
      setSlots([]);
      setAvailabilityByDuration({});
      setAvailabilityLoading(false);
      setAvailabilityError(null);
      return undefined;
    }

    let active = true;
    const requestKey = `${selectedDateKey}:${selectedPodId}:${durations.map((item) => item.id).join(',')}`;
    const controller = new AbortController();

    const loadAvailability = async () => {
      availabilityLoadingRef.current = true;
      availabilityRefreshPendingRef.current = false;
      lastAvailabilityRequestRef.current = { key: requestKey };
      try {
        setAvailabilityLoading(true);
        setAvailabilityError(null);
        setSlots([]);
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
        setAvailabilityByDuration(nextAvailability);
        setChangeoverDurationMinutes(Number(responses[0]?.data?.data?.changeoverDurationMinutes || 0));

        const currentTime = stateRef.current.selectedTime;
        const validStartExists = currentTime && Object.values(nextAvailability).some((data) =>
          (data.slots || []).some((slot) => new Date(slot.startTime).getTime() === currentTime.getTime())
        );
        if (currentTime && !validStartExists) {
          setSelectedTime(null);
        }
      } catch (error) {
        if (active && error.name !== 'CanceledError' && error.name !== 'AbortError') {
          setSlots([]);
          setAvailabilityByDuration({});
          setSelectedTime(null);
          setAvailabilityError('Unable to load availability. Please try again.');
        }
      } finally {
        if (active) {
          availabilityLoadingRef.current = false;
          setAvailabilityLoading(false);
        }
      }
    };

    loadAvailability();
    return () => {
      active = false;
      controller.abort();
      if (lastAvailabilityRequestRef.current?.key === requestKey) {
        availabilityLoadingRef.current = false;
      }
    };
  }, [selectedDateKey, selectedPodId, durations, podsLoading, durationsLoading, podsError, durationsError, availabilityRefreshKey]);

  useEffect(() => {
    setSlots(availabilityByDuration[selectedDurationId]?.slots || []);
    setChangeoverDurationMinutes(Number(availabilityByDuration[selectedDurationId]?.changeoverDurationMinutes || 0));
  }, [availabilityByDuration, selectedDurationId]);

  const startOptions = useMemo(() => {
    const starts = new Map();
    Object.values(availabilityByDuration).forEach((data) => (data.slots || []).forEach((slot) => {
      starts.set(new Date(slot.startTime).getTime(), new Date(slot.startTime));
    }));
    return [...starts.values()].sort((a, b) => a - b);
  }, [availabilityByDuration]);
  const endOptions = useMemo(() => {
    if (!selectedTime) return [];
    return durations.map((item) => {
      const slot = (availabilityByDuration[item.id]?.slots || []).find((candidate) =>
        new Date(candidate.startTime).getTime() === selectedTime.getTime()
      );
      return slot ? { duration: item, slot, endTime: new Date(slot.endTime) } : null;
    }).filter(Boolean).sort((a, b) => a.endTime - b.endTime);
  }, [availabilityByDuration, durations, selectedTime]);

  const selectedSlot = useMemo(() => {
    if (!selectedTime) return null;
    return slots.find(
      (slot) => new Date(slot.startTime).getTime() === selectedTime.getTime()
    ) || null;
  }, [slots, selectedTime]);

  const endTime = selectedSlot ? new Date(selectedSlot.endTime) : null;
  const cleaningEndTime = useMemo(() => {
    if (!endTime) return null;
    return new Date(endTime.getTime() + changeoverDurationMinutes * 60000);
  }, [endTime, changeoverDurationMinutes]);
  const duration = selectedDuration ? selectedDuration.durationMinutes / 60 : null;
  const totalPrice = selectedSlot?.price ?? null;

  const refreshAvailability = useCallback(() => {
    if (availabilityLoadingRef.current) return;
    if (availabilityRefreshPendingRef.current) return;

    const current = stateRef.current;
    if (!current.selectedPodId || !current.selectedDurationId) return;
    availabilityRefreshPendingRef.current = true;
    setAvailabilityRefreshKey((value) => value + 1);
  }, []);

  const syncBookingParams = useCallback((params = {}) => {
    const current = stateRef.current;
    const incomingDate = params.selectedDateKey
      || (params.selectedDate ? formatDateInColombo(new Date(params.selectedDate)) : null);

    if (incomingDate && incomingDate !== current.selectedDateKey) {
      setSelectedDateKey(incomingDate);
      setSelectedDate(dateFromKey(incomingDate));
      setCurrentMonth((month) => {
        const nextDate = dateFromKey(incomingDate);
        return new Date(nextDate.getFullYear(), nextDate.getMonth(), 1);
      });
      setSelectedTime(null);
      setSlots([]);
    }

    if (params.durationId && params.durationId !== current.selectedDurationId) {
      setSelectedDurationId(params.durationId);
      setSelectedTime(null);
      setSlots([]);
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
        setSlots([]);
      }
    }

    const incomingPodId = params.selectedPodId || params.selectedPod?.id;
    if (incomingPodId && incomingPodId !== current.selectedPodId) {
      setSelectedPodId(incomingPodId);
      setSelectedTime(null);
      setSlots([]);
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
    setSelectedDate(dateFromKey(dateKey));
    setSelectedDateKey(dateKey);
    setSelectedTime(null);
    setSlots([]);
    setCurrentMonth(new Date(date.getFullYear(), date.getMonth(), 1));
  };

  const selectTime = (value) => {
    const startTime = new Date(value?.startTime || value);
    setSelectedTime(startTime);
    const available = durations.filter((item) => (availabilityByDuration[item.id]?.slots || []).some(
      (slot) => new Date(slot.startTime).getTime() === startTime.getTime()
    ));
    if (!available.some((item) => item.id === selectedDurationId) && available[0]) {
      setSelectedDurationId(available[0].id);
    }
  };
  const clearSelectedTime = () => setSelectedTime(null);
  const selectDuration = (durationId) => {
    setSelectedDurationId(durationId);
    setSelectedTime(null);
    setSlots([]);
  };
  const selectEndTime = (durationId) => setSelectedDurationId(durationId);
  const selectPod = (podId) => {
    if (podId === selectedPodId) return;
    setSelectedPodId(podId);
    setSelectedTime(null);
    setSlots([]);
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

export const BookingStateProvider = ({ children }) => (
  <BookingStateContext.Provider value={useBookingState()}>
    {children}
  </BookingStateContext.Provider>
);

const useBookingViewModel = () => {
  const state = useContext(BookingStateContext);
  if (!state) {
    throw new Error('useBookingViewModel must be used inside BookingStateProvider.');
  }
  return state;
};

export default useBookingViewModel;
