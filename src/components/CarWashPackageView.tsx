import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Calendar,
  Camera,
  Car,
  Check,
  CheckCircle2,
  Clock,
  Droplets,
  Info,
  Loader2,
  MapPin,
  Search,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import {
  buildCarWashJobPayloadFields,
  CAR_WASH_CAR_TYPES,
  CAR_WASH_PACKAGES,
  CAR_WASH_SUV_SURCHARGE,
  CAR_WASH_WATER_NOTE_EN,
  CAR_WASH_WATER_NOTE_UR,
  CarWashCarTypeId,
  CarWashPackageId,
  computeCarWashTotal,
  getCarWashCarType,
  getCarWashPackage,
} from '../data/carWashPackages';
import { formatPKR } from '../data/services';
import { auth, extractFirestoreErrorMessage } from '../firebase';
import {
  ACCEPTED_JOB_IMAGE_TYPES,
  createServiceJobRequest,
  isSupportedJobImageFile,
  prepareJobPhotoForUpload,
} from '../services/jobsService';
import { LanguageMode, ServiceCategory, UserProfile } from '../types';
import {
  CUSTOM_BOOKING_AREA_MAX_LENGTH,
  HANDYMAN_ADDRESS_AREA_OPTIONS,
  MAX_JOB_REQUEST_PHOTOS,
  ServiceJobRequest,
  validateCustomBookingArea,
} from '../types/jobs';
import { computeServiceCommissionSplit } from '../utils/commission';
import {
  formatKarachiTime12h,
  getKarachiDateOffset,
  HANDYMAN_TIME_SLOTS,
  isTimeSlotPassedForDate,
  validateFullHouseStreetAddress,
} from '../utils/handymanAutoDetect';
import { formatPreferredTimeDisplay } from '../utils/i18n';
import { PendingHandymanJobDraft } from './HandymanFolderView';
import { PhotoLightboxModal } from './PhotoLightboxModal';
import { VerifiedBadge } from './VerifiedBadge';

interface CarWashPackageViewProps {
  category: ServiceCategory;
  language: LanguageMode;
  currentUser?: UserProfile | null;
  authReady?: boolean;
  onRequireLogin?: (draft?: PendingHandymanJobDraft) => void;
  restoredDraft?: PendingHandymanJobDraft | null;
  onClearRestoredDraft?: () => void;
  onBackToHome: () => void;
  onJobPosted?: (job: ServiceJobRequest) => void;
  onOpenBookings?: () => void;
}

type DateChoice = 'today' | 'tomorrow' | 'custom';

interface PhotoPreviewItem {
  id: string;
  file?: File;
  url: string;
  compressedDataUrl?: string;
  sizeKB?: number;
}

const TIME_SLOTS_EN = HANDYMAN_TIME_SLOTS.map((s) => s.labelEn);
const TIME_SLOTS_UR = HANDYMAN_TIME_SLOTS.map((s) => s.labelUr);
const CAR_WASH_DRAFT_KEY = 'lahoretask_carwash_package_draft_v1';

function isUrgentTimeSlotLabel(slot: string | undefined | null): boolean {
  if (!slot) return false;
  return slot === TIME_SLOTS_EN[0] || slot === TIME_SLOTS_UR[0];
}

function translateCarWashSlotLabel(slot: string, isUr: boolean): string {
  const idx = HANDYMAN_TIME_SLOTS.findIndex(
    (s) => s.labelEn === slot || s.labelUr === slot
  );
  if (idx >= 0) {
    return isUr ? TIME_SLOTS_UR[idx] : TIME_SLOTS_EN[idx];
  }
  return slot;
}

function getFirstValidNormalCarWashSlot(
  dateIso: string,
  isUr: boolean,
  nowMs: number = Date.now()
): string | null {
  const valid = HANDYMAN_TIME_SLOTS.find(
    (s) =>
      !s.isUrgent &&
      !isTimeSlotPassedForDate(
        dateIso,
        isUr ? s.labelUr : s.labelEn,
        'booking',
        nowMs
      )
  );
  if (!valid) return null;
  return isUr ? valid.labelUr : valid.labelEn;
}

interface StoredCarWashDraft {
  carTypeId: CarWashCarTypeId;
  packageId: CarWashPackageId;
  notes: string;
  customerName: string;
  area: string;
  customArea: string;
  houseStreet: string;
  dateChoice: DateChoice;
  customDate: string;
  timeSlot: string;
}

function readStoredCarWashDraft(): Partial<StoredCarWashDraft> | null {
  try {
    const raw = window.sessionStorage.getItem(CAR_WASH_DRAFT_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as Partial<StoredCarWashDraft>;
  } catch {
    return null;
  }
}

function writeStoredCarWashDraft(draft: StoredCarWashDraft): void {
  try {
    window.sessionStorage.setItem(CAR_WASH_DRAFT_KEY, JSON.stringify(draft));
  } catch {
    // ignore storage quota errors
  }
}

function clearStoredCarWashDraft(): void {
  try {
    window.sessionStorage.removeItem(CAR_WASH_DRAFT_KEY);
  } catch {
    // ignore
  }
}

function buildCombinedAddress(street: string, resolvedArea: string): string {
  const cleanStreet = street.trim();
  const cleanArea = resolvedArea.trim();
  if (!cleanStreet) return '';
  if (!cleanArea) return cleanStreet;
  const streetLower = cleanStreet.toLowerCase();
  const areaLower = cleanArea.toLowerCase();
  if (streetLower === areaLower || streetLower.endsWith(`, ${areaLower}`)) {
    return cleanStreet;
  }
  return `${cleanStreet}, ${cleanArea}`;
}

function getInlineAreaSuggestions(query: string): string[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const matches = HANDYMAN_ADDRESS_AREA_OPTIONS.filter(
    (opt) => opt !== 'Other' && opt.toLowerCase().includes(q)
  );
  const limited = matches.slice(0, 5);
  if (limited.length < 6 && !limited.includes('Other')) {
    limited.push('Other');
  }
  return limited;
}

function getInitialCustomerName(fullName?: string | null): string {
  return (fullName || '').trim().replace(/\s+/g, ' ').slice(0, 32);
}

export const CarWashPackageView: React.FC<CarWashPackageViewProps> = ({
  category,
  language,
  currentUser,
  onRequireLogin,
  restoredDraft,
  onClearRestoredDraft,
  onBackToHome,
  onJobPosted,
  onOpenBookings,
}) => {
  const isUr = language === 'ur';
  const storedDraft = useMemo(() => readStoredCarWashDraft(), []);

  const [pktNowMs, setPktNowMs] = useState<number>(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setPktNowMs(Date.now()), 30000);
    return () => window.clearInterval(id);
  }, []);

  const todayIsoPkt = getKarachiDateOffset(0, pktNowMs);
  const tomorrowIsoPkt = getKarachiDateOffset(1, pktNowMs);
  const firstTodaySlot = useMemo(
    () => getFirstValidNormalCarWashSlot(todayIsoPkt, isUr, pktNowMs),
    [todayIsoPkt, isUr, pktNowMs]
  );
  const allTodaySlotsPassed = !firstTodaySlot;

  const [carTypeId, setCarTypeId] = useState<CarWashCarTypeId>(() => {
    const saved = storedDraft?.carTypeId;
    if (saved && getCarWashCarType(saved)) return saved;
    return 'hatchback';
  });
  const [packageId, setPackageId] = useState<CarWashPackageId>(() => {
    const saved = storedDraft?.packageId;
    if (saved && getCarWashPackage(saved)) return saved;
    return 'carwash-foam';
  });
  const [notes, setNotes] = useState<string>(() => storedDraft?.notes || '');
  const [customerName, setCustomerName] = useState<string>(
    () => storedDraft?.customerName || getInitialCustomerName(currentUser?.fullName)
  );
  const [area, setArea] = useState<string>(() => storedDraft?.area || '');
  const [customArea, setCustomArea] = useState<string>(() => storedDraft?.customArea || '');
  const [areaSearchQuery, setAreaSearchQuery] = useState('');
  const [houseStreet, setHouseStreet] = useState<string>(() => storedDraft?.houseStreet || '');
  const [dateChoice, setDateChoice] = useState<DateChoice>(() => {
    if (storedDraft?.dateChoice === 'tomorrow' || storedDraft?.dateChoice === 'custom') {
      return storedDraft.dateChoice;
    }
    return allTodaySlotsPassed ? 'tomorrow' : 'today';
  });
  const [customDate, setCustomDate] = useState<string>(
    () => storedDraft?.customDate || getKarachiDateOffset(2, pktNowMs)
  );
  const [timeSlot, setTimeSlot] = useState<string>(() => {
    const initialDateIso =
      dateChoice === 'today'
        ? todayIsoPkt
        : dateChoice === 'tomorrow'
        ? tomorrowIsoPkt
        : customDate || getKarachiDateOffset(2, pktNowMs);
    if (storedDraft?.timeSlot) {
      const translated = translateCarWashSlotLabel(storedDraft.timeSlot, isUr);
      const validInList = (isUr ? TIME_SLOTS_UR : TIME_SLOTS_EN).includes(translated);
      const urgentInvalid =
        isUrgentTimeSlotLabel(translated) && initialDateIso !== todayIsoPkt;
      if (
        validInList &&
        !urgentInvalid &&
        !isTimeSlotPassedForDate(initialDateIso, translated, 'booking', pktNowMs)
      ) {
        return translated;
      }
    }
    return (
      getFirstValidNormalCarWashSlot(initialDateIso, isUr, pktNowMs) ||
      (isUr ? TIME_SLOTS_UR[1] : TIME_SLOTS_EN[1])
    );
  });

  const [photos, setPhotos] = useState<PhotoPreviewItem[]>([]);
  const [isPreparingPhotos, setIsPreparingPhotos] = useState(false);
  const [lightbox, setLightbox] = useState<{ url: string; caption?: string } | null>(null);

  const [showSummary, setShowSummary] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [submitSuccess, setSubmitSuccess] = useState('');
  const isSubmittingRef = useRef(false);
  const errorRef = useRef<HTMLParagraphElement | null>(null);

  // Sync customer name when user logs in
  useEffect(() => {
    if (!customerName.trim() && currentUser?.fullName) {
      setCustomerName(getInitialCustomerName(currentUser.fullName));
    }
  }, [currentUser?.fullName, customerName]);

  // Restore any login-returned draft
  useEffect(() => {
    if (!restoredDraft || restoredDraft.categoryId !== 'carwash') return;
    if (restoredDraft.customerName) setCustomerName(restoredDraft.customerName);
    if (restoredDraft.area) setArea(restoredDraft.area);
    if (restoredDraft.customArea) setCustomArea(restoredDraft.customArea);
    if (restoredDraft.houseStreet) setHouseStreet(restoredDraft.houseStreet);
    const nowMs = Date.now();
    const todayIso = getKarachiDateOffset(0, nowMs);
    const tomorrowIso = getKarachiDateOffset(1, nowMs);
    const nextDateChoice: DateChoice =
      restoredDraft.dateChoice === 'today' &&
      !getFirstValidNormalCarWashSlot(todayIso, isUr, nowMs)
        ? 'tomorrow'
        : restoredDraft.dateChoice || dateChoice;
    if (restoredDraft.dateChoice) setDateChoice(nextDateChoice);
    if (restoredDraft.customDate) setCustomDate(restoredDraft.customDate);
    if (restoredDraft.timeSlot) {
      const targetDateIso =
        nextDateChoice === 'today'
          ? todayIso
          : nextDateChoice === 'tomorrow'
          ? tomorrowIso
          : restoredDraft.customDate || customDate || getKarachiDateOffset(2, nowMs);
      const translated = translateCarWashSlotLabel(restoredDraft.timeSlot, isUr);
      const urgentInvalid =
        isUrgentTimeSlotLabel(translated) && targetDateIso !== todayIso;
      if (
        !urgentInvalid &&
        !isTimeSlotPassedForDate(targetDateIso, translated, 'booking', nowMs)
      ) {
        setTimeSlot(translated);
      } else {
        setTimeSlot(
          getFirstValidNormalCarWashSlot(targetDateIso, isUr, nowMs) ||
            (isUr ? TIME_SLOTS_UR[1] : TIME_SLOTS_EN[1])
        );
      }
    }
    if (restoredDraft.pendingConfirm) setShowSummary(true);
    onClearRestoredDraft?.();
  }, [restoredDraft, onClearRestoredDraft, isUr, dateChoice, customDate]);

  const activeDateIso =
    dateChoice === 'today'
      ? todayIsoPkt
      : dateChoice === 'tomorrow'
      ? tomorrowIsoPkt
      : customDate || getKarachiDateOffset(2, pktNowMs);

  // Keep valid slot selected when date/time/language changes without ever defaulting to Urgent
  useEffect(() => {
    const slotList = isUr ? TIME_SLOTS_UR : TIME_SLOTS_EN;
    const fallbackNormal =
      getFirstValidNormalCarWashSlot(activeDateIso, isUr, pktNowMs) || slotList[1];

    if (dateChoice === 'today' && allTodaySlotsPassed) {
      setDateChoice('tomorrow');
      const translated = translateCarWashSlotLabel(timeSlot, isUr);
      if (
        slotList.includes(translated) &&
        !isUrgentTimeSlotLabel(translated) &&
        !isTimeSlotPassedForDate(tomorrowIsoPkt, translated, 'booking', pktNowMs)
      ) {
        if (translated !== timeSlot) setTimeSlot(translated);
      } else {
        setTimeSlot(
          getFirstValidNormalCarWashSlot(tomorrowIsoPkt, isUr, pktNowMs) || slotList[1]
        );
      }
      return;
    }

    if (!slotList.includes(timeSlot)) {
      const translated = translateCarWashSlotLabel(timeSlot, isUr);
      if (
        slotList.includes(translated) &&
        !(isUrgentTimeSlotLabel(translated) && activeDateIso !== todayIsoPkt) &&
        !isTimeSlotPassedForDate(activeDateIso, translated, 'booking', pktNowMs)
      ) {
        setTimeSlot(translated);
        return;
      }
      setTimeSlot(fallbackNormal);
      return;
    }

    if (
      (isUrgentTimeSlotLabel(timeSlot) && activeDateIso !== todayIsoPkt) ||
      isTimeSlotPassedForDate(activeDateIso, timeSlot, 'booking', pktNowMs)
    ) {
      setTimeSlot(fallbackNormal);
    }
  }, [activeDateIso, allTodaySlotsPassed, dateChoice, isUr, pktNowMs, timeSlot, todayIsoPkt, tomorrowIsoPkt]);

  // Persist draft in sessionStorage so login redirect keeps selections
  useEffect(() => {
    writeStoredCarWashDraft({
      carTypeId,
      packageId,
      notes,
      customerName,
      area,
      customArea,
      houseStreet,
      dateChoice,
      customDate,
      timeSlot,
    });
  }, [carTypeId, packageId, notes, customerName, area, customArea, houseStreet, dateChoice, customDate, timeSlot]);

  // Clean up object URLs
  useEffect(() => {
    return () => {
      photos.forEach((p) => {
        if (p.url.startsWith('blob:')) {
          try {
            URL.revokeObjectURL(p.url);
          } catch {
            // ignore
          }
        }
      });
    };
  }, [photos]);

  const selectedPackage = getCarWashPackage(packageId) || CAR_WASH_PACKAGES[0];
  const selectedCarType = getCarWashCarType(carTypeId) || CAR_WASH_CAR_TYPES[0];
  const pricing = computeCarWashTotal(selectedPackage.id, selectedCarType.id);
  const split = computeServiceCommissionSplit(pricing.totalPrice);
  const pktClockLabel = formatKarachiTime12h(pktNowMs);

  const resolvedArea = area === 'Other' ? customArea.trim() : area.trim();
  const combinedAddress = buildCombinedAddress(houseStreet, resolvedArea);

  const waterNote = isUr ? CAR_WASH_WATER_NOTE_UR : CAR_WASH_WATER_NOTE_EN;

  const bookBtnLabel = isUr
    ? `Gari Dhulai Book Karein – Rs. ${pricing.totalPrice.toLocaleString('en-PK')}`
    : `Book Car Wash – Rs. ${pricing.totalPrice.toLocaleString('en-PK')}`;

  const showError = (msg: string) => {
    setSubmitError(msg);
    window.setTimeout(() => {
      errorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 30);
  };

  const handleAddPhotos = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;
    setSubmitError('');
    const remaining = MAX_JOB_REQUEST_PHOTOS - photos.length;
    if (remaining <= 0) {
      e.target.value = '';
      return;
    }
    const chosen = Array.from(fileList).slice(0, remaining);
    e.target.value = '';
    setIsPreparingPhotos(true);
    try {
      const added: PhotoPreviewItem[] = [];
      for (const file of chosen) {
        if (!isSupportedJobImageFile(file)) {
          showError(
            isUr
              ? 'Sirf JPG, PNG ya WebP tasveer lagayein.'
              : 'Please upload only JPG, PNG, or WebP images.'
          );
          continue;
        }
        const prepared = await prepareJobPhotoForUpload(file, photos.length + added.length);
        const id = `cw-photo-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
        added.push({
          id,
          file: prepared.file,
          url: prepared.previewUrl,
          sizeKB: prepared.sizeKB,
        });
      }
      if (added.length > 0) {
        setPhotos((prev) => [...prev, ...added].slice(0, MAX_JOB_REQUEST_PHOTOS));
      }
    } catch {
      showError(
        isUr
          ? 'Photo tayyar nahi ho saki. Doosri photo koshish karein.'
          : 'Could not prepare the photo. Please try another image.'
      );
    } finally {
      setIsPreparingPhotos(false);
    }
  };

  const handleRemovePhoto = (id: string) => {
    setPhotos((prev) => {
      const target = prev.find((p) => p.id === id);
      if (target && target.url.startsWith('blob:')) {
        try {
          URL.revokeObjectURL(target.url);
        } catch {
          // ignore
        }
      }
      return prev.filter((p) => p.id !== id);
    });
  };

  const validateForm = (): boolean => {
    const trimmedName = customerName.trim().replace(/\s+/g, ' ');
    if (trimmedName.length < 2) {
      showError(
        isUr ? 'Barah-e-karam apna naam likhein.' : 'Please enter your name.'
      );
      return false;
    }
    if (!area.trim()) {
      showError(
        isUr
          ? 'Barah-e-karam apna Area / Society chunein.'
          : 'Please select your Area / Society.'
      );
      return false;
    }
    if (area === 'Other') {
      const customCheck = validateCustomBookingArea(customArea);
      if (!customCheck.valid) {
        showError(
          (isUr ? customCheck.errorUr : customCheck.errorEn) ||
            (isUr ? 'Sahih area naam likhein.' : 'Please enter a valid area name.')
        );
        return false;
      }
    }
    const addrCheck = validateFullHouseStreetAddress(houseStreet, resolvedArea, isUr);
    if (!addrCheck.valid) {
      showError(
        addrCheck.error ||
          (isUr
            ? 'Poora ghar number, gali aur block likhein.'
            : 'Please enter your full house number, street, and block.')
      );
      return false;
    }
    if (combinedAddress.length > 200) {
      showError(
        isUr
          ? `Pata bohat lamba hai (${combinedAddress.length}/200). 200 harf ya kam likhein.`
          : `Address is too long (${combinedAddress.length}/200). Please shorten it.`
      );
      return false;
    }
    const nowMs = Date.now();
    const resolvedIsoDate =
      dateChoice === 'today'
        ? getKarachiDateOffset(0, nowMs)
        : dateChoice === 'tomorrow'
        ? getKarachiDateOffset(1, nowMs)
        : customDate || getKarachiDateOffset(2, nowMs);

    if (isUrgentTimeSlotLabel(timeSlot) && resolvedIsoDate !== getKarachiDateOffset(0, nowMs)) {
      const fallbackNormal =
        getFirstValidNormalCarWashSlot(resolvedIsoDate, isUr, nowMs) ||
        (isUr ? TIME_SLOTS_UR[1] : TIME_SLOTS_EN[1]);
      setTimeSlot(fallbackNormal);
      showError(
        isUr
          ? 'Fori (2 ghantay) waqt sirf Aaj ke liye hai. Barah-e-karam waqt chunein.'
          : 'Urgent (Within 2 Hours) is only available for Today. Please choose a time slot.'
      );
      return false;
    }

    if (isTimeSlotPassedForDate(resolvedIsoDate, timeSlot, 'booking', nowMs)) {
      const nextSameDay = getFirstValidNormalCarWashSlot(resolvedIsoDate, isUr, nowMs);
      if (nextSameDay) {
        setTimeSlot(nextSameDay);
      } else {
        setDateChoice('tomorrow');
        const nextTomorrow = getFirstValidNormalCarWashSlot(
          getKarachiDateOffset(1, nowMs),
          isUr,
          nowMs
        );
        if (nextTomorrow) setTimeSlot(nextTomorrow);
      }
      showError(
        isUr
          ? `Ye waqt guzar chuka hai (${formatKarachiTime12h(nowMs)}). Agla time ya kal chunein.`
          : `This time slot has passed (${formatKarachiTime12h(nowMs)}). Please choose a later time or tomorrow.`
      );
      return false;
    }
    return true;
  };

  const handleSubmit = async () => {
    if (isSubmittingRef.current) return;
    setSubmitError('');
    setSubmitSuccess('');

    if (!validateForm()) return;

    const payloadFields = buildCarWashJobPayloadFields({
      packageId: selectedPackage.id,
      carTypeId: selectedCarType.id,
      customerNotes: notes,
    });

    if (!currentUser) {
      writeStoredCarWashDraft({
        carTypeId,
        packageId,
        notes,
        customerName: customerName.trim(),
        area,
        customArea: area === 'Other' ? resolvedArea : '',
        houseStreet,
        dateChoice,
        customDate,
        timeSlot,
      });
      onRequireLogin?.({
        categoryId: 'carwash',
        customerName: customerName.trim(),
        problemText: payloadFields.issueTitle,
        area,
        customArea: area === 'Other' ? resolvedArea : '',
        houseStreet,
        dateChoice,
        customDate,
        timeSlot,
        pendingConfirm: true,
      });
      return;
    }

    if (!showSummary) {
      setShowSummary(true);
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    if (typeof auth.authStateReady === 'function') {
      await auth.authStateReady();
    }
    if (!auth.currentUser?.uid || auth.currentUser.uid !== currentUser.id) {
      showError(
        isUr
          ? 'Login session tayyar nahi hua. Dobara login karein.'
          : 'Your sign-in session is not ready. Please sign in again.'
      );
      onRequireLogin?.({
        categoryId: 'carwash',
        customerName: customerName.trim(),
        problemText: payloadFields.issueTitle,
        area,
        customArea: area === 'Other' ? resolvedArea : '',
        houseStreet,
        dateChoice,
        customDate,
        timeSlot,
        pendingConfirm: true,
      });
      return;
    }

    const nowMs = Date.now();
    const resolvedIsoDate =
      dateChoice === 'today'
        ? getKarachiDateOffset(0, nowMs)
        : dateChoice === 'tomorrow'
        ? getKarachiDateOffset(1, nowMs)
        : customDate || getKarachiDateOffset(2, nowMs);

    const resolvedDate =
      dateChoice === 'today'
        ? isUr
          ? `Aaj (${resolvedIsoDate})`
          : `Today (${resolvedIsoDate})`
        : dateChoice === 'tomorrow'
        ? isUr
          ? `Kal (${resolvedIsoDate})`
          : `Tomorrow (${resolvedIsoDate})`
        : resolvedIsoDate;

    isSubmittingRef.current = true;
    setIsSubmitting(true);
    try {
      const created = await createServiceJobRequest({
        customerUid: auth.currentUser.uid,
        customerFullName: customerName.trim().replace(/\s+/g, ' '),
        customerPhone: currentUser.phone,
        categoryId: 'carwash',
        subCategoryId: payloadFields.subCategoryId,
        subCategoryTitle: payloadFields.subCategoryTitle,
        issueTitle: payloadFields.issueTitle,
        issueDescription: payloadFields.issueDescription,
        lahoreArea: resolvedArea,
        fullAddress: combinedAddress,
        preferredDate: resolvedDate,
        preferredTime: timeSlot,
        photoFiles: photos.map((p) => p.file || null),
        precompressedPhotos: photos.map((p) => p.compressedDataUrl || null),
        localPhotoPreviews: photos.map((p) => p.url),
        autoDetectedCategory: false,
      });

      onJobPosted?.(created);
      clearStoredCarWashDraft();
      setNotes('');
      setPhotos([]);
      setShowSummary(false);
      setSubmitSuccess(
        isUr
          ? `Aap ki Car Wash booking (${created.referenceCode}) save ho gayi! ${selectedPackage.nameUr} (${selectedCarType.labelUr}) · ${formatPKR(pricing.totalPrice)}. Partner jald isay accept karega.`
          : `Your Car Wash booking (${created.referenceCode}) is placed! ${selectedPackage.nameEn} (${selectedCarType.labelEn}) · ${formatPKR(pricing.totalPrice)}. A nearby verified partner will accept it shortly.`
      );
    } catch (err) {
      const msg = extractFirestoreErrorMessage(err);
      showError(
        msg ||
          (isUr
            ? 'Booking save nahi ho saki. Dobara koshish karein.'
            : 'Unable to save booking. Please try again.')
      );
    } finally {
      isSubmittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  if (showSummary && currentUser) {
    const dateLabel =
      dateChoice === 'today'
        ? isUr
          ? `Aaj (${todayIsoPkt})`
          : `Today (${todayIsoPkt})`
        : dateChoice === 'tomorrow'
        ? isUr
          ? `Kal (${tomorrowIsoPkt})`
          : `Tomorrow (${tomorrowIsoPkt})`
        : customDate;

    return (
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-5 sm:py-8 space-y-5">
        <button
          type="button"
          onClick={() => setShowSummary(false)}
          className="inline-flex items-center gap-2 min-h-[44px] text-sm font-semibold text-slate-300 hover:text-[#D4AF37] cursor-pointer transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>{isUr ? 'Tabdeeli Karein' : 'Edit Details'}</span>
        </button>

        <section className="rounded-3xl bg-gradient-to-br from-[#171308] via-[#0B0D13] to-[#0B0D13] border-2 border-[#D4AF37]/55 p-5 sm:p-7 space-y-5 shadow-[0_18px_48px_rgba(0,0,0,0.55)]">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-[#D4AF37]">
                {isUr ? 'Tasdeeq Karein' : 'Confirm Booking'}
              </p>
              <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-white mt-1">
                {isUr ? `${selectedPackage.nameUr} · ${selectedCarType.labelUr}` : `${selectedPackage.nameEn} · ${selectedCarType.labelEn}`}
              </h1>
            </div>
            <VerifiedBadge language={language} />
          </div>

          <div className="rounded-2xl bg-[#131620] border border-[#D4AF37]/30 p-4 space-y-2.5 text-sm">
            <div className="flex items-center justify-between gap-3">
              <span className="text-slate-300">{isUr ? 'Gari Ki Qisam' : 'Car Type'}</span>
              <span className="font-bold text-white">
                {isUr ? selectedCarType.labelUr : selectedCarType.labelEn}
              </span>
            </div>
            <div className="flex items-center justify-between gap-3">
              <span className="text-slate-300">{isUr ? 'Package' : 'Package'}</span>
              <span className="font-bold text-white">
                {isUr ? selectedPackage.nameUr : selectedPackage.nameEn} ({formatPKR(pricing.basePrice)})
              </span>
            </div>
            {pricing.surcharge > 0 && (
              <div className="flex items-center justify-between gap-3">
                <span className="text-slate-300">{isUr ? 'SUV / Van izafi' : 'SUV / Van extra'}</span>
                <span className="font-bold text-[#F4E4B0] tabular-nums">
                  +{formatPKR(pricing.surcharge)}
                </span>
              </div>
            )}
            <div className="pt-2.5 border-t border-white/10 flex items-center justify-between gap-3">
              <span className="font-bold text-white">{isUr ? 'Kul Fixed Rate' : 'Total Fixed Price'}</span>
              <span className="text-xl font-extrabold text-[#F4E4B0] tabular-nums">
                {formatPKR(pricing.totalPrice)}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2.5 pt-1">
              <div className="rounded-xl bg-[#0B0D13] border border-[#D4AF37]/35 p-3">
                <p className="text-[11px] font-bold text-[#D4AF37]">
                  {isUr ? '20% Advance (Online)' : '20% Advance (Online)'}
                </p>
                <p className="text-base font-extrabold text-white tabular-nums mt-0.5">
                  {formatPKR(split.platformFee)}
                </p>
              </div>
              <div className="rounded-xl bg-[#0B0D13] border border-emerald-500/35 p-3">
                <p className="text-[11px] font-bold text-emerald-300">
                  {isUr ? '80% Kaam Ke Baad Cash' : '80% Cash After Work'}
                </p>
                <p className="text-base font-extrabold text-white tabular-nums mt-0.5">
                  {formatPKR(split.partnerPayout)}
                </p>
              </div>
            </div>
          </div>

          <div className="rounded-2xl bg-[#131620]/80 border border-white/10 p-4 space-y-2 text-xs sm:text-sm text-slate-200">
            <p>
              <strong className="text-[#F4E4B0]">{isUr ? 'Naam:' : 'Name:'}</strong> {customerName.trim()}
            </p>
            <p>
              <strong className="text-[#F4E4B0]">{isUr ? 'Waqt:' : 'Schedule:'}</strong> {dateLabel} ·{' '}
              {formatPreferredTimeDisplay(timeSlot, language)}
            </p>
            <p>
              <strong className="text-[#F4E4B0]">{isUr ? 'Pata:' : 'Address:'}</strong> {combinedAddress}
            </p>
            {notes.trim() && (
              <p>
                <strong className="text-[#F4E4B0]">{isUr ? 'Note:' : 'Notes:'}</strong> {notes.trim()}
              </p>
            )}
            <p className="text-xs text-slate-300 pt-1 flex items-center gap-1.5">
              <Info className="w-3.5 h-3.5 text-[#D4AF37] shrink-0" />
              <span>{waterNote}</span>
            </p>
          </div>

          {submitError && (
            <p
              ref={errorRef}
              role="alert"
              className="rounded-xl bg-red-950/75 border border-red-500/65 px-4 py-3 text-xs sm:text-sm font-semibold text-red-100"
            >
              {submitError}
            </p>
          )}

          <button
            type="button"
            disabled={isSubmitting}
            onClick={() => void handleSubmit()}
            className="w-full min-h-[56px] px-6 py-3.5 rounded-2xl bg-[#D4AF37] hover:bg-[#E5C76B] active:scale-[0.99] text-[#09090B] text-base font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer transition-all disabled:opacity-55"
          >
            {isSubmitting ? <Loader2 className="w-5 h-5 animate-spin" /> : <Check className="w-5 h-5" />}
            <span>
              {isSubmitting
                ? isUr
                  ? 'Booking save ho rahi hai...'
                  : 'Saving booking...'
                : bookBtnLabel}
            </span>
          </button>
        </section>
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-5 sm:py-8 space-y-5">
      <button
        type="button"
        onClick={onBackToHome}
        className="inline-flex items-center gap-2 min-h-[44px] text-sm font-semibold text-slate-300 hover:text-[#D4AF37] cursor-pointer transition-colors"
      >
        <ArrowLeft className="w-4 h-4" />
        <span>{isUr ? 'Home Par Wapis Jayein' : 'Back to Home'}</span>
      </button>

      <section className="rounded-3xl bg-gradient-to-br from-[#171308] via-[#0B0D13] to-[#0B0D13] border-2 border-[#D4AF37]/55 p-5 sm:p-8 shadow-[0_18px_48px_rgba(0,0,0,0.55),0_0_32px_rgba(212,175,55,0.12)] space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-xs font-bold tracking-wider uppercase text-[#D4AF37] mb-1">
              {category.index}. {isUr ? category.romanTitle : category.name}
            </p>
            <h1 className="font-display text-2xl sm:text-4xl font-extrabold text-white leading-tight [text-wrap:balance]">
              {isUr ? 'Fixed Rate Car Wash Book Karein' : 'Book Fixed-Price Mobile Car Wash'}
            </h1>
            <p className="text-xs sm:text-sm text-slate-300 mt-1">
              {isUr
                ? 'Gari ki qisam aur package chunein — rate foran tay hai.'
                : 'Choose your car type and wash package — fixed price shown upfront.'}
            </p>
          </div>
          <VerifiedBadge language={language} />
        </div>

        {/* 1. Car Type Selector */}
        <div className="space-y-2.5">
          <label className="flex items-center gap-1.5 text-xs sm:text-sm font-bold text-[#F4E4B0]">
            <Car className="w-4 h-4 text-[#D4AF37]" />
            <span>{isUr ? '1. Gari Ki Qisam Chunein' : '1. Select Car Type'}</span>
          </label>
          <div className="grid grid-cols-3 gap-2.5 sm:gap-3">
            {CAR_WASH_CAR_TYPES.map((ct) => {
              const active = carTypeId === ct.id;
              return (
                <button
                  key={ct.id}
                  type="button"
                  onClick={() => {
                    setSubmitError('');
                    setCarTypeId(ct.id);
                  }}
                  className={`min-h-[64px] px-3 py-3 rounded-2xl border text-center flex flex-col items-center justify-center gap-1 cursor-pointer transition-all ${
                    active
                      ? 'bg-[#D4AF37] text-[#09090B] border-[#D4AF37] shadow-[0_6px_18px_rgba(212,175,55,0.3)]'
                      : 'bg-[#131620] text-white border-[#D4AF37]/30 hover:border-[#D4AF37]/70'
                  }`}
                >
                  <span className="text-xs sm:text-sm font-extrabold leading-tight">
                    {isUr ? ct.labelUr : ct.labelEn}
                  </span>
                  {ct.surcharge > 0 ? (
                    <span
                      className={`text-[10px] sm:text-[11px] font-bold tabular-nums ${
                        active ? 'text-[#09090B]/85' : 'text-[#F4E4B0]'
                      }`}
                    >
                      +{formatPKR(ct.surcharge)}
                    </span>
                  ) : (
                    <span
                      className={`text-[10px] sm:text-[11px] font-semibold ${
                        active ? 'text-[#09090B]/70' : 'text-slate-400'
                      }`}
                    >
                      {isUr ? 'Standard rate' : 'Standard rate'}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* 2. Package Selector */}
        <div className="space-y-2.5">
          <label className="flex items-center gap-1.5 text-xs sm:text-sm font-bold text-[#F4E4B0]">
            <Droplets className="w-4 h-4 text-[#D4AF37]" />
            <span>{isUr ? '2. Package Chunein' : '2. Select Wash Package'}</span>
          </label>
          <div className="grid grid-cols-1 gap-3">
            {CAR_WASH_PACKAGES.map((pkg) => {
              const active = packageId === pkg.id;
              const pkgPricing = computeCarWashTotal(pkg.id, carTypeId);
              return (
                <button
                  key={pkg.id}
                  type="button"
                  onClick={() => {
                    setSubmitError('');
                    setPackageId(pkg.id);
                  }}
                  className={`w-full text-left rounded-2xl border p-4 flex items-center justify-between gap-3 cursor-pointer transition-all ${
                    active
                      ? 'bg-[#D4AF37]/15 border-2 border-[#D4AF37] shadow-[0_6px_22px_rgba(212,175,55,0.16)]'
                      : 'bg-[#131620] border-[#D4AF37]/25 hover:border-[#D4AF37]/60'
                  }`}
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center gap-2">
                      <span
                        className={`w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 ${
                          active
                            ? 'bg-[#D4AF37] border-[#D4AF37] text-[#09090B]'
                            : 'border-slate-500'
                        }`}
                      >
                        {active && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                      </span>
                      <span className="font-display text-base sm:text-lg font-extrabold text-white">
                        {isUr ? pkg.nameUr : pkg.nameEn}
                      </span>
                    </div>
                    <p className="text-xs sm:text-sm text-slate-300 pl-7">
                      {isUr ? pkg.includesUr : pkg.includesEn}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-lg sm:text-xl font-extrabold text-[#F4E4B0] tabular-nums">
                      {formatPKR(pkgPricing.totalPrice)}
                    </p>
                    {pkgPricing.surcharge > 0 && (
                      <p className="text-[10px] sm:text-[11px] font-semibold text-slate-300 tabular-nums">
                        {formatPKR(pkg.basePrice)} + {formatPKR(CAR_WASH_SUV_SURCHARGE)}
                      </p>
                    )}
                  </div>
                </button>
              );
            })}
          </div>

          {/* 3. Small note under packages */}
          <p className="text-xs sm:text-sm text-slate-300 flex items-center gap-2 rounded-xl bg-[#131620]/70 border border-white/10 px-3.5 py-2.5">
            <Info className="w-4 h-4 text-[#D4AF37] shrink-0" />
            <span>{waterNote}</span>
          </p>
        </div>

        {/* 4. Optional notes & optional photo (NO required problem description) */}
        <div className="rounded-2xl bg-[#131620] border border-[#D4AF37]/30 p-4 space-y-3">
          <label
            htmlFor="carwash-notes"
            className="block text-xs sm:text-sm font-bold text-[#F4E4B0]"
          >
            {isUr ? 'Koi Khaas Note (Ikhtiyari)' : 'Notes (Optional)'}
          </label>
          <textarea
            id="carwash-notes"
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder={
              isUr
                ? 'Maslan: gari ka model, rang, ya parking ki maloomat...'
                : 'e.g. car model, color, or gate/parking instructions...'
            }
            className="w-full rounded-xl bg-[#0B0D13] border border-white/15 px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-[#D4AF37] resize-none"
          />

          {photos.length > 0 && (
            <div className="flex items-center gap-2.5 flex-wrap">
              {photos.map((photo, idx) => (
                <div
                  key={photo.id}
                  className="relative w-20 h-20 rounded-xl overflow-hidden border border-[#D4AF37]/45 shrink-0"
                >
                  <button
                    type="button"
                    onClick={() =>
                      setLightbox({
                        url: photo.url,
                        caption: isUr
                          ? `Photo ${idx + 1} / ${photos.length}`
                          : `Photo ${idx + 1} of ${photos.length}`,
                      })
                    }
                    className="w-full h-full block cursor-pointer"
                  >
                    <img
                      src={photo.url}
                      alt={`Car ${idx + 1}`}
                      className="w-full h-full object-cover"
                    />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRemovePhoto(photo.id)}
                    aria-label={isUr ? 'Photo hatayein' : 'Remove photo'}
                    className="absolute top-1 right-1 w-6 h-6 rounded-full bg-black/80 text-white hover:bg-red-600 flex items-center justify-center cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}

          <div>
            <label
              htmlFor="carwash-photo-upload"
              className={`inline-flex min-h-[42px] px-4 py-2 rounded-xl bg-[#0B0D13] border border-[#D4AF37]/45 hover:border-[#D4AF37] text-[#F4E4B0] text-xs sm:text-sm font-bold items-center gap-2 transition-colors ${
                photos.length >= MAX_JOB_REQUEST_PHOTOS || isPreparingPhotos
                  ? 'opacity-45 cursor-not-allowed'
                  : 'cursor-pointer'
              }`}
            >
              {isPreparingPhotos ? (
                <Loader2 className="w-4 h-4 text-[#D4AF37] animate-spin" />
              ) : (
                <Camera className="w-4 h-4 text-[#D4AF37]" />
              )}
              <span>
                {isUr ? 'Gari Ki Photo (Ikhtiyari)' : 'Add Car Photo (Optional)'}
              </span>
              <span className="text-[11px] text-slate-400 tabular-nums">
                ({photos.length}/{MAX_JOB_REQUEST_PHOTOS})
              </span>
              <input
                id="carwash-photo-upload"
                type="file"
                accept={ACCEPTED_JOB_IMAGE_TYPES}
                multiple
                disabled={photos.length >= MAX_JOB_REQUEST_PHOTOS || isPreparingPhotos}
                onChange={(ev) => void handleAddPhotos(ev)}
                className="sr-only"
              />
            </label>
          </div>
        </div>

        {/* 5. Date / Time */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <div className="md:col-span-7">
            <label className="flex items-center gap-1.5 text-xs font-bold text-[#F4E4B0] mb-1.5">
              <Calendar className="w-3.5 h-3.5 text-[#D4AF37]" />
              <span>{isUr ? 'Kab Aana Hai?' : 'When?'}</span>
            </label>
            <div className="grid grid-cols-3 gap-2">
              {[
                {
                  id: 'today' as const,
                  en: allTodaySlotsPassed ? 'Today (Passed)' : 'Today',
                  ur: allTodaySlotsPassed ? 'Aaj (Guzar gaya)' : 'Aaj',
                  disabled: allTodaySlotsPassed,
                },
                { id: 'tomorrow' as const, en: 'Tomorrow', ur: 'Kal', disabled: false },
                { id: 'custom' as const, en: 'Choose Date', ur: 'Tareekh Chunein', disabled: false },
              ].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  disabled={opt.disabled}
                  onClick={() => {
                    setSubmitError('');
                    setDateChoice(opt.id);
                  }}
                  className={`min-h-[46px] px-2 rounded-xl text-[11px] sm:text-xs font-bold transition-colors border ${
                    opt.disabled
                      ? 'bg-[#131620]/50 text-slate-500 border-white/10 cursor-not-allowed line-through'
                      : dateChoice === opt.id
                      ? 'bg-[#D4AF37] text-[#09090B] border-[#D4AF37] cursor-pointer'
                      : 'bg-[#131620] text-slate-200 border-white/15 hover:border-[#D4AF37]/50 cursor-pointer'
                  }`}
                >
                  {isUr ? opt.ur : opt.en}
                </button>
              ))}
            </div>
            {dateChoice === 'custom' && (
              <input
                type="date"
                min={allTodaySlotsPassed ? tomorrowIsoPkt : todayIsoPkt}
                value={customDate}
                onChange={(e) => setCustomDate(e.target.value)}
                className="mt-2 w-full min-h-[42px] px-3 rounded-xl bg-[#131620] border border-[#D4AF37]/30 text-sm text-white"
              />
            )}
          </div>

          <div className="md:col-span-5">
            <label className="flex items-center gap-1.5 text-xs font-bold text-[#F4E4B0] mb-1.5">
              <Clock className="w-3.5 h-3.5 text-[#D4AF37]" />
              <span>{isUr ? 'Waqt' : 'Time'}</span>
            </label>
            <select
              value={timeSlot}
              onChange={(e) => {
                setSubmitError('');
                setTimeSlot(e.target.value);
              }}
              className="w-full min-h-[46px] px-3 rounded-xl bg-[#131620] border border-[#D4AF37]/30 text-xs sm:text-sm font-semibold text-white focus:outline-none focus:border-[#D4AF37]"
            >
              {(isUr ? TIME_SLOTS_UR : TIME_SLOTS_EN)
                .filter((slot) => {
                  const isUrgentOption = slot === TIME_SLOTS_EN[0] || slot === TIME_SLOTS_UR[0];
                  if (isUrgentOption && activeDateIso !== todayIsoPkt) return false;
                  return true;
                })
                .map((slot) => {
                  const isPassed = isTimeSlotPassedForDate(activeDateIso, slot, 'booking', pktNowMs);
                  return (
                    <option key={slot} value={slot} disabled={isPassed}>
                      {isPassed ? `${slot} (${isUr ? 'Guzar chuka' : 'Passed'})` : slot}
                    </option>
                  );
                })}
            </select>
            <p className="mt-1 text-[11px] text-slate-400 tabular-nums">
              {isUr ? `Pakistan Waqt: ${pktClockLabel}` : `Pakistan Time: ${pktClockLabel}`}
            </p>
          </div>
        </div>

        {/* Name */}
        <div className="rounded-xl bg-[#131620]/70 border border-[#D4AF37]/30 p-3.5 sm:p-4">
          <label
            htmlFor="carwash-customer-name"
            className="block text-xs sm:text-sm font-bold text-[#F4E4B0] mb-1.5"
          >
            {isUr ? 'Aap Ka Naam *' : 'Your Name *'}
          </label>
          <input
            id="carwash-customer-name"
            type="text"
            value={customerName}
            maxLength={32}
            onChange={(e) => {
              setSubmitError('');
              setCustomerName(e.target.value);
            }}
            placeholder={isUr ? 'Maslan: Ali Ahmed' : 'e.g. Ali Ahmed'}
            required
            className="w-full min-h-[46px] px-3.5 rounded-xl bg-[#131620] border border-[#D4AF37]/30 text-sm font-medium text-white placeholder:text-slate-500 focus:outline-none focus:border-[#D4AF37]"
          />
        </div>

        {/* Full Address */}
        <div className="rounded-xl bg-[#131620]/70 border border-[#D4AF37]/30 p-3.5 sm:p-4 space-y-3">
          <div className="flex items-center gap-1.5 text-xs sm:text-sm font-bold text-[#F4E4B0]">
            <MapPin className="w-4 h-4 text-[#D4AF37] shrink-0" />
            <span>{isUr ? 'Poora Pata *' : 'Full Address *'}</span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
            <div className="md:col-span-7">
              <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                {isUr
                  ? 'Ghar Number / Gali / Block / Nishani *'
                  : 'House / Street / Block / Landmark *'}
              </label>
              <input
                type="text"
                value={houseStreet}
                onChange={(e) => {
                  setSubmitError('');
                  setHouseStreet(e.target.value);
                }}
                placeholder={
                  isUr
                    ? 'Ghar #, Gali / Street, Block, Qareebi nishani'
                    : 'House #, Street, Block, Nearby landmark'
                }
                required
                className="w-full min-h-[46px] px-3.5 rounded-xl bg-[#131620] border border-[#D4AF37]/30 text-sm font-medium text-white placeholder:text-slate-500 focus:outline-none focus:border-[#D4AF37]"
              />
            </div>
            <div className="md:col-span-5">
              <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                {isUr ? 'Ilaqa / Society *' : 'Area / Society *'}
              </label>
              <div className="relative mb-1.5">
                <Search className="w-3.5 h-3.5 text-slate-400 pointer-events-none absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={areaSearchQuery}
                  onChange={(e) => setAreaSearchQuery(e.target.value)}
                  placeholder={
                    isUr ? 'Area search karein (maslan: Ichhra)...' : 'Search area (e.g. Ichhra)...'
                  }
                  autoComplete="off"
                  className="w-full min-h-[38px] pl-8 pr-8 rounded-xl bg-[#0B0D13] border border-[#D4AF37]/25 text-xs font-medium text-white placeholder:text-slate-500 focus:outline-none focus:border-[#D4AF37]"
                />
                {areaSearchQuery && (
                  <button
                    type="button"
                    onClick={() => setAreaSearchQuery('')}
                    aria-label="Clear area search"
                    className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-white cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
              {(() => {
                const suggestions = getInlineAreaSuggestions(areaSearchQuery);
                if (suggestions.length === 0) return null;
                return (
                  <div className="mb-1.5 rounded-xl bg-[#131620] border border-[#D4AF37]/45 overflow-hidden shadow-lg">
                    {suggestions.map((opt) => (
                      <button
                        key={opt}
                        type="button"
                        onClick={() => {
                          setSubmitError('');
                          setArea(opt);
                          if (opt !== 'Other') setCustomArea('');
                          setAreaSearchQuery('');
                        }}
                        className={`w-full px-3.5 py-2.5 text-left text-xs font-semibold flex items-center justify-between gap-2 border-b border-white/10 last:border-b-0 cursor-pointer ${
                          area === opt
                            ? 'bg-[#D4AF37]/20 text-[#F4E4B0]'
                            : 'text-white hover:bg-[#D4AF37]/15'
                        }`}
                      >
                        <span>
                          {opt === 'Other'
                            ? isUr
                              ? 'Other (apna area khud likhein)'
                              : 'Other (enter your area)'
                            : opt}
                        </span>
                        {area === opt && <CheckCircle2 className="w-3.5 h-3.5 text-[#D4AF37]" />}
                      </button>
                    ))}
                  </div>
                );
              })()}
              <select
                value={area}
                onChange={(e) => {
                  const nextVal = e.target.value;
                  setSubmitError('');
                  setArea(nextVal);
                  if (nextVal !== 'Other') setCustomArea('');
                }}
                required
                className="w-full min-h-[46px] px-3.5 rounded-xl bg-[#131620] border border-[#D4AF37]/30 text-sm font-semibold text-white focus:outline-none focus:border-[#D4AF37]"
              >
                <option value="">{isUr ? 'Area / Society Chunein' : 'Select Area / Society'}</option>
                {HANDYMAN_ADDRESS_AREA_OPTIONS.filter((opt) => {
                  const q = areaSearchQuery.trim().toLowerCase();
                  if (opt === 'Other' || opt === area || !q) return true;
                  return opt.toLowerCase().includes(q);
                }).map((opt) => (
                  <option key={opt} value={opt}>
                    {opt}
                  </option>
                ))}
              </select>
            </div>
          </div>
          {area === 'Other' && (
            <div>
              <label
                htmlFor="carwash-custom-area"
                className="block text-xs font-bold text-[#F4E4B0] mb-1.5"
              >
                {isUr ? 'Apna Area Likhein *' : 'Enter Your Area *'}
              </label>
              <input
                id="carwash-custom-area"
                type="text"
                value={customArea}
                maxLength={CUSTOM_BOOKING_AREA_MAX_LENGTH}
                onChange={(e) => {
                  setSubmitError('');
                  setCustomArea(e.target.value);
                }}
                placeholder={isUr ? 'Maslan: Mughalpura, Baghbanpura' : 'e.g. Mughalpura, Baghbanpura'}
                required
                className="w-full min-h-[46px] px-3.5 rounded-xl bg-[#131620] border border-[#D4AF37]/40 text-sm font-medium text-white placeholder:text-slate-500 focus:outline-none focus:border-[#D4AF37]"
              />
            </div>
          )}
        </div>

        {/* Live 20% Advance / 80% Cash After Work Breakdown */}
        <div className="rounded-2xl bg-[#131620] border border-[#D4AF37]/35 p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs sm:text-sm font-bold text-white flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-[#D4AF37]" />
              <span>
                {isUr
                  ? `${selectedPackage.nameUr} (${selectedCarType.labelUr})`
                  : `${selectedPackage.nameEn} (${selectedCarType.labelEn})`}
              </span>
            </span>
            <span className="text-lg sm:text-xl font-extrabold text-[#F4E4B0] tabular-nums">
              {formatPKR(pricing.totalPrice)}
            </span>
          </div>
          <div className="grid grid-cols-2 gap-2.5 text-xs">
            <div className="rounded-xl bg-[#0B0D13] border border-[#D4AF37]/35 px-3 py-2.5">
              <p className="font-bold text-[#D4AF37]">
                {isUr ? '20% Advance (Booking Confirm)' : '20% Advance (Online)'}
              </p>
              <p className="text-sm sm:text-base font-extrabold text-white tabular-nums mt-0.5">
                {formatPKR(split.platformFee)}
              </p>
            </div>
            <div className="rounded-xl bg-[#0B0D13] border border-emerald-500/35 px-3 py-2.5">
              <p className="font-bold text-emerald-300">
                {isUr ? '80% Cash Kaam Ke Baad' : '80% Cash After Work'}
              </p>
              <p className="text-sm sm:text-base font-extrabold text-white tabular-nums mt-0.5">
                {formatPKR(split.partnerPayout)}
              </p>
            </div>
          </div>
        </div>

        {submitError && (
          <p
            ref={errorRef}
            role="alert"
            className="rounded-xl bg-red-950/75 border border-red-500/65 px-4 py-3 text-xs sm:text-sm font-semibold text-red-100"
          >
            {submitError}
          </p>
        )}

        {submitSuccess && (
          <div className="rounded-xl bg-emerald-950/60 border border-emerald-500/45 px-4 py-3 text-xs sm:text-sm font-semibold text-emerald-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <span>{submitSuccess}</span>
            {onOpenBookings && (
              <button
                type="button"
                onClick={onOpenBookings}
                className="min-h-[38px] px-3.5 py-1.5 rounded-lg bg-[#D4AF37] hover:bg-[#E5C76B] text-[#09090B] text-xs font-extrabold whitespace-nowrap shrink-0 cursor-pointer"
              >
                {isUr ? 'Booking Dekhein' : 'View Bookings'}
              </button>
            )}
          </div>
        )}

        {/* Primary CTA — NEVER says Partners Will Bid */}
        <button
          type="button"
          onClick={() => void handleSubmit()}
          disabled={isSubmitting || isPreparingPhotos}
          className="w-full min-h-[58px] px-6 py-4 rounded-2xl bg-[#D4AF37] hover:bg-[#E5C76B] active:scale-[0.99] text-[#09090B] text-base sm:text-lg font-extrabold inline-flex items-center justify-center gap-2.5 cursor-pointer transition-all shadow-[0_8px_28px_rgba(212,175,55,0.35)] disabled:opacity-55"
        >
          {isSubmitting ? (
            <Loader2 className="w-5 h-5 animate-spin" />
          ) : (
            <ArrowRight className="w-5 h-5 shrink-0" />
          )}
          <span>{bookBtnLabel}</span>
        </button>

        <p className="text-xs sm:text-sm text-slate-300 text-center leading-relaxed">
          {isUr
            ? 'Aap ka number share nahi hoga. 20% advance Escrow mein jama karein, baqi 80% kaam mukammal hone ke baad.'
            : 'Your number stays private. Pay 20% advance in Escrow to confirm, remaining 80% after work completion.'}
        </p>
      </section>

      {lightbox && (
        <PhotoLightboxModal
          imageUrl={lightbox.url}
          caption={lightbox.caption}
          onClose={() => setLightbox(null)}
        />
      )}
    </div>
  );
};
