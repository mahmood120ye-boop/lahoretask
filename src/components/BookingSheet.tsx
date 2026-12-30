import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Calendar,
  CheckCircle2,
  Clock,
  Loader2,
  MapPin,
  Phone,
  Route,
  Scale,
  User,
  UserCheck,
  X,
} from 'lucide-react';
import {
  formatAreaOptionLabel,
  formatPKR,
  isComingSoonCategory,
  LAHORE_AREA_OPTIONS,
  SERVICE_CATEGORIES,
} from '../data/services';
import { ManualEscrowPaymentSection } from './ManualEscrowPaymentSection';
import { auth } from '../firebase';
import {
  CreateBookingPayload,
  fetchBookedSlotsForCategory,
  matchesCategorySpecialty,
  matchesWorkerArea,
} from '../services/firestoreService';
import {
  ActiveWorkerOption,
  BookedSlotRecord,
  BookingRecord,
  LanguageMode,
  PaymentMethod,
  PaymentStatus,
  ServiceCategory,
  SubService,
  UserProfile,
  WorkerAssignmentStatus,
} from '../types';
import {
  calculateCourierRate,
  estimateLahoreAreaDistanceKm,
  validateFullHouseStreetAddress,
} from '../utils/handymanAutoDetect';
import {
  getKarachiTimeParts,
  getKarachiYmd,
  getRequiredFieldError,
  getStoredLanguage,
  PK_TIME_ZONE,
} from '../utils/i18n';
import { VerifiedBadge } from './VerifiedBadge';
import { playErrorBeep } from '../utils/sound';

interface BookingSheetProps {
  isOpen: boolean;
  initialService: SubService | null;
  initialCategory: ServiceCategory | null;
  initialWorkerName?: string;
  user?: UserProfile | null;
  existingBookings?: BookingRecord[];
  activeWorkers: ActiveWorkerOption[];
  language?: LanguageMode;
  onClose: () => void;
  onConfirmBooking: (payload: CreateBookingPayload) => Promise<BookingRecord>;
  onGoToBookings: () => void;
  onDoneAfterConfirm?: () => void;
}

const TIME_SLOTS = [
  '09:00 AM',
  '11:30 AM',
  '02:00 PM',
  '04:30 PM',
  '06:00 PM',
  '07:30 PM',
  '09:00 PM',
];

const UR_WEEKDAYS_SHORT = ['Itwar', 'Peer', 'Mangal', 'Budh', 'Jumerat', 'Jumma', 'Hafta'];

type SlotAvailabilityState = 'past' | 'pending-admin' | 'busy-queue' | 'available';

function inferAreaFromAddress(addressText: string): string | undefined {
  const lower = addressText.trim().toLowerCase();
  if (!lower) return undefined;
  const specificAreas = LAHORE_AREA_OPTIONS.filter((a) => a !== 'All Lahore');
  return specificAreas.find((areaName) => lower.includes(areaName.toLowerCase()));
}

const ADVANCE_PAYMENT_METHOD: PaymentMethod = 'Direct Transfer to Admin JazzCash/EasyPaisa';

function toLocalIsoDate(d: Date): string {
  return getKarachiYmd(d);
}

function parseSlotMinutes(slot: string): number {
  const match = slot.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
  if (!match) return 0;
  let hours = Number(match[1]);
  const mins = Number(match[2]);
  const period = match[3].toUpperCase();
  if (period === 'PM' && hours !== 12) hours += 12;
  if (period === 'AM' && hours === 12) hours = 0;
  return hours * 60 + mins;
}

function isTimeSlotInPast(slot: string, selectedIsoDate: string, now: Date): boolean {
  const pkNow = getKarachiTimeParts(now);
  if (selectedIsoDate !== pkNow.ymd) return false;
  const slotMinutes = parseSlotMinutes(slot);
  const currentMinutes = pkNow.hours * 60 + pkNow.minutes;
  return slotMinutes <= currentMinutes;
}

function normalizeAutoFillPhone(rawPhone: string | null | undefined): string {
  if (!rawPhone) return '';
  let digits = rawPhone.replace(/\D/g, '');
  if (!digits || digits.includes('8451920')) return '';
  if (digits.startsWith('923') && digits.length >= 12) {
    digits = '0' + digits.slice(2);
  }
  return digits.slice(0, 11);
}

function isValidStrictPkPhone(raw: string): boolean {
  return /^03\d{9}$/.test(raw.replace(/\D/g, ''));
}

function isValidTransactionId(raw: string): boolean {
  const clean = raw.replace(/\s+/g, '').trim().toUpperCase();
  return /^[A-Z0-9]{6,30}$/.test(clean) && !/^([A-Z0-9])\1+$/.test(clean);
}

function buildUpcomingDays(count = 7, lang: LanguageMode = 'en') {
  const days: { iso: string; dayShort: string; dayNum: string; label: string }[] = [];
  const todayYmd = getKarachiYmd(new Date());
  const [y, m, day] = todayYmd.split('-').map(Number);
  for (let i = 0; i < count; i++) {
    const safeUtcNoon = new Date(Date.UTC(y, m - 1, day + i, 12, 0, 0));
    const iso = safeUtcNoon.toISOString().slice(0, 10);
    const dayShort =
      i === 0
        ? lang === 'ur'
          ? 'Aaj'
          : 'Today'
        : lang === 'ur'
        ? UR_WEEKDAYS_SHORT[safeUtcNoon.getUTCDay()]
        : safeUtcNoon.toLocaleDateString('en-US', {
            timeZone: PK_TIME_ZONE,
            weekday: 'short',
          });
    const dayNum = String(safeUtcNoon.getUTCDate());
    const label = safeUtcNoon.toLocaleDateString('en-US', {
      timeZone: PK_TIME_ZONE,
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
    days.push({ iso, dayShort, dayNum, label });
  }
  return days;
}

export const BookingSheet: React.FC<BookingSheetProps> = ({
  isOpen,
  initialService,
  initialCategory,
  initialWorkerName,
  user,
  existingBookings = [],
  activeWorkers,
  language = getStoredLanguage(),
  onClose,
  onConfirmBooking,
  onGoToBookings,
  onDoneAfterConfirm,
}) => {
  const isUr = language === 'ur';
  const requiredError = getRequiredFieldError(language);
  const strictPkPhoneError = isUr
    ? '11 hindson ka sahi mobile number likhein'
    : 'Please enter a valid 11-digit mobile number';
  const pastTimeSlotError = isUr
    ? 'Aane wala din ya waqt chunein'
    : 'Please select a future date/time slot';
  const addressMinLengthError = isUr
    ? 'Baraye meharbani poora pata likhein (ghar number, gali, block).'
    : 'Please enter your full address (house number, street, block).';
  const txnIdMinLengthError = isUr
    ? 'SMS se mukammal Transaction ID likhein'
    : 'Please enter full Transaction ID from SMS';
  const duplicateBookingWarning = isUr
    ? 'Aap ki pehle se is khidmat ki aanay wali booking mojood hai. Kya aap phir bhi dubara book karna chahte hain?'
    : 'You already have an upcoming booking for this service. Do you want to book again?';
  const pendingAdminConfirmationInfo = isUr
    ? 'Booking darkhwast mil gayi hai! Hamari team jald tasdeeq shuda partner tay karegi.'
    : 'Booking request received! Our team will confirm a verified partner shortly.';

  const [now, setNow] = useState<Date>(() => new Date());
  const upcomingDays = useMemo(() => buildUpcomingDays(7, language), [language]);

  useEffect(() => {
    if (!isOpen) return;
    setNow(new Date());
    const timer = window.setInterval(() => {
      setNow(new Date());
    }, 30000);
    return () => window.clearInterval(timer);
  }, [isOpen]);

  const initialDefaultDate = useMemo(() => {
    const todayIso = upcomingDays[0].iso;
    const hasFutureToday = TIME_SLOTS.some((slot) => !isTimeSlotInPast(slot, todayIso, new Date()));
    return hasFutureToday ? todayIso : upcomingDays[1]?.iso || todayIso;
  }, [upcomingDays]);

  const initialDefaultTime = useMemo(() => {
    const current = new Date();
    return (
      TIME_SLOTS.find((slot) => !isTimeSlotInPast(slot, initialDefaultDate, current)) ||
      TIME_SLOTS[0]
    );
  }, [initialDefaultDate]);

  const fieldServiceCategories = useMemo(
    () => SERVICE_CATEGORIES.filter((c) => !isComingSoonCategory(c.id)),
    []
  );

  const [selectedCategoryId, setSelectedCategoryId] = useState<string>(
    initialCategory && !isComingSoonCategory(initialCategory.id)
      ? initialCategory.id
      : fieldServiceCategories[0].id
  );
  const activeCategory =
    fieldServiceCategories.find((c) => c.id === selectedCategoryId) || fieldServiceCategories[0];

  const [selectedServiceId, setSelectedServiceId] = useState<string>(
    initialService && !isComingSoonCategory(initialService.categoryId)
      ? initialService.id
      : activeCategory.subServices[0].id
  );
  const activeService =
    activeCategory.subServices.find((s) => s.id === selectedServiceId) ||
    activeCategory.subServices[0];

  const isCourier = activeCategory.id === 'courier';

  const courierAreaOptions = useMemo(
    () => LAHORE_AREA_OPTIONS.filter((a) => a !== 'All Lahore'),
    []
  );
  const [pickupArea, setPickupArea] = useState<string>('Gulberg');
  const [dropArea, setDropArea] = useState<string>('DHA');
  const [packageWeightKg, setPackageWeightKg] = useState<number>(2);
  const [distanceKm, setDistanceKm] = useState<number>(() =>
    estimateLahoreAreaDistanceKm('Gulberg', 'DHA')
  );

  const [selectedArea, setSelectedArea] = useState<string>(
    initialCategory?.id === 'courier' ? 'Gulberg' : 'All Lahore'
  );
  const [address, setAddress] = useState<string>('');
  const [bookedSlots, setBookedSlots] = useState<BookedSlotRecord[]>([]);
  const [slotsLoading, setSlotsLoading] = useState<boolean>(false);

  const effectiveArea = useMemo(() => {
    if (isCourier && pickupArea) return pickupArea;
    if (selectedArea !== 'All Lahore') return selectedArea;
    return inferAreaFromAddress(address) || 'All Lahore';
  }, [isCourier, pickupArea, selectedArea, address]);

  const categoryWorkers = useMemo(
    () =>
      activeWorkers.filter(
        (w) => w.active && matchesCategorySpecialty(w.specialty, activeCategory.id)
      ),
    [activeWorkers, activeCategory.id]
  );

  const matchingWorkers = useMemo(
    () => categoryWorkers.filter((w) => matchesWorkerArea(w.area, effectiveArea)),
    [categoryWorkers, effectiveArea]
  );

  const courierAutoRider = useMemo(() => {
    if (!isCourier) return null;
    const pool =
      matchingWorkers.length > 0
        ? matchingWorkers
        : categoryWorkers.length > 0
        ? categoryWorkers
        : activeWorkers.filter((w) => w.active);
    if (pool.length === 0) return null;
    const sorted = [...pool].sort((a, b) => {
      const aMatch = matchesWorkerArea(a.area, pickupArea) ? 0 : 1;
      const bMatch = matchesWorkerArea(b.area, pickupArea) ? 0 : 1;
      if (aMatch !== bMatch) return aMatch - bMatch;
      return (a.pendingJobsCount ?? 0) - (b.pendingJobsCount ?? 0);
    });
    return sorted[0] || null;
  }, [isCourier, matchingWorkers, categoryWorkers, activeWorkers, pickupArea]);

  const isAuthenticated = Boolean(
    user?.id && auth.currentUser && !auth.currentUser.isAnonymous
  );
  const resolvedAuthName =
    isAuthenticated &&
    user?.fullName &&
    user.fullName !== 'Mahmood Rana' &&
    user.fullName !== 'LahoreTask Member'
      ? user.fullName.trim()
      : '';
  const resolvedAuthPhone = isAuthenticated ? normalizeAutoFillPhone(user?.phone) : '';

  const [customerName, setCustomerName] = useState<string>(() => resolvedAuthName);
  const [customerPhone, setCustomerPhone] = useState<string>(() => resolvedAuthPhone);
  const autoFilledNameForUidRef = useRef<string | null>(
    isAuthenticated && resolvedAuthName && user?.id ? user.id : null
  );
  const autoFilledPhoneForUidRef = useRef<string | null>(
    isAuthenticated && resolvedAuthPhone && user?.id ? user.id : null
  );

  const [selectedDate, setSelectedDate] = useState<string>(initialDefaultDate);
  const [selectedTime, setSelectedTime] = useState<string>(initialDefaultTime);
  const [selectedWorkerName, setSelectedWorkerName] = useState<string>(
    initialWorkerName &&
      activeWorkers.some((w) => w.active && w.name === initialWorkerName)
      ? initialWorkerName
      : ''
  );
  const [transactionId, setTransactionId] = useState<string>('');
  const [walletNumber, setWalletNumber] = useState<string>('');
  const [notes, setNotes] = useState<string>('');
  const [fieldErrors, setFieldErrors] = useState<
    Partial<
      Record<'customerName' | 'customerPhone' | 'timeSlot' | 'address' | 'transactionId', string>
    >
  >({});
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [showDuplicatePopup, setShowDuplicatePopup] = useState<boolean>(false);
  const [confirmedRecord, setConfirmedRecord] = useState<BookingRecord | null>(null);

  const matchingUpcomingBookings = useMemo(
    () =>
      existingBookings.filter(
        (b) =>
          b.status === 'Upcoming' &&
          (b.categoryId === activeCategory.id ||
            (!b.categoryId && b.categoryName === activeCategory.name))
      ),
    [existingBookings, activeCategory.id, activeCategory.name]
  );
  const hasDuplicateUpcoming = matchingUpcomingBookings.length > 0;

  // Only auto-fill when authenticated with a saved profile; keep fresh/guest sessions blank
  useEffect(() => {
    if (!isAuthenticated || !user?.id) {
      autoFilledNameForUidRef.current = null;
      autoFilledPhoneForUidRef.current = null;
      setCustomerName('');
      setCustomerPhone('');
      return;
    }

    if (resolvedAuthName && autoFilledNameForUidRef.current !== user.id) {
      setCustomerName((prev) => prev || resolvedAuthName);
      autoFilledNameForUidRef.current = user.id;
    }
    if (resolvedAuthPhone && autoFilledPhoneForUidRef.current !== user.id) {
      setCustomerPhone((prev) => prev || resolvedAuthPhone);
      autoFilledPhoneForUidRef.current = user.id;
    }
  }, [isAuthenticated, user?.id, resolvedAuthName, resolvedAuthPhone]);

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    setSlotsLoading(true);
    fetchBookedSlotsForCategory(activeCategory.id)
      .then((records) => {
        if (!cancelled) {
          setBookedSlots(records);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setSlotsLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen, activeCategory.id]);

  // Clear selected worker if area/category change excludes them
  useEffect(() => {
    if (selectedWorkerName && !matchingWorkers.some((w) => w.name === selectedWorkerName)) {
      setSelectedWorkerName('');
    }
  }, [matchingWorkers, selectedWorkerName]);

  const busyWorkerUidsByDateSlot = useMemo(() => {
    const map = new Map<string, Set<string>>();
    for (const s of bookedSlots) {
      if (s.bookedCount < 1 || !s.workerUid) continue;
      const key = `${s.date}__${s.timeSlot}`;
      let set = map.get(key);
      if (!set) {
        set = new Set<string>();
        map.set(key, set);
      }
      set.add(s.workerUid);
    }
    return map;
  }, [bookedSlots]);

  const getSlotAvailabilityState = useMemo(() => {
    const selectedWorkerObj = selectedWorkerName
      ? matchingWorkers.find((w) => w.name === selectedWorkerName)
      : undefined;

    return (dateIso: string, slot: string): SlotAvailabilityState => {
      if (isTimeSlotInPast(slot, dateIso, now)) {
        return 'past';
      }
      if (matchingWorkers.length === 0) {
        return 'pending-admin';
      }
      const busySet = busyWorkerUidsByDateSlot.get(`${dateIso}__${slot}`);
      if (!busySet || busySet.size === 0) {
        return 'available';
      }
      if (selectedWorkerObj) {
        return busySet.has(selectedWorkerObj.uid) ? 'busy-queue' : 'available';
      }
      const hasFreeWorker = matchingWorkers.some((w) => !busySet.has(w.uid));
      return hasFreeWorker ? 'available' : 'busy-queue';
    };
  }, [now, matchingWorkers, selectedWorkerName, busyWorkerUidsByDateSlot]);

  const futureTimeSlotsForDate = useMemo(
    () => TIME_SLOTS.filter((slot) => !isTimeSlotInPast(slot, selectedDate, now)),
    [selectedDate, now]
  );

  const selectableTimeSlots = useMemo(
    () =>
      TIME_SLOTS.filter((slot) => getSlotAvailabilityState(selectedDate, slot) !== 'past'),
    [selectedDate, getSlotAvailabilityState]
  );

  const selectedSlotState: SlotAvailabilityState = useMemo(
    () =>
      selectedTime
        ? getSlotAvailabilityState(selectedDate, selectedTime)
        : 'past',
    [selectedDate, selectedTime, getSlotAvailabilityState]
  );

  const nextAvailableSlot = useMemo(() => {
    if (matchingWorkers.length === 0) return null;
    const currentDayIdx = upcomingDays.findIndex((d) => d.iso === selectedDate);
    const orderedDays =
      currentDayIdx >= 0 ? upcomingDays.slice(currentDayIdx) : upcomingDays;

    for (let dayOffset = 0; dayOffset < orderedDays.length; dayOffset++) {
      const day = orderedDays[dayOffset];
      for (const slot of TIME_SLOTS) {
        if (day.iso === selectedDate && slot === selectedTime) continue;
        if (getSlotAvailabilityState(day.iso, slot) === 'available') {
          return {
            iso: day.iso,
            dayShort: day.dayShort,
            dayNum: day.dayNum,
            slot,
          };
        }
      }
    }
    return null;
  }, [matchingWorkers.length, upcomingDays, selectedDate, selectedTime, getSlotAvailabilityState]);

  // Automatically keep selectedTime synced to a valid selectable slot when date, area, or clock changes
  useEffect(() => {
    if (selectableTimeSlots.length === 0) {
      if (selectedTime !== '') {
        setSelectedTime('');
      }
      return;
    }
    if (!selectableTimeSlots.includes(selectedTime)) {
      const preferredAvailable =
        selectableTimeSlots.find(
          (slot) => getSlotAvailabilityState(selectedDate, slot) === 'available'
        ) || selectableTimeSlots[0];
      setSelectedTime(preferredAvailable);
      setFieldErrors((prev) => ({ ...prev, timeSlot: undefined }));
    }
  }, [selectableTimeSlots, selectedTime, selectedDate, getSlotAvailabilityState]);

  const dynamicCourierPrice = useMemo(
    () => calculateCourierRate(packageWeightKg, distanceKm, activeService.price),
    [packageWeightKg, distanceKm, activeService.price]
  );
  const effectivePrice = isCourier ? dynamicCourierPrice : activeService.price;

  if (!isOpen) return null;

  const advance30Amount = Math.round(effectivePrice * 0.2);
  const remaining70Amount = Math.max(0, effectivePrice - advance30Amount);
  const displayCategoryName = isUr ? activeCategory.romanTitle : activeCategory.name;
  const displayServiceName = isUr ? activeService.romanName : activeService.name;
  const displayServiceDuration = isUr
    ? activeService.romanDuration || activeService.duration
    : activeService.duration;
  const displayServiceUnit = isUr
    ? activeService.romanPriceUnit ?? activeService.priceUnit
    : activeService.priceUnit;
  const displayEffectiveArea = formatAreaOptionLabel(effectiveArea, language);

  const confirmedCategory = confirmedRecord
    ? SERVICE_CATEGORIES.find((c) => c.id === confirmedRecord.categoryId)
    : undefined;
  const confirmedSubService =
    confirmedRecord && confirmedCategory
      ? confirmedCategory.subServices.find((s) => s.id === confirmedRecord.serviceId)
      : undefined;
  const confirmedCategoryDisplay = confirmedRecord
    ? isUr
      ? confirmedCategory?.romanTitle || confirmedRecord.categoryName
      : confirmedCategory?.name || confirmedRecord.categoryName
    : '';
  const confirmedServiceDisplay = confirmedRecord
    ? isUr
      ? confirmedSubService?.romanName || confirmedRecord.serviceName
      : confirmedSubService?.name || confirmedRecord.serviceName
    : '';
  const confirmedPriceUnitDisplay = confirmedRecord
    ? isUr
      ? confirmedSubService?.romanPriceUnit ?? confirmedRecord.priceUnit
      : confirmedSubService?.priceUnit ?? confirmedRecord.priceUnit
    : undefined;

  const handleCategoryChange = (catId: string) => {
    if (isComingSoonCategory(catId)) return;
    setSelectedCategoryId(catId);
    setSelectedWorkerName('');
    setShowDuplicatePopup(false);
    const cat = SERVICE_CATEGORIES.find((c) => c.id === catId);
    if (cat && cat.subServices.length > 0) {
      setSelectedServiceId(cat.subServices[0].id);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    const currentNow = new Date();
    setNow(currentNow);

    const nextErrors: Partial<
      Record<'customerName' | 'customerPhone' | 'timeSlot' | 'address' | 'transactionId', string>
    > = {};

    if (customerName.trim().length < 2) {
      nextErrors.customerName = requiredError;
    }
    if (!isValidStrictPkPhone(customerPhone)) {
      nextErrors.customerPhone = strictPkPhoneError;
    }
    if (!selectedTime || isTimeSlotInPast(selectedTime, selectedDate, currentNow)) {
      nextErrors.timeSlot = pastTimeSlotError;
    }
    const addrCheck = validateFullHouseStreetAddress(address, selectedArea === 'All Lahore' ? '' : selectedArea, isUr);
    if (!addrCheck.valid || address.trim().length > 200) {
      nextErrors.address = addrCheck.error || addressMinLengthError;
    }
    if (!isCourier && !isValidTransactionId(transactionId)) {
      nextErrors.transactionId = txnIdMinLengthError;
    }

    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors);
      playErrorBeep();
      const firstId = nextErrors.customerName
        ? 'booking-customer-name'
        : nextErrors.customerPhone
        ? 'booking-customer-phone'
        : nextErrors.timeSlot
        ? 'booking-time-slots'
        : nextErrors.address
        ? 'booking-address'
        : 'booking-txn-id';
      document.getElementById(firstId)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    setFieldErrors({});

    if (hasDuplicateUpcoming) {
      setShowDuplicatePopup(true);
      return;
    }

    await performBookingSave();
  };

  const performBookingSave = async () => {
    const selectedWorkerObj = selectedWorkerName
      ? matchingWorkers.find((w) => w.name === selectedWorkerName) ||
        (isCourier ? courierAutoRider || undefined : undefined)
      : isCourier
      ? courierAutoRider || undefined
      : undefined;

    const paymentStatus: PaymentStatus = isCourier ? 'Paid' : 'Pending';
    const isPendingAdmin = !isCourier && selectedSlotState === 'pending-admin';
    const isBusyQueue = !isCourier && selectedSlotState === 'busy-queue';
    const isUnassignedQueue = isPendingAdmin || isBusyQueue;
    const workerAssignmentStatus: WorkerAssignmentStatus = isCourier
      ? selectedWorkerObj
        ? 'Assigned'
        : 'Pending Admin Confirmation'
      : isPendingAdmin
      ? 'Pending Admin Confirmation'
      : isBusyQueue
      ? 'Pending Confirmation / Auto-Assign Queue'
      : 'Assigned';

    setErrorMsg('');
    setIsSaving(true);
    try {
      const saved = await onConfirmBooking({
        customerName: customerName.trim(),
        customerPhone: customerPhone.trim(),
        area: effectiveArea,
        assignedWorker:
          !isUnassignedQueue && selectedWorkerObj ? selectedWorkerObj.name : undefined,
        assignedWorkerUid: !isUnassignedQueue ? selectedWorkerObj?.uid : undefined,
        assignedWorkerPhone: !isUnassignedQueue ? selectedWorkerObj?.phone : undefined,
        assignedWorkerVerified:
          !isUnassignedQueue && selectedWorkerObj
            ? Boolean(selectedWorkerObj.verified ?? selectedWorkerObj.active)
            : undefined,
        workerAssignmentStatus,
        categoryId: activeCategory.id,
        categoryName: activeCategory.name,
        serviceId: activeService.id,
        serviceName: activeService.name,
        price: effectivePrice,
        priceUnit: activeService.priceUnit,
        advanceAmount: advance30Amount,
        remainingCashAmount: remaining70Amount,
        transactionId:
          transactionId.trim() ||
          (isCourier ? `COURIER-${Date.now().toString().slice(-6)}` : ''),
        paymentMethod: ADVANCE_PAYMENT_METHOD,
        paymentAccount: walletNumber.trim() || undefined,
        paymentStatus,
        date: selectedDate,
        timeSlot: selectedTime,
        address: isCourier
          ? `${address.trim()} (${pickupArea} -> ${dropArea}, ${packageWeightKg}kg / ${distanceKm}km)`
          : address.trim(),
        notes: notes.trim(),
        ...(isCourier
          ? {
              packageWeightKg,
              distanceKm,
              pickupArea,
              dropArea,
            }
          : {}),
      });
      setConfirmedRecord(saved);
    } catch (err: unknown) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : isUr
          ? 'Booking save nahi ho saki. Dobara koshish karein.'
          : 'Unable to save booking. Please try again.'
      );
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/80 backdrop-blur-sm sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="booking-sheet-title"
    >
      <div className="w-full sm:max-w-xl bg-[#0B0D13] text-white rounded-t-3xl sm:rounded-2xl shadow-2xl max-h-[94vh] flex flex-col overflow-hidden border border-[#D4AF37]/40">
        {/* Mobile grab handle */}
        <div className="sm:hidden pt-3 pb-1 flex justify-center">
          <div className="w-10 h-1.5 rounded-full bg-[#D4AF37]/40" />
        </div>

        {/* Header */}
        <div className="px-6 py-4 bg-[#131620] border-b border-[#D4AF37]/25 flex items-center justify-between gap-4">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-[#D4AF37]">
              {confirmedRecord
                ? confirmedRecord.assignedWorker
                  ? isUr
                    ? 'Booking Pakki Ho Gayi'
                    : 'Booking Confirmed'
                  : isUr
                  ? 'Booking Darkhwast Mil Gayi'
                  : 'Booking Request Received'
                : isUr
                ? 'Jaldi Booking · Aaj Hi Partner'
                : 'Priority Booking · Same-Day Service'}
            </p>
            <h2
              id="booking-sheet-title"
              className="font-display text-xl font-bold text-white"
            >
              {confirmedRecord ? confirmedRecord.referenceCode : displayServiceName}
            </h2>
          </div>
          <button
            type="button"
            disabled={isSaving}
            onClick={onClose}
            aria-label={isUr ? 'Booking band karein' : 'Close booking dialog'}
            className="min-w-[40px] min-h-[40px] -mr-2 flex items-center justify-center rounded-full text-slate-400 hover:text-white hover:bg-white/10 cursor-pointer disabled:opacity-40"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {confirmedRecord ? (
          <div className="p-6 sm:p-8 overflow-y-auto space-y-6">
            <div className="flex items-start gap-4 p-4 rounded-xl bg-[#131620] border border-[#D4AF37]/50">
              {confirmedRecord.assignedWorker ? (
                <CheckCircle2 className="w-6 h-6 text-emerald-400 shrink-0 mt-0.5" />
              ) : (
                <Clock className="w-6 h-6 text-[#D4AF37] shrink-0 mt-0.5" />
              )}
              <div>
                <h3 className="text-base font-bold text-white">
                  {confirmedRecord.assignedWorker
                    ? isUr
                      ? 'Booking Save Ho Gayi! Aapka Partner Tay Hai'
                      : 'Booking Saved! Your Partner Is Booked'
                    : isUr
                    ? 'Booking Darkhwast Mil Gayi!'
                    : 'Booking Request Received!'}
                </h3>
                {!confirmedRecord.assignedWorker && (
                  <p className="mt-1 text-xs sm:text-sm text-[#F4E4B0] leading-relaxed">
                    {pendingAdminConfirmationInfo}
                  </p>
                )}
                <p className="mt-1 text-sm text-slate-300">
                  {isUr ? 'Hawala number:' : 'Reference code:'}{' '}
                  <span className="font-bold text-[#F4E4B0] tabular-nums">
                    {confirmedRecord.referenceCode}
                  </span>
                </p>
              </div>
            </div>

            <dl className="divide-y divide-white/10 text-sm">
              <div className="py-3 flex justify-between gap-4">
                <dt className="text-slate-400">{isUr ? 'Khidmat' : 'Service'}</dt>
                <dd className="font-semibold text-white text-right">
                  {confirmedServiceDisplay} ({confirmedCategoryDisplay})
                </dd>
              </div>
              <div className="py-3 flex justify-between gap-4">
                <dt className="text-slate-400">{isUr ? 'Waqt' : 'Time'}</dt>
                <dd className="font-semibold text-[#F4E4B0] text-right tabular-nums">
                  {confirmedRecord.date} · {confirmedRecord.timeSlot}
                </dd>
              </div>
              <div className="py-3 flex justify-between gap-4">
                <dt className="text-slate-400">{isUr ? 'Pata' : 'Address'}</dt>
                <dd className="font-semibold text-white text-right">
                  {confirmedRecord.address}
                </dd>
              </div>
              <div className="py-3 flex justify-between gap-4">
                <dt className="text-slate-400">{isUr ? 'Partner' : 'Partner'}</dt>
                <dd className="font-semibold text-white text-right flex items-center justify-end gap-1.5 flex-wrap">
                  <span>
                    {confirmedRecord.assignedWorker
                      ? confirmedRecord.assignedWorker
                      : confirmedRecord.workerAssignmentStatus ===
                        'Pending Confirmation / Auto-Assign Queue'
                      ? isUr
                        ? 'Tasdeeq Baqi Hai · Qataar'
                        : 'Pending Confirmation · Auto-Assign Queue'
                      : isUr
                      ? 'Admin Tasdeeq Baqi'
                      : 'Pending Admin Confirmation'}
                  </span>
                  {confirmedRecord.assignedWorker &&
                    confirmedRecord.assignedWorkerVerified !== false && (
                      <VerifiedBadge language={language} />
                    )}
                </dd>
              </div>
              <div className="py-3 flex justify-between gap-4">
                <dt className="text-slate-400">{isUr ? 'Kul Qeemat' : 'Total Price'}</dt>
                <dd className="font-bold text-white text-right tabular-nums">
                  {formatPKR(confirmedRecord.price, confirmedPriceUnitDisplay)}
                </dd>
              </div>
              <div className="py-3 flex justify-between gap-4">
                <dt className="text-[#D4AF37]">
                  {isUr ? '20% Escrow Advance' : '20% Escrow Advance'}
                </dt>
                <dd className="font-bold text-[#F4E4B0] text-right tabular-nums">
                  {formatPKR(
                    confirmedRecord.advanceAmount ??
                      Math.round(confirmedRecord.price * 0.2)
                  )}
                </dd>
              </div>
              <div className="py-3 flex justify-between gap-4">
                <dt className="text-emerald-300">
                  {isUr
                    ? 'Baqi 80% (Kaam Mukammal Hone Par)'
                    : 'Remaining 80% (Upon Completion)'}
                </dt>
                <dd className="font-bold text-emerald-400 text-right tabular-nums">
                  {formatPKR(
                    confirmedRecord.remainingCashAmount ??
                      confirmedRecord.price - Math.round(confirmedRecord.price * 0.2)
                  )}
                </dd>
              </div>
              {confirmedRecord.transactionId && (
                <div className="py-3 flex justify-between gap-4">
                  <dt className="text-slate-400">{isUr ? 'TXN Code' : 'TXN ID'}</dt>
                  <dd className="font-bold text-[#F4E4B0] text-right tabular-nums">
                    {confirmedRecord.transactionId}
                  </dd>
                </div>
              )}
              <div className="py-3 flex justify-between gap-4">
                <dt className="text-slate-400">{isUr ? 'Adaigi' : 'Payment'}</dt>
                <dd className="font-semibold text-white text-right">
                  {isUr
                    ? 'JazzCash / EasyPaisa Advance'
                    : confirmedRecord.paymentMethod}{' '}
                  ·{' '}
                  <span className="text-[#D4AF37]">
                    {isUr
                      ? confirmedRecord.paymentStatus === 'Paid'
                        ? 'Ada Shuda'
                        : 'Baqi'
                      : confirmedRecord.paymentStatus}
                  </span>
                </dd>
              </div>
            </dl>

            <div className="flex flex-col sm:flex-row gap-3 pt-2">
              <button
                type="button"
                onClick={onGoToBookings}
                className="flex-1 min-h-[48px] px-5 py-3 rounded-xl bg-[#D4AF37] hover:bg-[#E5C76B] text-[#09090B] text-sm font-bold cursor-pointer transition-colors"
              >
                {isUr ? 'Bookings Dekhein' : 'View Bookings'}
              </button>
              <button
                type="button"
                onClick={onDoneAfterConfirm ?? onClose}
                className="min-h-[48px] px-5 py-3 rounded-xl border border-white/20 bg-[#131620] hover:bg-[#191D29] text-white text-sm font-bold cursor-pointer transition-colors"
              >
                {isUr ? 'Band Karein' : 'Done'}
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-6 space-y-5" noValidate>
            {!initialService && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label
                    htmlFor="qb-category"
                    className="block text-xs font-bold text-[#F4E4B0] mb-1.5"
                  >
                    {isUr ? 'Khidmat Ka Shoba' : 'Service Category'}
                  </label>
                  <select
                    id="qb-category"
                    value={selectedCategoryId}
                    onChange={(e) => handleCategoryChange(e.target.value)}
                    className="w-full min-h-[46px] px-3.5 py-2.5 rounded-xl border border-white/20 bg-[#131620] text-sm text-white focus:outline-none focus:border-[#D4AF37]"
                  >
                    {fieldServiceCategories.map((cat) => (
                      <option key={cat.id} value={cat.id}>
                        {isUr ? cat.romanTitle : cat.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label
                    htmlFor="qb-service"
                    className="block text-xs font-bold text-[#F4E4B0] mb-1.5"
                  >
                    {isUr ? 'Khidmat Chunein' : 'Package'}
                  </label>
                  <select
                    id="qb-service"
                    value={selectedServiceId}
                    onChange={(e) => setSelectedServiceId(e.target.value)}
                    className="w-full min-h-[46px] px-3.5 py-2.5 rounded-xl border border-white/20 bg-[#131620] text-sm text-white focus:outline-none focus:border-[#D4AF37]"
                  >
                    {activeCategory.subServices.map((sub) => (
                      <option key={sub.id} value={sub.id}>
                        {isUr ? sub.romanName : sub.name} (
                        {formatPKR(
                          sub.price,
                          isUr ? sub.romanPriceUnit ?? sub.priceUnit : sub.priceUnit
                        )}
                        )
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}

            {/* Selected Service Summary */}
            <div className="p-4 rounded-xl bg-[#131620] border border-[#D4AF37]/30 space-y-2.5">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <p className="text-xs text-[#D4AF37] font-semibold">
                    {displayCategoryName} · {displayServiceDuration}
                  </p>
                  <p className="text-base font-bold text-white mt-0.5">
                    {displayServiceName}
                  </p>
                </div>
                <span className="text-lg font-bold text-[#F4E4B0] tabular-nums shrink-0">
                  {formatPKR(effectivePrice, displayServiceUnit)}
                </span>
              </div>
              {isCourier && (
                <div className="rounded-lg border border-emerald-500/35 bg-emerald-950/30 px-3 py-2 text-[11px] leading-snug text-emerald-200 flex items-center justify-between gap-2 flex-wrap">
                  <span>
                    {isUr
                      ? 'Wazan aur faslay se fixed rate · Nearest verified rider foran auto-assign hoga'
                      : 'Dynamic weight & distance fixed rate · Nearest verified rider auto-assigned instantly'}
                  </span>
                  <span className="font-extrabold text-[#F4E4B0] tabular-nums">
                    {packageWeightKg} kg · {distanceKm} km
                  </span>
                </div>
              )}
              {!isCourier && (activeCategory.id === 'handyman' || activeService.requiresInspection) && (
                <div className="flex items-start gap-2 rounded-lg border border-amber-400/35 bg-amber-500/10 px-3 py-2 text-[11px] leading-snug text-amber-100">
                  <AlertCircle className="w-3.5 h-3.5 text-amber-300 shrink-0 mt-0.5" />
                  <span>
                    <strong className="text-amber-300 font-bold">
                      {isUr ? 'Inspection ke baad final quote:' : 'Final quote after inspection:'}
                    </strong>{' '}
                    {isUr
                      ? 'Yeh starting base rate hai. Agar extra kaam ya spare parts zaroori hon to verified partner inspection ke baad final quote aap ki manzoori se dega.'
                      : 'Shown amount is the starting base rate. If extra work or spare parts are needed, the verified partner shares the final quote after on-site inspection for your approval.'}
                  </span>
                </div>
              )}
            </div>

            {isCourier && (
              <div className="rounded-xl bg-[#131620]/85 border border-[#D4AF37]/40 p-4 space-y-3.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-[#F4E4B0]">
                    <Route className="w-4 h-4 text-[#D4AF37]" />
                    <span>
                      {isUr ? 'Route, Wazan aur Fasla Calculator' : 'Route, Weight & Distance Calculator'}
                    </span>
                  </span>
                  <span className="text-sm font-extrabold text-[#F4E4B0] tabular-nums">
                    {formatPKR(effectivePrice)}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="courier-pickup-area"
                      className="block text-[11px] font-bold text-slate-300 mb-1"
                    >
                      {isUr ? 'Pickup Area (Kahan se uthana hai) *' : 'Pickup Area *'}
                    </label>
                    <select
                      id="courier-pickup-area"
                      value={pickupArea}
                      onChange={(e) => {
                        const nextPickup = e.target.value;
                        setPickupArea(nextPickup);
                        setSelectedArea(nextPickup);
                        setDistanceKm(estimateLahoreAreaDistanceKm(nextPickup, dropArea));
                      }}
                      className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-white/20 bg-[#0B0D13] text-sm text-white"
                    >
                      {courierAreaOptions.map((a) => (
                        <option key={a} value={a}>
                          {formatAreaOptionLabel(a, language)}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label
                      htmlFor="courier-drop-area"
                      className="block text-[11px] font-bold text-slate-300 mb-1"
                    >
                      {isUr ? 'Drop Area (Kahan pohnchana hai) *' : 'Drop Area *'}
                    </label>
                    <select
                      id="courier-drop-area"
                      value={dropArea}
                      onChange={(e) => {
                        const nextDrop = e.target.value;
                        setDropArea(nextDrop);
                        setDistanceKm(estimateLahoreAreaDistanceKm(pickupArea, nextDrop));
                      }}
                      className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-white/20 bg-[#0B0D13] text-sm text-white"
                    >
                      {courierAreaOptions.map((a) => (
                        <option key={a} value={a}>
                          {formatAreaOptionLabel(a, language)}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="courier-weight-kg"
                      className="flex items-center gap-1.5 text-[11px] font-bold text-slate-300 mb-1"
                    >
                      <Scale className="w-3.5 h-3.5 text-[#D4AF37]" />
                      <span>{isUr ? 'Parcel Wazan (kg)' : 'Parcel Weight (kg)'}</span>
                    </label>
                    <div className="flex flex-wrap gap-1.5 mb-2">
                      {[1, 2, 5, 10, 20].map((w) => (
                        <button
                          key={w}
                          type="button"
                          onClick={() => setPackageWeightKg(w)}
                          className={`min-h-[34px] px-2.5 rounded-lg text-xs font-bold border cursor-pointer ${
                            packageWeightKg === w
                              ? 'bg-[#D4AF37] border-[#D4AF37] text-[#09090B]'
                              : 'bg-[#0B0D13] border-white/15 text-slate-200'
                          }`}
                        >
                          {w} kg
                        </button>
                      ))}
                    </div>
                    <input
                      id="courier-weight-kg"
                      type="number"
                      min={0.5}
                      max={100}
                      step={0.5}
                      value={packageWeightKg}
                      onChange={(e) =>
                        setPackageWeightKg(Math.max(0.5, Math.min(100, Number(e.target.value) || 1)))
                      }
                      className="w-full min-h-[42px] px-3 rounded-xl border border-white/20 bg-[#0B0D13] text-sm text-white tabular-nums"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="courier-distance-km"
                      className="flex items-center gap-1.5 text-[11px] font-bold text-slate-300 mb-1"
                    >
                      <MapPin className="w-3.5 h-3.5 text-[#D4AF37]" />
                      <span>{isUr ? 'Andazan Fasla (km)' : 'Route Distance (km)'}</span>
                    </label>
                    <input
                      id="courier-distance-km"
                      type="number"
                      min={1}
                      max={60}
                      step={1}
                      value={distanceKm}
                      onChange={(e) =>
                        setDistanceKm(Math.max(1, Math.min(60, Number(e.target.value) || 5)))
                      }
                      className="w-full min-h-[42px] px-3 rounded-xl border border-white/20 bg-[#0B0D13] text-sm text-white tabular-nums"
                    />
                    <p className="mt-1.5 text-[11px] text-slate-400">
                      {isUr
                        ? 'Rate formula: Rs. 200 base + Rs. 60/kg + Rs. 30/km'
                        : 'Rate formula: Rs. 200 base + Rs. 60/kg + Rs. 30/km'}
                    </p>
                  </div>
                </div>

                {courierAutoRider && (
                  <div className="rounded-xl bg-[#0B0D13] border border-emerald-500/40 px-3.5 py-2.5 flex items-center justify-between gap-2 flex-wrap">
                    <div className="min-w-0">
                      <span className="text-[11px] font-bold text-emerald-300 uppercase tracking-wider block">
                        {isUr ? 'Nearest Verified Rider Auto-Assign' : 'Nearest Verified Rider Auto-Assigned'}
                      </span>
                      <span className="text-sm font-bold text-white truncate block">
                        {courierAutoRider.name}
                        {courierAutoRider.area ? ` · ${courierAutoRider.area}` : ''}
                      </span>
                    </div>
                    <VerifiedBadge language={language} />
                  </div>
                )}
              </div>
            )}

            {/* Customer Name & Phone — EMPTY by default for fresh/guest sessions */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="booking-customer-name"
                  className="flex items-center gap-1.5 text-xs font-bold text-[#F4E4B0] mb-1.5"
                >
                  <User className="w-4 h-4 text-[#D4AF37]" />
                  <span>{isUr ? 'Poora Naam *' : 'Full Name *'}</span>
                </label>
                <input
                  id="booking-customer-name"
                  type="text"
                  autoComplete="off"
                  value={customerName}
                  onChange={(e) => {
                    setCustomerName(e.target.value);
                    if (fieldErrors.customerName) {
                      setFieldErrors((prev) => ({ ...prev, customerName: undefined }));
                    }
                  }}
                  placeholder={isUr ? 'Apna poora naam likhein' : 'Enter your full name'}
                  className={`w-full min-h-[46px] px-3.5 py-2.5 rounded-xl border bg-[#131620] text-sm sm:text-base text-white placeholder:text-slate-500 focus:outline-none transition-colors ${
                    fieldErrors.customerName
                      ? 'border-red-500 ring-1 ring-red-500/60 focus:border-red-500'
                      : 'border-white/20 focus:border-[#D4AF37]'
                  }`}
                  required
                />
                {fieldErrors.customerName && (
                  <p className="mt-1.5 text-xs font-bold text-red-400">
                    {fieldErrors.customerName}
                  </p>
                )}
              </div>

              <div>
                <label
                  htmlFor="booking-customer-phone"
                  className="flex items-center gap-1.5 text-xs font-bold text-[#F4E4B0] mb-1.5"
                >
                  <Phone className="w-4 h-4 text-[#D4AF37]" />
                  <span>{isUr ? 'Mobile Number *' : 'Mobile Number *'}</span>
                </label>
                <input
                  id="booking-customer-phone"
                  type="tel"
                  inputMode="numeric"
                  autoComplete="off"
                  value={customerPhone}
                  onChange={(e) => {
                    let digits = e.target.value.replace(/\D/g, '');
                    if (digits.startsWith('923') && digits.length >= 12) {
                      digits = '0' + digits.slice(2);
                    }
                    setCustomerPhone(digits);
                    const badPrefix =
                      (digits.length === 1 && digits !== '0') ||
                      (digits.length >= 2 && !digits.startsWith('03'));
                    if (digits.length > 11 || badPrefix) {
                      setFieldErrors((prev) => ({
                        ...prev,
                        customerPhone: strictPkPhoneError,
                      }));
                    } else if (isValidStrictPkPhone(digits)) {
                      setFieldErrors((prev) => ({ ...prev, customerPhone: undefined }));
                    } else if (fieldErrors.customerPhone && digits.length === 0) {
                      setFieldErrors((prev) => ({ ...prev, customerPhone: undefined }));
                    }
                  }}
                  onBlur={() => {
                    if (!isValidStrictPkPhone(customerPhone)) {
                      setFieldErrors((prev) => ({
                        ...prev,
                        customerPhone: strictPkPhoneError,
                      }));
                      playErrorBeep();
                    }
                  }}
                  placeholder="03XX-XXXXXXX"
                  className={`w-full min-h-[46px] px-3.5 py-2.5 rounded-xl border bg-[#131620] text-sm sm:text-base text-white placeholder:text-slate-500 tabular-nums focus:outline-none transition-colors ${
                    fieldErrors.customerPhone
                      ? 'border-red-500 ring-1 ring-red-500/60 focus:border-red-500'
                      : 'border-white/20 focus:border-[#D4AF37]'
                  }`}
                  required
                />
                {fieldErrors.customerPhone && (
                  <p role="alert" className="mt-1.5 text-xs font-bold text-red-400">
                    {fieldErrors.customerPhone}
                  </p>
                )}
              </div>
            </div>

            {/* Service Area Selector */}
            <div>
              <label
                htmlFor="booking-area"
                className="flex items-center gap-1.5 text-xs font-bold text-[#F4E4B0] mb-1.5"
              >
                <MapPin className="w-4 h-4 text-[#D4AF37]" />
                <span>{isUr ? 'Lahore Ka Ilaka' : 'Lahore Area'}</span>
              </label>
              <select
                id="booking-area"
                value={selectedArea}
                onChange={(e) => {
                  setSelectedArea(e.target.value);
                  setFieldErrors((prev) => ({ ...prev, timeSlot: undefined }));
                }}
                className="w-full min-h-[46px] px-3.5 py-2.5 rounded-xl border border-white/20 bg-[#131620] text-sm text-white focus:outline-none focus:border-[#D4AF37]"
              >
                <option value="All Lahore">
                  {isUr
                    ? 'Poora Lahore (Pata se khud chuna jaye)'
                    : 'All Lahore (Auto-detect from address)'}
                </option>
                {LAHORE_AREA_OPTIONS.filter((a) => a !== 'All Lahore').map((areaOpt) => (
                  <option key={areaOpt} value={areaOpt}>
                    {formatAreaOptionLabel(areaOpt, language)}
                  </option>
                ))}
              </select>
            </div>

            {/* Date Picker */}
            <div>
              <span className="flex items-center gap-1.5 text-xs font-bold text-[#F4E4B0] mb-2">
                <Calendar className="w-4 h-4 text-[#D4AF37]" />
                <span>{isUr ? 'Din Chunein' : 'Select Day'}</span>
              </span>
              <div className="flex items-center gap-2 overflow-x-auto pb-1">
                {upcomingDays.map((d) => {
                  const active = d.iso === selectedDate;
                  return (
                    <button
                      key={d.iso}
                      type="button"
                      onClick={() => {
                        setSelectedDate(d.iso);
                        setFieldErrors((prev) => ({ ...prev, timeSlot: undefined }));
                      }}
                      className={`min-w-[68px] min-h-[58px] px-3 py-2 rounded-xl border text-center transition-colors cursor-pointer shrink-0 ${
                        active
                          ? 'bg-[#D4AF37] border-[#D4AF37] text-[#09090B]'
                          : 'bg-[#131620] border-white/15 text-white hover:border-[#D4AF37]'
                      }`}
                    >
                      <span
                        className={`block text-xs font-bold ${
                          active ? 'text-[#09090B]/80' : 'text-slate-400'
                        }`}
                      >
                        {d.dayShort}
                      </span>
                      <span className="block text-base font-bold tabular-nums mt-0.5">
                        {d.dayNum}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Time Slot */}
            <div id="booking-time-slots">
              <div className="flex items-center justify-between gap-2 mb-2">
                <span className="block text-xs font-bold text-[#F4E4B0]">
                  {isUr ? 'Waqt Chunein' : 'Select Time'}
                </span>
                {slotsLoading && (
                  <span className="inline-flex items-center gap-1 text-[11px] text-slate-400">
                    <Loader2 className="w-3 h-3 animate-spin text-[#D4AF37]" />
                    <span>
                      {isUr
                        ? 'Partner ke waqt check ho rahe hain...'
                        : 'Checking partner slots...'}
                    </span>
                  </span>
                )}
              </div>

              {futureTimeSlotsForDate.length === 0 ? (
                <div className="rounded-xl border border-[#D4AF37]/40 bg-[#131620] px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                  <p className="text-xs text-slate-300 leading-relaxed">
                    {isUr
                      ? 'Aaj ke sab waqt guzar chuke hain. Meharbani kar ke Kal ya agla din chunein.'
                      : "Today's slots have already passed. Please select Tomorrow or another upcoming day."}
                  </p>
                  {upcomingDays[1] && (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedDate(upcomingDays[1].iso);
                        setFieldErrors((prev) => ({ ...prev, timeSlot: undefined }));
                      }}
                      className="min-h-[38px] px-3.5 py-1.5 rounded-lg bg-[#D4AF37] hover:bg-[#E5C76B] text-[#09090B] text-xs font-extrabold cursor-pointer whitespace-nowrap shrink-0"
                    >
                      {isUr ? 'Kal Chunein' : 'Select Tomorrow'}
                    </button>
                  )}
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {TIME_SLOTS.map((slot) => {
                    const state = getSlotAvailabilityState(selectedDate, slot);
                    const isDisabled = state === 'past';
                    const isBusyQueue = state === 'busy-queue';
                    const active = slot === selectedTime && !isDisabled;

                    return (
                      <button
                        key={slot}
                        type="button"
                        disabled={isDisabled}
                        onClick={() => {
                          if (!isDisabled) {
                            setSelectedTime(slot);
                            setFieldErrors((prev) => ({ ...prev, timeSlot: undefined }));
                          }
                        }}
                        className={`min-h-[48px] px-3 py-2 rounded-xl border text-xs sm:text-sm font-bold tabular-nums transition-colors flex flex-col items-center justify-center ${
                          state === 'past'
                            ? 'bg-[#131620]/50 border-white/10 text-slate-500 opacity-40 line-through cursor-not-allowed'
                            : active
                            ? 'bg-[#D4AF37] border-[#D4AF37] text-[#09090B] cursor-pointer'
                            : isBusyQueue
                            ? 'bg-[#131620] border-[#D4AF37]/45 text-[#F4E4B0] hover:border-[#D4AF37] cursor-pointer'
                            : 'bg-[#131620] border-white/15 text-white hover:border-[#D4AF37] cursor-pointer'
                        }`}
                      >
                        <span>{slot}</span>
                        {isBusyQueue && (
                          <span
                            className={`text-[10px] font-semibold mt-0.5 ${
                              active ? 'text-[#09090B]/80' : 'text-[#D4AF37]'
                            }`}
                          >
                            {isUr ? 'Bhar Gaya · Qataar' : 'Full · Queue'}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}

              {matchingWorkers.length === 0 && (
                <p
                  role="status"
                  className="mt-2 text-xs text-slate-400 flex items-center gap-1.5"
                >
                  <Clock className="w-3.5 h-3.5 text-[#D4AF37] shrink-0" />
                  <span>
                    {isUr
                      ? 'Admin is waqt ke liye tasdeeq shuda partner tay karenge'
                      : 'Admin will assign a verified partner for this slot'}
                  </span>
                </p>
              )}

              {selectedSlotState === 'busy-queue' && (
                <div className="mt-2 rounded-xl border border-white/10 bg-[#131620]/70 px-3 py-2.5 space-y-2">
                  <p className="text-xs text-slate-300 flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 text-[#D4AF37] shrink-0" />
                    <span>
                      {isUr
                        ? 'Admin is waqt ke liye tasdeeq shuda partner tay karenge'
                        : 'Admin will assign a verified partner for this slot'}
                    </span>
                  </p>
                  {nextAvailableSlot && (
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-white/10">
                      <span className="text-[11px] text-slate-400">
                        {isUr ? 'Agla khali waqt:' : 'Suggested next open slot:'}{' '}
                        <span className="font-bold text-[#F4E4B0] tabular-nums">
                          {nextAvailableSlot.dayShort} ({nextAvailableSlot.iso}) ·{' '}
                          {nextAvailableSlot.slot}
                        </span>
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedDate(nextAvailableSlot.iso);
                          setSelectedTime(nextAvailableSlot.slot);
                          setFieldErrors((prev) => ({ ...prev, timeSlot: undefined }));
                        }}
                        className="min-h-[30px] px-2.5 py-1 rounded-lg bg-[#D4AF37] hover:bg-[#E5C76B] text-[#09090B] text-[11px] font-extrabold cursor-pointer transition-colors whitespace-nowrap"
                      >
                        {isUr ? 'Agle Waqt Par Jayein' : 'Switch to Next Slot'}
                      </button>
                    </div>
                  )}
                </div>
              )}

              {fieldErrors.timeSlot && (
                <p role="alert" className="mt-1.5 text-xs font-bold text-red-400">
                  {fieldErrors.timeSlot}
                </p>
              )}
            </div>

            {/* Address */}
            <div>
              <label
                htmlFor="booking-address"
                className="flex items-center gap-1.5 text-xs font-bold text-[#F4E4B0] mb-1.5"
              >
                <MapPin className="w-4 h-4 text-[#D4AF37]" />
                <span>{isUr ? 'Lahore Mein Ghar Ka Pata *' : 'Lahore Address *'}</span>
              </label>
              <input
                id="booking-address"
                type="text"
                autoComplete="off"
                maxLength={200}
                value={address}
                onChange={(e) => {
                  const val = e.target.value;
                  setAddress(val);
                  if (
                    fieldErrors.address &&
                    validateFullHouseStreetAddress(
                      val,
                      selectedArea === 'All Lahore' ? '' : selectedArea,
                      isUr
                    ).valid
                  ) {
                    setFieldErrors((prev) => ({ ...prev, address: undefined }));
                  }
                }}
                onBlur={() => {
                  const trimmed = address.trim();
                  if (trimmed.length > 0) {
                    const addrCheck = validateFullHouseStreetAddress(
                      trimmed,
                      selectedArea === 'All Lahore' ? '' : selectedArea,
                      isUr
                    );
                    if (!addrCheck.valid) {
                      setFieldErrors((prev) => ({
                        ...prev,
                        address: addrCheck.error || addressMinLengthError,
                      }));
                      playErrorBeep();
                    }
                  }
                }}
                placeholder={
                  isUr
                    ? 'House #, Street #, Area (maslan: House 12, Street 4, Shadman)'
                    : 'House #, Street #, Area (e.g. House 12, Street 4, Shadman)'
                }
                className={`w-full min-h-[46px] px-3.5 py-2.5 rounded-xl border bg-[#131620] text-sm sm:text-base text-white placeholder:text-slate-500 focus:outline-none transition-colors ${
                  fieldErrors.address
                    ? 'border-red-500 ring-1 ring-red-500/60 focus:border-red-500'
                    : 'border-white/20 focus:border-[#D4AF37]'
                }`}
                required
              />
              {fieldErrors.address && (
                <p role="alert" className="mt-1.5 text-xs font-bold text-red-400">
                  {fieldErrors.address}
                </p>
              )}
            </div>

            {/* Worker Selection (Auto-Assign or Verified Worker) */}
            <div>
              <label
                htmlFor="booking-worker"
                className="flex items-center gap-1.5 text-xs font-bold text-[#F4E4B0] mb-1.5"
              >
                <UserCheck className="w-4 h-4 text-[#D4AF37]" />
                <span>{isUr ? 'Partner Chunein' : 'Choose Partner'}</span>
              </label>
              <select
                id="booking-worker"
                value={selectedWorkerName}
                onChange={(e) => setSelectedWorkerName(e.target.value)}
                className="w-full min-h-[46px] px-3.5 py-2.5 rounded-xl border border-white/20 bg-[#131620] text-sm text-white focus:outline-none focus:border-[#D4AF37]"
              >
                <option value="">
                  {matchingWorkers.length === 0
                    ? isUr
                      ? 'Admin tasdeeq shuda partner tay karenge'
                      : 'Admin will assign a verified partner'
                    : isUr
                    ? 'Khudkar Intikhab (Farigh tasdeeq shuda partner)'
                    : 'Auto-Assign (Available verified partner)'}
                </option>
                {matchingWorkers.map((worker) => (
                  <option key={worker.uid} value={worker.name}>
                    {worker.name}
                    {worker.verified !== false
                      ? isUr
                        ? ' (CNIC Tasdeeq Shuda)'
                        : ' (CNIC Verified)'
                      : ''}
                    {worker.area ? ` · ${formatAreaOptionLabel(worker.area, language)}` : ''}
                    {worker.specialty ? ` · ${worker.specialty}` : ''}
                  </option>
                ))}
              </select>
              <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-slate-400">
                <span>
                  {matchingWorkers.length > 0
                    ? isUr
                      ? `${displayEffectiveArea} mein ${matchingWorkers.length} tasdeeq shuda ${displayCategoryName} partner mojood hain. Khudkar intikhab aapke waqt ke mutabiq farigh partner chunta hai.`
                      : `${matchingWorkers.length} verified ${displayCategoryName} partner(s) in ${displayEffectiveArea}. Auto-Assign picks an available partner for your selected slot.`
                    : isUr
                    ? 'Admin is waqt ke liye tasdeeq shuda partner tay karenge.'
                    : 'Admin will assign a verified partner for this slot.'}
                </span>
                {selectedWorkerName && <VerifiedBadge language={language} />}
              </div>
            </div>

            {/* Customer Payment Breakdown + Branded JazzCash / EasyPaisa Buttons */}
            <ManualEscrowPaymentSection
              language={language}
              totalPriceLabel={
                !isCourier && (activeCategory.id === 'handyman' || activeService.requiresInspection)
                  ? isUr
                    ? 'Starting / Base Qeemat'
                    : 'Starting / Base Price'
                  : isCourier
                    ? isUr
                      ? 'Courier Kul Rate (Wazan + Fasla)'
                      : 'Courier Total Rate (Weight + Distance)'
                    : isUr
                    ? 'Kul Qeemat'
                    : 'Total Price'
              }
              totalPriceDisplay={formatPKR(effectivePrice, displayServiceUnit)}
              showInspectionNote={
                !isCourier &&
                (activeCategory.id === 'handyman' || Boolean(activeService.requiresInspection))
              }
              advanceAmount={advance30Amount}
              remainingAmount={remaining70Amount}
              transactionId={transactionId}
              onTransactionIdChange={(val) => {
                const cleanTid = val.replace(/\s+/g, '').replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 30);
                setTransactionId(cleanTid);
                if (fieldErrors.transactionId && isValidTransactionId(cleanTid)) {
                  setFieldErrors((prev) => ({ ...prev, transactionId: undefined }));
                }
              }}
              transactionIdError={fieldErrors.transactionId}
              onTransactionIdBlur={() => {
                if (
                  transactionId.trim().length > 0 &&
                  !isValidTransactionId(transactionId)
                ) {
                  setFieldErrors((prev) => ({
                    ...prev,
                    transactionId: txnIdMinLengthError,
                  }));
                  playErrorBeep();
                }
              }}
              senderMobile={walletNumber}
              onSenderMobileChange={setWalletNumber}
              idPrefix="booking"
            />

            {/* Instructions */}
            <div>
              <label
                htmlFor="booking-notes"
                className="block text-xs font-bold text-[#F4E4B0] mb-1.5"
              >
                {isUr ? 'Extra Baat Batayein (Marzi Hai)' : 'Extra Notes (Optional)'}
              </label>
              <textarea
                id="booking-notes"
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder={(() => {
                  const catId = activeCategory?.id;
                  const subId = activeService?.handymanSubCategory;
                  if (subId === 'plumbing') {
                    return isUr
                      ? 'Masla likhein, jaise nal tapak raha hai...'
                      : 'Describe the issue, e.g. tap is leaking...';
                  }
                  if (subId === 'ac_service') {
                    return isUr
                      ? 'AC kitne ton ka hai, masla kya hai...'
                      : 'AC size (tonnage) and what is the problem...';
                  }
                  if (subId === 'electrician') {
                    return isUr
                      ? 'Masla likhein, jaise light ya switch kharab hai...'
                      : 'Describe the issue, e.g. light or switch not working...';
                  }
                  if (catId === 'carwash') {
                    return isUr ? 'Gari ka model likhein...' : 'Car model and parking info...';
                  }
                  if (catId === 'solar') {
                    return isUr
                      ? 'Chhat ka rasta, kitni plates hain...'
                      : 'Roof access and number of solar panels...';
                  }
                  if (catId === 'rentals') {
                    return isUr
                      ? 'Size ya rang ki koi khaas baat...'
                      : 'Any special note on size or color...';
                  }
                  if (catId === 'courier') {
                    return isUr
                      ? 'Packet mein kya hai, kitna wazan hai...'
                      : 'What is inside the parcel and approx weight...';
                  }
                  return isUr
                    ? 'Apni koi khaas baat ya gate ki maloomat likhein...'
                    : 'Any special instructions or gate info...';
                })()}
                className="w-full px-3.5 py-2.5 rounded-xl border border-white/20 bg-[#131620] text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-[#D4AF37] resize-none"
              />
            </div>

            {errorMsg && (
              <p className="text-sm font-medium text-red-200 bg-red-950/60 border border-red-500/40 rounded-lg px-3.5 py-2.5">
                {errorMsg}
              </p>
            )}

            <div className="pt-3 border-t border-white/10 flex flex-wrap items-center justify-between gap-3">
              <div>
                <span className="block text-xs text-slate-400">
                  {isUr ? 'Kul' : 'Total'} · {isUr ? 'Advance' : 'Advance'}{' '}
                  {formatPKR(advance30Amount)}
                </span>
                <span className="text-xl font-bold text-[#F4E4B0] tabular-nums">
                  {formatPKR(effectivePrice, displayServiceUnit)}
                </span>
              </div>
              <button
                type="submit"
                disabled={isSaving}
                className="min-h-[48px] px-5 py-3 rounded-xl bg-[#D4AF37] hover:bg-[#E5C76B] text-[#09090B] text-xs sm:text-sm font-extrabold inline-flex items-center gap-2 cursor-pointer transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
              >
                {isSaving && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>
                  {isSaving
                    ? isUr
                      ? 'Save Ho Raha Hai...'
                      : 'Saving...'
                    : isCourier
                    ? isUr
                      ? 'Courier Confirm & Rider Assign Karein'
                      : 'Confirm Courier & Auto-Assign Rider'
                    : isUr
                    ? 'Booking Pakki Karo'
                    : 'Confirm Booking'}
                </span>
              </button>
            </div>
          </form>
        )}

        {showDuplicatePopup && !confirmedRecord && (
          <div
            className="fixed inset-0 z-[60] flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="duplicate-booking-popup-title"
          >
            <div className="w-full max-w-md rounded-2xl bg-[#0B0D13] border border-[#D4AF37]/70 p-6 space-y-5 shadow-[0_20px_60px_rgba(0,0,0,0.75)]">
              <div className="flex items-start gap-3.5">
                <div className="w-10 h-10 rounded-xl bg-[#D4AF37]/15 border border-[#D4AF37]/50 flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-5 h-5 text-[#D4AF37]" />
                </div>
                <div className="space-y-1.5">
                  <h3
                    id="duplicate-booking-popup-title"
                    className="font-display text-base sm:text-lg font-bold text-[#F4E4B0]"
                  >
                    {isUr ? 'Aanay Wali Booking Mojood Hai' : 'Upcoming Booking Exists'}
                  </h3>
                  <p className="text-xs sm:text-sm text-slate-200 leading-relaxed">
                    {duplicateBookingWarning}
                  </p>
                  {matchingUpcomingBookings[0] && (
                    <p className="text-[11px] text-slate-400 tabular-nums pt-1">
                      {isUr ? 'Hawala' : 'Ref'}: {matchingUpcomingBookings[0].referenceCode} ·{' '}
                      {matchingUpcomingBookings[0].date} · {matchingUpcomingBookings[0].timeSlot}
                    </p>
                  )}
                </div>
              </div>

              <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2.5 pt-2 border-t border-white/10">
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={() => setShowDuplicatePopup(false)}
                  className="min-h-[44px] px-4 py-2.5 rounded-xl border border-white/20 bg-[#131620] hover:bg-[#191D29] text-white text-xs sm:text-sm font-bold cursor-pointer transition-colors disabled:opacity-60"
                >
                  {isUr ? 'Wapas Jayein' : 'Cancel'}
                </button>
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={() => {
                    setShowDuplicatePopup(false);
                    void performBookingSave();
                  }}
                  className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#D4AF37] hover:bg-[#E5C76B] text-[#09090B] text-xs sm:text-sm font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer transition-colors disabled:opacity-60"
                >
                  {isSaving && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>{isUr ? 'Haan, Dobara Book Karein' : 'Yes, Book Again'}</span>
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
