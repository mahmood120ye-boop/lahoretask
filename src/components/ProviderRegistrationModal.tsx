import React, { useEffect, useRef, useState } from 'react';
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
  ShieldCheck,
  Upload,
  User,
  Wallet,
  X,
} from 'lucide-react';
import { formatAreaOptionLabel, LAHORE_AREA_OPTIONS } from '../data/services';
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
import { LanguageMode, ProviderSpecialty, UserProfile, WorkerProfile } from '../types';
import { setStoredActiveRole } from '../utils/authSession';
import { getRequiredFieldError, getStoredLanguage } from '../utils/i18n';
import { playErrorBeep } from '../utils/sound';

export interface ProviderDraft {
  name: string;
  phone: string;
  specialty: ProviderSpecialty;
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

const SPECIALTIES_EN: { id: ProviderSpecialty; label: string; subtitle: string }[] = [
  { id: 'Handyman', label: 'Handyman & Home Services', subtitle: 'AC, Plumbing, Electrician & more' },
  { id: 'Solar', label: 'Solar Service', subtitle: 'Solar panel wash & check' },
  { id: 'Rentals', label: 'Wedding Dress & Jewellery Rental', subtitle: 'Bridal, Groom & 1 Carat Gold Plated Look' },
  { id: 'Car Wash', label: 'Mobile Car Wash', subtitle: 'Doorstep foam & deep wash' },
  { id: 'Courier', label: 'City Courier', subtitle: 'Same-day Lahore delivery' },
];

const SPECIALTIES_UR: { id: ProviderSpecialty; label: string; subtitle: string }[] = [
  { id: 'Handyman', label: 'Handyman aur Ghar Ke Kaam', subtitle: 'AC, Plumbing, Electrician aur mazeed' },
  { id: 'Solar', label: 'Solar Safai', subtitle: 'Solar plates ki dhulai aur jaanch' },
  { id: 'Rentals', label: 'Shadi Jora aur Jewellery Kiraya', subtitle: 'Bridal, Groom aur 1 Carat Gold Plated Look' },
  { id: 'Car Wash', label: 'Ghar Pe Gari Dhulai', subtitle: 'Ghar par jhaag aur gehri dhulai' },
  { id: 'Courier', label: 'Shehar Courier', subtitle: 'Usi din Lahore mein delivery' },
];

function inferSpecialty(raw?: string): ProviderSpecialty | '' {
  const s = (raw || '').trim().toLowerCase();
  if (!s) return '';
  if (s.includes('car') || s.includes('wash') || s.includes('gari')) return 'Car Wash';
  if (s.includes('rental') || s.includes('kiraye') || s.includes('wedding')) return 'Rentals';
  if (s.includes('courier')) return 'Courier';
  if (s.includes('solar')) return 'Solar';
  if (
    s.includes('handyman') ||
    s.includes('ac') ||
    s.includes('plumb') ||
    s.includes('electr') ||
    s.includes('carpenter') ||
    s.includes('paint') ||
    s.includes('appliance') ||
    s.includes('clean') ||
    s.includes('pest') ||
    s.includes('repair')
  ) {
    return 'Handyman';
  }
  return '';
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

const OTHER_AREA_VALUE = '__other__';
const OTHER_AREA_LABEL = 'Mera Area List Me Nahi (Other)';
const FRIENDLY_SUBMIT_ERROR =
  'Submit nahi ho saka. Dobara try karein ya WhatsApp par rabta karein.';
const AREA_REQUIRED_ERROR = 'Pehle apna area select karein';

const LISTED_AREA_SET = new Set<string>(LAHORE_AREA_OPTIONS as readonly string[]);

function splitSavedArea(rawArea?: string): { area: string; customArea: string } {
  const clean = (rawArea || '').trim();
  if (!clean) return { area: '', customArea: '' };
  if (LISTED_AREA_SET.has(clean)) return { area: clean, customArea: '' };
  return { area: OTHER_AREA_VALUE, customArea: clean };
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
  const specialties = isUr ? SPECIALTIES_UR : SPECIALTIES_EN;
  const requiredError = getRequiredFieldError(language);
  const cnicLengthError = isUr
    ? 'CNIC 13 hindson ka hona chahiye'
    : 'CNIC must be 13 digits';
  const mobileFormatError = isUr
    ? 'Number 11 hindson ka hona chahiye aur 03 se shuru ho'
    : 'Number must be 11 digits starting with 03';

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
  const [specialty, setSpecialty] = useState<ProviderSpecialty | ''>(() =>
    inferSpecialty(existingApplication?.specialty)
  );
  const initialAreaSplit = splitSavedArea(existingApplication?.area);
  const [area, setArea] = useState<string>(initialAreaSplit.area);
  const [customArea, setCustomArea] = useState<string>(initialAreaSplit.customArea);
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
  const prevOpenRef = useRef<boolean>(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const cameraStreamRef = useRef<MediaStream | null>(null);
  const activeCameraSlotRef = useRef<WorkerPhotoKind | null>(null);
  const galleryInputRefs = useRef<Record<'front' | 'back', HTMLInputElement | null>>({
    front: null,
    back: null,
  });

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
    setErrorMsg(externalError || '');
    setSetupHint('');
    setAuthStep(externalAuthStep || 'form');
    setUploadingSlot({ front: false, back: false, selfie: false });
    setValidatingSlot({ front: false, back: false, selfie: false });
    setSlotError({ front: '', back: '', selfie: '' });
    setSlotWarning({ front: '', back: '', selfie: '' });
    void preloadFaceDetectionModel().catch(() => {
      // Model will retry on selfie capture if preload fails
    });

    const ensurePreviewFromFile = (
      file: File | null,
      fallbackUrl?: string,
      existingPreview?: string
    ): string => {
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
      setSpecialty(preservedDraft.specialty || '');
      const draftAreaSplit = splitSavedArea(preservedDraft.area);
      setArea(draftAreaSplit.area);
      setCustomArea(draftAreaSplit.customArea);
      setCnicFrontUrl(preservedDraft.cnicFrontUrl || '');
      setCnicBackUrl(preservedDraft.cnicBackUrl || '');
      setSelfieUrl(preservedDraft.selfieUrl || '');
      setCnicFrontFile(preservedDraft.cnicFrontFile || null);
      setCnicBackFile(preservedDraft.cnicBackFile || null);
      setSelfieFile(preservedDraft.selfieFile || null);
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
      setSpecialty(inferSpecialty(existingApplication.specialty));
      const existingAreaSplit = splitSavedArea(existingApplication.area);
      setArea(existingAreaSplit.area);
      setCustomArea(existingAreaSplit.customArea);
      setCnicFrontUrl(existingApplication.cnicFrontUrl || '');
      setCnicBackUrl(existingApplication.cnicBackUrl || '');
      setSelfieUrl(existingApplication.selfieUrl || '');
      setCnicFrontPreview(existingApplication.cnicFrontUrl || '');
      setCnicBackPreview(existingApplication.cnicBackUrl || '');
      setSelfiePreview(existingApplication.selfieUrl || '');
    } else {
      setName(user?.fullName || '');
      setPhone(user?.phone ? formatPkMobileInput(user.phone) : '');
      setCnicNumber('');
      setPayoutWallet('');
      setSpecialty('');
      setArea('');
      setCustomArea('');
      setCnicFrontUrl('');
      setCnicBackUrl('');
      setSelfieUrl('');
      setCnicFrontPreview('');
      setCnicBackPreview('');
      setSelfiePreview('');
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
    if (isUr) {
      return kind === 'front'
        ? 'CNIC Aage Ki Tasveer'
        : kind === 'back'
        ? 'CNIC Peeche Ki Tasveer'
        : 'Selfie Tasveer';
    }
    return kind === 'front' ? 'CNIC Front' : kind === 'back' ? 'CNIC Back' : 'Selfie Photo';
  };

  const processPhotoFile = async (kind: WorkerPhotoKind, file: File) => {
    setErrorMsg('');
    setSlotError((prev) => ({ ...prev, [kind]: '' }));
    setSlotWarning((prev) => ({ ...prev, [kind]: '' }));
    setFieldErrors((prev) => ({ ...prev, [kind]: undefined }));

    const label = getSlotTitle(kind);
    const validationErr = validateCnicImageFile(file, label, language);
    if (validationErr) {
      setPhotoState(kind, null, '', '');
      setSlotError((prev) => ({ ...prev, [kind]: validationErr }));
      setFieldErrors((prev) => ({ ...prev, [kind]: validationErr }));
      setErrorMsg(validationErr);
      playErrorBeep();
      return;
    }

    setValidatingSlot((prev) => ({ ...prev, [kind]: true }));
    try {
      if (kind === 'selfie') {
        const faceCheck = await validateSelfieHasFace(file, language);
        if (!faceCheck.valid) {
          const msg = faceCheck.error || getSelfieNoFaceError(language);
          setPhotoState('selfie', null, '', '');
          setSlotError((prev) => ({ ...prev, selfie: msg }));
          setFieldErrors((prev) => ({ ...prev, selfie: msg }));
          setErrorMsg(msg);
          playErrorBeep();
          return;
        }
      } else {
        const aspectCheck = await checkCnicAspectRatio(file, language);
        if (aspectCheck.warning) {
          setSlotWarning((prev) => ({ ...prev, [kind]: aspectCheck.warning || '' }));
        }
      }
    } finally {
      setValidatingSlot((prev) => ({ ...prev, [kind]: false }));
    }

    const previewUrl = URL.createObjectURL(file);
    objectUrlsRef.current.push(previewUrl);

    setPhotoState(kind, file, previewUrl, '');
    setFieldErrors((prev) => ({ ...prev, [kind]: undefined }));

    const activeUid = user?.id || auth.currentUser?.uid || '';
    if (activeUid) {
      setUploadingSlot((prev) => ({ ...prev, [kind]: true }));
      try {
        const downloadUrl = await uploadWorkerPhoto(activeUid, kind, file);
        setPhotoState(kind, file, previewUrl, downloadUrl);
      } catch (err: unknown) {
        const message =
          err instanceof Error
            ? err.message
            : isUr
            ? `${label} upload nahi ho saki. Dobara koshish karein.`
            : `Unable to upload ${label}. Please try again.`;
        setPhotoState(kind, null, '', '');
        setSlotError((prev) => ({ ...prev, [kind]: message }));
        setFieldErrors((prev) => ({ ...prev, [kind]: message }));
        setErrorMsg(message);
        playErrorBeep();
      } finally {
        setUploadingSlot((prev) => ({ ...prev, [kind]: false }));
      }
    }
  };

  const handlePhotoFileChange = async (
    kind: WorkerPhotoKind,
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0] || null;
    e.target.value = '';
    if (!file) return;
    await processPhotoFile(kind, file);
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
          ? isUr
            ? 'Is browser mein camera dastiyab nahi hai. Live selfie ke liye front camera zaroori hai.'
            : 'Camera is not available on this browser or connection. Selfie must be taken live with Front Camera.'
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
            ? isUr
              ? 'Live selfie ke liye camera ki ijazat zaroori hai. Browser settings se Camera ki ijazat de kar dobara koshish karein.'
              : 'Camera permission was denied. Please allow Front Camera access in your browser settings and tap Allow & Try Again.'
            : isUr
            ? 'Camera ki ijazat nahi mili. Browser settings se Camera ki ijazat dein ya Gallery se tasveer chunein.'
            : 'Camera permission was denied. Please allow Camera access in your browser settings and tap Try Again, or choose a photo from Gallery.'
        );
      } else if (errName === 'NotFoundError' || errName === 'DevicesNotFoundError') {
        setCameraError(
          kind === 'selfie'
            ? isUr
              ? 'Is device mein front camera nahi mila. Aage barhne ke liye live selfie zaroori hai.'
              : 'No front camera was detected on this device. A live selfie is required to continue.'
            : isUr
            ? 'Is device mein camera nahi mila. Meharbani kar ke Gallery se tasveer chunein.'
            : 'No camera was detected on this device. Please use Choose from Gallery instead.'
        );
      } else if (errName === 'NotReadableError' || errName === 'TrackStartError') {
        setCameraError(
          isUr
            ? 'Camera kisi aur app mein chal raha hai. Doosri app band kar ke dobara koshish karein.'
            : 'Camera is busy in another app. Close the other app and tap Try Again.'
        );
      } else {
        setCameraError(
          err instanceof Error
            ? err.message
            : kind === 'selfie'
            ? isUr
              ? 'Front camera nahi khul saka. Dobara koshish karein.'
              : 'Unable to open Front Camera. Please try again.'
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
    await processPhotoFile(targetSlot, fileToSave);
  };

  const handlePickFromGallery = (kind: 'front' | 'back') => {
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
    if (!specialty) {
      nextErrors.specialty = isUr
        ? 'Meharbani kar ke apni service chunein'
        : 'Please select a service';
    }
    const isOtherAreaSelected = area === OTHER_AREA_VALUE;
    const resolvedArea = isOtherAreaSelected ? customArea.trim() : area.trim();
    if (!area.trim() || (isOtherAreaSelected && !resolvedArea)) {
      nextErrors.area = AREA_REQUIRED_ERROR;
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
    specialty: specialty as ProviderSpecialty,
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
    const isReady = Boolean(uploadedUrl || fileObj || previewUrl);

    return (
      <div>
        {kind !== 'selfie' && (
          <input
            id={inputId}
            ref={(el) => {
              galleryInputRefs.current[kind] = el;
            }}
            type="file"
            accept="image/jpeg,image/png,image/webp,.jfif,.heic,.heif,image/*"
            onChange={(e) => void handlePhotoFileChange(kind, e)}
            className="sr-only"
          />
        )}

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
          {isCardBusy && (
            <div className="absolute inset-0 z-20 bg-[#06070A]/85 flex flex-col items-center justify-center gap-2 p-2">
              <Loader2 className="w-7 h-7 text-[#D4AF37] animate-spin" />
              <span className="text-xs font-bold text-[#F4E4B0]">
                {isValidatingThis
                  ? kind === 'selfie'
                    ? isUr
                      ? 'Chehra Check Ho Raha Hai...'
                      : 'Checking Face...'
                    : isUr
                    ? 'Tasveer Check Ho Rahi Hai...'
                    : 'Checking Photo...'
                  : isUr
                  ? 'Upload Ho Rahi Hai...'
                  : 'Uploading...'}
              </span>
            </div>
          )}

          {!hasErrorThis && previewUrl ? (
            <div className="w-full space-y-2">
              <img
                src={previewUrl}
                alt={isUr ? `${title} Muaina` : `${title} Preview`}
                className="w-full h-24 object-cover rounded-xl border border-emerald-500/40"
              />
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1 text-[11px] font-extrabold text-emerald-400 truncate">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  <span>{isUr ? 'Upload Ho Gayi' : 'Uploaded Successfully'}</span>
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
                  <span>{isUr ? 'Dobara Lein' : 'Retake'}</span>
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
                {hasErrorThis
                  ? isUr
                    ? 'Upload nakam · Dobara chunein'
                    : 'Upload failed · Tap to try again'
                  : subtitle}
              </span>
            </div>
          )}
        </div>
        {cardError && (
          <p
            role="alert"
            className="mt-1.5 text-xs font-bold text-red-400 leading-snug flex items-start gap-1.5"
          >
            <AlertCircle className="w-3.5 h-3.5 text-red-400 shrink-0 mt-0.5" />
            <span>{cardError}</span>
          </p>
        )}
        {!cardError && cardWarning && (
          <p
            role="status"
            className="mt-1.5 text-[11px] font-semibold text-amber-300 leading-snug flex items-start gap-1.5"
          >
            <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
            <span>{cardWarning}</span>
          </p>
        )}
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
            <span>{isUr ? 'Wapis Jayein' : 'Back'}</span>
          </button>

          <div className="text-right">
            <p className="text-[11px] font-bold tracking-widest uppercase text-[#D4AF37]">
              {isUr ? 'LahoreTask Sathi' : 'LahoreTask Partner'}
            </p>
            <p className="text-xs font-semibold text-slate-300">
              {specialty === 'Rentals'
                ? isUr
                  ? 'Rent: 85% Payout | Sale: 90% Payout | Deposit par 0% commission'
                  : 'Rent: 85% Payout | Sale: 90% Payout | 0% commission on Deposit'
                : isUr
                ? '20% advance company · 80% naqad seedha customer se'
                : '20% advance to company · 80% cash from customer'}
            </p>
          </div>
        </div>
      </header>

      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-6 sm:py-10 relative">
        {isUploadingExternal && (
          <div className="fixed inset-0 z-40 bg-[#06070A]/90 backdrop-blur-sm flex flex-col items-center justify-center p-6 text-center">
            <Loader2 className="w-11 h-11 text-[#D4AF37] animate-spin mb-3" />
            <p className="font-display text-xl font-bold text-white">
              {isUr
                ? 'Tasveerein Upload aur Darkhwast Save Ho Rahi Hai...'
                : 'Uploading Photos & Saving Application...'}
            </p>
            <p className="mt-1.5 text-sm text-slate-300">
              {isUr
                ? 'Aapki CNIC aur Selfie tasveerein save ho rahi hain, thori der intezar karein...'
                : 'Your CNIC and Selfie photos are being saved, please wait a moment...'}
            </p>
          </div>
        )}

        {/* Page Hero + Worker Terms */}
        <div className="rounded-2xl bg-gradient-to-br from-[#171308] via-[#0B0D13] to-[#0B0D13] border border-[#D4AF37]/45 p-5 sm:p-6 mb-5 space-y-4">
          <div>
            <p className="text-[11px] font-bold tracking-widest uppercase text-[#D4AF37]">
              {isUr ? 'Partner Shartein aur Dakhla' : 'Partner Terms & Registration'}
            </p>
            <h1
              id="provider-reg-title"
              className="font-display text-2xl sm:text-3xl font-bold text-white mt-1"
            >
              {isUr ? 'Partner Banein' : 'Join as Partner'}
            </h1>
            <p className="mt-1 text-xs sm:text-sm text-slate-300">
              {isUr
                ? 'Pehle neeche likhi 3 asaan shartein parhein, phir form bhar kar jama karein.'
                : 'Read the 3 simple terms below first, then complete and submit the form.'}
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="rounded-xl bg-[#0B0D13]/90 border border-[#D4AF37]/25 p-3.5">
              <p className="flex items-center gap-1.5 text-xs font-extrabold text-[#F4E4B0]">
                <Briefcase className="w-4 h-4 text-[#D4AF37] shrink-0" />
                <span>{isUr ? '1. Kaam Kya Hai' : '1. Work Scope'}</span>
              </p>
              <p className="mt-1.5 text-xs text-slate-300 leading-relaxed">
                {isUr
                  ? 'Lahore mein Handyman & Home Services (AC, Plumbing, Electrician aur mazeed), Solar Service, Wedding Dress & Jewellery Rental, Mobile Car Wash, ya City Courier ka kaam.'
                  : 'Handyman & Home Services (AC, Plumbing, Electrician & more), Solar Service, Wedding Dress & Jewellery Rental, Mobile Car Wash, or City Courier jobs in Lahore.'}
              </p>
            </div>

            <div className="rounded-xl bg-[#0B0D13]/90 border border-[#D4AF37]/25 p-3.5">
              <p className="flex items-center gap-1.5 text-xs font-extrabold text-[#F4E4B0]">
                <CreditCard className="w-4 h-4 text-[#D4AF37] shrink-0" />
                <span>{isUr ? '2. CNIC Zaroori Hai' : '2. CNIC Required'}</span>
              </p>
              <p className="mt-1.5 text-xs text-slate-300 leading-relaxed">
                {isUr ? (
                  <>
                    13 hindson ka CNIC number, CNIC Aage/Peeche tasveer aur Selfie zaroori hai. Manzoori par{' '}
                    <span className="text-emerald-400 font-bold">CNIC Tasdeeq Shuda</span> nishan milega.
                  </>
                ) : (
                  <>
                    13-digit CNIC number, CNIC Front/Back photos, and live Selfie are required. Upon approval, you earn the{' '}
                    <span className="text-emerald-400 font-bold">CNIC Verified</span> badge.
                  </>
                )}
              </p>
            </div>

            <div className="rounded-xl bg-[#0B0D13]/90 border border-[#D4AF37]/25 p-3.5">
              <p className="flex items-center gap-1.5 text-xs font-extrabold text-[#F4E4B0]">
                <Wallet className="w-4 h-4 text-[#D4AF37] shrink-0" />
                <span>{isUr ? '3. Adaigi Ka Tareeqa' : '3. Payment'}</span>
              </p>
              <p className="mt-1.5 text-xs text-slate-300 leading-relaxed">
                {isUr ? (
                  <>
                    Payment: Customer 20% advance company ko deta hai. Kaam mukammal hone ke baad baqi 80% naqad seedha customer se aap wasool karte hain. Wedding:{' '}
                    <span className="text-[#F4E4B0] font-bold">85% Rent</span> (15% fee) /{' '}
                    <span className="text-[#F4E4B0] font-bold">90% Sale</span> (10% fee). Deposit par{' '}
                    <span className="text-emerald-400 font-bold">0% fee</span>.
                  </>
                ) : (
                  <>
                    Payment: Customer pays 20% advance to company. You receive 80% cash directly from customer after completing the job. Wedding:{' '}
                    <span className="text-[#F4E4B0] font-bold">85% Rent</span> (15% fee) /{' '}
                    <span className="text-[#F4E4B0] font-bold">90% Sale</span> (10% fee). Deposit:{' '}
                    <span className="text-emerald-400 font-bold">0% commission</span>.
                  </>
                )}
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
                  <h2 className="text-lg font-bold text-white">
                    {isUr ? 'Aapki Darkhwast Jama Ho Gayi!' : 'Application Sent!'}
                  </h2>
                  <p className="mt-1.5 text-sm text-slate-300 leading-relaxed">
                    {isUr ? (
                      <>
                        Shukriya <span className="font-bold text-white">{submittedRecord.name}</span>. Aapki{' '}
                        <span className="font-bold text-[#F4E4B0]">{submittedRecord.specialty}</span>{' '}
                        {submittedRecord.area
                          ? `(${formatAreaOptionLabel(submittedRecord.area, language)}) `
                          : ''}
                        profile aur CNIC/Selfie tasveerein Admin jaanch ke liye bhej di gayi hain. Manzoori ke baad aap Partner fehrist mein{' '}
                        <span className="font-bold text-emerald-400">CNIC Tasdeeq Shuda</span> nishan ke sath nazar aayenge.
                      </>
                    ) : (
                      <>
                        Thank you <span className="font-bold text-white">{submittedRecord.name}</span>. Your{' '}
                        <span className="font-bold text-[#F4E4B0]">{submittedRecord.specialty}</span>{' '}
                        {submittedRecord.area ? `(${submittedRecord.area}) ` : ''}
                        profile and CNIC/Selfie photos have been sent for Admin review. Once approved, you will appear on the Partners list with the{' '}
                        <span className="font-bold text-emerald-400">CNIC Verified</span> badge.
                      </>
                    )}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={onClose}
                className="w-full min-h-[52px] px-6 py-3 rounded-xl bg-[#D4AF37] hover:bg-[#E5C76B] text-[#09090B] text-base font-bold cursor-pointer transition-colors"
              >
                {isUr ? 'Home Par Jayein' : 'Back to Home'}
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
                        {isUr ? 'Dobara Tasveer Upload Zaroori Hai' : 'Re-upload Needed'}
                      </p>
                      <p className="text-xs sm:text-sm text-red-200/90 leading-relaxed">
                        {existingApplication.rejectReason ||
                          (isUr
                            ? 'Admin ne aapki CNIC ya Selfie tasveer ko dobara upload karne ki darkhwast ki hai. Meharbani kar ke saaf tasveerein lagayein aur jama karein.'
                            : 'Admin has requested you to re-upload clear CNIC or Selfie photos. Please upload clear images and submit again.')}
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
                    <span>{isUr ? 'Poora Naam *' : 'Full Name *'}</span>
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
                    placeholder={isUr ? 'Apna poora naam likhein' : 'Enter your full name'}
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
                    <span>
                      {isUr
                        ? 'JazzCash / EasyPaisa Number (Optional - bonus/refund ke liye zaroorat par)'
                        : 'JazzCash / EasyPaisa Number (Optional - for bonus/refund if needed)'}
                    </span>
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
                  {fieldErrors.payoutWallet && (
                    <p className="mt-1.5 text-xs font-bold text-red-400">
                      {fieldErrors.payoutWallet}
                    </p>
                  )}
                </div>
              </div>

              {/* Select Specialty */}
              <div id="provider-specialty-group">
                <span className="flex items-center gap-1.5 text-xs font-bold text-[#F4E4B0] mb-2">
                  <Briefcase className="w-4 h-4 text-[#D4AF37]" />
                  <span>{isUr ? 'Apna Kaam Chunein *' : 'Select Your Service *'}</span>
                </span>
                <div
                  className={`grid grid-cols-1 sm:grid-cols-2 gap-2.5 rounded-xl border p-2 transition-colors ${
                    fieldErrors.specialty
                      ? 'border-red-500 ring-1 ring-red-500/60 bg-red-950/15'
                      : 'border-transparent bg-transparent'
                  }`}
                >
                  {specialties.map((item) => {
                    const active = specialty === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          setSpecialty(item.id);
                          if (fieldErrors.specialty) {
                            setFieldErrors((prev) => ({ ...prev, specialty: undefined }));
                          }
                        }}
                        className={`h-[68px] px-4 py-2.5 rounded-xl border text-left flex flex-col justify-center overflow-hidden transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#D4AF37] border-[#D4AF37] text-[#09090B]'
                            : 'bg-[#131620] border-white/15 text-white hover:border-[#D4AF37]'
                        }`}
                      >
                        <span className="block text-sm font-bold">{item.label}</span>
                        <span
                          className={`block text-xs mt-0.5 ${
                            active ? 'text-[#09090B]/80 font-medium' : 'text-slate-400'
                          }`}
                        >
                          {item.subtitle}
                        </span>
                      </button>
                    );
                  })}
                </div>
                {fieldErrors.specialty && (
                  <p role="alert" className="mt-1.5 text-xs font-bold text-red-400">
                    {fieldErrors.specialty}
                  </p>
                )}
                {specialty && (
                  <div className="mt-2.5 rounded-xl bg-[#131620] border border-[#D4AF37]/40 px-3.5 py-2.5 flex items-center gap-2 text-xs font-bold text-[#F4E4B0]">
                    <Wallet className="w-4 h-4 text-[#D4AF37] shrink-0" />
                    <span>
                      {specialty === 'Rentals'
                        ? isUr
                          ? 'Rent: 85% Payout | Sale: 90% Payout | Deposit par 0% commission'
                          : 'Rent: 85% Payout | Sale: 90% Payout | 0% commission on Deposit'
                        : isUr
                        ? 'Payment: Customer 20% advance company ko deta hai. Kaam mukammal hone ke baad baqi 80% naqad seedha customer se aap wasool karte hain.'
                        : 'Payment: Customer pays 20% advance to company. You receive 80% cash directly from customer after completing the job.'}
                    </span>
                  </div>
                )}
              </div>

              {/* Select Area */}
              <div id="provider-area-group">
                <span className="flex items-center gap-1.5 text-xs font-bold text-[#F4E4B0] mb-2">
                  <MapPin className="w-4 h-4 text-[#D4AF37]" />
                  <span>{isUr ? 'Lahore Mein Apna Ilaka Chunein *' : 'Select Area in Lahore *'}</span>
                </span>
                <div
                  className={`grid grid-cols-2 sm:grid-cols-4 gap-2 rounded-xl border p-2 transition-colors ${
                    fieldErrors.area
                      ? 'border-red-500 ring-1 ring-red-500/60 bg-red-950/15'
                      : 'border-transparent bg-transparent'
                  }`}
                >
                  {LAHORE_AREA_OPTIONS.map((areaName) => {
                    const active = area === areaName;
                    return (
                      <button
                        key={areaName}
                        type="button"
                        onClick={() => {
                          setArea(areaName);
                          if (fieldErrors.area) {
                            setFieldErrors((prev) => ({ ...prev, area: undefined }));
                          }
                        }}
                        className={`h-[44px] px-3 py-2 rounded-xl border text-xs sm:text-sm font-bold flex items-center justify-center text-center leading-tight transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#D4AF37] border-[#D4AF37] text-[#09090B]'
                            : 'bg-[#131620] border-white/15 text-white hover:border-[#D4AF37]'
                        }`}
                      >
                        <span className="truncate">{formatAreaOptionLabel(areaName, language)}</span>
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    onClick={() => {
                      setArea(OTHER_AREA_VALUE);
                      if (fieldErrors.area && customArea.trim()) {
                        setFieldErrors((prev) => ({ ...prev, area: undefined }));
                      }
                    }}
                    className={`col-span-2 sm:col-span-4 h-[44px] px-3 py-2 rounded-xl border text-xs sm:text-sm font-bold flex items-center justify-center text-center transition-colors cursor-pointer ${
                      area === OTHER_AREA_VALUE
                        ? 'bg-[#D4AF37] border-[#D4AF37] text-[#09090B]'
                        : 'bg-[#131620] border-white/15 text-white hover:border-[#D4AF37]'
                    }`}
                  >
                    <span className="truncate">{OTHER_AREA_LABEL}</span>
                  </button>
                </div>

                {/* Smooth height transition for Other Area text field */}
                <div
                  className={`grid transition-[grid-template-rows,opacity] duration-200 ease-out ${
                    area === OTHER_AREA_VALUE
                      ? 'grid-rows-[1fr] opacity-100 mt-2.5'
                      : 'grid-rows-[0fr] opacity-0 mt-0'
                  }`}
                  aria-hidden={area !== OTHER_AREA_VALUE}
                >
                  <div className="overflow-hidden">
                    <label
                      htmlFor="provider-custom-area"
                      className="flex items-center gap-1.5 text-xs font-bold text-[#F4E4B0] mb-1.5"
                    >
                      <MapPin className="w-4 h-4 text-[#D4AF37]" />
                      <span>Apna Area Likhein *</span>
                    </label>
                    <input
                      id="provider-custom-area"
                      type="text"
                      autoComplete="off"
                      tabIndex={area === OTHER_AREA_VALUE ? 0 : -1}
                      value={customArea}
                      onChange={(e) => {
                        setCustomArea(e.target.value);
                        if (fieldErrors.area && e.target.value.trim()) {
                          setFieldErrors((prev) => ({ ...prev, area: undefined }));
                        }
                      }}
                      placeholder="e.g. Mughalpura, Baghbanpura"
                      required={area === OTHER_AREA_VALUE}
                      className={`w-full h-[48px] px-3.5 py-2.5 rounded-xl border bg-[#131620] text-base text-white placeholder:text-slate-500 focus:outline-none transition-colors ${
                        fieldErrors.area && area === OTHER_AREA_VALUE
                          ? 'border-red-500 ring-1 ring-red-500/60 focus:border-red-500'
                          : 'border-white/20 focus:border-[#D4AF37]'
                      }`}
                    />
                  </div>
                </div>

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
                  <span>
                    {isUr
                      ? 'CNIC Aage, CNIC Peeche aur Selfie Tasveer (Ziada se ziada 5 MB) *'
                      : 'CNIC Front, CNIC Back & Selfie Photo (Max 5 MB each) *'}
                  </span>
                </span>
                <div className="mb-3 rounded-xl bg-[#131620] border border-[#D4AF37]/35 px-3.5 py-2.5 flex items-start gap-2.5 text-xs text-[#F4E4B0]">
                  <Info className="w-4 h-4 text-[#D4AF37] shrink-0 mt-0.5" />
                  <span className="font-semibold leading-relaxed">
                    {isUr
                      ? 'Yaqeeni banayein ke CNIC number aur tasveer wazeh nazar aaye'
                      : 'Please ensure the CNIC number and photo are clearly visible'}
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                  {renderPhotoUploadCard(
                    'front',
                    'provider-cnic-front',
                    isUr ? 'CNIC Aage *' : 'CNIC Front *',
                    isUr ? 'Aage ki tasveer lagayein' : 'Upload front side',
                    cnicFrontPreview,
                    cnicFrontUrl,
                    cnicFrontFile,
                    Upload
                  )}
                  {renderPhotoUploadCard(
                    'back',
                    'provider-cnic-back',
                    isUr ? 'CNIC Peeche *' : 'CNIC Back *',
                    isUr ? 'Peeche ki tasveer lagayein' : 'Upload back side',
                    cnicBackPreview,
                    cnicBackUrl,
                    cnicBackFile,
                    Upload
                  )}
                  {renderPhotoUploadCard(
                    'selfie',
                    'provider-selfie-photo',
                    isUr ? 'Selfie Tasveer *' : 'Selfie Photo *',
                    isUr ? 'Apni saaf selfie lagayein' : 'Take live selfie',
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
                  {isUr ? (
                    <>
                      Admin aapke CNIC aur Selfie check kar ke manzoor karenge. Manzoor hone par aapki tasveer aur{' '}
                      <span className="text-emerald-400 font-bold">CNIC Tasdeeq Shuda</span> nishan customer ko nazar aayega.
                    </>
                  ) : (
                    <>
                      Admin will review and approve your CNIC and Selfie photos. Once approved, your photo and{' '}
                      <span className="text-emerald-400 font-bold">CNIC Verified</span> badge will be visible to customers.
                    </>
                  )}
                </span>
              </div>

              <div className="pt-4 flex flex-col gap-3 border-t border-white/10">
                {!user && (
                  <p className="text-xs text-slate-300 text-center sm:text-left">
                    {isUr
                      ? 'Partner darkhwast jama karne ke liye Google se login karein:'
                      : 'Continue with Google to submit your partner application:'}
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
                      ? isUr
                        ? 'Tasveer Upload Ho Rahi Hai...'
                        : 'Uploading Photo...'
                      : busy
                      ? isUr
                        ? 'Darkhwast Jama Ho Rahi Hai...'
                        : 'Submitting...'
                      : user
                      ? isUr
                        ? 'Darkhwast Jama Karein'
                        : 'Submit Partner Application'
                      : isUr
                      ? 'Continue with Google & Submit'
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
                  {isUr ? 'Band Karein' : 'Cancel'}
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
                  {pickerSlot === 'selfie'
                    ? isUr
                      ? 'Live Selfie Tasdeeq'
                      : 'Live Selfie Verification'
                    : isUr
                    ? 'Tasveer Ka Tareeqa Chunein'
                    : 'Select Photo Option'}
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  {pickerSlot === 'selfie'
                    ? isUr
                      ? 'Selfie sirf live front camera se lein (Gallery se upload ki ijazat nahi)'
                      : 'Take selfie using live front camera only (Gallery upload not allowed)'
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
                      ? isUr
                        ? 'Front Camera Se Tasveer Lein'
                        : 'Take Photo with Front Camera'
                      : isUr
                      ? 'Camera Se Tasveer Lein'
                      : 'Take Photo with Camera'}
                  </span>
                  <span className="block text-[11px] font-semibold text-[#09090B]/75">
                    {pickerSlot === 'selfie'
                      ? isUr
                        ? 'Sirf Live Selfie · Front Camera Khulega'
                        : 'Live Selfie Only · Opens Front Camera'
                      : isUr
                      ? 'Back Camera Khulega (CNIC Tasveer)'
                      : 'Opens Back Camera (CNIC Photo)'}
                  </span>
                </div>
              </button>

              {pickerSlot !== 'selfie' && (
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
                      {isUr ? 'Gallery Se Chunein' : 'Choose from Gallery'}
                    </span>
                    <span className="block text-[11px] text-slate-400">
                      {isUr
                        ? 'Phone gallery se tasveer chunein'
                        : 'Select an image from your device'}
                    </span>
                  </div>
                </button>
              )}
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
                <div
                  className={`grid grid-cols-1 ${
                    cameraSlot !== 'selfie' ? 'sm:grid-cols-2' : ''
                  } gap-2.5`}
                >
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
                  {cameraSlot !== 'selfie' && (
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
                      <span>{isUr ? 'Gallery Se Chunein' : 'Choose from Gallery'}</span>
                    </button>
                  )}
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
