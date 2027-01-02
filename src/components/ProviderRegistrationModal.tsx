import React, { useEffect, useMemo, useRef, useState } from 'react';
import { signInWithPopup } from 'firebase/auth';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  Briefcase,
  Camera,
  CheckCircle2,
  CreditCard,
  Image as ImageIcon,
  Info,
  Loader2,
  MapPin,
  Phone,
  RotateCcw,
  Search,
  ShieldCheck,
  Upload,
  User,
  Wallet,
  X,
} from 'lucide-react';
import { auth, firebaseProjectId, googleProvider } from '../firebase';
import {
  checkCnicAspectRatio,
  getSelfieNoFaceError,
  preloadFaceDetectionModel,
  validateSelfieHasFace,
} from '../services/imageValidationService';
import {
  uploadWorkerPhoto,
  validateCnicImageFile,
  WorkerPhotoKind,
} from '../services/storageService';
import { LanguageMode, UserProfile, WorkerProfile } from '../types';
import { CUSTOM_BOOKING_AREA_MAX_LENGTH, HANDYMAN_ADDRESS_AREA_OPTIONS } from '../types/jobs';
import { setStoredActiveRole } from '../utils/authSession';
import {
  checkGalleryFileFormat,
  compressGalleryPhoto,
  GALLERY_UNSUPPORTED_FORMAT_MSG,
  GALLERY_UPLOAD_TIMEOUT_MSG,
  withHardTimeout,
} from '../utils/galleryPhotoHelper';
import { getRequiredFieldError, getStoredLanguage } from '../utils/i18n';
import {
  ACTIVE_CANONICAL_SKILLS,
  ALL_CANONICAL_SKILLS,
  CANONICAL_SKILL_LABELS,
  CanonicalSkill,
  OPTIONAL_COMING_SOON_SKILLS,
  parseSkills,
  serializeSkills,
  SPECIALTY_MAX_LENGTH,
} from '../utils/skills';
import { playErrorBeep } from '../utils/sound';

export interface ProviderDraft {
  name: string;
  phone: string;
  specialty: string;
  area: string;
  cnicNumber: string;
  payoutWallet: string;
  cnicFrontUrl?: string;
  cnicBackUrl?: string;
  selfieUrl?: string;
  cnicFrontPreview?: string;
  cnicBackPreview?: string;
  selfiePreview?: string;
  cnicFrontFile: File | null;
  cnicBackFile: File | null;
  selfieFile: File | null;
  selfieSource?: 'camera' | 'gallery';
}

export type ProviderAuthStep = 'form';

interface ProviderRegistrationModalProps {
  isOpen: boolean;
  user: UserProfile | null;
  language?: LanguageMode;
  existingApplication: WorkerProfile | null;
  initialSubmittedRecord?: WorkerProfile | null;
  isUploadingExternal?: boolean;
  externalError?: string;
  preservedDraft?: ProviderDraft | null;
  externalAuthStep?: ProviderAuthStep;
  onPreserveDraft?: (draft: ProviderDraft | null) => void;
  onAuthStepChange?: (step: ProviderAuthStep) => void;
  onClose: () => void;
  onSubmitApplication?: (draft: ProviderDraft) => Promise<WorkerProfile>;
  onPrepareUnauthenticatedSubmit?: (draft: ProviderDraft) => void;
  onCancelUnauthenticatedSubmit?: () => void;
}

const SKILL_OPTIONS: CanonicalSkill[] = [
  ...ACTIVE_CANONICAL_SKILLS,
  ...OPTIONAL_COMING_SOON_SKILLS,
];

function formatSkillsForDraft(raw?: string): CanonicalSkill[] {
  return parseSkills(raw).filter((s) => ALL_CANONICAL_SKILLS.includes(s));
}

function formatCnicInput(raw: string): string {
  const digits = raw.replace(/\D/g, '').slice(0, 13);
  if (digits.length <= 5) return digits;
  if (digits.length <= 12) return `${digits.slice(0, 5)}-${digits.slice(5)}`;
  return `${digits.slice(0, 5)}-${digits.slice(5, 12)}-${digits.slice(12)}`;
}

function formatPkMobileInput(raw: string): string {
  let digits = raw.replace(/\D/g, '');
  if (digits.startsWith('923') && digits.length >= 12) {
    digits = '0' + digits.slice(2);
  }
  digits = digits.slice(0, 11);
  if (digits.length <= 4) return digits;
  return `${digits.slice(0, 4)}-${digits.slice(4)}`;
}

function isValidCnicDigits(raw: string): boolean {
  return raw.replace(/\D/g, '').length === 13;
}

function isValidPkMobileDigits(raw: string): boolean {
  return /^03\d{9}$/.test(raw.replace(/\D/g, ''));
}

const OTHER_AREA_VALUE = 'Other';
const FRIENDLY_SUBMIT_ERROR =
  'Submit nahi ho saka. Dobara try karein ya WhatsApp par rabta karein.';
const AREA_REQUIRED_ERROR = 'Pehle apna area select karein.';

const LISTED_AREA_SET = new Set<string>(
  HANDYMAN_ADDRESS_AREA_OPTIONS.filter((opt) => opt !== 'Other')
);
const LISTED_AREA_LOWER_MAP = new Map<string, string>(
  HANDYMAN_ADDRESS_AREA_OPTIONS.filter((opt) => opt !== 'Other').map((opt) => [
    opt.toLowerCase(),
    opt,
  ])
);

function splitSavedArea(rawArea?: string): { area: string; customArea: string } {
  const clean = (rawArea || '').trim();
  if (!clean) return { area: '', customArea: '' };
  if (clean.toLowerCase() === 'other') return { area: 'Other', customArea: '' };
  if (LISTED_AREA_SET.has(clean)) return { area: clean, customArea: '' };
  const matched = LISTED_AREA_LOWER_MAP.get(clean.toLowerCase());
  if (matched) return { area: matched, customArea: '' };
  return { area: OTHER_AREA_VALUE, customArea: clean };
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

function sanitizeSubmitError(raw: unknown): string {
  const msg = raw instanceof Error ? raw.message : String(raw || '');
  const trimmed = msg.trim();
  if (
    !trimmed ||
    trimmed.startsWith('{') ||
    trimmed.includes('Missing or insufficient permissions') ||
    trimmed.includes('permission-denied') ||
    trimmed.includes('operationType') ||
    trimmed.includes('authInfo')
  ) {
    return FRIENDLY_SUBMIT_ERROR;
  }
  return FRIENDLY_SUBMIT_ERROR;
}

export const ProviderRegistrationModal: React.FC<ProviderRegistrationModalProps> = ({
  isOpen,
  user,
  language = getStoredLanguage(),
  existingApplication,
  initialSubmittedRecord = null,
  isUploadingExternal = false,
  externalError = '',
  preservedDraft = null,
  externalAuthStep,
  onPreserveDraft,
  onAuthStepChange,
  onClose,
  onSubmitApplication,
  onPrepareUnauthenticatedSubmit,
  onCancelUnauthenticatedSubmit,
}) => {
  const isUr = language === 'ur';
  const requiredError = 'Yeh khana bharna zaroori hai.';
  const cnicLengthError = 'CNIC 13 hindson ka hona chahiye.';
  const mobileFormatError = 'Number 11 hindson ka hona chahiye aur 03 se shuru ho.';

  // Pre-fill name & phone from signed-in partner profile when not already saved on application
  const [name, setName] = useState(existingApplication?.name || user?.fullName || '');
  const [phone, setPhone] = useState(
    existingApplication?.phone
      ? formatPkMobileInput(existingApplication.phone)
      : user?.phone
      ? formatPkMobileInput(user.phone)
      : ''
  );
  const [cnicNumber, setCnicNumber] = useState(
    existingApplication?.cnicNumber ? formatCnicInput(existingApplication.cnicNumber) : ''
  );
  const [payoutWallet, setPayoutWallet] = useState(
    existingApplication?.payoutWallet ? formatPkMobileInput(existingApplication.payoutWallet) : ''
  );
  const [selectedSkills, setSelectedSkills] = useState<CanonicalSkill[]>(() =>
    formatSkillsForDraft(existingApplication?.specialty)
  );
  const specialty = useMemo(() => serializeSkills(selectedSkills), [selectedSkills]);
  const initialAreaSplit = splitSavedArea(existingApplication?.area);
  const [area, setArea] = useState<string>(initialAreaSplit.area);
  const [customArea, setCustomArea] = useState<string>(initialAreaSplit.customArea);
  const [areaSearchQuery, setAreaSearchQuery] = useState<string>('');
  const isSubmittingRef = useRef(false);

  const [cnicFrontFile, setCnicFrontFile] = useState<File | null>(null);
  const [cnicBackFile, setCnicBackFile] = useState<File | null>(null);
  const [selfieFile, setSelfieFile] = useState<File | null>(null);

  const [cnicFrontUrl, setCnicFrontUrl] = useState<string>(
    existingApplication?.cnicFrontUrl || ''
  );
  const [cnicBackUrl, setCnicBackUrl] = useState<string>(
    existingApplication?.cnicBackUrl || ''
  );
  const [selfieUrl, setSelfieUrl] = useState<string>(
    existingApplication?.selfieUrl || ''
  );

  const [cnicFrontPreview, setCnicFrontPreview] = useState<string>(
    existingApplication?.cnicFrontUrl || ''
  );
  const [cnicBackPreview, setCnicBackPreview] = useState<string>(
    existingApplication?.cnicBackUrl || ''
  );
  const [selfiePreview, setSelfiePreview] = useState<string>(
    existingApplication?.selfieUrl || ''
  );
  const [selfieSource, setSelfieSource] = useState<'camera' | 'gallery' | undefined>(
    existingApplication?.selfieSource
  );

  const [uploadingSlot, setUploadingSlot] = useState<Record<WorkerPhotoKind, boolean>>({
    front: false,
    back: false,
    selfie: false,
  });
  const [validatingSlot, setValidatingSlot] = useState<Record<WorkerPhotoKind, boolean>>({
    front: false,
    back: false,
    selfie: false,
  });
  const [slotError, setSlotError] = useState<Record<WorkerPhotoKind, string>>({
    front: '',
    back: '',
    selfie: '',
  });
  const [slotWarning, setSlotWarning] = useState<Record<WorkerPhotoKind, string>>({
    front: '',
    back: '',
    selfie: '',
  });
  const [imgFailedSlot, setImgFailedSlot] = useState<Record<WorkerPhotoKind, boolean>>({
    front: false,
    back: false,
    selfie: false,
  });

  const [isSaving, setIsSaving] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<
    Partial<
      Record<
        'name' | 'phone' | 'cnicNumber' | 'payoutWallet' | 'specialty' | 'area' | 'front' | 'back' | 'selfie',
        string
      >
    >
  >({});
  const [errorMsg, setErrorMsg] = useState('');
  const [setupHint, setSetupHint] = useState('');
  const [submittedRecord, setSubmittedRecord] = useState<WorkerProfile | null>(
    initialSubmittedRecord
  );
  const [authStep, setAuthStep] = useState<ProviderAuthStep>(externalAuthStep || 'form');

  const [pickerSlot, setPickerSlot] = useState<WorkerPhotoKind | null>(null);
  const [cameraSlot, setCameraSlot] = useState<WorkerPhotoKind | null>(null);
  const [cameraStream, setCameraStream] = useState<MediaStream | null>(null);
  const [cameraStarting, setCameraStarting] = useState(false);
  const [cameraError, setCameraError] = useState<string>('');
  const [cameraPermissionDenied, setCameraPermissionDenied] = useState(false);
  const [capturedCameraFile, setCapturedCameraFile] = useState<File | null>(null);
  const [capturedCameraPreview, setCapturedCameraPreview] = useState<string>('');

  const objectUrlsRef = useRef<string[]>([]);
  const slotObjectUrlRef = useRef<Record<WorkerPhotoKind, string | null>>({
    front: null,
    back: null,
    selfie: null,
  });
  const uploadGenRef = useRef<Record<WorkerPhotoKind, number>>({
    front: 0,
    back: 0,
    selfie: 0,
  });
  const prevOpenRef = useRef<boolean>(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const cameraStreamRef = useRef<MediaStream | null>(null);
  const activeCameraSlotRef = useRef<WorkerPhotoKind | null>(null);
  const galleryInputRefs = useRef<Record<WorkerPhotoKind, HTMLInputElement | null>>({
    front: null,
    back: null,
    selfie: null,
  });

  const revokeSlotObjectUrl = (kind: WorkerPhotoKind) => {
    const existing = slotObjectUrlRef.current[kind];
    if (existing) {
      try {
        URL.revokeObjectURL(existing);
      } catch {
        // ignore
      }
      objectUrlsRef.current = objectUrlsRef.current.filter((u) => u !== existing);
      slotObjectUrlRef.current[kind] = null;
    }
  };

  const updateAuthStep = (nextStep: ProviderAuthStep) => {
    setAuthStep(nextStep);
    onAuthStepChange?.(nextStep);
  };

  const stopCameraStream = () => {
    if (cameraStreamRef.current) {
      cameraStreamRef.current.getTracks().forEach((track) => track.stop());
      cameraStreamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraStream(null);
  };

  useEffect(() => {
    return () => {
      if (cameraStreamRef.current) {
        cameraStreamRef.current.getTracks().forEach((track) => track.stop());
        cameraStreamRef.current = null;
      }
      objectUrlsRef.current.forEach((url) => URL.revokeObjectURL(url));
      objectUrlsRef.current = [];
    };
  }, []);

  useEffect(() => {
    if (!isOpen) {
      activeCameraSlotRef.current = null;
      stopCameraStream();
      setPickerSlot(null);
      setCameraSlot(null);
      setCameraError('');
      setCameraPermissionDenied(false);
      setCapturedCameraFile(null);
      setCapturedCameraPreview('');
      setUploadingSlot({ front: false, back: false, selfie: false });
      setValidatingSlot({ front: false, back: false, selfie: false });
    }
  }, [isOpen]);

  useEffect(() => {
    const videoEl = videoRef.current;
    if (videoEl && cameraStream && !capturedCameraPreview) {
      videoEl.srcObject = cameraStream;
      videoEl.play().catch(() => {
        // Auto-play may resolve lazily once metadata loads
      });
    }
  }, [cameraStream, capturedCameraPreview, cameraSlot]);

  // Restore preserved draft or existing application when modal opens (NEVER wipe selected photos on auth/step changes)
  useEffect(() => {
    const justOpened = isOpen && !prevOpenRef.current;
    prevOpenRef.current = isOpen;
    if (!justOpened) return;

    setSubmittedRecord(initialSubmittedRecord);
    setFieldErrors({});
    setAreaSearchQuery('');
    setErrorMsg(externalError || '');
    setSetupHint('');
    setAuthStep(externalAuthStep || 'form');
    setUploadingSlot({ front: false, back: false, selfie: false });
    setValidatingSlot({ front: false, back: false, selfie: false });
    setSlotError({ front: '', back: '', selfie: '' });
    setSlotWarning({ front: '', back: '', selfie: '' });
    setImgFailedSlot({ front: false, back: false, selfie: false });
    void preloadFaceDetectionModel().catch(() => {
      // Model will retry on selfie capture if preload fails
    });

    const ensurePreviewFromFile = (
      file: File | null,
      fallbackUrl?: string,
      existingPreview?: string
    ): string => {
      if (fallbackUrl && (fallbackUrl.startsWith('data:image/') || fallbackUrl.startsWith('https://'))) {
        return fallbackUrl;
      }
      if (
        existingPreview &&
        (existingPreview.startsWith('data:image/') || existingPreview.startsWith('https://'))
      ) {
        return existingPreview;
      }
      if (file) {
        const freshUrl = URL.createObjectURL(file);
        objectUrlsRef.current.push(freshUrl);
        return freshUrl;
      }
      return fallbackUrl || existingPreview || '';
    };

    if (preservedDraft) {
      setName(preservedDraft.name || '');
      setPhone(preservedDraft.phone ? formatPkMobileInput(preservedDraft.phone) : '');
      setCnicNumber(
        preservedDraft.cnicNumber ? formatCnicInput(preservedDraft.cnicNumber) : ''
      );
      setPayoutWallet(
        preservedDraft.payoutWallet ? formatPkMobileInput(preservedDraft.payoutWallet) : ''
      );
      setSelectedSkills(formatSkillsForDraft(preservedDraft.specialty));
      const draftAreaSplit = splitSavedArea(preservedDraft.area);
      setArea(draftAreaSplit.area);
      setCustomArea(draftAreaSplit.customArea);
      setCnicFrontUrl(preservedDraft.cnicFrontUrl || '');
      setCnicBackUrl(preservedDraft.cnicBackUrl || '');
      setSelfieUrl(preservedDraft.selfieUrl || '');
      setCnicFrontFile(preservedDraft.cnicFrontFile || null);
      setCnicBackFile(preservedDraft.cnicBackFile || null);
      setSelfieFile(preservedDraft.selfieFile || null);
      setSelfieSource(preservedDraft.selfieSource);
      setCnicFrontPreview(
        ensurePreviewFromFile(
          preservedDraft.cnicFrontFile,
          preservedDraft.cnicFrontUrl,
          preservedDraft.cnicFrontPreview
        )
      );
      setCnicBackPreview(
        ensurePreviewFromFile(
          preservedDraft.cnicBackFile,
          preservedDraft.cnicBackUrl,
          preservedDraft.cnicBackPreview
        )
      );
      setSelfiePreview(
        ensurePreviewFromFile(
          preservedDraft.selfieFile,
          preservedDraft.selfieUrl,
          preservedDraft.selfiePreview
        )
      );
      return;
    }

    if (existingApplication) {
      setName(existingApplication.name || user?.fullName || '');
      setPhone(
        existingApplication.phone
          ? formatPkMobileInput(existingApplication.phone)
          : user?.phone
          ? formatPkMobileInput(user.phone)
          : ''
      );
      setCnicNumber(
        existingApplication.cnicNumber ? formatCnicInput(existingApplication.cnicNumber) : ''
      );
      setPayoutWallet(
        existingApplication.payoutWallet
          ? formatPkMobileInput(existingApplication.payoutWallet)
          : ''
      );
      setSelectedSkills(formatSkillsForDraft(existingApplication.specialty));
      const existingAreaSplit = splitSavedArea(existingApplication.area);
      setArea(existingAreaSplit.area);
      setCustomArea(existingAreaSplit.customArea);
      setCnicFrontUrl(existingApplication.cnicFrontUrl || '');
      setCnicBackUrl(existingApplication.cnicBackUrl || '');
      setSelfieUrl(existingApplication.selfieUrl || '');
      setCnicFrontPreview(existingApplication.cnicFrontUrl || '');
      setCnicBackPreview(existingApplication.cnicBackUrl || '');
      setSelfiePreview(existingApplication.selfieUrl || '');
      setSelfieSource(existingApplication.selfieSource);
    } else {
      setName(user?.fullName || '');
      setPhone(user?.phone ? formatPkMobileInput(user.phone) : '');
      setCnicNumber('');
      setPayoutWallet('');
      setSelectedSkills([]);
      setArea('');
      setCustomArea('');
      setCnicFrontUrl('');
      setCnicBackUrl('');
      setSelfieUrl('');
      setCnicFrontPreview('');
      setCnicBackPreview('');
      setSelfiePreview('');
      setSelfieSource(undefined);
    }
    setCnicFrontFile(null);
    setCnicBackFile(null);
    setSelfieFile(null);
  }, [
    isOpen,
    preservedDraft,
    existingApplication,
    user?.fullName,
    user?.phone,
    initialSubmittedRecord,
    externalError,
    externalAuthStep,
  ]);

  useEffect(() => {
    if (!isOpen || !externalAuthStep) return;
    if (externalAuthStep !== authStep) {
      setAuthStep(externalAuthStep);
    }
  }, [isOpen, externalAuthStep, authStep]);

  useEffect(() => {
    if (initialSubmittedRecord) {
      setSubmittedRecord(initialSubmittedRecord);
      setIsSaving(false);
    }
  }, [initialSubmittedRecord]);

  useEffect(() => {
    if (externalError) {
      console.error('[PartnerApplication] External submit error:', externalError);
      setErrorMsg(sanitizeSubmitError(externalError));
      setIsSaving(false);
    }
  }, [externalError]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isUploadingExternal) {
        if (cameraSlot) {
          activeCameraSlotRef.current = null;
          stopCameraStream();
          setCameraSlot(null);
          setCapturedCameraFile(null);
          setCapturedCameraPreview('');
          setCameraError('');
          setCameraPermissionDenied(false);
          return;
        }
        if (pickerSlot) {
          setPickerSlot(null);
          return;
        }
        if (!isSaving) {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, isSaving, isUploadingExternal, cameraSlot, pickerSlot, authStep, submittedRecord, onClose]);

  if (!isOpen) return null;

  const anySlotUploading =
    uploadingSlot.front || uploadingSlot.back || uploadingSlot.selfie;
  const anySlotValidating =
    validatingSlot.front || validatingSlot.back || validatingSlot.selfie;
  const busy = isSaving || isUploadingExternal || anySlotUploading || anySlotValidating;
  const shownError = errorMsg || (externalError ? sanitizeSubmitError(externalError) : '');

  const setPhotoState = (
    kind: WorkerPhotoKind,
    file: File | null,
    previewUrl: string,
    remoteUrl: string
  ) => {
    if (kind === 'front') {
      if (file !== undefined) setCnicFrontFile(file);
      setCnicFrontPreview(previewUrl);
      setCnicFrontUrl(remoteUrl);
    } else if (kind === 'back') {
      if (file !== undefined) setCnicBackFile(file);
      setCnicBackPreview(previewUrl);
      setCnicBackUrl(remoteUrl);
    } else {
      if (file !== undefined) setSelfieFile(file);
      setSelfiePreview(previewUrl);
      setSelfieUrl(remoteUrl);
    }
  };

  const getSlotTitle = (kind: WorkerPhotoKind) => {
    return kind === 'front' ? 'CNIC Front' : kind === 'back' ? 'CNIC Back' : 'Selfie Photo';
  };

  const processPhotoFile = async (
    kind: WorkerPhotoKind,
    file: File,
    source?: 'camera' | 'gallery'
  ) => {
    const gen = ++uploadGenRef.current[kind];
    const isStale = () => uploadGenRef.current[kind] !== gen;

    setErrorMsg('');
    setSlotError((prev) => ({ ...prev, [kind]: '' }));
    setSlotWarning((prev) => ({ ...prev, [kind]: '' }));
    setImgFailedSlot((prev) => ({ ...prev, [kind]: false }));
    setFieldErrors((prev) => ({ ...prev, [kind]: undefined }));

    const label = getSlotTitle(kind);
    const validationErr = validateCnicImageFile(file, label, language);
    if (validationErr) {
      revokeSlotObjectUrl(kind);
      setPhotoState(kind, null, '', '');
      if (kind === 'selfie') setSelfieSource(undefined);
      setSlotError((prev) => ({ ...prev, [kind]: validationErr }));
      setFieldErrors((prev) => ({ ...prev, [kind]: validationErr }));
      setErrorMsg(validationErr);
      playErrorBeep();
      return;
    }

    const isGallerySelfie = kind === 'selfie' && source === 'gallery';

    setValidatingSlot((prev) => ({ ...prev, [kind]: true }));
    try {
      if (kind === 'selfie') {
        if (isGallerySelfie) {
          // Gallery selfie must NEVER block onboarding due to strict/failing face detection.
          try {
            const faceCheck = await validateSelfieHasFace(file, language);
            if (!faceCheck.valid) {
              console.warn(
                '[PartnerApplication] Gallery selfie face check did not detect a clear face; accepting with selfieSource="gallery" for admin Photo Verification Pending.'
              );
            }
          } catch (faceErr) {
            console.warn(
              '[PartnerApplication] Gallery selfie face check failed; accepting with selfieSource="gallery" for admin Photo Verification Pending:',
              faceErr
            );
          }
          if (isStale()) return;
        } else {
          // Keep camera selfie face check strict as before.
          const faceCheck = await validateSelfieHasFace(file, language);
          if (isStale()) return;
          if (!faceCheck.valid) {
            const msg = faceCheck.error || getSelfieNoFaceError(language);
            revokeSlotObjectUrl(kind);
            setPhotoState('selfie', null, '', '');
            setSelfieSource(undefined);
            setSlotError((prev) => ({ ...prev, selfie: msg }));
            setFieldErrors((prev) => ({ ...prev, selfie: msg }));
            setErrorMsg(msg);
            playErrorBeep();
            return;
          }
        }
      } else {
        try {
          const aspectCheck = await checkCnicAspectRatio(file, language);
          if (!isStale() && aspectCheck.warning) {
            setSlotWarning((prev) => ({ ...prev, [kind]: aspectCheck.warning || '' }));
          }
        } catch (aspectErr) {
          console.warn(`[PartnerApplication] ${label} aspect check skipped:`, aspectErr);
        }
      }
    } finally {
      if (!isStale()) {
        setValidatingSlot((prev) => ({ ...prev, [kind]: false }));
      }
    }

    if (isStale()) return;

    // Show temporary object URL while compressing to a reliable JPEG base64 data URL.
    revokeSlotObjectUrl(kind);
    const tempPreviewUrl = URL.createObjectURL(file);
    slotObjectUrlRef.current[kind] = tempPreviewUrl;
    objectUrlsRef.current.push(tempPreviewUrl);

    setPhotoState(kind, file, tempPreviewUrl, '');
    if (kind === 'selfie') {
      setSelfieSource(source || 'gallery');
    }
    setFieldErrors((prev) => ({ ...prev, [kind]: undefined }));

    // Compress immediately (whether signed in or draft) so the preview becomes a reliable
    // data:image/jpeg;base64,... URL that never breaks across mobile browsers / HEIC / modal steps.
    const activeUid = user?.id || auth.currentUser?.uid || 'draft';
    setUploadingSlot((prev) => ({ ...prev, [kind]: true }));
    try {
      const compressedDataUrl = await uploadWorkerPhoto(activeUid, kind, file);
      if (isStale()) return;
      if (!compressedDataUrl || !compressedDataUrl.startsWith('data:image/jpeg;base64,')) {
        throw new Error('Compressed photo returned invalid image data.');
      }
      setImgFailedSlot((prev) => ({ ...prev, [kind]: false }));
      setPhotoState(kind, file, compressedDataUrl, compressedDataUrl);
      if (kind === 'selfie') {
        setSelfieSource(source || 'gallery');
      }
      // Safe to revoke temporary blob URL now that img src is the JPEG data URL.
      revokeSlotObjectUrl(kind);
    } catch (err: unknown) {
      if (isStale()) return;
      const realErrMsg = err instanceof Error ? err.message : String(err);
      console.error(`[PartnerApplication] ${label} compression/upload failed:`, {
        kind,
        source,
        fileName: file.name,
        fileType: file.type,
        fileSize: file.size,
        error: realErrMsg,
      });
      const message =
        realErrMsg === 'PHOTO_UNREADABLE'
          ? `${label}: Yeh image format browser read nahi kar saka. Meharbani kar ke JPG ya PNG photo chunein.`
          : realErrMsg === 'PHOTO_TOO_LARGE'
          ? `${label}: Tasveer bohot bari hai. Choti ya clear photo chunein.`
          : realErrMsg === 'PHOTO_EMPTY'
          ? `${label}: File khali hai. Dobara saaf tasveer chunein.`
          : `${label} upload nahi ho saki (${realErrMsg}). Dobara koshish karein.`;
      revokeSlotObjectUrl(kind);
      setPhotoState(kind, null, '', '');
      if (kind === 'selfie') setSelfieSource(undefined);
      setSlotError((prev) => ({ ...prev, [kind]: message }));
      setFieldErrors((prev) => ({ ...prev, [kind]: message }));
      setErrorMsg(message);
      playErrorBeep();
    } finally {
      if (!isStale()) {
        setUploadingSlot((prev) => ({ ...prev, [kind]: false }));
      }
    }
  };

  const handlePhotoFileChange = async (
    kind: WorkerPhotoKind,
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const inputEl = e.currentTarget;
    const rawFile = inputEl.files?.[0] || null;
    if (!rawFile) return;

    const gen = ++uploadGenRef.current[kind];
    const isStale = () => uploadGenRef.current[kind] !== gen;
    const label = getSlotTitle(kind);
    const startMs = Date.now();

    setErrorMsg('');
    setSlotError((prev) => ({ ...prev, [kind]: '' }));
    setSlotWarning((prev) => ({ ...prev, [kind]: '' }));
    setImgFailedSlot((prev) => ({ ...prev, [kind]: false }));
    setFieldErrors((prev) => ({ ...prev, [kind]: undefined }));
    setValidatingSlot((prev) => ({ ...prev, [kind]: false }));

    console.log('[DEBUG][GalleryUpload] file selected:', {
      kind,
      name: rawFile.name,
      type: rawFile.type || '(empty)',
      size: rawFile.size,
      sizeKB: Math.round((rawFile.size * 10) / 1024) / 10,
    });

    const GALLERY_HARD_TIMEOUT_MS = 20_000;

    try {
      await withHardTimeout(
        (async () => {
          // 1) Check format BEFORE compression (reads only first 16 bytes; never invokes heic2any)
          const formatCheck = await checkGalleryFileFormat(rawFile);
          if (isStale()) return;

          if (!formatCheck.supported) {
            const msg = formatCheck.reason || GALLERY_UNSUPPORTED_FORMAT_MSG;
            console.warn('[DEBUG][GalleryUpload] unsupported format rejected before compression:', {
              kind,
              name: rawFile.name,
              type: rawFile.type || '(empty)',
              detectedMime: formatCheck.detectedMime,
              isHeicOrUnsupported: formatCheck.isHeicOrUnsupported,
              reason: msg,
            });
            revokeSlotObjectUrl(kind);
            setPhotoState(kind, null, '', '');
            if (kind === 'selfie') setSelfieSource(undefined);
            setSlotError((prev) => ({ ...prev, [kind]: msg }));
            setFieldErrors((prev) => ({ ...prev, [kind]: msg }));
            setErrorMsg(msg);
            playErrorBeep();
            return;
          }

          // 2) Start compression with canvas (max 1280px, JPEG quality 0.7)
          setUploadingSlot((prev) => ({ ...prev, [kind]: true }));
          const compressStartMs = Date.now();
          console.log('[DEBUG][GalleryUpload] compression start:', {
            kind,
            detectedMime: formatCheck.detectedMime,
            originalSize: rawFile.size,
            maxDimension: 1280,
            quality: 0.7,
          });

          const compressed = await compressGalleryPhoto(rawFile);
          if (isStale()) return;

          console.log('[DEBUG][GalleryUpload] compression end:', {
            kind,
            newSize: compressed.sizeBytes,
            newSizeKB: compressed.sizeKB,
            newType: compressed.mimeType,
            width: compressed.width,
            height: compressed.height,
            durationMs: Date.now() - compressStartMs,
          });

          // 3) Commit preview URL from compressed data URL (never a revoked blob URL)
          console.log('[DEBUG][GalleryUpload] preview URL created:', {
            kind,
            previewType: compressed.previewType,
            length: compressed.dataUrl.length,
            revokedEarly: false,
          });
          revokeSlotObjectUrl(kind);
          setImgFailedSlot((prev) => ({ ...prev, [kind]: false }));
          setPhotoState(kind, rawFile, compressed.dataUrl, compressed.dataUrl);

          if (kind === 'selfie') {
            setSelfieSource('gallery');
            setSlotWarning((prev) => ({
              ...prev,
              selfie: 'Gallery selfie accepted — Admin Photo Verification Pending.',
            }));
          }

          // 4) Upload stage (existing storage path keeps compressed base64 JPEG for workers/{uid} submit)
          const activeUid = user?.id || auth.currentUser?.uid || 'pending-auth';
          console.log('[DEBUG][GalleryUpload] upload start:', {
            kind,
            uid: activeUid,
            storageMode: 'firestore-base64',
            sizeKB: compressed.sizeKB,
          });
          console.log('[DEBUG][GalleryUpload] upload success:', {
            kind,
            uid: activeUid,
            storageMode: 'firestore-base64',
            sizeKB: compressed.sizeKB,
            totalMs: Date.now() - startMs,
          });
        })(),
        GALLERY_HARD_TIMEOUT_MS,
        'gallery-photo-upload'
      );
    } catch (err: unknown) {
      if (isStale()) return;
      const realErrMsg = err instanceof Error ? err.message : String(err || 'Unknown error');
      console.error('[DEBUG][GalleryUpload] upload failure:', {
        kind,
        name: rawFile.name,
        type: rawFile.type || '(empty)',
        size: rawFile.size,
        error: realErrMsg,
        elapsedMs: Date.now() - startMs,
      });

      const message = realErrMsg.startsWith('TIMEOUT:')
        ? GALLERY_UPLOAD_TIMEOUT_MSG
        : realErrMsg === 'UNSUPPORTED_FORMAT'
        ? GALLERY_UNSUPPORTED_FORMAT_MSG
        : `${label}: ${realErrMsg}`;

      revokeSlotObjectUrl(kind);
      setPhotoState(kind, null, '', '');
      if (kind === 'selfie') setSelfieSource(undefined);
      setSlotError((prev) => ({ ...prev, [kind]: message }));
      setFieldErrors((prev) => ({ ...prev, [kind]: message }));
      setErrorMsg(message);
      playErrorBeep();
    } finally {
      if (!isStale()) {
        setUploadingSlot((prev) => ({ ...prev, [kind]: false }));
        setValidatingSlot((prev) => ({ ...prev, [kind]: false }));
      }
      // Clear input value in finally so Android content:// handles remain valid during decode
      try {
        inputEl.value = '';
      } catch {
        // ignore
      }
    }
  };

  const closeCameraModal = () => {
    activeCameraSlotRef.current = null;
    stopCameraStream();
    setCameraSlot(null);
    setCameraStarting(false);
    setCameraError('');
    setCameraPermissionDenied(false);
    setCapturedCameraFile(null);
    setCapturedCameraPreview('');
  };

  const openCameraForSlot = async (kind: WorkerPhotoKind) => {
    setPickerSlot(null);
    stopCameraStream();
    activeCameraSlotRef.current = kind;
    setCameraSlot(kind);
    setCameraStarting(true);
    setCameraError('');
    setCameraPermissionDenied(false);
    setCapturedCameraFile(null);
    setCapturedCameraPreview('');

    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setCameraStarting(false);
      setCameraError(
        kind === 'selfie'
          ? 'Camera nahi khul raha, gallery se apni saaf photo laga dein.'
          : isUr
          ? 'Is browser mein camera dastiyab nahi hai. Meharbani kar ke Gallery se tasveer chunein.'
          : 'Camera is not supported on this browser or insecure connection. Please use Choose from Gallery.'
      );
      return;
    }

    const desiredFacing: 'user' | 'environment' =
      kind === 'selfie' ? 'user' : 'environment';

    const requestStreamWithFacing = async (): Promise<MediaStream> => {
      try {
        return await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { exact: desiredFacing },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
          audio: false,
        });
      } catch (err: unknown) {
        const errName = (err as { name?: string })?.name || '';
        if (errName === 'OverconstrainedError' || errName === 'ConstraintNotSatisfiedError') {
          try {
            return await navigator.mediaDevices.getUserMedia({
              video: {
                facingMode: { ideal: desiredFacing },
                width: { ideal: 1280 },
                height: { ideal: 720 },
              },
              audio: false,
            });
          } catch (fallbackErr: unknown) {
            const fbName = (fallbackErr as { name?: string })?.name || '';
            if (
              fbName === 'OverconstrainedError' ||
              fbName === 'ConstraintNotSatisfiedError'
            ) {
              return await navigator.mediaDevices.getUserMedia({
                video: true,
                audio: false,
              });
            }
            throw fallbackErr;
          }
        }
        throw err;
      }
    };

    try {
      const stream = await requestStreamWithFacing();
      if (activeCameraSlotRef.current !== kind) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      cameraStreamRef.current = stream;
      setCameraStream(stream);
    } catch (err: unknown) {
      if (activeCameraSlotRef.current !== kind) return;
      const errName = (err as { name?: string })?.name || '';
      if (
        errName === 'NotAllowedError' ||
        errName === 'PermissionDeniedError' ||
        errName === 'SecurityError'
      ) {
        setCameraPermissionDenied(true);
        setCameraError(
          kind === 'selfie'
            ? 'Camera nahi khul raha, gallery se apni saaf photo laga dein.'
            : isUr
            ? 'Camera ki ijazat nahi mili. Browser settings se Camera ki ijazat dein ya Gallery se tasveer chunein.'
            : 'Camera permission was denied. Please allow Camera access in your browser settings and tap Try Again, or choose a photo from Gallery.'
        );
      } else if (errName === 'NotFoundError' || errName === 'DevicesNotFoundError') {
        setCameraError(
          kind === 'selfie'
            ? 'Camera nahi khul raha, gallery se apni saaf photo laga dein.'
            : isUr
            ? 'Is device mein camera nahi mila. Meharbani kar ke Gallery se tasveer chunein.'
            : 'No camera was detected on this device. Please use Choose from Gallery instead.'
        );
      } else if (errName === 'NotReadableError' || errName === 'TrackStartError') {
        setCameraError(
          kind === 'selfie'
            ? 'Camera nahi khul raha, gallery se apni saaf photo laga dein.'
            : isUr
            ? 'Camera kisi aur app mein chal raha hai. Doosri app band kar ke dobara koshish karein.'
            : 'Camera is busy in another app. Close the other app and tap Try Again.'
        );
      } else {
        setCameraError(
          kind === 'selfie'
            ? 'Camera nahi khul raha, gallery se apni saaf photo laga dein.'
            : err instanceof Error
            ? err.message
            : isUr
            ? 'Camera nahi khul saka. Dobara koshish karein ya Gallery se chunein.'
            : 'Unable to open camera. Please try again or choose from Gallery.'
        );
      }
    } finally {
      setCameraStarting(false);
    }
  };

  const handleCaptureCameraFrame = () => {
    const videoEl = videoRef.current;
    if (!videoEl || !cameraSlot) return;
    if (videoEl.videoWidth === 0 || videoEl.videoHeight === 0) {
      setCameraError(
        isUr
          ? 'Camera abhi khul raha hai. Ek second ruk kar dobara Tasveer Khinchein dabayein.'
          : 'Camera is still warming up. Please wait a second and tap Capture again.'
      );
      return;
    }

    const width = videoEl.videoWidth;
    const height = videoEl.videoHeight;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    if (cameraSlot === 'selfie') {
      ctx.translate(width, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(videoEl, 0, 0, width, height);

    canvas.toBlob(
      (blob) => {
        if (!blob) {
          setCameraError(
            isUr
              ? 'Tasveer khinch nahi saki. Dobara koshish karein.'
              : 'Could not capture photo. Please try again.'
          );
          return;
        }
        const file = new File([blob], `${cameraSlot}-${Date.now()}.jpg`, {
          type: 'image/jpeg',
        });
        const previewUrl = URL.createObjectURL(file);
        objectUrlsRef.current.push(previewUrl);
        stopCameraStream();
        setCapturedCameraFile(file);
        setCapturedCameraPreview(previewUrl);
      },
      'image/jpeg',
      0.92
    );
  };

  const handleRetakeInCamera = () => {
    if (!cameraSlot) return;
    void openCameraForSlot(cameraSlot);
  };

  const handleConfirmCameraPhoto = async () => {
    if (!cameraSlot || !capturedCameraFile) return;
    const targetSlot = cameraSlot;
    const fileToSave = capturedCameraFile;
    closeCameraModal();
    await processPhotoFile(targetSlot, fileToSave, targetSlot === 'selfie' ? 'camera' : undefined);
  };

  const handlePickFromGallery = (kind: WorkerPhotoKind) => {
    setPickerSlot(null);
    const inputEl = galleryInputRefs.current[kind];
    if (inputEl) {
      inputEl.value = '';
      inputEl.click();
    }
  };

  const validateFields = (): boolean => {
    setErrorMsg('');
    setSetupHint('');

    if (anySlotUploading || anySlotValidating) {
      setErrorMsg(
        anySlotValidating
          ? isUr
            ? 'Meharbani kar ke intezar karein, aapki tasveer check ho rahi hai...'
            : 'Please wait while your photo is being verified...'
          : isUr
          ? 'Meharbani kar ke intezar karein, aapki tasveer upload ho rahi hai...'
          : 'Please wait while your photo finishes uploading...'
      );
      return false;
    }

    const nextErrors: Partial<
      Record<'name' | 'phone' | 'cnicNumber' | 'payoutWallet' | 'specialty' | 'area' | 'front' | 'back' | 'selfie', string>
    > = {};

    if (name.trim().length < 2) {
      nextErrors.name = requiredError;
    }
    if (!isValidPkMobileDigits(phone)) {
      nextErrors.phone = mobileFormatError;
    }
    if (!isValidCnicDigits(cnicNumber)) {
      nextErrors.cnicNumber = cnicLengthError;
    }
    if (payoutWallet.trim() && !isValidPkMobileDigits(payoutWallet)) {
      nextErrors.payoutWallet = mobileFormatError;
    }
    if (selectedSkills.length === 0 || !specialty) {
      nextErrors.specialty = isUr
        ? 'Kam az kam ek skill select karein.'
        : 'Please select at least one skill.';
    } else if (selectedSkills.join(', ').length > SPECIALTY_MAX_LENGTH) {
      nextErrors.specialty = isUr
        ? `Skills ${SPECIALTY_MAX_LENGTH} harf se kam honi chahiye.`
        : `Selected skills must be within ${SPECIALTY_MAX_LENGTH} characters.`;
    }
    const isOtherAreaSelected = area === OTHER_AREA_VALUE;
    const resolvedArea = isOtherAreaSelected ? customArea.trim() : area.trim();
    if (!area.trim()) {
      nextErrors.area = AREA_REQUIRED_ERROR;
    } else if (isOtherAreaSelected && (!resolvedArea || resolvedArea.toLowerCase() === 'other')) {
      nextErrors.area = 'Apna area likhein.';
    } else if (isOtherAreaSelected && resolvedArea.length < 2) {
      nextErrors.area = 'Area ka naam kam az kam 2 harf ka hona chahiye.';
    }

    const hasFront = user
      ? Boolean(cnicFrontUrl)
      : Boolean(cnicFrontUrl || cnicFrontFile || cnicFrontPreview);
    const hasBack = user
      ? Boolean(cnicBackUrl)
      : Boolean(cnicBackUrl || cnicBackFile || cnicBackPreview);
    const hasSelfie = user
      ? Boolean(selfieUrl)
      : Boolean(selfieUrl || selfieFile || selfiePreview);

    if (!hasFront) {
      nextErrors.front = slotError.front || requiredError;
    }
    if (!hasBack) {
      nextErrors.back = slotError.back || requiredError;
    }
    if (!hasSelfie) {
      nextErrors.selfie = slotError.selfie || requiredError;
    }

    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors);
      playErrorBeep();
      const firstId = nextErrors.name
        ? 'provider-name'
        : nextErrors.phone
        ? 'provider-phone'
        : nextErrors.cnicNumber
        ? 'provider-cnic-number'
        : nextErrors.payoutWallet
        ? 'provider-wallet'
        : nextErrors.specialty
        ? 'provider-specialty-group'
        : nextErrors.area
        ? 'provider-area-group'
        : 'provider-photos-group';
      document.getElementById(firstId)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return false;
    }

    setFieldErrors({});

    if (slotError.front || slotError.back || slotError.selfie) {
      setErrorMsg(
        slotError.front ||
          slotError.back ||
          slotError.selfie ||
          (isUr
            ? 'Ek tasveer upload nahi ho saki. Meharbani kar ke dobara chunein.'
            : 'One photo failed to upload. Please select it again.')
      );
      playErrorBeep();
      return false;
    }

    return true;
  };

  const resolvedAreaForSave = area === OTHER_AREA_VALUE ? customArea.trim() : area.trim();

  const buildDraft = (): ProviderDraft => ({
    name: name.trim(),
    phone: phone.trim(),
    specialty,
    area: resolvedAreaForSave,
    cnicNumber: cnicNumber.trim(),
    payoutWallet: payoutWallet.trim(),
    cnicFrontUrl: cnicFrontUrl || undefined,
    cnicBackUrl: cnicBackUrl || undefined,
    selfieUrl: selfieUrl || undefined,
    cnicFrontPreview: cnicFrontPreview || undefined,
    cnicBackPreview: cnicBackPreview || undefined,
    selfiePreview: selfiePreview || undefined,
    cnicFrontFile,
    cnicBackFile,
    selfieFile,
    selfieSource,
  });

  const handleCloseModal = () => {
    if (
      !submittedRecord &&
      (name.trim() || phone.trim() || cnicNumber.trim() || cnicFrontFile || cnicBackFile || selfieFile)
    ) {
      onPreserveDraft?.(buildDraft());
    }
    onClose();
  };

  const handleSubmitApplicationForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmittingRef.current || busy) return;
    if (!validateFields()) return;

    const draft = buildDraft();
    setErrorMsg('');
    setSetupHint('');

    if (user && onSubmitApplication) {
      isSubmittingRef.current = true;
      setIsSaving(true);
      try {
        const saved = await onSubmitApplication(draft);
        onPreserveDraft?.(null);
        setSubmittedRecord(saved);
      } catch (err: unknown) {
        console.error('[PartnerApplication] Submit failed:', err);
        setErrorMsg(FRIENDLY_SUBMIT_ERROR);
        playErrorBeep();
      } finally {
        isSubmittingRef.current = false;
        setIsSaving(false);
      }
      return;
    }

    onPreserveDraft?.(draft);
    onPrepareUnauthenticatedSubmit?.(draft);
    setStoredActiveRole('partner');
    setIsSaving(true);
    try {
      googleProvider.setCustomParameters({ prompt: 'select_account' });
      await signInWithPopup(auth, googleProvider);
      updateAuthStep('form');
    } catch (err: unknown) {
      onCancelUnauthenticatedSubmit?.();
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        setErrorMsg(
          isUr
            ? 'Login mukammal hone se pehle Google window band ho gayi.'
            : 'Google sign-in window was closed before finishing.'
        );
      } else if (code === 'auth/popup-blocked') {
        setErrorMsg(
          isUr
            ? 'Browser ne popup rok diya hai. Popups ki ijazat dein aur dobara koshish karein.'
            : 'Popup blocked by browser. Allow popups for this site and try again.'
        );
      } else if (code === 'auth/operation-not-allowed' || code === 'auth/unauthorized-domain') {
        setErrorMsg(
          isUr
            ? 'Firebase Console mein Google Login ya yeh domain abhi chalu nahi hai.'
            : 'Google Login or this domain is not enabled in Firebase Console yet.'
        );
        setSetupHint(
          `Firebase Console (${firebaseProjectId}): Enable Google sign-in method and add "${window.location.hostname}" under Authorized domains.`
        );
      } else {
        setErrorMsg(
          err instanceof Error && err.message
            ? err.message
            : isUr
            ? 'Google se login nahi ho saka. Dobara koshish karein.'
            : 'Unable to sign in with Google right now. Please try again.'
        );
      }
      playErrorBeep();
    } finally {
      setIsSaving(false);
    }
  };

  const renderPhotoUploadCard = (
    kind: WorkerPhotoKind,
    inputId: string,
    title: string,
    subtitle: string,
    previewUrl: string,
    uploadedUrl: string,
    fileObj: File | null,
    IconComponent: React.FC<{ className?: string }>
  ) => {
    const isValidatingThis = validatingSlot[kind];
    const isUploadingThis = uploadingSlot[kind];
    const isCardBusy = isValidatingThis || isUploadingThis;
    const cardError = fieldErrors[kind] || slotError[kind];
    const cardWarning = slotWarning[kind];
    const hasErrorThis = Boolean(cardError);
    const displaySrc = uploadedUrl || previewUrl;
    const isReady = Boolean(uploadedUrl || fileObj || previewUrl);
    const hasImagePreview = Boolean(!hasErrorThis && displaySrc && !isCardBusy);

    return (
      <div>
        <input
          id={inputId}
          ref={(el) => {
            galleryInputRefs.current[kind] = el;
          }}
          type="file"
          accept="image/*"
          onChange={(e) => void handlePhotoFileChange(kind, e)}
          className="sr-only"
        />

        {kind === 'selfie' && !hasImagePreview && !isCardBusy ? (
          <div
            className={`group relative flex flex-col items-center justify-center rounded-2xl border-2 border-dashed bg-[#131620] p-3 text-center transition-colors min-h-[168px] overflow-hidden ${
              hasErrorThis
                ? 'border-red-500 ring-1 ring-red-500/40 bg-red-950/25'
                : 'border-[#D4AF37]/40'
            }`}
          >
            <div className="w-full flex flex-col items-center gap-2">
              <span className="block text-xs sm:text-sm font-bold text-white">{title}</span>
              <button
                type="button"
                disabled={isCardBusy}
                onClick={() => void openCameraForSlot('selfie')}
                className="w-full min-h-[48px] px-4 py-2.5 rounded-xl bg-[#D4AF37] hover:bg-[#E5C76B] text-[#09090B] text-sm font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer transition-colors disabled:opacity-50"
              >
                <Camera className="w-4 h-4" />
                <span>Take Selfie</span>
              </button>
              <button
                type="button"
                disabled={isCardBusy}
                onClick={() => handlePickFromGallery('selfie')}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg border border-white/15 bg-[#0B0D13] hover:border-[#D4AF37]/50 text-[11px] font-semibold text-slate-200 hover:text-white cursor-pointer transition-colors disabled:opacity-50"
              >
                <ImageIcon className="w-3.5 h-3.5 text-[#D4AF37]" />
                <span>Upload from Gallery</span>
              </button>
              {hasErrorThis && (
                <span className="block text-[11px] text-red-300 font-semibold">
                  Upload nakam, dobara koshish karein.
                </span>
              )}
            </div>
          </div>
        ) : (
          <div
            role="button"
            tabIndex={0}
            onClick={() => {
              if (!isCardBusy) setPickerSlot(kind);
            }}
            onKeyDown={(e) => {
              if ((e.key === 'Enter' || e.key === ' ') && !isCardBusy) {
                e.preventDefault();
                setPickerSlot(kind);
              }
            }}
            className={`group relative flex flex-col items-center justify-center rounded-2xl border-2 border-dashed bg-[#131620] p-3 text-center cursor-pointer transition-colors h-[168px] overflow-hidden ${
              hasErrorThis
                ? 'border-red-500 ring-1 ring-red-500/40 bg-red-950/25'
                : isReady && !isCardBusy
                ? 'border-emerald-500 bg-emerald-950/20 shadow-[0_0_16px_rgba(16,185,129,0.16)]'
                : 'border-[#D4AF37]/40 hover:border-[#D4AF37]'
            }`}
          >
            {isCardBusy ? (
              <div className="flex flex-col items-center justify-center gap-2 p-2">
                <Loader2 className="w-7 h-7 text-[#D4AF37] animate-spin" />
                <span className="text-xs font-bold text-[#F4E4B0]">
                  {isValidatingThis
                    ? kind === 'selfie'
                      ? 'Checking Face...'
                      : 'Checking Photo...'
                    : 'Uploading...'}
                </span>
              </div>
            ) : hasImagePreview ? (
              <div className="w-full space-y-2">
                {imgFailedSlot[kind] ? (
                  <div className="w-full h-24 rounded-xl border border-emerald-500/40 bg-[#06070A] flex flex-col items-center justify-center gap-1 text-emerald-300">
                    <ImageIcon className="w-6 h-6 text-emerald-400" />
                    <span className="text-[11px] font-semibold">Photo Ready</span>
                  </div>
                ) : (
                  <img
                    src={displaySrc}
                    alt={`${title} Preview`}
                    onError={() => {
                      console.error(`[PartnerApplication] ${title} preview <img> failed to load:`, {
                        kind,
                        srcPrefix: displaySrc.slice(0, 40),
                        srcLength: displaySrc.length,
                        hasUploadedUrl: Boolean(uploadedUrl),
                      });
                      setImgFailedSlot((prev) => ({ ...prev, [kind]: true }));
                    }}
                    className="w-full h-24 object-contain bg-[#06070A] rounded-xl border border-emerald-500/40"
                  />
                )}
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1 text-[11px] font-extrabold text-emerald-400 truncate">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    <span>Uploaded</span>
                  </span>
                  <button
                    type="button"
                    disabled={isCardBusy}
                    onClick={(e) => {
                      e.stopPropagation();
                      setPickerSlot(kind);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-500/20 text-[11px] font-bold text-emerald-200 cursor-pointer shrink-0"
                  >
                    <RotateCcw className="w-3 h-3 text-emerald-400" />
                    <span>Change Photo</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-1.5 py-2">
                <div
                  className={`w-10 h-10 rounded-xl flex items-center justify-center mx-auto border ${
                    hasErrorThis
                      ? 'bg-red-500/15 border-red-500/45'
                      : 'bg-[#D4AF37]/15 border-[#D4AF37]/30'
                  }`}
                >
                  {hasErrorThis ? (
                    <AlertCircle className="w-5 h-5 text-red-400" />
                  ) : (
                    <IconComponent className="w-5 h-5 text-[#D4AF37]" />
                  )}
                </div>
                <span className="block text-xs sm:text-sm font-bold text-white">{title}</span>
                <span
                  className={`block text-[11px] ${
                    hasErrorThis ? 'text-red-300 font-semibold' : 'text-slate-400'
                  }`}
                >
                  {hasErrorThis ? 'Upload nakam, dobara koshish karein.' : subtitle}
                </span>
              </div>
            )}
          </div>
        )}
        <div className="min-h-[40px] mt-1.5">
          {cardError && (
            <p
              role="alert"
              className="text-xs font-bold text-red-400 leading-snug flex items-start gap-1.5"
            >
              <AlertCircle className="w-3.5 h-3.5 text-red-400 shrink-0 mt-0.5" />
              <span>{cardError}</span>
            </p>
          )}
          {!cardError && cardWarning && (
            <p
              role="status"
              className="text-[11px] font-semibold text-amber-300 leading-snug flex items-start gap-1.5"
            >
              <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
              <span>{cardWarning}</span>
            </p>
          )}
        </div>
      </div>
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#06070A] text-white overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="provider-reg-title"
    >
      <header className="sticky top-0 z-30 bg-[#0B0D13]/95 backdrop-blur-md border-b border-[#D4AF37]/25">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <button
            type="button"
            disabled={isUploadingExternal || busy}
            onClick={handleCloseModal}
            className="min-h-[42px] px-3 py-2 rounded-xl border border-[#D4AF37]/35 hover:bg-white/5 text-xs sm:text-sm font-bold text-[#F4E4B0] inline-flex items-center gap-2 cursor-pointer disabled:opacity-40"
          >
            <ArrowLeft className="w-4 h-4 text-[#D4AF37]" />
            <span>Back</span>
          </button>

          <div className="text-right">
            <p className="text-[11px] font-bold tracking-widest uppercase text-[#D4AF37]">
              LahoreTask Partner
            </p>
            <p className="text-xs font-semibold text-slate-300">
              {selectedSkills.length === 1 && selectedSkills[0] === 'Wedding Rental'
                ? 'Rent: 80% Payout | Sale: 80% Payout | 0% commission on Deposit'
                : 'Customer 20% advance deta hai, 80% naqad kaam ke baad.'}
            </p>
          </div>
        </div>
      </header>

      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-6 sm:py-10 relative">
        {isUploadingExternal && (
          <div className="fixed inset-0 z-40 bg-[#06070A]/90 backdrop-blur-sm flex flex-col items-center justify-center p-6 text-center">
            <Loader2 className="w-11 h-11 text-[#D4AF37] animate-spin mb-3" />
            <p className="font-display text-xl font-bold text-white">
              Uploading Photos &amp; Saving Application...
            </p>
            <p className="mt-1.5 text-sm text-slate-300">
              Aapki CNIC aur selfie tasveerein save ho rahi hain, thori der intezar karein.
            </p>
          </div>
        )}

        {/* Page Hero + Worker Terms */}
        <div className="rounded-2xl bg-gradient-to-br from-[#171308] via-[#0B0D13] to-[#0B0D13] border border-[#D4AF37]/45 p-5 sm:p-6 mb-5 space-y-4">
          <div>
            <p className="text-[11px] font-bold tracking-widest uppercase text-[#D4AF37]">
              Partner Terms &amp; Registration
            </p>
            <h1
              id="provider-reg-title"
              className="font-display text-2xl sm:text-3xl font-bold text-white mt-1"
            >
              Join as Partner
            </h1>
            <p className="mt-1 text-xs sm:text-sm text-slate-300">
              Pehle neeche likhi 3 asaan shartein parhein, phir form bhar kar jama karein.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="rounded-xl bg-[#0B0D13]/90 border border-[#D4AF37]/25 p-3.5">
              <p className="flex items-center gap-1.5 text-xs font-extrabold text-[#F4E4B0]">
                <Briefcase className="w-4 h-4 text-[#D4AF37] shrink-0" />
                <span>1. Work Scope</span>
              </p>
              <p className="mt-1.5 text-xs text-slate-300 leading-relaxed">
                Lahore me AC, bijli, plumbing, solar, shadi jora kiraya, gari dhulai aur courier ka kaam.
              </p>
            </div>

            <div className="rounded-xl bg-[#0B0D13]/90 border border-[#D4AF37]/25 p-3.5">
              <p className="flex items-center gap-1.5 text-xs font-extrabold text-[#F4E4B0]">
                <CreditCard className="w-4 h-4 text-[#D4AF37] shrink-0" />
                <span>2. CNIC Required</span>
              </p>
              <p className="mt-1.5 text-xs text-slate-300 leading-relaxed">
                13 hindson ka CNIC number, aage aur peeche ki tasveer, aur saaf selfie zaroori hai.
              </p>
            </div>

            <div className="rounded-xl bg-[#0B0D13]/90 border border-[#D4AF37]/25 p-3.5">
              <p className="flex items-center gap-1.5 text-xs font-extrabold text-[#F4E4B0]">
                <Wallet className="w-4 h-4 text-[#D4AF37] shrink-0" />
                <span>3. Payment</span>
              </p>
              <p className="mt-1.5 text-xs text-slate-300 leading-relaxed">
                Customer 20% advance company ko deta hai. Kaam mukammal hone ke baad baqi 80% naqad seedha customer se aap wasool karte hain. Wedding:{' '}
                <span className="text-[#F4E4B0] font-bold">80% Rent</span> (20% fee) /{' '}
                <span className="text-[#F4E4B0] font-bold">80% Sale</span> (20% fee). Deposit:{' '}
                <span className="text-emerald-400 font-bold">0% commission</span>.
              </p>
            </div>
          </div>
        </div>

        <div className="bg-[#0B0D13] rounded-2xl border border-[#D4AF37]/30 shadow-2xl overflow-hidden">
          {submittedRecord ? (
            <div className="p-6 sm:p-8 space-y-6">
              <div className="p-5 rounded-2xl bg-[#131620] border border-[#D4AF37]/50 flex items-start gap-3.5">
                <CheckCircle2 className="w-6 h-6 text-emerald-400 shrink-0 mt-0.5" />
                <div>
                  <h2 className="text-lg font-bold text-white">Application Sent!</h2>
                  <p className="mt-1.5 text-sm text-slate-300 leading-relaxed">
                    Shukriya <span className="font-bold text-white">{submittedRecord.name}</span>. Aapki darkhwast aur tasveerein Admin jaanch ke liye bhej di gayi hain. Manzoori ke baad aap kaam dekh sakenge.
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={onClose}
                className="w-full min-h-[52px] px-6 py-3 rounded-xl bg-[#D4AF37] hover:bg-[#E5C76B] text-[#09090B] text-base font-bold cursor-pointer transition-colors"
              >
                Back to Home
              </button>
            </div>
          ) : (
            <form
              onSubmit={handleSubmitApplicationForm}
              className="p-6 sm:p-8 space-y-6"
              noValidate
            >
              {existingApplication &&
                (existingApplication.status === 'Rejected / Blocked' ||
                  Boolean(existingApplication.rejectReason)) && (
                  <div
                    role="alert"
                    className="rounded-xl bg-red-950/60 border border-red-500/50 p-4 flex items-start gap-3"
                  >
                    <AlertTriangle className="w-5 h-5 text-red-400 shrink-0 mt-0.5" />
                    <div className="space-y-1">
                      <p className="text-sm font-bold text-red-200">
                        {isUr ? 'Re-upload Needed' : 'Re-upload Needed'}
                      </p>
                      <p className="text-xs sm:text-sm text-red-200/90 leading-relaxed">
                        {existingApplication.rejectReason ||
                          'Admin ne saaf CNIC ya selfie dobara upload karne ko kaha hai.'}
                      </p>
                    </div>
                  </div>
                )}

              {/* Personal Info */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label
                    htmlFor="provider-name"
                    className="flex items-center gap-1.5 text-xs font-bold text-[#F4E4B0] mb-1.5"
                  >
                    <User className="w-4 h-4 text-[#D4AF37]" />
                    <span>Full Name *</span>
                  </label>
                  <input
                    id="provider-name"
                    type="text"
                    autoComplete="off"
                    value={name}
                    onChange={(e) => {
                      setName(e.target.value);
                      if (fieldErrors.name) {
                        setFieldErrors((prev) => ({ ...prev, name: undefined }));
                      }
                    }}
                    placeholder="Apna poora naam likhein"
                    className={`w-full min-h-[48px] px-3.5 py-2.5 rounded-xl border bg-[#131620] text-base text-white placeholder:text-slate-500 focus:outline-none transition-colors ${
                      fieldErrors.name
                        ? 'border-red-500 ring-1 ring-red-500/60 focus:border-red-500'
                        : 'border-white/20 focus:border-[#D4AF37]'
                    }`}
                    required
                  />
                  {fieldErrors.name && (
                    <p className="mt-1.5 text-xs font-bold text-red-400">{fieldErrors.name}</p>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="provider-phone"
                    className="flex items-center gap-1.5 text-xs font-bold text-[#F4E4B0] mb-1.5"
                  >
                    <Phone className="w-4 h-4 text-[#D4AF37]" />
                    <span>
                      {isUr ? 'Mobile Number *' : 'Mobile Number *'}
                    </span>
                  </label>
                  <input
                    id="provider-phone"
                    type="tel"
                    inputMode="numeric"
                    maxLength={12}
                    autoComplete="off"
                    value={phone}
                    onChange={(e) => {
                      const formatted = formatPkMobileInput(e.target.value);
                      setPhone(formatted);
                      if (fieldErrors.phone && isValidPkMobileDigits(formatted)) {
                        setFieldErrors((prev) => ({ ...prev, phone: undefined }));
                      }
                    }}
                    onBlur={() => {
                      if (!isValidPkMobileDigits(phone)) {
                        setFieldErrors((prev) => ({ ...prev, phone: mobileFormatError }));
                        playErrorBeep();
                      }
                    }}
                    placeholder="03XX-XXXXXXX"
                    className={`w-full min-h-[48px] px-3.5 py-2.5 rounded-xl border bg-[#131620] text-base text-white placeholder:text-slate-500 tabular-nums focus:outline-none transition-colors ${
                      fieldErrors.phone
                        ? 'border-red-500 ring-1 ring-red-500/60 focus:border-red-500'
                        : 'border-white/20 focus:border-[#D4AF37]'
                    }`}
                    required
                  />
                  {fieldErrors.phone && (
                    <p role="alert" className="mt-1.5 text-xs font-bold text-red-400">
                      {fieldErrors.phone}
                    </p>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="provider-cnic-number"
                    className="flex items-center gap-1.5 text-xs font-bold text-[#F4E4B0] mb-1.5"
                  >
                    <CreditCard className="w-4 h-4 text-[#D4AF37]" />
                    <span>{isUr ? 'CNIC Number *' : 'CNIC Number *'}</span>
                  </label>
                  <input
                    id="provider-cnic-number"
                    type="text"
                    inputMode="numeric"
                    maxLength={15}
                    autoComplete="off"
                    value={cnicNumber}
                    onChange={(e) => {
                      const formatted = formatCnicInput(e.target.value);
                      setCnicNumber(formatted);
                      if (fieldErrors.cnicNumber && isValidCnicDigits(formatted)) {
                        setFieldErrors((prev) => ({ ...prev, cnicNumber: undefined }));
                      }
                    }}
                    onBlur={() => {
                      if (!isValidCnicDigits(cnicNumber)) {
                        setFieldErrors((prev) => ({ ...prev, cnicNumber: cnicLengthError }));
                        playErrorBeep();
                      }
                    }}
                    placeholder="35202-XXXXXXX-X"
                    className={`w-full min-h-[48px] px-3.5 py-2.5 rounded-xl border bg-[#131620] text-base text-white placeholder:text-slate-500 tabular-nums focus:outline-none transition-colors ${
                      fieldErrors.cnicNumber
                        ? 'border-red-500 ring-1 ring-red-500/60 focus:border-red-500'
                        : 'border-white/20 focus:border-[#D4AF37]'
                    }`}
                    required
                  />
                  {fieldErrors.cnicNumber && (
                    <p className="mt-1.5 text-xs font-bold text-red-400">{fieldErrors.cnicNumber}</p>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="provider-wallet"
                    className="flex items-center gap-1.5 text-xs font-bold text-[#F4E4B0] mb-1.5"
                  >
                    <Wallet className="w-4 h-4 text-[#D4AF37]" />
                    <span>JazzCash / EasyPaisa Number (Optional)</span>
                  </label>
                  <input
                    id="provider-wallet"
                    type="tel"
                    inputMode="numeric"
                    maxLength={12}
                    autoComplete="off"
                    value={payoutWallet}
                    onChange={(e) => {
                      const formatted = formatPkMobileInput(e.target.value);
                      setPayoutWallet(formatted);
                      if (
                        fieldErrors.payoutWallet &&
                        (!formatted.trim() || isValidPkMobileDigits(formatted))
                      ) {
                        setFieldErrors((prev) => ({ ...prev, payoutWallet: undefined }));
                      }
                    }}
                    onBlur={() => {
                      if (payoutWallet.trim() && !isValidPkMobileDigits(payoutWallet)) {
                        setFieldErrors((prev) => ({
                          ...prev,
                          payoutWallet: mobileFormatError,
                        }));
                        playErrorBeep();
                      } else if (!payoutWallet.trim() && fieldErrors.payoutWallet) {
                        setFieldErrors((prev) => ({ ...prev, payoutWallet: undefined }));
                      }
                    }}
                    placeholder="03XX-XXXXXXX"
                    className={`w-full min-h-[48px] px-3.5 py-2.5 rounded-xl border bg-[#131620] text-base text-white placeholder:text-slate-500 tabular-nums focus:outline-none transition-colors ${
                      fieldErrors.payoutWallet
                        ? 'border-red-500 ring-1 ring-red-500/60 focus:border-red-500'
                        : 'border-white/20 focus:border-[#D4AF37]'
                    }`}
                  />
                  <p className="mt-1 text-[11px] text-slate-400">
                    Bonus ya refund ke liye zaroorat parne par istemal hoga.
                  </p>
                  {fieldErrors.payoutWallet && (
                    <p className="mt-1 text-xs font-bold text-red-400">
                      {fieldErrors.payoutWallet}
                    </p>
                  )}
                </div>
              </div>

              {/* Select Skills (Multi-Select) */}
              <div id="provider-specialty-group">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                  <span className="flex items-center gap-1.5 text-xs font-bold text-[#F4E4B0]">
                    <Briefcase className="w-4 h-4 text-[#D4AF37]" />
                    <span>
                      {isUr
                        ? 'Apni Skills Select Karein (1 ya zyada) *'
                        : 'Select Your Skills (1 or more) *'}
                    </span>
                  </span>
                  {selectedSkills.length > 0 && (
                    <span className="text-[11px] font-bold text-slate-400 tabular-nums">
                      {specialty.length}/{SPECIALTY_MAX_LENGTH}
                    </span>
                  )}
                </div>
                <div
                  className={`grid grid-cols-1 sm:grid-cols-2 gap-2.5 rounded-xl border p-2 transition-colors ${
                    fieldErrors.specialty
                      ? 'border-red-500 ring-1 ring-red-500/60 bg-red-950/15'
                      : 'border-transparent bg-transparent'
                  }`}
                >
                  {SKILL_OPTIONS.map((skill) => {
                    const meta = CANONICAL_SKILL_LABELS[skill];
                    const active = selectedSkills.includes(skill);
                    const toggleSkill = () => {
                      setSelectedSkills((prev) => {
                        if (prev.includes(skill)) {
                          return prev.filter((s) => s !== skill);
                        }
                        const next = [...prev, skill];
                        if (next.join(', ').length > SPECIALTY_MAX_LENGTH) {
                          setFieldErrors((errs) => ({
                            ...errs,
                            specialty: isUr
                              ? `Skills ${SPECIALTY_MAX_LENGTH} harf se kam honi chahiye.`
                              : `Skills must be ${SPECIALTY_MAX_LENGTH} characters or less.`,
                          }));
                          return prev;
                        }
                        return next;
                      });
                      if (fieldErrors.specialty) {
                        setFieldErrors((prev) => ({ ...prev, specialty: undefined }));
                      }
                    };
                    return (
                      <label
                        key={skill}
                        className={`min-h-[68px] px-4 py-2.5 rounded-xl border text-left flex items-center gap-3 overflow-hidden transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#D4AF37] border-[#D4AF37] text-[#09090B]'
                            : 'bg-[#131620] border-white/15 text-white hover:border-[#D4AF37]'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={active}
                          onChange={toggleSkill}
                          className="w-4 h-4 accent-[#09090B] rounded shrink-0 cursor-pointer"
                        />
                        <span className="min-w-0 flex-1">
                          <span className="flex flex-wrap items-center gap-1.5 text-sm font-bold leading-snug">
                            <span>{isUr ? meta.ur : meta.en}</span>
                            {meta.comingSoon && (
                              <span
                                className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                                  active
                                    ? 'bg-[#09090B]/15 text-[#09090B]'
                                    : 'bg-amber-950/70 text-amber-300 border border-amber-500/35'
                                }`}
                              >
                                {isUr ? 'Jald Aa Raha Hai' : 'Coming Soon'}
                              </span>
                            )}
                          </span>
                          <span
                            className={`block text-xs mt-0.5 ${
                              active ? 'text-[#09090B]/80 font-medium' : 'text-slate-400'
                            }`}
                          >
                            {isUr ? meta.subtitleUr : meta.subtitleEn}
                          </span>
                        </span>
                      </label>
                    );
                  })}
                </div>
                {fieldErrors.specialty && (
                  <p role="alert" className="mt-1.5 text-xs font-bold text-red-400">
                    {fieldErrors.specialty}
                  </p>
                )}
                {selectedSkills.length > 0 && (
                  <div className="mt-2.5 rounded-xl bg-[#131620] border border-[#D4AF37]/40 px-3.5 py-2.5 flex items-center gap-2 text-xs font-bold text-[#F4E4B0]">
                    <Wallet className="w-4 h-4 text-[#D4AF37] shrink-0" />
                    <span className="font-normal">
                      {selectedSkills.length === 1 && selectedSkills[0] === 'Wedding Rental'
                        ? 'Rent: 80% Payout | Sale: 80% Payout | 0% commission on Deposit'
                        : 'Customer 20% advance company ko deta hai. Kaam mukammal hone ke baad baqi 80% naqad seedha customer se aap wasool karte hain.'}
                    </span>
                  </div>
                )}
              </div>

              {/* Select Area (matching customer booking search + list) */}
              <div id="provider-area-group">
                <label
                  htmlFor="provider-area-search"
                  className="flex items-center gap-1.5 text-xs font-bold text-[#F4E4B0] mb-1.5"
                >
                  <MapPin className="w-4 h-4 text-[#D4AF37]" />
                  <span>Area / Society in Lahore *</span>
                </label>
                <div className="relative mb-1.5">
                  <Search className="w-3.5 h-3.5 text-slate-400 pointer-events-none absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    id="provider-area-search"
                    type="text"
                    value={areaSearchQuery}
                    onChange={(e) => setAreaSearchQuery(e.target.value)}
                    placeholder="Area search karein (e.g. Ichhra)..."
                    aria-label="Search area"
                    autoComplete="off"
                    className="w-full min-h-[40px] pl-8 pr-8 rounded-xl bg-[#0B0D13] border border-[#D4AF37]/25 text-xs sm:text-sm font-medium text-white placeholder:text-slate-500 focus:outline-none focus:border-[#D4AF37]"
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
                            setArea(opt);
                            if (opt !== OTHER_AREA_VALUE) {
                              setCustomArea('');
                            }
                            setAreaSearchQuery('');
                            if (fieldErrors.area && (opt !== OTHER_AREA_VALUE || customArea.trim())) {
                              setFieldErrors((prev) => ({ ...prev, area: undefined }));
                            }
                          }}
                          className={`w-full px-3.5 py-2.5 text-left text-xs font-semibold flex items-center justify-between gap-2 border-b border-white/10 last:border-b-0 cursor-pointer transition-colors ${
                            area === opt
                              ? 'bg-[#D4AF37]/20 text-[#F4E4B0]'
                              : 'text-white hover:bg-[#D4AF37]/15'
                          }`}
                        >
                          <span>{opt === 'Other' ? 'Other (apna area khud likhein)' : opt}</span>
                          {area === opt && <CheckCircle2 className="w-3.5 h-3.5 text-[#D4AF37]" />}
                        </button>
                      ))}
                    </div>
                  );
                })()}

                <select
                  id="provider-area-select"
                  value={area}
                  onChange={(e) => {
                    const nextVal = e.target.value;
                    setArea(nextVal);
                    if (nextVal !== OTHER_AREA_VALUE) {
                      setCustomArea('');
                    }
                    if (fieldErrors.area && nextVal && (nextVal !== OTHER_AREA_VALUE || customArea.trim())) {
                      setFieldErrors((prev) => ({ ...prev, area: undefined }));
                    }
                  }}
                  aria-label="Select Area / Society"
                  className={`w-full min-h-[46px] px-3.5 rounded-xl bg-[#131620] border text-sm font-semibold text-white focus:outline-none transition-colors ${
                    fieldErrors.area && area !== OTHER_AREA_VALUE
                      ? 'border-red-500 ring-1 ring-red-500/60 focus:border-red-500'
                      : 'border-[#D4AF37]/30 focus:border-[#D4AF37]'
                  }`}
                >
                  <option value="">Select Area / Society</option>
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

                {area === OTHER_AREA_VALUE && (
                  <div className="mt-2.5">
                    <label
                      htmlFor="provider-custom-area"
                      className="flex items-center gap-1.5 text-xs font-bold text-[#F4E4B0] mb-1.5"
                    >
                      <MapPin className="w-4 h-4 text-[#D4AF37]" />
                      <span>Apna Area Likhein *</span>
                    </label>
                    <p className="text-[11px] text-slate-400 mb-1.5">
                      Agar aapka ilaka oopar list me nahi hai to yahan likhein.
                    </p>
                    <input
                      id="provider-custom-area"
                      type="text"
                      autoComplete="off"
                      maxLength={CUSTOM_BOOKING_AREA_MAX_LENGTH}
                      value={customArea}
                      onChange={(e) => {
                        setCustomArea(e.target.value);
                        if (fieldErrors.area && e.target.value.trim().length >= 2) {
                          setFieldErrors((prev) => ({ ...prev, area: undefined }));
                        }
                      }}
                      placeholder="e.g. Mughalpura, Baghbanpura"
                      required={area === OTHER_AREA_VALUE}
                      className={`w-full h-[48px] px-3.5 py-2.5 rounded-xl border bg-[#131620] text-base text-white placeholder:text-slate-500 focus:outline-none transition-colors ${
                        fieldErrors.area && area === OTHER_AREA_VALUE
                          ? 'border-red-500 ring-1 ring-red-500/60 focus:border-red-500'
                          : 'border-[#D4AF37]/40 focus:border-[#D4AF37]'
                      }`}
                    />
                  </div>
                )}

                <div className="min-h-[22px] mt-1">
                  {fieldErrors.area && (
                    <p role="alert" className="text-xs font-bold text-red-400">
                      {fieldErrors.area}
                    </p>
                  )}
                </div>
              </div>

              {/* CNIC Front, CNIC Back & Selfie Photo Uploads */}
              <div id="provider-photos-group">
                <span className="flex items-center gap-1.5 text-xs font-bold text-[#F4E4B0] mb-2">
                  <Camera className="w-4 h-4 text-[#D4AF37]" />
                  <span>CNIC Front, CNIC Back &amp; Selfie Photo *</span>
                </span>
                <div className="mb-3 rounded-xl bg-[#131620] border border-[#D4AF37]/35 px-3.5 py-2.5 flex items-start gap-2.5 text-xs text-[#F4E4B0]">
                  <Info className="w-4 h-4 text-[#D4AF37] shrink-0 mt-0.5" />
                  <span className="font-semibold leading-relaxed">
                    CNIC number aur tasveer saaf nazar aani chahiye.
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                  {renderPhotoUploadCard(
                    'front',
                    'provider-cnic-front',
                    'CNIC Front *',
                    'Aage ki tasveer lagayein',
                    cnicFrontPreview,
                    cnicFrontUrl,
                    cnicFrontFile,
                    Upload
                  )}
                  {renderPhotoUploadCard(
                    'back',
                    'provider-cnic-back',
                    'CNIC Back *',
                    'Peeche ki tasveer lagayein',
                    cnicBackPreview,
                    cnicBackUrl,
                    cnicBackFile,
                    Upload
                  )}
                  {renderPhotoUploadCard(
                    'selfie',
                    'provider-selfie-photo',
                    'Selfie Photo *',
                    'Camera ya gallery se selfie lagayein',
                    selfiePreview,
                    selfieUrl,
                    selfieFile,
                    Camera
                  )}
                </div>
              </div>

              <div className="min-h-[52px] flex flex-col justify-center">
                {shownError && (
                  <div
                    role="alert"
                    className="text-sm font-medium text-red-200 bg-red-950/60 border border-red-500/40 rounded-xl px-4 py-3 flex items-start gap-2 transition-opacity duration-200"
                  >
                    <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                    <span>{shownError}</span>
                  </div>
                )}

                {!shownError && setupHint && (
                  <div className="p-3.5 rounded-xl bg-[#131620] border border-[#D4AF37]/40 text-xs sm:text-sm text-slate-200 flex items-start gap-2">
                    <Info className="w-4 h-4 text-[#D4AF37] shrink-0 mt-0.5" />
                    <p className="leading-relaxed">{setupHint}</p>
                  </div>
                )}
              </div>

              <div className="rounded-xl bg-[#131620] border border-white/10 p-3.5 flex items-start gap-2.5 text-xs text-slate-300">
                <ShieldCheck className="w-4 h-4 text-[#D4AF37] shrink-0 mt-0.5" />
                <span>
                  Admin aapke CNIC aur selfie check kar ke manzoori denge.
                </span>
              </div>

              <div className="pt-4 flex flex-col gap-3 border-t border-white/10">
                {!user && (
                  <p className="text-xs text-slate-300 text-center sm:text-left">
                    Darkhwast jama karne ke liye pehle Google se login karein.
                  </p>
                )}
                <button
                  type="submit"
                  disabled={busy}
                  className="w-full h-[54px] px-6 py-3.5 rounded-xl bg-[#D4AF37] hover:bg-[#E5C76B] text-[#09090B] text-sm sm:text-base font-extrabold inline-flex items-center justify-center gap-2.5 cursor-pointer shadow-[0_8px_24px_rgba(212,175,55,0.28)] transition-colors disabled:opacity-60 disabled:cursor-not-allowed"
                >
                  {busy ? (
                    <Loader2 className="w-5 h-5 animate-spin" />
                  ) : (
                    <CheckCircle2 className="w-5 h-5" />
                  )}
                  <span>
                    {anySlotUploading
                      ? 'Uploading Photo...'
                      : busy
                      ? 'Submitting...'
                      : user
                      ? 'Submit Partner Application'
                      : 'Continue with Google & Submit'}
                  </span>
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    onPreserveDraft?.(null);
                    onCancelUnauthenticatedSubmit?.();
                    onClose();
                  }}
                  className="w-full min-h-[48px] px-5 py-2.5 rounded-xl border border-white/20 text-sm font-bold text-slate-200 hover:bg-white/5 cursor-pointer disabled:opacity-50"
                >
                  Cancel
                </button>
              </div>
            </form>
          )}
        </div>
      </div>

      {/* Photo Source Chooser */}
      {pickerSlot && (
        <div
          className="fixed inset-0 z-[60] bg-[#06070A]/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="photo-source-title"
          onClick={() => setPickerSlot(null)}
        >
          <div
            className="w-full max-w-sm rounded-2xl bg-[#0B0D13] border border-[#D4AF37]/45 p-5 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[11px] font-bold tracking-widest uppercase text-[#D4AF37]">
                  {getSlotTitle(pickerSlot)}
                </p>
                <h2
                  id="photo-source-title"
                  className="font-display text-lg font-bold text-white mt-0.5"
                >
                  {isUr ? 'Tasveer Ka Tareeqa Chunein' : 'Select Photo Option'}
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  {pickerSlot === 'selfie'
                    ? isUr
                      ? 'Camera se selfie lein ya gallery se apni saaf photo chunein'
                      : 'Take a selfie with camera or upload a clear photo from gallery'
                    : isUr
                    ? 'Camera se tasveer khinchein ya gallery se chunein'
                    : 'Capture with camera or choose a photo from gallery'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPickerSlot(null)}
                aria-label={isUr ? 'Band karein' : 'Close options'}
                className="w-8 h-8 rounded-lg border border-white/15 bg-[#131620] text-slate-300 hover:text-white flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2.5">
              <button
                type="button"
                onClick={() => void openCameraForSlot(pickerSlot)}
                className="w-full min-h-[54px] px-4 py-3 rounded-xl bg-[#D4AF37] hover:bg-[#E5C76B] text-[#09090B] flex items-center gap-3 text-left cursor-pointer transition-colors"
              >
                <div className="w-9 h-9 rounded-lg bg-[#09090B]/15 flex items-center justify-center shrink-0">
                  <Camera className="w-5 h-5 text-[#09090B]" />
                </div>
                <div>
                  <span className="block text-sm font-extrabold">
                    {pickerSlot === 'selfie'
                      ? 'Take Selfie'
                      : isUr
                      ? 'Camera Se Tasveer Lein'
                      : 'Take Photo with Camera'}
                  </span>
                  <span className="block text-[11px] font-semibold text-[#09090B]/75">
                    {pickerSlot === 'selfie'
                      ? isUr
                        ? 'Front Camera Khulega'
                        : 'Opens Front Camera'
                      : isUr
                      ? 'Back Camera Khulega (CNIC Tasveer)'
                      : 'Opens Back Camera (CNIC Photo)'}
                  </span>
                </div>
              </button>

              <button
                type="button"
                onClick={() => handlePickFromGallery(pickerSlot)}
                className="w-full min-h-[54px] px-4 py-3 rounded-xl border border-[#D4AF37]/40 bg-[#131620] hover:border-[#D4AF37] text-white flex items-center gap-3 text-left cursor-pointer transition-colors"
              >
                <div className="w-9 h-9 rounded-lg bg-[#D4AF37]/15 border border-[#D4AF37]/30 flex items-center justify-center shrink-0">
                  <ImageIcon className="w-5 h-5 text-[#D4AF37]" />
                </div>
                <div>
                  <span className="block text-sm font-bold text-white">
                    {pickerSlot === 'selfie'
                      ? 'Upload from Gallery'
                      : isUr
                      ? 'Gallery Se Chunein'
                      : 'Choose from Gallery'}
                  </span>
                  <span className="block text-[11px] text-slate-400">
                    {isUr
                      ? 'Phone gallery se tasveer chunein'
                      : 'Select an image from your device'}
                  </span>
                </div>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Live Front / Back Camera Capture Modal (Full Screen) */}
      {cameraSlot && (
        <div
          className="fixed inset-0 z-[70] bg-[#06070A] flex flex-col"
          role="dialog"
          aria-modal="true"
          aria-labelledby="live-camera-title"
        >
          <div className="px-4 py-3 bg-[#0B0D13]/95 border-b border-white/10 flex items-center justify-between gap-3 shrink-0">
            <div>
              <p className="text-[11px] font-bold tracking-widest uppercase text-[#D4AF37]">
                {cameraSlot === 'selfie'
                  ? isUr
                    ? 'Front Camera · Live Selfie'
                    : 'Front Camera · Live Selfie'
                  : isUr
                  ? 'Back Camera · CNIC Tasveer'
                  : 'Back Camera · CNIC Capture'}
              </p>
              <h2 id="live-camera-title" className="text-base font-bold text-white">
                {getSlotTitle(cameraSlot)}
              </h2>
            </div>
            <button
              type="button"
              onClick={closeCameraModal}
              aria-label={isUr ? 'Camera band karein' : 'Close camera'}
              className="w-9 h-9 rounded-lg border border-white/15 bg-[#131620] text-slate-300 hover:text-white flex items-center justify-center cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="relative flex-1 min-h-0 w-full bg-[#06070A] flex items-center justify-center overflow-hidden">
            {capturedCameraPreview ? (
              <img
                src={capturedCameraPreview}
                alt={isUr ? `${getSlotTitle(cameraSlot)} Muaina` : `${getSlotTitle(cameraSlot)} Captured Preview`}
                className="w-full h-full object-contain"
              />
            ) : cameraStarting ? (
              <div className="flex flex-col items-center gap-2 text-center p-6">
                <Loader2 className="w-8 h-8 text-[#D4AF37] animate-spin" />
                <p className="text-xs font-bold text-[#F4E4B0]">
                  {isUr
                    ? 'Camera ki ijazat mangi ja rahi hai...'
                    : 'Requesting Camera Permission...'}
                </p>
                <p className="text-[11px] text-slate-400">
                  {isUr
                    ? 'Camera chalane ke liye Allow dabayein.'
                    : 'Please tap Allow when asked for camera access.'}
                </p>
              </div>
            ) : cameraError ? (
              <div className="flex flex-col items-center gap-2.5 text-center p-6 max-w-md">
                <AlertCircle className="w-9 h-9 text-red-400" />
                <p className="text-xs font-bold text-red-200 leading-relaxed">
                  {cameraError}
                </p>
              </div>
            ) : (
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                className={`w-full h-full object-cover ${
                  cameraSlot === 'selfie' ? '-scale-x-100' : ''
                }`}
              />
            )}
          </div>

          <div className="px-4 py-4 bg-[#0B0D13]/95 border-t border-white/10 shrink-0">
            <div className="max-w-lg mx-auto">
              {capturedCameraPreview ? (
                <div className="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={handleRetakeInCamera}
                    className="min-h-[48px] px-4 py-2.5 rounded-xl border border-white/20 bg-[#131620] hover:border-[#D4AF37] text-sm font-bold text-white inline-flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <RotateCcw className="w-4 h-4 text-[#D4AF37]" />
                    <span>{isUr ? 'Dobara Lein' : 'Retake'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleConfirmCameraPhoto()}
                    className="min-h-[48px] px-4 py-2.5 rounded-xl bg-[#D4AF37] hover:bg-[#E5C76B] text-[#09090B] text-sm font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    <span>{isUr ? 'Tasveer Istamal Karein' : 'Use Photo'}</span>
                  </button>
                </div>
              ) : cameraError ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => void openCameraForSlot(cameraSlot)}
                    className="min-h-[46px] px-4 py-2.5 rounded-xl bg-[#D4AF37] hover:bg-[#E5C76B] text-[#09090B] text-sm font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <Camera className="w-4 h-4" />
                    <span>
                      {cameraPermissionDenied
                        ? isUr
                          ? 'Ijazat Dein aur Dobara Koshish Karein'
                          : 'Allow & Try Again'
                        : isUr
                        ? 'Dobara Koshish Karein'
                        : 'Try Again'}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const target = cameraSlot;
                      closeCameraModal();
                      handlePickFromGallery(target);
                    }}
                    className="min-h-[46px] px-4 py-2.5 rounded-xl border border-[#D4AF37]/40 bg-[#131620] hover:border-[#D4AF37] text-sm font-bold text-[#F4E4B0] inline-flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <ImageIcon className="w-4 h-4 text-[#D4AF37]" />
                    <span>{cameraSlot === 'selfie' ? 'Upload from Gallery' : isUr ? 'Gallery Se Chunein' : 'Choose from Gallery'}</span>
                  </button>
                </div>
              ) : (
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={closeCameraModal}
                    className="min-h-[48px] px-4 py-2.5 rounded-xl border border-white/20 text-sm font-bold text-slate-200 cursor-pointer"
                  >
                    {isUr ? 'Band Karein' : 'Cancel'}
                  </button>
                  <button
                    type="button"
                    disabled={cameraStarting || !cameraStream}
                    onClick={handleCaptureCameraFrame}
                    className="flex-1 min-h-[48px] px-5 py-2.5 rounded-xl bg-[#D4AF37] hover:bg-[#E5C76B] text-[#09090B] text-sm font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                  >
                    <Camera className="w-4 h-4" />
                    <span>{isUr ? 'Tasveer Khinchein' : 'Capture Photo'}</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
