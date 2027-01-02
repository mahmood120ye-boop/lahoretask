import { useCallback, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, signOut } from 'firebase/auth';
import { CheckCircle2, Loader2 } from 'lucide-react';
import { AdminDashboard } from './components/AdminDashboard';
import { AdminLoginScreen } from './components/AdminLoginScreen';
import { BookingSheet } from './components/BookingSheet';
import { BookingsView } from './components/BookingsView';
import { BrandLogo } from './components/BrandLogo';
import { CompleteYourProfileScreen } from './components/CompleteYourProfileScreen';
import { CustomerActionRequiredCard } from './components/CustomerActionRequiredCard';
import { FloatingToastBanner, FloatingToastPayload } from './components/FloatingToastBanner';
import {
  getPartnerReleasedJobs,
  isReleasedJobAcknowledged,
  PartnerPaymentClearBanner,
  readPartnerAckReleasedIds,
  savePartnerAckReleasedIds,
} from './components/PartnerPaymentClearBanner';
import {
  clearPendingLoginBookingDraft,
  clearStoredHandymanFormDraft,
  PendingHandymanJobDraft,
  readPendingLoginBookingDraft,
  writePendingLoginBookingDraft,
} from './components/HandymanFolderView';
import { HomeView } from './components/HomeView';
import { LoginScreen } from './components/LoginScreen';
import { BottomTabBar, PublicPage, PublicSectionTarget, TopBar } from './components/Navigation';
import {
  getPolicyPathForSection,
  getPolicySectionFromLocation,
  PolicySectionId,
  PrivacyPolicyView,
} from './components/PrivacyPolicyView';
import { ProfileView } from './components/ProfileView';
import {
  ProviderAuthStep,
  ProviderDraft,
  ProviderRegistrationModal,
} from './components/ProviderRegistrationModal';
import { NewOrderAlertModal } from './components/NewOrderAlertModal';
import { OfflineIndicator } from './components/PWAInstallButton';
import { RentalPartnerPortal } from './components/rental/RentalPartnerPortal';
import { WorkerDashboard } from './components/WorkerDashboard';
import { formatPKR, isComingSoonCategory, SERVICE_CATEGORIES } from './data/services';
import {
  auth,
  extractFirestoreErrorMessage,
  firebaseConfigError,
  isFirebaseConfigured,
} from './firebase';
import {
  getAdminNotificationPermission,
  initializeAdminPushNotifications,
  isBackgroundNotificationsEnabled,
  setAdminPushAuthorized,
  setBackgroundNotificationsEnabled,
  showAdminPushNotification,
  subscribeServiceWorkerNotifications,
} from './services/messagingService';
import {
  isAdminSoundEnabled,
  playNewWorkerSound,
  playTestOrderDing,
  setAdminAudioAuthorized,
  startNewOrderAlarm,
  stopNewOrderAlarm,
  subscribeOrderAlarmState,
  unlockAdminAudio,
} from './utils/sound';
import {
  adminClearAllDemoData,
  adminUpdateBookingRecord,
  cancelBookingRecord,
  checkIsAdmin,
  CreateBookingPayload,
  createBookingRecord,
  ensureUserProfile,
  fetchActiveWorkersList,
  getMyWorkerApplication,
  isOwnerAdminEmail,
  isVerifiedOwnerAdmin,
  registerAsWorkerSelf,
  removeBookingRecord,
  removeWorkerRecord,
  saveUserProfile,
  saveWorkerRecord,
  setWorkerApprovalStatus,
  submitCustomerFeedback,
  subscribeAllBookingsAdmin,
  subscribeUserBookings,
  subscribeWorkerBookings,
  subscribeWorkersAdmin,
  updatePartnerSpecialtySkills,
  updateWorkerAdminNotes,
  updateWorkerProgress,
} from './services/firestoreService';
import {
  customerCancelOpenJob,
  customerDeleteOpenJob,
  fetchCustomerServiceJobsFromServer,
  isJobEscrowConfirmed,
  subscribeAllServiceJobsForAdmin,
  subscribeCustomerServiceJobs,
  subscribeJobChatUnreadSummary,
  subscribePartnerAcceptedServiceJobs,
} from './services/jobsService';
import { uploadWorkerCnicImages } from './services/storageService';
import {
  ActiveWorkerOption,
  AppTab,
  BookingRecord,
  BookingStatus,
  CategoryId,
  LanguageMode,
  PaymentStatus,
  ServiceCategory,
  SubService,
  UserProfile,
  WorkerProfile,
  WorkerProgress,
  WorkerVerificationStatus,
} from './types';
import {
  hasSubmittedPartnerDocuments,
  isRateSentStatus,
  isWorkerProfileApproved,
  ServiceJobRequest,
} from './types/jobs';
import {
  ActiveSessionRole,
  clearStoredActiveRole,
  extractPhoneFromSyntheticEmail,
  getAuthenticatedCustomerPhone,
  getStoredActiveRole,
  hasValidSavedMobile,
  isCachedVerifiedPartnerUid,
  isSyntheticTestEmail,
  normalizePkPhoneTo03,
  setCachedVerifiedPartnerUid,
  setStoredActiveRole,
} from './utils/authSession';
import {
  CustomerActionItem,
  getCustomerActionRequiredItems,
  readDismissedActionIds,
  saveDismissedActionIds,
} from './utils/customerActionRequired';
import { isJobTimeExpired } from './utils/handymanAutoDetect';
import { getStoredLanguage, saveStoredLanguage } from './utils/i18n';
import {
  classifyFixedBookingForCustomer,
  classifyServiceJobForCustomer,
  getCustomerActionCount,
  matchesCustomerBookingsFilterTab,
  parseTimeMs,
} from './utils/bookingSorting';
import { hasSeenToastEvent, markToastEventSeen } from './utils/oneTimeToast';
import { computeWorkerNavActionCount } from './utils/workerJobsUi';

function isHashAdmin(): boolean {
  const hash = window.location.hash.toLowerCase();
  return hash.startsWith('#admin') || hash.startsWith('#/admin');
}

function isHashWorker(): boolean {
  const hash = window.location.hash.toLowerCase();
  return hash.startsWith('#worker') || hash.startsWith('#/worker');
}

function isHashRentalPartner(): boolean {
  const hash = window.location.hash.toLowerCase();
  return hash.startsWith('#rental-partner') || hash.startsWith('#/rental-partner');
}

function isLegacyPartnersLocation(): boolean {
  if (typeof window === 'undefined') return false;
  const hash = (window.location.hash || '').toLowerCase();
  const pathname = (window.location.pathname || '').toLowerCase();
  if (/^#\/?(partners|workers)(?:[/?#]|$)/.test(hash)) return true;
  if (/^\/(partners|workers)(?:\/|$)/.test(pathname)) return true;
  return false;
}

const ACTIVE_BOOKING_CATEGORY_SESSION_KEY = 'lahoretask_active_booking_category_v1';

function readStoredActiveCategoryId(): CategoryId | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(ACTIVE_BOOKING_CATEGORY_SESSION_KEY);
    if (!raw) return null;
    return SERVICE_CATEGORIES.some((c) => c.id === raw) && !isComingSoonCategory(raw)
      ? (raw as CategoryId)
      : null;
  } catch {
    return null;
  }
}

function writeStoredActiveCategoryId(categoryId: CategoryId | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (categoryId) {
      window.sessionStorage.setItem(ACTIVE_BOOKING_CATEGORY_SESSION_KEY, categoryId);
    } else {
      window.sessionStorage.removeItem(ACTIVE_BOOKING_CATEGORY_SESSION_KEY);
    }
  } catch {
    // ignore
  }
}

function parseAdminHashTarget(): {
  orderId: string | null;
  tab: 'bookings' | 'workers' | null;
} {
  const hash = window.location.hash || '';
  const queryIndex = hash.indexOf('?');
  if (queryIndex === -1) {
    return { orderId: null, tab: null };
  }
  try {
    const params = new URLSearchParams(hash.slice(queryIndex + 1));
    const orderId = params.get('orderId')?.trim() || null;
    const rawTab = params.get('tab')?.trim();
    const tab = rawTab === 'workers' ? 'workers' : rawTab === 'bookings' ? 'bookings' : null;
    return { orderId, tab };
  } catch {
    return { orderId: null, tab: null };
  }
}

interface NavSnapshot {
  ltNav: true;
  activeTab: AppTab;
  publicPage: PublicPage;
  selectedCategoryId: CategoryId | null;
  isProviderModalOpen: boolean;
  providerAuthStep?: ProviderAuthStep;
  isBookingOpen: boolean;
  isAuthPromptOpen: boolean;
  isPrivacyOpen: boolean;
  policySection?: PolicySectionId;
}

const ROOT_NAV_SNAPSHOT: NavSnapshot = {
  ltNav: true,
  activeTab: 'home',
  publicPage: 'home',
  selectedCategoryId: null,
  isProviderModalOpen: false,
  providerAuthStep: 'form',
  isBookingOpen: false,
  isAuthPromptOpen: false,
  isPrivacyOpen: false,
  policySection: 'privacy',
};

function isNavSnapshot(value: unknown): value is NavSnapshot {
  return Boolean(value && typeof value === 'object' && (value as NavSnapshot).ltNav === true);
}

function isSameNavSnapshot(a: NavSnapshot, b: NavSnapshot): boolean {
  return (
    a.activeTab === b.activeTab &&
    a.publicPage === b.publicPage &&
    a.selectedCategoryId === b.selectedCategoryId &&
    a.isProviderModalOpen === b.isProviderModalOpen &&
    (a.providerAuthStep || 'form') === (b.providerAuthStep || 'form') &&
    a.isBookingOpen === b.isBookingOpen &&
    a.isAuthPromptOpen === b.isAuthPromptOpen &&
    Boolean(a.isPrivacyOpen) === Boolean(b.isPrivacyOpen) &&
    (a.policySection || 'privacy') === (b.policySection || 'privacy')
  );
}

function isSameBasePage(a: NavSnapshot, b: NavSnapshot): boolean {
  return (
    a.activeTab === b.activeTab &&
    a.publicPage === b.publicPage &&
    a.selectedCategoryId === b.selectedCategoryId &&
    Boolean(a.isPrivacyOpen) === Boolean(b.isPrivacyOpen) &&
    (a.policySection || 'privacy') === (b.policySection || 'privacy')
  );
}

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [isAuthTransitioning, setIsAuthTransitioning] = useState(false);
  const [authSlowNotice, setAuthSlowNotice] = useState(false);
  const [language, setLanguage] = useState<LanguageMode>(() => getStoredLanguage());
  const [user, setUser] = useState<UserProfile | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [workerProfile, setWorkerProfile] = useState<WorkerProfile | null>(null);
  const [workerApplication, setWorkerApplication] = useState<WorkerProfile | null>(null);
  const [isFirestoreWorkerApproved, setIsFirestoreWorkerApproved] = useState(false);
  const [activeWorkers, setActiveWorkers] = useState<ActiveWorkerOption[]>([]);
  const [firestoreBannerError, setFirestoreBannerError] = useState<string>('');
  const pendingLoginOriginRef = useRef<'customer' | 'partner' | null>(null);
  const pendingPostLoginTabRef = useRef<AppTab | null>(null);
  const pendingSignupMetaRef = useRef<{ fullName: string; phone: string } | null>(null);
  const pendingHandymanDraftRef = useRef<PendingHandymanJobDraft | null>(null);
  const lastAuthUidRef = useRef<string | null>(null);
  const authReadyRef = useRef<boolean>(false);
  const hasReceivedAuthStateRef = useRef<boolean>(false);
  const userRef = useRef<UserProfile | null>(null);
  const didAutoRoutePartnerForUidRef = useRef<string | null>(null);
  const [workerLookupSettled, setWorkerLookupSettled] = useState(false);
  const [freshHandymanFormSignal, setFreshHandymanFormSignal] = useState(0);
  const [restoredHandymanDraft, setRestoredHandymanDraft] =
    useState<PendingHandymanJobDraft | null>(null);
  const [isProviderModalOpen, setIsProviderModalOpen] = useState(false);
  const [isLoginProviderOpen, setIsLoginProviderOpen] = useState(false);
  const [providerAuthStep, setProviderAuthStep] = useState<ProviderAuthStep>('form');
  const [preservedProviderDraft, setPreservedProviderDraft] = useState<ProviderDraft | null>(null);
  const [submittedProviderRecord, setSubmittedProviderRecord] = useState<WorkerProfile | null>(
    null
  );
  const [isUploadingProvider, setIsUploadingProvider] = useState(false);
  const [providerUploadError, setProviderUploadError] = useState('');
  const pendingProviderDraftRef = useRef<ProviderDraft | null>(null);
  const [isAdminRoute, setIsAdminRoute] = useState<boolean>(() => isHashAdmin());
  const [isWorkerRoute, setIsWorkerRoute] = useState<boolean>(() => isHashWorker());
  const [isRentalPartnerRoute, setIsRentalPartnerRoute] = useState<boolean>(() =>
    isHashRentalPartner()
  );
  const [forceAdminPrompt, setForceAdminPrompt] = useState(false);
  const [partnerHomeSignal, setPartnerHomeSignal] = useState(0);

  const [bookings, setBookings] = useState<BookingRecord[]>([]);
  const [bookingsLoading, setBookingsLoading] = useState(false);
  const [handymanJobs, setHandymanJobs] = useState<ServiceJobRequest[]>([]);
  const [handymanJobsLoading, setHandymanJobsLoading] = useState(false);
  const [handymanJobsError, setHandymanJobsError] = useState('');
  const [handymanJobsRetryKey, setHandymanJobsRetryKey] = useState(0);
  const handymanJobsAutoRetriedRef = useRef(false);
  const handymanJobsLoadedCountRef = useRef(0);
  const releasedJobOverridesRef = useRef<Map<string, Partial<ServiceJobRequest>>>(new Map());
  const applyCustomerReleaseOverrides = (list: ServiceJobRequest[]): ServiceJobRequest[] => {
    const overrides = releasedJobOverridesRef.current;
    if (overrides.size === 0) return list;
    return list.map((item) => {
      const ov = overrides.get(item.jobId);
      if (!ov) return item;
      const merged: ServiceJobRequest = {
        ...item,
        status: ov.status ?? item.status,
        escrowStatus: ov.escrowStatus ?? item.escrowStatus,
        customerConfirmedAt: item.customerConfirmedAt || ov.customerConfirmedAt,
        releasedAt: item.releasedAt || ov.releasedAt,
        customerRating:
          typeof item.customerRating === 'number' && item.customerRating >= 1
            ? item.customerRating
            : ov.customerRating,
        customerReview: item.customerReview || ov.customerReview,
        feedbackSubmittedAt: item.feedbackSubmittedAt || ov.feedbackSubmittedAt,
      };
      return merged;
    });
  };
  const [pendingChatOffersByJob, setPendingChatOffersByJob] = useState<Record<string, number>>({});
  const [pendingChatOfferAmountsByJob, setPendingChatOfferAmountsByJob] = useState<Record<string, number>>({});
  const [dismissedActionIds, setDismissedActionIds] = useState<string[]>(() =>
    readDismissedActionIds()
  );
  const [bookingDeepLinkAction, setBookingDeepLinkAction] = useState<{
    nonce: number;
    source: 'service_job' | 'booking';
    targetId: string;
    targetModal: 'details' | 'otp' | 'chat_offers' | 'rate';
  } | null>(null);

  const [adminBookings, setAdminBookings] = useState<BookingRecord[]>([]);
  const [adminBookingsLoading, setAdminBookingsLoading] = useState(false);
  const [adminServiceJobs, setAdminServiceJobs] = useState<ServiceJobRequest[]>([]);
  const [workersList, setWorkersList] = useState<WorkerProfile[]>([]);
  const [workersLoading, setWorkersLoading] = useState(false);

  const [workerBookings, setWorkerBookings] = useState<BookingRecord[]>([]);
  const [workerBookingsLoading, setWorkerBookingsLoading] = useState(false);
  const [partnerAcceptedJobs, setPartnerAcceptedJobs] = useState<ServiceJobRequest[]>([]);
  const [partnerAcceptedJobsLoading, setPartnerAcceptedJobsLoading] = useState(false);
  const [partnerAckReleasedIds, setPartnerAckReleasedIds] = useState<string[]>([]);

  // Global Admin background alerts, deep-linked order view & alarm state
  const [bgNotificationsEnabled, setBgNotificationsEnabled] = useState<boolean>(() =>
    isBackgroundNotificationsEnabled()
  );
  const [unseenOrders, setUnseenOrders] = useState<BookingRecord[]>([]);
  const [newWorkerAlert, setNewWorkerAlert] = useState<WorkerProfile | null>(null);
  const [isOrderAlarmRinging, setIsOrderAlarmRinging] = useState<boolean>(false);
  const [deepLinkOrderId, setDeepLinkOrderId] = useState<string | null>(
    () => parseAdminHashTarget().orderId
  );
  const [deepLinkSection, setDeepLinkSection] = useState<'bookings' | 'workers' | null>(
    () => parseAdminHashTarget().tab
  );

  const knownBookingIdsRef = useRef<Set<string>>(new Set());
  const bookingsSeededRef = useRef<boolean>(false);
  const knownWorkerUidsRef = useRef<Set<string>>(new Set());
  const workersSeededRef = useRef<boolean>(false);
  const suppressWorkerAlertUntilRef = useRef<number>(0);

  const [queryErrorToast, setQueryErrorToast] = useState<string>('');
  const [customerToast, setCustomerToast] = useState<FloatingToastPayload | null>(null);
  const dismissCustomerToast = useCallback(() => setCustomerToast(null), []);
  const queryErrorToastTimerRef = useRef<number | null>(null);
  const showQueryErrorToast = (message: string) => {
    setQueryErrorToast(message);
    if (queryErrorToastTimerRef.current) {
      window.clearTimeout(queryErrorToastTimerRef.current);
    }
    queryErrorToastTimerRef.current = window.setTimeout(() => {
      setQueryErrorToast('');
    }, 6500);
  };

  const [activeTab, setActiveTab] = useState<AppTab>('home');
  const [publicPage, setPublicPage] = useState<PublicPage>('home');
  const [showPartnersRedirectNotice, setShowPartnersRedirectNotice] = useState<boolean>(() =>
    isLegacyPartnersLocation()
  );
  const [addressEditSignal, setAddressEditSignal] = useState(0);
  const [selectedCategoryId, setSelectedCategoryId] = useState<CategoryId | null>(() => {
    if (isHashAdmin() || isHashWorker() || isHashRentalPartner()) return null;
    return readStoredActiveCategoryId();
  });
  useEffect(() => {
    if (!isAdminRoute && !isWorkerRoute && !isRentalPartnerRoute) {
      writeStoredActiveCategoryId(selectedCategoryId);
    }
  }, [selectedCategoryId, isAdminRoute, isWorkerRoute, isRentalPartnerRoute]);
  useEffect(() => {
    authReadyRef.current = authReady;
  }, [authReady]);
  useEffect(() => {
    userRef.current = user;
  }, [user]);
  useEffect(() => {
    if (authReady && !isAuthTransitioning && !(auth.currentUser && !user)) {
      setAuthSlowNotice(false);
      return;
    }
    const slowTimer = window.setTimeout(() => {
      setAuthSlowNotice(true);
    }, 4500);
    const hardTimer = window.setTimeout(() => {
      // Never force-release into the Login screen while Firebase session check is still running
      // or when a valid Firebase session (auth.currentUser) already exists.
      if (!hasReceivedAuthStateRef.current || Boolean(auth.currentUser)) {
        setAuthSlowNotice(true);
        return;
      }
      console.warn('[LahoreTask][Auth] Watchdog released stuck loading screen after 12s');
      setIsAuthTransitioning(false);
      authReadyRef.current = true;
      setAuthReady(true);
      setAuthSlowNotice(false);
    }, 12000);
    return () => {
      window.clearTimeout(slowTimer);
      window.clearTimeout(hardTimer);
    };
  }, [authReady, isAuthTransitioning, user]);
  const [isPrivacyOpen, setIsPrivacyOpen] = useState<boolean>(() =>
    Boolean(getPolicySectionFromLocation())
  );
  const [activePolicySection, setActivePolicySection] = useState<PolicySectionId>(
    () => getPolicySectionFromLocation() || 'privacy'
  );
  const [isAuthPromptOpen, setIsAuthPromptOpen] = useState(false);
  const [authPromptInitialMode, setAuthPromptInitialMode] = useState<
    'choice' | 'customer-login' | 'partner-login'
  >('choice');
  const [authPromptOpenSignal, setAuthPromptOpenSignal] = useState(0);
  const isAuthPromptOpenRef = useRef(false);
  useEffect(() => {
    isAuthPromptOpenRef.current = isAuthPromptOpen;
  }, [isAuthPromptOpen]);
  const [pendingBookingLabel, setPendingBookingLabel] = useState<string | null>(null);
  const pendingBookingDraftRef = useRef<{
    service: SubService | null;
    category: ServiceCategory | null;
    workerName?: string;
  } | null>(null);
  const [bookingModal, setBookingModal] = useState<{
    isOpen: boolean;
    service: SubService | null;
    category: ServiceCategory | null;
    workerName?: string;
  }>({
    isOpen: false,
    service: null,
    category: null,
  });
  const [bookingSavedToast, setBookingSavedToast] = useState(false);
  const bookingSavedToastTimerRef = useRef<number | null>(null);

  useEffect(() => {
    saveStoredLanguage(language);
  }, [language]);

  const handleChangeLanguage = (nextLang: LanguageMode) => {
    setLanguage(nextLang);
    saveStoredLanguage(nextLang);
  };

  useEffect(() => {
    return () => {
      if (bookingSavedToastTimerRef.current) {
        window.clearTimeout(bookingSavedToastTimerRef.current);
      }
      if (queryErrorToastTimerRef.current) {
        window.clearTimeout(queryErrorToastTimerRef.current);
      }
    };
  }, []);

  const triggerBookingSavedToast = () => {
    setBookingSavedToast(true);
    if (bookingSavedToastTimerRef.current) {
      window.clearTimeout(bookingSavedToastTimerRef.current);
    }
    bookingSavedToastTimerRef.current = window.setTimeout(() => {
      setBookingSavedToast(false);
    }, 3800);
  };

  const lastSnapshotRef = useRef<NavSnapshot>(ROOT_NAV_SNAPSHOT);
  const currentSnapshotRef = useRef<NavSnapshot>(ROOT_NAV_SNAPSHOT);
  const isRestoringHistoryRef = useRef(false);

  const effectiveProviderModalOpen = isProviderModalOpen || isLoginProviderOpen;
  const currentSnapshot: NavSnapshot = {
    ltNav: true,
    activeTab: user ? activeTab : 'home',
    publicPage,
    selectedCategoryId,
    isProviderModalOpen: effectiveProviderModalOpen,
    providerAuthStep: effectiveProviderModalOpen ? providerAuthStep : 'form',
    isBookingOpen: Boolean(user && bookingModal.isOpen),
    isAuthPromptOpen: Boolean(!user && isAuthPromptOpen),
    isPrivacyOpen,
    policySection: activePolicySection,
  };
  currentSnapshotRef.current = currentSnapshot;

  useEffect(() => {
    const redirectLegacyPartners = () => {
      setIsAdminRoute(false);
      setIsWorkerRoute(false);
      setIsRentalPartnerRoute(false);
      setIsPrivacyOpen(false);
      setSelectedCategoryId(null);
      setActiveTab('home');
      setPublicPage('home');
      setShowPartnersRedirectNotice(true);
      window.history.replaceState(ROOT_NAV_SNAPSHOT, '', '/' + (window.location.search || ''));
    };

    if (isLegacyPartnersLocation()) {
      redirectLegacyPartners();
    }

    const onHashChange = () => {
      if (isLegacyPartnersLocation()) {
        redirectLegacyPartners();
        return;
      }
      const nextAdmin = isHashAdmin();
      setIsAdminRoute(nextAdmin);
      setIsWorkerRoute(isHashWorker());
      setIsRentalPartnerRoute(isHashRentalPartner());
      const policyFromUrl = getPolicySectionFromLocation();
      if (policyFromUrl) {
        setIsPrivacyOpen(true);
        setActivePolicySection(policyFromUrl);
      }
      if (nextAdmin) {
        const target = parseAdminHashTarget();
        if (target.orderId) {
          setDeepLinkOrderId(target.orderId);
          setDeepLinkSection('bookings');
          stopNewOrderAlarm();
          setUnseenOrders((prev) => prev.filter((item) => item.id !== target.orderId));
        } else if (target.tab) {
          setDeepLinkSection(target.tab);
        }
      }
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  useEffect(() => {
    if (
      !isHashAdmin() &&
      !isHashWorker() &&
      !isHashRentalPartner() &&
      !isLegacyPartnersLocation() &&
      !isNavSnapshot(window.history.state)
    ) {
      window.history.replaceState(
        ROOT_NAV_SNAPSHOT,
        '',
        window.location.pathname + window.location.search
      );
    }

    const handlePopState = (event: PopStateEvent) => {
      const nextAdmin = isHashAdmin();
      const nextWorker = isHashWorker() || Boolean((event.state as { partnerJobDetailKey?: string } | null)?.partnerJobDetailKey);
      const nextRentalPartner = isHashRentalPartner();
      setIsAdminRoute(nextAdmin);
      setIsWorkerRoute(nextWorker);
      setIsRentalPartnerRoute(nextRentalPartner);

      if (nextAdmin || nextWorker || nextRentalPartner) {
        return;
      }

      if (isLegacyPartnersLocation()) {
        setIsPrivacyOpen(false);
        setSelectedCategoryId(null);
        setActiveTab('home');
        setPublicPage('home');
        setShowPartnersRedirectNotice(true);
        window.history.replaceState(ROOT_NAV_SNAPSHOT, '', '/' + (window.location.search || ''));
        return;
      }

      const rawState = event.state;
      if (!isNavSnapshot(rawState) && isAuthPromptOpenRef.current) {
        window.history.replaceState(
          currentSnapshotRef.current,
          '',
          window.location.pathname + window.location.search
        );
        return;
      }

      const target: NavSnapshot | null = isNavSnapshot(rawState)
        ? rawState
        : !isSameNavSnapshot(currentSnapshotRef.current, ROOT_NAV_SNAPSHOT)
        ? ROOT_NAV_SNAPSHOT
        : null;

      if (!target) {
        return;
      }

      if (!isNavSnapshot(rawState)) {
        window.history.replaceState(
          ROOT_NAV_SNAPSHOT,
          '',
          window.location.pathname + window.location.search
        );
      }

      if (!isSameNavSnapshot(target, currentSnapshotRef.current)) {
        isRestoringHistoryRef.current = true;
      }
      lastSnapshotRef.current = target;

      setActiveTab(target.activeTab);
      setPublicPage(target.publicPage);
      setSelectedCategoryId(target.selectedCategoryId);
      const urlPolicySection = getPolicySectionFromLocation();
      if (urlPolicySection) {
        setIsPrivacyOpen(true);
        setActivePolicySection(urlPolicySection);
      } else {
        setIsPrivacyOpen(Boolean(target.isPrivacyOpen));
        if (target.policySection) {
          setActivePolicySection(target.policySection);
        }
      }

      setProviderAuthStep(target.providerAuthStep || 'form');

      if (!target.isProviderModalOpen) {
        setIsProviderModalOpen(false);
        setIsLoginProviderOpen(false);
        setSubmittedProviderRecord(null);
        setProviderUploadError('');
        pendingProviderDraftRef.current = null;
      } else if (target.isAuthPromptOpen) {
        setIsLoginProviderOpen(true);
      } else {
        setIsProviderModalOpen(true);
      }

      if (!target.isBookingOpen) {
        setBookingModal({ isOpen: false, service: null, category: null });
      }

      if (!target.isAuthPromptOpen) {
        pendingBookingDraftRef.current = null;
        setPendingBookingLabel(null);
        setIsAuthPromptOpen(false);
      } else {
        setIsAuthPromptOpen(true);
      }

      if (!target.isProviderModalOpen) {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  useEffect(() => {
    if (isAdminRoute || isWorkerRoute || isRentalPartnerRoute) {
      return;
    }

    if (isRestoringHistoryRef.current) {
      isRestoringHistoryRef.current = false;
      lastSnapshotRef.current = currentSnapshot;
      return;
    }

    const prev = lastSnapshotRef.current;
    if (isSameNavSnapshot(prev, currentSnapshot)) {
      return;
    }

    const prevHadModal =
      prev.isProviderModalOpen || prev.isBookingOpen || prev.isAuthPromptOpen;
    const nextHasModal =
      currentSnapshot.isProviderModalOpen ||
      currentSnapshot.isBookingOpen ||
      currentSnapshot.isAuthPromptOpen;

    lastSnapshotRef.current = currentSnapshot;
    const targetUrl = currentSnapshot.isPrivacyOpen
      ? getPolicyPathForSection(currentSnapshot.policySection || 'privacy')
      : getPolicySectionFromLocation(window.location.pathname, '')
      ? '/' + window.location.search
      : window.location.pathname + window.location.search;

    if (
      prev.isProviderModalOpen &&
      currentSnapshot.isProviderModalOpen &&
      (prev.providerAuthStep || 'form') !== 'form' &&
      (currentSnapshot.providerAuthStep || 'form') === 'form' &&
      isSameBasePage(prev, currentSnapshot) &&
      isNavSnapshot(window.history.state) &&
      (window.history.state.providerAuthStep || 'form') !== 'form'
    ) {
      window.history.back();
      return;
    }

    if (prev.isAuthPromptOpen && !currentSnapshot.isAuthPromptOpen) {
      window.history.replaceState(currentSnapshot, '', targetUrl);
      return;
    }

    if (
      prevHadModal &&
      !nextHasModal &&
      isSameBasePage(prev, currentSnapshot) &&
      isNavSnapshot(window.history.state) &&
      (window.history.state.isProviderModalOpen ||
        window.history.state.isBookingOpen)
    ) {
      window.history.back();
      return;
    }

    if (prevHadModal && !nextHasModal && !isSameBasePage(prev, currentSnapshot)) {
      window.history.replaceState(currentSnapshot, '', targetUrl);
      return;
    }

    window.history.pushState(currentSnapshot, '', targetUrl);
  }, [
    isAdminRoute,
    isWorkerRoute,
    isRentalPartnerRoute,
    currentSnapshot.activeTab,
    currentSnapshot.publicPage,
    currentSnapshot.selectedCategoryId,
    currentSnapshot.isProviderModalOpen,
    currentSnapshot.providerAuthStep,
    currentSnapshot.isBookingOpen,
    currentSnapshot.isAuthPromptOpen,
    currentSnapshot.isPrivacyOpen,
    currentSnapshot.policySection,
  ]);

  const refreshActiveWorkers = () => {
    void fetchActiveWorkersList().then((workers) => {
      setActiveWorkers(workers);
    });
  };

  // Wait for authReady and skip activeWorkers list fetch on #worker/#admin/#rental-partner login screens before login
  useEffect(() => {
    if (!authReady) return;
    if ((isWorkerRoute || isAdminRoute || isRentalPartnerRoute) && !user) return;
    let cancelled = false;
    void fetchActiveWorkersList().then((workers) => {
      if (!cancelled) {
        setActiveWorkers(workers);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [authReady, user?.id, isWorkerRoute, isAdminRoute, isRentalPartnerRoute]);

  const enterAdminRoute = () => {
    setForceAdminPrompt(false);
    window.location.hash = '#admin';
    setIsAdminRoute(true);
    setIsWorkerRoute(false);
    setIsRentalPartnerRoute(false);
  };

  const enterWorkerRoute = () => {
    setForceAdminPrompt(false);
    window.location.hash = '#worker';
    setIsWorkerRoute(true);
    setIsAdminRoute(false);
    setIsRentalPartnerRoute(false);
  };

  const enterRentalPartnerRoute = () => {
    setForceAdminPrompt(false);
    window.location.hash = '#rental-partner';
    setIsRentalPartnerRoute(true);
    setIsAdminRoute(false);
    setIsWorkerRoute(false);
  };

  const exitSpecialRoute = () => {
    setForceAdminPrompt(false);
    if (window.location.hash) {
      try {
        window.location.hash = '';
      } catch {
        // ignore
      }
      window.history.replaceState(
        null,
        '',
        window.location.pathname + window.location.search
      );
    }
    setIsAdminRoute(false);
    setIsWorkerRoute(false);
    setIsRentalPartnerRoute(false);
    setActiveTab('home');
    setPublicPage('home');
    writeStoredActiveCategoryId(null);
    setSelectedCategoryId(null);
    setIsPrivacyOpen(false);
  };


  useEffect(() => {
    const unsubscribeAuth = onAuthStateChanged(auth, async (firebaseUser) => {
      hasReceivedAuthStateRef.current = true;
      if (!firebaseUser) {
        setAdminAudioAuthorized(false);
        setAdminPushAuthorized(false);
        stopNewOrderAlarm();
        setUnseenOrders([]);
        setNewWorkerAlert(null);
        knownBookingIdsRef.current.clear();
        knownWorkerUidsRef.current.clear();
        bookingsSeededRef.current = false;
        workersSeededRef.current = false;
        setUser(null);
        setIsAdmin(false);
        setWorkerProfile(null);
        setIsFirestoreWorkerApproved(false);
        setCachedVerifiedPartnerUid(null);
        setWorkerApplication(null);
        setIsUploadingProvider(false);
        setProviderUploadError('');
        setFirestoreBannerError('');
        setBookings([]);
        releasedJobOverridesRef.current.clear();
        setHandymanJobs([]);
        setHandymanJobsError('');
        setAdminBookings([]);
        setWorkerBookings([]);
        setPartnerAcceptedJobs([]);
        setPartnerAckReleasedIds([]);
        setWorkersList([]);
        setBookingsLoading(false);
        setHandymanJobsLoading(false);
        setAdminBookingsLoading(false);
        setWorkerBookingsLoading(false);
        setPartnerAcceptedJobsLoading(false);
        lastAuthUidRef.current = null;
        setActiveTab('home');
        setIsAuthTransitioning(false);
        authReadyRef.current = true;
        setAuthReady(true);
        return;
      }

      // Never allow an unverified anonymous Firebase Auth session
      if (firebaseUser.isAnonymous) {
        console.info(
          '[LahoreTask][Auth] Signing out unverified anonymous session',
          { uid: firebaseUser.uid }
        );
        await signOut(auth).catch(() => undefined);
        lastAuthUidRef.current = null;
        setUser(null);
        setIsAuthTransitioning(false);
        authReadyRef.current = true;
        setAuthReady(true);
        return;
      }

      // Avoid flashing "Please wait..." or wiping open booking form when tab refocus/token refresh re-emits the same user.
      if (
        authReadyRef.current &&
        userRef.current &&
        lastAuthUidRef.current === firebaseUser.uid &&
        !pendingLoginOriginRef.current &&
        !pendingProviderDraftRef.current &&
        !pendingBookingDraftRef.current &&
        !isAuthPromptOpenRef.current
      ) {
        return;
      }
      const isSameSignedInUser =
        authReadyRef.current &&
        Boolean(userRef.current) &&
        lastAuthUidRef.current === firebaseUser.uid &&
        !pendingLoginOriginRef.current &&
        !pendingProviderDraftRef.current;
      lastAuthUidRef.current = firebaseUser.uid;
      if (!isSameSignedInUser) {
        setIsAuthTransitioning(true);
      }
      const verifiedAccountPhone: string | null =
        normalizePkPhoneTo03(firebaseUser.phoneNumber) ||
        extractPhoneFromSyntheticEmail(firebaseUser.email);

      const withAuthTimeout = <T,>(promise: Promise<T>, ms: number, label: string): Promise<T> =>
        Promise.race([
          promise,
          new Promise<never>((_, reject) => {
            window.setTimeout(() => reject(new Error(`${label}-timeout`)), ms);
          }),
        ]);

      setFirestoreBannerError('');
      const emailIsVerifiedOwner = isVerifiedOwnerAdmin(firebaseUser);
      if (emailIsVerifiedOwner) {
        setIsAdmin(true);
        setForceAdminPrompt(false);
      }
      try {
        let profile: UserProfile;
        let adminFlag = emailIsVerifiedOwner;
        const syntheticEmailUser = isSyntheticTestEmail(firebaseUser.email);
        const buildFallbackProfile = (): UserProfile => ({
          id: firebaseUser.uid,
          fullName: firebaseUser.displayName || '',
          email: syntheticEmailUser ? '' : firebaseUser.email || '',
          phone: firebaseUser.phoneNumber || verifiedAccountPhone || '',
          address: '',
          preferredContact: 'WhatsApp',
          authMethod: syntheticEmailUser || !firebaseUser.email ? 'phone' : 'google',
          avatarUrl: firebaseUser.photoURL || '',
          notificationsEnabled: true,
          memberSince: new Date().toISOString().slice(0, 10),
        });
        try {
          const [ensuredProfile, ensuredAdmin] = await Promise.all([
            withAuthTimeout(ensureUserProfile(firebaseUser), 5000, 'ensureUserProfile'),
            emailIsVerifiedOwner ? Promise.resolve(true) : checkIsAdmin(firebaseUser),
          ]);
          profile = ensuredProfile;
          adminFlag = emailIsVerifiedOwner || ensuredAdmin;
        } catch (profileErr) {
          const readable = extractFirestoreErrorMessage(profileErr);
          const isTimeout =
            profileErr instanceof Error && profileErr.message === 'ensureUserProfile-timeout';
          showQueryErrorToast(
            isTimeout
              ? 'Connection slow hai — booking jaari rakhein.'
              : `Profile sync error: ${readable}`
          );
          adminFlag = emailIsVerifiedOwner;
          profile = buildFallbackProfile();
        }
        if (syntheticEmailUser && isSyntheticTestEmail(profile.email)) {
          profile = { ...profile, email: '', authMethod: 'phone' };
        }
        if (verifiedAccountPhone && !profile.phone) {
          profile = { ...profile, phone: verifiedAccountPhone, authMethod: 'phone' };
        }
        if (!syntheticEmailUser && firebaseUser.email && !profile.email) {
          profile = { ...profile, email: firebaseUser.email };
        }
        if (!profile.fullName && firebaseUser.displayName) {
          profile = { ...profile, fullName: firebaseUser.displayName };
        }
        if (!profile.avatarUrl && firebaseUser.photoURL) {
          profile = { ...profile, avatarUrl: firebaseUser.photoURL };
        }
        const signupMeta = pendingSignupMetaRef.current;
        pendingSignupMetaRef.current = null;
        if (signupMeta) {
          const mergedName =
            profile.fullName && profile.fullName.trim().length >= 2
              ? profile.fullName
              : signupMeta.fullName;
          const mergedPhone = profile.phone || signupMeta.phone;
          if (mergedName !== profile.fullName || mergedPhone !== profile.phone) {
            profile = { ...profile, fullName: mergedName, phone: mergedPhone };
            void saveUserProfile(profile).catch(() => undefined);
          }
        }

        const draft = pendingProviderDraftRef.current;
        let application: WorkerProfile | null = null;
        let didResolveWorkerLookup = false;
        if (draft) {
          didResolveWorkerLookup = true;
          pendingProviderDraftRef.current = null;
          setIsLoginProviderOpen(false);
          setIsProviderModalOpen(true);
          setProviderAuthStep('form');
          setIsUploadingProvider(true);
          setProviderUploadError('');
          try {
            const uploadedCnic = await uploadWorkerCnicImages(
              firebaseUser.uid,
              draft.cnicFrontUrl ? null : draft.cnicFrontFile,
              draft.cnicBackUrl ? null : draft.cnicBackFile,
              draft.selfieUrl ? null : draft.selfieFile
            );
            application = await registerAsWorkerSelf(firebaseUser.uid, {
              name: draft.name,
              phone: draft.phone,
              specialty: draft.specialty,
              area: draft.area,
              cnicNumber: draft.cnicNumber,
              payoutWallet: draft.payoutWallet,
              cnicFrontUrl: draft.cnicFrontUrl || uploadedCnic.cnicFrontUrl,
              cnicBackUrl: draft.cnicBackUrl || uploadedCnic.cnicBackUrl,
              selfieUrl: draft.selfieUrl || uploadedCnic.selfieUrl,
              selfieSource: draft.selfieSource,
            });
            const normalizedDraftPhone = normalizePkPhoneTo03(draft.phone);
            if (!hasValidSavedMobile(profile.phone) && normalizedDraftPhone) {
              profile = await saveUserProfile({
                ...profile,
                fullName: profile.fullName || draft.name || firebaseUser.displayName || '',
                phone: normalizedDraftPhone,
                email: profile.email || (syntheticEmailUser ? '' : firebaseUser.email || ''),
                avatarUrl: profile.avatarUrl || firebaseUser.photoURL || '',
              }).catch(() => ({
                ...profile,
                phone: normalizedDraftPhone,
              }));
            }
            setPreservedProviderDraft(null);
            setSubmittedProviderRecord(application);
          } catch (uploadErr) {
            console.error('[PartnerApplication] Submit failed:', uploadErr);
            setPreservedProviderDraft(draft);
            setProviderUploadError(
              'Submit nahi ho saka. Dobara try karein ya WhatsApp par rabta karein.'
            );
            application = await getMyWorkerApplication(firebaseUser.uid).catch(() => null);
          } finally {
            setIsUploadingProvider(false);
          }
        } else {
          const currentHashLower =
            typeof window !== 'undefined' ? window.location.hash.toLowerCase() : '';
          const needsBlockingWorkerLookup =
            pendingLoginOriginRef.current === 'partner' ||
            currentHashLower.startsWith('#worker') ||
            currentHashLower.startsWith('#/worker') ||
            currentHashLower.startsWith('#rental-partner') ||
            currentHashLower.startsWith('#/rental-partner');
          if (needsBlockingWorkerLookup) {
            application = await withAuthTimeout(
              getMyWorkerApplication(firebaseUser.uid),
              4500,
              'getMyWorkerApplication'
            ).catch((workerErr) => {
              console.warn('[App] getMyWorkerApplication failed during auth setup:', workerErr);
              return null;
            });
            didResolveWorkerLookup = true;
            setWorkerLookupSettled(true);
          } else {
            // Non-blocking lookup: update partner state/cache ONLY after resolving, and never auto-redirect away from Home.
            void getMyWorkerApplication(firebaseUser.uid)
              .then((bgApp) => {
                if (lastAuthUidRef.current !== firebaseUser.uid) return;
                const bgApproved = isWorkerProfileApproved(bgApp);
                setIsFirestoreWorkerApproved(bgApproved);
                if (bgApproved || typeof navigator === 'undefined' || navigator.onLine !== false) {
                  setCachedVerifiedPartnerUid(bgApproved ? firebaseUser.uid : null);
                }
                setWorkerApplication(bgApp);
                setWorkerProfile(bgApproved ? bgApp : null);
                setWorkerLookupSettled(true);
              })
              .catch(() => {
                if (lastAuthUidRef.current === firebaseUser.uid) {
                  setWorkerLookupSettled(true);
                }
              });
          }
        }

        const pendingBooking = pendingBookingDraftRef.current;
        if (pendingBooking) {
          pendingBookingDraftRef.current = null;
          setPendingBookingLabel(null);
          setBookingModal({
            isOpen: true,
            service: pendingBooking.service,
            category: pendingBooking.category,
            workerName: pendingBooking.workerName,
          });
        }

        const signedInFromLoginPrompt = isAuthPromptOpenRef.current;
        const pendingOrigin = pendingLoginOriginRef.current;
        const postLoginTab = pendingPostLoginTabRef.current;
        pendingLoginOriginRef.current = null;
        pendingPostLoginTabRef.current = null;

        const hashLower =
          typeof window !== 'undefined' ? window.location.hash.toLowerCase() : '';
        const isExplicitWorkerHash =
          hashLower.startsWith('#worker') || hashLower.startsWith('#/worker');
        const isExplicitRentalPartnerHash =
          hashLower.startsWith('#rental-partner') || hashLower.startsWith('#/rental-partner');
        // Never hijack a customer back into #worker/Join as Partner from stale localStorage when URL is home/booking.
        const effectiveRole: ActiveSessionRole | null =
          pendingOrigin ??
          (isExplicitWorkerHash || isExplicitRentalPartnerHash ? 'partner' : 'customer');

        const isCustomerFlowForDraft =
          effectiveRole !== 'partner' &&
          !hashLower.startsWith('#admin') &&
          !hashLower.startsWith('#/admin');
        const pendingHandymanDraft =
          pendingHandymanDraftRef.current ||
          (isCustomerFlowForDraft ? readPendingLoginBookingDraft() : null);
        if (pendingHandymanDraft) {
          pendingHandymanDraftRef.current = null;
          setRestoredHandymanDraft(pendingHandymanDraft);
        }

        setIsAuthPromptOpen(false);
        setUser(profile);
        setIsAdmin(adminFlag);
        if (didResolveWorkerLookup) {
          const firestoreApproved = isWorkerProfileApproved(application);
          const effectiveWorkerApplication: WorkerProfile | null = application;
          const isApprovedWorker = isWorkerProfileApproved(effectiveWorkerApplication);
          setIsFirestoreWorkerApproved(firestoreApproved);
          setCachedVerifiedPartnerUid(firestoreApproved ? firebaseUser.uid : null);
          setWorkerApplication(effectiveWorkerApplication);
          setWorkerProfile(isApprovedWorker ? effectiveWorkerApplication : null);
        }

        if (
          adminFlag &&
          (hashLower.startsWith('#admin') || hashLower.startsWith('#/admin')) &&
          !pendingBooking &&
          !draft &&
          !pendingHandymanDraft
        ) {
          setForceAdminPrompt(false);
          window.location.hash = '#admin';
          setIsAdminRoute(true);
          setIsWorkerRoute(false);
        } else if (
          effectiveRole === 'partner' &&
          !pendingBooking &&
          !draft &&
          !pendingHandymanDraft &&
          didAutoRoutePartnerForUidRef.current !== firebaseUser.uid
        ) {
          didAutoRoutePartnerForUidRef.current = firebaseUser.uid;
          setStoredActiveRole('partner');
          if (!hashLower.startsWith('#rental-partner')) {
            window.location.hash = '#worker';
            setIsAdminRoute(false);
            setIsRentalPartnerRoute(false);
            setIsWorkerRoute(true);
          }
        } else if (pendingHandymanDraft) {
          setStoredActiveRole('customer');
          if (hashLower.startsWith('#worker')) {
            exitSpecialRoute();
          } else {
            setIsAdminRoute(false);
            setIsWorkerRoute(false);
            setIsRentalPartnerRoute(false);
          }
          setPublicPage('home');
          setActiveTab('home');
          setSelectedCategoryId(pendingHandymanDraft.categoryId || 'handyman');
        } else {
          // Strict Customer flow: go straight to Home (unless specific postLoginTab like Bookings was clicked)
          setStoredActiveRole('customer');
          if (
            hashLower.startsWith('#worker') ||
            hashLower.startsWith('#rental-partner') ||
            (hashLower.startsWith('#admin') && !adminFlag)
          ) {
            try {
              window.location.hash = '';
            } catch {
              // ignore
            }
            window.history.replaceState(
              ROOT_NAV_SNAPSHOT,
              '',
              window.location.pathname + window.location.search
            );
          }
          setIsAdminRoute(false);
          setIsWorkerRoute(false);
          setIsRentalPartnerRoute(false);
          const sessionCategoryId = readStoredActiveCategoryId();
          if (signedInFromLoginPrompt && !sessionCategoryId) {
            setSelectedCategoryId(null);
          } else if (sessionCategoryId && !postLoginTab && !pendingBooking && !draft) {
            setSelectedCategoryId(sessionCategoryId);
          }
          setPublicPage('home');
          if (postLoginTab && !pendingBooking && !draft) {
            writeStoredActiveCategoryId(null);
            setSelectedCategoryId(null);
            setActiveTab(postLoginTab);
          } else if (!pendingBooking && !draft) {
            setActiveTab('home');
          }
        }
      } catch (err) {
        setFirestoreBannerError(
          `Firestore error during authentication setup: ${extractFirestoreErrorMessage(err)}`
        );
      } finally {
        setIsAuthTransitioning(false);
        setAuthReady(true);
      }
    });

    return unsubscribeAuth;
  }, []);

  const uid = user?.id;
  const userPhone = user?.phone || '';
  const userEmail = user?.email || '';
  useEffect(() => {
    if (lastAuthUidRef.current !== (uid || null)) {
      lastAuthUidRef.current = uid || null;
      handymanJobsAutoRetriedRef.current = false;
      handymanJobsLoadedCountRef.current = 0;
      setBookings([]);
      setHandymanJobs([]);
      setHandymanJobsError('');
    }
    if (!authReady || !uid || (isWorkerRoute && !isAdmin)) {
      setBookingsLoading(false);
      setHandymanJobsLoading(false);
      return;
    }
    const effectiveUid = auth.currentUser?.uid || uid;
    const normalizedPhone = getAuthenticatedCustomerPhone(auth.currentUser, userPhone);
    setBookingsLoading(true);
    setHandymanJobsLoading(true);
    setHandymanJobsError('');
    let retryTimer: number | null = null;

    const unsubscribeBookings = subscribeUserBookings(
      effectiveUid,
      (records) => {
        setBookings(records);
        setBookingsLoading(false);
      },
      (err) => {
        console.error('[App] Customer bookings listener error:', err);
        setBookingsLoading(false);
        showQueryErrorToast(
          `Could not load bookings: ${extractFirestoreErrorMessage(err)}`
        );
      },
      normalizedPhone,
      userEmail
    );

    const unsubscribeHandymanJobs = subscribeCustomerServiceJobs(
      effectiveUid,
      (jobs) => {
        if (retryTimer) {
          window.clearTimeout(retryTimer);
          retryTimer = null;
        }
        handymanJobsLoadedCountRef.current = jobs.length;
        setHandymanJobs(applyCustomerReleaseOverrides(jobs));
        console.info('[LahoreTask][BookingsMerge] Handyman jobs synced from Firestore', {
          customerUid: effectiveUid,
          phone: normalizedPhone || null,
          totalHandymanJobs: jobs.length,
          refs: jobs.map((j) => `${j.referenceCode}(${j.photos.length}p)`),
        });
        setHandymanJobsError('');
        setHandymanJobsLoading(false);
      },
      (err) => {
        console.error('[App] Handyman jobs listener error:', err);
        if (!handymanJobsAutoRetriedRef.current) {
          handymanJobsAutoRetriedRef.current = true;
          retryTimer = window.setTimeout(() => {
            setHandymanJobsRetryKey((k) => k + 1);
          }, 650);
          return;
        }
        if (handymanJobsLoadedCountRef.current === 0) {
          setHandymanJobsError(
            language === 'ur'
              ? 'Jobs load nahi hue, dobara koshish karein.'
              : 'Could not load jobs. Please try again.'
          );
          showQueryErrorToast(
            language === 'ur'
              ? 'Jobs load nahi hue, dobara koshish karein.'
              : 'Could not load jobs. Please try again.'
          );
        }
        setHandymanJobsLoading(false);
      },
      normalizedPhone,
      userEmail
    );

    return () => {
      if (retryTimer) {
        window.clearTimeout(retryTimer);
      }
      unsubscribeBookings();
      unsubscribeHandymanJobs();
    };
  }, [authReady, uid, userPhone, userEmail, isWorkerRoute, isAdmin, handymanJobsRetryKey]);

  const openJobsKey = handymanJobs
    .filter((j) => {
      const st = String(j.status || '').trim().toLowerCase();
      return (
        st !== 'cancelled' &&
        st !== 'released' &&
        st !== 'disputed' &&
        st !== 'completed_awaiting_release' &&
        st !== 'in_progress' &&
        st !== 'escrow_confirmed' &&
        st !== 'bid_accepted_awaiting_escrow' &&
        st !== 'confirmed' &&
        !isJobTimeExpired(j)
      );
    })
    .map((j) => j.jobId)
    .sort()
    .join('|');

  useEffect(() => {
    if (!authReady || !uid || isAdminRoute || isWorkerRoute || !openJobsKey) {
      setPendingChatOffersByJob({});
      setPendingChatOfferAmountsByJob({});
      return;
    }
    const jobIds = openJobsKey.split('|').filter(Boolean);
    const unsubs = jobIds.map((jobId) =>
      subscribeJobChatUnreadSummary(jobId, uid, (summary) => {
        setPendingChatOffersByJob((prev) => {
          if ((prev[jobId] || 0) === summary.pendingOffersCount) {
            return prev;
          }
          return { ...prev, [jobId]: summary.pendingOffersCount };
        });
        setPendingChatOfferAmountsByJob((prev) => {
          const nextAmt = summary.latestPendingOfferAmount || 0;
          if ((prev[jobId] || 0) === nextAmt) {
            return prev;
          }
          return { ...prev, [jobId]: nextAmt };
        });
      })
    );
    return () => {
      unsubs.forEach((u) => u());
    };
  }, [authReady, uid, isAdminRoute, isWorkerRoute, openJobsKey]);

  useEffect(() => {
    if (!authReady || !uid || (activeTab !== 'bookings' && activeTab !== 'profile')) return;
    let cancelled = false;
    const effectiveUid = auth.currentUser?.uid || uid;
    const normalizedPhone = getAuthenticatedCustomerPhone(auth.currentUser, userPhone);
    void fetchCustomerServiceJobsFromServer(effectiveUid, normalizedPhone, userEmail)
      .then((serverJobs) => {
        if (cancelled || serverJobs.length === 0) return;
        setHandymanJobs((prev) => {
          const byKey = new Map<string, ServiceJobRequest>();
          [...serverJobs, ...prev].forEach((j) => {
            const dedupKey =
              j.referenceCode && j.referenceCode !== 'LTJ-0000'
                ? j.referenceCode
                : j.jobId;
            const existing = byKey.get(dedupKey);
            if (!existing || (existing.photos.length === 0 && j.photos.length > 0)) {
              byKey.set(dedupKey, j);
            }
          });
          return applyCustomerReleaseOverrides(
            Array.from(byKey.values()).sort((a, b) =>
              b.createdAt > a.createdAt ? 1 : -1
            )
          );
        });
      })
      .catch((err) => {
        console.error('[App] Customer service jobs server refresh failed:', err);
      });
    return () => {
      cancelled = true;
    };
  }, [authReady, uid, userPhone, userEmail, activeTab]);

  const handleHandymanJobCreated = (verifiedJob: ServiceJobRequest) => {
    if (
      verifiedJob.status === 'released' ||
      verifiedJob.escrowStatus === 'released' ||
      (typeof verifiedJob.customerRating === 'number' && verifiedJob.customerRating >= 1) ||
      Boolean(verifiedJob.feedbackSubmittedAt)
    ) {
      const prevOv = releasedJobOverridesRef.current.get(verifiedJob.jobId) || {};
      releasedJobOverridesRef.current.set(verifiedJob.jobId, {
        ...prevOv,
        ...(verifiedJob.status === 'released' || verifiedJob.escrowStatus === 'released'
          ? {
              status: 'released',
              escrowStatus: 'released',
              customerConfirmedAt: verifiedJob.customerConfirmedAt || prevOv.customerConfirmedAt,
              releasedAt: verifiedJob.releasedAt || prevOv.releasedAt,
            }
          : {}),
        ...(typeof verifiedJob.customerRating === 'number' && verifiedJob.customerRating >= 1
          ? { customerRating: verifiedJob.customerRating }
          : {}),
        ...(verifiedJob.customerReview ? { customerReview: verifiedJob.customerReview } : {}),
        ...(verifiedJob.feedbackSubmittedAt
          ? { feedbackSubmittedAt: verifiedJob.feedbackSubmittedAt }
          : {}),
      });
    }
    setHandymanJobs((prev) => {
      const dedupKey = verifiedJob.referenceCode || verifiedJob.jobId;
      return applyCustomerReleaseOverrides([
        verifiedJob,
        ...prev.filter((j) => (j.referenceCode || j.jobId) !== dedupKey),
      ]);
    });
    setHandymanJobsError('');
    setHandymanJobsLoading(false);
  };

  useEffect(() => {
    const unsubscribeAlarm = subscribeOrderAlarmState((playing) => {
      setIsOrderAlarmRinging(playing);
    });
    return () => {
      unsubscribeAlarm();
      stopNewOrderAlarm();
    };
  }, []);

  // Strictly synchronize Admin-only audio and push authorization with live auth role
  useEffect(() => {
    const strictAdmin = Boolean(authReady && uid && isAdmin && !forceAdminPrompt);
    setAdminAudioAuthorized(strictAdmin);
    setAdminPushAuthorized(strictAdmin);
    if (!strictAdmin) {
      stopNewOrderAlarm();
      setUnseenOrders([]);
      setNewWorkerAlert(null);
    }
  }, [authReady, uid, isAdmin, forceAdminPrompt]);

  // Unlock Mobile Chrome audio channel on any user tap when signed in as Admin
  useEffect(() => {
    if (!authReady || !uid || !isAdmin || forceAdminPrompt) return;
    const handleUnlock = () => {
      unlockAdminAudio();
    };
    window.addEventListener('pointerdown', handleUnlock, { passive: true });
    window.addEventListener('touchstart', handleUnlock, { passive: true });
    window.addEventListener('keydown', handleUnlock, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', handleUnlock);
      window.removeEventListener('touchstart', handleUnlock);
      window.removeEventListener('keydown', handleUnlock);
    };
  }, [authReady, uid, isAdmin, forceAdminPrompt]);

  // Listen for Service Worker notification clicks strictly for verified Admin sessions
  useEffect(() => {
    if (!authReady || !uid || !isAdmin || forceAdminPrompt) return;
    return subscribeServiceWorkerNotifications(
      (payload) => {
        if (payload.bookingId) {
          stopNewOrderAlarm();
          setUnseenOrders((prev) => prev.filter((item) => item.id !== payload.bookingId));
          setDeepLinkOrderId(payload.bookingId);
          setDeepLinkSection('bookings');
          setForceAdminPrompt(false);
          window.location.hash = `#admin?orderId=${encodeURIComponent(payload.bookingId)}`;
          setIsAdminRoute(true);
          setIsWorkerRoute(false);
        } else if (payload.workerUid || payload.alertType === 'new_worker') {
          setDeepLinkSection('workers');
          setForceAdminPrompt(false);
          window.location.hash = '#admin?tab=workers';
          setIsAdminRoute(true);
          setIsWorkerRoute(false);
        } else {
          setForceAdminPrompt(false);
          window.location.hash = '#admin';
          setIsAdminRoute(true);
          setIsWorkerRoute(false);
        }
      },
      (pushEvent) => {
        if (!isAdmin || !bgNotificationsEnabled) return;
        if (pushEvent.alertType === 'new_worker') {
          if (isAdminSoundEnabled()) {
            void playNewWorkerSound();
          }
        } else if (isAdminSoundEnabled()) {
          startNewOrderAlarm();
        }
      }
    );
  }, [authReady, uid, isAdmin, forceAdminPrompt, bgNotificationsEnabled]);

  // Keep FCM + Push listener initialized globally for signed-in Admin even outside #admin
  useEffect(() => {
    if (!authReady || !uid || !isAdmin) return;
    if (!bgNotificationsEnabled && !isAdminRoute) return;
    let active = true;
    void initializeAdminPushNotifications({
      adminUid: uid,
      requestPermission: false,
      onForegroundMessage: (payload) => {
        if (!active || !bgNotificationsEnabled) return;
        const data = payload.data || {};
        if (data.type === 'new_worker') {
          if (isAdminSoundEnabled()) {
            void playNewWorkerSound();
          }
        } else if (isAdminSoundEnabled()) {
          startNewOrderAlarm(data.referenceCode || undefined);
        }
      },
    });
    return () => {
      active = false;
    };
  }, [authReady, uid, isAdmin, isAdminRoute, bgNotificationsEnabled]);

  // Keep Admin Bookings & Workers live globally when Background Notifications are ON or Admin Panel is open
  useEffect(() => {
    const ownerUnverified = Boolean(
      auth.currentUser &&
        isOwnerAdminEmail(auth.currentUser.email) &&
        !auth.currentUser.emailVerified
    );
    if (
      !authReady ||
      !uid ||
      !isAdmin ||
      ownerUnverified ||
      (!isAdminRoute && !bgNotificationsEnabled)
    ) {
      bookingsSeededRef.current = false;
      workersSeededRef.current = false;
      knownBookingIdsRef.current.clear();
      knownWorkerUidsRef.current.clear();
      setAdminBookingsLoading(false);
      setWorkersLoading(false);
      setAdminServiceJobs([]);
      return;
    }

    setAdminBookingsLoading(true);
    setWorkersLoading(true);

    const unsubscribeAdminJobs = subscribeAllServiceJobsForAdmin(
      (jobs) => {
        setAdminServiceJobs(jobs);
      },
      (err) => {
        console.warn('[App] Admin service jobs subscribe error:', err);
        showQueryErrorToast(
          `Service jobs access denied or failed: ${extractFirestoreErrorMessage(err)}`
        );
      }
    );

    const unsubscribeAdmin = subscribeAllBookingsAdmin(
      (records) => {
        setAdminBookings(records);
        setAdminBookingsLoading(false);

        if (!bookingsSeededRef.current) {
          bookingsSeededRef.current = true;
          records.forEach((b) => knownBookingIdsRef.current.add(b.id));
          return;
        }

        const newlyArrived: BookingRecord[] = [];
        records.forEach((b) => {
          if (!knownBookingIdsRef.current.has(b.id)) {
            knownBookingIdsRef.current.add(b.id);
            newlyArrived.push(b);
          }
        });

        if (newlyArrived.length === 0) return;

        setUnseenOrders((prev) => {
          const existingIds = new Set(prev.map((item) => item.id));
          const uniqueNew = newlyArrived.filter((item) => !existingIds.has(item.id));
          return [...uniqueNew, ...prev];
        });

        const latestOrder = newlyArrived[0];
        if (isAdminSoundEnabled()) {
          startNewOrderAlarm(`${latestOrder.referenceCode} · ${latestOrder.serviceName}`);
        }

        if (bgNotificationsEnabled) {
          void showAdminPushNotification({
            title: `NEW ORDER RECEIVED · ${latestOrder.referenceCode}`,
            body: `${latestOrder.serviceName} (${formatPKR(latestOrder.price)}) — ${
              latestOrder.customerName || 'Customer'
            } · ${latestOrder.date} ${latestOrder.timeSlot}`,
            tag: `lahoretask-order-${latestOrder.id}`,
            bookingId: latestOrder.id,
            type: 'new_order',
          });
        }
      },
      (err) => {
        setAdminBookingsLoading(false);
        setAdminBookings([]);
        showQueryErrorToast(
          `Bookings list access denied or failed: ${extractFirestoreErrorMessage(err)}`
        );
      }
    );

    const unsubscribeWorkers = subscribeWorkersAdmin(
      (workers) => {
        setWorkersList(workers);
        setWorkersLoading(false);

        if (!workersSeededRef.current) {
          workersSeededRef.current = true;
          workers.forEach((w) => knownWorkerUidsRef.current.add(w.uid));
          return;
        }

        const newlyJoined: WorkerProfile[] = [];
        workers.forEach((w) => {
          if (!knownWorkerUidsRef.current.has(w.uid)) {
            knownWorkerUidsRef.current.add(w.uid);
            newlyJoined.push(w);
          }
        });

        if (newlyJoined.length === 0) return;
        if (Date.now() < suppressWorkerAlertUntilRef.current) return;

        const latestWorker = newlyJoined[0];
        setNewWorkerAlert(latestWorker);
        if (isAdminSoundEnabled()) {
          void playNewWorkerSound();
        }

        if (bgNotificationsEnabled) {
          void showAdminPushNotification({
            title: 'New Partner Joined / Applied · LahoreTask',
            body: `${latestWorker.name} (${latestWorker.specialty || 'Specialist'} · ${
              latestWorker.area || 'Lahore'
            })`,
            tag: `lahoretask-worker-${latestWorker.uid}`,
            workerUid: latestWorker.uid,
            type: 'new_worker',
          });
        }
      },
      (err) => {
        setWorkersLoading(false);
        setWorkersList([]);
        showQueryErrorToast(
          `Workers list access denied or failed: ${extractFirestoreErrorMessage(err)}`
        );
      }
    );

    return () => {
      unsubscribeAdmin();
      unsubscribeWorkers();
      unsubscribeAdminJobs();
    };
  }, [authReady, uid, isAdmin, isAdminRoute, bgNotificationsEnabled]);

  const isVerifiedWorkerDoc = isWorkerProfileApproved(workerProfile);
  const isPartnerHintForUser = Boolean(uid && isCachedVerifiedPartnerUid(uid));
  const isPartnerForNav = isVerifiedWorkerDoc || isPartnerHintForUser;
  const isAuthorizedWorker = isVerifiedWorkerDoc;
  useEffect(() => {
    if (!authReady || !uid || !isWorkerRoute || isAdmin || isFirestoreWorkerApproved) {
      return;
    }
    let cancelled = false;
    const effectiveUid = auth.currentUser?.uid || uid;
    void getMyWorkerApplication(effectiveUid)
      .then((app) => {
        if (cancelled) return;
        setWorkerApplication(app);
        setWorkerLookupSettled(true);
        if (isWorkerProfileApproved(app)) {
          setIsFirestoreWorkerApproved(true);
          setCachedVerifiedPartnerUid(effectiveUid);
          setWorkerProfile(app);
        } else {
          setCachedVerifiedPartnerUid(null);
        }
      })
      .catch((err) => {
        if (!cancelled) setWorkerLookupSettled(true);
        console.error('[App] Worker route direct UID verification failed:', err);
      });
    return () => {
      cancelled = true;
    };
  }, [authReady, uid, isWorkerRoute, isAdmin, isFirestoreWorkerApproved]);

  // Refresh latest partner application status from workers/{uid} whenever Profile opens
  useEffect(() => {
    if (!authReady || !uid || isWorkerRoute || isAdminRoute || activeTab !== 'profile') {
      return;
    }
    let cancelled = false;
    const effectiveUid = auth.currentUser?.uid || uid;
    void getMyWorkerApplication(effectiveUid)
      .then((app) => {
        if (cancelled) return;
        const approved = isWorkerProfileApproved(app);
        setWorkerApplication(app);
        setIsFirestoreWorkerApproved(approved);
        setWorkerProfile(approved ? app : null);
        if (approved || typeof navigator === 'undefined' || navigator.onLine !== false) {
          setCachedVerifiedPartnerUid(approved ? effectiveUid : null);
        }
        setWorkerLookupSettled(true);
      })
      .catch(() => {
        // Keep existing state silently on transient network error
      });
    return () => {
      cancelled = true;
    };
  }, [authReady, uid, isWorkerRoute, isAdminRoute, activeTab]);

  // Guard #worker route: redirect regular customer accounts (no partner record) to My Bookings
  useEffect(() => {
    if (!authReady || !uid || !isWorkerRoute || !workerLookupSettled || isAdmin) {
      return;
    }
    if (
      !isWorkerProfileApproved(workerApplication) &&
      !hasSubmittedPartnerDocuments(workerApplication)
    ) {
      try {
        window.location.hash = '';
      } catch {
        // ignore
      }
      window.history.replaceState(
        ROOT_NAV_SNAPSHOT,
        '',
        window.location.pathname + window.location.search
      );
      setIsWorkerRoute(false);
      setPublicPage('home');
      setActiveTab('bookings');
    }
  }, [authReady, uid, isWorkerRoute, workerLookupSettled, isAdmin, workerApplication]);
  useEffect(() => {
    const shouldLoadForPartnerHomeOrProfile = isVerifiedWorkerDoc && !isAdmin;
    if (
      !authReady ||
      !uid ||
      (!shouldLoadForPartnerHomeOrProfile &&
        (!isWorkerRoute || (!isAdmin && !isFirestoreWorkerApproved)))
    ) {
      setWorkerBookingsLoading(false);
      return;
    }
    setWorkerBookingsLoading(true);
    const effectiveUid = auth.currentUser?.uid || uid;
    const unsubscribeWorker =
      isAdmin && !isVerifiedWorkerDoc
        ? subscribeAllBookingsAdmin(
            (records) => {
              setWorkerBookings(records);
              setWorkerBookingsLoading(false);
            },
            (err) => {
              setWorkerBookingsLoading(false);
              console.error('[App] admin-view partner bookings listener error:', err);
              showQueryErrorToast(
                language === 'ur'
                  ? 'Partner bookings load nahi hue, dobara koshish karein.'
                  : 'Could not load partner bookings. Please try again.'
              );
            }
          )
        : subscribeWorkerBookings(
            effectiveUid,
            (records) => {
              setWorkerBookings(records);
              setWorkerBookingsLoading(false);
            },
            (err) => {
              setWorkerBookingsLoading(false);
              console.error('[App] partner bookings listener error:', err);
              showQueryErrorToast(
                language === 'ur'
                  ? 'Jobs load nahi hue, dobara koshish karein.'
                  : 'Could not load jobs. Please try again.'
              );
            },
            workerProfile?.phone || userPhone
          );

    return unsubscribeWorker;
  }, [authReady, uid, isWorkerRoute, isAdmin, isFirestoreWorkerApproved, isVerifiedWorkerDoc, workerProfile?.phone, userPhone]);

  useEffect(() => {
    if (!authReady || !uid || !isVerifiedWorkerDoc || isAdmin) {
      setPartnerAcceptedJobsLoading(false);
      return;
    }
    setPartnerAckReleasedIds(readPartnerAckReleasedIds(uid));
    setPartnerAcceptedJobsLoading(true);
    const effectiveUid = auth.currentUser?.uid || uid;
    const unsub = subscribePartnerAcceptedServiceJobs(
      effectiveUid,
      (jobs) => {
        setPartnerAcceptedJobs(jobs);
        setPartnerAcceptedJobsLoading(false);
      },
      (err) => {
        console.error('[App] partner accepted jobs listener error:', err);
        setPartnerAcceptedJobsLoading(false);
      },
      workerProfile?.phone || userPhone
    );
    return unsub;
  }, [authReady, uid, isVerifiedWorkerDoc, isAdmin, workerProfile?.phone, userPhone]);

  const handleRoleAuthenticated = ({
    role,
    phone,
    fullName,
  }: {
    role: ActiveSessionRole;
    phone?: string;
    fullName?: string;
  }) => {
    pendingLoginOriginRef.current = role;
    setStoredActiveRole(role);
    if (fullName || phone) {
      pendingSignupMetaRef.current = {
        fullName: fullName || '',
        phone: phone || '',
      };
    }
  };

  const handleCompleteProfileSave = async ({
    fullName,
    phone,
  }: {
    fullName: string;
    phone: string;
  }): Promise<void> => {
    if (!user) return;
    const fbUser = auth.currentUser;
    const mergedEmail = (
      fbUser?.email && !isSyntheticTestEmail(fbUser.email)
        ? fbUser.email
        : user.email || ''
    ).trim();
    const mergedAvatar = (
      user.avatarUrl && user.avatarUrl.startsWith('data:image/')
        ? user.avatarUrl
        : fbUser?.photoURL || user.avatarUrl || ''
    ).trim();

    const saved = await saveUserProfile({
      ...user,
      fullName: fullName.trim(),
      phone: normalizePkPhoneTo03(phone) || phone.trim(),
      email: mergedEmail,
      avatarUrl: mergedAvatar,
    });
    setUser(saved);
    setFirestoreBannerError('');

    const isPartnerRole = isWorkerRoute || isRentalPartnerRoute;

    if (isPartnerRole && !isAdmin) {
      if (workerApplication) {
        const approved = isWorkerProfileApproved(workerApplication);
        setIsFirestoreWorkerApproved(approved);
        setCachedVerifiedPartnerUid(approved ? saved.id : null);
        setWorkerProfile(approved ? workerApplication : null);
      }
      setStoredActiveRole('partner');
      if (!isRentalPartnerRoute) {
        window.location.hash = '#worker';
        setIsAdminRoute(false);
        setIsRentalPartnerRoute(false);
        setIsWorkerRoute(true);
      }
    } else {
      setStoredActiveRole('customer');
      if (isWorkerRoute || isRentalPartnerRoute) {
        exitSpecialRoute();
      }
      const pendingDraft =
        restoredHandymanDraft ||
        pendingHandymanDraftRef.current ||
        readPendingLoginBookingDraft();
      if (pendingDraft) {
        pendingHandymanDraftRef.current = null;
        setRestoredHandymanDraft(pendingDraft);
        setSelectedCategoryId(pendingDraft.categoryId || 'handyman');
      } else {
        setSelectedCategoryId(null);
      }
      setPublicPage('home');
      setActiveTab('home');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const handleSignOut = async () => {
    clearStoredActiveRole();
    setCachedVerifiedPartnerUid(null);
    clearPendingLoginBookingDraft();
    writeStoredActiveCategoryId(null);
    lastAuthUidRef.current = null;
    didAutoRoutePartnerForUidRef.current = null;
    setWorkerLookupSettled(false);
    pendingLoginOriginRef.current = null;
    pendingPostLoginTabRef.current = null;
    pendingSignupMetaRef.current = null;
    pendingHandymanDraftRef.current = null;
    setRestoredHandymanDraft(null);
    setFirestoreBannerError('');
    setAdminAudioAuthorized(false);
    setAdminPushAuthorized(false);
    stopNewOrderAlarm();
    setUnseenOrders([]);
    setNewWorkerAlert(null);
    knownBookingIdsRef.current.clear();
    knownWorkerUidsRef.current.clear();
    bookingsSeededRef.current = false;
    workersSeededRef.current = false;
    pendingProviderDraftRef.current = null;
    pendingBookingDraftRef.current = null;
    setBookingModal({ isOpen: false, service: null, category: null });
    setPendingBookingLabel(null);
    setAuthPromptInitialMode('choice');
    setIsAuthPromptOpen(false);
    setSubmittedProviderRecord(null);
    setProviderUploadError('');
    setPreservedProviderDraft(null);
    setProviderAuthStep('form');
    setIsLoginProviderOpen(false);
    setIsProviderModalOpen(false);
    setBookings([]);
    setHandymanJobs([]);
    setHandymanJobsError('');
    setAdminServiceJobs([]);
    setUser(null);
    setWorkerProfile(null);
    setIsFirestoreWorkerApproved(false);
    setWorkerApplication(null);
    setIsAdmin(false);
    // Forget old Partner/Admin/Rental route on Sign Out so it never auto-opens Partner page
    exitSpecialRoute();
    await signOut(auth).catch(() => undefined);
    setSelectedCategoryId(null);
    setPublicPage('home');
    setActiveTab('home');
  };

  const handleClearCategory = () => {
    if (
      isNavSnapshot(window.history.state) &&
      window.history.state.selectedCategoryId &&
      !window.history.state.isBookingOpen &&
      !window.history.state.isProviderModalOpen
    ) {
      window.history.back();
      return;
    }
    setSelectedCategoryId(null);
  };

  const handleOpenSignIn = (
    targetTabAfterLogin?: AppTab,
    initialModeOverride: 'choice' | 'customer-login' | 'partner-login' = 'choice'
  ) => {
    if (isWorkerRoute || isRentalPartnerRoute || isAdminRoute) {
      exitSpecialRoute();
    }
    pendingBookingDraftRef.current = null;
    pendingPostLoginTabRef.current = targetTabAfterLogin || null;
    setBookingModal({ isOpen: false, service: null, category: null });
    setPendingBookingLabel(
      targetTabAfterLogin === 'bookings'
        ? language === 'ur'
          ? 'Aap Ki Bookings Dekhein'
          : 'View Your Booking History'
        : null
    );
    if (initialModeOverride === 'customer-login') {
      setStoredActiveRole('customer');
    }
    setAuthPromptInitialMode(initialModeOverride);
    setAuthPromptOpenSignal((prev) => prev + 1);
    setIsAuthPromptOpen(true);
  };

  const handleOpenBooking = (
    service: SubService | null,
    category: ServiceCategory | null,
    preferredWorkerName?: string
  ) => {
    if (isComingSoonCategory(category?.id ?? service?.categoryId)) {
      return;
    }
    refreshActiveWorkers();
    // Top-level "Book Now" (no specific service/category/worker yet) opens a fresh booking form (keeping only name/phone prefilled).
    if (!service && !category && !preferredWorkerName) {
      setStoredActiveRole('customer');
      clearStoredHandymanFormDraft('handyman');
      clearPendingLoginBookingDraft();
      pendingHandymanDraftRef.current = null;
      setRestoredHandymanDraft(null);
      setFreshHandymanFormSignal((prev) => prev + 1);
      setIsPrivacyOpen(false);
      setPublicPage('home');
      setActiveTab('home');
      writeStoredActiveCategoryId('handyman');
      setSelectedCategoryId('handyman');
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    if (!user) {
      pendingBookingDraftRef.current = { service, category, workerName: preferredWorkerName };
      setPendingBookingLabel(
        service
          ? `${language === 'ur' ? service.romanName : service.name} · ${formatPKR(
              service.price,
              language === 'ur' ? service.romanPriceUnit ?? service.priceUnit : service.priceUnit
            )}`
          : preferredWorkerName
          ? language === 'ur'
            ? `${preferredWorkerName} ke sath booking`
            : `Booking with ${preferredWorkerName}`
          : language === 'ur'
          ? 'LahoreTask Khidmat'
          : 'LahoreTask Service'
      );
      setAuthPromptInitialMode('customer-login');
      setAuthPromptOpenSignal((prev) => prev + 1);
      setIsAuthPromptOpen(true);
      return;
    }
    setBookingModal({ isOpen: true, service, category, workerName: preferredWorkerName });
  };

  const openPrivacyPolicy = (section: PolicySectionId = 'privacy') => {
    setActivePolicySection(section);
    setIsPrivacyOpen(true);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const closePrivacyPolicy = () => {
    if (isNavSnapshot(window.history.state) && window.history.state.isPrivacyOpen) {
      window.history.back();
      return;
    }
    setIsPrivacyOpen(false);
    if (getPolicySectionFromLocation()) {
      window.history.replaceState(ROOT_NAV_SNAPSHOT, '', '/');
    }
  };

  const handleNavigateSection = (section: PublicSectionTarget) => {
    setIsPrivacyOpen(false);
    setSelectedCategoryId(null);
    setActiveTab('home');
    if (section === 'about-section') {
      setPublicPage('about');
    } else if (section === 'contact-section') {
      setPublicPage('contact');
    } else {
      setPublicPage('home');
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleConfirmBooking = async (payload: CreateBookingPayload): Promise<BookingRecord> => {
    if (!user) {
      throw new Error(
        language === 'ur'
          ? 'Booking pakki karne ke liye pehle login karein.'
          : 'You must be signed in to confirm a booking.'
      );
    }
    return createBookingRecord(user.id, payload);
  };

  const handleCancelBooking = async (bookingId: string): Promise<void> => {
    await cancelBookingRecord(bookingId);
  };

  const handleCancelHandymanJob = async (jobId: string): Promise<void> => {
    await customerCancelOpenJob(jobId);
    setHandymanJobs((prev) =>
      prev.map((j) => (j.jobId === jobId ? { ...j, status: 'cancelled' } : j))
    );
  };

  const handleDeleteHandymanJob = async (
    jobId: string
  ): Promise<'deleted' | 'cancelled'> => {
    const res = await customerDeleteOpenJob(jobId);
    if (res === 'deleted') {
      setHandymanJobs((prev) => prev.filter((j) => j.jobId !== jobId));
    } else {
      setHandymanJobs((prev) =>
        prev.map((j) => (j.jobId === jobId ? { ...j, status: 'cancelled' } : j))
      );
    }
    return res;
  };

  const handleSubmitFeedback = async (
    bookingId: string,
    rating: number,
    review: string
  ): Promise<void> => {
    await submitCustomerFeedback(bookingId, rating, review);
  };

  const handleUpdateWorkerProgress = async (
    bookingId: string,
    progress: WorkerProgress
  ): Promise<void> => {
    await updateWorkerProgress(bookingId, progress);
  };

  const handleAdminUpdateBooking = async (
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
  ): Promise<void> => {
    await adminUpdateBookingRecord(bookingId, updates);
  };

  const handleSaveProfile = async (updated: UserProfile): Promise<void> => {
    try {
      const saved = await saveUserProfile(updated);
      setUser(saved);
      setFirestoreBannerError('');
    } catch (err) {
      console.error('[App] handleSaveProfile failed:', err);
      const simpleMsg =
        language === 'ur'
          ? 'Profile save nahi hui, dobara koshish karein.'
          : 'Could not save profile. Please try again.';
      setFirestoreBannerError(simpleMsg);
      throw new Error(simpleMsg);
    }
  };

  const handleSubmitProviderApplication = async (
    draft: ProviderDraft
  ): Promise<WorkerProfile> => {
    if (!user) {
      throw new Error(
        language === 'ur'
          ? 'Partner darkhwast jama karne ke liye pehle login karein.'
          : 'Please sign in first to submit your partner application.'
      );
    }
    setProviderUploadError('');
    const uploadedCnic = await uploadWorkerCnicImages(
      user.id,
      draft.cnicFrontUrl ? null : draft.cnicFrontFile,
      draft.cnicBackUrl ? null : draft.cnicBackFile,
      draft.selfieUrl ? null : draft.selfieFile
    );
    const saved = await registerAsWorkerSelf(user.id, {
      name: draft.name,
      phone: draft.phone,
      specialty: draft.specialty,
      area: draft.area,
      cnicNumber: draft.cnicNumber,
      payoutWallet: draft.payoutWallet,
      cnicFrontUrl: draft.cnicFrontUrl || uploadedCnic.cnicFrontUrl,
      cnicBackUrl: draft.cnicBackUrl || uploadedCnic.cnicBackUrl,
      selfieUrl: draft.selfieUrl || uploadedCnic.selfieUrl,
      selfieSource: draft.selfieSource,
    });
    setPreservedProviderDraft(null);
    setWorkerApplication(saved);
    setWorkerProfile(saved.active ? saved : null);
    return saved;
  };

  const handleSetWorkerApproval = async (
    worker: WorkerProfile,
    status: WorkerVerificationStatus,
    rejectReason?: string
  ): Promise<void> => {
    const isActive = status === 'Verified & Active';
    const nextRejectReason = isActive ? undefined : rejectReason;
    await setWorkerApprovalStatus(worker, status, { rejectReason });

    setWorkersList((prev) =>
      prev.map((item) =>
        item.uid === worker.uid || (worker.docId && item.docId === worker.docId)
          ? {
              ...item,
              active: isActive,
              verified: isActive,
              status,
              rejectReason: nextRejectReason,
            }
          : item
      )
    );

    setActiveWorkers((prev) => {
      if (!isActive) {
        return prev.filter((item) => item.uid !== worker.uid);
      }
      const existing = prev.find((item) => item.uid === worker.uid);
      const updatedActive: ActiveWorkerOption = existing
        ? {
            ...existing,
            name: worker.name || existing.name,
            phone: worker.phone ?? existing.phone,
            specialty: worker.specialty ?? existing.specialty,
            area: worker.area ?? existing.area,
            active: true,
            verified: true,
          }
        : {
            uid: worker.uid,
            name: worker.name,
            phone: worker.phone,
            specialty: worker.specialty,
            area: worker.area,
            active: true,
            verified: true,
          };
      return existing
        ? prev.map((item) => (item.uid === worker.uid ? updatedActive : item))
        : [...prev, updatedActive];
    });

    if (workerApplication && workerApplication.uid === worker.uid) {
      const updated: WorkerProfile = {
        ...workerApplication,
        active: isActive,
        verified: isActive,
        status,
        rejectReason: nextRejectReason,
      };
      setWorkerApplication(updated);
      setWorkerProfile(isActive ? updated : null);
    }
  };

  const handleOrderSeen = (orderId?: string) => {
    stopNewOrderAlarm();
    if (!orderId) {
      setUnseenOrders([]);
      return;
    }
    setUnseenOrders((prev) => prev.filter((item) => item.id !== orderId));
  };

  const handleOpenOrderFromAlert = (order: BookingRecord) => {
    handleOrderSeen(order.id);
    setDeepLinkOrderId(order.id);
    setDeepLinkSection('bookings');
    setForceAdminPrompt(false);
    window.location.hash = `#admin?orderId=${encodeURIComponent(order.id)}`;
    setIsAdminRoute(true);
    setIsWorkerRoute(false);
    setIsRentalPartnerRoute(false);
  };

  const handleToggleBackgroundNotifications = async (enabled: boolean) => {
    unlockAdminAudio();
    setBgNotificationsEnabled(enabled);
    setBackgroundNotificationsEnabled(enabled);
    if (enabled && uid) {
      const result = await initializeAdminPushNotifications({
        adminUid: uid,
        requestPermission: getAdminNotificationPermission() === 'default',
      });
      if (result.permission === 'granted') {
        void playTestOrderDing();
        void showAdminPushNotification({
          title: 'Background Notifications Active · LahoreTask',
          body: 'You will receive WhatsApp-style order alerts even when outside Admin Panel or app is minimized.',
          tag: 'lahoretask-bg-enabled',
          url: '/#admin',
          type: 'test',
          force: true,
        });
      }
      return result;
    }
    return null;
  };

  // One-time customer floating toast notifications (placed before all early returns to preserve Hook order)
  useEffect(() => {
    if (!authReady || !uid || isAdminRoute || isWorkerRoute || isRentalPartnerRoute) return;
    if (bookingsLoading && handymanJobsLoading) return;

    const isUr = language === 'ur';
    const recentCutoffMs = Date.now() - 12 * 60 * 60 * 1000;
    const allCompletedKeysToSeed: string[] = [];
    const candidateEvents: Array<{
      key: string;
      toast: FloatingToastPayload;
      sortMs: number;
    }> = [];

    const openBookingFromToast = (
      source: 'service_job' | 'booking',
      targetId: string,
      targetModal: 'details' | 'otp' | 'chat_offers' | 'rate'
    ) => {
      setIsPrivacyOpen(false);
      writeStoredActiveCategoryId(null);
      setSelectedCategoryId(null);
      setBookingDeepLinkAction({
        nonce: Date.now(),
        source,
        targetId,
        targetModal,
      });
      setActiveTab('bookings');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    };

    handymanJobs.forEach((job) => {
      const st = String(job.status || '').trim().toLowerCase();
      if (st === 'cancelled' || st === 'disputed') return;
      const ref = job.referenceCode || job.jobId;
      const title = (job.issueTitle || job.subCategoryTitle || 'Service').trim();
      const activityMs = parseTimeMs(
        job.updatedAt || job.releasedAt || job.completeOtpVerifiedAt || job.startOtpVerifiedAt || job.createdAt
      );

      // 1. Booking confirmed / payment verified (not yet started/completed)
      if (
        isJobEscrowConfirmed(job) &&
        st !== 'in_progress' &&
        st !== 'completed_awaiting_release' &&
        st !== 'released' &&
        st !== 'completed'
      ) {
        const key = `c:confirmed:${job.jobId}`;
        if (!hasSeenToastEvent(uid, key)) {
          candidateEvents.push({
            key,
            sortMs: activityMs,
            toast: {
              id: key,
              tone: 'emerald',
              title: isUr ? 'Booking Confirm' : 'Booking Confirmed',
              message: isUr
                ? `${ref} payment verify ho gayi — aapki booking confirm hai!`
                : `Payment verified! Booking ${ref} (${title}) is confirmed.`,
              actionLabel: isUr ? 'Dekhein' : 'View',
              onAction: () => openBookingFromToast('service_job', job.jobId, 'details'),
            },
          });
        }
      }

      // 2. Worker started work
      if (st === 'in_progress') {
        const key = `c:started:${job.jobId}`;
        if (!hasSeenToastEvent(uid, key)) {
          if (activityMs === 0 || activityMs >= recentCutoffMs) {
            const partnerName = job.acceptedPartnerName || job.workerName || (isUr ? 'Partner' : 'Worker');
            candidateEvents.push({
              key,
              sortMs: activityMs,
              toast: {
                id: key,
                tone: 'sky',
                title: isUr ? 'Kaam Shuru' : 'Work Started',
                message: isUr
                  ? `${partnerName} ne ${ref} par kaam shuru kar diya hai.`
                  : `${partnerName} started work on ${ref}.`,
                actionLabel: isUr ? 'Dekhein' : 'View',
                onAction: () => openBookingFromToast('service_job', job.jobId, 'details'),
              },
            });
          } else {
            allCompletedKeysToSeed.push(key);
          }
        }
      }

      // 3. Worker completed work
      if (st === 'completed_awaiting_release' || st === 'released' || st === 'completed') {
        const key = `c:completed:${job.jobId}`;
        if (!hasSeenToastEvent(uid, key)) {
          if (activityMs === 0 || activityMs >= recentCutoffMs) {
            candidateEvents.push({
              key,
              sortMs: activityMs,
              toast: {
                id: key,
                tone: 'emerald',
                title: isUr ? 'Kaam Mukammal' : 'Job Completed',
                message: isUr
                  ? `${ref} kaam mukammal ho gaya hai!`
                  : `Work completed on ${ref} (${title}).`,
                actionLabel: isUr ? 'Dekhein' : 'View',
                onAction: () => openBookingFromToast('service_job', job.jobId, 'details'),
              },
            });
          } else {
            allCompletedKeysToSeed.push(key);
          }
        }
      }

      // 4. New offer received on open pending job
      const isPendingOfferable =
        !isJobEscrowConfirmed(job) &&
        st !== 'bid_accepted_awaiting_escrow' &&
        st !== 'payment_waiting' &&
        st !== 'in_progress' &&
        st !== 'completed_awaiting_release' &&
        st !== 'released' &&
        st !== 'completed' &&
        !isJobTimeExpired(job);
      if (isPendingOfferable) {
        const offerCount = Math.max(
          pendingChatOffersByJob[job.jobId] || 0,
          job.bidsCount || 0,
          isRateSentStatus(job.status) ? 1 : 0
        );
        if (offerCount > 0) {
          const key = `c:offer:${job.jobId}:${offerCount}`;
          if (!hasSeenToastEvent(uid, key)) {
            candidateEvents.push({
              key,
              sortMs: activityMs,
              toast: {
                id: key,
                tone: 'gold',
                title: isUr ? 'Nayi Offer Aayi' : 'New Offer Received',
                message: isUr
                  ? `${ref} (${title}) ke liye ${offerCount} offer aayi hai.`
                  : `New offer received on ${ref} (${title}).`,
                actionLabel: isUr ? 'Offer Dekhein' : 'View Offer',
                onAction: () => openBookingFromToast('service_job', job.jobId, 'chat_offers'),
              },
            });
          }
        }
      }
    });

    bookings.forEach((b) => {
      if (b.status === 'Cancelled') return;
      const ref = b.referenceCode || b.id;
      const activityMs = parseTimeMs(b.workerUpdatedAt || b.createdAt);

      if (b.status === 'Upcoming' && b.paymentStatus === 'Paid' && (!b.workerProgress || b.workerProgress === 'Pending')) {
        const key = `c:booking_confirmed:${b.id}`;
        if (!hasSeenToastEvent(uid, key)) {
          candidateEvents.push({
            key,
            sortMs: activityMs,
            toast: {
              id: key,
              tone: 'emerald',
              title: isUr ? 'Booking Confirm' : 'Booking Confirmed',
              message: isUr
                ? `${ref} (${b.serviceName}) confirm ho gayi hai.`
                : `Booking ${ref} (${b.serviceName}) is confirmed.`,
              actionLabel: isUr ? 'Dekhein' : 'View',
              onAction: () => openBookingFromToast('booking', b.id, 'details'),
            },
          });
        }
      }

      if (b.status === 'Upcoming' && b.workerProgress === 'Started Work') {
        const key = `c:b_started:${b.id}`;
        if (!hasSeenToastEvent(uid, key)) {
          if (activityMs === 0 || activityMs >= recentCutoffMs) {
            candidateEvents.push({
              key,
              sortMs: activityMs,
              toast: {
                id: key,
                tone: 'sky',
                title: isUr ? 'Kaam Shuru' : 'Work Started',
                message: isUr
                  ? `${ref} par worker ne kaam shuru kar diya hai.`
                  : `Worker started work on ${ref}.`,
                actionLabel: isUr ? 'Dekhein' : 'View',
                onAction: () => openBookingFromToast('booking', b.id, 'details'),
              },
            });
          } else {
            allCompletedKeysToSeed.push(key);
          }
        }
      }

      if (b.workerProgress === 'Job Completed' || b.status === 'Completed') {
        const key = `c:b_completed:${b.id}`;
        if (!hasSeenToastEvent(uid, key)) {
          if (activityMs === 0 || activityMs >= recentCutoffMs) {
            candidateEvents.push({
              key,
              sortMs: activityMs,
              toast: {
                id: key,
                tone: 'emerald',
                title: isUr ? 'Kaam Mukammal' : 'Job Completed',
                message: isUr
                  ? `${ref} (${b.serviceName}) mukammal ho gayi hai!`
                  : `${ref} (${b.serviceName}) has been completed!`,
                actionLabel: isUr ? 'Dekhein' : 'View',
                onAction: () => openBookingFromToast('booking', b.id, 'details'),
              },
            });
          } else {
            allCompletedKeysToSeed.push(key);
          }
        }
      }
    });

    if (allCompletedKeysToSeed.length > 0) {
      markToastEventSeen(uid, allCompletedKeysToSeed);
    }

    if (candidateEvents.length > 0) {
      candidateEvents.sort((a, b) => b.sortMs - a.sortMs);
      markToastEventSeen(
        uid,
        candidateEvents.map((e) => e.key)
      );
      setCustomerToast(candidateEvents[0].toast);
    }
  }, [
    authReady,
    uid,
    isAdminRoute,
    isWorkerRoute,
    isRentalPartnerRoute,
    bookingsLoading,
    handymanJobsLoading,
    handymanJobs,
    bookings,
    pendingChatOffersByJob,
    language,
  ]);

  const activeSystemError = (!isFirebaseConfigured && firebaseConfigError) || firestoreBannerError;
  const globalSystemErrorBanner = activeSystemError ? (
    <div
      role="alert"
      className="bg-red-950/95 border-b border-red-500/80 text-red-100 px-4 py-2.5 text-xs sm:text-sm font-semibold flex items-center justify-between gap-3 z-50"
    >
      <span className="break-words">{activeSystemError}</span>
      {firestoreBannerError && isFirebaseConfigured && (
        <button
          type="button"
          onClick={() => setFirestoreBannerError('')}
          className="px-2.5 py-1 rounded-lg bg-red-900/70 hover:bg-red-800 border border-red-400/50 text-xs font-bold shrink-0 cursor-pointer"
        >
          Dismiss
        </button>
      )}
    </div>
  ) : null;

  const globalAlertPopup =
    isAdmin && user && !forceAdminPrompt ? (
      <NewOrderAlertModal
        unseenOrders={unseenOrders}
        isAlarmRinging={isOrderAlarmRinging}
        language={language}
        onOpenOrder={handleOpenOrderFromAlert}
        onOrderSeen={handleOrderSeen}
      />
    ) : null;

  const isSessionCheckPending =
    !authReady ||
    isAuthTransitioning ||
    !hasReceivedAuthStateRef.current ||
    (Boolean(auth.currentUser) && !auth.currentUser?.isAnonymous && !user) ||
    (isWorkerRoute && Boolean(user) && !isAdmin && !workerLookupSettled);

  const renderSessionLoadingScreen = () => (
    <div className="min-h-screen bg-[#06070A] flex flex-col items-center justify-center p-6 text-white text-center">
      <BrandLogo size="xl" className="mb-4 shadow-lg" />
      <p className="font-display text-xl tracking-wide text-white">LahoreTask</p>
      <div className="mt-3 flex items-center gap-2 text-sm font-medium text-[#E5C76B]">
        <Loader2 className="w-4 h-4 animate-spin" />
        <span>Please wait...</span>
      </div>
      {authSlowNotice && (
        <div className="mt-5 max-w-xs space-y-2.5">
          <p className="text-xs text-slate-300">
            {language === 'ur'
              ? 'Connection slow hai. Barah-e-karam thora intezar karein ya page reload karein.'
              : 'Connection is slow. Please wait a moment or reload the page.'}
          </p>
          <button
            type="button"
            onClick={() => {
              window.location.reload();
            }}
            className="min-h-[40px] px-5 rounded-xl bg-[#D4AF37] hover:bg-[#E5C76B] text-[#09090B] text-xs font-extrabold cursor-pointer transition-colors"
          >
            {language === 'ur' ? 'Dobara Load Karein' : 'Reload'}
          </button>
        </div>
      )}
    </div>
  );

  if (isSessionCheckPending && !isPrivacyOpen) {
    return renderSessionLoadingScreen();
  }

  const queryErrorToastNode = queryErrorToast ? (
    <div
      role="alert"
      aria-live="assertive"
      className="fixed top-4 right-4 z-[90] w-[calc(100%-2rem)] max-w-md rounded-xl bg-red-950/95 border border-red-400/70 shadow-2xl px-4 py-3 text-xs sm:text-sm font-semibold text-red-50 flex items-start gap-2.5"
    >
      <span className="flex-1 break-words leading-snug">{queryErrorToast}</span>
      <button
        type="button"
        onClick={() => setQueryErrorToast('')}
        className="px-2 py-0.5 rounded-md bg-red-900/70 hover:bg-red-800 border border-red-400/40 text-xs font-bold shrink-0 cursor-pointer"
      >
        Dismiss
      </button>
    </div>
  ) : null;

  if (isAdminRoute) {
    const signedInOwnerFbUser =
      auth.currentUser && isOwnerAdminEmail(auth.currentUser.email)
        ? auth.currentUser
        : null;
    const isVerifiedOwnerSignedIn = Boolean(
      signedInOwnerFbUser && isVerifiedOwnerAdmin(signedInOwnerFbUser)
    );
    const effectiveAdminUser: UserProfile | null =
      signedInOwnerFbUser
        ? user && isOwnerAdminEmail(user.email)
          ? user
          : {
              id: signedInOwnerFbUser.uid,
              fullName: signedInOwnerFbUser.displayName || 'Admin',
              email: signedInOwnerFbUser.email || '',
              phone: signedInOwnerFbUser.phoneNumber || '',
              address: '',
              preferredContact: 'WhatsApp',
              authMethod: 'google',
              avatarUrl: signedInOwnerFbUser.photoURL || '',
              notificationsEnabled: true,
              memberSince: new Date().toISOString().slice(0, 10),
            }
        : null;
    // Strict rule match: only open AdminDashboard when Google-verified lahoretask@gmail.com is signed in
    const effectiveIsAdmin = isVerifiedOwnerSignedIn;
    const blockForUnverifiedOwner = Boolean(
      signedInOwnerFbUser && !signedInOwnerFbUser.emailVerified
    );

    if (
      !effectiveAdminUser ||
      !effectiveIsAdmin ||
      blockForUnverifiedOwner ||
      (forceAdminPrompt && !isVerifiedOwnerSignedIn)
    ) {
      return (
        <>
          <AdminLoginScreen
            currentUser={effectiveAdminUser}
            isAuthorizedAdmin={effectiveIsAdmin && !blockForUnverifiedOwner}
            language={language}
            onExitAdmin={exitSpecialRoute}
            onAuthSuccess={(fbUser) => {
              if (fbUser && isVerifiedOwnerAdmin(fbUser)) {
                setForceAdminPrompt(false);
                setIsAdmin(true);
                setUser((prev) =>
                  prev && isOwnerAdminEmail(prev.email)
                    ? prev
                    : {
                        id: fbUser.uid,
                        fullName: fbUser.displayName || 'Admin',
                        email: fbUser.email || '',
                        phone: fbUser.phoneNumber || '',
                        address: '',
                        preferredContact: 'WhatsApp',
                        authMethod: 'google',
                        avatarUrl: fbUser.photoURL || '',
                        notificationsEnabled: true,
                        memberSince: new Date().toISOString().slice(0, 10),
                      }
                );
              }
            }}
          />
          {queryErrorToastNode}
        </>
      );
    }

    return (
      <>
        <AdminDashboard
          adminUser={effectiveAdminUser}
          bookings={adminBookings}
          biddingJobs={adminServiceJobs}
          isLoading={adminBookingsLoading}
          workers={workersList}
          isWorkersLoading={workersLoading}
          language={language}
          deepLinkOrderId={deepLinkOrderId}
          deepLinkSection={deepLinkSection}
          onClearDeepLink={() => {
            setDeepLinkOrderId(null);
            setDeepLinkSection(null);
          }}
          bgNotificationsEnabled={bgNotificationsEnabled}
          onToggleBackgroundNotifications={handleToggleBackgroundNotifications}
          isOrderAlarmRinging={isOrderAlarmRinging}
          newWorkerAlert={newWorkerAlert}
          onDismissNewWorkerAlert={() => setNewWorkerAlert(null)}
          onOrderOpened={(bookingId) => handleOrderSeen(bookingId)}
          onSuppressNextWorkerAlert={() => {
            suppressWorkerAlertUntilRef.current = Date.now() + 6000;
          }}
          onUpdateBooking={handleAdminUpdateBooking}
          onDeleteBooking={async (bookingId) => {
            const cleanId = bookingId.trim();
            if (!cleanId) return;
            await removeBookingRecord(cleanId);
            setAdminBookings((prev) => prev.filter((item) => item.id !== cleanId));
            setWorkerBookings((prev) => prev.filter((item) => item.id !== cleanId));
            setUnseenOrders((prev) => prev.filter((item) => item.id !== cleanId));
            refreshActiveWorkers();
          }}
          onClearAllDemoData={async () => {
            const result = await adminClearAllDemoData();
            stopNewOrderAlarm();
            setUnseenOrders([]);
            setNewWorkerAlert(null);
            knownBookingIdsRef.current.clear();
            knownWorkerUidsRef.current.clear();
            setAdminBookings([]);
            setWorkersList([]);
            setActiveWorkers([]);
            setWorkerBookings([]);
            refreshActiveWorkers();
            return result;
          }}
          onSaveWorker={async (name, specialty, customUid, phone, area) => {
            suppressWorkerAlertUntilRef.current = Date.now() + 6000;
            await saveWorkerRecord(name, specialty, customUid, phone, true, area);
            refreshActiveWorkers();
          }}
          onSetWorkerApproval={async (worker, status, rejectReason) => {
            await handleSetWorkerApproval(worker, status, rejectReason);
            refreshActiveWorkers();
          }}
          onSaveWorkerNotes={async (workerUid, adminNotes) => {
            await updateWorkerAdminNotes(workerUid, adminNotes);
            if (workerApplication && workerApplication.uid === workerUid) {
              setWorkerApplication({ ...workerApplication, adminNotes });
            }
          }}
          onSaveWorkerSkills={async (workerUid, nextSpecialty) => {
            await updatePartnerSpecialtySkills(workerUid, nextSpecialty);
            if (workerApplication && workerApplication.uid === workerUid) {
              setWorkerApplication({ ...workerApplication, specialty: nextSpecialty });
            }
            if (workerProfile && workerProfile.uid === workerUid) {
              setWorkerProfile({ ...workerProfile, specialty: nextSpecialty });
            }
            refreshActiveWorkers();
          }}
          onRemoveWorker={async (workerUid) => {
            await removeWorkerRecord(workerUid);
            refreshActiveWorkers();
          }}
          onOpenWorkerConsole={enterWorkerRoute}
          onExitToCustomerApp={exitSpecialRoute}
          onSignOut={handleSignOut}
        />
        {globalAlertPopup}
        {queryErrorToastNode}
      </>
    );
  }

  const loginBottomNav = (
    <BottomTabBar
      activeTab="home"
      activePublicPage={publicPage}
      user={null}
      isLoginView
      language={language}
      onSelectTab={(tab) => {
        setIsPrivacyOpen(false);
        setSelectedCategoryId(null);
        if (tab === 'home') setPublicPage('home');
        setActiveTab(tab);
      }}
      onNavigateSection={handleNavigateSection}
      onOpenSignIn={(tab) => handleOpenSignIn(tab)}
      onClearCategory={() => setSelectedCategoryId(null)}
      onExitLogin={() => {
        pendingBookingDraftRef.current = null;
        pendingPostLoginTabRef.current = null;
        setPendingBookingLabel(null);
        setIsLoginProviderOpen(false);
        setProviderAuthStep('form');
        setIsAuthPromptOpen(false);
        if (isWorkerRoute || isRentalPartnerRoute) {
          exitSpecialRoute();
        }
      }}
      upcomingCount={0}
    />
  );

  if (
    user &&
    !isAdmin &&
    !isAdminRoute &&
    !(isAdmin && isWorkerRoute) &&
    !hasValidSavedMobile(user.phone)
  ) {
    const activeRole: ActiveSessionRole =
      isWorkerRoute || isRentalPartnerRoute || getStoredActiveRole() === 'partner'
        ? 'partner'
        : 'customer';
    return (
      <>
        {globalSystemErrorBanner}
        <CompleteYourProfileScreen
          user={user}
          googleDisplayName={auth.currentUser?.displayName || ''}
          googleEmail={auth.currentUser?.email || ''}
          googlePhotoUrl={auth.currentUser?.photoURL || ''}
          role={activeRole}
          language={language}
          onSave={handleCompleteProfileSave}
          onSignOut={handleSignOut}
        />
        {queryErrorToastNode}
      </>
    );
  }

  if (isWorkerRoute) {
    if (!user) {
      if (Boolean(auth.currentUser) && !auth.currentUser?.isAnonymous) {
        return renderSessionLoadingScreen();
      }
      if (isPrivacyOpen) {
        return (
          <div className="min-h-screen bg-[#06070A] text-white pb-24 md:pb-0">
            <PrivacyPolicyView
              language={language}
              initialSection={activePolicySection}
              onSelectSection={setActivePolicySection}
              onChangeLanguage={handleChangeLanguage}
              onBack={closePrivacyPolicy}
            />
            {loginBottomNav}
          </div>
        );
      }
      return (
        <>
          <LoginScreen
            language={language}
            loginOrigin="partner"
            initialMode="partner-login"
            onRoleAuthenticated={handleRoleAuthenticated}
            onTriggerAdminLogin={enterAdminRoute}
            onBackToHome={exitSpecialRoute}
            onOpenPrivacyPolicy={openPrivacyPolicy}
            preservedProviderDraft={preservedProviderDraft}
            onPreserveProviderDraft={setPreservedProviderDraft}
            isProviderOpen={isLoginProviderOpen}
            onProviderOpenChange={setIsLoginProviderOpen}
            providerAuthStep={providerAuthStep}
            onProviderAuthStepChange={setProviderAuthStep}
            onPrepareProviderDraft={(draft) => {
              pendingProviderDraftRef.current = draft;
            }}
            onCancelProviderDraft={() => {
              pendingProviderDraftRef.current = null;
            }}
          />
          {loginBottomNav}
        </>
      );
    }

    if (
      !isAdmin &&
      !isWorkerProfileApproved(workerApplication) &&
      !hasSubmittedPartnerDocuments(workerApplication)
    ) {
      return null;
    }

    return (
      <>
        {globalSystemErrorBanner}
        <WorkerDashboard
          currentUser={user}
          workerProfile={workerProfile}
          workerApplication={workerApplication}
          isAdmin={isAdmin}
          language={language}
          bookings={workerBookings}
          isLoading={workerBookingsLoading}
          onUpdateProgress={handleUpdateWorkerProgress}
          onExitToCustomerApp={exitSpecialRoute}
          onOpenRentalPartnerPortal={enterRentalPartnerRoute}
          onSignOut={handleSignOut}
          isFirestoreApproved={isAdmin || isFirestoreWorkerApproved}
          homeSignal={partnerHomeSignal}
          onRefreshApproval={async () => {
            const effectiveUid = auth.currentUser?.uid || user.id;
            const app = await getMyWorkerApplication(effectiveUid).catch(() => null);
            if (app) {
              setWorkerApplication(app);
              const approved = isWorkerProfileApproved(app);
              setIsFirestoreWorkerApproved(approved);
              setCachedVerifiedPartnerUid(approved ? effectiveUid : null);
              if (approved) {
                setWorkerProfile(app);
              }
              return approved;
            }
            return false;
          }}
          onWorkerSpecialtyUpdated={(nextSpecialty) => {
            setWorkerProfile((prev) => (prev ? { ...prev, specialty: nextSpecialty } : prev));
            setWorkerApplication((prev) => (prev ? { ...prev, specialty: nextSpecialty } : prev));
            refreshActiveWorkers();
          }}
        />
        <BottomTabBar
          activeTab={activeTab}
          activePublicPage={publicPage}
          user={user}
          language={language}
          isPartner={isAdmin || isPartnerForNav}
          isPartnerJobsActive={true}
          onOpenPartnerJobs={() => {
            setIsPrivacyOpen(false);
            setSelectedCategoryId(null);
            setPartnerHomeSignal((prev) => prev + 1);
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          onSelectTab={(tab) => {
            exitSpecialRoute();
            setIsPrivacyOpen(false);
            setSelectedCategoryId(null);
            if (tab === 'home') setPublicPage('home');
            setActiveTab(tab);
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          onNavigateSection={handleNavigateSection}
          onOpenSignIn={(tab) => handleOpenSignIn(tab)}
          onClearCategory={() => setSelectedCategoryId(null)}
          upcomingCount={
            bookings.filter((b) =>
              matchesCustomerBookingsFilterTab(classifyFixedBookingForCustomer(b), 'Upcoming')
            ).length +
            handymanJobs.filter((j) =>
              matchesCustomerBookingsFilterTab(classifyServiceJobForCustomer({ job: j }), 'Upcoming')
            ).length
          }
          workerActionCount={
            user && (isVerifiedWorkerDoc || isAdmin)
              ? computeWorkerNavActionCount({
                  partnerAcceptedJobs,
                  workerBookings,
                  workerMatchCtx: {
                    uid: user.id,
                    phone: workerProfile?.phone || user.phone,
                    name: workerProfile?.name || user.fullName,
                    email: user.email,
                  },
                })
              : 0
          }
        />
        {globalAlertPopup}
      </>
    );
  }

  if (isRentalPartnerRoute) {
    if (!user) {
      if (isPrivacyOpen) {
        return (
          <div className="min-h-screen bg-[#06070A] text-white pb-24 md:pb-0">
            <PrivacyPolicyView
              language={language}
              initialSection={activePolicySection}
              onSelectSection={setActivePolicySection}
              onChangeLanguage={handleChangeLanguage}
              onBack={closePrivacyPolicy}
            />
            {loginBottomNav}
          </div>
        );
      }
      return (
        <>
          <LoginScreen
            language={language}
            loginOrigin="partner"
            initialMode="partner-login"
            onRoleAuthenticated={handleRoleAuthenticated}
            onTriggerAdminLogin={enterAdminRoute}
            onBackToHome={exitSpecialRoute}
            onOpenPrivacyPolicy={openPrivacyPolicy}
            preservedProviderDraft={preservedProviderDraft}
            onPreserveProviderDraft={setPreservedProviderDraft}
            isProviderOpen={isLoginProviderOpen}
            onProviderOpenChange={setIsLoginProviderOpen}
            providerAuthStep={providerAuthStep}
            onProviderAuthStepChange={setProviderAuthStep}
            onPrepareProviderDraft={(draft) => {
              pendingProviderDraftRef.current = draft;
            }}
            onCancelProviderDraft={() => {
              pendingProviderDraftRef.current = null;
            }}
          />
          {loginBottomNav}
        </>
      );
    }

    return (
      <>
        <RentalPartnerPortal
          currentUser={user}
          language={language}
          onExitToCustomerApp={exitSpecialRoute}
          onSwitchToFieldJobs={enterWorkerRoute}
          onSignOut={handleSignOut}
        />
        {globalAlertPopup}
      </>
    );
  }

  if (!user && isAuthPromptOpen) {
    if (isPrivacyOpen) {
      return (
        <div className="min-h-screen bg-[#06070A] text-white pb-24 md:pb-0">
          <PrivacyPolicyView
            language={language}
            initialSection={activePolicySection}
            onSelectSection={setActivePolicySection}
            onChangeLanguage={handleChangeLanguage}
            onBack={closePrivacyPolicy}
          />
          {loginBottomNav}
        </div>
      );
    }
    return (
      <>
        <LoginScreen
          language={language}
          loginOrigin="customer"
          initialMode={authPromptInitialMode}
          openSignal={authPromptOpenSignal}
          onRoleAuthenticated={handleRoleAuthenticated}
          onTriggerAdminLogin={enterAdminRoute}
          onOpenPrivacyPolicy={openPrivacyPolicy}
          bookingPromptLabel={pendingBookingLabel}
          preservedProviderDraft={preservedProviderDraft}
          onPreserveProviderDraft={setPreservedProviderDraft}
          isProviderOpen={isLoginProviderOpen}
          onProviderOpenChange={setIsLoginProviderOpen}
          providerAuthStep={providerAuthStep}
          onProviderAuthStepChange={setProviderAuthStep}
          onBackToHome={() => {
            pendingBookingDraftRef.current = null;
            pendingPostLoginTabRef.current = null;
            setPendingBookingLabel(null);
            setIsLoginProviderOpen(false);
            setProviderAuthStep('form');
            setIsAuthPromptOpen(false);
          }}
          onPrepareProviderDraft={(draft) => {
            pendingProviderDraftRef.current = draft;
          }}
          onCancelProviderDraft={() => {
            pendingProviderDraftRef.current = null;
          }}
        />
        {loginBottomNav}
      </>
    );
  }

  const upcomingCount =
    bookings.filter((b) =>
      matchesCustomerBookingsFilterTab(classifyFixedBookingForCustomer(b), 'Upcoming')
    ).length +
    handymanJobs.filter((j) =>
      matchesCustomerBookingsFilterTab(classifyServiceJobForCustomer({ job: j }), 'Upcoming')
    ).length;
  const actionRequiredItems = user
    ? getCustomerActionRequiredItems({
        bookings,
        handymanJobs,
        pendingChatOffersByJob,
        pendingChatOfferAmountsByJob,
        language,
      })
    : [];
  const actionRequiredCount = user
    ? getCustomerActionCount({
        bookings,
        handymanJobs,
        pendingChatOffersByJob,
      })
    : 0;
  const newOffersCount =
    actionRequiredCount > 0
      ? actionRequiredItems
          .filter((item) => item.kind === 'offers')
          .reduce((sum, item) => sum + (item.offerCount || 1), 0)
      : 0;
  const visibleActionRequiredItems = actionRequiredItems.filter(
    (item) => !item.dismissible || !dismissedActionIds.includes(item.id)
  );
  const topActionItem = visibleActionRequiredItems[0] || null;
  const remainingActionItemsCount = Math.max(0, visibleActionRequiredItems.length - 1);

  const handleDismissActionItem = (itemId: string) => {
    setDismissedActionIds((prev) => {
      if (prev.includes(itemId)) return prev;
      const next = [...prev, itemId];
      saveDismissedActionIds(next);
      return next;
    });
  };

  const handleOpenActionDeepLink = (item: CustomerActionItem) => {
    setIsPrivacyOpen(false);
    writeStoredActiveCategoryId(null);
    setSelectedCategoryId(null);
    setBookingDeepLinkAction({
      nonce: Date.now(),
      source: item.source,
      targetId: item.targetId,
      targetModal: item.targetModal,
    });
    setActiveTab('bookings');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const isPartnerActiveOnCustomerShell =
    Boolean(user) && isVerifiedWorkerDoc && getStoredActiveRole() === 'partner';
  const workerActionCount =
    user && isPartnerActiveOnCustomerShell
      ? computeWorkerNavActionCount({
          partnerAcceptedJobs,
          workerBookings,
          workerMatchCtx: {
            uid: user.id,
            phone: workerProfile?.phone || user.phone,
            name: workerProfile?.name || user.fullName,
            email: user.email,
          },
        })
      : 0;

  const selectedCategoryObj = selectedCategoryId
    ? SERVICE_CATEGORIES.find((c) => c.id === selectedCategoryId) || null
    : null;
  const selectedCategoryTitle = selectedCategoryObj
    ? language === 'ur'
      ? selectedCategoryObj.romanTitle
      : selectedCategoryObj.name
    : null;
  const effectiveTab: AppTab = user ? activeTab : 'home';

  return (
    <div className="min-h-screen bg-[#06070A] text-white flex flex-col">
      {globalSystemErrorBanner}
      <TopBar
        activeTab={effectiveTab}
        activePublicPage={publicPage}
        language={language}
        onChangeLanguage={handleChangeLanguage}
        onSelectTab={(tab) => {
          setIsPrivacyOpen(false);
          setSelectedCategoryId(null);
          if (tab === 'home') setPublicPage('home');
          setActiveTab(tab);
        }}
        onNavigateSection={handleNavigateSection}
        onOpenSignIn={(tab) => handleOpenSignIn(tab)}
        selectedCategoryTitle={selectedCategoryTitle}
        onClearCategory={handleClearCategory}
        onQuickBook={() => handleOpenBooking(null, null)}
        onSignOut={handleSignOut}
        user={user}
        upcomingCount={upcomingCount}
        actionRequiredCount={actionRequiredCount}
        newOffersCount={newOffersCount}
        workerActionCount={workerActionCount}
        isPartner={isPartnerActiveOnCustomerShell}
        onOpenPartnerJobs={isPartnerActiveOnCustomerShell ? enterWorkerRoute : undefined}
      />

      <main className="flex-1 pb-24 md:pb-12">
        {isPrivacyOpen ? (
          <PrivacyPolicyView
            language={language}
            initialSection={activePolicySection}
            onSelectSection={setActivePolicySection}
            onChangeLanguage={handleChangeLanguage}
            onBack={closePrivacyPolicy}
          />
        ) : (
          <>
            {effectiveTab === 'home' && showPartnersRedirectNotice && (
              <div
                role="status"
                aria-live="polite"
                data-testid="partners-redirect-notice"
                className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-10 pt-4"
              >
                <div className="rounded-xl bg-[#131620] border border-[#D4AF37]/45 px-4 py-2.5 flex items-center justify-between gap-3 text-xs sm:text-sm text-[#F4E4B0]">
                  <span className="font-semibold">
                    {language === 'ur'
                      ? 'Booking ke baad aap ko partner assign hota hai.'
                      : 'Partners are assigned after you book a service.'}
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowPartnersRedirectNotice(false)}
                    aria-label={language === 'ur' ? 'Band karein' : 'Dismiss'}
                    className="text-xs font-bold text-slate-300 hover:text-white cursor-pointer shrink-0"
                  >
                    {language === 'ur' ? 'Theek Hai' : 'OK'}
                  </button>
                </div>
              </div>
            )}
            {effectiveTab === 'home' && (
              <HomeView
                user={user}
                authReady={authReady}
                language={language}
                activePublicPage={publicPage}
                selectedCategoryId={selectedCategoryId}
                onSelectCategory={setSelectedCategoryId}
                onChangePublicPage={(page) => {
                  setIsPrivacyOpen(false);
                  setSelectedCategoryId(null);
                  setPublicPage(page);
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                onBookService={(service, category, preferredWorkerName) =>
                  handleOpenBooking(service, category, preferredWorkerName)
                }
                onOpenProviderRegistration={() => {
                  setProviderUploadError('');
                  setIsProviderModalOpen(true);
                }}
                onOpenPartnerLogin={enterWorkerRoute}
                onOpenPrivacyPolicy={openPrivacyPolicy}
                onRequireSignIn={(draft?: PendingHandymanJobDraft) => {
                  if (draft) {
                    pendingHandymanDraftRef.current = draft;
                    writePendingLoginBookingDraft(draft);
                  }
                  handleOpenSignIn(undefined, 'customer-login');
                }}
                restoredHandymanDraft={restoredHandymanDraft}
                onClearRestoredHandymanDraft={() => setRestoredHandymanDraft(null)}
                onHandymanJobPosted={handleHandymanJobCreated}
                freshHandymanFormSignal={freshHandymanFormSignal}
                onOpenBookings={() => {
                  setIsPrivacyOpen(false);
                  writeStoredActiveCategoryId(null);
                  setSelectedCategoryId(null);
                  setActiveTab('bookings');
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                actionRequiredSlot={(() => {
                  const partnerUnackReleasedJobs =
                    user && isVerifiedWorkerDoc && !isAdmin
                      ? getPartnerReleasedJobs(partnerAcceptedJobs).filter(
                          (j) => !isReleasedJobAcknowledged(j, partnerAckReleasedIds)
                        )
                      : [];
                  const partnerBanner =
                    partnerUnackReleasedJobs.length > 0 && uid ? (
                      <PartnerPaymentClearBanner
                        jobs={partnerUnackReleasedJobs}
                        language={language}
                        onAcknowledge={(jobIdOrIds) => {
                          const incoming = Array.isArray(jobIdOrIds)
                            ? jobIdOrIds
                            : [jobIdOrIds];
                          setPartnerAckReleasedIds((prev) => {
                            const next = Array.from(
                              new Set([...prev, ...incoming.filter(Boolean)])
                            );
                            if (next.length === prev.length) return prev;
                            savePartnerAckReleasedIds(uid, next);
                            return next;
                          });
                        }}
                        onViewCompleted={enterWorkerRoute}
                      />
                    ) : null;
                  const customerCard =
                    user && topActionItem ? (
                      <CustomerActionRequiredCard
                        item={topActionItem}
                        remainingCount={remainingActionItemsCount}
                        language={language}
                        onPrimaryAction={handleOpenActionDeepLink}
                        onViewAllBookings={() => {
                          setIsPrivacyOpen(false);
                          writeStoredActiveCategoryId(null);
                          setSelectedCategoryId(null);
                          setActiveTab('bookings');
                          window.scrollTo({ top: 0, behavior: 'smooth' });
                        }}
                        onDismiss={handleDismissActionItem}
                      />
                    ) : null;
                  if (!partnerBanner && !customerCard) return null;
                  return (
                    <div className="space-y-3">
                      {partnerBanner}
                      {customerCard}
                    </div>
                  );
                })()}
              />
            )}

            {user && effectiveTab === 'bookings' && (
              <BookingsView
                bookings={bookings}
                handymanJobs={handymanJobs}
                handymanJobsLoading={handymanJobsLoading}
                handymanJobsError={handymanJobsError}
                activeWorkers={activeWorkers}
                currentUser={user}
                language={language}
                isLoading={bookingsLoading}
                onCancelBooking={handleCancelBooking}
                onCancelHandymanJob={handleCancelHandymanJob}
                onDeleteHandymanJob={handleDeleteHandymanJob}
                onHandymanJobUpdated={handleHandymanJobCreated}
                onSubmitFeedback={handleSubmitFeedback}
                onRequireLogin={() => handleOpenSignIn()}
                onRebookService={(service, category) => handleOpenBooking(service, category)}
                onBrowseServices={() => {
                  setIsPrivacyOpen(false);
                  setSelectedCategoryId(null);
                  setPublicPage('home');
                  setActiveTab('home');
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                deepLinkAction={bookingDeepLinkAction}
                onDeepLinkHandled={() => setBookingDeepLinkAction(null)}
              />
            )}

            {user && effectiveTab === 'profile' && (
              <ProfileView
                user={user}
                bookings={bookings}
                handymanJobs={handymanJobs}
                partnerBookings={workerBookings}
                partnerServiceJobs={partnerAcceptedJobs}
                isPartner={isVerifiedWorkerDoc && !isAdmin}
                isCountsLoading={
                  bookingsLoading ||
                  handymanJobsLoading ||
                  (isVerifiedWorkerDoc && !isAdmin
                    ? workerBookingsLoading || partnerAcceptedJobsLoading
                    : false)
                }
                isAdmin={isAdmin}
                language={language}
                workerApplication={workerApplication}
                focusAddressSignal={addressEditSignal}
                onOpenAdmin={enterAdminRoute}
                onOpenWorkerConsole={enterWorkerRoute}
                onOpenRentalPartnerPortal={enterRentalPartnerRoute}
                onOpenProviderRegistration={() => {
                  setProviderUploadError('');
                  setIsProviderModalOpen(true);
                }}
                onUpdatePartnerSkills={
                  workerApplication && isWorkerProfileApproved(workerApplication)
                    ? async (nextSpecialty) => {
                        const targetUid = workerApplication.uid || auth.currentUser?.uid || user.id;
                        await updatePartnerSpecialtySkills(targetUid, nextSpecialty);
                        setWorkerApplication((prev) =>
                          prev ? { ...prev, specialty: nextSpecialty } : prev
                        );
                        setWorkerProfile((prev) =>
                          prev ? { ...prev, specialty: nextSpecialty } : prev
                        );
                        refreshActiveWorkers();
                      }
                    : undefined
                }
                onSaveProfile={handleSaveProfile}
                onSignOut={handleSignOut}
                onOpenPrivacyPolicy={openPrivacyPolicy}
              />
            )}
          </>
        )}
      </main>

      <footer className="hidden md:block border-t border-[#D4AF37]/20 bg-[#0B0D13] py-6">
        <div className="max-w-7xl mx-auto px-6 lg:px-10 flex items-center justify-between gap-4 text-xs text-slate-400">
          <span>
            LahoreTask —{' '}
            {language === 'ur'
              ? 'Lahore Ki Bharosemand Gharailu Khidmat'
              : 'Your City, Your Services'}
          </span>
          <div className="flex items-center gap-5 font-medium">
            <button
              type="button"
              onClick={() => handleNavigateSection('service-categories-section')}
              className="hover:text-[#E5C76B] cursor-pointer transition-colors"
            >
              {language === 'ur' ? 'Khidmat aur Qimatein' : 'Services & Prices'}
            </button>
            <button
              type="button"
              onClick={() => handleNavigateSection('about-section')}
              className="hover:text-[#E5C76B] cursor-pointer transition-colors"
            >
              {language === 'ur' ? 'Taaruf' : 'About'}
            </button>
            <button
              type="button"
              onClick={() => handleNavigateSection('contact-section')}
              className="hover:text-[#E5C76B] cursor-pointer transition-colors"
            >
              {language === 'ur' ? 'Rabta' : 'Contact'}
            </button>
            <button
              type="button"
              onClick={() => openPrivacyPolicy('privacy')}
              className="hover:text-[#E5C76B] cursor-pointer transition-colors"
            >
              {language === 'ur' ? 'Raazdari Policy' : 'Privacy Policy'}
            </button>
            <button
              type="button"
              onClick={() => openPrivacyPolicy('terms')}
              className="hover:text-[#E5C76B] cursor-pointer transition-colors"
            >
              Terms
            </button>
            <button
              type="button"
              onClick={() => openPrivacyPolicy('refund')}
              className="hover:text-[#E5C76B] cursor-pointer transition-colors"
            >
              Refund
            </button>
            <button
              type="button"
              onClick={enterAdminRoute}
              className="hover:text-[#E5C76B] text-[#D4AF37] font-semibold cursor-pointer transition-colors"
            >
              {language === 'ur' ? 'Admin Login' : 'Admin Login'}
            </button>
          </div>
        </div>
      </footer>

      <BottomTabBar
        activeTab={effectiveTab}
        activePublicPage={publicPage}
        user={user}
        language={language}
        isPartner={isPartnerActiveOnCustomerShell}
        isPartnerJobsActive={false}
        onOpenPartnerJobs={isPartnerActiveOnCustomerShell ? enterWorkerRoute : undefined}
        onSelectTab={(tab) => {
          setIsPrivacyOpen(false);
          setSelectedCategoryId(null);
          if (tab === 'home') setPublicPage('home');
          setActiveTab(tab);
        }}
        onNavigateSection={handleNavigateSection}
        onOpenSignIn={(tab) => handleOpenSignIn(tab)}
        onClearCategory={() => setSelectedCategoryId(null)}
        upcomingCount={upcomingCount}
        actionRequiredCount={actionRequiredCount}
        newOffersCount={newOffersCount}
        workerActionCount={workerActionCount}
      />

      {user && bookingModal.isOpen && (
        <BookingSheet
          isOpen={bookingModal.isOpen}
          initialService={bookingModal.service}
          initialCategory={bookingModal.category}
          initialWorkerName={bookingModal.workerName}
          user={user}
          existingBookings={bookings}
          activeWorkers={activeWorkers}
          language={language}
          onClose={() => {
            setBookingModal({ isOpen: false, service: null, category: null });
            setPendingBookingLabel(null);
            pendingBookingDraftRef.current = null;
          }}
          onConfirmBooking={handleConfirmBooking}
          onGoToBookings={() => {
            setBookingModal({ isOpen: false, service: null, category: null });
            setPendingBookingLabel(null);
            pendingBookingDraftRef.current = null;
            setActiveTab('bookings');
          }}
          onDoneAfterConfirm={() => {
            setBookingModal({ isOpen: false, service: null, category: null });
            setPendingBookingLabel(null);
            pendingBookingDraftRef.current = null;
            setIsPrivacyOpen(false);
            setSelectedCategoryId(null);
            setPublicPage('home');
            setActiveTab('home');
            window.scrollTo({ top: 0, behavior: 'smooth' });
            triggerBookingSavedToast();
          }}
        />
      )}

      {isProviderModalOpen && (
        <ProviderRegistrationModal
          isOpen={isProviderModalOpen}
          user={user}
          language={language}
          existingApplication={workerApplication}
          initialSubmittedRecord={submittedProviderRecord}
          isUploadingExternal={isUploadingProvider}
          externalError={providerUploadError}
          preservedDraft={preservedProviderDraft}
          externalAuthStep={providerAuthStep}
          onPreserveDraft={setPreservedProviderDraft}
          onAuthStepChange={setProviderAuthStep}
          onClose={() => {
            setProviderAuthStep('form');
            setIsProviderModalOpen(false);
            setSubmittedProviderRecord(null);
            setProviderUploadError('');
            pendingProviderDraftRef.current = null;
            if (!isHashWorker() && !isHashRentalPartner()) {
              setStoredActiveRole('customer');
            }
          }}
          onSubmitApplication={handleSubmitProviderApplication}
          onPrepareUnauthenticatedSubmit={(draft) => {
            pendingProviderDraftRef.current = draft;
          }}
          onCancelUnauthenticatedSubmit={() => {
            pendingProviderDraftRef.current = null;
          }}
        />
      )}

      {bookingSavedToast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-24 md:bottom-6 left-1/2 -translate-x-1/2 z-50 px-5 py-3 rounded-2xl bg-[#0B0D13] border border-emerald-400/60 ring-1 ring-[#D4AF37]/45 shadow-[0_14px_40px_rgba(0,0,0,0.65),0_0_20px_rgba(212,175,55,0.18)] flex items-center gap-2.5 text-sm font-bold text-[#F4E4B0] whitespace-nowrap"
        >
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{language === 'ur' ? 'Booking Save Ho Gayi!' : 'Booking Saved!'}</span>
        </div>
      )}

      <OfflineIndicator language={language} />
      <FloatingToastBanner
        toast={customerToast}
        onDismiss={dismissCustomerToast}
        language={language}
      />
      {globalAlertPopup}
      {queryErrorToastNode}
    </div>
  );
}
