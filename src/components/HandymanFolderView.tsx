import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Award,
  Bug,
  Calendar,
  Camera,
  Check,
  CheckCircle2,
  Clock,
  Cpu,
  Droplets,
  Hammer,
  Home,
  Loader2,
  Lock,
  MapPin,
  MessageCircle,
  Mic,
  Paintbrush,
  Search,
  ShieldCheck,
  Sparkles,
  Square,
  Trash2,
  Wind,
  Wrench,
  X,
  Zap,
} from 'lucide-react';
import {
  HANDYMAN_MAX_ITEMS_PER_SUBCATEGORY,
  HANDYMAN_SUB_CATEGORIES,
  HandymanSubCategory,
  HandymanSubCategoryId,
} from '../data/handyman';
import { formatAreaOptionLabel, formatPKR } from '../data/services';
import { auth, extractFirestoreErrorMessage } from '../firebase';
import {
  ACCEPTED_JOB_IMAGE_TYPES,
  compressPhotoForFirestore,
  createServiceJobRequest,
  isSupportedJobImageFile,
  prepareJobPhotoForUpload,
} from '../services/jobsService';
import { buildOfficialWhatsappSupportUrl } from '../services/rentalService';
import {
  CategoryId,
  LanguageMode,
  ServiceCategory,
  SubService,
  UserProfile,
} from '../types';
import {
  CUSTOM_BOOKING_AREA_MAX_LENGTH,
  HANDYMAN_ADDRESS_AREA_OPTIONS,
  MAX_JOB_REQUEST_PHOTOS,
  ServiceJobRequest,
  validateCustomBookingArea,
} from '../types/jobs';
import {
  detectServiceSubCategoryForCategory,
  formatKarachiTime12h,
  getFirstValidHandymanSlot,
  getFirstValidSolarSlot,
  getKarachiDateOffset,
  HANDYMAN_TIME_SLOTS,
  isTimeSlotPassedForDate,
  SOLAR_TIME_SLOTS,
  validateFullHouseStreetAddress,
} from '../utils/handymanAutoDetect';
import {
  formatPreferredDateDisplay,
  formatPreferredTimeDisplay,
} from '../utils/i18n';
import { PostJobRequestModal } from './jobs/PostJobRequestModal';
import { PhotoLightboxModal } from './PhotoLightboxModal';
import { ResilientImage } from './ResilientImage';
import { VerifiedBadge } from './VerifiedBadge';

export interface PendingHandymanJobDraft {
  categoryId?: CategoryId;
  customerName?: string;
  problemText: string;
  area: string;
  customArea?: string;
  houseStreet?: string;
  dateChoice: 'today' | 'tomorrow' | 'custom';
  customDate: string;
  timeSlot: string;
  selectedSolarSubId?: string;
  pendingConfirm?: boolean;
  photos?: Array<{
    id: string;
    compressedDataUrl?: string;
    sizeKB?: number;
    file?: File;
  }>;
}

interface HandymanFolderViewProps {
  category: ServiceCategory;
  language: LanguageMode;
  currentUser?: UserProfile | null;
  authReady?: boolean;
  onRequireLogin?: (draft?: PendingHandymanJobDraft) => void;
  restoredDraft?: PendingHandymanJobDraft | null;
  onClearRestoredDraft?: () => void;
  onBackToHome: () => void;
  onBookService?: (service: SubService | null, category: ServiceCategory | null) => void;
  onJobPosted?: (job: ServiceJobRequest) => void;
  onOpenBookings?: () => void;
  freshFormSignal?: number;
}

type QuickQuestionKey = 'scope' | 'visit' | 'charges';
type DateChoice = 'today' | 'tomorrow' | 'custom';

interface PhotoPreviewItem {
  id: string;
  file?: File;
  url: string;
  compressedDataUrl?: string;
  sizeKB?: number;
}

const HANDYMAN_FORM_DRAFT_KEY = 'lahoretask_handyman_form_draft_v1';
const HANDYMAN_DRAFT_PHOTOS_KEY = 'lahoretask_handyman_draft_photos_v1';
export const PENDING_LOGIN_BOOKING_DRAFT_KEY = 'lahoretask_pending_login_booking_v1';

const HANDYMAN_AREA_SET = new Set<string>(HANDYMAN_ADDRESS_AREA_OPTIONS as readonly string[]);

function splitSavedBookingArea(rawArea?: string, rawCustomArea?: string): {
  area: string;
  customArea: string;
} {
  const areaVal = typeof rawArea === 'string' ? rawArea.trim() : '';
  const customVal = typeof rawCustomArea === 'string' ? rawCustomArea : '';
  if (!areaVal) {
    return { area: '', customArea: '' };
  }
  if (areaVal === 'Other') {
    return { area: 'Other', customArea: customVal };
  }
  if (HANDYMAN_AREA_SET.has(areaVal)) {
    return { area: areaVal, customArea: '' };
  }
  return { area: 'Other', customArea: customVal.trim() ? customVal : areaVal };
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

const BARE_AREA_ALIASES = new Set<string>([
  'dha',
  'defence',
  'defense',
  'cantt',
  'gulberg',
  'model town',
  'johar town',
  'wapda town',
  'bahria town',
  'valencia',
  'iqbal town',
  'allama iqbal town',
  'samanabad',
  'ichhra',
  'garden town',
  'faisal town',
  'township',
  'cavalry ground',
  'shadman',
  'askari',
  'lake city',
  ...HANDYMAN_ADDRESS_AREA_OPTIONS.filter((a) => a !== 'Other').map((a) => a.toLowerCase()),
]);

function detectMismatchedBareArea(street: string, resolvedArea: string): string | null {
  const cleanStreet = street.trim().replace(/[.,]+$/g, '').trim();
  if (!cleanStreet) return null;
  const streetLower = cleanStreet.toLowerCase();
  const areaLower = resolvedArea.trim().toLowerCase();
  if (!areaLower || streetLower === areaLower) return null;
  if (areaLower.includes(streetLower) || streetLower.includes(areaLower)) return null;
  if (BARE_AREA_ALIASES.has(streetLower)) {
    return cleanStreet;
  }
  return null;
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

function getServiceDraftKeys(categoryId: CategoryId = 'handyman') {
  if (categoryId === 'handyman') {
    return {
      formKey: HANDYMAN_FORM_DRAFT_KEY,
      photosKey: HANDYMAN_DRAFT_PHOTOS_KEY,
    };
  }
  return {
    formKey: `lahoretask_service_draft_${categoryId}_v1`,
    photosKey: `lahoretask_service_draft_photos_${categoryId}_v1`,
  };
}

interface StoredHandymanFormPhoto {
  id: string;
  compressedDataUrl: string;
  sizeKB?: number;
}

interface StoredHandymanFormDraft {
  customerName?: string;
  problemText: string;
  area: string;
  customArea?: string;
  houseStreet: string;
  dateChoice: DateChoice;
  customDate: string;
  timeSlot: string;
  selectedSolarSubId?: string;
  photos: StoredHandymanFormPhoto[];
}

function isValidImageDataUrl(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.startsWith('data:image/') &&
    value.includes(';base64,') &&
    value.length > 30
  );
}

function toStoredDraftPhotos(
  items: Array<{ id: string; compressedDataUrl?: string; sizeKB?: number }>
): StoredHandymanFormPhoto[] {
  return items
    .filter((p) => p && typeof p.id === 'string' && isValidImageDataUrl(p.compressedDataUrl))
    .slice(0, MAX_JOB_REQUEST_PHOTOS)
    .map((p) => ({
      id: p.id,
      compressedDataUrl: p.compressedDataUrl as string,
      sizeKB: p.sizeKB,
    }));
}

function readStoredHandymanDraftPhotos(
  categoryId: CategoryId = 'handyman'
): StoredHandymanFormPhoto[] {
  if (typeof window === 'undefined') return [];
  const { formKey, photosKey } = getServiceDraftKeys(categoryId);
  try {
    const dedicatedRaw = window.localStorage.getItem(photosKey);
    if (dedicatedRaw) {
      const parsed = JSON.parse(dedicatedRaw);
      if (Array.isArray(parsed)) {
        const valid = toStoredDraftPhotos(parsed);
        if (valid.length > 0) return valid;
      }
    }
  } catch (err) {
    console.warn('[LahoreTask][Draft] Failed to read dedicated draft photos:', err);
  }
  try {
    const legacyRaw =
      window.localStorage.getItem(formKey) ||
      window.sessionStorage.getItem(formKey);
    if (legacyRaw) {
      const parsed = JSON.parse(legacyRaw) as Partial<StoredHandymanFormDraft>;
      if (parsed && Array.isArray(parsed.photos)) {
        return toStoredDraftPhotos(parsed.photos);
      }
    }
  } catch {
    // ignore
  }
  return [];
}

function writeStoredHandymanDraftPhotos(
  items: Array<{ id: string; compressedDataUrl?: string; sizeKB?: number }>,
  categoryId: CategoryId = 'handyman'
): void {
  if (typeof window === 'undefined') return;
  const { photosKey } = getServiceDraftKeys(categoryId);
  const sanitized = toStoredDraftPhotos(items);
  try {
    if (sanitized.length === 0) {
      window.localStorage.removeItem(photosKey);
    } else {
      window.localStorage.setItem(photosKey, JSON.stringify(sanitized));
    }
  } catch (err) {
    console.error('[LahoreTask][Draft] Failed to write dedicated draft photos to localStorage:', err);
  }
}

function readFileAsDataUrlFallback(file: File): Promise<string | null> {
  return new Promise((resolve) => {
    try {
      const reader = new FileReader();
      reader.onload = () => {
        const result = typeof reader.result === 'string' ? reader.result : '';
        resolve(isValidImageDataUrl(result) ? result : null);
      };
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(file);
    } catch {
      resolve(null);
    }
  });
}

function getInitialCustomerName(fullName?: string | null): string {
  const cleaned = String(fullName || '').trim().replace(/\s+/g, ' ');
  if (!cleaned) return '';
  const lower = cleaned.toLowerCase();
  if (
    lower === 'customer' ||
    lower === 'user' ||
    lower === 'test user' ||
    lower === 'lahoretask user' ||
    lower === 'lahoretask' ||
    lower === 'guest' ||
    /^[\d+\s()-]+$/.test(cleaned)
  ) {
    return '';
  }
  return cleaned.slice(0, 32);
}

function readStoredHandymanFormDraft(
  categoryId: CategoryId = 'handyman'
): StoredHandymanFormDraft | null {
  if (typeof window === 'undefined') return null;
  const { formKey } = getServiceDraftKeys(categoryId);
  try {
    const dedicatedPhotos = readStoredHandymanDraftPhotos(categoryId);
    const raw =
      window.localStorage.getItem(formKey) ||
      window.sessionStorage.getItem(formKey);
    if (!raw && dedicatedPhotos.length === 0) return null;
    const parsed = (raw ? JSON.parse(raw) : {}) as Partial<StoredHandymanFormDraft>;
    if (!parsed || typeof parsed !== 'object') {
      return dedicatedPhotos.length > 0
        ? {
            customerName: '',
            problemText: '',
            area: '',
            houseStreet: '',
            dateChoice: 'tomorrow',
            customDate: '',
            timeSlot: '',
            photos: dedicatedPhotos,
          }
        : null;
    }
    const validPhotos =
      dedicatedPhotos.length > 0
        ? dedicatedPhotos
        : Array.isArray(parsed.photos)
        ? toStoredDraftPhotos(parsed.photos)
        : [];
    return {
      customerName: typeof parsed.customerName === 'string' ? parsed.customerName : '',
      problemText: typeof parsed.problemText === 'string' ? parsed.problemText : '',
      area: typeof parsed.area === 'string' ? parsed.area : '',
      customArea: typeof parsed.customArea === 'string' ? parsed.customArea : '',
      houseStreet: typeof parsed.houseStreet === 'string' ? parsed.houseStreet : '',
      dateChoice:
        parsed.dateChoice === 'today' || parsed.dateChoice === 'tomorrow' || parsed.dateChoice === 'custom'
          ? parsed.dateChoice
          : 'tomorrow',
      customDate: typeof parsed.customDate === 'string' ? parsed.customDate : '',
      timeSlot: typeof parsed.timeSlot === 'string' ? parsed.timeSlot : '',
      selectedSolarSubId:
        typeof parsed.selectedSolarSubId === 'string' ? parsed.selectedSolarSubId : undefined,
      photos: validPhotos,
    };
  } catch (err) {
    console.warn('[LahoreTask][Draft] Failed to read handyman draft from localStorage:', err);
    return null;
  }
}

function writeStoredHandymanFormDraft(
  draft: Omit<StoredHandymanFormDraft, 'photos'> & {
    photos?: StoredHandymanFormPhoto[];
    allowEmptyPhotos?: boolean;
  },
  categoryId: CategoryId = 'handyman'
): void {
  if (typeof window === 'undefined') return;
  const { formKey, photosKey } = getServiceDraftKeys(categoryId);
  const incomingPhotos = Array.isArray(draft.photos) ? toStoredDraftPhotos(draft.photos) : [];
  // Never overwrite saved photos with an empty array during text-only saves or auth transitions,
  // unless allowEmptyPhotos is explicitly set by handleRemovePhoto.
  const photosToStore = draft.allowEmptyPhotos
    ? incomingPhotos
    : incomingPhotos.length > 0
    ? incomingPhotos
    : readStoredHandymanDraftPhotos(categoryId);
  const sanitizedDraft: StoredHandymanFormDraft = {
    customerName: draft.customerName,
    problemText: draft.problemText,
    area: draft.area,
    customArea: draft.customArea || '',
    houseStreet: draft.houseStreet,
    dateChoice: draft.dateChoice,
    customDate: draft.customDate,
    timeSlot: draft.timeSlot,
    ...(draft.selectedSolarSubId ? { selectedSolarSubId: draft.selectedSolarSubId } : {}),
    photos: photosToStore,
  };
  try {
    window.localStorage.setItem(formKey, JSON.stringify(sanitizedDraft));
    if (draft.allowEmptyPhotos || incomingPhotos.length > 0) {
      if (photosToStore.length === 0) {
        window.localStorage.removeItem(photosKey);
      } else {
        window.localStorage.setItem(photosKey, JSON.stringify(photosToStore));
      }
    }
    try {
      window.sessionStorage.removeItem(formKey);
    } catch {
      // ignore
    }
  } catch (err) {
    console.error('[LahoreTask][Draft] Failed to write handyman draft to localStorage:', err);
  }
}

export function writePendingLoginBookingDraft(draft: PendingHandymanJobDraft): void {
  if (typeof window === 'undefined') return;
  const sanitizedPhotos = Array.isArray(draft.photos) ? toStoredDraftPhotos(draft.photos) : [];
  const payload: PendingHandymanJobDraft = {
    categoryId: draft.categoryId || 'handyman',
    customerName: draft.customerName || '',
    problemText: draft.problemText || '',
    area: draft.area || '',
    customArea: draft.customArea || '',
    houseStreet: draft.houseStreet || '',
    dateChoice: draft.dateChoice,
    customDate: draft.customDate,
    timeSlot: draft.timeSlot,
    ...(draft.selectedSolarSubId ? { selectedSolarSubId: draft.selectedSolarSubId } : {}),
    pendingConfirm: Boolean(draft.pendingConfirm),
    photos: sanitizedPhotos,
  };
  try {
    const serialized = JSON.stringify({ ...payload, photos: [] });
    window.sessionStorage.setItem(PENDING_LOGIN_BOOKING_DRAFT_KEY, serialized);
    window.localStorage.setItem(PENDING_LOGIN_BOOKING_DRAFT_KEY, serialized);
    if (sanitizedPhotos.length > 0) {
      writeStoredHandymanDraftPhotos(sanitizedPhotos, payload.categoryId);
    }
  } catch (err) {
    console.warn('[LahoreTask][Draft] Failed to write pending login booking draft:', err);
  }
}

export function readPendingLoginBookingDraft(): PendingHandymanJobDraft | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw =
      window.sessionStorage.getItem(PENDING_LOGIN_BOOKING_DRAFT_KEY) ||
      window.localStorage.getItem(PENDING_LOGIN_BOOKING_DRAFT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PendingHandymanJobDraft>;
    if (!parsed || typeof parsed !== 'object') return null;
    const categoryId = (parsed.categoryId || 'handyman') as CategoryId;
    const storedPhotos = readStoredHandymanDraftPhotos(categoryId);
    return {
      categoryId,
      customerName: typeof parsed.customerName === 'string' ? parsed.customerName : '',
      problemText: typeof parsed.problemText === 'string' ? parsed.problemText : '',
      area: typeof parsed.area === 'string' ? parsed.area : '',
      customArea: typeof parsed.customArea === 'string' ? parsed.customArea : '',
      houseStreet: typeof parsed.houseStreet === 'string' ? parsed.houseStreet : '',
      dateChoice:
        parsed.dateChoice === 'today' || parsed.dateChoice === 'tomorrow' || parsed.dateChoice === 'custom'
          ? parsed.dateChoice
          : 'tomorrow',
      customDate: typeof parsed.customDate === 'string' ? parsed.customDate : '',
      timeSlot: typeof parsed.timeSlot === 'string' ? parsed.timeSlot : '',
      selectedSolarSubId:
        typeof parsed.selectedSolarSubId === 'string' ? parsed.selectedSolarSubId : undefined,
      pendingConfirm: Boolean(parsed.pendingConfirm),
      photos: storedPhotos,
    };
  } catch {
    return null;
  }
}

export function clearPendingLoginBookingDraft(): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(PENDING_LOGIN_BOOKING_DRAFT_KEY);
  } catch {
    // ignore
  }
  try {
    window.localStorage.removeItem(PENDING_LOGIN_BOOKING_DRAFT_KEY);
  } catch {
    // ignore
  }
}

export function clearStoredHandymanFormDraft(categoryId: CategoryId = 'handyman'): void {
  if (typeof window === 'undefined') return;
  const { formKey, photosKey } = getServiceDraftKeys(categoryId);
  try {
    window.localStorage.removeItem(formKey);
  } catch {
    // ignore
  }
  try {
    window.localStorage.removeItem(photosKey);
  } catch {
    // ignore
  }
  try {
    window.sessionStorage.removeItem(formKey);
  } catch {
    // ignore
  }
}

const TIME_SLOTS_EN = HANDYMAN_TIME_SLOTS.map((s) => s.labelEn);
const TIME_SLOTS_UR = HANDYMAN_TIME_SLOTS.map((s) => s.labelUr);
const SOLAR_TIME_SLOTS_EN = SOLAR_TIME_SLOTS.map((s) => s.labelEn);
const SOLAR_TIME_SLOTS_UR = SOLAR_TIME_SLOTS.map((s) => s.labelUr);

function getIsoDateOffset(days: number): string {
  return getKarachiDateOffset(days);
}

function getSubCategoryIcon(id: HandymanSubCategoryId) {
  switch (id) {
    case 'ac_service':
      return Wind;
    case 'plumbing':
      return Droplets;
    case 'electrician':
      return Zap;
    case 'carpenter':
      return Hammer;
    case 'painter':
      return Paintbrush;
    case 'appliance_repair':
      return Cpu;
    case 'deep_cleaning':
      return Sparkles;
    case 'pest_control':
      return Bug;
    default:
      return Wrench;
  }
}

export const HandymanFolderView: React.FC<HandymanFolderViewProps> = ({
  category,
  language,
  currentUser = null,
  authReady = true,
  onRequireLogin,
  restoredDraft = null,
  onClearRestoredDraft,
  onBackToHome,
  onJobPosted,
  onOpenBookings,
  freshFormSignal = 0,
}) => {
  const isUr = language === 'ur';
  const isSolar = category.id === 'solar';
  const activeTimeSlotOptions = isSolar ? SOLAR_TIME_SLOTS : HANDYMAN_TIME_SLOTS;
  const activeSlotsEn = isSolar ? SOLAR_TIME_SLOTS_EN : TIME_SLOTS_EN;
  const activeSlotsUr = isSolar ? SOLAR_TIME_SLOTS_UR : TIME_SLOTS_UR;
  const defaultNonUrgentIdx = isSolar ? 0 : 1;
  const getFirstValidSlot = (dateIso: string, ur: boolean, nowMs: number = Date.now()) =>
    isSolar
      ? getFirstValidSolarSlot(dateIso, ur, nowMs)
      : getFirstValidHandymanSlot(dateIso, ur, nowMs);

  const [selectedSubCatId, setSelectedSubCatId] = useState<HandymanSubCategoryId | null>(null);
  const [activeQuickQuestion, setActiveQuickQuestion] = useState<QuickQuestionKey>('scope');
  const [isPostJobOpen, setIsPostJobOpen] = useState(false);
  const [quickModalSubCatId, setQuickModalSubCatId] = useState<string | null>(null);
  const [bidNotice, setBidNotice] = useState('');

  const initialTodayIso = getIsoDateOffset(0);
  const initialTodayValidSlot = getFirstValidSlot(initialTodayIso, isUr);
  const initialDateChoice: DateChoice = initialTodayValidSlot ? 'today' : 'tomorrow';
  const initialTimeSlot =
    initialTodayValidSlot ||
    (isUr ? activeSlotsUr[defaultNonUrgentIdx] : activeSlotsEn[defaultNonUrgentIdx]);

  const initialStoredDraft = useMemo(
    () => readStoredHandymanFormDraft(category.id),
    [category.id]
  );
  const [selectedSolarSubId, setSelectedSolarSubId] = useState<string | null>(() =>
    isSolar && initialStoredDraft?.selectedSolarSubId
      ? initialStoredDraft.selectedSolarSubId
      : null
  );
  const initialDraftDateIso =
    initialStoredDraft?.dateChoice === 'today'
      ? initialTodayIso
      : initialStoredDraft?.dateChoice === 'tomorrow'
      ? getIsoDateOffset(1)
      : initialStoredDraft?.customDate || getIsoDateOffset(2);
  const initialDraftSlotInCategory =
    initialStoredDraft?.timeSlot &&
    activeTimeSlotOptions.some(
      (s) =>
        s.labelEn === initialStoredDraft.timeSlot ||
        s.labelUr === initialStoredDraft.timeSlot
    );
  const initialDraftSlotValid =
    initialStoredDraft?.timeSlot &&
    initialDraftSlotInCategory &&
    !isTimeSlotPassedForDate(initialDraftDateIso, initialStoredDraft.timeSlot, 'booking');

  // Quick "Seedha Masla Likho" state (backed up in localStorage so sign-in/reloads NEVER wipe photos)
  const initialAreaSplit = splitSavedBookingArea(
    initialStoredDraft?.area,
    initialStoredDraft?.customArea
  );
  const [customerName, setCustomerName] = useState(
    initialStoredDraft?.customerName || getInitialCustomerName(currentUser?.fullName)
  );
  const [problemText, setProblemText] = useState(initialStoredDraft?.problemText || '');
  const [houseStreet, setHouseStreet] = useState(initialStoredDraft?.houseStreet || '');
  const [area, setArea] = useState<string>(initialAreaSplit.area);
  const [customArea, setCustomArea] = useState<string>(initialAreaSplit.customArea);
  const [areaSearchQuery, setAreaSearchQuery] = useState<string>('');
  const [showPendingConfirmSummary, setShowPendingConfirmSummary] = useState(false);
  const [isEditingFromSummary, setIsEditingFromSummary] = useState(false);
  const initialDateVal: DateChoice =
    initialStoredDraft && (initialStoredDraft.dateChoice !== 'today' || initialTodayValidSlot)
      ? initialStoredDraft.dateChoice
      : initialDateChoice;
  const [dateChoice, setDateChoice] = useState<DateChoice>(initialDateVal);
  const [customDate, setCustomDate] = useState<string>(
    initialStoredDraft?.customDate || getIsoDateOffset(2)
  );
  const [timeSlot, setTimeSlot] = useState<string>(() => {
    const fallbackNonUrgent = isUr
      ? activeSlotsUr[defaultNonUrgentIdx]
      : activeSlotsEn[defaultNonUrgentIdx];
    const candidate =
      initialDraftSlotValid && initialStoredDraft?.timeSlot
        ? initialStoredDraft.timeSlot
        : initialTimeSlot;
    if (!isSolar) {
      const isUrgentCandidate =
        candidate === TIME_SLOTS_EN[0] || candidate === TIME_SLOTS_UR[0];
      if (initialDateVal !== 'today' && isUrgentCandidate) {
        return fallbackNonUrgent;
      }
    }
    return candidate;
  });
  const [photos, setPhotos] = useState<PhotoPreviewItem[]>(() =>
    (initialStoredDraft?.photos || []).map((p) => ({
      id: p.id,
      url: p.compressedDataUrl,
      compressedDataUrl: p.compressedDataUrl,
      sizeKB: p.sizeKB,
    }))
  );
  const [lightbox, setLightbox] = useState<{ url: string; caption?: string } | null>(null);
  const [submitError, setSubmitError] = useState('');
  const [submitSuccess, setSubmitSuccess] = useState('');
  const [photoSaveNotice, setPhotoSaveNotice] = useState('');
  const [postedSuccessJob, setPostedSuccessJob] = useState<
    (ServiceJobRequest & { photoSaveFailed?: boolean }) | null
  >(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const isSubmittingRef = useRef(false);
  const [isPreparingPhotos, setIsPreparingPhotos] = useState(false);

  // Voice Note recording state (free browser MediaRecorder)
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSec, setRecordingSec] = useState(0);
  const [voiceBlob, setVoiceBlob] = useState<Blob | null>(null);
  const [voiceUrl, setVoiceUrl] = useState<string | null>(null);
  const [voiceDurationSec, setVoiceDurationSec] = useState(0);
  const [voiceError, setVoiceError] = useState('');
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaChunksRef = useRef<Blob[]>([]);
  const recordingTimerRef = useRef<number | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const errorBannerRef = useRef<HTMLParagraphElement | null>(null);
  const photosRef = useRef<PhotoPreviewItem[]>(photos);
  photosRef.current = photos;
  const [pktNowMs, setPktNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    const id = window.setInterval(() => setPktNowMs(Date.now()), 30000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    setPostedSuccessJob(null);
    setSubmitSuccess('');
    setSubmitError('');
    setPhotoSaveNotice('');
  }, [currentUser?.id]);

  useEffect(() => {
    if (postedSuccessJob) {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, [postedSuccessJob]);

  useEffect(() => {
    const profileName = getInitialCustomerName(currentUser?.fullName);
    if (profileName) {
      setCustomerName((prev) => (prev.trim() ? prev : profileName));
    }
  }, [currentUser?.fullName]);

  const resetFormToFresh = (clearStorage = true) => {
    photosRef.current.forEach((p) => {
      if (p.url.startsWith('blob:')) {
        try {
          URL.revokeObjectURL(p.url);
        } catch {
          // ignore
        }
      }
    });
    photosRef.current = [];
    setPhotos([]);
    setProblemText('');
    setHouseStreet('');
    setArea('');
    setCustomArea('');
    setAreaSearchQuery('');
    setSelectedSolarSubId(null);
    setShowPendingConfirmSummary(false);
    setIsEditingFromSummary(false);
    setSubmitError('');
    setSubmitSuccess('');
    setPhotoSaveNotice('');
    setPostedSuccessJob(null);
    setCustomerName(getInitialCustomerName(currentUser?.fullName));
    const nowMs = Date.now();
    const todayIso = getKarachiDateOffset(0, nowMs);
    const tomorrowIso = getKarachiDateOffset(1, nowMs);
    const firstTodaySlot = getFirstValidSlot(todayIso, isUr, nowMs);
    if (firstTodaySlot) {
      setDateChoice('today');
      setTimeSlot(firstTodaySlot);
    } else {
      setDateChoice('tomorrow');
      setTimeSlot(
        getFirstValidSlot(tomorrowIso, isUr, nowMs) ||
          (isUr ? activeSlotsUr[defaultNonUrgentIdx] : activeSlotsEn[defaultNonUrgentIdx])
      );
    }
    setCustomDate(getKarachiDateOffset(2, nowMs));
    if (clearStorage) {
      clearStoredHandymanFormDraft(category.id);
      clearPendingLoginBookingDraft();
    }
    handleClearVoiceNote();
  };

  const lastFreshFormSignalRef = useRef<number>(freshFormSignal);
  useEffect(() => {
    if (lastFreshFormSignalRef.current === freshFormSignal) return;
    lastFreshFormSignalRef.current = freshFormSignal;
    resetFormToFresh(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [freshFormSignal, category.id]);

  const prevCategoryIdRef = useRef<CategoryId>(category.id);
  useEffect(() => {
    if (prevCategoryIdRef.current === category.id) return;
    prevCategoryIdRef.current = category.id;
    setSelectedSubCatId(null);
    setQuickModalSubCatId(null);
    setPostedSuccessJob(null);
    setSubmitSuccess('');
    setSubmitError('');
    setPhotoSaveNotice('');
    const nextDraft = readStoredHandymanFormDraft(category.id);
    const nextAreaSplit = splitSavedBookingArea(nextDraft?.area, nextDraft?.customArea);
    setProblemText(nextDraft?.problemText || '');
    setHouseStreet(nextDraft?.houseStreet || '');
    setArea(nextAreaSplit.area);
    setCustomArea(nextAreaSplit.customArea);
    setSelectedSolarSubId(
      category.id === 'solar' && nextDraft?.selectedSolarSubId
        ? nextDraft.selectedSolarSubId
        : null
    );
    const nextIsSolar = category.id === 'solar';
    const nextOptions = nextIsSolar ? SOLAR_TIME_SLOTS : HANDYMAN_TIME_SLOTS;
    const nextFallback = nextIsSolar
      ? isUr
        ? SOLAR_TIME_SLOTS_UR[0]
        : SOLAR_TIME_SLOTS_EN[0]
      : isUr
      ? TIME_SLOTS_UR[1]
      : TIME_SLOTS_EN[1];
    const nowMs = Date.now();
    const todayIso = getKarachiDateOffset(0, nowMs);
    const tomorrowIso = getKarachiDateOffset(1, nowMs);
    const firstToday = nextIsSolar
      ? getFirstValidSolarSlot(todayIso, isUr, nowMs)
      : getFirstValidHandymanSlot(todayIso, isUr, nowMs);
    if (
      nextDraft?.timeSlot &&
      nextOptions.some(
        (s) => s.labelEn === nextDraft.timeSlot || s.labelUr === nextDraft.timeSlot
      )
    ) {
      setTimeSlot(nextDraft.timeSlot);
    } else if (firstToday) {
      setDateChoice('today');
      setTimeSlot(firstToday);
    } else {
      setDateChoice('tomorrow');
      const nextTomorrow = nextIsSolar
        ? getFirstValidSolarSlot(tomorrowIso, isUr, nowMs)
        : getFirstValidHandymanSlot(tomorrowIso, isUr, nowMs);
      setTimeSlot(nextTomorrow || nextFallback);
    }
    const nextPhotos = (nextDraft?.photos || []).map((p) => ({
      id: p.id,
      url: p.compressedDataUrl,
      compressedDataUrl: p.compressedDataUrl,
      sizeKB: p.sizeKB,
    }));
    photosRef.current = nextPhotos;
    setPhotos(nextPhotos);
  }, [category.id, isUr]);

  // Keep form draft backed up in localStorage without ever overwriting saved photos with []
  useEffect(() => {
    const compressedItems = toStoredDraftPhotos(photos);
    if (
      customerName.trim().length > 0 ||
      problemText.trim().length > 0 ||
      houseStreet.trim().length > 0 ||
      area.trim().length > 0 ||
      customArea.trim().length > 0 ||
      (isSolar && selectedSolarSubId) ||
      compressedItems.length > 0
    ) {
      writeStoredHandymanFormDraft(
        {
          customerName,
          problemText,
          area,
          customArea,
          houseStreet,
          dateChoice,
          customDate,
          timeSlot,
          selectedSolarSubId: isSolar ? selectedSolarSubId || undefined : undefined,
          photos: compressedItems.length > 0 ? compressedItems : undefined,
        },
        category.id
      );
    }
  }, [category.id, isSolar, selectedSolarSubId, customerName, problemText, area, customArea, houseStreet, dateChoice, customDate, timeSlot, photos]);

  // Recover saved draft photos after auth settles if component state is empty (never clears photos)
  useEffect(() => {
    if (!authReady) return;
    if (photosRef.current.length > 0) return;
    const savedPhotos = readStoredHandymanDraftPhotos(category.id);
    if (savedPhotos.length > 0) {
      const recovered = savedPhotos.map((p) => ({
        id: p.id,
        url: p.compressedDataUrl,
        compressedDataUrl: p.compressedDataUrl,
        sizeKB: p.sizeKB,
      }));
      photosRef.current = recovered;
      setPhotos(recovered);
    }
  }, [authReady, currentUser?.id, category.id]);

  const showSubmitError = (msg: string) => {
    setSubmitError(msg);
    window.setTimeout(() => {
      errorBannerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 60);
  };

  // Restore saved draft AFTER auth state settles so signing in can never race or reset photos
  useEffect(() => {
    if (!restoredDraft || !authReady) return;
    const targetCatId = restoredDraft.categoryId || category.id;
    if (typeof restoredDraft.customerName === 'string' && restoredDraft.customerName.trim()) {
      setCustomerName(restoredDraft.customerName);
    }
    setProblemText(restoredDraft.problemText);
    if (typeof restoredDraft.houseStreet === 'string') {
      setHouseStreet(restoredDraft.houseStreet);
    }
    const restoredAreaSplit = splitSavedBookingArea(
      restoredDraft.area,
      restoredDraft.customArea
    );
    setArea(restoredAreaSplit.area);
    setCustomArea(restoredAreaSplit.customArea);
    if (isSolar && restoredDraft.selectedSolarSubId) {
      setSelectedSolarSubId(restoredDraft.selectedSolarSubId);
    }
    const nowMs = Date.now();
    const todayIso = getKarachiDateOffset(0, nowMs);
    const tomorrowIso = getKarachiDateOffset(1, nowMs);
    const draftDateIso =
      restoredDraft.dateChoice === 'today'
        ? todayIso
        : restoredDraft.dateChoice === 'tomorrow'
        ? tomorrowIso
        : restoredDraft.customDate || getKarachiDateOffset(2, nowMs);

    const restoredSlotValidInCategory = activeTimeSlotOptions.some(
      (s) => s.labelEn === restoredDraft.timeSlot || s.labelUr === restoredDraft.timeSlot
    );
    if (
      !restoredSlotValidInCategory ||
      isTimeSlotPassedForDate(draftDateIso, restoredDraft.timeSlot, 'booking', nowMs)
    ) {
      const nextSameDay = getFirstValidSlot(draftDateIso, isUr, nowMs);
      if (nextSameDay) {
        setDateChoice(restoredDraft.dateChoice);
        setCustomDate(restoredDraft.customDate);
        setTimeSlot(nextSameDay);
      } else {
        setDateChoice('tomorrow');
        setCustomDate(restoredDraft.customDate);
        setTimeSlot(
          getFirstValidSlot(tomorrowIso, isUr, nowMs) ||
            (isUr ? activeSlotsUr[defaultNonUrgentIdx] : activeSlotsEn[defaultNonUrgentIdx])
        );
      }
    } else {
      setDateChoice(restoredDraft.dateChoice);
      setCustomDate(restoredDraft.customDate);
      setTimeSlot(restoredDraft.timeSlot);
    }
    const draftPhotos = Array.isArray(restoredDraft.photos)
      ? toStoredDraftPhotos(restoredDraft.photos)
      : [];
    const storedPhotos = readStoredHandymanDraftPhotos(targetCatId);
    const finalPhotos = draftPhotos.length > 0 ? draftPhotos : storedPhotos;
    if (finalPhotos.length > 0) {
      writeStoredHandymanDraftPhotos(finalPhotos, targetCatId);
      const restoredItems: PhotoPreviewItem[] = finalPhotos.map((p) => ({
        id: p.id,
        url: p.compressedDataUrl,
        compressedDataUrl: p.compressedDataUrl,
        sizeKB: p.sizeKB,
      }));
      photosRef.current = restoredItems;
      setPhotos(restoredItems);
    }

    const restoredResolvedArea =
      restoredAreaSplit.area === 'Other'
        ? validateCustomBookingArea(restoredAreaSplit.customArea).valid
          ? validateCustomBookingArea(restoredAreaSplit.customArea).value
          : ''
        : restoredAreaSplit.area.trim();
    const hasCompletePendingBooking =
      Boolean(restoredDraft.pendingConfirm) &&
      Boolean(currentUser) &&
      ((restoredDraft.problemText || '').trim().length >= 3 ||
        (isSolar && Boolean(restoredDraft.selectedSolarSubId))) &&
      ((restoredDraft.customerName || '').trim().length >= 2 ||
        getInitialCustomerName(currentUser?.fullName).length >= 2) &&
      validateFullHouseStreetAddress(
        restoredDraft.houseStreet || '',
        restoredResolvedArea,
        isUr
      ).valid &&
      restoredResolvedArea.length >= 2;

    if (hasCompletePendingBooking) {
      setShowPendingConfirmSummary(true);
    }
    onClearRestoredDraft?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [restoredDraft, authReady, currentUser, onClearRestoredDraft, isUr, category.id, isSolar]);

  const todayIsoPkt = getKarachiDateOffset(0, pktNowMs);
  const tomorrowIsoPkt = getKarachiDateOffset(1, pktNowMs);
  const allTodaySlotsPassed = !getFirstValidSlot(todayIsoPkt, isUr, pktNowMs);
  const pktClockLabel = formatKarachiTime12h(pktNowMs);

  const activeDateIso =
    dateChoice === 'today'
      ? todayIsoPkt
      : dateChoice === 'tomorrow'
      ? tomorrowIsoPkt
      : customDate || getKarachiDateOffset(2, pktNowMs);

  useEffect(() => {
    const slots = isUr ? activeSlotsUr : activeSlotsEn;
    if (!slots.includes(timeSlot)) {
      const idx = activeTimeSlotOptions.findIndex(
        (s) => s.labelEn === timeSlot || s.labelUr === timeSlot
      );
      if (idx >= 0) {
        setTimeSlot(slots[idx]);
        return;
      }
      const nextValid = getFirstValidSlot(activeDateIso, isUr, pktNowMs);
      setTimeSlot(nextValid || slots[defaultNonUrgentIdx]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isUr, isSolar, timeSlot, activeDateIso, pktNowMs]);

  // Auto-switch off "Within 2 Hours (Urgent)" when date is Tomorrow or a future date (non-Solar),
  // and auto-switch to the next valid time slot (or Tomorrow) if selected slot has passed in PKT.
  useEffect(() => {
    if (!isSolar) {
      const isUrgentSelected =
        timeSlot === TIME_SLOTS_EN[0] || timeSlot === TIME_SLOTS_UR[0];
      if (activeDateIso !== todayIsoPkt && isUrgentSelected) {
        setTimeSlot(isUr ? TIME_SLOTS_UR[1] : TIME_SLOTS_EN[1]);
        return;
      }
    }
    if (isTimeSlotPassedForDate(activeDateIso, timeSlot, 'booking', pktNowMs)) {
      const nextValid = getFirstValidSlot(activeDateIso, isUr, pktNowMs);
      if (nextValid) {
        setTimeSlot(nextValid);
      } else if (dateChoice === 'today') {
        setDateChoice('tomorrow');
        const nextTomorrow = getFirstValidSlot(tomorrowIsoPkt, isUr, pktNowMs);
        const nonUrgentFallback = isUr
          ? activeSlotsUr[defaultNonUrgentIdx]
          : activeSlotsEn[defaultNonUrgentIdx];
        const isUrgentNext =
          !isSolar &&
          (nextTomorrow === TIME_SLOTS_EN[0] || nextTomorrow === TIME_SLOTS_UR[0]);
        setTimeSlot(nextTomorrow && !isUrgentNext ? nextTomorrow : nonUrgentFallback);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeDateIso, todayIsoPkt, isUr, isSolar, timeSlot, dateChoice, pktNowMs, tomorrowIsoPkt]);

  useEffect(() => {
    return () => {
      photos.forEach((p) => {
        if (p.url.startsWith('blob:')) URL.revokeObjectURL(p.url);
      });
      if (voiceUrl) URL.revokeObjectURL(voiceUrl);
      if (recordingTimerRef.current) window.clearInterval(recordingTimerRef.current);
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
      }
    };
    // Cleanup only on unmount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const selectedSolarSub: SubService | null = useMemo(() => {
    if (!isSolar || !selectedSolarSubId) return null;
    return category.subServices.find((s) => s.id === selectedSolarSubId) || null;
  }, [isSolar, selectedSolarSubId, category.subServices]);

  const detectedCategory = useMemo(() => {
    if (selectedSolarSub) {
      return {
        id: selectedSolarSub.id,
        titleEn: selectedSolarSub.name,
        titleUr: selectedSolarSub.romanName,
        wasAutoDetected: true,
      };
    }
    return detectServiceSubCategoryForCategory(problemText, category);
  }, [selectedSolarSub, problemText, category]);

  const selectedSubCategory: HandymanSubCategory | null = useMemo(
    () => HANDYMAN_SUB_CATEGORIES.find((s) => s.id === selectedSubCatId) || null,
    [selectedSubCatId]
  );

  const visibleServices = useMemo(() => {
    if (!selectedSubCategory) return [];
    return selectedSubCategory.services.slice(0, HANDYMAN_MAX_ITEMS_PER_SUBCATEGORY);
  }, [selectedSubCategory]);

  const handleSelectSubCategory = (id: HandymanSubCategoryId) => {
    setSelectedSubCatId(id);
    setActiveQuickQuestion('scope');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const getQuickAnswerText = (sub: HandymanSubCategory, key: QuickQuestionKey) => {
    if (key === 'scope') return isUr ? sub.quickAnswers.scopeUr : sub.quickAnswers.scopeEn;
    if (key === 'visit') return isUr ? sub.quickAnswers.visitUr : sub.quickAnswers.visitEn;
    return isUr ? sub.quickAnswers.chargesUr : sub.quickAnswers.chargesEn;
  };

  const handleAddPhotos = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const input = e.currentTarget;
    const incoming = Array.from(input.files || []);
    if (incoming.length === 0) {
      input.value = '';
      return;
    }
    setSubmitError('');
    setPhotoSaveNotice('');
    const remaining = Math.max(0, MAX_JOB_REQUEST_PHOTOS - photos.length);
    if (remaining === 0) {
      input.value = '';
      setPhotoSaveNotice(
        isUr
          ? `Zyada se zyada ${MAX_JOB_REQUEST_PHOTOS} photos laga sakte hain.`
          : `You can attach up to ${MAX_JOB_REQUEST_PHOTOS} photos.`
      );
      return;
    }
    const chosen = incoming.slice(0, remaining);
    if (incoming.length > remaining) {
      setPhotoSaveNotice(
        isUr
          ? `Sirf ${MAX_JOB_REQUEST_PHOTOS} photos li gayi hain.`
          : `Only the first ${MAX_JOB_REQUEST_PHOTOS} photos were attached.`
      );
    }

    setIsPreparingPhotos(true);
    const prepared: PhotoPreviewItem[] = [];
    const invalidNames: string[] = [];
    try {
      for (let i = 0; i < chosen.length; i++) {
        const file = chosen[i];
        const idx = photos.length + i;
        if (!isSupportedJobImageFile(file)) {
          console.warn('[LahoreTask][PhotoPrepare] Rejected non-image file', {
            name: file.name,
            type: file.type || 'unknown',
            size: file.size,
          });
          invalidNames.push(file.name || `File ${idx + 1}`);
          continue;
        }
        const perPhotoDraftBudget = 105 * 1024;
        let compressed: { dataUrl: string; sizeKB: number } | null = null;
        try {
          const direct = await compressPhotoForFirestore(file, idx, perPhotoDraftBudget).catch(
            () => null
          );
          if (direct && isValidImageDataUrl(direct.dataUrl)) {
            compressed = direct;
          } else {
            const result = await prepareJobPhotoForUpload(file, idx);
            if (result.previewUrl && result.previewUrl.startsWith('blob:')) {
              try {
                URL.revokeObjectURL(result.previewUrl);
              } catch {
                // ignore
              }
            }
            const afterPrepare = await compressPhotoForFirestore(
              result.file,
              idx,
              perPhotoDraftBudget
            ).catch(() => null);
            if (afterPrepare && isValidImageDataUrl(afterPrepare.dataUrl)) {
              compressed = afterPrepare;
            }
          }
        } catch (err) {
          console.error('[LahoreTask][PhotoPrepare] Compression error:', {
            name: file.name,
            type: file.type || 'unknown',
            size: file.size,
            reason: err instanceof Error ? err.message : String(err),
          });
        }

        if (!compressed && file.size <= 140 * 1024) {
          const rawDataUrl = await readFileAsDataUrlFallback(file);
          if (rawDataUrl && isValidImageDataUrl(rawDataUrl)) {
            compressed = {
              dataUrl: rawDataUrl,
              sizeKB: Math.round((rawDataUrl.length * 10) / 1024) / 10,
            };
          }
        }

        if (compressed && isValidImageDataUrl(compressed.dataUrl)) {
          prepared.push({
            id: `${Date.now()}-${i}-${Math.random().toString(36).slice(2, 6)}`,
            file,
            url: compressed.dataUrl,
            compressedDataUrl: compressed.dataUrl,
            sizeKB: compressed.sizeKB,
          });
        } else {
          invalidNames.push(file.name || `Photo ${idx + 1}`);
        }
      }
      if (prepared.length > 0) {
        const nextPhotos = [...photosRef.current, ...prepared].slice(0, MAX_JOB_REQUEST_PHOTOS);
        photosRef.current = nextPhotos;
        writeStoredHandymanDraftPhotos(nextPhotos, category.id);
        writeStoredHandymanFormDraft(
          {
            customerName,
            problemText,
            area,
            customArea,
            houseStreet,
            dateChoice,
            customDate,
            timeSlot,
            selectedSolarSubId: isSolar ? selectedSolarSubId || undefined : undefined,
            photos: toStoredDraftPhotos(nextPhotos),
          },
          category.id
        );
        setPhotos(nextPhotos);
      }
      if (invalidNames.length > 0) {
        showSubmitError(
          isUr
            ? `In photos ko save nahi kiya ja saka (chhoti JPG, PNG ya WebP chunein): ${invalidNames.join(', ')}.`
            : `These photos could not be converted for saving. Please choose valid JPG, PNG, or WebP images: ${invalidNames.join(', ')}.`
        );
      }
    } finally {
      input.value = '';
      setIsPreparingPhotos(false);
    }
  };

  const handleRemovePhoto = (id: string) => {
    const target = photosRef.current.find((p) => p.id === id);
    if (target && target.url.startsWith('blob:')) {
      URL.revokeObjectURL(target.url);
    }
    const nextPhotos = photosRef.current.filter((p) => p.id !== id);
    photosRef.current = nextPhotos;
    setPhotos(nextPhotos);
    const storedNext = toStoredDraftPhotos(nextPhotos);
    writeStoredHandymanDraftPhotos(storedNext, category.id);
    writeStoredHandymanFormDraft(
      {
        customerName,
        problemText,
        area,
        customArea,
        houseStreet,
        dateChoice,
        customDate,
        timeSlot,
        selectedSolarSubId: isSolar ? selectedSolarSubId || undefined : undefined,
        photos: storedNext,
        allowEmptyPhotos: true,
      },
      category.id
    );
  };

  const stopRecordingStream = () => {
    if (recordingTimerRef.current) {
      window.clearInterval(recordingTimerRef.current);
      recordingTimerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
  };

  const handleToggleVoiceRecord = async () => {
    setVoiceError('');
    if (isRecording) {
      try {
        mediaRecorderRef.current?.stop();
      } catch {
        stopRecordingStream();
        setIsRecording(false);
      }
      return;
    }

    if (typeof window === 'undefined' || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setVoiceError(
        isUr
          ? 'Is browser mein voice recording support nahi hai. Meharbani kar ke apna masla likhein.'
          : 'Voice recording is not supported on this browser. Please type your problem.'
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      mediaChunksRef.current = [];
      const recorder = new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          mediaChunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = () => {
        const mime = recorder.mimeType || 'audio/webm';
        const blob = new Blob(mediaChunksRef.current, { type: mime });
        if (blob.size > 0) {
          if (voiceUrl) URL.revokeObjectURL(voiceUrl);
          const nextUrl = URL.createObjectURL(blob);
          setVoiceBlob(blob);
          setVoiceUrl(nextUrl);
          setVoiceDurationSec(Math.max(1, recordingSec));
        }
        stopRecordingStream();
        setIsRecording(false);
      };

      setRecordingSec(0);
      setIsRecording(true);
      recorder.start();
      recordingTimerRef.current = window.setInterval(() => {
        setRecordingSec((s) => {
          if (s >= 60) {
            try {
              recorder.stop();
            } catch {
              // ignore
            }
            return 60;
          }
          return s + 1;
        });
      }, 1000);
    } catch {
      stopRecordingStream();
      setIsRecording(false);
      setVoiceError(
        isUr
          ? 'Mic ki ijazat nahi mili. Browser settings mein mic allow karein ya masla likhein.'
          : 'Microphone permission denied. Please allow mic access or type your problem.'
      );
    }
  };

  const handleClearVoiceNote = () => {
    if (voiceUrl) URL.revokeObjectURL(voiceUrl);
    setVoiceBlob(null);
    setVoiceUrl(null);
    setVoiceDurationSec(0);
    setRecordingSec(0);
  };

  const handleQuickPostSubmit = async (e?: React.SyntheticEvent) => {
    e?.preventDefault();
    e?.stopPropagation();
    if (isSubmittingRef.current) return;
    setSubmitError('');
    setSubmitSuccess('');

    const nowMs = Date.now();
    setPktNowMs(nowMs);

    console.info('[LahoreTask][JobPost] Submit clicked', {
      hasCurrentUser: Boolean(currentUser),
      userId: currentUser?.id || null,
      authUid: auth.currentUser?.uid || null,
      area,
      customArea: area === 'Other' ? customArea : '',
      dateChoice,
      timeSlot,
      photosCount: photos.length,
      problemLen: problemText.trim().length,
    });

    const trimmed = problemText.trim();
    if (trimmed.length < 3 && !voiceBlob && !(isSolar && selectedSolarSub)) {
      showSubmitError(
        isUr
          ? isSolar
            ? 'Meharbani kar ke upar se koi Solar service chunein ya tafseel likhein.'
            : 'Meharbani kar ke apna masla likhein ya voice note record karein.'
          : isSolar
          ? 'Please select a Solar service above or describe what you need.'
          : 'Please write your problem or record a voice note.'
      );
      return;
    }

    const trimmedCustomerName = customerName.trim().replace(/\s+/g, ' ');
    if (trimmedCustomerName.length < 2) {
      showSubmitError(
        isUr ? 'Meharbani kar ke apna naam likhein.' : 'Please enter your name.'
      );
      return;
    }
    if (trimmedCustomerName.length > 32) {
      showSubmitError(
        isUr
          ? 'Naam 32 harf ya us se kam hona chahiye.'
          : 'Name must be 32 characters or fewer.'
      );
      return;
    }

    const trimmedStreet = houseStreet.trim();
    const isOtherArea = area === 'Other';
    let resolvedArea = area.trim();
    if (!resolvedArea) {
      showSubmitError(
        isUr
          ? 'Barah-e-karam apna ilaqa aur poora pata darj karein.'
          : 'Please select your area and enter your complete address.'
      );
      return;
    }
    if (isOtherArea) {
      const areaCheck = validateCustomBookingArea(customArea);
      if (!areaCheck.valid) {
        showSubmitError(isUr ? areaCheck.errorUr : areaCheck.errorEn);
        return;
      }
      resolvedArea = areaCheck.value;
    }
    const fullAddrCheck = validateFullHouseStreetAddress(trimmedStreet, resolvedArea, isUr);
    if (!fullAddrCheck.valid) {
      showSubmitError(
        fullAddrCheck.error ||
          (isUr
            ? 'Baraye meharbani poora pata likhein (ghar number, gali, block).'
            : 'Please enter your full address (house number, street, block).')
      );
      return;
    }
    const combinedAddress = buildCombinedAddress(trimmedStreet, resolvedArea);
    if (combinedAddress.length > 200) {
      showSubmitError(
        isUr
          ? `Pata bohat lamba hai (${combinedAddress.length}/200 harf). Barah-e-karam 200 harf ya kam likhein.`
          : `Address is too long (${combinedAddress.length}/200 characters). Please shorten it to 200 characters or fewer.`
      );
      return;
    }

    const statePhotos = toStoredDraftPhotos(photosRef.current);
    const storedPhotosForDraft =
      statePhotos.length > 0 ? statePhotos : readStoredHandymanDraftPhotos(category.id);
    const buildPendingLoginDraft = (pendingConfirm: boolean): PendingHandymanJobDraft => ({
      categoryId: category.id,
      customerName: trimmedCustomerName,
      problemText,
      area,
      customArea: isOtherArea ? resolvedArea : '',
      houseStreet,
      dateChoice,
      customDate,
      timeSlot,
      selectedSolarSubId: isSolar ? selectedSolarSubId || undefined : undefined,
      pendingConfirm,
      photos: storedPhotosForDraft,
    });

    const saveActiveDraftSnapshot = (pendingConfirm: boolean): PendingHandymanJobDraft => {
      const nextDraft = buildPendingLoginDraft(pendingConfirm);
      writePendingLoginBookingDraft(nextDraft);
      if (storedPhotosForDraft.length > 0) {
        writeStoredHandymanDraftPhotos(storedPhotosForDraft, category.id);
      }
      writeStoredHandymanFormDraft(
        {
          customerName: trimmedCustomerName,
          problemText,
          area,
          customArea: isOtherArea ? resolvedArea : '',
          houseStreet,
          dateChoice,
          customDate,
          timeSlot,
          selectedSolarSubId: isSolar ? selectedSolarSubId || undefined : undefined,
          photos: storedPhotosForDraft.length > 0 ? storedPhotosForDraft : undefined,
        },
        category.id
      );
      return nextDraft;
    };

    const resolvedIsoDatePre =
      dateChoice === 'today'
        ? getKarachiDateOffset(0, nowMs)
        : dateChoice === 'tomorrow'
        ? getKarachiDateOffset(1, nowMs)
        : customDate || getKarachiDateOffset(2, nowMs);

    if (isTimeSlotPassedForDate(resolvedIsoDatePre, timeSlot, 'booking', nowMs)) {
      const nextSameDay = getFirstValidSlot(resolvedIsoDatePre, isUr, nowMs);
      if (nextSameDay) {
        setTimeSlot(nextSameDay);
      } else {
        setDateChoice('tomorrow');
        const nextTomorrow = getFirstValidSlot(
          getKarachiDateOffset(1, nowMs),
          isUr,
          nowMs
        );
        if (nextTomorrow) setTimeSlot(nextTomorrow);
      }
      showSubmitError(
        isUr
          ? `Ye waqt guzar chuka hai (${formatKarachiTime12h(nowMs)}). Agla time ya kal chunein.`
          : `This time slot has passed (${formatKarachiTime12h(nowMs)}). Please choose a later time or tomorrow.`
      );
      return;
    }

    if (isEditingFromSummary && !showPendingConfirmSummary) {
      saveActiveDraftSnapshot(true);
      setIsEditingFromSummary(false);
      setShowPendingConfirmSummary(true);
      return;
    }

    if (!currentUser) {
      const draft = saveActiveDraftSnapshot(true);
      onRequireLogin?.(draft);
      return;
    }

    // Always show Confirm Summary first even when already logged in — NEVER write to Firestore on "Get Rates".
    if (!showPendingConfirmSummary) {
      saveActiveDraftSnapshot(true);
      setIsEditingFromSummary(false);
      setShowPendingConfirmSummary(true);
      return;
    }

    if (typeof auth.authStateReady === 'function') {
      await auth.authStateReady();
    }
    if (!auth.currentUser?.uid || auth.currentUser.uid !== currentUser.id) {
      console.error('[LahoreTask][JobPost] auth.currentUser missing or mismatched.', {
        authUid: auth.currentUser?.uid || null,
        currentUserId: currentUser.id,
      });
      showSubmitError(
        isUr
          ? 'Login session tayyar nahi hua ya account tabdeel hua hai. Dobara Google se login karein.'
          : 'Your sign-in session is not ready or changed. Please sign in again.'
      );
      const draft = buildPendingLoginDraft(true);
      writePendingLoginBookingDraft(draft);
      if (storedPhotosForDraft.length > 0) {
        writeStoredHandymanDraftPhotos(storedPhotosForDraft, category.id);
      }
      writeStoredHandymanFormDraft(
        {
          customerName: trimmedCustomerName,
          problemText,
          area,
          customArea: isOtherArea ? resolvedArea : '',
          houseStreet,
          dateChoice,
          customDate,
          timeSlot,
          photos: storedPhotosForDraft.length > 0 ? storedPhotosForDraft : undefined,
        },
        category.id
      );
      onRequireLogin?.(draft);
      return;
    }

    const resolvedIsoDate =
      dateChoice === 'today'
        ? getKarachiDateOffset(0, nowMs)
        : dateChoice === 'tomorrow'
        ? getKarachiDateOffset(1, nowMs)
        : customDate || getKarachiDateOffset(2, nowMs);

    if (isTimeSlotPassedForDate(resolvedIsoDate, timeSlot, 'booking', nowMs)) {
      const nextSameDay = getFirstValidSlot(resolvedIsoDate, isUr, nowMs);
      if (nextSameDay) {
        setTimeSlot(nextSameDay);
      } else {
        setDateChoice('tomorrow');
        const nextTomorrow = getFirstValidSlot(
          getKarachiDateOffset(1, nowMs),
          isUr,
          nowMs
        );
        if (nextTomorrow) setTimeSlot(nextTomorrow);
      }
      console.warn('[LahoreTask][JobPost] Blocked past PKT slot', {
        pktNow: formatKarachiTime12h(nowMs),
        resolvedIsoDate,
        timeSlot,
      });
      showSubmitError(
        isUr
          ? `Ye waqt guzar chuka hai (${formatKarachiTime12h(nowMs)}). Agla time ya kal chunein.`
          : `This time slot has passed (${formatKarachiTime12h(nowMs)}). Please choose a later time or tomorrow.`
      );
      return;
    }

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

    const detected = selectedSolarSub
      ? {
          id: selectedSolarSub.id,
          titleEn: selectedSolarSub.name,
          titleUr: selectedSolarSub.romanName,
          wasAutoDetected: true,
        }
      : detectServiceSubCategoryForCategory(trimmed, category);
    const issueTitle =
      selectedSolarSub && trimmed.length >= 3
        ? `${selectedSolarSub.name} — ${trimmed}`.slice(0, 72)
        : selectedSolarSub
        ? selectedSolarSub.name
        : trimmed.length >= 3
        ? trimmed.slice(0, 72)
        : isUr
        ? 'Awaz mein kaam ki darkhwast'
        : 'Voice note task request';
    const issueDescription =
      trimmed.length >= 3
        ? trimmed
        : selectedSolarSub
        ? `${selectedSolarSub.name} (${formatPKR(selectedSolarSub.price)})`
        : isUr
        ? 'Customer ne awaz (voice note) mein masla bataya hai. Sun kar rate dein.'
        : 'Customer explained the issue via voice note. Listen and submit your bid.';

    isSubmittingRef.current = true;
    setIsSubmitting(true);
    setPhotoSaveNotice('');
    try {
      const localPreviews = photos.map((p) => p.url);
      const created = await createServiceJobRequest({
        customerUid: auth.currentUser.uid,
        customerFullName: trimmedCustomerName,
        customerPhone: currentUser.phone,
        categoryId: category.id,
        subCategoryId: detected.id,
        subCategoryTitle: detected.titleEn,
        issueTitle,
        issueDescription,
        lahoreArea: resolvedArea,
        fullAddress: combinedAddress,
        preferredDate: resolvedDate,
        preferredTime: timeSlot,
        photoFiles: photos.map((p) => p.file || null),
        precompressedPhotos: photos.map((p) => p.compressedDataUrl || null),
        localPhotoPreviews: localPreviews,
        voiceNoteBlob: voiceBlob,
        voiceNoteDurationSec: voiceDurationSec,
        autoDetectedCategory: detected.wasAutoDetected,
      });

      // Only update App state and clear the form AFTER server confirmation
      onJobPosted?.(created);

      // Revoke any temporary local object URLs since created.photos holds real persisted data/HTTPS URLs
      photos.forEach((p) => {
        if (p.url.startsWith('blob:')) {
          try {
            URL.revokeObjectURL(p.url);
          } catch {
            // ignore
          }
        }
      });
      setPhotos([]);
      setProblemText('');
      setHouseStreet('');
      setArea('');
      setCustomArea('');
      setAreaSearchQuery('');
      setSelectedSolarSubId(null);
      setIsEditingFromSummary(false);
      setShowPendingConfirmSummary(false);
      setCustomerName(getInitialCustomerName(currentUser?.fullName));
      clearStoredHandymanFormDraft(category.id);
      clearPendingLoginBookingDraft();
      handleClearVoiceNote();

      if (created.photoSaveFailed) {
        setPhotoSaveNotice(
          isUr
            ? 'Photo save nahi ho saki, lekin aap ka kaam post ho gaya hai.'
            : 'Photo could not be saved, but your job is posted.'
        );
      } else {
        const photoNote =
          created.photos.length > 0
            ? isUr
              ? ` (${created.photos.length} photo save)`
              : ` (${created.photos.length} ${created.photos.length === 1 ? 'photo' : 'photos'} saved)`
            : '';
        setSubmitSuccess(
          isUr
            ? `Aap ka kaam (${created.referenceCode})${photoNote} Firestore mein save aur confirm ho gaya! Verified Partners chat mein offer bhejenge.`
            : `Your job (${created.referenceCode})${photoNote} is saved & verified in Firestore! Verified Partners will send rate offers in chat.`
        );
      }
      setPostedSuccessJob(created);
    } catch (err) {
      const readable = extractFirestoreErrorMessage(err);
      console.error('[LahoreTask][JobPost] UI caught submit error:', err);
      showSubmitError(`Firestore error posting job: ${readable}`);
    } finally {
      isSubmittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  const whatsappContext = selectedSubCategory
    ? isUr
      ? `Salam LahoreTask, mujhe ${selectedSubCategory.romanName} ke baray mein madad chahiye.`
      : `Salam LahoreTask, I need information about ${selectedSubCategory.name}.`
    : isUr
    ? `Salam LahoreTask, mujhe ${category.romanTitle} ke baray mein madad chahiye.`
    : `Salam LahoreTask, I need help with ${category.name}.`;

  // In-page Job Posted Success View — keeps TopBar (logo, language, Sign Out) and BottomTabBar visible
  if (postedSuccessJob) {
    return (
      <div className="max-w-lg mx-auto px-4 sm:px-6 py-8 sm:py-12 pb-28 md:pb-12">
        <div
          role="status"
          aria-live="polite"
          aria-labelledby="handyman-job-posted-title"
          className="w-full rounded-2xl bg-[#0B0D13] border-2 border-[#D4AF37]/60 shadow-2xl p-6 sm:p-7 text-center space-y-5"
        >
          <div className="w-14 h-14 rounded-full bg-emerald-950/90 border border-emerald-500/50 flex items-center justify-center mx-auto">
            <CheckCircle2 className="w-8 h-8 text-emerald-400" />
          </div>
          <div className="space-y-1.5">
            <h1
              id="handyman-job-posted-title"
              className="font-display text-xl sm:text-2xl font-extrabold text-white"
            >
              {isUr ? 'Aap Ka Kaam Post Ho Gaya!' : 'Job Posted Successfully!'}
            </h1>
            <p className="text-xs sm:text-sm text-slate-300">
              {isUr
                ? 'Aap ke ilaqay ke CNIC-Verified Partners ab aap ke kaam ke liye bids de sakte hain.'
                : 'CNIC-Verified Partners in your area can now submit bids for your task.'}
            </p>
          </div>
          <div className="rounded-xl bg-[#131620] border border-[#D4AF37]/30 p-3.5 text-left space-y-2 text-xs sm:text-sm">
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-400">{isUr ? 'Order ID' : 'Order ID'}</span>
              <span className="font-extrabold text-[#F4E4B0] tabular-nums">
                {postedSuccessJob.referenceCode}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-400">{isUr ? 'Category' : 'Category'}</span>
              <span className="font-bold text-white text-right">
                {postedSuccessJob.subCategoryTitle}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-400">{isUr ? 'Area' : 'Area'}</span>
              <span className="font-bold text-white text-right">
                {formatAreaOptionLabel(postedSuccessJob.lahoreArea, language)}
              </span>
            </div>
            {(postedSuccessJob.fullAddress || postedSuccessJob.address) && (
              <div className="flex items-start justify-between gap-3">
                <span className="text-slate-400 shrink-0">{isUr ? 'Address' : 'Address'}</span>
                <span className="font-semibold text-white text-right break-words">
                  {postedSuccessJob.fullAddress || postedSuccessJob.address}
                </span>
              </div>
            )}
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-400">{isUr ? 'Waqt' : 'Slot'}</span>
              <span className="font-semibold text-slate-200 tabular-nums text-right">
                {formatPreferredDateDisplay(postedSuccessJob.preferredDate, language)} ·{' '}
                {formatPreferredTimeDisplay(postedSuccessJob.preferredTime, language)}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-400">{isUr ? 'Photos Save' : 'Photos Saved'}</span>
              <span className="font-bold text-emerald-300 tabular-nums">
                {postedSuccessJob.photos.length}
              </span>
            </div>
          </div>
          {postedSuccessJob.photoSaveFailed && (
            <p className="rounded-lg bg-amber-950/45 border border-amber-400/40 px-3 py-2 text-xs text-amber-200 font-medium">
              {isUr
                ? 'Photo save nahi ho saki, lekin aap ka kaam post ho gaya hai.'
                : 'Photo could not be saved, but your job is posted.'}
            </p>
          )}
          <div className="space-y-3 pt-1">
            <div className="flex flex-col gap-1">
              <button
                type="button"
                onClick={() => {
                  setPostedSuccessJob(null);
                  onOpenBookings?.();
                }}
                className="w-full min-h-[48px] px-5 rounded-xl bg-[#D4AF37] hover:bg-[#E5C76B] text-[#09090B] text-sm font-extrabold cursor-pointer transition-colors"
              >
                {isUr ? 'Partners Ke Rates Dekhein' : 'View Partner Rates'}
              </button>
              <p className="text-[11px] text-[#F4E4B0]/85 text-center leading-tight">
                {isUr
                  ? 'Verified partners ke rates yahan ayen ge'
                  : 'Verified partner offers will appear here'}
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div className="flex flex-col gap-1">
                <button
                  type="button"
                  onClick={() => {
                    setPostedSuccessJob(null);
                    onBackToHome();
                  }}
                  className="w-full min-h-[46px] px-4 rounded-xl bg-[#131620] border border-[#D4AF37]/45 hover:border-[#D4AF37] text-[#F4E4B0] text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer transition-colors"
                >
                  <Home className="w-4 h-4 shrink-0" />
                  <span>{isUr ? 'Home' : 'Home'}</span>
                </button>
              </div>
              <div className="flex flex-col gap-1">
                <button
                  type="button"
                  onClick={() => setPostedSuccessJob(null)}
                  className="w-full min-h-[46px] px-4 rounded-xl bg-[#131620] border border-white/15 hover:border-[#D4AF37]/50 text-slate-200 text-sm font-bold cursor-pointer transition-colors"
                >
                  {isUr ? 'Baad Mein Dekhoon Ga' : 'View Later'}
                </button>
                <p className="text-[11px] text-slate-400 text-center leading-tight">
                  {isUr ? 'Booking My Bookings mein save hai' : 'Saved in My Bookings'}
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // Sub-category Detail View (When user taps one of the 8 optional cards)
  if (selectedSubCategory) {
    const SubIcon = getSubCategoryIcon(selectedSubCategory.id);
    const subTitle = isUr ? selectedSubCategory.romanName : selectedSubCategory.name;
    const subSubtitle = isUr ? selectedSubCategory.romanSubtitle : selectedSubCategory.subtitle;

    return (
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-10 py-5 sm:py-8 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => {
              setSelectedSubCatId(null);
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            className="inline-flex items-center gap-2 min-h-[44px] text-sm font-semibold text-slate-300 hover:text-[#D4AF37] cursor-pointer transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>
              {isUr
                ? 'Wapis Handyman Page Par Jayein'
                : 'Back to Handyman & Home Services'}
            </span>
          </button>

          <a
            href={buildOfficialWhatsappSupportUrl(whatsappContext)}
            target="_blank"
            rel="noreferrer"
            className="min-h-[40px] px-4 py-2 rounded-xl bg-emerald-600/20 border border-emerald-500/45 hover:bg-emerald-600/30 text-xs font-bold text-emerald-300 inline-flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors"
          >
            <MessageCircle className="w-4 h-4" />
            <span>
              {isUr ? 'Official WhatsApp Madad' : 'Official WhatsApp Support'}
            </span>
          </a>
        </div>

        <section className="rounded-2xl overflow-hidden bg-[#0B0D13] border border-[#D4AF37]/35 grid grid-cols-1 lg:grid-cols-12 items-stretch">
          <div
            className={`${
              selectedSubCategory.image ? 'lg:col-span-7' : 'lg:col-span-12'
            } p-5 sm:p-8 flex flex-col justify-between gap-4`}
          >
            <div>
              <p className="text-xs font-bold tracking-wider uppercase text-[#D4AF37] mb-1.5">
                {selectedSubCategory.index}.{' '}
                {isUr ? 'Handyman Aur Ghar Ke Kaam' : 'Handyman & Home Services'}
              </p>
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-xl bg-[#D4AF37]/15 border border-[#D4AF37]/40 flex items-center justify-center shrink-0">
                  <SubIcon className="w-5 h-5 text-[#D4AF37]" />
                </div>
                <h1 className="font-display text-2xl sm:text-3xl font-bold text-white leading-tight [text-wrap:balance]">
                  {subTitle}
                </h1>
              </div>
              <p className="mt-3 text-sm sm:text-base text-slate-300 leading-relaxed max-w-2xl">
                {subSubtitle}
              </p>
              <div className="mt-3 flex flex-wrap items-center gap-2.5 text-xs text-slate-300">
                <span className="font-bold text-[#F4E4B0] tabular-nums">
                  {isUr
                    ? `${formatPKR(selectedSubCategory.startingPrice)} Se Shuru · Final rate partner ki bid / inspection se tay hoga`
                    : `From ${formatPKR(selectedSubCategory.startingPrice)} · Final rate will be decided by partner bid / inspection`}
                </span>
                <span aria-hidden="true">·</span>
                <VerifiedBadge language={language} />
              </div>
            </div>

            <div className="pt-4 border-t border-white/10 space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                {[
                  { id: 'scope' as const, label: isUr ? 'Kaam kya hai?' : 'What is the work?' },
                  { id: 'visit' as const, label: isUr ? 'Visit kab hogi?' : 'When will you visit?' },
                  { id: 'charges' as const, label: isUr ? 'Charges kitne hain?' : 'What are the charges?' },
                ].map((btn) => (
                  <button
                    key={btn.id}
                    type="button"
                    onClick={() => setActiveQuickQuestion(btn.id)}
                    className={`min-h-[38px] px-3.5 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
                      activeQuickQuestion === btn.id
                        ? 'bg-[#D4AF37] text-[#09090B]'
                        : 'bg-[#131620] text-[#F4E4B0] border border-[#D4AF37]/35 hover:border-[#D4AF37]'
                    }`}
                  >
                    {btn.label}
                  </button>
                ))}
              </div>
              <p className="text-xs sm:text-sm text-slate-200 leading-relaxed rounded-xl bg-[#131620] border border-white/10 px-4 py-3">
                {getQuickAnswerText(selectedSubCategory, activeQuickQuestion)}
              </p>
            </div>
          </div>

          {selectedSubCategory.image && (
            <div className="lg:col-span-5 relative min-h-[200px] lg:min-h-[260px]">
              <ResilientImage
                src={selectedSubCategory.image}
                alt={subTitle}
                fallbackTitle={subTitle}
                className="w-full h-full object-cover"
              />
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#0B0D13]/70 via-transparent to-transparent lg:bg-gradient-to-r lg:from-[#0B0D13]/60 lg:via-transparent lg:to-transparent"
              />
            </div>
          )}
        </section>

        {/* Top Bidding CTA inside every sub-category */}
        <div className="rounded-2xl bg-gradient-to-r from-[#171308] via-[#131620] to-[#0B0D13] border border-[#D4AF37]/50 p-4 sm:p-5 flex flex-col gap-2.5 shadow-[0_8px_24px_rgba(212,175,55,0.12)]">
          <button
            type="button"
            onClick={() => {
              if (!currentUser && onRequireLogin) {
                onRequireLogin();
                return;
              }
              setIsPostJobOpen(true);
            }}
            className="w-full min-h-[52px] px-5 py-3 rounded-xl bg-[#D4AF37] hover:bg-[#E5C76B] active:scale-[0.99] text-[#09090B] text-sm sm:text-base font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer transition-all shadow-[0_6px_20px_rgba(212,175,55,0.28)]"
          >
            <span>
              {isUr
                ? 'Is Kaam Ke Liye Rate Lagwayein (Bidding)'
                : 'Request Bids for This Job'}
            </span>
            <ArrowRight className="w-4 h-4 shrink-0" />
          </button>
          <p className="text-[11px] sm:text-xs text-slate-300 text-center leading-relaxed">
            {isUr
              ? 'Aap ka number share nahi hoga. Paisa Escrow mein safe rahe ga.'
              : 'Your number will not be shared. Money stays safe in Escrow.'}
          </p>
        </div>

        {bidNotice && (
          <div className="rounded-xl bg-emerald-950/50 border border-emerald-500/40 px-4 py-3 text-xs text-emerald-200 font-semibold">
            {bidNotice}
          </div>
        )}

        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-display text-xl sm:text-2xl font-bold text-white">
            {isUr ? 'Apni Service Chunein' : 'Choose Your Service'}
          </h2>
          <span className="text-xs text-[#D4AF37] tabular-nums font-semibold">
            {isUr
              ? `${HANDYMAN_MAX_ITEMS_PER_SUBCATEGORY} mein se ${visibleServices.length} kaam · SHURU WALA RATE`
              : `${visibleServices.length} / ${HANDYMAN_MAX_ITEMS_PER_SUBCATEGORY} items · Starting Price`}
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {visibleServices.map((service) => {
            const serviceTitle = isUr ? service.romanName : service.name;
            const serviceDesc = isUr ? service.romanDescription : service.description;
            const serviceDuration = isUr
              ? service.romanDuration || service.duration
              : service.duration;
            const serviceHighlights = isUr
              ? service.romanHighlights || service.highlights
              : service.highlights;

            return (
              <article
                key={service.id}
                className="bg-[#0B0D13] rounded-2xl border border-[#D4AF37]/25 hover:border-[#D4AF37]/65 p-5 flex flex-col justify-between transition-colors"
              >
                <div>
                  <div className="flex items-start justify-between gap-4">
                    <h3 className="text-lg font-bold text-white leading-snug">
                      {serviceTitle}
                    </h3>
                    <div className="text-right shrink-0">
                      <span className="block text-[10px] font-semibold uppercase text-slate-400">
                        {isUr ? 'SHURU WALA RATE' : 'Starting Price'}
                      </span>
                      <span className="text-xl font-bold text-[#F4E4B0] tabular-nums">
                        {formatPKR(service.price)}
                      </span>
                    </div>
                  </div>

                  <p className="mt-1.5 text-[11px] font-semibold text-amber-300">
                    {isUr
                      ? `${formatPKR(service.price)} Se Shuru · Final rate partner ki bid / inspection se tay hoga`
                      : `From ${formatPKR(service.price)} · Final rate will be decided by partner bid / inspection`}
                  </p>

                  <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-slate-300">
                    <span className="inline-flex items-center gap-1.5">
                      <Clock className="w-3.5 h-3.5 text-[#D4AF37]" />
                      <span>{serviceDuration}</span>
                    </span>
                  </div>

                  <p className="mt-2.5 text-sm text-slate-300 leading-relaxed">
                    {serviceDesc}
                  </p>

                  <ul className="mt-3 space-y-1.5 border-t border-white/10 pt-3">
                    {serviceHighlights.map((item) => (
                      <li
                        key={item}
                        className="flex items-center gap-2 text-xs sm:text-sm text-slate-200"
                      >
                        <Check className="w-4 h-4 text-[#D4AF37] shrink-0" />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="mt-5 pt-4 border-t border-white/10 flex flex-wrap items-center justify-between gap-3">
                  <span className="text-xs text-slate-400">
                    {isUr
                      ? '20% Escrow advance, baqi 80% kaam ke baad'
                      : 'Pay 20% advance in Escrow, remaining 80% after work'}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      if (!currentUser && onRequireLogin) {
                        onRequireLogin();
                        return;
                      }
                      setIsPostJobOpen(true);
                    }}
                    className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#D4AF37] hover:bg-[#E5C76B] active:scale-[0.98] text-[#09090B] text-xs sm:text-sm font-extrabold inline-flex items-center gap-2 cursor-pointer transition-all whitespace-nowrap shrink-0"
                  >
                    <span>{isUr ? 'Chat & Rate Offer Mangwayein' : 'Chat & Get Offers'}</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              </article>
            );
          })}
        </div>

        <PostJobRequestModal
          isOpen={isPostJobOpen}
          currentUser={currentUser}
          category={category}
          defaultSubCategoryId={selectedSubCategory.id}
          language={language}
          onClose={() => setIsPostJobOpen(false)}
          onRequireLogin={() => onRequireLogin?.()}
          onCreated={(created) => {
            onJobPosted?.(created);
            setPostedSuccessJob(created as ServiceJobRequest & { photoSaveFailed?: boolean });
            const photoNote =
              created.photos.length > 0
                ? isUr
                  ? ` (${created.photos.length} photo save)`
                  : ` (${created.photos.length} ${created.photos.length === 1 ? 'photo' : 'photos'} saved)`
                : '';
            setBidNotice(
              isUr
                ? `Aap ka kaam (${created.referenceCode})${photoNote} Firestore mein save aur confirm ho gaya! Booking tab mein track karein.`
                : `Your job (${created.referenceCode})${photoNote} is saved & verified in Firestore! Track it in Bookings.`
            );
          }}
        />
      </div>
    );
  }

  // Main Handyman View: "SEEDHA MASLA LIKHO" big simple box at the very top
  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-10 py-5 sm:py-8 space-y-7">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBackToHome}
          className="inline-flex items-center gap-2 min-h-[44px] text-sm font-semibold text-slate-300 hover:text-[#D4AF37] cursor-pointer transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>{isUr ? 'Home Par Wapis Jayein' : 'Back to Home'}</span>
        </button>

        <a
          href={buildOfficialWhatsappSupportUrl(whatsappContext)}
          target="_blank"
          rel="noreferrer"
          className="min-h-[40px] px-4 py-2 rounded-xl bg-emerald-600/20 border border-emerald-500/45 hover:bg-emerald-600/30 text-xs font-bold text-emerald-300 inline-flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors"
        >
          <MessageCircle className="w-4 h-4" />
          <span>
            {isUr
              ? 'Official WhatsApp Madad (9 AM – 9 PM)'
              : 'Official WhatsApp Support (9 AM – 9 PM)'}
          </span>
        </a>
      </div>

      {/* Solar only: Sub-services BEFORE the booking form (tap to select, highlighted when selected) */}
      {isSolar && (
        <section aria-label={isUr ? 'Solar service chunein' : 'Choose a Solar service'}>
          <div className="flex flex-wrap items-baseline justify-between gap-2 mb-3.5">
            <h2 className="font-display text-lg sm:text-2xl font-bold text-white">
              {isUr ? 'Solar Service Chunein' : 'Choose Your Solar Service'}
            </h2>
            <span className="text-xs text-[#D4AF37] font-semibold">
              {isUr ? 'Tap kar ke select karein' : 'Tap to select'}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            {category.subServices.map((sub) => {
              const title = isUr ? sub.romanName : sub.name;
              const subtitle = isUr ? sub.romanDescription : sub.description;
              const isSelected = selectedSolarSubId === sub.id;

              return (
                <button
                  key={sub.id}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => {
                    setSubmitError('');
                    setSelectedSolarSubId(sub.id);
                  }}
                  className={`group text-left rounded-2xl p-4 flex flex-col justify-between gap-3 transition-all active:scale-[0.99] cursor-pointer border-2 ${
                    isSelected
                      ? 'bg-[#1A160B] border-[#D4AF37] shadow-[0_0_24px_rgba(212,175,55,0.22)]'
                      : 'bg-[#0B0D13] border-[#D4AF37]/25 hover:border-[#D4AF37]/75'
                  }`}
                >
                  <div className="flex items-start gap-3">
                    <div
                      className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 transition-colors border ${
                        isSelected
                          ? 'bg-[#D4AF37] border-[#D4AF37] text-[#09090B]'
                          : 'bg-[#D4AF37]/15 border-[#D4AF37]/40 text-[#D4AF37] group-hover:bg-[#D4AF37]/25'
                      }`}
                    >
                      {isSelected ? (
                        <CheckCircle2 className="w-5 h-5" />
                      ) : (
                        <Sparkles className="w-5 h-5" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <h3
                        className={`font-display text-sm sm:text-base font-bold leading-snug transition-colors ${
                          isSelected
                            ? 'text-[#F4E4B0]'
                            : 'text-white group-hover:text-[#F4E4B0]'
                        }`}
                      >
                        {title}
                      </h3>
                      <p className="text-xs text-slate-400 mt-0.5 line-clamp-2 leading-relaxed">
                        {subtitle}
                      </p>
                    </div>
                  </div>

                  <div className="pt-2.5 border-t border-white/10 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <span className="text-[9px] font-semibold uppercase tracking-wide text-slate-400 block">
                        {isSelected
                          ? isUr
                            ? 'CHUNI GAYI SERVICE'
                            : 'Selected'
                          : isUr
                          ? 'Andazan Rate'
                          : 'Estimated Price'}
                      </span>
                      <span className="text-sm font-extrabold text-[#F4E4B0] tabular-nums block">
                        {formatPKR(sub.price)}
                      </span>
                    </div>
                    {isSelected ? (
                      <span className="px-2 py-0.5 rounded-lg bg-[#D4AF37] text-[#09090B] text-[10px] font-extrabold shrink-0">
                        {isUr ? 'Chuni Gayi' : 'Selected'}
                      </span>
                    ) : (
                      <ArrowRight className="w-4 h-4 text-[#D4AF37] shrink-0 group-hover:translate-x-0.5 transition-transform" />
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* PART 1: ONE BIG SIMPLE PROBLEM BOX (NO FORCED CATEGORY PICKER) */}
      <section className="rounded-3xl bg-gradient-to-br from-[#171308] via-[#0B0D13] to-[#0B0D13] border-2 border-[#D4AF37]/55 p-5 sm:p-8 shadow-[0_18px_48px_rgba(0,0,0,0.55),0_0_32px_rgba(212,175,55,0.12)]">
        <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
          <div>
            {(() => {
              const liveDetected = selectedSolarSub
                ? {
                    id: selectedSolarSub.id,
                    titleEn: selectedSolarSub.name,
                    titleUr: selectedSolarSub.romanName,
                    wasAutoDetected: true,
                  }
                : detectServiceSubCategoryForCategory(problemText.trim(), category);
              const headerServiceLabel = liveDetected.wasAutoDetected
                ? isUr
                  ? liveDetected.titleUr
                  : liveDetected.titleEn
                : isUr
                ? category.romanTitle
                : category.name;
              return (
                <p className="text-xs font-bold tracking-wider uppercase text-[#D4AF37] mb-1">
                  {liveDetected.wasAutoDetected
                    ? headerServiceLabel
                    : `${category.index}. ${headerServiceLabel}`}
                </p>
              );
            })()}
            <h1 className="font-display text-2xl sm:text-4xl font-extrabold text-white leading-tight [text-wrap:balance]">
              {isEditingFromSummary
                ? 'Booking Ki Tafseel Edit Karein'
                : category.id === 'solar'
                ? isUr
                  ? 'Solar Ka Kaam Batayein'
                  : 'What Solar Service Do You Need?'
                : category.id === 'rentals'
                ? isUr
                  ? 'Kaunsa Jora ya Jewellery Kiraye Par Chahiye?'
                  : 'What Dress or Jewellery Rental Do You Need?'
                : category.id === 'carwash'
                ? isUr
                  ? 'Gari Ki Safai Ka Kaam Likhein'
                  : 'What Car Wash Service Do You Need?'
                : isUr
                ? 'Kya Masla Hai?'
                : 'What is the problem?'}
            </h1>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {(problemText.trim() ||
              houseStreet.trim() ||
              area.trim() ||
              customArea.trim() ||
              photos.length > 0) && (
              <button
                type="button"
                onClick={() => resetFormToFresh(true)}
                className="min-h-[34px] px-3 rounded-xl bg-[#131620] border border-white/15 hover:border-[#D4AF37]/50 text-xs font-bold text-slate-200 hover:text-[#F4E4B0] inline-flex items-center gap-1.5 cursor-pointer transition-colors"
              >
                <X className="w-3.5 h-3.5" />
                <span>Saaf Karein</span>
              </button>
            )}
            <VerifiedBadge language={language} />
          </div>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            e.stopPropagation();
            void handleQuickPostSubmit(e);
          }}
          className="space-y-4"
        >
          {/* Big Text Box + Integrated Voice & Photo Controls */}
          <div className="rounded-2xl bg-[#131620] border border-[#D4AF37]/35 focus-within:border-[#D4AF37] p-4 space-y-3 transition-colors">
            <textarea
              rows={3}
              value={problemText}
              onChange={(e) => setProblemText(e.target.value)}
              placeholder={
                category.id === 'solar'
                  ? isUr
                    ? 'Maslan: 12 solar plates ki safai ya parindon se bachao jaali chahiye'
                    : 'e.g. Need pure-water wash for 12 solar panels on roof'
                  : category.id === 'rentals'
                  ? isUr
                    ? 'Maslan: Red bridal lehenga ya 1 Carat Gold Plated jewellery set kiraye par chahiye'
                    : 'e.g. Need bridal dress, groom sherwani, or 1 Carat Gold Plated jewellery rental'
                  : category.id === 'carwash'
                  ? isUr
                    ? 'Maslan: Honda Civic ki ghar par foam wash aur interior polish chahiye'
                    : 'e.g. Need mobile foam wash and interior vacuum for Honda Civic at home'
                  : isUr
                  ? 'Apna masla likhein, jaise nal tapak raha hai'
                  : 'Write your problem, example: tap is leaking'
              }
              className="w-full bg-transparent text-base sm:text-lg text-white placeholder:text-slate-400 focus:outline-none resize-none leading-relaxed"
            />

            {/* Voice Note Playback Preview */}
            {voiceUrl && (
              <div className="rounded-xl bg-[#0B0D13] border border-[#D4AF37]/40 p-3 flex flex-wrap items-center gap-3">
                <Mic className="w-4 h-4 text-[#D4AF37] shrink-0" />
                <audio controls src={voiceUrl} className="flex-1 min-w-[180px] h-9" />
                <span className="text-[11px] font-semibold text-[#F4E4B0] tabular-nums">
                  {voiceDurationSec}s
                </span>
                <button
                  type="button"
                  onClick={handleClearVoiceNote}
                  aria-label={isUr ? 'Voice note hatayein' : 'Remove voice note'}
                  className="p-2 rounded-lg bg-red-950/60 border border-red-500/40 text-red-300 hover:text-red-200 cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            )}

            {/* Photo Thumbnails Preview (Max 3, X remove, Tap to enlarge) */}
            {photos.length > 0 && (
              <div className="flex items-center gap-2.5 flex-wrap pt-1">
                {photos.map((photo, idx) => (
                  <div
                    key={photo.id}
                    className="relative w-20 h-20 rounded-xl overflow-hidden border border-[#D4AF37]/45 shrink-0 group"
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
                      className="w-full h-full cursor-pointer block"
                    >
                      <img
                        src={photo.url}
                        alt={`Problem ${idx + 1}`}
                        className="w-full h-full object-cover"
                      />
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        handleRemovePhoto(photo.id);
                      }}
                      aria-label={isUr ? 'Photo hatayein' : 'Remove photo'}
                      className="absolute top-1 right-1 z-10 w-7 h-7 rounded-full bg-black/85 text-white hover:bg-red-600 flex items-center justify-center cursor-pointer shadow-md"
                    >
                      <X className="w-3.5 h-3.5 pointer-events-none" />
                    </button>
                  </div>
                ))}
                <span className="text-xs font-bold text-[#F4E4B0] tabular-nums">
                  {photos.length} / {MAX_JOB_REQUEST_PHOTOS}
                </span>
              </div>
            )}

            {/* Speak & Add Photo Buttons inside same box */}
            <div className="pt-3 border-t border-white/10 flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => void handleToggleVoiceRecord()}
                  className={`min-h-[44px] px-4 py-2 rounded-xl text-xs sm:text-sm font-bold inline-flex items-center gap-2 cursor-pointer transition-colors ${
                    isRecording
                      ? 'bg-red-600 hover:bg-red-500 text-white animate-pulse'
                      : 'bg-[#0B0D13] border border-[#D4AF37]/45 hover:border-[#D4AF37] text-[#F4E4B0]'
                  }`}
                >
                  {isRecording ? (
                    <>
                      <Square className="w-4 h-4 fill-white" />
                      <span>
                        {isUr ? `Rokein (${recordingSec}s)` : `Stop (${recordingSec}s)`}
                      </span>
                    </>
                  ) : (
                    <>
                      <Mic className="w-4 h-4 text-[#D4AF37]" />
                      <span>{isUr ? 'Bol Kar Batayein' : 'Speak'}</span>
                    </>
                  )}
                </button>

                <label
                  htmlFor="handyman-photo-upload"
                  className={`relative min-h-[44px] px-4 py-2 rounded-xl bg-[#0B0D13] border border-[#D4AF37]/45 hover:border-[#D4AF37] text-[#F4E4B0] text-xs sm:text-sm font-bold inline-flex items-center gap-2 transition-colors ${
                    photos.length >= MAX_JOB_REQUEST_PHOTOS || isPreparingPhotos
                      ? 'opacity-45 cursor-not-allowed'
                      : 'cursor-pointer active:scale-[0.98]'
                  }`}
                >
                  {isPreparingPhotos ? (
                    <Loader2 className="w-4 h-4 text-[#D4AF37] animate-spin" />
                  ) : (
                    <Camera className="w-4 h-4 text-[#D4AF37]" />
                  )}
                  <span>
                    {isPreparingPhotos
                      ? isUr
                        ? 'Taiyyar ho rahi hain...'
                        : 'Preparing...'
                      : isUr
                      ? 'Photo Lagao'
                      : 'Add Photo'}
                  </span>
                  <span className="text-[11px] text-slate-400 tabular-nums">
                    ({photos.length}/{MAX_JOB_REQUEST_PHOTOS})
                  </span>
                  <input
                    id="handyman-photo-upload"
                    type="file"
                    accept={ACCEPTED_JOB_IMAGE_TYPES}
                    multiple
                    disabled={photos.length >= MAX_JOB_REQUEST_PHOTOS || isPreparingPhotos}
                    onChange={(ev) => void handleAddPhotos(ev)}
                    className="sr-only"
                  />
                </label>
              </div>

              {(problemText.trim().length >= 3 || selectedSolarSub) && (
                <span className="text-[11px] font-semibold text-emerald-300">
                  {selectedSolarSub
                    ? isUr
                      ? `Chuni gayi service: ${selectedSolarSub.romanName} (${formatPKR(selectedSolarSub.price)})`
                      : `Selected: ${selectedSolarSub.name} (${formatPKR(selectedSolarSub.price)})`
                    : isUr
                    ? `Category: ${detectedCategory.titleUr}`
                    : `Auto-detected: ${detectedCategory.titleEn}`}
                </span>
              )}
            </div>

            {voiceError && (
              <p className="text-xs text-amber-300 font-medium">{voiceError}</p>
            )}
          </div>

          {/* Today / Tomorrow / Choose Date + Time */}
          <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
            <div className="md:col-span-7">
              <label className="flex items-center gap-1.5 text-xs font-bold text-[#F4E4B0] mb-1.5">
                <Calendar className="w-3.5 h-3.5 text-[#D4AF37]" />
                <span>{isUr ? 'Kab Aana Hai?' : 'When?'}</span>
              </label>
              <div className="grid grid-cols-3 gap-2">
                {[
                  { id: 'today' as const, en: allTodaySlotsPassed ? 'Today (Passed)' : 'Today', ur: allTodaySlotsPassed ? 'Aaj (Guzar gaya)' : 'Aaj', disabled: allTodaySlotsPassed },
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
                {(isUr ? activeSlotsUr : activeSlotsEn)
                  .filter((slot) => {
                    if (!isSolar) {
                      const isUrgentOption =
                        slot === TIME_SLOTS_EN[0] || slot === TIME_SLOTS_UR[0];
                      if (isUrgentOption && activeDateIso !== todayIsoPkt) {
                        return false;
                      }
                    }
                    return true;
                  })
                  .map((slot) => {
                    const isPassed = isTimeSlotPassedForDate(activeDateIso, slot, 'booking', pktNowMs);
                    return (
                      <option key={slot} value={slot} disabled={isPassed}>
                        {isPassed
                          ? `${slot} (${isUr ? 'Guzar chuka' : 'Passed'})`
                          : slot}
                      </option>
                    );
                  })}
              </select>
              <p className="mt-1 text-[11px] text-slate-400 tabular-nums">
                {isUr
                  ? `Pakistan Waqt: ${pktClockLabel}`
                  : `Pakistan Time: ${pktClockLabel}`}
              </p>
              {isSolar && (
                <p className="mt-1 text-[11px] text-slate-400">
                  {isUr
                    ? 'Agar koi aur waqt chahiye to upar tafseel mein likh dein.'
                    : 'Need a different time? Write it in the description above.'}
                </p>
              )}
              {isTimeSlotPassedForDate(activeDateIso, timeSlot, 'booking', pktNowMs) && (
                <p className="mt-1 text-[11px] font-semibold text-amber-300">
                  {isUr
                    ? 'Ye waqt guzar chuka hai, agla time ya kal chunein'
                    : 'This time slot has passed. Please choose a later time or tomorrow.'}
                </p>
              )}
            </div>
          </div>

          {/* Required Your Name field */}
          <div className="rounded-xl bg-[#131620]/70 border border-[#D4AF37]/30 p-3.5 sm:p-4">
            <label
              htmlFor="handyman-customer-name"
              className="block text-xs sm:text-sm font-bold text-[#F4E4B0] mb-1.5"
            >
              {isUr ? 'Your name / آپ کا نام *' : 'Your name *'}
            </label>
            <input
              id="handyman-customer-name"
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

          {/* Required Full Address section before Get Rates button */}
          <div className="rounded-xl bg-[#131620]/70 border border-[#D4AF37]/30 p-3.5 sm:p-4 space-y-3">
            <div className="flex items-center gap-1.5 text-xs sm:text-sm font-bold text-[#F4E4B0]">
              <MapPin className="w-4 h-4 text-[#D4AF37] shrink-0" />
              <span>{isUr ? 'Poora Pata *' : 'Full Address *'}</span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
              <div className="md:col-span-7">
                <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                  {isUr ? 'Ghar Number / Gali / Block / Nishani *' : 'House / Street / Block / Landmark *'}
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
                {(() => {
                  const resolvedForCheck = area === 'Other' ? customArea.trim() : area.trim();
                  const mismatchedArea = detectMismatchedBareArea(houseStreet, resolvedForCheck);
                  if (!mismatchedArea) return null;
                  return (
                    <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-amber-950/50 border border-amber-500/45 px-2.5 py-1.5 text-[11px] font-semibold text-amber-200">
                      <span>
                        {isUr
                          ? `Address mein sirf area "${mismatchedArea}" likha hai — ghar number, gali aur block likhein.`
                          : `Address only contains area "${mismatchedArea}" — please enter house number, street and block.`}
                      </span>
                      <button
                        type="button"
                        onClick={() => setHouseStreet('')}
                        className="underline font-bold text-[#F4E4B0] cursor-pointer shrink-0"
                      >
                        {isUr ? 'Saaf Karein' : 'Clear'}
                      </button>
                    </div>
                  );
                })()}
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
                    placeholder={isUr ? 'Area search karein (maslan: Ichhra)...' : 'Search area (e.g. Ichhra)...'}
                    aria-label={isUr ? 'Area search karein' : 'Search area'}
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
                    <div
                      role="listbox"
                      aria-label="Matching Lahore areas"
                      className="mb-1.5 rounded-xl bg-[#131620] border border-[#D4AF37]/45 overflow-hidden shadow-lg"
                    >
                      {suggestions.map((opt) => (
                        <button
                          key={opt}
                          type="button"
                          role="option"
                          aria-selected={area === opt}
                          onClick={() => {
                            setSubmitError('');
                            setArea(opt);
                            if (opt !== 'Other') {
                              setCustomArea('');
                            }
                            setAreaSearchQuery('');
                          }}
                          className={`w-full px-3.5 py-2.5 text-left text-xs font-semibold flex items-center justify-between gap-2 border-b border-white/10 last:border-b-0 cursor-pointer transition-colors ${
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
                    if (nextVal !== 'Other') {
                      setCustomArea('');
                    }
                  }}
                  required
                  className="w-full min-h-[46px] px-3.5 rounded-xl bg-[#131620] border border-[#D4AF37]/30 text-sm font-semibold text-white focus:outline-none focus:border-[#D4AF37]"
                >
                  <option value="">{isUr ? 'Area / Society Chunein' : 'Select Area / Society'}</option>
                  {(() => {
                    const q = areaSearchQuery.trim().toLowerCase();
                    const filtered = HANDYMAN_ADDRESS_AREA_OPTIONS.filter((opt) => {
                      if (opt === 'Other') return true;
                      if (opt === area) return true;
                      if (!q) return true;
                      return opt.toLowerCase().includes(q);
                    });
                    return filtered.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ));
                  })()}
                </select>
              </div>
            </div>
            {area === 'Other' && (
              <div>
                <label
                  htmlFor="handyman-custom-area"
                  className="block text-xs font-bold text-[#F4E4B0] mb-1.5"
                >
                  {isUr ? 'Apna Area Likhein *' : 'Enter Your Area *'}
                </label>
                <input
                  id="handyman-custom-area"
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
                {/\d/.test(customArea) ? (
                  <p className="mt-1 text-xs font-semibold text-red-300">
                    {isUr
                      ? 'Area ke naam mein numbers ya phone number na likhein.'
                      : 'Please do not enter digits or phone numbers in the area name.'}
                  </p>
                ) : (
                  <p className="mt-1 text-xs text-slate-400">
                    {isUr
                      ? `Sirf area ka naam likhein (max ${CUSTOM_BOOKING_AREA_MAX_LENGTH} harf, number na likhein).`
                      : `Enter area name only (max ${CUSTOM_BOOKING_AREA_MAX_LENGTH} characters, no digits).`}
                  </p>
                )}
              </div>
            )}
            {houseStreet.trim() &&
              (area === 'Other' ? customArea.trim() : area.trim()) &&
              `${houseStreet.trim()}, ${area === 'Other' ? customArea.trim() : area.trim()}`.length > 200 && (
                <p className="text-xs font-semibold text-red-300">
                  {isUr
                    ? `Pata bohat lamba hai (${`${houseStreet.trim()}, ${area === 'Other' ? customArea.trim() : area.trim()}`.length}/200 harf). Barah-e-karam 200 harf ya kam likhein.`
                    : `Address is too long (${`${houseStreet.trim()}, ${area === 'Other' ? customArea.trim() : area.trim()}`.length}/200 characters). Please shorten it to 200 characters or fewer.`}
                </p>
              )}
          </div>

          {submitError && (
            <p
              ref={errorBannerRef}
              role="alert"
              className="rounded-xl bg-red-950/75 border border-red-500/65 px-4 py-3 text-xs sm:text-sm font-semibold text-red-100"
            >
              {submitError}
            </p>
          )}
          {photoSaveNotice && (
            <p className="rounded-xl bg-amber-950/35 border border-amber-400/40 px-4 py-2.5 text-xs font-semibold text-amber-200">
              {photoSaveNotice}
            </p>
          )}
          {submitSuccess && (
            <div className="rounded-xl bg-emerald-950/60 border border-emerald-500/45 px-4 py-3 text-xs font-semibold text-emerald-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <span>{submitSuccess}</span>
              {onOpenBookings && (
                <button
                  type="button"
                  onClick={onOpenBookings}
                  className="min-h-[38px] px-3.5 py-1.5 rounded-lg bg-[#D4AF37] hover:bg-[#E5C76B] text-[#09090B] text-xs font-extrabold whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {isUr ? 'Booking History' : 'Booking History'}
                </button>
              )}
            </div>
          )}

          {/* BIG GOLD SUBMIT BUTTON (type="button" prevents any native form reload navigation) */}
          <button
            type="button"
            onClick={() => void handleQuickPostSubmit()}
            disabled={isSubmitting || isRecording || isPreparingPhotos}
            className="w-full min-h-[58px] px-6 py-4 rounded-2xl bg-[#D4AF37] hover:bg-[#E5C76B] active:scale-[0.99] text-[#09090B] text-base sm:text-lg font-extrabold inline-flex items-center justify-center gap-2.5 cursor-pointer transition-all shadow-[0_8px_28px_rgba(212,175,55,0.35)] disabled:opacity-55"
          >
            {isSubmitting ? (
              <Loader2 className="w-5 h-5 animate-spin" />
            ) : (
              <ArrowRight className="w-5 h-5 shrink-0" />
            )}
            <span>
              {isSubmitting
                ? 'Booking save ho rahi hai...'
                : isEditingFromSummary
                ? 'Save Karke Wapas'
                : isUr
                ? 'Rate Lagwayein - Partner Rate Dein Ge'
                : 'Get Rates - Partners Will Bid'}
            </span>
          </button>

          <p className="text-xs sm:text-sm text-slate-300 text-center leading-relaxed">
            {isSolar
              ? isUr
                ? 'Aap ka number share nahi hoga. Booking confirm karne ke liye 20% advance jama karein. Baqi 80% kaam ke baad naqad.'
                : 'Pay 20% advance to confirm. Remaining 80% in cash after work.'
              : isUr
              ? 'Aap ka number share nahi hoga. Booking confirm karne ke liye 20% advance Escrow mein jama karein, baqi 80% kaam mukammal hone ke baad.'
              : 'Pay 20% advance in Escrow to confirm booking, remaining 80% after work completion.'}
          </p>
          {currentUser && (
            <p className="text-[11px] text-slate-400 text-center tabular-nums">
              {isUr ? 'Active Khata: ' : 'Active Account: '}
              <span className="font-semibold text-[#F4E4B0]">
                {currentUser.phone || currentUser.email || currentUser.id}
              </span>
            </p>
          )}
        </form>
      </section>

      {/* Below box: 8 Services as small optional cards (hidden on Solar because Solar cards are above the form) */}
      {!isSolar && (
      <section aria-label={isUr ? 'Ya service chun lein' : 'Or choose a service'}>
        <div className="flex flex-wrap items-baseline justify-between gap-2 mb-3.5">
          <h2 className="font-display text-lg sm:text-2xl font-bold text-white">
            {isUr ? 'Ya service chun lein' : 'Or choose a service'}
          </h2>
          <span className="text-xs text-[#D4AF37] font-semibold">
            {isUr ? 'Kisi bhi card par tap karein' : 'Tap any service'}
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          {category.id === 'handyman'
            ? HANDYMAN_SUB_CATEGORIES.map((sub) => {
                const Icon = getSubCategoryIcon(sub.id);
                const title = isUr ? sub.romanName : sub.name;
                const subtitle = isUr ? sub.romanSubtitle : sub.subtitle;

                return (
                  <button
                    key={sub.id}
                    type="button"
                    onClick={() => handleSelectSubCategory(sub.id)}
                    className="group text-left rounded-2xl bg-[#0B0D13] border border-[#D4AF37]/25 hover:border-[#D4AF37]/75 p-4 flex flex-col justify-between gap-3 transition-all active:scale-[0.99] cursor-pointer"
                  >
                    <div className="flex items-start gap-3">
                      <div className="w-10 h-10 rounded-xl bg-[#D4AF37]/15 border border-[#D4AF37]/40 flex items-center justify-center shrink-0 group-hover:bg-[#D4AF37]/25 transition-colors">
                        <Icon className="w-5 h-5 text-[#D4AF37]" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <h3 className="font-display text-sm sm:text-base font-bold text-white group-hover:text-[#F4E4B0] leading-snug transition-colors">
                          {title}
                        </h3>
                        <p className="text-xs text-slate-400 mt-0.5 line-clamp-2 leading-relaxed">
                          {subtitle}
                        </p>
                      </div>
                    </div>

                    <div className="pt-2.5 border-t border-white/10 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <span className="text-[9px] font-semibold uppercase tracking-wide text-slate-400 block">
                          {isUr ? 'SHURU WALA RATE' : 'Starting Price'}
                        </span>
                        <span className="text-xs font-bold text-[#F4E4B0] tabular-nums block">
                          {isUr
                            ? `${formatPKR(sub.startingPrice)} Se Shuru`
                            : `From ${formatPKR(sub.startingPrice)}`}
                        </span>
                      </div>
                      <ArrowRight className="w-4 h-4 text-[#D4AF37] shrink-0 group-hover:translate-x-0.5 transition-transform" />
                    </div>
                  </button>
                );
              })
            : category.subServices.map((sub) => {
                const title = isUr ? sub.romanName : sub.name;
                const subtitle = isUr ? sub.romanDescription : sub.description;

                return (
                  <button
                    key={sub.id}
                    type="button"
                    onClick={() => {
                      if (!currentUser && onRequireLogin) {
                        onRequireLogin({
                          categoryId: category.id,
                          customerName,
                          problemText: `${title} — `,
                          area,
                          houseStreet,
                          dateChoice,
                          customDate,
                          timeSlot,
                          photos: toStoredDraftPhotos(photosRef.current),
                        });
                        return;
                      }
                      setQuickModalSubCatId(sub.id);
                    }}
                    className="group text-left rounded-2xl bg-[#0B0D13] border border-[#D4AF37]/25 hover:border-[#D4AF37]/75 p-4 flex flex-col justify-between gap-3 transition-all active:scale-[0.99] cursor-pointer"
                  >
                    <div className="flex items-start gap-3">
                      <div className="w-10 h-10 rounded-xl bg-[#D4AF37]/15 border border-[#D4AF37]/40 flex items-center justify-center shrink-0 group-hover:bg-[#D4AF37]/25 transition-colors">
                        <Sparkles className="w-5 h-5 text-[#D4AF37]" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <h3 className="font-display text-sm sm:text-base font-bold text-white group-hover:text-[#F4E4B0] leading-snug transition-colors">
                          {title}
                        </h3>
                        <p className="text-xs text-slate-400 mt-0.5 line-clamp-2 leading-relaxed">
                          {subtitle}
                        </p>
                      </div>
                    </div>

                    <div className="pt-2.5 border-t border-white/10 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <span className="text-[9px] font-semibold uppercase tracking-wide text-slate-400 block">
                          {isUr ? 'CHAT SE RATE TAY' : 'Chat & Rate Offer'}
                        </span>
                        <span className="text-xs font-bold text-[#F4E4B0] tabular-nums block">
                          {isUr
                            ? `${formatPKR(sub.price)} Se Shuru`
                            : `From ${formatPKR(sub.price)}`}
                        </span>
                      </div>
                      <ArrowRight className="w-4 h-4 text-[#D4AF37] shrink-0 group-hover:translate-x-0.5 transition-transform" />
                    </div>
                  </button>
                );
              })}
        </div>
      </section>
      )}

      {/* Bottom Trust Badges */}
      <section
        aria-label={isUr ? 'Bharose Ki Zamanat' : 'Trust Guarantees'}
        className="grid grid-cols-3 gap-2.5 sm:gap-4 pt-2"
      >
        <div className="rounded-xl bg-[#0B0D13] border border-[#D4AF37]/35 p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center gap-2.5 sm:gap-3.5">
          <div className="w-8 h-8 rounded-lg bg-emerald-950/80 border border-emerald-500/40 flex items-center justify-center shrink-0">
            <ShieldCheck className="w-4 h-4 text-emerald-400" />
          </div>
          <div>
            <h3 className="font-display text-xs sm:text-sm font-bold text-white leading-tight">
              {isUr ? 'Verified Partners' : 'Verified Partners'}
            </h3>
            <p className="hidden sm:block text-xs text-slate-400 mt-0.5">
              {isUr ? 'CNIC verified technicians' : 'CNIC checked technicians'}
            </p>
          </div>
        </div>

        <div className="rounded-xl bg-[#0B0D13] border border-[#D4AF37]/35 p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center gap-2.5 sm:gap-3.5">
          <div className="w-8 h-8 rounded-lg bg-[#D4AF37]/15 border border-[#D4AF37]/40 flex items-center justify-center shrink-0">
            <Award className="w-4 h-4 text-[#D4AF37]" />
          </div>
          <div>
            <h3 className="font-display text-xs sm:text-sm font-bold text-white leading-tight">
              {isUr ? 'SHURU WALA RATE' : 'Starting Price'}
            </h3>
            <p className="hidden sm:block text-xs text-slate-400 mt-0.5">
              {isUr ? 'Final rate bid se tay hoga' : 'Final quote by partner bid'}
            </p>
          </div>
        </div>

        <div className="rounded-xl bg-[#0B0D13] border border-[#D4AF37]/35 p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center gap-2.5 sm:gap-3.5">
          <div className="w-8 h-8 rounded-lg bg-[#D4AF37]/15 border border-[#D4AF37]/40 flex items-center justify-center shrink-0">
            <Lock className="w-4 h-4 text-[#D4AF37]" />
          </div>
          <div>
            <h3 className="font-display text-xs sm:text-sm font-bold text-white leading-tight">
              {isUr ? 'Paisa Mehfooz' : 'Money Safe'}
            </h3>
            <p className="hidden sm:block text-xs text-slate-400 mt-0.5">
              {isSolar
                ? isUr
                  ? '20% advance confirm ke liye. Baqi 80% kaam ke baad naqad.'
                  : 'Pay 20% advance to confirm. Remaining 80% in cash after work.'
                : isUr
                ? '20% advance Escrow, baqi 80% kaam ke baad'
                : '20% advance in Escrow, 80% after work'}
            </p>
          </div>
        </div>
      </section>

      <PhotoLightboxModal
        imageUrl={lightbox?.url || null}
        caption={lightbox?.caption}
        onClose={() => setLightbox(null)}
      />

      {showPendingConfirmSummary && currentUser && !postedSuccessJob && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="handyman-confirm-summary-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 backdrop-blur-sm p-4"
        >
          <div className="w-full max-w-md rounded-2xl bg-[#0B0D13] border-2 border-[#D4AF37]/60 shadow-2xl p-6 space-y-4">
            <div className="text-center space-y-1.5">
              <div className="w-12 h-12 rounded-full bg-[#D4AF37]/15 border border-[#D4AF37]/45 flex items-center justify-center mx-auto">
                <CheckCircle2 className="w-6 h-6 text-[#D4AF37]" />
              </div>
              <h2
                id="handyman-confirm-summary-title"
                className="font-display text-xl sm:text-2xl font-extrabold text-white"
              >
                {isUr ? 'Aap ki booking tayyar hai' : 'Your booking is ready'}
              </h2>
              <p className="text-xs sm:text-sm text-slate-300">
                {isUr
                  ? 'Tafseel check karein aur Confirm Booking dabayein.'
                  : 'Review your details and tap Confirm Booking.'}
              </p>
            </div>

            <div className="rounded-xl bg-[#131620] border border-[#D4AF37]/30 p-3.5 text-left space-y-2 text-xs sm:text-sm">
              {(() => {
                const detectedSummary = selectedSolarSub
                  ? {
                      id: selectedSolarSub.id,
                      titleEn: selectedSolarSub.name,
                      titleUr: selectedSolarSub.romanName,
                      wasAutoDetected: true,
                    }
                  : detectServiceSubCategoryForCategory(problemText.trim(), category);
                const solarConfirmSub = isSolar
                  ? selectedSolarSub ||
                    (detectedSummary.wasAutoDetected
                      ? category.subServices.find((s) => s.id === detectedSummary.id) || null
                      : null)
                  : null;
                const estTotal = solarConfirmSub ? solarConfirmSub.price : 0;
                const estAdvance20 = Math.round(estTotal * 0.2);
                const estRemaining80 = Math.max(0, estTotal - estAdvance20);
                const serviceLabel = detectedSummary.wasAutoDetected
                  ? isUr
                    ? detectedSummary.titleUr
                    : detectedSummary.titleEn
                  : isUr
                  ? category.romanTitle
                  : category.name;

                return (
                  <>
                    <div className="flex items-start justify-between gap-3">
                      <span className="text-slate-400 shrink-0">Service</span>
                      <span className="font-bold text-white text-right">
                        {solarConfirmSub
                          ? `${serviceLabel} - ${formatPKR(estTotal)}`
                          : serviceLabel}
                      </span>
                    </div>
                    {solarConfirmSub && (
                      <div className="rounded-lg bg-[#0B0D13] border border-[#D4AF37]/35 p-2.5 space-y-1.5 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-slate-300">
                            {isUr
                              ? '20% advance abhi ada karein (Andazan)'
                              : '20% advance to pay now (Estimated)'}
                          </span>
                          <span className="font-extrabold text-[#F4E4B0] tabular-nums shrink-0">
                            {formatPKR(estAdvance20)}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-slate-300">
                            {isUr
                              ? '80% kaam ke baad naqad (Andazan)'
                              : '80% cash after work (Estimated)'}
                          </span>
                          <span className="font-bold text-white tabular-nums shrink-0">
                            {formatPKR(estRemaining80)}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-400 pt-0.5 leading-snug">
                          {isUr
                            ? 'Estimated: Final rate partner ki bid ke mutabiq tay ho sakta hai.'
                            : 'Estimated: Final price depends on partner bid.'}
                        </p>
                      </div>
                    )}
                  </>
                );
              })()}
              <div className="flex items-start justify-between gap-3">
                <span className="text-slate-400 shrink-0">{isUr ? 'Naam' : 'Name'}</span>
                <span className="font-semibold text-white text-right">{customerName.trim()}</span>
              </div>
              <div className="flex items-start justify-between gap-3">
                <span className="text-slate-400 shrink-0">{isUr ? 'Ilaqa' : 'Area'}</span>
                <span className="font-bold text-[#F4E4B0] text-right">
                  {area === 'Other' ? customArea.trim() : area.trim()}
                </span>
              </div>
              <div className="flex items-start justify-between gap-3">
                <span className="text-slate-400 shrink-0">{isUr ? 'Pata' : 'Address'}</span>
                <span className="font-semibold text-white text-right break-words">
                  {buildCombinedAddress(
                    houseStreet.trim(),
                    area === 'Other' ? customArea.trim() : area.trim()
                  )}
                </span>
              </div>
              <div className="flex items-start justify-between gap-3">
                <span className="text-slate-400 shrink-0">{isUr ? 'Waqt' : 'Slot'}</span>
                <span className="font-semibold text-slate-200 text-right tabular-nums">
                  {dateChoice === 'today'
                    ? isUr
                      ? `Aaj (${todayIsoPkt})`
                      : `Today (${todayIsoPkt})`
                    : dateChoice === 'tomorrow'
                    ? isUr
                      ? `Kal (${tomorrowIsoPkt})`
                      : `Tomorrow (${tomorrowIsoPkt})`
                    : customDate}{' '}
                  · {formatPreferredTimeDisplay(timeSlot, language)}
                </span>
              </div>
              {(problemText.trim() || !selectedSolarSub) && (
                <div className="pt-1.5 border-t border-white/10">
                  <span className="text-slate-400 block mb-0.5">{isUr ? 'Masla' : 'Issue'}</span>
                  <p className="font-medium text-white break-words line-clamp-3">
                    {problemText.trim() || selectedSolarSub?.name || ''}
                  </p>
                </div>
              )}
              {photos.length > 0 && (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-400">{isUr ? 'Tasveerein' : 'Photos'}</span>
                  <span className="font-bold text-emerald-300 tabular-nums">{photos.length}</span>
                </div>
              )}
            </div>

            {submitError && (
              <p
                role="alert"
                className="rounded-xl bg-red-950/75 border border-red-500/60 px-3.5 py-2.5 text-xs font-semibold text-red-100"
              >
                {submitError}
              </p>
            )}

            <div className="flex flex-col gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => void handleQuickPostSubmit()}
                disabled={isSubmitting}
                className="w-full min-h-[50px] px-5 rounded-xl bg-[#D4AF37] hover:bg-[#E5C76B] disabled:opacity-60 text-[#09090B] text-sm sm:text-base font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer transition-colors"
              >
                {isSubmitting && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>
                  {isSubmitting
                    ? isUr
                      ? 'Booking save ho rahi hai...'
                      : 'Saving booking...'
                    : 'Confirm Booking'}
                </span>
              </button>
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => {
                  setSubmitError('');
                  setIsEditingFromSummary(true);
                  setShowPendingConfirmSummary(false);
                }}
                className="w-full min-h-[44px] px-4 rounded-xl bg-[#131620] border border-white/15 hover:border-[#D4AF37]/50 disabled:opacity-50 text-slate-200 text-xs sm:text-sm font-bold cursor-pointer transition-colors"
              >
                {isUr ? 'Tafseel Tabdeel Karein' : 'Edit Details'}
              </button>
            </div>
          </div>
        </div>
      )}

      <PostJobRequestModal
        isOpen={Boolean(quickModalSubCatId)}
        currentUser={currentUser}
        category={category}
        defaultSubCategoryId={quickModalSubCatId || undefined}
        language={language}
        onClose={() => setQuickModalSubCatId(null)}
        onRequireLogin={() => onRequireLogin?.()}
        onCreated={(created) => {
          setQuickModalSubCatId(null);
          onJobPosted?.(created);
          setPostedSuccessJob(created as ServiceJobRequest & { photoSaveFailed?: boolean });
        }}
      />
    </div>
  );
};
