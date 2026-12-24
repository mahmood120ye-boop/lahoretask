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
  Loader2,
  Lock,
  MapPin,
  MessageCircle,
  Mic,
  Paintbrush,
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
  createServiceJobRequest,
  isSupportedJobImageFile,
  prepareJobPhotoForUpload,
} from '../services/jobsService';
import { buildOfficialWhatsappSupportUrl } from '../services/rentalService';
import { LanguageMode, ServiceCategory, SubService, UserProfile } from '../types';
import {
  HANDYMAN_ADDRESS_AREA_OPTIONS,
  MAX_JOB_REQUEST_PHOTOS,
  ServiceJobRequest,
} from '../types/jobs';
import {
  detectHandymanCategory,
  formatKarachiTime12h,
  getFirstValidHandymanSlot,
  getKarachiDateOffset,
  HANDYMAN_TIME_SLOTS,
  isTimeSlotPassedForDate,
} from '../utils/handymanAutoDetect';
import { PostJobRequestModal } from './jobs/PostJobRequestModal';
import { PhotoLightboxModal } from './PhotoLightboxModal';
import { ResilientImage } from './ResilientImage';
import { VerifiedBadge } from './VerifiedBadge';

export interface PendingHandymanJobDraft {
  customerName?: string;
  problemText: string;
  area: string;
  houseStreet?: string;
  dateChoice: 'today' | 'tomorrow' | 'custom';
  customDate: string;
  timeSlot: string;
}

interface HandymanFolderViewProps {
  category: ServiceCategory;
  language: LanguageMode;
  currentUser?: UserProfile | null;
  onRequireLogin?: (draft?: PendingHandymanJobDraft) => void;
  restoredDraft?: PendingHandymanJobDraft | null;
  onClearRestoredDraft?: () => void;
  onBackToHome: () => void;
  onBookService: (service: SubService | null, category: ServiceCategory | null) => void;
  onJobPosted?: (job: ServiceJobRequest) => void;
  onOpenBookings?: () => void;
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

interface StoredHandymanFormDraft {
  customerName?: string;
  problemText: string;
  area: string;
  houseStreet: string;
  dateChoice: DateChoice;
  customDate: string;
  timeSlot: string;
  photos: Array<{
    id: string;
    compressedDataUrl: string;
    sizeKB?: number;
  }>;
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

function readStoredHandymanFormDraft(): StoredHandymanFormDraft | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(HANDYMAN_FORM_DRAFT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredHandymanFormDraft>;
    if (!parsed || typeof parsed !== 'object') return null;
    return {
      customerName: typeof parsed.customerName === 'string' ? parsed.customerName : '',
      problemText: typeof parsed.problemText === 'string' ? parsed.problemText : '',
      area: typeof parsed.area === 'string' ? parsed.area : '',
      houseStreet: typeof parsed.houseStreet === 'string' ? parsed.houseStreet : '',
      dateChoice:
        parsed.dateChoice === 'today' || parsed.dateChoice === 'tomorrow' || parsed.dateChoice === 'custom'
          ? parsed.dateChoice
          : 'tomorrow',
      customDate: typeof parsed.customDate === 'string' ? parsed.customDate : '',
      timeSlot: typeof parsed.timeSlot === 'string' ? parsed.timeSlot : '',
      photos: Array.isArray(parsed.photos)
        ? parsed.photos
            .filter(
              (p) =>
                p &&
                typeof p.id === 'string' &&
                typeof p.compressedDataUrl === 'string' &&
                p.compressedDataUrl.startsWith('data:image/')
            )
            .slice(0, MAX_JOB_REQUEST_PHOTOS)
        : [],
    };
  } catch {
    return null;
  }
}

function writeStoredHandymanFormDraft(draft: StoredHandymanFormDraft): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(HANDYMAN_FORM_DRAFT_KEY, JSON.stringify(draft));
  } catch {
    // Ignore storage quota errors
  }
}

function clearStoredHandymanFormDraft(): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(HANDYMAN_FORM_DRAFT_KEY);
  } catch {
    // ignore
  }
}

const TIME_SLOTS_EN = HANDYMAN_TIME_SLOTS.map((s) => s.labelEn);
const TIME_SLOTS_UR = HANDYMAN_TIME_SLOTS.map((s) => s.labelUr);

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
  onRequireLogin,
  restoredDraft = null,
  onClearRestoredDraft,
  onBackToHome,
  onBookService,
  onJobPosted,
  onOpenBookings,
}) => {
  const isUr = language === 'ur';
  const [selectedSubCatId, setSelectedSubCatId] = useState<HandymanSubCategoryId | null>(null);
  const [activeQuickQuestion, setActiveQuickQuestion] = useState<QuickQuestionKey>('scope');
  const [isPostJobOpen, setIsPostJobOpen] = useState(false);
  const [bidNotice, setBidNotice] = useState('');

  const initialTodayIso = getIsoDateOffset(0);
  const initialTodayValidSlot = getFirstValidHandymanSlot(initialTodayIso, isUr);
  const initialDateChoice: DateChoice = initialTodayValidSlot ? 'today' : 'tomorrow';
  const initialTimeSlot =
    initialTodayValidSlot || (isUr ? TIME_SLOTS_UR[1] : TIME_SLOTS_EN[1]);

  const initialStoredDraft = useMemo(() => readStoredHandymanFormDraft(), []);
  const initialDraftDateIso =
    initialStoredDraft?.dateChoice === 'today'
      ? initialTodayIso
      : initialStoredDraft?.dateChoice === 'tomorrow'
      ? getIsoDateOffset(1)
      : initialStoredDraft?.customDate || getIsoDateOffset(2);
  const initialDraftSlotValid =
    initialStoredDraft?.timeSlot &&
    !isTimeSlotPassedForDate(initialDraftDateIso, initialStoredDraft.timeSlot, 'booking');

  // Quick "Seedha Masla Likho" state (backed up in sessionStorage so errors/remounts NEVER wipe photos)
  const [customerName, setCustomerName] = useState(
    initialStoredDraft?.customerName || getInitialCustomerName(currentUser?.fullName)
  );
  const [problemText, setProblemText] = useState(initialStoredDraft?.problemText || '');
  const [houseStreet, setHouseStreet] = useState(initialStoredDraft?.houseStreet || '');
  const [area, setArea] = useState<string>(
    initialStoredDraft?.area &&
      (HANDYMAN_ADDRESS_AREA_OPTIONS as readonly string[]).includes(initialStoredDraft.area)
      ? initialStoredDraft.area
      : ''
  );
  const [dateChoice, setDateChoice] = useState<DateChoice>(
    initialStoredDraft && (initialStoredDraft.dateChoice !== 'today' || initialTodayValidSlot)
      ? initialStoredDraft.dateChoice
      : initialDateChoice
  );
  const [customDate, setCustomDate] = useState<string>(
    initialStoredDraft?.customDate || getIsoDateOffset(2)
  );
  const [timeSlot, setTimeSlot] = useState<string>(
    initialDraftSlotValid && initialStoredDraft?.timeSlot
      ? initialStoredDraft.timeSlot
      : initialTimeSlot
  );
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
    const profileName = getInitialCustomerName(currentUser?.fullName);
    if (profileName) {
      setCustomerName((prev) => (prev.trim() ? prev : profileName));
    }
  }, [currentUser?.fullName]);

  // Keep form draft & compressed photos backed up until server confirmation succeeds
  useEffect(() => {
    const compressedItems = photos
      .filter((p) => typeof p.compressedDataUrl === 'string' && p.compressedDataUrl.startsWith('data:image/'))
      .map((p) => ({
        id: p.id,
        compressedDataUrl: p.compressedDataUrl!,
        sizeKB: p.sizeKB,
      }));
    if (
      customerName.trim().length > 0 ||
      problemText.trim().length > 0 ||
      houseStreet.trim().length > 0 ||
      area.trim().length > 0 ||
      compressedItems.length > 0
    ) {
      writeStoredHandymanFormDraft({
        customerName,
        problemText,
        area,
        houseStreet,
        dateChoice,
        customDate,
        timeSlot,
        photos: compressedItems,
      });
    }
  }, [customerName, problemText, area, houseStreet, dateChoice, customDate, timeSlot, photos]);

  const showSubmitError = (msg: string) => {
    setSubmitError(msg);
    window.setTimeout(() => {
      errorBannerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 60);
  };

  // Restore saved draft after the customer finishes Login/OTP
  useEffect(() => {
    if (!restoredDraft) return;
    if (typeof restoredDraft.customerName === 'string' && restoredDraft.customerName.trim()) {
      setCustomerName(restoredDraft.customerName);
    }
    setProblemText(restoredDraft.problemText);
    if (typeof restoredDraft.houseStreet === 'string') {
      setHouseStreet(restoredDraft.houseStreet);
    }
    setArea(
      restoredDraft.area &&
        (HANDYMAN_ADDRESS_AREA_OPTIONS as readonly string[]).includes(restoredDraft.area)
        ? restoredDraft.area
        : ''
    );
    const nowMs = Date.now();
    const todayIso = getKarachiDateOffset(0, nowMs);
    const tomorrowIso = getKarachiDateOffset(1, nowMs);
    const draftDateIso =
      restoredDraft.dateChoice === 'today'
        ? todayIso
        : restoredDraft.dateChoice === 'tomorrow'
        ? tomorrowIso
        : restoredDraft.customDate || getKarachiDateOffset(2, nowMs);

    if (isTimeSlotPassedForDate(draftDateIso, restoredDraft.timeSlot, 'booking', nowMs)) {
      const nextSameDay = getFirstValidHandymanSlot(draftDateIso, isUr, nowMs);
      if (nextSameDay) {
        setDateChoice(restoredDraft.dateChoice);
        setCustomDate(restoredDraft.customDate);
        setTimeSlot(nextSameDay);
      } else {
        setDateChoice('tomorrow');
        setCustomDate(restoredDraft.customDate);
        setTimeSlot(
          getFirstValidHandymanSlot(tomorrowIso, isUr, nowMs) ||
            (isUr ? TIME_SLOTS_UR[1] : TIME_SLOTS_EN[1])
        );
      }
    } else {
      setDateChoice(restoredDraft.dateChoice);
      setCustomDate(restoredDraft.customDate);
      setTimeSlot(restoredDraft.timeSlot);
    }
    onClearRestoredDraft?.();
  }, [restoredDraft, onClearRestoredDraft, isUr]);

  const todayIsoPkt = getKarachiDateOffset(0, pktNowMs);
  const tomorrowIsoPkt = getKarachiDateOffset(1, pktNowMs);
  const allTodaySlotsPassed = !getFirstValidHandymanSlot(todayIsoPkt, isUr, pktNowMs);
  const pktClockLabel = formatKarachiTime12h(pktNowMs);

  const activeDateIso =
    dateChoice === 'today'
      ? todayIsoPkt
      : dateChoice === 'tomorrow'
      ? tomorrowIsoPkt
      : customDate || getKarachiDateOffset(2, pktNowMs);

  useEffect(() => {
    const slots = isUr ? TIME_SLOTS_UR : TIME_SLOTS_EN;
    if (!slots.includes(timeSlot)) {
      const idx = HANDYMAN_TIME_SLOTS.findIndex(
        (s) => s.labelEn === timeSlot || s.labelUr === timeSlot
      );
      if (idx >= 0) {
        setTimeSlot(slots[idx]);
        return;
      }
      const nextValid = getFirstValidHandymanSlot(activeDateIso, isUr, pktNowMs);
      setTimeSlot(nextValid || slots[1]);
    }
  }, [isUr, timeSlot, activeDateIso, pktNowMs]);

  // Auto-switch to the next valid time slot (or Tomorrow) if selected slot has passed in PKT
  useEffect(() => {
    if (isTimeSlotPassedForDate(activeDateIso, timeSlot, 'booking', pktNowMs)) {
      const nextValid = getFirstValidHandymanSlot(activeDateIso, isUr, pktNowMs);
      if (nextValid) {
        setTimeSlot(nextValid);
      } else if (dateChoice === 'today') {
        setDateChoice('tomorrow');
        setTimeSlot(
          getFirstValidHandymanSlot(tomorrowIsoPkt, isUr, pktNowMs) ||
            (isUr ? TIME_SLOTS_UR[1] : TIME_SLOTS_EN[1])
        );
      }
    }
  }, [activeDateIso, isUr, timeSlot, dateChoice, pktNowMs, tomorrowIsoPkt]);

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

  const detectedCategory = useMemo(
    () => detectHandymanCategory(problemText),
    [problemText]
  );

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
        try {
          const result = await prepareJobPhotoForUpload(file, idx);
          prepared.push({
            id: `${Date.now()}-${i}-${Math.random().toString(36).slice(2, 6)}`,
            file: result.file,
            url: result.previewUrl,
            sizeKB: result.sizeKB,
          });
        } catch (err) {
          console.error('[LahoreTask][PhotoPrepare] Unexpected error, falling back to original file', {
            name: file.name,
            type: file.type || 'unknown',
            size: file.size,
            reason: err instanceof Error ? err.message : String(err),
          });
          let fallbackUrl = '';
          try {
            fallbackUrl = URL.createObjectURL(file);
          } catch {
            // ignore
          }
          prepared.push({
            id: `${Date.now()}-${i}-${Math.random().toString(36).slice(2, 6)}`,
            file,
            url: fallbackUrl,
            sizeKB: Math.round(file.size / 1024),
          });
        }
      }
      if (prepared.length > 0) {
        setPhotos((prev) => [...prev, ...prepared].slice(0, MAX_JOB_REQUEST_PHOTOS));
      }
      if (invalidNames.length > 0) {
        showSubmitError(
          isUr
            ? `Sirf image files (JPG, PNG, WebP, HEIC) lagayein: ${invalidNames.join(', ')}.`
            : `Please select a valid image file (JPG, PNG, WebP, or HEIC): ${invalidNames.join(', ')}.`
        );
      }
    } finally {
      input.value = '';
      setIsPreparingPhotos(false);
    }
  };

  const handleRemovePhoto = (id: string) => {
    setPhotos((prev) => {
      const target = prev.find((p) => p.id === id);
      if (target && target.url.startsWith('blob:')) {
        URL.revokeObjectURL(target.url);
      }
      return prev.filter((p) => p.id !== id);
    });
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
    setSubmitError('');
    setSubmitSuccess('');

    const nowMs = Date.now();
    setPktNowMs(nowMs);

    console.info('[LahoreTask][JobPost] Submit clicked', {
      hasCurrentUser: Boolean(currentUser),
      userId: currentUser?.id || null,
      authUid: auth.currentUser?.uid || null,
      area,
      dateChoice,
      timeSlot,
      photosCount: photos.length,
      problemLen: problemText.trim().length,
    });

    if (!currentUser) {
      onRequireLogin?.({
        customerName,
        problemText,
        area,
        houseStreet,
        dateChoice,
        customDate,
        timeSlot,
      });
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
          ? 'Login session tayyar nahi hua ya account tabdeel hua hai. Dobara Phone Login (Test Code 123456) karein.'
          : 'Your sign-in session is not ready or changed. Please sign in again with Phone + Test Code 123456.'
      );
      onRequireLogin?.({
        customerName,
        problemText,
        area,
        houseStreet,
        dateChoice,
        customDate,
        timeSlot,
      });
      return;
    }

    const trimmed = problemText.trim();
    if (trimmed.length < 3 && !voiceBlob) {
      showSubmitError(
        isUr
          ? 'Meharbani kar ke apna masla likhein ya voice note record karein.'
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
    const trimmedArea = area.trim();
    if (!trimmedStreet || !trimmedArea) {
      showSubmitError('Please enter your complete address so partners can reach you.');
      return;
    }
    const combinedAddress = `${trimmedStreet}, ${trimmedArea}`;
    if (combinedAddress.length > 200) {
      showSubmitError(
        `Address is too long (${combinedAddress.length}/200 characters). Please shorten it to 200 characters or fewer.`
      );
      return;
    }

    const resolvedIsoDate =
      dateChoice === 'today'
        ? getKarachiDateOffset(0, nowMs)
        : dateChoice === 'tomorrow'
        ? getKarachiDateOffset(1, nowMs)
        : customDate || getKarachiDateOffset(2, nowMs);

    if (isTimeSlotPassedForDate(resolvedIsoDate, timeSlot, 'booking', nowMs)) {
      const nextSameDay = getFirstValidHandymanSlot(resolvedIsoDate, isUr, nowMs);
      if (nextSameDay) {
        setTimeSlot(nextSameDay);
      } else {
        setDateChoice('tomorrow');
        const nextTomorrow = getFirstValidHandymanSlot(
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
          : `Ye waqt guzar chuka hai (${formatKarachiTime12h(nowMs)}), agla time ya kal chunein.`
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

    const detected = detectHandymanCategory(trimmed);
    const issueTitle =
      trimmed.length >= 3
        ? trimmed.slice(0, 72)
        : isUr
        ? 'Awaz mein kaam ki darkhwast'
        : 'Voice note task request';
    const issueDescription =
      trimmed.length >= 3
        ? trimmed
        : isUr
        ? 'Customer ne awaz (voice note) mein masla bataya hai. Sun kar rate dein.'
        : 'Customer explained the issue via voice note. Listen and submit your bid.';

    setIsSubmitting(true);
    setPhotoSaveNotice('');
    try {
      const localPreviews = photos.map((p) => p.url);
      const created = await createServiceJobRequest({
        customerUid: auth.currentUser.uid,
        customerFullName: trimmedCustomerName,
        customerPhone: currentUser.phone,
        categoryId: 'handyman',
        subCategoryId: detected.id,
        subCategoryTitle: detected.titleEn,
        issueTitle,
        issueDescription,
        lahoreArea: trimmedArea,
        fullAddress: combinedAddress,
        preferredDate: resolvedDate,
        preferredTime: timeSlot,
        photoFiles: photos.map((p) => p.file).filter((f): f is File => Boolean(f)),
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
      setCustomerName(getInitialCustomerName(currentUser?.fullName));
      clearStoredHandymanFormDraft();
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
            ? `Aap ka kaam (${created.referenceCode})${photoNote} Firestore mein save aur confirm ho gaya! Verified Partners rates bhejenge.`
            : `Your job (${created.referenceCode})${photoNote} is saved & verified in Firestore! Verified Partners will send bids.`
        );
      }
      setPostedSuccessJob(created);
    } catch (err) {
      const readable = extractFirestoreErrorMessage(err);
      console.error('[LahoreTask][JobPost] UI caught submit error:', err);
      showSubmitError(`Firestore error posting job: ${readable}`);
    } finally {
      setIsSubmitting(false);
    }
  };

  const whatsappContext = selectedSubCategory
    ? isUr
      ? `Salam LahoreTask, mujhe ${selectedSubCategory.romanName} ke baray mein madad chahiye.`
      : `Salam LahoreTask, I need information about ${selectedSubCategory.name}.`
    : isUr
    ? 'Salam LahoreTask, mujhe Handyman Aur Ghar Ke Kaam ke baray mein madad chahiye.'
    : 'Salam LahoreTask, I need help with Handyman & Home Services.';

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
                    onClick={() => onBookService(service, category)}
                    className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#D4AF37] hover:bg-[#E5C76B] active:scale-[0.98] text-[#09090B] text-xs sm:text-sm font-extrabold inline-flex items-center gap-2 cursor-pointer transition-all whitespace-nowrap shrink-0"
                  >
                    <span>{isUr ? 'Abhi Book Karo' : 'Book Now'}</span>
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
        {postedSuccessJob && (
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="handyman-job-posted-title"
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4"
          >
            <div className="w-full max-w-md rounded-2xl bg-[#0B0D13] border-2 border-[#D4AF37]/60 shadow-2xl p-6 text-center space-y-4">
              <div className="w-14 h-14 rounded-full bg-emerald-950/90 border border-emerald-500/50 flex items-center justify-center mx-auto">
                <CheckCircle2 className="w-8 h-8 text-emerald-400" />
              </div>
              <div className="space-y-1.5">
                <h2
                  id="handyman-job-posted-title"
                  className="font-display text-xl sm:text-2xl font-extrabold text-white"
                >
                  {isUr ? 'Aap Ka Kaam Post Ho Gaya!' : 'Job Posted Successfully!'}
                </h2>
                <p className="text-xs sm:text-sm text-slate-300">
                  {isUr
                    ? 'Aap ke ilaqay ke CNIC-Verified Partners ab aap ke kaam ke liye bids de sakte hain.'
                    : 'CNIC-Verified Partners in your area can now submit bids for your task.'}
                </p>
              </div>
              <div className="rounded-xl bg-[#131620] border border-[#D4AF37]/30 p-3.5 text-left space-y-1.5 text-xs sm:text-sm">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-400">{isUr ? 'Order ID' : 'Order ID'}</span>
                  <span className="font-extrabold text-[#F4E4B0] tabular-nums">
                    {postedSuccessJob.referenceCode}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-400">{isUr ? 'Category' : 'Category'}</span>
                  <span className="font-bold text-white">{postedSuccessJob.subCategoryTitle}</span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-400">{isUr ? 'Area' : 'Area'}</span>
                  <span className="font-bold text-white">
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
                    {postedSuccessJob.preferredDate} · {postedSuccessJob.preferredTime}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-400">{isUr ? 'Photos Saved' : 'Photos Saved'}</span>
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
              <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setPostedSuccessJob(null);
                      if (onOpenBookings) {
                        onOpenBookings();
                      }
                    }}
                    className="flex-1 min-h-[48px] px-5 rounded-xl bg-[#D4AF37] hover:bg-[#E5C76B] text-[#09090B] text-sm font-extrabold cursor-pointer transition-colors"
                  >
                    {isUr ? 'Booking Dekhein' : 'View Booking'}
                  </button>
                <button
                  type="button"
                  onClick={() => setPostedSuccessJob(null)}
                  className="min-h-[48px] px-5 rounded-xl bg-[#131620] border border-white/15 hover:border-[#D4AF37]/50 text-slate-200 text-sm font-bold cursor-pointer transition-colors"
                >
                  {isUr ? 'Band Karein' : 'Close'}
                </button>
              </div>
            </div>
          </div>
        )}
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

      {/* PART 1: ONE BIG SIMPLE PROBLEM BOX (NO FORCED CATEGORY PICKER) */}
      <section className="rounded-3xl bg-gradient-to-br from-[#171308] via-[#0B0D13] to-[#0B0D13] border-2 border-[#D4AF37]/55 p-5 sm:p-8 shadow-[0_18px_48px_rgba(0,0,0,0.55),0_0_32px_rgba(212,175,55,0.12)]">
        <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
          <div>
            <p className="text-xs font-bold tracking-wider uppercase text-[#D4AF37] mb-1">
              {isUr ? '01. Handyman Aur Ghar Ke Kaam' : '01. Handyman & Home Services'}
            </p>
            <h1 className="font-display text-2xl sm:text-4xl font-extrabold text-white leading-tight [text-wrap:balance]">
              {isUr ? 'Kya Masla Hai?' : 'What is the problem?'}
            </h1>
          </div>
          <VerifiedBadge language={language} />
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
                isUr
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
                      onClick={() => handleRemovePhoto(photo.id)}
                      aria-label={isUr ? 'Photo hatayein' : 'Remove photo'}
                      className="absolute top-1 right-1 w-6 h-6 rounded-full bg-black/80 text-white hover:bg-red-600 flex items-center justify-center cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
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

              {problemText.trim().length >= 3 && (
                <span className="text-[11px] font-semibold text-emerald-300">
                  {isUr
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
                {(isUr ? TIME_SLOTS_UR : TIME_SLOTS_EN).map((slot) => {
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
              {isTimeSlotPassedForDate(activeDateIso, timeSlot, 'booking', pktNowMs) && (
                <p className="mt-1 text-[11px] font-semibold text-amber-300">
                  Ye waqt guzar chuka hai, agla time ya kal chunein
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

          {/* Required Full Address / مکمل پتہ section before Get Rates button */}
          <div className="rounded-xl bg-[#131620]/70 border border-[#D4AF37]/30 p-3.5 sm:p-4 space-y-3">
            <div className="flex items-center gap-1.5 text-xs sm:text-sm font-bold text-[#F4E4B0]">
              <MapPin className="w-4 h-4 text-[#D4AF37] shrink-0" />
              <span>Full Address / مکمل پتہ *</span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
              <div className="md:col-span-7">
                <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                  House / Street / Landmark *
                </label>
                <input
                  type="text"
                  value={houseStreet}
                  onChange={(e) => {
                    setSubmitError('');
                    setHouseStreet(e.target.value);
                  }}
                  placeholder="House #, Street, Nearby landmark"
                  required
                  className="w-full min-h-[46px] px-3.5 rounded-xl bg-[#131620] border border-[#D4AF37]/30 text-sm font-medium text-white placeholder:text-slate-500 focus:outline-none focus:border-[#D4AF37]"
                />
              </div>
              <div className="md:col-span-5">
                <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                  Area / Society *
                </label>
                <select
                  value={area}
                  onChange={(e) => {
                    setSubmitError('');
                    setArea(e.target.value);
                  }}
                  required
                  className="w-full min-h-[46px] px-3.5 rounded-xl bg-[#131620] border border-[#D4AF37]/30 text-sm font-semibold text-white focus:outline-none focus:border-[#D4AF37]"
                >
                  <option value="">Select Area / Society</option>
                  {HANDYMAN_ADDRESS_AREA_OPTIONS.map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            {houseStreet.trim() && area.trim() && `${houseStreet.trim()}, ${area.trim()}`.length > 200 && (
              <p className="text-xs font-semibold text-red-300">
                Address is too long ({`${houseStreet.trim()}, ${area.trim()}`.length}/200 characters). Please shorten it to 200 characters or fewer.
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
                ? isUr
                  ? 'Save ho raha hai...'
                  : 'Saving to Firestore...'
                : isUr
                ? 'Rate Lagwayein - Partner Rate Dein Ge'
                : 'Get Rates - Partners Will Bid'}
            </span>
          </button>

          <p className="text-xs sm:text-sm text-slate-300 text-center leading-relaxed">
            {isUr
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

      {/* Below box: 8 Services as small optional cards */}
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
          {HANDYMAN_SUB_CATEGORIES.map((sub) => {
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
          })}
        </div>
      </section>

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
              {isUr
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

      {postedSuccessJob && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="handyman-quick-job-posted-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4"
        >
          <div className="w-full max-w-md rounded-2xl bg-[#0B0D13] border-2 border-[#D4AF37]/60 shadow-2xl p-6 text-center space-y-4">
            <div className="w-14 h-14 rounded-full bg-emerald-950/90 border border-emerald-500/50 flex items-center justify-center mx-auto">
              <CheckCircle2 className="w-8 h-8 text-emerald-400" />
            </div>
            <div className="space-y-1.5">
              <h2
                id="handyman-quick-job-posted-title"
                className="font-display text-xl sm:text-2xl font-extrabold text-white"
              >
                {isUr ? 'Aap Ka Kaam Post Ho Gaya!' : 'Job Posted Successfully!'}
              </h2>
              <p className="text-xs sm:text-sm text-slate-300">
                {isUr
                  ? 'Aap ke ilaqay ke CNIC-Verified Partners ab aap ke kaam ke liye bids de sakte hain.'
                  : 'CNIC-Verified Partners in your area can now submit bids for your task.'}
              </p>
            </div>
            <div className="rounded-xl bg-[#131620] border border-[#D4AF37]/30 p-3.5 text-left space-y-1.5 text-xs sm:text-sm">
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-400">{isUr ? 'Order ID' : 'Order ID'}</span>
                <span className="font-extrabold text-[#F4E4B0] tabular-nums">
                  {postedSuccessJob.referenceCode}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-400">{isUr ? 'Category' : 'Category'}</span>
                <span className="font-bold text-white">{postedSuccessJob.subCategoryTitle}</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-400">{isUr ? 'Area' : 'Area'}</span>
                <span className="font-bold text-white">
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
                  {postedSuccessJob.preferredDate} · {postedSuccessJob.preferredTime}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-400">{isUr ? 'Photos Saved' : 'Photos Saved'}</span>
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
            <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => {
                  setPostedSuccessJob(null);
                  onOpenBookings?.();
                }}
                className="flex-1 min-h-[48px] px-5 rounded-xl bg-[#D4AF37] hover:bg-[#E5C76B] text-[#09090B] text-sm font-extrabold cursor-pointer transition-colors"
              >
                {isUr ? 'Booking Dekhein' : 'View Booking'}
              </button>
              <button
                type="button"
                onClick={() => setPostedSuccessJob(null)}
                className="min-h-[48px] px-5 rounded-xl bg-[#131620] border border-white/15 hover:border-[#D4AF37]/50 text-slate-200 text-sm font-bold cursor-pointer transition-colors"
              >
                {isUr ? 'Band Karein' : 'Close'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
