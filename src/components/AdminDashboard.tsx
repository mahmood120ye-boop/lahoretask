import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  BellRing,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  CreditCard,
  Crown,
  Eye,
  Flag,
  Globe,
  Home,
  Loader2,
  Lock,
  LogOut,
  MapPin,
  MessageCircle,
  MessageSquare,
  Phone,
  Plus,
  RotateCw,
  Save,
  Search,
  Settings,
  ShieldCheck,
  Star,
  Trash2,
  Truck,
  UserCheck,
  UserPlus,
  Users,
  Volume2,
  VolumeX,
  Wallet,
  Wrench,
  X,
  XCircle,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  formatAreaOptionLabel,
  formatPKR,
  LAHORE_AREA_OPTIONS,
  SERVICE_CATEGORIES,
} from '../data/services';
import {
  AdminPushPermissionState,
  AdminPushSetupResult,
  getAdminNotificationPermission,
  initializeAdminPushNotifications,
  showAdminPushNotification,
} from '../services/messagingService';
import { extractFirestoreErrorMessage } from '../firebase';
import { dedupeWorkersByUid } from '../services/firestoreService';
import {
  ACTIVE_CANONICAL_SKILLS,
  CANONICAL_SKILL_LABELS,
  CanonicalSkill,
  parseSkills,
  serializeSkills,
  SPECIALTY_MAX_LENGTH,
} from '../utils/skills';
import {
  BookingRecord,
  BookingStatus,
  LanguageMode,
  PaymentStatus,
  UserProfile,
  WorkerProfile,
  WorkerProgress,
  WorkerVerificationStatus,
} from '../types';
import { formatPkDateTime, getStoredLanguage } from '../utils/i18n';
import {
  isAdminSoundEnabled,
  playPendingPaymentBeep,
  playTestOrderDing,
  playTestWorkerSound,
  setAdminSoundEnabled,
  stopNewOrderAlarm,
  unlockAdminAudio,
} from '../utils/sound';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { BrandLogo } from './BrandLogo';
import { AdminJobsMonitorPanel } from './jobs/AdminJobsMonitorPanel';
import { PWAInstallButton } from './PWAInstallButton';
import { AdminRentalModulePanel } from './rental/AdminRentalModulePanel';
import {
  adminAssignWorkerToServiceJob,
  adminDeleteServiceJob,
  adminRejectJobEscrowPayment,
  adminVerifyJobEscrowPayment,
  cancelExpiredRejectedJob,
  expireStalePendingServiceJob,
  isUnpaidOfferTimerExpired,
} from '../services/jobsService';
import {
  isPendingFixedBookingExpired,
  isPendingServiceJobExpired,
  isServiceJobMarkedExpired,
} from '../utils/handymanAutoDetect';
import {
  AdminBookingsMobileView,
  AdminEarningsMobileView,
  AdminHomeView,
  AdminPaymentsMobileView,
  AdminStickyBackBar,
  AdminWorkersMobileView,
  buildUnifiedAdminItems,
  isBiddingJobPaymentWaiting,
  isFixedBookingPaymentWaiting,
  isSameLocalDay,
} from './admin/AdminMobileViews';
import { ServiceJobRequest } from '../types/jobs';
import { VerifiedBadge } from './VerifiedBadge';

interface AdminDashboardProps {
  adminUser: UserProfile;
  bookings: BookingRecord[];
  biddingJobs?: ServiceJobRequest[];
  isLoading: boolean;
  workers: WorkerProfile[];
  isWorkersLoading?: boolean;
  language?: LanguageMode;
  deepLinkOrderId?: string | null;
  deepLinkSection?: 'bookings' | 'workers' | null;
  onClearDeepLink?: () => void;
  bgNotificationsEnabled?: boolean;
  onToggleBackgroundNotifications?: (enabled: boolean) => Promise<AdminPushSetupResult | null>;
  isOrderAlarmRinging?: boolean;
  newWorkerAlert?: WorkerProfile | null;
  onDismissNewWorkerAlert?: () => void;
  onOrderOpened?: (bookingId: string) => void;
  onSuppressNextWorkerAlert?: () => void;
  onUpdateBooking: (
    bookingId: string,
    updates: {
      status?: BookingStatus;
      paymentStatus?: PaymentStatus;
      assignedWorker?: string;
      assignedWorkerUid?: string;
      assignedWorkerPhone?: string;
      assignedWorkerVerified?: boolean;
      workerProgress?: WorkerProgress;
      adminNotes?: string;
      flaggedIssue?: boolean;
    }
  ) => Promise<void>;
  onDeleteBooking: (bookingId: string) => Promise<void>;
  onClearAllDemoData: () => Promise<{ deletedBookings: number; deletedWorkers: number }>;
  onSaveWorker: (
    name: string,
    specialty?: string,
    customUid?: string,
    phone?: string,
    area?: string
  ) => Promise<void>;
  onSetWorkerApproval: (
    worker: WorkerProfile,
    status: WorkerVerificationStatus,
    rejectReason?: string
  ) => Promise<void>;
  onSaveWorkerNotes: (uid: string, adminNotes: string) => Promise<void>;
  onSaveWorkerSkills?: (uid: string, nextSpecialty: string) => Promise<void>;
  onRemoveWorker: (uid: string) => Promise<void>;
  onOpenWorkerConsole: () => void;
  onExitToCustomerApp: () => void;
  onSignOut: () => Promise<void>;
}

type StatusFilter = 'All' | BookingStatus;
type BookingTypeFilter = 'All' | 'fixed' | 'bidding';
type AdminSection = 'home' | 'bookings' | 'payments' | 'workers' | 'earnings' | 'rental' | 'bidding';

function getBiddingStatusBucket(job: ServiceJobRequest): BookingStatus {
  const norm = (job.status || '').trim().toLowerCase();
  if (norm === 'cancelled' || isServiceJobMarkedExpired(job)) return 'Cancelled';
  if (
    norm === 'completed' ||
    norm === 'completed_awaiting_release' ||
    norm === 'released' ||
    job.escrowStatus === 'released'
  ) {
    return 'Completed';
  }
  return 'Upcoming';
}

function getBiddingPaymentBucket(job: ServiceJobRequest): PaymentStatus {
  if (job.escrowStatus === 'held_in_escrow' || job.escrowStatus === 'released') {
    return 'Paid';
  }
  if (job.escrowStatus === 'awaiting_verification') {
    return 'Awaiting Wallet PIN';
  }
  return 'Pending';
}

function getBiddingAmounts(job: ServiceJobRequest): {
  agreedAmount: number;
  paidAmount: number;
  remainingAmount: number;
} {
  const agreedAmount =
    Number(job.agreedAmount || job.partnerRate || job.baseBidAmount || 0) || 0;
  const advanceAmount =
    Number(
      job.escrowAdvanceAmount ||
        (agreedAmount > 0 ? Math.round(agreedAmount * 0.2) : 0)
    ) || 0;
  const paidAmount =
    job.escrowStatus === 'released'
      ? agreedAmount
      : job.escrowStatus === 'held_in_escrow'
      ? advanceAmount
      : 0;
  const remainingAmount = Math.max(0, agreedAmount - paidAmount);
  return { agreedAmount, paidAmount, remainingAmount };
}

function getFixedAmounts(b: BookingRecord): {
  agreedAmount: number;
  paidAmount: number;
  remainingAmount: number;
} {
  const agreedAmount = Number(b.price) || 0;
  const advanceAmount =
    Number(b.advanceAmount ?? Math.round(agreedAmount * 0.2)) || 0;
  const paidAmount =
    b.paymentStatus === 'Paid'
      ? b.status === 'Completed'
        ? agreedAmount
        : advanceAmount
      : 0;
  const remainingAmount = Math.max(0, agreedAmount - paidAmount);
  return { agreedAmount, paidAmount, remainingAmount };
}

function formatBiddingStatusLabel(job: ServiceJobRequest, isUr: boolean): string {
  const norm = (job.status || '').trim().toLowerCase();
  if (norm === 'open_for_bids' || norm === 'open for bids' || norm === 'pending' || norm === 'open') {
    return isUr ? 'Open / Rates Intizar' : 'Open for Bids';
  }
  if (norm === 'rate sent') return isUr ? 'Rate Bheja Gaya' : 'Rate Sent';
  if (norm === 'confirmed') return isUr ? 'Confirmed' : 'Confirmed';
  if (norm === 'in progress') return isUr ? 'Kaam Jari' : 'In Progress';
  if (norm === 'completed') return isUr ? 'Mukammal' : 'Completed';
  if (norm === 'cancelled') return isUr ? 'Mansookh' : 'Cancelled';
  return job.status || (isUr ? 'Open' : 'Open');
}

function formatEscrowStatusLabel(status: ServiceJobRequest['escrowStatus'], isUr: boolean): string {
  if (status === 'held_in_escrow') return isUr ? 'Escrow Ada' : 'Escrow Paid';
  if (status === 'awaiting_verification') return isUr ? 'Escrow Tasdeeq Baqi' : 'Awaiting Escrow Verify';
  if (status === 'released') return isUr ? 'Raqam Jari' : 'Released';
  if (status === 'refunded') return isUr ? 'Wapas' : 'Refunded';
  return isUr ? 'Escrow Baqi' : 'Unfunded';
}

type UnifiedBookingRow =
  | {
      kind: 'fixed';
      id: string;
      createdAt: string;
      booking: BookingRecord;
      filterStatus: BookingStatus;
      filterPayment: PaymentStatus;
      agreedAmount: number;
      paidAmount: number;
      remainingAmount: number;
    }
  | {
      kind: 'bidding';
      id: string;
      createdAt: string;
      job: ServiceJobRequest;
      filterStatus: BookingStatus;
      filterPayment: PaymentStatus;
      agreedAmount: number;
      paidAmount: number;
      remainingAmount: number;
    };

const PROGRESS_STAGES: WorkerProgress[] = [
  'Pending',
  'On the Way',
  'Started Work',
  'Job Completed',
];

const SPECIALTY_PRESETS: { value: string; labelEn: string; labelUr: string }[] = [
  { value: 'Solar', labelEn: 'Solar', labelUr: 'Solar Safai' },
  { value: 'Car Wash', labelEn: 'Car Wash', labelUr: 'Gari Dhulai' },
  { value: 'Rentals', labelEn: 'Rentals', labelUr: 'Kiraya Saman' },
  { value: 'Courier', labelEn: 'Courier', labelUr: 'Courier' },
  { value: 'Handyman', labelEn: 'Handyman', labelUr: 'Handyman / Repair' },
];

const REJECT_REASON_PRESETS_EN = [
  'CNIC Front photo is blurry or unclear',
  'CNIC Back photo is unclear',
  'Live Selfie is unclear — face and CNIC are not visible together',
  'CNIC number and photo do not match',
  'Fake or incomplete documents',
];

const REJECT_REASON_PRESETS_UR = [
  'CNIC samne ki tasveer saaf nahi ya dhundli hai',
  'CNIC peechay ki tasveer saaf nahi hai',
  'Live tasveer saaf nahi — chehra aur CNIC saaf nazar nahi aa rahe',
  'CNIC number aur tasveer match nahi ho rahe',
  'Ghalat ya adhoore kaghazat',
];

function getLocalizedBookingLabels(b: BookingRecord, isUr: boolean) {
  for (const cat of SERVICE_CATEGORIES) {
    const matchedSub = cat.subServices.find(
      (s) =>
        s.id === b.serviceId ||
        s.name === b.serviceName ||
        s.romanName === b.serviceName
    );
    if (matchedSub) {
      return {
        categoryName: isUr ? cat.romanTitle : cat.name,
        serviceName: isUr ? matchedSub.romanName : matchedSub.name,
        priceUnit: isUr ? matchedSub.romanPriceUnit || b.priceUnit : matchedSub.priceUnit || b.priceUnit,
      };
    }
    if (cat.name === b.categoryName || cat.romanTitle === b.categoryName) {
      return {
        categoryName: isUr ? cat.romanTitle : cat.name,
        serviceName: b.serviceName,
        priceUnit: b.priceUnit,
      };
    }
  }
  return {
    categoryName: b.categoryName,
    serviceName: b.serviceName,
    priceUnit: b.priceUnit,
  };
}

function formatWorkerStatusLabel(status: WorkerVerificationStatus, isUr: boolean): string {
  if (!isUr) return status;
  if (status === 'Verified & Active') return 'Tasdeeq Shuda aur Chalu';
  if (status === 'Rejected / Blocked') return 'Radd ya Band';
  return 'Tasdeeq Baqi';
}

function formatBookingStatusLabel(status: BookingStatus, isUr: boolean): string {
  if (!isUr) return status;
  if (status === 'Upcoming') return 'Aanay Wali';
  if (status === 'Completed') return 'Mukammal';
  return 'Mansookh';
}

function formatPaymentStatusLabel(status: PaymentStatus, isUr: boolean): string {
  if (!isUr) return status;
  if (status === 'Paid') return 'Ada Shuda';
  if (status === 'Awaiting Wallet PIN') return 'Wallet PIN Ka Intizar';
  if (status === 'Cash on Arrival') return 'Aamad Par Naqad';
  return 'Baqi';
}

function formatPaymentMethodLabel(method: string, isUr: boolean): string {
  if (!isUr) return method;
  if (method === 'Direct Transfer to Admin JazzCash/EasyPaisa') {
    return 'Admin JazzCash/EasyPaisa par Raqam';
  }
  if (method === 'Cash on Arrival') return 'Aamad Par Naqad';
  return method;
}

function formatProgressLabel(progress: WorkerProgress, isUr: boolean): string {
  if (!isUr) return progress;
  if (progress === 'On the Way') return 'Raste Mein';
  if (progress === 'Started Work') return 'Kaam Shuru';
  if (progress === 'Job Completed') return 'Kaam Mukammal';
  return 'Intizar';
}

function resolveWorkerStatus(worker: WorkerProfile): WorkerVerificationStatus {
  if (
    worker.status === 'Pending Verification' ||
    worker.status === 'Verified & Active' ||
    worker.status === 'Rejected / Blocked'
  ) {
    return worker.status;
  }
  return worker.active ? 'Verified & Active' : 'Pending Verification';
}

function normalizePhoneDigitsForPk(phone?: string): string | null {
  if (!phone) return null;
  let digits = phone.replace(/\D/g, '');
  if (!digits) return null;
  if (digits.startsWith('0092')) {
    digits = digits.slice(2);
  } else if (digits.startsWith('0')) {
    digits = `92${digits.slice(1)}`;
  } else if (digits.startsWith('3') && digits.length === 10) {
    digits = `92${digits}`;
  }
  if (digits.length < 10) return null;
  return digits;
}

function formatWhatsAppUrl(phone?: string, message?: string): string | null {
  const digits = normalizePhoneDigitsForPk(phone);
  if (!digits) return null;
  const base = `https://wa.me/${digits}`;
  return message ? `${base}?text=${encodeURIComponent(message)}` : base;
}

function formatTelUrl(phone?: string): string | null {
  const digits = normalizePhoneDigitsForPk(phone);
  if (!digits) return null;
  return `tel:+${digits}`;
}

function buildWorkerWhatsAppMessage(workerName: string): string {
  const cleanName = (workerName || 'Partner').trim();
  return `Assalam-o-Alaikum ${cleanName}, LahoreTask Admin se baat ho rahi hai. Aap ki CNIC/Selfie photo clear nahi hai. Barah-e-karam saaf tasveer dobara upload/WhatsApp karein.`;
}

function buildCustomerWhatsAppMessage(b: BookingRecord): string {
  const cleanName = (b.customerName || 'Customer').trim();
  return `Assalam-o-Alaikum ${cleanName}, LahoreTask Admin se baat ho rahi hai aap ki booking ${b.referenceCode} (${b.serviceName} - ${b.date} ${b.timeSlot}) ke silsile mein.`;
}

function calcCommission(price: number): { commission: number; payout: number } {
  const safe = Math.max(0, Number(price) || 0);
  const commission = Math.round(safe * 0.2);
  const payout = Math.max(0, safe - commission);
  return { commission, payout };
}

function formatDateTime(iso: string | undefined, isUr: boolean): string {
  const formatted = formatPkDateTime(iso);
  return formatted || (isUr ? 'Abhi update nahi hua' : 'Not updated yet');
}

export const AdminDashboard: React.FC<AdminDashboardProps> = ({
  adminUser,
  bookings,
  biddingJobs = [],
  isLoading,
  workers,
  language = getStoredLanguage(),
  deepLinkOrderId = null,
  deepLinkSection = null,
  onClearDeepLink,
  bgNotificationsEnabled = true,
  onToggleBackgroundNotifications,
  isOrderAlarmRinging = false,
  newWorkerAlert = null,
  onDismissNewWorkerAlert,
  onOrderOpened,
  onSuppressNextWorkerAlert,
  onUpdateBooking,
  onDeleteBooking,
  onClearAllDemoData,
  onSaveWorker,
  onSetWorkerApproval,
  onSaveWorkerNotes,
  onSaveWorkerSkills,
  onRemoveWorker,
  onOpenWorkerConsole,
  onExitToCustomerApp,
  onSignOut,
}) => {
  const isUr = language === 'ur';
  const autoCancelledTimerAtRef = useRef<Map<string, number>>(new Map());
  const autoExpiredPendingAtRef = useRef<Map<string, number>>(new Map());
  const [expiryTick, setExpiryTick] = useState(0);

  useEffect(() => {
    const timer = window.setInterval(() => setExpiryTick((n) => n + 1), 60000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const now = Date.now();
    for (const job of biddingJobs) {
      if (!isPendingServiceJobExpired(job, now)) continue;
      const key = `job:${job.jobId}`;
      const lastAttemptMs = autoExpiredPendingAtRef.current.get(key) || 0;
      if (lastAttemptMs > 0 && now - lastAttemptMs < 30000) continue;
      autoExpiredPendingAtRef.current.set(key, now);
      void expireStalePendingServiceJob(job, true).catch((err) => {
        console.warn('[AdminDashboard] auto-expire pending job failed:', err);
      });
    }
    for (const booking of bookings) {
      if (!isPendingFixedBookingExpired(booking, now)) continue;
      const key = `fixed:${booking.id}`;
      const lastAttemptMs = autoExpiredPendingAtRef.current.get(key) || 0;
      if (lastAttemptMs > 0 && now - lastAttemptMs < 30000) continue;
      autoExpiredPendingAtRef.current.set(key, now);
      void onUpdateBooking(booking.id, {
        status: 'Cancelled',
        adminNotes: 'Auto-expired: scheduled time slot passed.',
      }).catch((err) => {
        console.warn('[AdminDashboard] auto-expire pending fixed booking failed:', err);
      });
    }
  }, [biddingJobs, bookings, expiryTick, onUpdateBooking]);

  useEffect(() => {
    const checkExpiredUnpaid = () => {
      const now = Date.now();
      for (const job of biddingJobs) {
        if (!isUnpaidOfferTimerExpired(job, now)) continue;
        const lastAttemptMs = autoCancelledTimerAtRef.current.get(job.jobId) || 0;
        if (lastAttemptMs > 0 && now - lastAttemptMs < 15000) continue;
        autoCancelledTimerAtRef.current.set(job.jobId, now);
        void cancelExpiredRejectedJob(job).catch((err) => {
          console.warn('[AdminDashboard] auto-cancel expired unpaid job failed:', err);
        });
      }
    };
    checkExpiredUnpaid();
    const hasPendingTimer = biddingJobs.some(
      (j) =>
        String(j.status || '').toLowerCase() === 'bid_accepted_awaiting_escrow' &&
        Boolean(j.bidLockExpiresAt)
    );
    if (!hasPendingTimer) return;
    const timer = window.setInterval(checkExpiredUnpaid, 15000);
    return () => window.clearInterval(timer);
  }, [biddingJobs]);
  const rejectReasonPresets = isUr ? REJECT_REASON_PRESETS_UR : REJECT_REASON_PRESETS_EN;
  const [activeSection, setActiveSection] = useState<AdminSection>('home');
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('All');
  const [typeFilter, setTypeFilter] = useState<BookingTypeFilter>('All');
  const [paymentFilter, setPaymentFilter] = useState<'All' | PaymentStatus>('All');
  const [needsWorkerOnly, setNeedsWorkerOnly] = useState(false);
  const [workerDrafts, setWorkerDrafts] = useState<Record<string, string>>({});
  const [customWorkerMode, setCustomWorkerMode] = useState<Record<string, boolean>>({});
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [deletingBookingId, setDeletingBookingId] = useState<string | null>(null);
  const [bookingPendingDelete, setBookingPendingDelete] = useState<BookingRecord | null>(null);
  const [isClearConfirmOpen, setIsClearConfirmOpen] = useState(false);
  const [isClearingAll, setIsClearingAll] = useState(false);
  const [savedWorkerId, setSavedWorkerId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string>('');
  const [selectedBookingId, setSelectedBookingId] = useState<string | null>(null);

  // Add New Worker modal + form state
  const [isAddWorkerOpen, setIsAddWorkerOpen] = useState(false);
  const [newWorkerName, setNewWorkerName] = useState('');
  const [newWorkerSpecialty, setNewWorkerSpecialty] = useState('');
  const [newWorkerArea, setNewWorkerArea] = useState('All Lahore');
  const [newWorkerPhone, setNewWorkerPhone] = useState('');
  const [newWorkerUid, setNewWorkerUid] = useState('');
  const [savingWorker, setSavingWorker] = useState(false);
  const [togglingWorkerUid, setTogglingWorkerUid] = useState<string | null>(null);
  const [removingWorkerUid, setRemovingWorkerUid] = useState<string | null>(null);
  const [workerError, setWorkerError] = useState('');
  const [workerSuccessNotice, setWorkerSuccessNotice] = useState('');

  // Full-screen CNIC & Selfie viewer state
  const [cnicPreview, setCnicPreview] = useState<{
    worker: WorkerProfile;
    activeDoc: 'front' | 'back' | 'selfie';
  } | null>(null);
  const [viewerZoom, setViewerZoom] = useState<number>(1);
  const [viewerRotate, setViewerRotate] = useState<number>(0);

  // 3-state Worker Status confirmation modal state
  const [workerStatusConfirm, setWorkerStatusConfirm] = useState<{
    worker: WorkerProfile;
    nextStatus: WorkerVerificationStatus;
    closeViewerOnConfirm?: boolean;
  } | null>(null);
  const [rejectReasonDraft, setRejectReasonDraft] = useState<string>('');

  // Admin Notes / Issue Log draft states (save on explicit button click)
  const [workerNoteDrafts, setWorkerNoteDrafts] = useState<Record<string, string>>({});
  const [savingWorkerNoteUid, setSavingWorkerNoteUid] = useState<string | null>(null);
  const [savedWorkerNoteUid, setSavedWorkerNoteUid] = useState<string | null>(null);

  const [bookingNoteDrafts, setBookingNoteDrafts] = useState<Record<string, string>>({});
  const [savingBookingNoteId, setSavingBookingNoteId] = useState<string | null>(null);
  const [savedBookingNoteId, setSavedBookingNoteId] = useState<string | null>(null);

  // Admin Sound Alarm, PWA Install & FCM Push Notifications state
  const { isInstalled: isPwaInstalled } = usePWAInstall();
  const [soundEnabled, setSoundEnabled] = useState<boolean>(() => isAdminSoundEnabled());
  const [isSettingsOpen, setIsSettingsOpen] = useState<boolean>(false);
  const [pushPermission, setPushPermission] = useState<AdminPushPermissionState>(() =>
    getAdminNotificationPermission()
  );
  const [pushStatusMessage, setPushStatusMessage] = useState<string>('');
  const [isEnablingPush, setIsEnablingPush] = useState<boolean>(false);
  const [soundTestFeedback, setSoundTestFeedback] = useState<string>('');
  const [photoLightbox, setPhotoLightbox] = useState<{ url: string; caption: string } | null>(null);

  const selectedBooking = useMemo(
    () => bookings.find((b) => b.id === selectedBookingId) || null,
    [bookings, selectedBookingId]
  );

  // Stop repeating "Ting Ting" alarm whenever Admin opens the Order Details modal
  useEffect(() => {
    if (selectedBookingId) {
      onOrderOpened?.(selectedBookingId);
    }
  }, [selectedBookingId, onOrderOpened]);

  // Open deep-linked Order or Tab directly when launched from a notification tap
  useEffect(() => {
    if (deepLinkSection && !deepLinkOrderId) {
      setActiveSection(deepLinkSection);
      onClearDeepLink?.();
      return;
    }
    if (!deepLinkOrderId) return;
    const matched = bookings.find((b) => b.id === deepLinkOrderId);
    if (matched) {
      setActiveSection('bookings');
      setSelectedBookingId(matched.id);
      onOrderOpened?.(matched.id);
      onClearDeepLink?.();
    } else if (!isLoading) {
      setActiveSection('bookings');
      onClearDeepLink?.();
    }
  }, [deepLinkOrderId, deepLinkSection, bookings, isLoading, onClearDeepLink, onOrderOpened]);

  // Sync Browser Notification permission state when Admin Dashboard mounts
  useEffect(() => {
    let active = true;
    void initializeAdminPushNotifications({
      adminUid: adminUser.id,
      requestPermission: false,
    }).then((result) => {
      if (!active) return;
      setPushPermission(result.permission);
      if (result.permission === 'granted') {
        setPushStatusMessage(result.message);
      }
    });
    return () => {
      active = false;
    };
  }, [adminUser.id]);

  const handleEnablePushNotifications = async () => {
    unlockAdminAudio();
    setIsEnablingPush(true);
    try {
      const result = await initializeAdminPushNotifications({
        adminUid: adminUser.id,
        requestPermission: true,
      });
      setPushPermission(result.permission);
      setPushStatusMessage(result.message);
      if (result.permission === 'granted') {
        if (!bgNotificationsEnabled && onToggleBackgroundNotifications) {
          await onToggleBackgroundNotifications(true);
        }
        void playTestOrderDing();
        void showAdminPushNotification({
          title: isUr ? 'LahoreTask Admin Itilaat Chalu' : 'LahoreTask Admin Alerts Active',
          body: isUr
            ? 'Ab app band honay par bhi WhatsApp jaisi awaz aur paigham aayenge.'
            : 'You will receive WhatsApp-style sound & push alerts even when app is closed.',
          tag: 'lahoretask-push-ready',
          url: '/#admin',
          type: 'test',
          force: true,
        });
      }
    } finally {
      setIsEnablingPush(false);
    }
  };

  const handleBackgroundNotificationsSwitch = async () => {
    const next = !bgNotificationsEnabled;
    if (onToggleBackgroundNotifications) {
      const result = await onToggleBackgroundNotifications(next);
      if (result) {
        setPushPermission(result.permission);
        setPushStatusMessage(result.message);
      } else {
        setPushPermission(getAdminNotificationPermission());
        setPushStatusMessage(
          next
            ? isUr
              ? 'Pas-e-manzar itilaat chalu ho gayin.'
              : 'Background notifications enabled.'
            : isUr
            ? 'Admin Panel ke bahar itilaat band kar di gayin.'
            : 'Background notifications paused outside Admin Panel.'
        );
      }
    }
  };

  const handleTestOrderSound = async () => {
    unlockAdminAudio();
    const played = await playTestOrderDing();
    setSoundTestFeedback(
      played
        ? isUr
          ? 'Tez "Ting Ting" order ki awaz chal gayi!'
          : 'Loud "Ting Ting" order alarm played!'
        : isUr
        ? 'Awaz chalu ki gayi! Yaqeeni banayein phone ki awaz tez ho.'
        : 'Sound triggered! Make sure phone media volume is up.'
    );
  };

  const handleTestWorkerSound = async () => {
    unlockAdminAudio();
    const played = await playTestWorkerSound();
    setSoundTestFeedback(
      played
        ? isUr
          ? 'Naye partner ke shamil honay ki awaz chal gayi!'
          : 'New Partner alert sound played!'
        : isUr
        ? 'Awaz chalu ki gayi! Yaqeeni banayein phone ki awaz tez ho.'
        : 'Partner sound triggered! Make sure phone media volume is up.'
    );
  };

  const handleToggleSoundEnabled = () => {
    unlockAdminAudio();
    const next = !soundEnabled;
    setSoundEnabled(next);
    setAdminSoundEnabled(next);
    if (next) {
      void playTestOrderDing();
      setSoundTestFeedback(isUr ? 'Admin ki awaz chalu ho gayi.' : 'Admin alarm sounds enabled.');
    } else {
      stopNewOrderAlarm();
      setSoundTestFeedback(isUr ? 'Admin ki awaz band ho gayi.' : 'Admin alarm sounds muted.');
    }
  };

  useEffect(() => {
    if (
      !selectedBookingId &&
      !isAddWorkerOpen &&
      !cnicPreview &&
      !isClearConfirmOpen &&
      !bookingPendingDelete &&
      !workerStatusConfirm &&
      !isSettingsOpen &&
      !photoLightbox
    ) {
      return;
    }
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (photoLightbox) {
          setPhotoLightbox(null);
        } else if (isSettingsOpen) {
          setIsSettingsOpen(false);
        } else if (workerStatusConfirm && !togglingWorkerUid) {
          setWorkerStatusConfirm(null);
        } else if (cnicPreview) {
          setCnicPreview(null);
        } else if (bookingPendingDelete && !deletingBookingId) {
          setBookingPendingDelete(null);
        } else if (isClearConfirmOpen && !isClearingAll) {
          setIsClearConfirmOpen(false);
        } else if (isAddWorkerOpen) {
          setIsAddWorkerOpen(false);
        } else if (!bookingPendingDelete && !isClearConfirmOpen && !workerStatusConfirm) {
          setSelectedBookingId(null);
        }
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [
    selectedBookingId,
    isAddWorkerOpen,
    cnicPreview,
    isClearConfirmOpen,
    isClearingAll,
    bookingPendingDelete,
    deletingBookingId,
    workerStatusConfirm,
    togglingWorkerUid,
    isSettingsOpen,
    photoLightbox,
  ]);

  const metrics = useMemo(() => {
    const fixedUpcoming = bookings.filter((b) => b.status === 'Upcoming').length;
    const fixedCompleted = bookings.filter((b) => b.status === 'Completed').length;
    const biddingUpcoming = biddingJobs.filter(
      (j) => getBiddingStatusBucket(j) === 'Upcoming'
    ).length;
    const biddingCompleted = biddingJobs.filter(
      (j) => getBiddingStatusBucket(j) === 'Completed'
    ).length;

    const total = bookings.length + biddingJobs.length;
    const upcoming = fixedUpcoming + biddingUpcoming;
    const completed = fixedCompleted + biddingCompleted;

    const rated = bookings.filter((b) => typeof b.customerRating === 'number');
    const avgRating =
      rated.length > 0
        ? (
            rated.reduce((sum, b) => sum + (b.customerRating || 0), 0) / rated.length
          ).toFixed(1)
        : null;
    const nonCancelledFixed = bookings.filter((b) => b.status !== 'Cancelled');
    const nonCancelledBidding = biddingJobs.filter(
      (j) => getBiddingStatusBucket(j) !== 'Cancelled'
    );
    const revenue =
      nonCancelledFixed.reduce((sum, b) => sum + (Number(b.price) || 0), 0) +
      nonCancelledBidding.reduce(
        (sum, j) => sum + getBiddingAmounts(j).agreedAmount,
        0
      );
    const adminCommissionTotal =
      nonCancelledFixed.reduce(
        (sum, b) => sum + calcCommission(Number(b.price) || 0).commission,
        0
      ) +
      nonCancelledBidding.reduce(
        (sum, j) => sum + calcCommission(getBiddingAmounts(j).agreedAmount).commission,
        0
      );
    const workerPayoutTotal =
      nonCancelledFixed.reduce(
        (sum, b) => sum + calcCommission(Number(b.price) || 0).payout,
        0
      ) +
      nonCancelledBidding.reduce(
        (sum, j) => sum + calcCommission(getBiddingAmounts(j).agreedAmount).payout,
        0
      );
    return {
      total,
      upcoming,
      completed,
      revenue,
      adminCommissionTotal,
      workerPayoutTotal,
      avgRating,
      ratedCount: rated.length,
    };
  }, [bookings, biddingJobs]);

  const uniqueWorkers = useMemo(() => dedupeWorkersByUid(workers), [workers]);

  const activeWorkers = useMemo(
    () => uniqueWorkers.filter((w) => resolveWorkerStatus(w) === 'Verified & Active'),
    [uniqueWorkers]
  );
  const pendingWorkersCount = useMemo(
    () => uniqueWorkers.filter((w) => resolveWorkerStatus(w) === 'Pending Verification').length,
    [uniqueWorkers]
  );
  const rejectedWorkersCount = useMemo(
    () => uniqueWorkers.filter((w) => resolveWorkerStatus(w) === 'Rejected / Blocked').length,
    [uniqueWorkers]
  );

  const completedBookings = useMemo(
    () => bookings.filter((b) => b.status === 'Completed'),
    [bookings]
  );

  const earningsMetrics = useMemo(() => {
    const grossTotal = completedBookings.reduce(
      (sum, b) => sum + (Number(b.price) || 0),
      0
    );
    const commissionTotal = completedBookings.reduce(
      (sum, b) => sum + calcCommission(Number(b.price) || 0).commission,
      0
    );
    const workerPayoutTotal = completedBookings.reduce(
      (sum, b) => sum + calcCommission(Number(b.price) || 0).payout,
      0
    );
    const paidCount = completedBookings.filter((b) => b.paymentStatus === 'Paid').length;
    return {
      count: completedBookings.length,
      grossTotal,
      commissionTotal,
      workerPayoutTotal,
      paidCount,
    };
  }, [completedBookings]);

  const isWorkerNameVerified = (workerName?: string, explicitFlag?: boolean) => {
    if (explicitFlag === true) return true;
    if (!workerName) return false;
    const target = workerName.trim().toLowerCase();
    return activeWorkers.some((w) => w.name.trim().toLowerCase() === target);
  };

  const isBookingNeedsWorker = (b: BookingRecord) =>
    b.status === 'Upcoming' &&
    (!b.assignedWorker ||
      b.workerAssignmentStatus === 'Pending Admin Confirmation' ||
      b.workerAssignmentStatus === 'Pending Confirmation / Auto-Assign Queue');

  const queuedBookingsCount = useMemo(
    () => bookings.filter((b) => isBookingNeedsWorker(b)).length,
    [bookings]
  );

  const unifiedBookings = useMemo<UnifiedBookingRow[]>(() => {
    const fixedRows: UnifiedBookingRow[] = bookings.map((b) => {
      const amounts = getFixedAmounts(b);
      return {
        kind: 'fixed',
        id: b.id,
        createdAt: b.createdAt || '',
        booking: b,
        filterStatus: b.status,
        filterPayment: b.paymentStatus,
        ...amounts,
      };
    });
    const biddingRows: UnifiedBookingRow[] = biddingJobs.map((job) => {
      const amounts = getBiddingAmounts(job);
      return {
        kind: 'bidding',
        id: `bidding-${job.jobId}`,
        createdAt: job.createdAt || job.updatedAt || '',
        job,
        filterStatus: getBiddingStatusBucket(job),
        filterPayment: getBiddingPaymentBucket(job),
        ...amounts,
      };
    });
    return [...fixedRows, ...biddingRows].sort((a, b) => {
      const tsA = Date.parse(a.createdAt) || 0;
      const tsB = Date.parse(b.createdAt) || 0;
      if (tsB !== tsA) return tsB - tsA;
      return b.createdAt.localeCompare(a.createdAt);
    });
  }, [bookings, biddingJobs]);

  const unifiedAdminItems = useMemo(
    () => buildUnifiedAdminItems(bookings, biddingJobs, isUr, Date.now()),
    [bookings, biddingJobs, isUr, expiryTick]
  );

  const waitingPaymentIds = useMemo(() => {
    const ids: string[] = [];
    for (const b of bookings) {
      if (isFixedBookingPaymentWaiting(b)) ids.push(`fixed-${b.id}`);
    }
    for (const j of biddingJobs) {
      if (isBiddingJobPaymentWaiting(j)) ids.push(`bidding-${j.jobId}`);
    }
    return ids;
  }, [bookings, biddingJobs]);

  const paymentsToVerifyCount = waitingPaymentIds.length;

  const seenWaitingPaymentIdsRef = useRef<Set<string>>(new Set());
  const waitingPaymentsSeededRef = useRef(false);

  useEffect(() => {
    const currentSet = new Set(waitingPaymentIds);
    if (!waitingPaymentsSeededRef.current) {
      if (bookings.length > 0 || biddingJobs.length > 0 || waitingPaymentIds.length > 0) {
        seenWaitingPaymentIdsRef.current = currentSet;
        waitingPaymentsSeededRef.current = true;
      }
      return;
    }

    let hasNewPendingPayment = false;
    for (const id of currentSet) {
      if (!seenWaitingPaymentIdsRef.current.has(id)) {
        hasNewPendingPayment = true;
        break;
      }
    }
    seenWaitingPaymentIdsRef.current = currentSet;
    if (hasNewPendingPayment) {
      playPendingPaymentBeep();
    }
  }, [waitingPaymentIds, bookings.length, biddingJobs.length]);

  const todayEarningsRs = useMemo(() => {
    const fixedToday = bookings
      .filter(
        (b) =>
          b.status !== 'Cancelled' &&
          (b.status === 'Completed' || b.paymentStatus === 'Paid') &&
          (isSameLocalDay(b.workerUpdatedAt) || isSameLocalDay(b.createdAt))
      )
      .reduce((sum, b) => sum + (Number(b.price) || 0), 0);
    const biddingToday = biddingJobs
      .filter((j) => {
        const norm = (j.status || '').trim().toLowerCase();
        return (
          norm !== 'cancelled' &&
          (j.escrowStatus === 'released' ||
            j.escrowStatus === 'held_in_escrow' ||
            norm === 'completed' ||
            norm === 'completed_awaiting_release' ||
            norm === 'released') &&
          (isSameLocalDay(j.releasedAt) ||
            isSameLocalDay(j.completeOtpVerifiedAt) ||
            isSameLocalDay(j.escrowPaidAt) ||
            isSameLocalDay(j.updatedAt) ||
            isSameLocalDay(j.createdAt))
        );
      })
      .reduce((sum, j) => {
        const norm = (j.status || '').trim().toLowerCase();
        const agreed = Number(j.agreedAmount || j.partnerRate || j.baseBidAmount || 0) || 0;
        if (
          j.escrowStatus === 'released' ||
          norm === 'completed' ||
          norm === 'completed_awaiting_release' ||
          norm === 'released'
        ) {
          return sum + agreed;
        }
        return sum + (Number(j.escrowAdvanceAmount || Math.round(agreed * 0.2)) || 0);
      }, 0);
    return fixedToday + biddingToday;
  }, [bookings, biddingJobs]);

  const filteredBookings = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return unifiedBookings.filter((row) => {
      if (typeFilter !== 'All' && row.kind !== typeFilter) return false;
      if (needsWorkerOnly) {
        if (row.kind !== 'fixed' || !isBookingNeedsWorker(row.booking)) return false;
      }
      if (statusFilter !== 'All' && row.filterStatus !== statusFilter) return false;
      if (paymentFilter !== 'All' && row.filterPayment !== paymentFilter) return false;
      if (!q) return true;
      if (row.kind === 'fixed') {
        const b = row.booking;
        return (
          (b.customerName || '').toLowerCase().includes(q) ||
          (b.customerPhone || '').toLowerCase().includes(q) ||
          (b.assignedWorker || '').toLowerCase().includes(q) ||
          (b.workerAssignmentStatus || '').toLowerCase().includes(q) ||
          (b.transactionId || '').toLowerCase().includes(q) ||
          b.referenceCode.toLowerCase().includes(q) ||
          b.serviceName.toLowerCase().includes(q) ||
          b.categoryName.toLowerCase().includes(q) ||
          b.address.toLowerCase().includes(q)
        );
      }
      const j = row.job;
      return (
        (j.customerName || j.customerFirstName || '').toLowerCase().includes(q) ||
        (j.customerPhone || '').toLowerCase().includes(q) ||
        (j.acceptedPartnerName || j.partnerName || '').toLowerCase().includes(q) ||
        (j.referenceCode || '').toLowerCase().includes(q) ||
        (j.issueTitle || '').toLowerCase().includes(q) ||
        (j.subCategoryTitle || '').toLowerCase().includes(q) ||
        (j.categoryId || '').toLowerCase().includes(q) ||
        (j.lahoreArea || '').toLowerCase().includes(q) ||
        (j.fullAddress || j.address || '').toLowerCase().includes(q) ||
        (j.escrowTransactionId || '').toLowerCase().includes(q)
      );
    });
  }, [unifiedBookings, typeFilter, searchTerm, statusFilter, paymentFilter, needsWorkerOnly]);

  const handleFieldUpdate = async (
    bookingId: string,
    updates: {
      status?: BookingStatus;
      paymentStatus?: PaymentStatus;
      assignedWorker?: string;
      assignedWorkerUid?: string;
      assignedWorkerPhone?: string;
      assignedWorkerVerified?: boolean;
      workerProgress?: WorkerProgress;
      adminNotes?: string;
      flaggedIssue?: boolean;
    }
  ) => {
    setActionError('');
    const target = bookings.find((item) => item.id === bookingId);
    const nextPaymentStatus = updates.paymentStatus ?? target?.paymentStatus;
    if (
      updates.assignedWorker !== undefined &&
      updates.assignedWorker.trim() !== '' &&
      nextPaymentStatus !== 'Paid'
    ) {
      setActionError(
        isUr
          ? 'Partner laganay se pehle adayegi ki tasdeeq karke Ada Shuda nishan lagayein.'
          : 'Please verify payment and mark as Paid before assigning a partner.'
      );
      return;
    }

    setUpdatingId(bookingId);
    try {
      await onUpdateBooking(bookingId, updates);
      if (updates.assignedWorker !== undefined) {
        setSavedWorkerId(bookingId);
        window.setTimeout(() => {
          setSavedWorkerId((prev) => (prev === bookingId ? null : prev));
        }, 2000);
      }
    } catch (err: unknown) {
      setActionError(
        err instanceof Error
          ? err.message
          : isUr
          ? 'Booking update nahi ho saki.'
          : 'Unable to update booking record.'
      );
    } finally {
      setUpdatingId(null);
    }
  };

  const resetWorkerForm = () => {
    setNewWorkerName('');
    setNewWorkerSpecialty('');
    setNewWorkerArea('All Lahore');
    setNewWorkerPhone('');
    setNewWorkerUid('');
    setWorkerError('');
  };

  const openCnicViewer = (
    worker: WorkerProfile,
    preferredDoc: 'front' | 'back' | 'selfie' = 'front'
  ) => {
    let initialDoc: 'front' | 'back' | 'selfie' = preferredDoc;
    if (initialDoc === 'front' && !worker.cnicFrontUrl) {
      initialDoc = worker.cnicBackUrl ? 'back' : worker.selfieUrl ? 'selfie' : 'front';
    } else if (initialDoc === 'back' && !worker.cnicBackUrl) {
      initialDoc = worker.cnicFrontUrl ? 'front' : worker.selfieUrl ? 'selfie' : 'back';
    } else if (initialDoc === 'selfie' && !worker.selfieUrl) {
      initialDoc = worker.cnicFrontUrl ? 'front' : worker.cnicBackUrl ? 'back' : 'selfie';
    }
    setViewerZoom(1);
    setViewerRotate(0);
    setCnicPreview({ worker, activeDoc: initialDoc });
  };

  const openWorkerStatusConfirm = (
    worker: WorkerProfile,
    nextStatus: WorkerVerificationStatus,
    closeViewerOnConfirm = false
  ) => {
    setWorkerError('');
    setRejectReasonDraft(
      nextStatus === 'Rejected / Blocked'
        ? worker.rejectReason || rejectReasonPresets[0]
        : nextStatus === 'Pending Verification'
        ? worker.rejectReason || ''
        : ''
    );
    setWorkerStatusConfirm({
      worker,
      nextStatus,
      closeViewerOnConfirm,
    });
  };

  const handleConfirmWorkerStatusChange = async () => {
    if (!workerStatusConfirm) return;
    const { worker, nextStatus, closeViewerOnConfirm } = workerStatusConfirm;
    const finalReason =
      nextStatus === 'Rejected / Blocked'
        ? rejectReasonDraft.trim() || rejectReasonPresets[0]
        : nextStatus === 'Pending Verification'
        ? rejectReasonDraft.trim() || undefined
        : undefined;

    setWorkerError('');
    setTogglingWorkerUid(worker.uid);
    try {
      await onSetWorkerApproval(worker, nextStatus, finalReason);
      setWorkerStatusConfirm(null);
      if (closeViewerOnConfirm) {
        setCnicPreview(null);
      } else if (cnicPreview && cnicPreview.worker.uid === worker.uid) {
        setCnicPreview({
          ...cnicPreview,
          worker: {
            ...worker,
            active: nextStatus === 'Verified & Active',
            verified: nextStatus === 'Verified & Active',
            status: nextStatus,
            rejectReason: finalReason,
          },
        });
      }
      setWorkerSuccessNotice(
        nextStatus === 'Verified & Active'
          ? isUr
            ? `${worker.name} ab Tasdeeq Shuda aur Chalu partner hain.`
            : `${worker.name} is now Verified & Active.`
          : nextStatus === 'Rejected / Blocked'
          ? isUr
            ? `${worker.name} ko Radd / Band kiya gaya (Dobara upload zaroori).`
            : `${worker.name} marked Rejected / Blocked (Re-upload Needed).`
          : finalReason
          ? isUr
            ? `${worker.name} ko Tasdeeq Baqi par rakha gaya (Dobara upload manga gaya).`
            : `${worker.name} set to Pending Verification (Re-upload Requested).`
          : isUr
          ? `${worker.name} ko Tasdeeq Baqi par rakha gaya.`
          : `${worker.name} set to Pending Verification.`
      );
      window.setTimeout(() => {
        setWorkerSuccessNotice('');
      }, 4000);
    } catch (err: unknown) {
      console.error('[AdminDashboard] setWorkerApprovalStatus failed:', err);
      const readable = extractFirestoreErrorMessage(err);
      setWorkerError(
        readable ||
          (isUr
            ? 'Partner ki halat update nahi ho saki.'
            : 'Unable to update partner status.')
      );
    } finally {
      setTogglingWorkerUid(null);
    }
  };

  const handleSaveWorkerNote = async (worker: WorkerProfile) => {
    const noteText =
      workerNoteDrafts[worker.uid] !== undefined
        ? workerNoteDrafts[worker.uid]
        : worker.adminNotes || '';
    setWorkerError('');
    setSavingWorkerNoteUid(worker.uid);
    try {
      await onSaveWorkerNotes(worker.uid, noteText);
      setSavedWorkerNoteUid(worker.uid);
      window.setTimeout(() => {
        setSavedWorkerNoteUid((prev) => (prev === worker.uid ? null : prev));
      }, 2500);
    } catch (err: unknown) {
      setWorkerError(
        err instanceof Error
          ? err.message
          : isUr
          ? 'Partner ke Admin notes save nahi ho sakay.'
          : 'Unable to save partner admin notes.'
      );
    } finally {
      setSavingWorkerNoteUid(null);
    }
  };

  const [savingWorkerSkillsUid, setSavingWorkerSkillsUid] = useState<string | null>(null);
  const [savedWorkerSkillsUid, setSavedWorkerSkillsUid] = useState<string | null>(null);

  const handleSaveWorkerSkills = async (worker: WorkerProfile, nextSpecialty: string) => {
    if (!onSaveWorkerSkills) return;
    setWorkerError('');
    setSavingWorkerSkillsUid(worker.uid);
    try {
      await onSaveWorkerSkills(worker.uid, nextSpecialty);
      setSavedWorkerSkillsUid(worker.uid);
      window.setTimeout(() => {
        setSavedWorkerSkillsUid((prev) => (prev === worker.uid ? null : prev));
      }, 2500);
    } catch (err: unknown) {
      setWorkerError(
        err instanceof Error
          ? err.message
          : isUr
          ? 'Partner ki skills save nahi ho sakin.'
          : 'Unable to save partner skills.'
      );
      throw err;
    } finally {
      setSavingWorkerSkillsUid(null);
    }
  };

  const handleSaveBookingNote = async (booking: BookingRecord) => {
    const noteText =
      bookingNoteDrafts[booking.id] !== undefined
        ? bookingNoteDrafts[booking.id]
        : booking.adminNotes || '';
    setActionError('');
    setSavingBookingNoteId(booking.id);
    try {
      await onUpdateBooking(booking.id, { adminNotes: noteText });
      setSavedBookingNoteId(booking.id);
      window.setTimeout(() => {
        setSavedBookingNoteId((prev) => (prev === booking.id ? null : prev));
      }, 2500);
    } catch (err: unknown) {
      setActionError(
        err instanceof Error
          ? err.message
          : isUr
          ? 'Booking ke Admin notes save nahi ho sakay.'
          : 'Unable to save booking admin notes.'
      );
    } finally {
      setSavingBookingNoteId(null);
    }
  };

  const handleDeleteWorker = async (worker: WorkerProfile) => {
    setWorkerError('');
    setRemovingWorkerUid(worker.uid);
    try {
      await onRemoveWorker(worker.uid);
    } catch (err: unknown) {
      setWorkerError(
        err instanceof Error
          ? err.message
          : isUr
          ? 'Partner ko hataya nahi ja saka.'
          : 'Unable to remove partner.'
      );
    } finally {
      setRemovingWorkerUid(null);
    }
  };

  const handleConfirmDeleteSingleBooking = async () => {
    if (!bookingPendingDelete) return;
    const targetId = bookingPendingDelete.id;
    const targetRefCode = bookingPendingDelete.referenceCode;
    if (!targetId) return;

    setActionError('');
    setDeletingBookingId(targetId);
    try {
      await onDeleteBooking(targetId);
      setBookingPendingDelete(null);
      if (selectedBookingId === targetId) {
        setSelectedBookingId(null);
      }
      setWorkerSuccessNotice(
        isUr
          ? `Booking ${targetRefCode} kamyabi se delete ho gayi.`
          : `Booking ${targetRefCode} deleted successfully.`
      );
      window.setTimeout(() => {
        setWorkerSuccessNotice('');
      }, 3500);
    } catch (err: unknown) {
      setActionError(
        err instanceof Error
          ? err.message
          : isUr
          ? 'Booking delete nahi ho saki.'
          : 'Unable to delete booking record.'
      );
      setBookingPendingDelete(null);
    } finally {
      setDeletingBookingId(null);
    }
  };

  const handleConfirmClearAllDemoData = async () => {
    setActionError('');
    setWorkerError('');
    setIsClearingAll(true);
    try {
      const { deletedBookings, deletedWorkers } = await onClearAllDemoData();
      setSelectedBookingId(null);
      setIsClearConfirmOpen(false);
      setWorkerSuccessNotice(
        isUr
          ? `${deletedBookings} bookings aur ${deletedWorkers} partner delete ho gaye. Admin khata (${adminUser.email || 'lahoretask@gmail.com'}) mehfooz raha.`
          : `Deleted ${deletedBookings} bookings and ${deletedWorkers} partners from Firestore. Admin account (${adminUser.email || 'lahoretask@gmail.com'}) was kept safe.`
      );
      window.setTimeout(() => {
        setWorkerSuccessNotice('');
      }, 5000);
    } catch (err: unknown) {
      setActionError(
        err instanceof Error
          ? err.message
          : isUr
          ? 'Tamam misali data delete nahi ho saka. Ijazat check karke dobara koshish karein.'
          : 'Unable to clear demo data from Firestore. Please check your permissions and try again.'
      );
      setIsClearConfirmOpen(false);
    } finally {
      setIsClearingAll(false);
    }
  };

  const handleCreateWorker = async (e: React.FormEvent, closeModalAfter = false) => {
    e.preventDefault();
    setWorkerError('');
    if (!newWorkerName.trim()) {
      setWorkerError(
        isUr ? 'Partner ka poora naam likhein.' : "Please enter the partner's full name."
      );
      return;
    }
    if (!newWorkerSpecialty.trim()) {
      setWorkerError(
        isUr ? 'Partner ki maharat likhein.' : "Please enter the partner's specialty."
      );
      return;
    }
    setSavingWorker(true);
    onSuppressNextWorkerAlert?.();
    try {
      const savedName = newWorkerName.trim();
      await onSaveWorker(
        savedName,
        newWorkerSpecialty.trim(),
        newWorkerUid.trim() || undefined,
        newWorkerPhone.trim() || undefined,
        newWorkerArea.trim() || undefined
      );
      resetWorkerForm();
      if (closeModalAfter) {
        setIsAddWorkerOpen(false);
      }
      setWorkerSuccessNotice(
        isUr
          ? `${savedName} aapki chalu partner fehrist mein shamil ho gaye.`
          : `${savedName} added to your LahoreTask active partner list.`
      );
      window.setTimeout(() => {
        setWorkerSuccessNotice('');
      }, 3500);
    } catch (err: unknown) {
      setWorkerError(
        err instanceof Error
          ? err.message
          : isUr
          ? 'Partner ko save nahi kiya ja saka.'
          : 'Unable to save partner to database.'
      );
    } finally {
      setSavingWorker(false);
    }
  };

  const getWorkerValue = (b: BookingRecord) =>
    workerDrafts[b.id] !== undefined ? workerDrafts[b.id] : b.assignedWorker || '';

  const renderPaymentVerificationBox = (b: BookingRecord, compact = false) => {
    const isPaid = b.paymentStatus === 'Paid';
    return (
      <div className="space-y-2">
        <div className="rounded-xl border border-[#D4AF37]/45 bg-[#06070A] px-3 py-2">
          <span className="block text-[10px] font-bold uppercase tracking-wider text-[#D4AF37]">
            {isUr ? 'Raqam ID (TXN)' : 'Transaction ID'}
          </span>
          <span
            className={`mt-0.5 block font-mono text-xs sm:text-sm font-extrabold tabular-nums break-all ${
              b.transactionId ? 'text-[#F4E4B0]' : 'text-slate-400'
            }`}
          >
            {b.transactionId || (isUr ? 'Diya nahi gaya' : 'Not provided')}
          </span>
          {b.paymentAccount && (
            <span className="mt-0.5 block text-[11px] text-slate-400 tabular-nums">
              {isUr ? `Bhejnay wala: ${b.paymentAccount}` : `Sender: ${b.paymentAccount}`}
            </span>
          )}
        </div>

        {isPaid ? (
          <div className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-emerald-950/70 border border-emerald-500/40 text-xs font-bold text-emerald-300">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            <span>{isUr ? 'Adayegi Tasdeeq Shuda · Ada' : 'Payment Verified · Paid'}</span>
          </div>
        ) : (
          <button
            type="button"
            disabled={updatingId === b.id}
            onClick={() =>
              void handleFieldUpdate(b.id, {
                paymentStatus: 'Paid',
              })
            }
            className={`w-full ${
              compact ? 'min-h-[36px] px-3 py-1.5' : 'min-h-[40px] px-3.5 py-2'
            } rounded-xl bg-emerald-600 hover:bg-emerald-500 active:scale-[0.99] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-all shadow-sm disabled:opacity-60`}
          >
            {updatingId === b.id ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
            ) : (
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
            )}
            <span>
              {isUr ? 'Adayegi Tasdeeq Karein · Ada Nishan Lagayein' : 'Verify Payment · Mark as Paid'}
            </span>
          </button>
        )}
      </div>
    );
  };

  const renderAssignmentQueueBanner = (b: BookingRecord) => {
    if (!isBookingNeedsWorker(b)) return null;
    return (
      <div className="mb-1.5 rounded-lg border border-[#D4AF37]/75 bg-[#D4AF37]/20 px-2.5 py-1.5 text-[11px] leading-snug shadow-sm">
        <p className="font-extrabold text-[#F4E4B0] flex items-center gap-1">
          <Clock className="w-3 h-3 text-[#D4AF37] shrink-0" />
          <span>{isUr ? 'Partner Darkar · Tasdeeq Baqi' : 'Needs Partner · Pending Confirmation'}</span>
        </p>
        <p className="text-[10px] text-slate-200 mt-0.5">
          {isUr
            ? '15 minute ke andar tasdeeq shuda partner khud muqarrar karein.'
            : 'Assign a verified partner manually within 15 minutes.'}
        </p>
      </div>
    );
  };

  const renderWorkerAssignControl = (b: BookingRecord, compact = false) => {
    if (b.paymentStatus !== 'Paid') {
      return (
        <div className="space-y-1.5">
          {renderAssignmentQueueBanner(b)}
          <div className="rounded-xl border border-[#D4AF37]/30 bg-[#131620]/85 px-3 py-2 space-y-1">
            <div className="flex items-center gap-1.5 text-xs font-bold text-[#F4E4B0]">
              <Lock className="w-3.5 h-3.5 text-[#D4AF37] shrink-0" />
              <span>{isUr ? 'Partner Muqarrar Karna Band Hai' : 'Partner Assignment Locked'}</span>
            </div>
            <p className="text-[11px] text-slate-400 leading-snug">
              {isUr ? (
                <>
                  Partner laganay ke liye pehle adayegi ko{' '}
                  <span className="font-bold text-white">Ada Shuda</span> karein.
                </>
              ) : (
                <>
                  Verify payment and mark as <span className="font-bold text-white">Paid</span> first to assign a partner.
                </>
              )}
            </p>
            {b.assignedWorker && (
              <p className="text-[11px] text-slate-300">
                {isUr ? 'Maujooda: ' : 'Current: '}
                <span className="font-semibold text-white">{b.assignedWorker}</span>
              </p>
            )}
          </div>
        </div>
      );
    }

    const savedNames = new Set(activeWorkers.map((w) => w.name));
    const currentAssigned = b.assignedWorker || '';
    const isCustom =
      customWorkerMode[b.id] ||
      activeWorkers.length === 0 ||
      (Boolean(currentAssigned) && !savedNames.has(currentAssigned));

    if (!isCustom) {
      return (
        <div className="space-y-1">
          {renderAssignmentQueueBanner(b)}
          <select
            aria-label={
              isUr
                ? `${b.referenceCode} ke liye partner chunein`
                : `Assign partner for ${b.referenceCode}`
            }
            value={currentAssigned}
            disabled={updatingId === b.id}
            onChange={(e) => {
              const val = e.target.value;
              if (val === '__custom__') {
                setCustomWorkerMode((prev) => ({ ...prev, [b.id]: true }));
                return;
              }
              const matched = activeWorkers.find((w) => w.name === val);
              void handleFieldUpdate(b.id, {
                assignedWorker: val,
                assignedWorkerUid: matched?.uid,
                assignedWorkerPhone: matched?.phone,
                assignedWorkerVerified: matched ? Boolean(matched.verified ?? matched.active) : false,
              });
            }}
            className={`w-full ${
              compact ? 'min-h-[36px] px-2.5 py-1' : 'min-h-[40px] px-3 py-1.5'
            } rounded-xl border border-[#D4AF37]/30 bg-[#131620] text-xs font-semibold text-white focus:outline-none focus:border-[#D4AF37]`}
          >
            <option value="">{isUr ? 'Khudkar Intikhab · Khali' : 'Auto-Assign · Unassigned'}</option>
            {activeWorkers.map((w) => (
              <option key={w.uid} value={w.name}>
                {w.name}
                {w.specialty ? ` — ${w.specialty}` : ''}
              </option>
            ))}
            <option value="__custom__">
              {isUr ? '+ Naya naam khud likhein...' : '+ Type custom name...'}
            </option>
          </select>
          {savedWorkerId === b.id && (
            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-400">
              <Check className="w-3 h-3" />
              {isUr ? 'Partner muqarrar ho gaya' : 'Partner assigned'}
            </span>
          )}
        </div>
      );
    }

    const draftVal = getWorkerValue(b);
    const isDirty = draftVal.trim() !== currentAssigned;

    return (
      <div className="space-y-1">
        <div className="flex items-center gap-1.5">
          <input
            type="text"
            aria-label={
              isUr
                ? `${b.referenceCode} ke liye partner ka naam`
                : `Assigned partner for ${b.referenceCode}`
            }
            value={draftVal}
            onChange={(e) =>
              setWorkerDrafts((prev) => ({
                ...prev,
                [b.id]: e.target.value,
              }))
            }
            placeholder={isUr ? 'Partner ka naam...' : 'Partner name...'}
            className={`${
              compact ? 'w-32 min-h-[36px] px-2.5 py-1 rounded-lg' : 'flex-1 min-h-[40px] px-3 py-1.5 rounded-xl'
            } border border-[#D4AF37]/30 bg-[#131620] text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-[#D4AF37]`}
          />
          <button
            type="button"
            disabled={updatingId === b.id || !isDirty}
            onClick={() =>
              void handleFieldUpdate(b.id, {
                assignedWorker: draftVal.trim(),
              })
            }
            className={`${
              compact ? 'min-h-[36px] px-2.5 py-1 rounded-lg' : 'min-h-[40px] px-4 py-1.5 rounded-xl'
            } bg-[#D4AF37] hover:bg-[#E5C76B] disabled:bg-slate-800 disabled:text-slate-500 text-[#06070A] text-xs font-bold inline-flex items-center gap-1 cursor-pointer transition-colors shrink-0`}
          >
            {updatingId === b.id && <Loader2 className="w-3 h-3 animate-spin" />}
            <span>{isUr ? 'Muqarrar Karein' : 'Assign'}</span>
          </button>
        </div>
        <div className="flex items-center justify-between gap-2">
          {activeWorkers.length > 0 ? (
            <button
              type="button"
              onClick={() =>
                setCustomWorkerMode((prev) => ({ ...prev, [b.id]: false }))
              }
              className="text-[11px] font-medium text-[#E5C76B] hover:underline cursor-pointer"
            >
              {isUr ? 'Fehrist se partner chunein' : 'Choose from saved partners'}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                resetWorkerForm();
                setIsAddWorkerOpen(true);
              }}
              className="text-[11px] font-medium text-[#E5C76B] hover:underline cursor-pointer"
            >
              {isUr ? '+ Naya Partner Shamil Karein' : '+ Add New Partner'}
            </button>
          )}
          {savedWorkerId === b.id && (
            <span className="inline-flex items-center gap-0.5 text-[11px] font-medium text-emerald-400">
              <Check className="w-3 h-3" />
              {isUr ? 'Save Ho Gaya' : 'Saved'}
            </span>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="min-h-screen bg-[#06070A] text-white">
      {/* Admin Top Header */}
      <header className="sticky top-0 z-30 bg-[#0B0D13]/95 backdrop-blur-md text-white border-b border-[#D4AF37]/20">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-10 h-16 flex items-center justify-between gap-2.5 sm:gap-4">
          <button
            type="button"
            onClick={onExitToCustomerApp}
            aria-label={isUr ? 'Website Home par jayein' : 'View Website / Home'}
            title={isUr ? 'Website Home par jayein' : 'View Website / Home'}
            className="shrink-0 flex items-center rounded-full cursor-pointer focus:outline-none hover:opacity-90 active:scale-95 transition-transform"
          >
            <BrandLogo size="sm" />
          </button>

          <span className="flex-1 min-w-0 text-center sm:text-left font-display text-[13px] min-[400px]:text-base sm:text-xl font-bold text-white whitespace-nowrap truncate px-1">
            LahoreTask - Admin Panel
          </span>

          <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
            <span className="hidden xl:inline text-xs text-slate-400 truncate max-w-[190px]">
              {adminUser.email || adminUser.phone}
            </span>
            <button
              type="button"
              onClick={onExitToCustomerApp}
              className="min-h-[38px] sm:min-h-[40px] px-3 sm:px-3.5 py-2 rounded-xl border border-[#D4AF37]/50 bg-[#131620] hover:bg-[#1A1F2E] text-xs font-bold text-[#F4E4B0] hover:text-white inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 transition-colors shadow-[0_0_15px_rgba(212,175,55,0.15)]"
            >
              <Home className="w-3.5 h-3.5 text-[#D4AF37]" />
              <span className="hidden sm:inline">{isUr ? 'Website Home' : 'View Website'}</span>
              <span className="sm:hidden">{isUr ? 'Home' : 'Home'}</span>
            </button>
            <PWAInstallButton variant="header" language={language} />
            <button
              type="button"
              onClick={() => {
                unlockAdminAudio();
                setSoundTestFeedback('');
                setIsSettingsOpen(true);
              }}
              aria-label={isUr ? 'Admin tarteeb aur awaz ki itilaat' : 'Admin Settings and Sound Alerts'}
              className={`min-h-[38px] sm:min-h-[40px] px-2.5 sm:px-3 py-2 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
                isOrderAlarmRinging
                  ? 'border-red-400 bg-red-600/90 text-white animate-pulse'
                  : 'border-[#D4AF37]/35 bg-[#131620] hover:bg-[#1B2030] text-[#E5C76B]'
              }`}
            >
              {soundEnabled ? (
                <Settings className="w-3.5 h-3.5 text-[#D4AF37]" />
              ) : (
                <VolumeX className="w-3.5 h-3.5 text-red-400" />
              )}
              <span className="hidden sm:inline">{isUr ? 'Tarteeb aur Awaz' : 'Settings & Sound'}</span>
              <span className="sm:hidden">{isUr ? 'Tarteeb' : 'Settings'}</span>
            </button>
            <button
              type="button"
              onClick={onOpenWorkerConsole}
              className="hidden md:inline-flex min-h-[40px] px-3 py-2 rounded-xl border border-[#D4AF37]/30 hover:bg-white/5 text-xs font-semibold text-white items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
            >
              <Wrench className="w-3.5 h-3.5 text-[#D4AF37]" />
              <span>{isUr ? 'Partner Safha' : 'Partner Console'}</span>
            </button>
            <button
              type="button"
              onClick={() => void onSignOut()}
              className="min-h-[38px] sm:min-h-[40px] px-3 sm:px-3.5 py-2 rounded-xl bg-[#D4AF37] hover:bg-[#E5C76B] text-[#06070A] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>{isUr ? 'Logout Karein' : 'Sign Out'}</span>
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-10 py-4 sm:py-6">
        {activeSection === 'home' ? (
          <AdminHomeView
            totalBookingsCount={bookings.length + biddingJobs.length}
            paymentsToVerifyCount={paymentsToVerifyCount}
            pendingWorkersCount={pendingWorkersCount}
            todayEarningsRs={todayEarningsRs}
            isUr={isUr}
            onOpenSection={(section) => setActiveSection(section)}
          />
        ) : activeSection === 'bookings' ? (
          <AdminBookingsMobileView
            items={unifiedAdminItems}
            rawBookings={bookings}
            rawBiddingJobs={biddingJobs}
            workers={uniqueWorkers}
            isUr={isUr}
            updatingId={updatingId}
            actionError={actionError}
            onBack={() => setActiveSection('home')}
            onGoToWorkers={() => setActiveSection('workers')}
            onOpenLightbox={(url, caption) => setPhotoLightbox({ url, caption })}
            onAssignWorker={async (booking, worker, alsoMarkPaid) => {
              await handleFieldUpdate(booking.id, {
                ...(alsoMarkPaid ? { paymentStatus: 'Paid' as PaymentStatus, status: 'Upcoming' as BookingStatus } : {}),
                assignedWorker: worker.name,
                assignedWorkerUid: worker.uid,
                assignedWorkerPhone: worker.phone,
                assignedWorkerVerified: true,
              });
            }}
            onAssignBiddingWorker={async (job, worker) => {
              await adminAssignWorkerToServiceJob(job, {
                uid: worker.uid,
                name: worker.name,
                phone: worker.phone,
              });
            }}
            onMarkCompleted={async (booking) => {
              await handleFieldUpdate(booking.id, { status: 'Completed' });
            }}
            onRequestDeleteFixed={(booking) => setBookingPendingDelete(booking)}
            onDeleteBiddingJob={async (jobId) => {
              await adminDeleteServiceJob(jobId);
            }}
            onJumpToPayments={() => setActiveSection('payments')}
          />
        ) : activeSection === 'payments' ? (
          <AdminPaymentsMobileView
            bookings={bookings}
            biddingJobs={biddingJobs}
            isUr={isUr}
            onBack={() => setActiveSection('home')}
            onVerifyFixedPayment={async (booking) => {
              await handleFieldUpdate(booking.id, {
                paymentStatus: 'Paid',
                status: 'Upcoming',
                flaggedIssue: false,
              });
            }}
            onRejectFixedPayment={async (booking) => {
              await handleFieldUpdate(booking.id, {
                paymentStatus: 'Pending',
                flaggedIssue: true,
                adminNotes: `Payment Rejected (TXN: ${(booking.transactionId || '').trim() || 'N/A'})`,
              });
            }}
            onVerifyBiddingPayment={async (job) => {
              await adminVerifyJobEscrowPayment(job);
            }}
            onRejectBiddingPayment={async (job, reason) => {
              await adminRejectJobEscrowPayment(job, reason);
            }}
          />
        ) : activeSection === 'workers' ? (
          <AdminWorkersMobileView
            workers={uniqueWorkers}
            isUr={isUr}
            togglingWorkerUid={togglingWorkerUid}
            removingWorkerUid={removingWorkerUid}
            workerNoteDrafts={workerNoteDrafts}
            savingWorkerNoteUid={savingWorkerNoteUid}
            savedWorkerNoteUid={savedWorkerNoteUid}
            savingWorkerSkillsUid={savingWorkerSkillsUid}
            savedWorkerSkillsUid={savedWorkerSkillsUid}
            workerError={workerError}
            workerSuccessNotice={workerSuccessNotice}
            onBack={() => setActiveSection('home')}
            onOpenAddWorker={() => {
              resetWorkerForm();
              setIsAddWorkerOpen(true);
            }}
            onOpenCnicViewer={(worker, doc) => openCnicViewer(worker, doc)}
            onRequestWorkerStatus={(worker, status) => openWorkerStatusConfirm(worker, status)}
            onChangeWorkerNote={(uid, text) =>
              setWorkerNoteDrafts((prev) => ({ ...prev, [uid]: text }))
            }
            onSaveWorkerNote={handleSaveWorkerNote}
            onSaveWorkerSkills={onSaveWorkerSkills ? handleSaveWorkerSkills : undefined}
            onRemoveWorker={handleDeleteWorker}
          />
        ) : activeSection === 'earnings' ? (
          <AdminEarningsMobileView
            bookings={bookings}
            biddingJobs={biddingJobs}
            todayEarningsRs={todayEarningsRs}
            isUr={isUr}
            onBack={() => setActiveSection('home')}
          />
        ) : activeSection === 'rental' ? (
          <div className="space-y-4 pb-8">
            <AdminStickyBackBar
              title={isUr ? 'Wedding Rental & Escrow' : 'Wedding Rental & Escrow'}
              onBack={() => setActiveSection('home')}
              isUr={isUr}
            />
            <AdminRentalModulePanel adminUser={adminUser} language={language} />
          </div>
        ) : (
          <div className="space-y-4 pb-8">
            <AdminStickyBackBar
              title={isUr ? 'Bidding & OTP Monitor' : 'Bidding & OTP Monitor'}
              onBack={() => setActiveSection('home')}
              isUr={isUr}
            />
            <AdminJobsMonitorPanel workers={workers} />
          </div>
        )}
      </main>

      {/* Add New Worker Modal */}
      {isAddWorkerOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="add-worker-title"
          onClick={() => setIsAddWorkerOpen(false)}
        >
          <div
            className="w-full max-w-md bg-[#0B0D13] rounded-2xl border border-[#D4AF37]/35 shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bg-[#131620] border-b border-[#D4AF37]/25 text-white px-6 py-4 flex items-center justify-between gap-4">
              <div>
                <p className="text-xs font-semibold text-[#E5C76B]">
                  {isUr ? 'Partner Team' : 'Field Team'}
                </p>
                <h2
                  id="add-worker-title"
                  className="font-display text-xl font-bold text-white mt-0.5"
                >
                  {isUr ? 'Naya Partner Shamil Karein' : 'Add New Partner'}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setIsAddWorkerOpen(false)}
                aria-label={isUr ? 'Naya partner form band karein' : 'Close Add Partner form'}
                className="min-w-[40px] min-h-[40px] rounded-xl border border-[#D4AF37]/30 hover:bg-white/10 flex items-center justify-center text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              onSubmit={(e) => void handleCreateWorker(e, true)}
              className="p-6 space-y-4"
            >
              <div>
                <label
                  htmlFor="modal-worker-name"
                  className="block text-xs font-semibold text-slate-200 mb-1.5"
                >
                  {isUr ? 'Partner Ka Naam' : "Partner's Name"}
                </label>
                <input
                  id="modal-worker-name"
                  type="text"
                  autoFocus
                  value={newWorkerName}
                  onChange={(e) => setNewWorkerName(e.target.value)}
                  placeholder={isUr ? 'maslan, Bilal Ahmed' : 'e.g., Bilal Ahmed'}
                  className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-[#D4AF37]/30 bg-[#131620] text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-[#D4AF37]"
                  required
                />
              </div>

              <div>
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <label
                    htmlFor="modal-worker-specialty"
                    className="block text-xs font-semibold text-slate-200"
                  >
                    {isUr ? 'Skills / Maharat (1 ya zyada)' : 'Skills / Specialty (1 or more)'}
                  </label>
                  <span className="text-[11px] font-bold text-slate-400 tabular-nums">
                    {newWorkerSpecialty.length}/{SPECIALTY_MAX_LENGTH}
                  </span>
                </div>
                <input
                  id="modal-worker-specialty"
                  type="text"
                  maxLength={SPECIALTY_MAX_LENGTH}
                  value={newWorkerSpecialty}
                  onChange={(e) => setNewWorkerSpecialty(e.target.value)}
                  placeholder={isUr ? 'maslan, Handyman, Solar' : 'e.g., Handyman, Solar'}
                  className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-[#D4AF37]/30 bg-[#131620] text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-[#D4AF37]"
                  required
                />
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {ACTIVE_CANONICAL_SKILLS.map((skill: CanonicalSkill) => {
                    const selected = parseSkills(newWorkerSpecialty);
                    const checked = selected.includes(skill);
                    const meta = CANONICAL_SKILL_LABELS[skill];
                    return (
                      <label
                        key={skill}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-[11px] font-bold cursor-pointer transition-colors ${
                          checked
                            ? 'bg-[#D4AF37] border-[#D4AF37] text-[#06070A]'
                            : 'bg-[#131620] border-[#D4AF37]/25 text-slate-300 hover:border-[#D4AF37]'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => {
                            const next = checked
                              ? selected.filter((s) => s !== skill)
                              : [...selected, skill];
                            setNewWorkerSpecialty(serializeSkills(next));
                          }}
                          className="w-3.5 h-3.5 accent-[#06070A] cursor-pointer"
                        />
                        <span>{isUr ? meta.ur : meta.en}</span>
                      </label>
                    );
                  })}
                </div>
              </div>

              <div>
                <label
                  htmlFor="modal-worker-area"
                  className="block text-xs font-semibold text-slate-200 mb-1.5"
                >
                  {isUr ? 'Kaam Ka Ilaqa (Lahore)' : 'Service Area (Lahore)'}
                </label>
                <select
                  id="modal-worker-area"
                  value={newWorkerArea}
                  onChange={(e) => setNewWorkerArea(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-[#D4AF37]/30 bg-[#131620] text-sm text-white focus:outline-none focus:border-[#D4AF37]"
                >
                  {LAHORE_AREA_OPTIONS.map((areaOpt) => (
                    <option key={areaOpt} value={areaOpt}>
                      {formatAreaOptionLabel(areaOpt, language)}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="modal-worker-phone"
                  className="block text-xs font-semibold text-slate-300 mb-1.5"
                >
                  {isUr ? 'Phone Number (Ikhtiyari)' : 'Phone Number (Optional)'}
                </label>
                <input
                  id="modal-worker-phone"
                  type="tel"
                  value={newWorkerPhone}
                  onChange={(e) => setNewWorkerPhone(e.target.value)}
                  placeholder="03XX-XXXXXXX"
                  className="w-full min-h-[42px] px-3.5 py-2 rounded-xl border border-[#D4AF37]/30 bg-[#131620] text-sm text-white placeholder:text-slate-500 tabular-nums focus:outline-none focus:border-[#D4AF37]"
                />
              </div>

              <div>
                <label
                  htmlFor="modal-worker-uid"
                  className="block text-xs font-semibold text-slate-300 mb-1.5"
                >
                  {isUr ? 'Firebase UID (Ikhtiyari)' : 'Firebase UID (Optional)'}
                </label>
                <input
                  id="modal-worker-uid"
                  type="text"
                  value={newWorkerUid}
                  onChange={(e) => setNewWorkerUid(e.target.value)}
                  placeholder={
                    isUr
                      ? 'Ikhtiyari — khali chor dein agar partner login na kare'
                      : "Optional — leave blank if partner doesn't log in"
                  }
                  className="w-full min-h-[42px] px-3.5 py-2 rounded-xl border border-[#D4AF37]/30 bg-[#131620] text-xs font-mono text-white placeholder:text-slate-500 focus:outline-none focus:border-[#D4AF37]"
                />
              </div>

              {workerError && (
                <p className="text-xs font-medium text-red-200 bg-red-950/60 border border-red-500/40 rounded-lg px-3 py-2">
                  {workerError}
                </p>
              )}

              <div className="pt-2 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setIsAddWorkerOpen(false)}
                  className="min-h-[44px] px-4 py-2 rounded-xl border border-[#D4AF37]/30 text-xs font-semibold text-slate-300 cursor-pointer"
                >
                  {isUr ? 'Band Karein' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  disabled={savingWorker}
                  className="min-h-[44px] px-5 py-2 rounded-xl bg-[#D4AF37] hover:bg-[#E5C76B] text-[#06070A] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  {savingWorker ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Plus className="w-4 h-4" />
                  )}
                  <span>
                    {savingWorker
                      ? isUr
                        ? 'Save ho raha hai...'
                        : 'Saving...'
                      : isUr
                      ? 'Partner Save Karein'
                      : 'Save Partner'}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Booking Detail Inspector Modal */}
      {selectedBooking && (() => {
        const selectedLocalized = getLocalizedBookingLabels(selectedBooking, isUr);
        return (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="inspector-title"
          onClick={() => setSelectedBookingId(null)}
        >
          <div
            className="w-full max-w-2xl max-h-[90vh] overflow-y-auto bg-[#0B0D13] rounded-2xl border border-[#D4AF37]/35 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="sticky top-0 bg-[#131620] border-b border-[#D4AF37]/25 text-white px-6 py-4 flex items-center justify-between gap-4 rounded-t-2xl">
              <div>
                <p className="text-xs font-semibold text-[#E5C76B] tabular-nums">
                  {selectedBooking.referenceCode} · {selectedLocalized.categoryName}
                </p>
                <h2
                  id="inspector-title"
                  className="font-display text-xl font-bold text-white mt-0.5"
                >
                  {selectedLocalized.serviceName}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setSelectedBookingId(null)}
                aria-label={isUr ? 'Booking tafseel band karein' : 'Close booking details'}
                className="min-w-[40px] min-h-[40px] rounded-xl border border-[#D4AF37]/30 hover:bg-white/10 flex items-center justify-center text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 space-y-6">
              {/* Client & Visit Overview */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 bg-[#131620] rounded-xl border border-[#D4AF37]/20 p-4 text-xs">
                <div className="space-y-1.5">
                  <span className="font-semibold text-slate-400">
                    {isUr ? 'Gahak' : 'Customer'}
                  </span>
                  <p className="text-sm font-bold text-white">
                    {selectedBooking.customerName || (isUr ? 'LahoreTask Gahak' : 'LahoreTask Client')}
                  </p>
                  {selectedBooking.customerPhone && (
                    <p className="flex items-center gap-1.5 text-slate-300 tabular-nums">
                      <Phone className="w-3.5 h-3.5 text-[#D4AF37]" />
                      {selectedBooking.customerPhone}
                    </p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <span className="font-semibold text-slate-400">
                    {isUr ? 'Waqt aur Kul Raqam' : 'Schedule & Total'}
                  </span>
                  <p className="text-sm font-bold text-white tabular-nums">
                    {selectedBooking.date} · {selectedBooking.timeSlot}
                  </p>
                  <p className="font-semibold text-[#E5C76B] tabular-nums">
                    {formatPKR(selectedBooking.price, selectedLocalized.priceUnit)} ·{' '}
                    {formatPaymentMethodLabel(selectedBooking.paymentMethod, isUr)} (
                    {formatPaymentStatusLabel(selectedBooking.paymentStatus, isUr)})
                  </p>
                </div>

                <div className="sm:col-span-2 pt-2 border-t border-[#D4AF37]/15 flex flex-wrap items-center gap-2">
                  {(() => {
                    const waCustomer = formatWhatsAppUrl(
                      selectedBooking.customerPhone,
                      buildCustomerWhatsAppMessage(selectedBooking)
                    );
                    const telCustomer = formatTelUrl(selectedBooking.customerPhone);
                    return (
                      <>
                        {waCustomer && (
                          <a
                            href={waCustomer}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="min-h-[38px] px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold inline-flex items-center gap-1.5 transition-colors"
                          >
                            <MessageCircle className="w-3.5 h-3.5" />
                            <span>{isUr ? 'Gahak WhatsApp' : 'WhatsApp Customer'}</span>
                          </a>
                        )}
                        {telCustomer && (
                          <a
                            href={telCustomer}
                            className="min-h-[38px] px-3 py-1.5 rounded-xl border border-[#D4AF37]/35 bg-[#0B0D13] hover:bg-[#1A1F2E] text-[#F4E4B0] text-xs font-bold inline-flex items-center gap-1.5 transition-colors"
                          >
                            <Phone className="w-3.5 h-3.5 text-[#D4AF37]" />
                            <span>{isUr ? 'Gahak Call' : 'Call Customer'}</span>
                          </a>
                        )}
                      </>
                    );
                  })()}
                  <button
                    type="button"
                    disabled={updatingId === selectedBooking.id}
                    onClick={() =>
                      void handleFieldUpdate(selectedBooking.id, {
                        flaggedIssue: !selectedBooking.flaggedIssue,
                      })
                    }
                    className={`min-h-[38px] px-3 py-1.5 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors disabled:opacity-60 ${
                      selectedBooking.flaggedIssue
                        ? 'bg-red-700 border-red-400 text-white'
                        : 'border-amber-500/40 bg-amber-950/35 hover:bg-amber-950/60 text-amber-200'
                    }`}
                  >
                    <Flag className="w-3.5 h-3.5" />
                    <span>
                      {selectedBooking.flaggedIssue
                        ? isUr
                          ? 'Masla Nishan Shuda (Hatayein)'
                          : 'Issue Flagged (Clear)'
                        : isUr
                        ? 'Masla Report Karein'
                        : 'Flag Issue'}
                    </span>
                  </button>
                </div>

                <div className="sm:col-span-2 pt-2 border-t border-[#D4AF37]/15 space-y-2">
                  {renderPaymentVerificationBox(selectedBooking, false)}
                </div>

                <div className="sm:col-span-2 pt-2 border-t border-[#D4AF37]/15 space-y-1">
                  <p className="flex items-start gap-1.5 text-slate-200">
                    <MapPin className="w-3.5 h-3.5 text-[#D4AF37] shrink-0 mt-0.5" />
                    <span>{selectedBooking.address}</span>
                  </p>
                  {selectedBooking.notes && (
                    <p className="text-slate-400 pl-5">
                      {isUr ? 'Tafseel' : 'Notes'}: {selectedBooking.notes}
                    </p>
                  )}
                </div>
              </div>

              {/* Commission & Worker Payout Breakdown */}
              {(() => {
                const { commission, payout } = calcCommission(selectedBooking.price);
                return (
                  <div className="grid grid-cols-3 gap-3 rounded-xl border border-[#D4AF37]/25 bg-[#131620] p-4 text-xs tabular-nums">
                    <div>
                      <span className="block text-slate-400 font-medium">
                        {isUr ? 'Kul Raqam' : 'Booking Total'}
                      </span>
                      <span className="mt-1 block text-base font-bold text-white">
                        {formatPKR(selectedBooking.price, selectedLocalized.priceUnit)}
                      </span>
                    </div>
                    <div>
                      <span className="block text-[#E5C76B] font-medium">
                        Admin (20%)
                      </span>
                      <span className="mt-1 block text-base font-bold text-[#D4AF37]">
                        {formatPKR(commission)}
                      </span>
                    </div>
                    <div>
                      <span className="block text-emerald-300 font-medium">
                        {isUr ? 'Partner (80%)' : 'Partner (80%)'}
                      </span>
                      <span className="mt-1 block text-base font-bold text-emerald-400">
                        {formatPKR(payout)}
                      </span>
                    </div>
                  </div>
                );
              })()}

              {/* Section 1: Live Partner Progress */}
              <section className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-bold text-white flex items-center gap-2">
                    <Truck className="w-4 h-4 text-[#D4AF37]" />
                    <span>{isUr ? 'Partner Ki Live Raftaar' : 'Live Partner Progress'}</span>
                  </h3>
                  <span className="text-xs text-slate-400 tabular-nums inline-flex flex-wrap items-center gap-1.5">
                    <span>
                      {selectedBooking.assignedWorker
                        ? isUr
                          ? `Partner: ${selectedBooking.assignedWorker}`
                          : `Partner: ${selectedBooking.assignedWorker}`
                        : selectedBooking.status === 'Upcoming'
                        ? isUr
                          ? 'Partner Darkar (15 min tasdeeq)'
                          : 'Needs Partner · Pending Confirmation (15 min SLA)'
                        : isUr
                        ? 'Muqarrar nahi'
                        : 'Unassigned'}
                    </span>
                    {selectedBooking.assignedWorker &&
                      isWorkerNameVerified(
                        selectedBooking.assignedWorker,
                        selectedBooking.assignedWorkerVerified
                      ) && <VerifiedBadge language={language} />}
                    <span>
                      · {isUr ? 'Update' : 'Updated'}{' '}
                      {formatDateTime(selectedBooking.workerUpdatedAt, isUr)}
                    </span>
                  </span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {PROGRESS_STAGES.map((stage, idx) => {
                    const currentIdx = PROGRESS_STAGES.indexOf(
                      selectedBooking.workerProgress || 'Pending'
                    );
                    const reached = idx <= currentIdx;
                    const isCurrent = idx === currentIdx;

                    return (
                      <button
                        key={stage}
                        type="button"
                        disabled={updatingId === selectedBooking.id}
                        onClick={() =>
                          void handleFieldUpdate(selectedBooking.id, {
                            workerProgress: stage,
                          })
                        }
                        className={`min-h-[44px] px-3 py-2 rounded-xl border text-xs font-semibold text-left transition-colors cursor-pointer ${
                          isCurrent
                            ? stage === 'Job Completed'
                              ? 'bg-emerald-700 border-emerald-500 text-white'
                              : 'bg-[#D4AF37] border-[#D4AF37] text-[#06070A]'
                            : reached
                            ? 'bg-[#D4AF37]/15 border-[#D4AF37]/50 text-[#F4E4B0]'
                            : 'bg-[#131620] border-[#D4AF37]/20 text-slate-400 hover:border-[#D4AF37]'
                        }`}
                      >
                        <span className="block text-[10px] opacity-75 tabular-nums">
                          {isUr ? `Marhala ${idx + 1}` : `Step ${idx + 1}`}
                        </span>
                        <span className="block mt-0.5">{formatProgressLabel(stage, isUr)}</span>
                      </button>
                    );
                  })}
                </div>
              </section>

              {/* Section 2: Customer Feedback & Rating */}
              <section className="space-y-3 pt-4 border-t border-[#D4AF37]/15">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-bold text-white flex items-center gap-2">
                    <MessageSquare className="w-4 h-4 text-[#D4AF37]" />
                    <span>{isUr ? 'Gahak Ki Raaye aur Rating' : 'Customer Feedback & Rating'}</span>
                  </h3>
                  {selectedBooking.feedbackSubmittedAt && (
                    <span className="text-xs text-slate-400 tabular-nums">
                      {isUr ? 'Jama' : 'Submitted'}{' '}
                      {formatDateTime(selectedBooking.feedbackSubmittedAt, isUr)}
                    </span>
                  )}
                </div>

                {typeof selectedBooking.customerRating === 'number' ? (
                  <div className="rounded-xl bg-[#131620] border border-[#D4AF37]/30 p-4 space-y-2">
                    <div className="flex items-center gap-2">
                      <div className="flex items-center gap-0.5">
                        {[1, 2, 3, 4, 5].map((star) => (
                          <Star
                            key={star}
                            className={`w-4 h-4 ${
                              star <= (selectedBooking.customerRating || 0)
                                ? 'fill-[#D4AF37] text-[#D4AF37]'
                                : 'text-slate-600'
                            }`}
                          />
                        ))}
                      </div>
                      <span className="text-sm font-bold text-white tabular-nums">
                        {selectedBooking.customerRating} / 5
                      </span>
                    </div>

                    {selectedBooking.customerReview ? (
                      <p className="text-sm text-slate-200 leading-relaxed">
                        &ldquo;{selectedBooking.customerReview}&rdquo;
                      </p>
                    ) : (
                      <p className="text-xs text-slate-400">
                        {isUr
                          ? 'Gahak ne sirf stars diye, koi tabsara nahi likha.'
                          : 'Customer left a star rating without written comments.'}
                      </p>
                    )}
                  </div>
                ) : (
                  <div className="rounded-xl bg-[#131620] border border-[#D4AF37]/20 p-4 text-xs text-slate-400">
                    {selectedBooking.status === 'Completed'
                      ? isUr
                        ? 'Yeh kaam mukammal ho chuka hai. Gahak ki rating aur raaye ka intizar hai.'
                        : 'This job is marked Completed. Waiting for customer star rating and review.'
                      : isUr
                      ? 'Kaam mukammal hone ke baad gahak apni raaye de sakenge.'
                      : 'Customer feedback will be unlocked once the job is marked Completed.'}
                  </div>
                )}
              </section>

              {/* Section 3: Assign Worker & Update Statuses */}
              <section className="pt-4 border-t border-[#D4AF37]/15 grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                    {isUr ? 'Muqarrar Partner' : 'Assigned Partner'}
                  </label>
                  {renderWorkerAssignControl(selectedBooking, false)}
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                    {isUr ? 'Booking Halat' : 'Booking Status'}
                  </label>
                  <select
                    value={selectedBooking.status}
                    disabled={updatingId === selectedBooking.id}
                    onChange={(e) =>
                      void handleFieldUpdate(selectedBooking.id, {
                        status: e.target.value as BookingStatus,
                      })
                    }
                    className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-[#D4AF37]/30 bg-[#131620] text-xs font-semibold text-white"
                  >
                    <option value="Upcoming">{formatBookingStatusLabel('Upcoming', isUr)}</option>
                    <option value="Completed">{formatBookingStatusLabel('Completed', isUr)}</option>
                    <option value="Cancelled">{formatBookingStatusLabel('Cancelled', isUr)}</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                    {isUr ? 'Adayegi Ki Halat' : 'Payment Status'}
                  </label>
                  <select
                    value={selectedBooking.paymentStatus}
                    disabled={updatingId === selectedBooking.id}
                    onChange={(e) =>
                      void handleFieldUpdate(selectedBooking.id, {
                        paymentStatus: e.target.value as PaymentStatus,
                      })
                    }
                    className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-[#D4AF37]/30 bg-[#131620] text-xs font-semibold text-white"
                  >
                    <option value="Awaiting Wallet PIN">
                      {formatPaymentStatusLabel('Awaiting Wallet PIN', isUr)}
                    </option>
                    {selectedBooking.paymentStatus === 'Cash on Arrival' && (
                      <option value="Cash on Arrival">
                        {formatPaymentStatusLabel('Cash on Arrival', isUr)}
                      </option>
                    )}
                    <option value="Pending">{formatPaymentStatusLabel('Pending', isUr)}</option>
                    <option value="Paid">{formatPaymentStatusLabel('Paid', isUr)}</option>
                  </select>
                </div>
              </section>

              {/* Section 4: Admin Notes */}
              <section className="pt-4 border-t border-[#D4AF37]/15 space-y-2">
                {(() => {
                  const modalNoteValue =
                    bookingNoteDrafts[selectedBooking.id] !== undefined
                      ? bookingNoteDrafts[selectedBooking.id]
                      : selectedBooking.adminNotes || '';
                  const isModalNoteDirty =
                    modalNoteValue.trim() !== (selectedBooking.adminNotes || '').trim();
                  return (
                    <div className="rounded-xl bg-[#131620] border border-[#D4AF37]/25 p-4 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <label
                          htmlFor={`booking-notes-modal-${selectedBooking.id}`}
                          className="text-xs font-bold text-[#E5C76B]"
                        >
                          {isUr ? 'Admin Notes aur Masla Record' : 'Admin Notes & Issue Log'}
                        </label>
                        {savedBookingNoteId === selectedBooking.id && (
                          <span className="text-xs font-semibold text-emerald-400 inline-flex items-center gap-1">
                            <Check className="w-3.5 h-3.5" />
                            {isUr ? 'Note Save Ho Gaya' : 'Saved'}
                          </span>
                        )}
                      </div>
                      <textarea
                        id={`booking-notes-modal-${selectedBooking.id}`}
                        rows={3}
                        maxLength={500}
                        value={modalNoteValue}
                        onChange={(e) =>
                          setBookingNoteDrafts((prev) => ({
                            ...prev,
                            [selectedBooking.id]: e.target.value,
                          }))
                        }
                        placeholder={
                          isUr
                            ? 'Adayegi ka note, partner raabta, ya gahak ka masla likhein...'
                            : 'Enter payment note, partner coordination note, or customer issue...'
                        }
                        className="w-full px-3 py-2 rounded-lg border border-[#D4AF37]/25 bg-[#06070A] text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-[#D4AF37]"
                      />
                      <div className="flex justify-end">
                        <button
                          type="button"
                          disabled={
                            savingBookingNoteId === selectedBooking.id || !isModalNoteDirty
                          }
                          onClick={() => void handleSaveBookingNote(selectedBooking)}
                          className="min-h-[38px] px-4 py-1.5 rounded-lg bg-[#D4AF37] hover:bg-[#E5C76B] disabled:bg-slate-800 disabled:text-slate-500 text-[#06070A] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                        >
                          {savingBookingNoteId === selectedBooking.id ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Save className="w-3.5 h-3.5" />
                          )}
                          <span>{isUr ? 'Note Save Karein' : 'Save Note'}</span>
                        </button>
                      </div>
                    </div>
                  );
                })()}
              </section>

              <div className="pt-4 border-t border-[#D4AF37]/15 flex justify-end">
                <button
                  type="button"
                  disabled={deletingBookingId === selectedBooking.id}
                  onClick={() => setBookingPendingDelete(selectedBooking)}
                  className="min-h-[40px] px-4 py-2 rounded-xl border border-red-500/40 bg-red-950/40 hover:bg-red-950/70 text-xs font-bold text-red-200 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  {deletingBookingId === selectedBooking.id ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Trash2 className="w-3.5 h-3.5 text-red-400" />
                  )}
                  <span>{isUr ? 'Booking Delete Karein' : 'Delete Booking'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
        );
      })()}

      {/* Full-Screen CNIC & Selfie Viewer with Zoom, Rotate, Approve & Reject */}
      {cnicPreview && (
        <div
          className="fixed inset-0 z-[70] bg-black/95 flex flex-col"
          role="dialog"
          aria-modal="true"
          aria-labelledby="cnic-preview-title"
          onClick={() => setCnicPreview(null)}
        >
          {/* Top Viewer Bar */}
          <div
            className="bg-[#0B0D13] border-b border-[#D4AF37]/30 px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="min-w-0">
              <p className="text-[11px] font-bold uppercase tracking-wider text-[#D4AF37]">
                {isUr
                  ? 'CNIC aur Selfie Tasdeeq'
                  : 'Full-Screen CNIC & Selfie Verification'}
              </p>
              <div className="flex flex-wrap items-center gap-2 mt-0.5">
                <h2
                  id="cnic-preview-title"
                  className="font-display text-lg sm:text-xl font-bold text-white truncate"
                >
                  {cnicPreview.worker.name}
                </h2>
                <span
                  className={`px-2 py-0.5 rounded-md text-[11px] font-bold border ${
                    resolveWorkerStatus(cnicPreview.worker) === 'Verified & Active'
                      ? 'bg-emerald-950/70 border-emerald-500/45 text-emerald-300'
                      : resolveWorkerStatus(cnicPreview.worker) === 'Rejected / Blocked'
                      ? 'bg-red-950/70 border-red-500/45 text-red-300'
                      : 'bg-amber-950/60 border-amber-500/45 text-amber-300'
                  }`}
                >
                  {formatWorkerStatusLabel(resolveWorkerStatus(cnicPreview.worker), isUr)}
                </span>
                {cnicPreview.worker.selfieSource === 'gallery' &&
                  resolveWorkerStatus(cnicPreview.worker) === 'Pending Verification' && (
                    <span className="px-2 py-0.5 rounded-full text-[11px] font-bold border bg-amber-950/60 border-amber-500/50 text-amber-300">
                      {isUr
                        ? 'Photo Verification Pending (Gallery Selfie)'
                        : 'Photo Verification Pending'}
                    </span>
                  )}
              </div>
            </div>

            {/* Document Switcher Tabs */}
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  {
                    id: 'front',
                    label: isUr ? 'CNIC Samne' : 'CNIC Front',
                    url: cnicPreview.worker.cnicFrontUrl,
                  },
                  {
                    id: 'back',
                    label: isUr ? 'CNIC Peechay' : 'CNIC Back',
                    url: cnicPreview.worker.cnicBackUrl,
                  },
                  {
                    id: 'selfie',
                    label:
                      cnicPreview.worker.selfieSource === 'gallery'
                        ? isUr
                          ? 'Selfie (Gallery)'
                          : 'Selfie (Gallery)'
                        : isUr
                        ? 'Selfie Tasveer'
                        : 'Selfie Photo',
                    url: cnicPreview.worker.selfieUrl,
                  },
                ] as const
              ).map((docTab) => (
                <button
                  key={docTab.id}
                  type="button"
                  onClick={() => {
                    setViewerZoom(1);
                    setViewerRotate(0);
                    setCnicPreview({ ...cnicPreview, activeDoc: docTab.id });
                  }}
                  className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-bold border cursor-pointer transition-colors ${
                    cnicPreview.activeDoc === docTab.id
                      ? 'bg-[#D4AF37] border-[#D4AF37] text-[#06070A]'
                      : 'bg-[#131620] border-[#D4AF37]/30 text-slate-200 hover:border-[#D4AF37]'
                  } ${!docTab.url ? 'opacity-50' : ''}`}
                >
                  {docTab.label}
                </button>
              ))}
              <button
                type="button"
                onClick={() => setCnicPreview(null)}
                aria-label={isUr ? 'CNIC tasveer band karein' : 'Close CNIC viewer'}
                className="min-w-[38px] min-h-[38px] rounded-xl border border-[#D4AF37]/35 bg-[#131620] hover:bg-white/10 flex items-center justify-center text-white cursor-pointer ml-1"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Interactive Zoom / Rotate Image Stage */}
          <div
            className="flex-1 overflow-auto flex items-center justify-center p-4 sm:p-8"
            onClick={(e) => e.stopPropagation()}
          >
            {(() => {
              const currentUrl =
                cnicPreview.activeDoc === 'front'
                  ? cnicPreview.worker.cnicFrontUrl
                  : cnicPreview.activeDoc === 'back'
                  ? cnicPreview.worker.cnicBackUrl
                  : cnicPreview.worker.selfieUrl;
              const currentLabel =
                cnicPreview.activeDoc === 'front'
                  ? isUr
                    ? 'CNIC samne ki tasveer'
                    : 'CNIC Front'
                  : cnicPreview.activeDoc === 'back'
                  ? isUr
                    ? 'CNIC peechay ki tasveer'
                    : 'CNIC Back'
                  : isUr
                  ? 'Selfie tasveer'
                  : 'Selfie Photo';

              if (!currentUrl) {
                return (
                  <div className="rounded-2xl border border-[#D4AF37]/25 bg-[#0B0D13] px-8 py-12 text-center">
                    <p className="text-sm font-semibold text-slate-300">
                      {isUr
                        ? `${currentLabel} abhi upload nahi hui.`
                        : `${currentLabel} not uploaded yet.`}
                    </p>
                  </div>
                );
              }

              return (
                <img
                  src={currentUrl}
                  alt={`${cnicPreview.worker.name} ${currentLabel}`}
                  style={{
                    transform: `scale(${viewerZoom}) rotate(${viewerRotate}deg)`,
                  }}
                  className="max-h-[65vh] max-w-full object-contain rounded-xl border border-[#D4AF37]/35 bg-black shadow-2xl transition-transform duration-150 select-none"
                />
              );
            })()}
          </div>

          {/* Bottom Toolbar: Zoom In, Zoom Out, Rotate + Approve / Reject */}
          <div
            className="bg-[#0B0D13] border-t border-[#D4AF37]/30 px-4 sm:px-6 py-3.5 flex flex-col lg:flex-row items-center justify-between gap-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => setViewerZoom((z) => Math.max(0.5, Number((z - 0.25).toFixed(2))))}
                className="min-h-[40px] px-3 py-1.5 rounded-xl border border-[#D4AF37]/35 bg-[#131620] hover:bg-[#1A1F2E] text-xs font-bold text-white inline-flex items-center gap-1.5 cursor-pointer"
              >
                <ZoomOut className="w-4 h-4 text-[#D4AF37]" />
                <span>{isUr ? 'Chhota Karein' : 'Zoom Out'}</span>
              </button>
              <span className="px-2.5 py-1 rounded-lg bg-[#131620] border border-[#D4AF37]/20 text-xs font-bold text-[#E5C76B] tabular-nums">
                {Math.round(viewerZoom * 100)}%
              </span>
              <button
                type="button"
                onClick={() => setViewerZoom((z) => Math.min(3, Number((z + 0.25).toFixed(2))))}
                className="min-h-[40px] px-3 py-1.5 rounded-xl border border-[#D4AF37]/35 bg-[#131620] hover:bg-[#1A1F2E] text-xs font-bold text-white inline-flex items-center gap-1.5 cursor-pointer"
              >
                <ZoomIn className="w-4 h-4 text-[#D4AF37]" />
                <span>{isUr ? 'Bara Karein' : 'Zoom In'}</span>
              </button>
              <button
                type="button"
                onClick={() => setViewerRotate((r) => (r + 90) % 360)}
                className="min-h-[40px] px-3 py-1.5 rounded-xl border border-[#D4AF37]/35 bg-[#131620] hover:bg-[#1A1F2E] text-xs font-bold text-white inline-flex items-center gap-1.5 cursor-pointer"
              >
                <RotateCw className="w-4 h-4 text-[#D4AF37]" />
                <span>{isUr ? '90° Ghumayein' : 'Rotate 90°'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setViewerZoom(1);
                  setViewerRotate(0);
                }}
                className="min-h-[40px] px-3 py-1.5 rounded-xl border border-white/15 bg-[#131620] hover:bg-white/10 text-xs font-semibold text-slate-300 cursor-pointer"
              >
                {isUr ? 'Asal Haalat' : 'Reset'}
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-center gap-2.5 w-full lg:w-auto">
              <button
                type="button"
                disabled={togglingWorkerUid === cnicPreview.worker.uid}
                onClick={() =>
                  openWorkerStatusConfirm(cnicPreview.worker, 'Rejected / Blocked', true)
                }
                className="flex-1 sm:flex-none min-h-[42px] px-4 py-2 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                <XCircle className="w-4 h-4" />
                <span>
                  {isUr ? 'Radd Karein ya Dobara Mangwayein' : 'Reject or Request Re-upload'}
                </span>
              </button>
              <button
                type="button"
                disabled={togglingWorkerUid === cnicPreview.worker.uid}
                onClick={() =>
                  openWorkerStatusConfirm(cnicPreview.worker, 'Verified & Active', true)
                }
                className="flex-1 sm:flex-none min-h-[42px] px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>{isUr ? 'Tasdeeq Manzoor Karein' : 'Approve Verification'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Worker Verification 3-State Confirmation Modal */}
      {workerStatusConfirm && (
        <div
          id="worker-status-confirm-modal"
          className="fixed inset-0 z-[80] bg-black/85 backdrop-blur-sm flex items-center justify-center p-4"
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="worker-status-confirm-title"
          onClick={() => {
            if (!togglingWorkerUid) setWorkerStatusConfirm(null);
          }}
        >
          <div
            className="w-full max-w-md bg-[#0B0D13] rounded-2xl border border-[#D4AF37]/45 shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bg-[#131620] border-b border-[#D4AF37]/25 px-6 py-4 flex items-center justify-between gap-4">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-[#D4AF37]">
                  {isUr ? 'Partner Tasdeeq Halat' : 'Partner Verification Status'}
                </p>
                <h2
                  id="worker-status-confirm-title"
                  className="font-display text-lg font-bold text-white mt-0.5"
                >
                  {isUr
                    ? `Halat "${formatWorkerStatusLabel(workerStatusConfirm.nextStatus, isUr)}" par tabdeel karein?`
                    : `Change Status to ${workerStatusConfirm.nextStatus}?`}
                </h2>
              </div>
              <button
                type="button"
                disabled={Boolean(togglingWorkerUid)}
                onClick={() => setWorkerStatusConfirm(null)}
                aria-label={isUr ? 'Tasdeeq band karein' : 'Close status confirmation'}
                className="min-w-[36px] min-h-[36px] rounded-xl border border-[#D4AF37]/30 hover:bg-white/10 flex items-center justify-center text-white cursor-pointer disabled:opacity-50"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 space-y-4">
              <p className="text-sm text-slate-200 leading-relaxed">
                {isUr ? (
                  <>
                    Kya aap{' '}
                    <span className="font-bold text-white">
                      {workerStatusConfirm.worker.name}
                    </span>{' '}
                    ki halat{' '}
                    <span
                      className={`font-bold ${
                        workerStatusConfirm.nextStatus === 'Verified & Active'
                          ? 'text-emerald-400'
                          : workerStatusConfirm.nextStatus === 'Rejected / Blocked'
                          ? 'text-red-400'
                          : 'text-amber-300'
                      }`}
                    >
                      {formatWorkerStatusLabel(workerStatusConfirm.nextStatus, isUr)}
                    </span>{' '}
                    par set karna chahte hain?
                  </>
                ) : (
                  <>
                    Confirm setting{' '}
                    <span className="font-bold text-white">
                      {workerStatusConfirm.worker.name}
                    </span>{' '}
                    to{' '}
                    <span
                      className={`font-bold ${
                        workerStatusConfirm.nextStatus === 'Verified & Active'
                          ? 'text-emerald-400'
                          : workerStatusConfirm.nextStatus === 'Rejected / Blocked'
                          ? 'text-red-400'
                          : 'text-amber-300'
                      }`}
                    >
                      {workerStatusConfirm.nextStatus}
                    </span>
                    ?
                  </>
                )}
              </p>

              {workerStatusConfirm.nextStatus === 'Verified & Active' ? (
                <p className="text-xs text-emerald-300 bg-emerald-950/40 border border-emerald-500/30 rounded-xl px-3.5 py-2.5 leading-relaxed">
                  {isUr
                    ? 'Yeh partner gahak bookings aur khudkar taqseem ke liye chalu ho jayega.'
                    : 'This partner will become active for customer bookings and auto-assignment.'}
                </p>
              ) : (
                <div className="space-y-3">
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setWorkerStatusConfirm((prev) =>
                          prev
                            ? { ...prev, nextStatus: 'Rejected / Blocked' }
                            : prev
                        )
                      }
                      className={`min-h-[36px] px-2.5 py-1.5 rounded-lg text-[11px] font-bold border cursor-pointer transition-colors ${
                        workerStatusConfirm.nextStatus === 'Rejected / Blocked'
                          ? 'bg-red-700 border-red-400 text-white'
                          : 'bg-[#131620] border-red-500/35 text-red-200 hover:bg-red-950/40'
                      }`}
                    >
                      {formatWorkerStatusLabel('Rejected / Blocked', isUr)}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setWorkerStatusConfirm((prev) =>
                          prev
                            ? { ...prev, nextStatus: 'Pending Verification' }
                            : prev
                        )
                      }
                      className={`min-h-[36px] px-2.5 py-1.5 rounded-lg text-[11px] font-bold border cursor-pointer transition-colors ${
                        workerStatusConfirm.nextStatus === 'Pending Verification'
                          ? 'bg-amber-600 border-amber-400 text-white'
                          : 'bg-[#131620] border-amber-500/35 text-amber-200 hover:bg-amber-950/40'
                      }`}
                    >
                      {formatWorkerStatusLabel('Pending Verification', isUr)}
                    </button>
                  </div>

                  {workerStatusConfirm.nextStatus === 'Pending Verification' && (
                    <p className="text-xs text-amber-200 bg-amber-950/35 border border-amber-500/35 rounded-xl px-3.5 py-2 leading-relaxed">
                      {isUr
                        ? 'Jab tak dobara tasdeeq na ho, partner chalu fehrist se hata diya jayega.'
                        : 'Partner will be removed from the active roster until verified again.'}
                    </p>
                  )}

                  <div className="space-y-2">
                    <label
                      htmlFor="worker-reject-reason-input"
                      className="block text-xs font-bold text-red-300"
                    >
                      {isUr
                        ? 'Radd ya Dobara Upload Ki Wajah (Partner ko nazar aayegi)'
                        : 'Rejection or Re-upload Reason (Visible to Partner)'}
                    </label>
                    <textarea
                      id="worker-reject-reason-input"
                      rows={3}
                      maxLength={300}
                      value={rejectReasonDraft}
                      onChange={(e) => setRejectReasonDraft(e.target.value)}
                      placeholder={
                        isUr
                          ? 'Wajah likhein (maslan, CNIC samne ki tasveer dhundli hai)'
                          : 'Enter reason (e.g., CNIC Front photo is blurry, please upload a clear photo)'
                      }
                      className="w-full px-3 py-2 rounded-xl border border-red-500/40 bg-[#131620] text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-red-400"
                    />
                    <div className="flex flex-wrap gap-1.5">
                      {(isUr ? REJECT_REASON_PRESETS_UR : REJECT_REASON_PRESETS_EN).map(
                        (preset) => (
                          <button
                            key={preset}
                            type="button"
                            onClick={() => setRejectReasonDraft(preset)}
                            className="px-2.5 py-1 rounded-lg border border-red-500/30 bg-red-950/30 hover:bg-red-950/60 text-[11px] text-red-200 text-left cursor-pointer"
                          >
                            {preset}
                          </button>
                        )
                      )}
                    </div>
                  </div>
                </div>
              )}

              {workerError && (
                <p
                  role="alert"
                  className="text-xs font-medium text-red-100 bg-red-950/75 border border-red-500/55 rounded-xl px-3.5 py-2.5 break-words"
                >
                  {workerError}
                </p>
              )}

              <div className="pt-2 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  disabled={Boolean(togglingWorkerUid)}
                  onClick={() => setWorkerStatusConfirm(null)}
                  className="min-h-[42px] px-4 py-2 rounded-xl border border-[#D4AF37]/35 bg-[#131620] hover:bg-[#1A1F2E] text-xs font-semibold text-slate-200 cursor-pointer disabled:opacity-50"
                >
                  {isUr ? 'Band Karein' : 'Cancel'}
                </button>
                <button
                  type="button"
                  disabled={Boolean(togglingWorkerUid)}
                  onClick={() => void handleConfirmWorkerStatusChange()}
                  className={`min-h-[42px] px-5 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60 ${
                    workerStatusConfirm.nextStatus === 'Verified & Active'
                      ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                      : workerStatusConfirm.nextStatus === 'Rejected / Blocked'
                      ? 'bg-red-600 hover:bg-red-500 text-white'
                      : 'bg-[#D4AF37] hover:bg-[#E5C76B] text-[#06070A]'
                  }`}
                >
                  {togglingWorkerUid ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <CheckCircle2 className="w-4 h-4" />
                  )}
                  <span>
                    {togglingWorkerUid
                      ? isUr
                        ? 'Save ho raha hai...'
                        : 'Saving...'
                      : isUr
                      ? 'Haan Confirm Karein'
                      : 'Yes, Confirm'}
                  </span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Confirm Single Booking Delete Modal */}
      {bookingPendingDelete && (() => {
        const pendingLocalized = getLocalizedBookingLabels(bookingPendingDelete, isUr);
        return (
        <div
          id="delete-booking-confirm-modal"
          className="fixed inset-0 z-[60] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="delete-single-booking-title"
          onClick={() => {
            if (!deletingBookingId) setBookingPendingDelete(null);
          }}
        >
          <div
            className="w-full max-w-md bg-[#0B0D13] rounded-2xl border border-[#D4AF37]/45 shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bg-[#131620] border-b border-[#D4AF37]/25 px-6 py-4 flex items-center justify-between gap-4">
              <div className="flex items-center gap-2.5">
                <span className="w-8 h-8 rounded-lg bg-[#D4AF37]/15 border border-[#D4AF37]/40 flex items-center justify-center text-[#D4AF37]">
                  <Trash2 className="w-4 h-4" />
                </span>
                <div>
                  <h2
                    id="delete-single-booking-title"
                    className="font-display text-base font-bold text-white"
                  >
                    {isUr
                      ? `Booking ${bookingPendingDelete.referenceCode} Delete Karein?`
                      : `Delete Booking ${bookingPendingDelete.referenceCode}?`}
                  </h2>
                  <p className="text-[11px] text-[#E5C76B]">
                    {pendingLocalized.serviceName}
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={Boolean(deletingBookingId)}
                onClick={() => setBookingPendingDelete(null)}
                aria-label={isUr ? 'Delete tasdeeq band karein' : 'Close delete confirmation'}
                className="min-w-[36px] min-h-[36px] rounded-xl border border-[#D4AF37]/30 hover:bg-white/10 flex items-center justify-center text-white cursor-pointer disabled:opacity-50"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 space-y-4">
              <p className="text-sm text-slate-200 leading-relaxed">
                {isUr
                  ? 'Kya aap waqai yeh booking delete karna chahte hain?'
                  : 'Are you sure you want to delete this booking?'}
              </p>

              <div className="rounded-xl bg-[#131620] border border-[#D4AF37]/25 px-4 py-3 text-xs space-y-1">
                <div className="flex items-center justify-between text-slate-400">
                  <span>{isUr ? 'Hawala Code' : 'Reference Code'}</span>
                  <span className="font-mono font-bold text-[#E5C76B]">
                    {bookingPendingDelete.referenceCode}
                  </span>
                </div>
                <div className="flex items-center justify-between text-slate-400">
                  <span>{isUr ? 'Gahak' : 'Customer'}</span>
                  <span className="font-semibold text-white">
                    {bookingPendingDelete.customerName ||
                      (isUr ? 'LahoreTask Gahak' : 'LahoreTask Client')}
                  </span>
                </div>
              </div>

              <div className="pt-2 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  disabled={Boolean(deletingBookingId)}
                  onClick={() => setBookingPendingDelete(null)}
                  className="min-h-[42px] px-4 py-2 rounded-xl border border-[#D4AF37]/35 bg-[#131620] hover:bg-[#1A1F2E] text-xs font-semibold text-slate-200 cursor-pointer disabled:opacity-50"
                >
                  {isUr ? 'Band Karein' : 'Cancel'}
                </button>
                <button
                  type="button"
                  disabled={Boolean(deletingBookingId)}
                  onClick={() => void handleConfirmDeleteSingleBooking()}
                  className="min-h-[42px] px-5 py-2 rounded-xl bg-[#D4AF37] hover:bg-[#E5C76B] text-[#06070A] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  {deletingBookingId ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Trash2 className="w-4 h-4" />
                  )}
                  <span>
                    {deletingBookingId
                      ? isUr
                        ? 'Delete ho raha hai...'
                        : 'Deleting...'
                      : isUr
                      ? 'Haan, Delete Karein'
                      : 'Yes, Delete'}
                  </span>
                </button>
              </div>
            </div>
          </div>
        </div>
        );
      })()}

      {/* Confirm Clear All Demo Data Modal */}
      {isClearConfirmOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="clear-demo-data-title"
          onClick={() => {
            if (!isClearingAll) setIsClearConfirmOpen(false);
          }}
        >
          <div
            className="w-full max-w-md bg-[#0B0D13] rounded-2xl border border-red-500/40 shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bg-[#131620] border-b border-[#D4AF37]/25 px-6 py-4 flex items-center justify-between gap-4">
              <h2
                id="clear-demo-data-title"
                className="font-display text-lg font-bold text-white"
              >
                {isUr ? 'Tamam Misali Data Delete Karein?' : 'Delete All Demo & Test Data?'}
              </h2>
              <button
                type="button"
                disabled={isClearingAll}
                onClick={() => setIsClearConfirmOpen(false)}
                aria-label={isUr ? 'Tasdeeq band karein' : 'Close confirmation dialog'}
                className="min-w-[36px] min-h-[36px] rounded-xl border border-[#D4AF37]/30 hover:bg-white/10 flex items-center justify-center text-white cursor-pointer disabled:opacity-50"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 space-y-4">
              <p className="text-sm text-slate-200 leading-relaxed">
                {isUr ? (
                  <>
                    Is se tamaam <span className="font-bold text-white">{bookings.length}</span>{' '}
                    bookings, <span className="font-bold text-white">{uniqueWorkers.length}</span>{' '}
                    partner, aur adayegi records hamesha ke liye delete ho jayenge.
                  </>
                ) : (
                  <>
                    This will permanently delete all{' '}
                    <span className="font-bold text-white">{bookings.length}</span> bookings,{' '}
                    <span className="font-bold text-white">{uniqueWorkers.length}</span> partners, and
                    all payment records from Firestore.
                  </>
                )}
              </p>
              <p className="text-xs text-emerald-300 bg-emerald-950/40 border border-emerald-500/30 rounded-xl px-3.5 py-2.5 leading-relaxed">
                {isUr
                  ? `Delete ke baad Admin Panel mein Kul Bookings: 0, Partner: 0, aur Aamadani: Rs. 0 nazar aayegi. Aap ka Admin account (${adminUser.email || 'lahoretask@gmail.com'}) delete nahi hoga.`
                  : `After deleting, Admin Panel will show Total Bookings: 0, Partners: 0, and Earnings: Rs. 0. Your Admin account (${adminUser.email || 'lahoretask@gmail.com'}) will NOT be deleted.`}
              </p>

              <div className="pt-2 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  disabled={isClearingAll}
                  onClick={() => setIsClearConfirmOpen(false)}
                  className="min-h-[42px] px-4 py-2 rounded-xl border border-[#D4AF37]/30 text-xs font-semibold text-slate-300 cursor-pointer disabled:opacity-50"
                >
                  {isUr ? 'Band Karein' : 'Cancel'}
                </button>
                <button
                  type="button"
                  disabled={isClearingAll}
                  onClick={() => void handleConfirmClearAllDemoData()}
                  className="min-h-[42px] px-5 py-2 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  {isClearingAll ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Trash2 className="w-4 h-4" />
                  )}
                  <span>
                    {isClearingAll
                      ? isUr
                        ? 'Delete ho raha hai...'
                        : 'Deleting...'
                      : isUr
                      ? 'Haan, Tamam Data Delete Karein'
                      : 'Yes, Delete All Data'}
                  </span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Admin Settings & Notification Sound Modal */}
      {isSettingsOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="admin-settings-title"
          onClick={() => setIsSettingsOpen(false)}
        >
          <div
            className="w-full max-w-lg bg-[#0B0D13] rounded-2xl border border-[#D4AF37]/40 shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bg-[#131620] border-b border-[#D4AF37]/25 px-6 py-4 flex items-center justify-between gap-4">
              <div className="flex items-center gap-2.5">
                <Settings className="w-5 h-5 text-[#D4AF37]" />
                <h2 id="admin-settings-title" className="font-display text-lg font-bold text-white">
                  {isUr ? 'Admin Awaz aur Push Settings' : 'Admin Sound & Push Settings'}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setIsSettingsOpen(false)}
                aria-label={isUr ? 'Admin settings band karein' : 'Close Admin Settings'}
                className="min-w-[36px] min-h-[36px] rounded-xl border border-[#D4AF37]/30 hover:bg-white/10 flex items-center justify-center text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 space-y-4 max-h-[82vh] overflow-y-auto">
              {/* Enable Background Notifications ON/OFF Toggle */}
              <div className="p-4 rounded-xl bg-[#131620] border border-[#D4AF37]/35 flex items-center justify-between gap-4">
                <div>
                  <p className="text-sm font-bold text-white">
                    {isUr
                      ? 'Background Itilaat Chalu Karein'
                      : 'Enable Background Notifications'}
                  </p>
                  <p className="text-xs text-slate-400 mt-0.5">
                    {isUr
                      ? 'Admin Panel se bahar, browser band hone, ya phone lock hone par bhi kaam karta hai. Notification dabanay par seedha Order khulta hai.'
                      : 'Works even outside Admin Panel, when browser is minimized, or phone is locked. Tapping notification opens that Order directly.'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void handleBackgroundNotificationsSwitch()}
                  className={`min-h-[42px] px-4 py-2 rounded-xl text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer shrink-0 transition-colors ${
                    bgNotificationsEnabled
                      ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                      : 'bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-600'
                  }`}
                >
                  <BellRing className="w-4 h-4" />
                  <span>
                    {bgNotificationsEnabled
                      ? isUr
                        ? 'CHALU'
                        : 'ON'
                      : isUr
                      ? 'BAND'
                      : 'OFF'}
                  </span>
                </button>
              </div>

              {/* Install PWA App Card */}
              <div className="p-4 rounded-xl bg-[#131620] border border-[#D4AF37]/25 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-bold text-white">
                    {isUr
                      ? 'LahoreTask Admin App Install Karein (PWA)'
                      : 'Install LahoreTask Admin App (PWA)'}
                  </p>
                  <p className="text-xs text-slate-400 mt-0.5">
                    {isUr
                      ? 'Android Chrome Home Screen par shamil karein taake WhatsApp jaisi app ki tarah khule.'
                      : 'Add to Android Chrome Home Screen so it launches like a native WhatsApp-style app.'}
                  </p>
                </div>
                {isPwaInstalled ? (
                  <span className="shrink-0 px-3 py-2 rounded-xl bg-emerald-950 text-emerald-300 border border-emerald-500/40 text-xs font-bold inline-flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4" />
                    <span>{isUr ? 'Install Ho Chuki' : 'Installed'}</span>
                  </span>
                ) : (
                  <PWAInstallButton variant="settings" language={language} />
                )}
              </div>

              {/* Sound Alarm Toggle */}
              <div className="p-4 rounded-xl bg-[#131620] border border-[#D4AF37]/25 flex items-center justify-between gap-4">
                <div>
                  <p className="text-sm font-bold text-white">
                    {isUr
                      ? 'Tez Order aur Partner Alarm Awaz'
                      : 'Loud Order & Partner Alarm Sound'}
                  </p>
                  <p className="text-xs text-slate-400 mt-0.5">
                    {isUr
                      ? 'Naye order par "Ting Ting" bajta rehta hai jab tak Admin Order na khol le.'
                      : 'Repeats "Ting Ting" on new orders until Admin opens the Order.'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleToggleSoundEnabled}
                  className={`min-h-[40px] px-4 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shrink-0 transition-colors ${
                    soundEnabled
                      ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                      : 'bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-600'
                  }`}
                >
                  {soundEnabled ? (
                    <>
                      <Volume2 className="w-4 h-4" />
                      <span>{isUr ? 'CHALU' : 'ON'}</span>
                    </>
                  ) : (
                    <>
                      <VolumeX className="w-4 h-4" />
                      <span>{isUr ? 'BAND' : 'MUTED'}</span>
                    </>
                  )}
                </button>
              </div>

              {/* Test Sound Buttons */}
              <div className="p-4 rounded-xl bg-[#131620] border border-[#D4AF37]/25 space-y-3">
                <div>
                  <p className="text-sm font-bold text-white">
                    {isUr
                      ? 'Alarm Awaz Check Karein (Android Chrome aur PC)'
                      : 'Test Alarm Sounds (Android Chrome & PC)'}
                  </p>
                  <p className="text-xs text-slate-400 mt-0.5">
                    {isUr
                      ? 'Android Chrome par tez background awaz chalu karne ke liye ek baar "Awaz Check Karein" dabayein.'
                      : 'Tap "Test Sound" once to unlock loud MediaSession background sound on Android Chrome.'}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => void handleTestOrderSound()}
                    className="min-h-[44px] px-4 py-2 rounded-xl bg-[#D4AF37] hover:bg-[#E5C76B] text-[#06070A] text-xs font-bold inline-flex items-center gap-2 cursor-pointer"
                  >
                    <Volume2 className="w-4 h-4" />
                    <span>{isUr ? 'Awaz Check Karein (Ting Ting)' : 'Test Sound (Ting Ting)'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleTestWorkerSound()}
                    className="min-h-[44px] px-4 py-2 rounded-xl border border-[#D4AF37]/35 bg-[#0B0D13] hover:bg-[#1A1F2E] text-[#E5C76B] text-xs font-semibold inline-flex items-center gap-2 cursor-pointer"
                  >
                    <UserPlus className="w-4 h-4" />
                    <span>{isUr ? 'Partner Awaz Check Karein' : 'Test Partner Sound'}</span>
                  </button>
                </div>

                {soundTestFeedback && (
                  <p className="text-xs font-semibold text-emerald-300 bg-emerald-950/50 border border-emerald-500/30 rounded-lg px-3 py-2">
                    {soundTestFeedback}
                  </p>
                )}
              </div>

              {/* Browser Push Notifications & FCM */}
              <div className="p-4 rounded-xl bg-[#131620] border border-[#D4AF37]/25 space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-sm font-bold text-white">
                      {isUr
                        ? 'Browser Push Ijazat (Firebase Cloud Messaging)'
                        : 'Browser Push Permission (Firebase Cloud Messaging)'}
                    </p>
                    <p className="text-xs text-slate-400 mt-0.5">
                      {isUr
                        ? 'App chhoti hone ya screen lock hone par bhi itilaat bhejta hai.'
                        : 'Delivers clickable OS notifications when app is minimized or screen is locked.'}
                    </p>
                  </div>
                  <span
                    className={`shrink-0 px-2.5 py-1 rounded-md text-[11px] font-bold ${
                      pushPermission === 'granted'
                        ? 'bg-emerald-950 text-emerald-300 border border-emerald-500/40'
                        : pushPermission === 'denied'
                        ? 'bg-red-950 text-red-300 border border-red-500/40'
                        : 'bg-amber-950 text-[#E5C76B] border border-[#D4AF37]/40'
                    }`}
                  >
                    {pushPermission === 'granted'
                      ? isUr
                        ? 'Chalu'
                        : 'Active'
                      : pushPermission === 'denied'
                      ? isUr
                        ? 'Band'
                        : 'Blocked'
                      : pushPermission === 'unsupported'
                      ? isUr
                        ? 'Sahulat Maujood Nahi'
                        : 'Unsupported'
                      : isUr
                      ? 'Ijazat Darkar'
                      : 'Permission Needed'}
                  </span>
                </div>

                {pushStatusMessage && (
                  <p className="text-xs text-slate-300">{pushStatusMessage}</p>
                )}

                <div className="flex flex-wrap items-center gap-2.5">
                  {pushPermission !== 'granted' && pushPermission !== 'unsupported' && (
                    <button
                      type="button"
                      disabled={isEnablingPush}
                      onClick={() => void handleEnablePushNotifications()}
                      className="min-h-[42px] px-4 py-2 rounded-xl bg-[#D4AF37] hover:bg-[#E5C76B] text-[#06070A] text-xs font-bold inline-flex items-center gap-2 cursor-pointer disabled:opacity-60"
                    >
                      {isEnablingPush ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Bell className="w-4 h-4" />
                      )}
                      <span>
                        {isUr
                          ? 'Browser Push Itilaat Chalu Karein'
                          : 'Enable Browser Push Notifications'}
                      </span>
                    </button>
                  )}

                  {pushPermission === 'granted' && (
                    <button
                      type="button"
                      onClick={() =>
                        void showAdminPushNotification({
                          title: isUr
                            ? 'LahoreTask Push Test · Kholne Ke Liye Dabayein'
                            : 'LahoreTask Push Test · Tap to Open',
                          body: isUr
                            ? 'Itilaat kaam kar rahi hain! Seedha Admin Panel kholne ke liye dabayein.'
                            : 'Notifications are working! Tap to jump straight into Admin Panel.',
                          tag: 'lahoretask-test-push',
                          url: '/#admin',
                          type: 'test',
                          force: true,
                        })
                      }
                      className="min-h-[42px] px-4 py-2 rounded-xl border border-[#D4AF37]/35 bg-[#0B0D13] hover:bg-[#1A1F2E] text-[#E5C76B] text-xs font-semibold inline-flex items-center gap-2 cursor-pointer"
                    >
                      <BellRing className="w-4 h-4" />
                      <span>
                        {isUr ? 'Test Push Itilaat Bhejein' : 'Send Test Push Notification'}
                      </span>
                    </button>
                  )}
                </div>
              </div>

              {/* Other Tools & Navigation (kept out of the 4 Home cards) */}
              <div className="p-4 rounded-xl bg-[#131620] border border-[#D4AF37]/25 space-y-2.5">
                <p className="text-sm font-bold text-white">
                  {isUr ? 'Mazeed Admin Tools' : 'More Admin Tools'}
                </p>
                <div className="grid grid-cols-1 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setIsSettingsOpen(false);
                      setActiveSection('rental');
                    }}
                    className="w-full min-h-[46px] px-4 rounded-xl bg-[#0B0D13] hover:bg-[#1A1F2E] border border-[#D4AF37]/35 text-[#F4E4B0] text-sm font-bold inline-flex items-center gap-2.5 cursor-pointer"
                  >
                    <Crown className="w-4 h-4 text-[#D4AF37]" />
                    <span>{isUr ? 'Wedding Rental & Escrow' : 'Wedding Rental & Escrow'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setIsSettingsOpen(false);
                      setActiveSection('bidding');
                    }}
                    className="w-full min-h-[46px] px-4 rounded-xl bg-[#0B0D13] hover:bg-[#1A1F2E] border border-[#D4AF37]/35 text-[#F4E4B0] text-sm font-bold inline-flex items-center gap-2.5 cursor-pointer"
                  >
                    <ShieldCheck className="w-4 h-4 text-[#D4AF37]" />
                    <span>
                      {isUr
                        ? `Bidding & OTP Monitor (${biddingJobs.length})`
                        : `Bidding & OTP Monitor (${biddingJobs.length})`}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setIsSettingsOpen(false);
                      onOpenWorkerConsole();
                    }}
                    className="w-full min-h-[46px] px-4 rounded-xl bg-[#0B0D13] hover:bg-[#1A1F2E] border border-slate-700 text-white text-sm font-semibold inline-flex items-center gap-2.5 cursor-pointer"
                  >
                    <Wrench className="w-4 h-4 text-[#D4AF37]" />
                    <span>{isUr ? 'Partner Console Kholein' : 'Open Partner Console'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setIsSettingsOpen(false);
                      onExitToCustomerApp();
                    }}
                    className="w-full min-h-[46px] px-4 rounded-xl bg-[#0B0D13] hover:bg-[#1A1F2E] border border-slate-700 text-white text-sm font-semibold inline-flex items-center gap-2.5 cursor-pointer"
                  >
                    <Users className="w-4 h-4 text-[#D4AF37]" />
                    <span>{isUr ? 'Customer App par Wapas Jayein' : 'Go to Customer App'}</span>
                  </button>
                  {(bookings.length > 0 || uniqueWorkers.length > 0) && (
                    <button
                      type="button"
                      onClick={() => {
                        setIsSettingsOpen(false);
                        setIsClearConfirmOpen(true);
                      }}
                      className="w-full min-h-[46px] px-4 rounded-xl bg-red-950/50 hover:bg-red-950/80 border border-red-500/45 text-red-200 text-sm font-bold inline-flex items-center gap-2.5 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4 text-red-400" />
                      <span>{isUr ? 'Tamam Misali Data Saaf Karein' : 'Clear All Demo Data'}</span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Full-screen Booking Photo Lightbox */}
      {photoLightbox && (
        <div
          className="fixed inset-0 z-[70] bg-black/95 flex flex-col p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setPhotoLightbox(null)}
        >
          <div className="flex items-center justify-between gap-3 pb-3">
            <p className="text-sm font-bold text-[#F4E4B0] truncate">{photoLightbox.caption}</p>
            <button
              type="button"
              onClick={() => setPhotoLightbox(null)}
              className="min-h-[44px] px-4 rounded-2xl bg-[#1C2233] border border-[#D4AF37]/45 text-white text-sm font-bold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
              <span>{isUr ? 'Band' : 'Close'}</span>
            </button>
          </div>
          <div
            className="flex-1 min-h-0 flex items-center justify-center"
            onClick={(e) => e.stopPropagation()}
          >
            <img
              src={photoLightbox.url}
              alt={photoLightbox.caption}
              className="max-w-full max-h-full rounded-2xl object-contain"
            />
          </div>
        </div>
      )}
    </div>
  );
};
