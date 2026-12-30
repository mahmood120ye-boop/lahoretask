import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Bell,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Crown,
  Home,
  Loader2,
  LogOut,
  MapPin,
  Phone,
  ShieldAlert,
  Truck,
  UserCheck,
  Wrench,
} from 'lucide-react';
import { formatPKR, SERVICE_CATEGORIES } from '../data/services';
import { requestFreeWorkerNotificationPermission } from '../services/taskNotificationService';
import {
  BookingRecord,
  LanguageMode,
  UserProfile,
  WorkerProfile,
  WorkerProgress,
} from '../types';
import { isWorkerProfileApproved, ServiceJobRequest } from '../types/jobs';
import {
  formatCompletedDateDisplay,
  formatPkDateTime,
  formatPreferredDateDisplay,
  getStoredLanguage,
} from '../utils/i18n';
import { doesJobMatchWorker } from '../utils/workerMatching';
import { isPendingFixedBookingExpired } from '../utils/handymanAutoDetect';
import {
  getFixedBookingLastActivityMs,
  getScheduledStartMs,
} from '../utils/bookingSorting';
import { BrandLogo } from './BrandLogo';
import {
  PartnerBiddingJobsPanel,
  PartnerPanelCounts,
  PartnerTabMode,
} from './jobs/PartnerBiddingJobsPanel';
import {
  isReleasedJobAcknowledged,
  PartnerNotificationsPanel,
  PartnerPaymentClearBanner,
  readPartnerAckReleasedIds,
  savePartnerAckReleasedIds,
} from './PartnerPaymentClearBanner';
import { VerifiedBadge } from './VerifiedBadge';
import {
  buildWorkerActionBanner,
  chooseSmartWorkerDefaultTab,
} from '../utils/workerJobsUi';
import {
  readWorkerAlertReadIds,
  saveWorkerAlertReadIds,
  WorkerAlertItem,
} from '../utils/workerAlerts';

interface WorkerDashboardProps {
  currentUser: UserProfile;
  workerProfile: WorkerProfile | null;
  workerApplication?: WorkerProfile | null;
  isAdmin: boolean;
  bookings: BookingRecord[];
  isLoading: boolean;
  onUpdateProgress: (bookingId: string, progress: WorkerProgress) => Promise<void>;
  onExitToCustomerApp: () => void;
  onOpenRentalPartnerPortal?: () => void;
  onSignOut: () => Promise<void>;
  language?: LanguageMode;
  isFirestoreApproved?: boolean;
  onRefreshApproval?: () => Promise<boolean>;
  onWorkerSpecialtyUpdated?: (nextSpecialty: string) => void;
  homeSignal?: number;
}

const PROGRESS_STEPS: { value: WorkerProgress; labelEn: string; labelUr: string }[] = [
  { value: 'On the Way', labelEn: 'On the Way', labelUr: 'Raste Mein Hoon' },
  { value: 'Started Work', labelEn: 'Started Work', labelUr: 'Kaam Shuru' },
  { value: 'Job Completed', labelEn: 'Completed', labelUr: 'Kaam Mukammal' },
];

function formatUpdatedTimestamp(iso: string | undefined): string {
  return formatPkDateTime(iso, { year: undefined }) || '';
}

function calcWorkerSplit(price: number): { workerShare: number; adminFee: number } {
  const total = Math.max(0, Number(price) || 0);
  const adminFee = Math.round(total * 0.2);
  const workerShare = Math.max(0, total - adminFee);
  return { workerShare, adminFee };
}

function getLocalizedBookingTitle(
  booking: BookingRecord,
  isUr: boolean
): { category: string; service: string; priceUnit?: string } {
  for (const cat of SERVICE_CATEGORIES) {
    const matchedSub = cat.subServices.find(
      (s) =>
        s.id === booking.serviceId ||
        s.name === booking.serviceName ||
        s.romanName === booking.serviceName
    );
    if (matchedSub) {
      return {
        category: isUr ? cat.romanTitle : cat.name,
        service: isUr ? matchedSub.romanName : matchedSub.name,
        priceUnit: isUr ? matchedSub.romanPriceUnit || booking.priceUnit : matchedSub.priceUnit || booking.priceUnit,
      };
    }
    if (cat.name === booking.categoryName || cat.romanTitle === booking.categoryName) {
      return {
        category: isUr ? cat.romanTitle : cat.name,
        service: booking.serviceName,
        priceUnit: booking.priceUnit,
      };
    }
  }
  return {
    category: booking.categoryName,
    service: booking.serviceName,
    priceUnit: booking.priceUnit,
  };
}

function formatProgressLabel(progress: WorkerProgress, isUr: boolean): string {
  if (!isUr) return progress;
  if (progress === 'On the Way') return 'Raste Mein';
  if (progress === 'Started Work') return 'Kaam Shuru';
  if (progress === 'Job Completed') return 'Kaam Mukammal';
  return 'Intizar';
}

function formatPaymentMethodLabel(method: string, isUr: boolean): string {
  if (!isUr) return method;
  if (method === 'Direct Transfer to Admin JazzCash/EasyPaisa') {
    return 'Admin JazzCash/EasyPaisa par Raqam';
  }
  if (method === 'Cash on Arrival') return 'Aamad Par Naqad';
  return method;
}

function formatPaymentStatusLabel(status: string, isUr: boolean): string {
  if (!isUr) return status;
  if (status === 'Paid') return 'Ada Shuda';
  if (status === 'Awaiting Wallet PIN') return 'Wallet PIN Ka Intizar';
  if (status === 'Cash on Arrival') return 'Aamad Par Naqad';
  if (status === 'Pending') return 'Baqi';
  return status;
}

export const WorkerDashboard: React.FC<WorkerDashboardProps> = ({
  currentUser,
  workerProfile,
  workerApplication = null,
  isAdmin,
  bookings,
  isLoading,
  onUpdateProgress,
  onExitToCustomerApp,
  onOpenRentalPartnerPortal,
  onSignOut,
  language = getStoredLanguage(),
  isFirestoreApproved = true,
  onRefreshApproval,
  onWorkerSpecialtyUpdated,
  homeSignal = 0,
}) => {
  const isUr = language === 'ur';
  const isAuthorized = Boolean(isWorkerProfileApproved(workerProfile) || isAdmin);
  const pendingApplication = workerApplication ?? workerProfile;
  const isApprovedWeddingPartner = Boolean(
    isWorkerProfileApproved(workerProfile) &&
      (() => {
        const s = String(workerProfile?.specialty || '').toLowerCase();
        return s.includes('rental') || s.includes('wedding');
      })()
  );
  const [partnerTab, setPartnerTab] = useState<PartnerTabMode>('my_jobs');
  const hasUserSelectedTabRef = useRef(false);
  const [focusConfirmedJob, setFocusConfirmedJob] = useState<{
    jobId: string;
    nonce: number;
  } | null>(null);
  const [openChatRequest, setOpenChatRequest] = useState<{
    jobId: string;
    nonce: number;
  } | null>(null);
  const [highlightedFixedBookingId, setHighlightedFixedBookingId] = useState<string | null>(null);
  const [releasedJobs, setReleasedJobs] = useState<ServiceJobRequest[]>([]);
  const [ackReleasedIds, setAckReleasedIds] = useState<string[]>(() =>
    readPartnerAckReleasedIds(currentUser.id)
  );
  const [readAlertIds, setReadAlertIds] = useState<string[]>(() =>
    readWorkerAlertReadIds(currentUser.id)
  );
  const [drawerUnreadIds, setDrawerUnreadIds] = useState<Set<string>>(() => new Set());
  const [showNotifications, setShowNotifications] = useState(false);

  const selectPartnerTab = useCallback((tab: PartnerTabMode) => {
    hasUserSelectedTabRef.current = true;
    setPartnerTab(tab);
  }, []);

  useEffect(() => {
    setAckReleasedIds(readPartnerAckReleasedIds(currentUser.id));
    setReadAlertIds(readWorkerAlertReadIds(currentUser.id));
  }, [currentUser.id]);

  const handleAckReleasedJob = useCallback(
    (jobIdOrIds: string | string[]) => {
      const incoming = Array.isArray(jobIdOrIds) ? jobIdOrIds : [jobIdOrIds];
      setAckReleasedIds((prev) => {
        const merged = Array.from(new Set([...prev, ...incoming.filter(Boolean)]));
        if (merged.length === prev.length) return prev;
        savePartnerAckReleasedIds(currentUser.id, merged);
        return merged;
      });
    },
    [currentUser.id]
  );

  const unackReleasedJobs = useMemo(
    () => releasedJobs.filter((j) => !isReleasedJobAcknowledged(j, ackReleasedIds)),
    [releasedJobs, ackReleasedIds]
  );

  const [tabCounts, setTabCounts] = useState<PartnerPanelCounts>({
    newTasks: 0,
    myBids: 0,
    acceptedJobs: 0,
    activeConfirmedCount: 0,
    inProgressCount: 0,
    completedConfirmedCount: 0,
    confirmedNeedsStartOtpCount: 0,
    activeConfirmedJobs: [],
    pendingVerificationCount: 0,
    unreadChatCount: 0,
    activeConfirmedPayoutRs: 0,
    completedConfirmedPayoutRs: 0,
    completedConfirmedFeeRs: 0,
    newlyConfirmedCount: 0,
    isLoading: true,
    isAcceptedLoading: true,
    workerAlerts: [],
  });
  const [notifPermission, setNotifPermission] = useState<string>(() =>
    typeof window !== 'undefined' && 'Notification' in window
      ? Notification.permission
      : 'unsupported'
  );
  const [scopeMode, setScopeMode] = useState<'assigned' | 'all'>('assigned');
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState('');
  const [expandedBookingIds, setExpandedBookingIds] = useState<Record<string, boolean>>({});

  const handleCountsChange = useCallback((counts: PartnerPanelCounts) => {
    if (counts.releasedJobs) {
      setReleasedJobs((prev) => {
        const next = counts.releasedJobs || [];
        if (
          prev.length === next.length &&
          prev.every((p, i) => p.jobId === next[i]?.jobId && p.releasedAt === next[i]?.releasedAt)
        ) {
          return prev;
        }
        return next;
      });
    }
    setTabCounts((prev) => {
      if (
        prev.newTasks === counts.newTasks &&
        prev.myBids === counts.myBids &&
        prev.acceptedJobs === counts.acceptedJobs &&
        prev.activeConfirmedCount === counts.activeConfirmedCount &&
        (prev.inProgressCount || 0) === (counts.inProgressCount || 0) &&
        prev.completedConfirmedCount === counts.completedConfirmedCount &&
        (prev.confirmedNeedsStartOtpCount || 0) === (counts.confirmedNeedsStartOtpCount || 0) &&
        prev.activeConfirmedJobs === counts.activeConfirmedJobs &&
        (prev.pendingVerificationCount || 0) === (counts.pendingVerificationCount || 0) &&
        (prev.unreadChatCount || 0) === (counts.unreadChatCount || 0) &&
        prev.activeConfirmedPayoutRs === counts.activeConfirmedPayoutRs &&
        prev.completedConfirmedPayoutRs === counts.completedConfirmedPayoutRs &&
        prev.completedConfirmedFeeRs === counts.completedConfirmedFeeRs &&
        prev.newlyConfirmedCount === counts.newlyConfirmedCount &&
        prev.isLoading === counts.isLoading &&
        prev.isAcceptedLoading === counts.isAcceptedLoading &&
        prev.workerAlerts === counts.workerAlerts
      ) {
        return prev;
      }
      return counts;
    });
  }, []);

  const handleProgressClick = async (bookingId: string, nextProgress: WorkerProgress) => {
    setErrorMsg('');
    setUpdatingId(bookingId);
    try {
      await onUpdateProgress(bookingId, nextProgress);
    } catch (err: unknown) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : isUr
          ? 'Kaam ki halat update nahi ho saki.'
          : 'Unable to update job status.'
      );
    } finally {
      setUpdatingId(null);
    }
  };

  const workerMatchCtx = useMemo(
    () => ({
      uid: currentUser.id,
      phone: workerProfile?.phone || currentUser.phone,
      name: workerProfile?.name || currentUser.fullName,
      email: currentUser.email,
    }),
    [currentUser.id, currentUser.phone, currentUser.fullName, currentUser.email, workerProfile?.phone, workerProfile?.name]
  );

  const scopedBookings = useMemo(() => {
    const nonCancelled = bookings.filter((b) => b.status !== 'Cancelled');
    if (!isAdmin || scopeMode === 'assigned') {
      return nonCancelled.filter((b) => doesJobMatchWorker(b, workerMatchCtx));
    }
    return nonCancelled;
  }, [bookings, isAdmin, scopeMode, workerMatchCtx]);

  const activeJobs = useMemo(
    () =>
      scopedBookings
        .filter((b) => b.status === 'Upcoming' && !isPendingFixedBookingExpired(b))
        .sort((a, b) => {
          const schedDiff =
            getScheduledStartMs(a.date, a.timeSlot, a.createdAt) -
            getScheduledStartMs(b.date, b.timeSlot, b.createdAt);
          if (schedDiff !== 0) return schedDiff;
          return getFixedBookingLastActivityMs(b) - getFixedBookingLastActivityMs(a);
        }),
    [scopedBookings]
  );

  const completedJobs = useMemo(
    () =>
      scopedBookings
        .filter((b) => b.status === 'Completed')
        .sort(
          (a, b) => getFixedBookingLastActivityMs(b) - getFixedBookingLastActivityMs(a)
        ),
    [scopedBookings]
  );

  const unifiedActiveCount = activeJobs.length + tabCounts.activeConfirmedCount;
  const unifiedCompletedCount = completedJobs.length + tabCounts.completedConfirmedCount;
  const inProgressTotalCount =
    (tabCounts.inProgressCount || 0) +
    activeJobs.filter(
      (b) => b.workerProgress === 'Started Work' || b.workerProgress === 'On the Way'
    ).length;
  const confirmedOnlyTotalCount = Math.max(0, unifiedActiveCount - inProgressTotalCount);
  const allWorkerAlerts = tabCounts.workerAlerts || [];
  const unreadAlerts = useMemo(
    () => allWorkerAlerts.filter((item) => !readAlertIds.includes(item.id)),
    [allWorkerAlerts, readAlertIds]
  );

  const handleToggleNotifications = useCallback(() => {
    setShowNotifications((wasOpen) => {
      const nextOpen = !wasOpen;
      if (nextOpen) {
        const unreadSnapshot = new Set(unreadAlerts.map((a) => a.id));
        setDrawerUnreadIds(unreadSnapshot);
        if (allWorkerAlerts.length > 0) {
          setReadAlertIds((prev) => {
            const next = Array.from(
              new Set([...prev, ...allWorkerAlerts.map((a) => a.id)])
            );
            saveWorkerAlertReadIds(currentUser.id, next);
            return next;
          });
        }
      }
      return nextOpen;
    });
  }, [unreadAlerts, allWorkerAlerts, currentUser.id]);

  const handleSelectWorkerAlert = useCallback(
    (item: WorkerAlertItem) => {
      selectPartnerTab(item.targetTab);
      if (item.openChat) {
        setOpenChatRequest({ jobId: item.jobId, nonce: Date.now() });
        return;
      }
      if (item.targetTab === 'my_jobs' || item.targetTab === 'completed') {
        setFocusConfirmedJob({ jobId: item.jobId, nonce: Date.now() });
      }
    },
    [selectPartnerTab]
  );

  const smartDefaultTab = useMemo(
    () =>
      chooseSmartWorkerDefaultTab({
        confirmedJobs: tabCounts.activeConfirmedJobs || [],
        fixedActiveBookings: activeJobs,
        newPendingCount: tabCounts.newTasks,
      }),
    [tabCounts.activeConfirmedJobs, activeJobs, tabCounts.newTasks]
  );

  // Auto-select smart default tab until the worker manually taps a tab
  useEffect(() => {
    if (!isAuthorized || hasUserSelectedTabRef.current) return;
    const confirmedHasPriority =
      (!tabCounts.isAcceptedLoading && (tabCounts.confirmedNeedsStartOtpCount || 0) > 0) ||
      (!isLoading && activeJobs.length > 0);
    if (confirmedHasPriority) {
      setPartnerTab('my_jobs');
      return;
    }
    if (!tabCounts.isLoading && !tabCounts.isAcceptedLoading && !isLoading) {
      setPartnerTab(smartDefaultTab);
    }
  }, [
    isAuthorized,
    tabCounts.isLoading,
    tabCounts.isAcceptedLoading,
    tabCounts.confirmedNeedsStartOtpCount,
    isLoading,
    activeJobs.length,
    smartDefaultTab,
  ]);

  const handlePartnerHome = useCallback(() => {
    hasUserSelectedTabRef.current = false;
    setPartnerTab(smartDefaultTab);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [smartDefaultTab]);

  const lastHandledHomeSignalRef = useRef(homeSignal);
  useEffect(() => {
    if (homeSignal && homeSignal !== lastHandledHomeSignalRef.current) {
      lastHandledHomeSignalRef.current = homeSignal;
      if (isAuthorized) {
        handlePartnerHome();
      } else {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    }
  }, [homeSignal, isAuthorized, handlePartnerHome]);

  const workerActionBanner = useMemo(
    () =>
      buildWorkerActionBanner({
        confirmedServiceJobs: tabCounts.activeConfirmedJobs || [],
        fixedActiveBookings: activeJobs,
        language,
      }),
    [tabCounts.activeConfirmedJobs, activeJobs, language]
  );

  const handleOpenBannerJob = useCallback(() => {
    if (!workerActionBanner) return;
    selectPartnerTab('my_jobs');
    if (workerActionBanner.source === 'service') {
      setFocusConfirmedJob({ jobId: workerActionBanner.jobId, nonce: Date.now() });
      return;
    }
    const targetId = workerActionBanner.jobId;
    setExpandedBookingIds((prev) => ({ ...prev, [targetId]: true }));
    setHighlightedFixedBookingId(targetId);
    window.setTimeout(() => {
      const el = document.getElementById(`worker-fixed-booking-${targetId}`);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }, 90);
    window.setTimeout(() => {
      setHighlightedFixedBookingId((curr) => (curr === targetId ? null : curr));
    }, 2800);
  }, [workerActionBanner, selectPartnerTab]);

  const workerEarningsSummary = useMemo(() => {
    const completedWorkerTotal =
      completedJobs.reduce((sum, j) => sum + calcWorkerSplit(j.price).workerShare, 0) +
      tabCounts.completedConfirmedPayoutRs;
    const activeWorkerTotal =
      activeJobs.reduce((sum, j) => sum + calcWorkerSplit(j.price).workerShare, 0) +
      tabCounts.activeConfirmedPayoutRs;
    const completedAdminTotal =
      completedJobs.reduce((sum, j) => sum + calcWorkerSplit(j.price).adminFee, 0) +
      tabCounts.completedConfirmedFeeRs;
    return {
      completedWorkerTotal,
      activeWorkerTotal,
      completedAdminTotal,
    };
  }, [completedJobs, activeJobs, tabCounts]);

  const isCompletedTab = partnerTab === 'completed';
  const displayedJobs = isCompletedTab ? completedJobs : activeJobs;
  const currentTabUnifiedCount = isCompletedTab
    ? unifiedCompletedCount
    : unifiedActiveCount;

  if (!isAuthorized) {
    const isRejected =
      pendingApplication?.status === 'Rejected / Blocked' ||
      Boolean(pendingApplication?.rejectReason);

    return (
      <div className="min-h-screen bg-[#06070A] text-white flex flex-col">
        <header className="bg-[#0B0D13] text-white border-b border-[#D4AF37]/20">
          <div className="max-w-4xl mx-auto px-3 sm:px-6 h-16 flex items-center justify-between gap-2.5 sm:gap-4">
            <button
              type="button"
              onClick={onExitToCustomerApp}
              aria-label={isUr ? 'Home par jayein' : 'Back to home'}
              title={isUr ? 'Home par jayein' : 'Back to home'}
              className="shrink-0 flex items-center rounded-full cursor-pointer focus:outline-none hover:opacity-90 active:scale-95 transition-transform"
            >
              <BrandLogo size="sm" />
            </button>
            <span className="flex-1 min-w-0 text-center sm:text-left font-display text-sm min-[400px]:text-base sm:text-xl font-bold text-white whitespace-nowrap truncate">
              {isUr ? 'LahoreTask - Partner App' : 'LahoreTask - Partner App'}
            </span>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={onExitToCustomerApp}
                className="inline-flex min-h-[36px] sm:min-h-[40px] px-3 sm:px-3.5 py-1.5 sm:py-2 rounded-xl border border-[#D4AF37]/45 bg-[#131620] hover:bg-[#1A1F2E] text-xs font-bold text-[#F4E4B0] hover:text-white items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 transition-colors"
              >
                <Home className="w-3.5 h-3.5 text-[#D4AF37]" />
                <span>{isUr ? 'Home' : 'Home'}</span>
              </button>
              <button
                type="button"
                onClick={() => void onSignOut()}
                className="min-h-[36px] sm:min-h-[40px] px-3 sm:px-3.5 py-1.5 sm:py-2 rounded-xl bg-[#D4AF37] hover:bg-[#E5C76B] text-[#06070A] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>{isUr ? 'Logout Karein' : 'Sign Out'}</span>
              </button>
            </div>
          </div>
        </header>

        <main className="flex-1 flex items-center justify-center p-4 sm:p-6">
          <div className="w-full max-w-md bg-[#0B0D13] rounded-2xl border border-[#D4AF37]/30 p-6 sm:p-8 text-center space-y-4">
            <ShieldAlert
              className={`w-10 h-10 mx-auto ${
                isRejected ? 'text-red-400' : 'text-[#D4AF37]'
              }`}
            />
            <h1 className="font-display text-2xl font-bold text-white">
              {isRejected
                ? isUr
                  ? 'Tasveerein Dobara Upload Karein'
                  : 'Re-upload Needed'
                : isUr
                ? 'Manzoori Baqi Hai (Approval Pending)'
                : 'Approval Pending'}
            </h1>
            {isRejected ? (
              <div className="rounded-xl bg-red-950/50 border border-red-500/45 p-3.5 text-left space-y-1">
                <p className="text-xs font-bold text-red-300 uppercase tracking-wider">
                  {isUr ? 'Admin Paigham aur Wajah:' : 'Admin Message:'}
                </p>
                <p className="text-sm text-red-200 leading-relaxed">
                  {pendingApplication?.rejectReason ||
                    (isUr
                      ? 'Aapki CNIC ya Selfie tasveer saaf nahi hai. Profile mein ja kar saaf tasveerein dobara upload karein.'
                      : 'Your CNIC or Selfie photo is not clear. Please open your Profile and upload clear photos again.')}
                </p>
              </div>
            ) : (
              <p className="text-sm sm:text-base text-slate-300 leading-relaxed">
                {isUr
                  ? `Aapka khata (${currentUser.email || currentUser.phone || currentUser.fullName}) abhi tasdeeq ke marhalay mein hai. Kaam dekhne ke liye Admin ki manzoori zaroori hai.`
                  : `Your account (${currentUser.email || currentUser.phone || currentUser.fullName}) is currently awaiting verification. Admin approval is required before viewing jobs.`}
              </p>
            )}

            {!isRejected && (
              <div className="bg-[#131620] border border-[#D4AF37]/25 rounded-xl p-4 text-left space-y-2.5">
                {[
                  {
                    step: 1,
                    label: isUr ? 'Google Login + Mobile Number' : 'Google Login + Mobile Number',
                    status: isUr ? 'Done' : 'Done',
                    state: 'done' as const,
                  },
                  {
                    step: 2,
                    label: isUr ? 'Documents Submitted' : 'Documents Submitted',
                    status: isUr ? 'Done' : 'Done',
                    state: 'done' as const,
                  },
                  {
                    step: 3,
                    label: isUr ? 'Verification Pending' : 'Verification Pending',
                    status: isUr ? 'In Progress' : 'Pending',
                    state: 'pending' as const,
                  },
                  {
                    step: 4,
                    label: isUr ? 'Verified & Active' : 'Verified & Active',
                    status: isUr ? 'Waiting' : 'Waiting',
                    state: 'upcoming' as const,
                  },
                ].map((item) => (
                  <div
                    key={item.step}
                    className="flex items-center justify-between gap-3 py-1"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold shrink-0 ${
                          item.state === 'done'
                            ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                            : item.state === 'pending'
                            ? 'bg-[#D4AF37]/20 text-[#F4E4B0] border border-[#D4AF37]/50'
                            : 'bg-white/5 text-slate-400 border border-white/15'
                        }`}
                      >
                        {item.step}
                      </span>
                      <span
                        className={`text-sm font-semibold truncate ${
                          item.state === 'done'
                            ? 'text-white'
                            : item.state === 'pending'
                            ? 'text-[#F4E4B0]'
                            : 'text-slate-400'
                        }`}
                      >
                        {item.label}
                      </span>
                    </div>
                    <span
                      className={`text-xs font-bold shrink-0 ${
                        item.state === 'done'
                          ? 'text-emerald-400'
                          : item.state === 'pending'
                          ? 'text-[#D4AF37]'
                          : 'text-slate-500'
                      }`}
                    >
                      {item.status}
                    </span>
                  </div>
                ))}
              </div>
            )}

            <div className="pt-2 flex flex-col gap-2.5">
              <div className="flex flex-col sm:flex-row gap-2.5">
                <button
                  type="button"
                  onClick={onExitToCustomerApp}
                  className="flex-1 min-h-[46px] px-4 py-2.5 rounded-xl bg-[#131620] border border-[#D4AF37]/40 hover:border-[#D4AF37] text-white text-sm font-bold cursor-pointer"
                >
                  {isUr ? 'Home Par Jayein' : 'Back Home'}
                </button>
                <button
                  type="button"
                  onClick={() => void onSignOut()}
                  className="flex-1 min-h-[46px] px-4 py-2.5 rounded-xl border border-[#D4AF37]/30 hover:border-[#D4AF37] text-sm font-semibold text-white cursor-pointer"
                >
                  {isUr ? 'Account Badlein' : 'Switch Account'}
                </button>
              </div>
            </div>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#06070A] text-white">
      <header className="sticky top-0 z-30 bg-[#0B0D13]/95 backdrop-blur-md text-white border-b border-[#D4AF37]/20">
        <div className="max-w-6xl mx-auto px-3 sm:px-6 lg:px-10 h-16 flex items-center justify-between gap-2.5 sm:gap-4">
          <button
            type="button"
            onClick={onExitToCustomerApp}
            aria-label={isUr ? 'Home par jayein' : 'Back to home'}
            title={isUr ? 'Home par jayein' : 'Back to home'}
            className="shrink-0 flex items-center rounded-full cursor-pointer hover:opacity-90 active:scale-95 transition-transform focus:outline-none"
          >
            <BrandLogo size="sm" />
          </button>

          <span className="flex-1 min-w-0 text-center sm:text-left font-display text-sm min-[400px]:text-base sm:text-xl font-bold text-white whitespace-nowrap truncate">
            {isUr ? 'LahoreTask - Partner App' : 'LahoreTask - Partner App'}
          </span>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <div className="hidden lg:flex items-center gap-2 max-w-[200px]">
              <span className="text-xs text-slate-300 truncate">
                {workerProfile?.name || currentUser.fullName}
              </span>
              {workerProfile?.active && <VerifiedBadge language={language} />}
            </div>
            {onOpenRentalPartnerPortal && (isAdmin || isApprovedWeddingPartner) && (
              <button
                type="button"
                onClick={onOpenRentalPartnerPortal}
                className="hidden sm:inline-flex min-h-[38px] sm:min-h-[40px] px-3 sm:px-3.5 py-2 rounded-xl border border-[#D4AF37]/45 bg-[#131620] hover:bg-[#1A1F2E] text-xs font-bold text-[#F4E4B0] items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
              >
                <Crown className="w-3.5 h-3.5 text-[#D4AF37]" />
                <span>{isUr ? 'Shadi Rental Portal' : 'Wedding Rental Portal'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={onExitToCustomerApp}
              className="inline-flex min-h-[36px] sm:min-h-[40px] px-3 sm:px-3.5 py-1.5 sm:py-2 rounded-xl border border-[#D4AF37]/45 bg-[#131620] hover:bg-[#1A1F2E] text-xs font-bold text-[#F4E4B0] hover:text-white items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 transition-colors"
            >
              <Home className="w-3.5 h-3.5 text-[#D4AF37]" />
              <span>{isUr ? 'Home' : 'Home'}</span>
            </button>
            <button
              type="button"
              onClick={() => void onSignOut()}
              className="min-h-[36px] sm:min-h-[40px] px-3 sm:px-3.5 py-1.5 sm:py-2 rounded-xl bg-[#D4AF37] hover:bg-[#E5C76B] text-[#06070A] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>{isUr ? 'Logout Karein' : 'Sign Out'}</span>
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-3 sm:px-6 lg:px-10 py-4 sm:py-6 pb-24 md:pb-8 space-y-4 sm:space-y-5">
        {/* Persistent Payment Clear Banner — stays until partner taps OK */}
        {unackReleasedJobs.length > 0 && (
          <PartnerPaymentClearBanner
            jobs={unackReleasedJobs}
            language={language}
            onAcknowledge={handleAckReleasedJob}
            onViewCompleted={() => {
              selectPartnerTab('completed');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
          />
        )}

        {/* Clear Action Banner — shown ONLY when worker has confirmed active jobs needing action */}
        {workerActionBanner && (
          <div
            role="region"
            aria-label={isUr ? 'Ahem Kaam' : 'Confirmed job action banner'}
            data-testid="worker-top-action-banner"
            className="rounded-2xl bg-gradient-to-r from-emerald-950/90 via-[#0F1B17] to-[#121622] border border-emerald-400/60 px-3.5 py-3 sm:px-4 sm:py-3.5 flex items-center justify-between gap-3 shadow-[0_10px_28px_rgba(16,185,129,0.16)]"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-xl bg-emerald-500/20 border border-emerald-400/40 flex items-center justify-center shrink-0">
                <CheckCircle2 className="w-4 h-4 text-emerald-300" />
              </div>
              <p className="text-xs sm:text-sm font-bold text-white leading-snug break-words">
                {workerActionBanner.message}
              </p>
            </div>
            <button
              type="button"
              onClick={handleOpenBannerJob}
              data-testid="worker-action-banner-view-btn"
              className="min-h-[36px] px-3.5 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-[#06130E] text-xs font-extrabold shrink-0 cursor-pointer transition-colors"
            >
              {workerActionBanner.actionLabel}
            </button>
          </div>
        )}

        {/* Partner Earnings Summary Card — ALWAYS visible immediately on open */}
        <section
          aria-label={isUr ? 'Aapki kamai ka khulasa' : 'Partner earnings summary'}
          className="rounded-2xl bg-[#0B0D13] border border-[#D4AF37]/35 p-3 sm:p-4 space-y-2.5 shadow-[0_6px_24px_rgba(0,0,0,0.35)]"
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-xs sm:text-sm font-extrabold text-[#F4E4B0] uppercase tracking-wide">
              {isUr ? 'Aapki Kamai (80% Cash / 20% Company)' : 'Your Earnings (80% Cash / 20% Company)'}
            </h2>
            <button
              type="button"
              onClick={handleToggleNotifications}
              data-testid="worker-alerts-toggle-btn"
              className="relative inline-flex items-center gap-1.5 min-h-[34px] px-2.5 py-1 rounded-xl bg-[#131620] border border-[#D4AF37]/40 hover:border-[#D4AF37] text-xs font-bold text-[#F4E4B0] cursor-pointer transition-colors"
              aria-label={isUr ? 'Alerts aur Notifications' : 'Alerts & Notifications'}
            >
              <Bell className="w-3.5 h-3.5 text-[#D4AF37]" />
              <span>{isUr ? 'Alerts' : 'Alerts'}</span>
              {unreadAlerts.length > 0 && (
                <span className="px-1.5 py-0.5 rounded-full bg-emerald-500 text-[#06130E] text-[10px] font-extrabold leading-none tabular-nums">
                  {unreadAlerts.length}
                </span>
              )}
            </button>
          </div>

          <div className="grid grid-cols-3 gap-2 sm:gap-3">
            <button
              type="button"
              onClick={() => selectPartnerTab('completed')}
              className="text-left rounded-xl bg-[#131620] hover:bg-[#1A1F2E] border border-[#D4AF37]/25 p-2.5 sm:p-3.5 cursor-pointer transition-colors"
            >
              <span className="block text-[11px] sm:text-xs font-bold text-slate-300 leading-tight">
                {isUr ? 'Mukammal Kaam' : 'Completed Jobs'}
              </span>
              <span className="mt-1 block text-xl sm:text-2xl font-extrabold text-white tabular-nums">
                {isLoading || tabCounts.isAcceptedLoading ? '…' : unifiedCompletedCount}
              </span>
            </button>

            <div className="rounded-xl bg-emerald-950/50 border border-emerald-500/40 p-2.5 sm:p-3.5">
              <span className="block text-[11px] sm:text-xs font-bold text-emerald-300 leading-tight">
                {isUr ? 'Total Cash Kamai (80%)' : 'Total Cash Earned (80%)'}
              </span>
              <span className="mt-1 block text-base sm:text-2xl font-extrabold text-emerald-300 tabular-nums leading-tight break-words">
                {formatPKR(workerEarningsSummary.completedWorkerTotal)}
              </span>
            </div>

            <div className="rounded-xl bg-[#131620] border border-white/15 p-2.5 sm:p-3.5">
              <span className="block text-[11px] sm:text-xs font-bold text-amber-200 leading-tight">
                {isUr ? 'Company Advance (20%)' : 'Company Advance (20%)'}
              </span>
              <span className="mt-1 block text-base sm:text-2xl font-extrabold text-[#F4E4B0] tabular-nums leading-tight break-words">
                {formatPKR(workerEarningsSummary.completedAdminTotal)}
              </span>
            </div>
          </div>
        </section>

        {/* Notifications Panel — includes new jobs, accepted offers, confirmed bookings, customer chat messages & released payments */}
        <PartnerNotificationsPanel
          isOpen={showNotifications}
          releasedJobs={releasedJobs}
          alerts={allWorkerAlerts}
          highlightedUnreadIds={drawerUnreadIds}
          language={language}
          onClose={() => setShowNotifications(false)}
          onSelectAlert={handleSelectWorkerAlert}
          onOpenCompleted={() => {
            selectPartnerTab('completed');
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
        />

        {/* Top-Level Partner Navigation: Pending / Rate Sent / Confirmed / Completed */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div
            className="grid grid-cols-4 gap-1 w-full sm:flex-1 p-1 bg-[#131620] border border-[#D4AF37]/25 rounded-xl"
            role="tablist"
            aria-label={isUr ? 'Worker jobs tabs' : 'Worker jobs tabs'}
          >
            <button
              type="button"
              role="tab"
              aria-selected={partnerTab === 'new_tasks'}
              onClick={() => selectPartnerTab('new_tasks')}
              data-testid="worker-tab-pending"
              className={`min-h-[38px] px-1 sm:px-2 py-1.5 rounded-lg text-[10px] sm:text-xs font-bold tracking-tight leading-tight min-w-0 cursor-pointer transition-colors flex items-center justify-center gap-0.5 sm:gap-1 text-center tabular-nums ${
                partnerTab === 'new_tasks'
                  ? 'bg-[#D4AF37] text-[#06070A]'
                  : 'bg-[#0B0D13] text-slate-300 border border-white/10 hover:text-[#F4E4B0]'
              }`}
            >
              <span className="truncate">{isUr ? 'Naye Kaam' : 'Pending'}</span>
              {tabCounts.isLoading ? (
                <Loader2 className="w-3 h-3 animate-spin opacity-80 shrink-0" />
              ) : (
                <span
                  className={
                    tabCounts.newTasks > 0 && partnerTab !== 'new_tasks'
                      ? 'px-1 py-0.5 rounded-full bg-amber-500 text-[#09090B] text-[9px] sm:text-[10px] font-extrabold leading-none shrink-0'
                      : 'font-extrabold shrink-0'
                  }
                >
                  {tabCounts.newTasks > 0 && partnerTab !== 'new_tasks'
                    ? tabCounts.newTasks
                    : `(${tabCounts.newTasks})`}
                </span>
              )}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={partnerTab === 'my_bids'}
              onClick={() => selectPartnerTab('my_bids')}
              data-testid="worker-tab-rate-sent"
              className={`min-h-[38px] px-1 sm:px-2 py-1.5 rounded-lg text-[10px] sm:text-xs font-bold tracking-tight leading-tight min-w-0 cursor-pointer transition-colors flex items-center justify-center gap-0.5 sm:gap-1 text-center tabular-nums ${
                partnerTab === 'my_bids'
                  ? 'bg-[#D4AF37] text-[#06070A]'
                  : 'bg-[#0B0D13] text-slate-300 border border-white/10 hover:text-[#F4E4B0]'
              }`}
            >
              <span className="truncate">{isUr ? 'Rate Sent' : 'Rate Sent'}</span>
              {tabCounts.isLoading ? (
                <Loader2 className="w-3 h-3 animate-spin opacity-80 shrink-0" />
              ) : (
                <span className="font-extrabold shrink-0">({tabCounts.myBids})</span>
              )}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={partnerTab === 'my_jobs'}
              onClick={() => selectPartnerTab('my_jobs')}
              data-testid="worker-tab-confirmed"
              className={`min-h-[38px] px-1 sm:px-2 py-1.5 rounded-lg text-[10px] sm:text-xs font-bold tracking-tight leading-tight min-w-0 cursor-pointer transition-colors flex items-center justify-center gap-0.5 sm:gap-1 text-center tabular-nums ${
                partnerTab === 'my_jobs'
                  ? 'bg-[#D4AF37] text-[#06070A]'
                  : 'bg-[#0B0D13] text-slate-300 border border-white/10 hover:text-[#F4E4B0]'
              }`}
            >
              <span className="truncate">
                {inProgressTotalCount > 0
                  ? isUr
                    ? 'Jaari / Confirm'
                    : 'Active'
                  : isUr
                  ? 'Confirm'
                  : 'Confirmed'}
              </span>
              {tabCounts.isAcceptedLoading || isLoading ? (
                <Loader2 className="w-3 h-3 animate-spin opacity-80 shrink-0" />
              ) : (
                <span className="font-extrabold shrink-0">({unifiedActiveCount})</span>
              )}
              {tabCounts.newlyConfirmedCount > 0 && (
                <span className="px-1 py-0.5 rounded-full bg-red-500 text-white text-[9px] font-extrabold leading-none shrink-0">
                  +{tabCounts.newlyConfirmedCount}
                </span>
              )}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={partnerTab === 'completed'}
              onClick={() => selectPartnerTab('completed')}
              data-testid="partner-completed-tab"
              className={`min-h-[38px] px-1 sm:px-2 py-1.5 rounded-lg text-[10px] sm:text-xs font-bold tracking-tight leading-tight min-w-0 cursor-pointer transition-colors flex items-center justify-center gap-0.5 sm:gap-1 text-center tabular-nums ${
                partnerTab === 'completed'
                  ? 'bg-emerald-500 text-[#06130E]'
                  : 'bg-[#0B0D13] text-emerald-300 border border-emerald-500/35 hover:border-emerald-400'
              }`}
            >
              <span className="truncate">{isUr ? 'Mukammal' : 'Completed'}</span>
              {tabCounts.isAcceptedLoading || isLoading ? (
                <Loader2 className="w-3 h-3 animate-spin opacity-80 shrink-0" />
              ) : (
                <span className="font-extrabold shrink-0">({unifiedCompletedCount})</span>
              )}
            </button>
          </div>

          {notifPermission !== 'granted' && notifPermission !== 'unsupported' && (
            <button
              type="button"
              onClick={() =>
                void requestFreeWorkerNotificationPermission().then((res) =>
                  setNotifPermission(res)
                )
              }
              className="min-h-[40px] px-3.5 py-2 rounded-xl bg-emerald-600/20 border border-emerald-500/45 hover:bg-emerald-600/30 text-xs font-bold text-emerald-300 inline-flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
            >
              <Bell className="w-3.5 h-3.5" />
              <span>{isUr ? 'Naye Kaam Alert On Karein' : 'Enable Free Task Alerts'}</span>
            </button>
          )}
        </div>

        {(partnerTab === 'my_jobs' || partnerTab === 'completed') && isAdmin && (
          <div className="flex justify-end">
            <div
              className="inline-flex items-center gap-1 p-1 bg-[#131620] border border-[#D4AF37]/20 rounded-xl"
              role="group"
              aria-label={isUr ? 'Kaam ki taqseem chunein' : 'Filter job assignment scope'}
            >
              <button
                type="button"
                onClick={() => setScopeMode('assigned')}
                className={`min-h-[38px] px-3.5 py-1.5 rounded-lg text-xs sm:text-sm font-semibold cursor-pointer transition-colors ${
                  scopeMode === 'assigned'
                    ? 'bg-[#D4AF37] text-[#06070A]'
                    : 'text-slate-300 hover:text-[#E5C76B]'
                }`}
              >
                {isUr ? 'Mere Kaam' : 'Assigned to Me'}
              </button>
              <button
                type="button"
                onClick={() => setScopeMode('all')}
                className={`min-h-[38px] px-3.5 py-1.5 rounded-lg text-xs sm:text-sm font-semibold cursor-pointer transition-colors ${
                  scopeMode === 'all'
                    ? 'bg-[#D4AF37] text-[#06070A]'
                    : 'text-slate-300 hover:text-[#E5C76B]'
                }`}
              >
                {isUr ? 'Sab Kaam' : 'All Jobs'}
              </button>
            </div>
          </div>
        )}

        {/* Always mounted so free sound/bell alerts stay active across tabs */}
        <PartnerBiddingJobsPanel
          partnerUid={currentUser.id}
          workerProfile={workerProfile}
          language={language}
          activeTab={partnerTab}
          statusFilter={isCompletedTab ? 'Completed' : 'Active'}
          activeFixedCount={activeJobs.length}
          focusConfirmedJob={focusConfirmedJob}
          openChatRequest={openChatRequest}
          onOpenMyJobs={() => selectPartnerTab('my_jobs')}
          onOpenNewTasks={() => selectPartnerTab('new_tasks')}
          onCountsChange={handleCountsChange}
          onExitToCustomerApp={onExitToCustomerApp}
          isFirestoreApproved={isFirestoreApproved}
          onRefreshApproval={onRefreshApproval}
          onWorkerSpecialtyUpdated={onWorkerSpecialtyUpdated}
        />

        {(partnerTab === 'my_jobs' || partnerTab === 'completed') && (
        <>
        {errorMsg && (
          <div className="p-3.5 rounded-xl bg-red-950/60 border border-red-500/40 text-xs font-medium text-red-200">
            {errorMsg}
          </div>
        )}

        {(isLoading || tabCounts.isAcceptedLoading) && currentTabUnifiedCount === 0 ? (
          <div className="space-y-4" role="status" aria-live="polite">
            <div className="flex items-center justify-center gap-2.5 rounded-2xl bg-[#0B0D13] border border-[#D4AF37]/25 px-4 py-3 text-sm font-semibold text-[#F4E4B0]">
              <Loader2 className="w-4 h-4 animate-spin text-[#D4AF37] shrink-0" />
              <span>{isUr ? 'Jobs load ho rahe hain...' : 'Loading jobs...'}</span>
            </div>
            {[1, 2].map((row) => (
              <div
                key={row}
                className="bg-[#0B0D13] rounded-2xl border border-[#D4AF37]/20 p-6 animate-pulse space-y-3"
              >
                <div className="h-4 w-44 bg-[#1A1F2E] rounded" />
                <div className="h-5 w-72 bg-[#1A1F2E] rounded" />
                <div className="h-10 w-full bg-[#131620] rounded-xl" />
              </div>
            ))}
          </div>
        ) : currentTabUnifiedCount === 0 &&
          !(!isCompletedTab && (tabCounts.pendingVerificationCount || 0) > 0) ? (
          <div className="bg-[#0B0D13] rounded-2xl border border-[#D4AF37]/25 p-10 text-center">
            <Wrench className="w-8 h-8 text-[#D4AF37] mx-auto mb-3" />
            <h2 className="font-display text-xl font-bold text-white">
              {isUr
                ? isCompletedTab
                  ? 'Abhi koi mukammal kaam nahi hai'
                  : 'Abhi koi jaari kaam nahi hai'
                : isCompletedTab
                ? 'No completed jobs right now'
                : 'No active jobs right now'}
            </h2>
            <p className="mt-1.5 text-sm text-slate-400 max-w-md mx-auto">
              {scopeMode === 'assigned'
                ? isUr
                  ? 'Aapke naam par confirm kiye gaye kaam foran yahan nazar aayenge.'
                  : 'Jobs confirmed & assigned to you will appear here right away.'
                : isUr
                ? 'Nayi gahak bookings foran yahan nazar aayengi.'
                : 'New customer bookings will appear here in real time.'}
            </p>
          </div>
        ) : displayedJobs.length === 0 ? null : (
          <div className="space-y-4">
            {displayedJobs.map((job) => {
              const currentProgress = job.workerProgress || 'Pending';
              const updatedAtLabel = formatUpdatedTimestamp(job.workerUpdatedAt);
              const localized = getLocalizedBookingTitle(job, isUr);

              const isExpanded = Boolean(expandedBookingIds[job.id]);
              const areaSnippet = job.address?.split(',').slice(-1)[0]?.trim() || 'Lahore';

              return (
                <article
                  key={job.id}
                  id={`worker-fixed-booking-${job.id}`}
                  className={`bg-[#0B0D13] rounded-2xl p-3.5 sm:p-4 space-y-2.5 transition-all ${
                    highlightedFixedBookingId === job.id
                      ? 'border-2 border-[#D4AF37] ring-2 ring-emerald-400/50'
                      : 'border border-[#D4AF37]/25'
                  }`}
                >
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-400">
                        <span className="font-semibold text-[#E5C76B] tabular-nums">
                          {job.referenceCode}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{localized.category}</span>
                        <span aria-hidden="true">·</span>
                        <span
                          className={`inline-flex items-center gap-1 font-semibold ${
                            currentProgress === 'Job Completed'
                              ? 'text-emerald-400'
                              : currentProgress === 'Started Work' ||
                                currentProgress === 'On the Way'
                              ? 'text-[#E5C76B]'
                              : 'text-slate-300'
                          }`}
                        >
                          {currentProgress === 'Job Completed' ? (
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                          ) : currentProgress === 'On the Way' ? (
                            <Truck className="w-3.5 h-3.5" />
                          ) : currentProgress === 'Started Work' ? (
                            <Wrench className="w-3.5 h-3.5" />
                          ) : (
                            <Clock className="w-3.5 h-3.5" />
                          )}
                          <span>{formatProgressLabel(currentProgress, isUr)}</span>
                        </span>
                      </div>

                      <h2 className="mt-1 text-base sm:text-lg font-bold text-white truncate">
                        {localized.service}
                      </h2>

                      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-300">
                        <span className="inline-flex items-center gap-1 tabular-nums">
                          <Calendar className="w-3.5 h-3.5 text-[#D4AF37] shrink-0" />
                          <span>
                            {job.status === 'Completed' && (isUr ? 'Muqarrar Waqt: ' : 'Scheduled: ')}
                            {formatPreferredDateDisplay(job.date, language)} · {job.timeSlot}
                          </span>
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="w-3.5 h-3.5 text-[#D4AF37] shrink-0" />
                          <span>{areaSnippet}</span>
                        </span>
                        {job.status !== 'Completed' && updatedAtLabel && (
                          <span className="text-slate-500 tabular-nums">{updatedAtLabel}</span>
                        )}
                      </div>
                      {job.status === 'Completed' && (() => {
                        const completedLabel = formatCompletedDateDisplay(
                          job.workerUpdatedAt || job.createdAt,
                          language
                        );
                        if (!completedLabel) return null;
                        return (
                          <div className="mt-1.5 inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-950/90 border border-emerald-500/50 text-[11px] font-extrabold text-emerald-200 tabular-nums">
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                            <span>
                              {isUr ? 'Mukammal Hua:' : 'Completed:'} {completedLabel}
                            </span>
                          </div>
                        );
                      })()}
                    </div>

                    <div className="sm:text-right shrink-0 space-y-0.5">
                      <span className="block text-base sm:text-lg font-bold text-white tabular-nums">
                        {formatPKR(job.price, localized.priceUnit)}
                      </span>
                      {(() => {
                        const { workerShare, adminFee } = calcWorkerSplit(job.price);
                        const isJobDone = job.status === 'Completed';
                        return (
                          <div className="flex flex-wrap sm:justify-end items-center gap-1.5 text-[11px] font-bold tabular-nums">
                            <span className="text-emerald-400">
                              {isJobDone
                                ? isUr
                                  ? 'Cash Mil Gaya (80%):'
                                  : 'Cash Received (80%):'
                                : isUr
                                ? 'Cash Lena Hai (80%):'
                                : 'Collect Cash (80%):'}{' '}
                              {formatPKR(workerShare)}
                            </span>
                            <span className="text-slate-600" aria-hidden="true">·</span>
                            <span className="text-[#E5C76B]">
                              {isUr ? 'Company 20%:' : 'Company 20%:'} {formatPKR(adminFee)}
                            </span>
                          </div>
                        );
                      })()}
                      <p className="text-[11px] text-slate-400">
                        {formatPaymentStatusLabel(job.paymentStatus, isUr)}
                      </p>
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedBookingIds((prev) => ({ ...prev, [job.id]: !prev[job.id] }))
                        }
                        className="inline-flex items-center gap-1 text-xs font-semibold text-[#D4AF37] hover:text-[#F4E4B0] cursor-pointer"
                      >
                        <span>
                          {isExpanded
                            ? isUr
                              ? 'Chhupayein'
                              : 'Hide Details'
                            : isUr
                            ? 'Tafseel Dekhein'
                            : 'View Details'}
                        </span>
                        {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                  </div>

                  {isExpanded && (
                    <div className="space-y-2.5 pt-2.5 border-t border-[#D4AF37]/15">
                      <div className="flex items-center justify-between gap-2 pb-2 border-b border-white/10">
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedBookingIds((prev) => ({ ...prev, [job.id]: false }))
                          }
                          aria-label={isUr ? 'Wapas jayein' : 'Go back'}
                          className="min-h-[44px] px-3.5 py-2 rounded-xl bg-[#090B10] border border-[#D4AF37]/45 hover:border-[#D4AF37] hover:bg-[#1A2030] text-[#F4E4B0] hover:text-white text-xs sm:text-sm font-extrabold inline-flex items-center gap-1.5 shrink-0 cursor-pointer transition-all"
                        >
                          <ArrowLeft className="w-4 h-4 shrink-0" />
                          <span>{isUr ? 'Wapas' : 'Back'}</span>
                        </button>
                        <span className="text-[11px] font-bold text-slate-400 truncate">
                          {job.referenceCode}
                        </span>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 text-xs text-slate-300">
                      <p className="flex flex-wrap items-center gap-1.5 font-medium text-white">
                        <UserCheck className="w-3.5 h-3.5 text-[#D4AF37] shrink-0" />
                        <span>
                          {isUr
                            ? `Gahak: ${job.customerName || 'LahoreTask Gahak'}`
                            : `Client: ${job.customerName || 'LahoreTask Client'}`}
                          {job.assignedWorker ? ` · Partner: ${job.assignedWorker}` : ''}
                        </span>
                        {job.assignedWorker &&
                          (job.assignedWorkerVerified === true || workerProfile?.active) && (
                            <VerifiedBadge language={language} />
                          )}
                      </p>
                      {job.customerPhone && (
                        <p className="flex items-center gap-1.5 tabular-nums">
                          <Phone className="w-3.5 h-3.5 text-[#D4AF37] shrink-0" />
                          <span>{job.customerPhone}</span>
                        </p>
                      )}
                      <p className="text-slate-400">
                        {formatPaymentMethodLabel(job.paymentMethod, isUr)}
                      </p>
                      <p className="sm:col-span-2 lg:col-span-3 flex items-start gap-1.5">
                        <MapPin className="w-3.5 h-3.5 text-[#D4AF37] shrink-0 mt-0.5" />
                        <span>{job.address}</span>
                      </p>
                      {job.notes && (
                        <p className="sm:col-span-2 lg:col-span-3 text-slate-400">
                          {isUr ? `Gahak ki Hidayat: ${job.notes}` : `Client Notes: ${job.notes}`}
                        </p>
                      )}
                      </div>
                    </div>
                  )}

                  {/* Live Progress Action Controls */}
                  {(() => {
                    const isJobCancelled = job.status === 'Cancelled';
                    const isJobCompletedFinal =
                      job.status === 'Completed' || currentProgress === 'Job Completed';
                    const isJobFinished = isJobCancelled || isJobCompletedFinal;

                    if (isJobFinished) {
                      return (
                        <div className="pt-3 border-t border-[#D4AF37]/15">
                          <div
                            className={`min-h-[46px] px-4 py-2.5 rounded-xl text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 w-full sm:w-auto ${
                              isJobCancelled
                                ? 'bg-red-950/60 text-red-200 border border-red-500/50'
                                : 'bg-emerald-700 text-white border border-emerald-500'
                            }`}
                          >
                            {isJobCancelled ? (
                              <Clock className="w-4 h-4 shrink-0" />
                            ) : (
                              <CheckCircle2 className="w-4 h-4 shrink-0" />
                            )}
                            <span>
                              {isJobCancelled
                                ? isUr
                                  ? 'Mansookh'
                                  : 'Cancelled'
                                : isUr
                                ? 'Kaam Mukammal'
                                : 'Job Completed'}
                            </span>
                          </div>
                        </div>
                      );
                    }

                    return (
                      <div className="pt-3 border-t border-[#D4AF37]/15">
                        <span className="block text-xs font-semibold text-slate-400 mb-2">
                          {isUr ? 'Kaam Ki Halat Update Karein' : 'Update Job Status'}
                        </span>
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                          {PROGRESS_STEPS.map((step) => {
                            const isCurrent = currentProgress === step.value;
                            const isDisabled = updatingId === job.id || isCurrent;

                            return (
                              <button
                                key={step.value}
                                type="button"
                                disabled={isDisabled}
                                onClick={() => void handleProgressClick(job.id, step.value)}
                                className={`min-h-[46px] px-4 py-2.5 rounded-xl text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:cursor-default ${
                                  isCurrent
                                    ? step.value === 'Job Completed'
                                      ? 'bg-emerald-700 text-white border border-emerald-500'
                                      : 'bg-[#D4AF37] text-[#06070A] border border-[#D4AF37]'
                                    : 'bg-[#131620] border border-[#D4AF37]/30 text-white hover:border-[#D4AF37]'
                                }`}
                              >
                                {updatingId === job.id && !isCurrent ? (
                                  <Loader2 className="w-4 h-4 animate-spin" />
                                ) : step.value === 'On the Way' ? (
                                  <Truck className="w-4 h-4" />
                                ) : step.value === 'Started Work' ? (
                                  <Wrench className="w-4 h-4" />
                                ) : (
                                  <CheckCircle2 className="w-4 h-4" />
                                )}
                                <span>
                                  {updatingId === job.id && !isCurrent
                                    ? isUr
                                      ? 'Update Ho Raha Hai...'
                                      : 'Updating...'
                                    : isUr
                                    ? step.labelUr
                                    : step.labelEn}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })()}
                </article>
              );
            })}
          </div>
        )}
        </>
        )}
      </main>
    </div>
  );
};
