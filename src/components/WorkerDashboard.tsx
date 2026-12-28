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
import { isWorkerProfileApproved } from '../types/jobs';
import { getStoredLanguage } from '../utils/i18n';
import { doesJobMatchWorker } from '../utils/workerMatching';
import { BrandLogo } from './BrandLogo';
import {
  PartnerBiddingJobsPanel,
  PartnerPanelCounts,
  PartnerTabMode,
} from './jobs/PartnerBiddingJobsPanel';
import { VerifiedBadge } from './VerifiedBadge';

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
  homeSignal?: number;
}

const PROGRESS_STEPS: { value: WorkerProgress; labelEn: string; labelUr: string }[] = [
  { value: 'On the Way', labelEn: 'On the Way', labelUr: 'Raste Mein Hoon' },
  { value: 'Started Work', labelEn: 'Started Work', labelUr: 'Kaam Shuru' },
  { value: 'Job Completed', labelEn: 'Completed', labelUr: 'Kaam Mukammal' },
];

function formatUpdatedTimestamp(iso: string | undefined, isUr: boolean): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString(isUr ? 'en-PK' : 'en-PK', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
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
  const [statusTab, setStatusTab] = useState<'Active' | 'Completed'>('Active');
  const [partnerTab, setPartnerTab] = useState<PartnerTabMode>('new_tasks');
  const [tabCounts, setTabCounts] = useState<PartnerPanelCounts>({
    newTasks: 0,
    myBids: 0,
    acceptedJobs: 0,
    activeConfirmedCount: 0,
    completedConfirmedCount: 0,
    pendingVerificationCount: 0,
    activeConfirmedPayoutRs: 0,
    completedConfirmedPayoutRs: 0,
    completedConfirmedFeeRs: 0,
    newlyConfirmedCount: 0,
    isLoading: true,
    isAcceptedLoading: true,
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

  const handlePartnerHome = useCallback(() => {
    setPartnerTab('new_tasks');
    setStatusTab('Active');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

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

  const handleCountsChange = useCallback((counts: PartnerPanelCounts) => {
    setTabCounts((prev) => {
      if (
        prev.newTasks === counts.newTasks &&
        prev.myBids === counts.myBids &&
        prev.acceptedJobs === counts.acceptedJobs &&
        prev.activeConfirmedCount === counts.activeConfirmedCount &&
        prev.completedConfirmedCount === counts.completedConfirmedCount &&
        (prev.pendingVerificationCount || 0) === (counts.pendingVerificationCount || 0) &&
        prev.activeConfirmedPayoutRs === counts.activeConfirmedPayoutRs &&
        prev.completedConfirmedPayoutRs === counts.completedConfirmedPayoutRs &&
        prev.completedConfirmedFeeRs === counts.completedConfirmedFeeRs &&
        prev.newlyConfirmedCount === counts.newlyConfirmedCount &&
        prev.isLoading === counts.isLoading &&
        prev.isAcceptedLoading === counts.isAcceptedLoading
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
    () => scopedBookings.filter((b) => b.status === 'Upcoming'),
    [scopedBookings]
  );

  const completedJobs = useMemo(
    () => scopedBookings.filter((b) => b.status === 'Completed'),
    [scopedBookings]
  );

  const unifiedActiveCount = activeJobs.length + tabCounts.activeConfirmedCount;
  const unifiedCompletedCount = completedJobs.length + tabCounts.completedConfirmedCount;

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

  const displayedJobs = statusTab === 'Active' ? activeJobs : completedJobs;
  const currentTabUnifiedCount =
    statusTab === 'Active' ? unifiedActiveCount : unifiedCompletedCount;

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
            onClick={handlePartnerHome}
            aria-label={isUr ? 'Partner Dashboard Ghar' : 'Partner Dashboard Home'}
            title={isUr ? 'Partner Dashboard' : 'Partner Dashboard'}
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
              onClick={handlePartnerHome}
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

      <main className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-10 py-6 sm:py-8 pb-24 md:pb-8 space-y-6">
        {/* Strict Partner Mode Navigation: New Tasks / My Bids / My Jobs */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="grid grid-cols-3 gap-1.5 w-full sm:flex-1 p-1 bg-[#131620] border border-[#D4AF37]/25 rounded-xl">
            <button
              type="button"
              onClick={() => setPartnerTab('new_tasks')}
              className={`min-h-[54px] px-1.5 sm:px-3 py-2 rounded-lg text-[11px] sm:text-sm font-bold cursor-pointer transition-colors flex flex-col items-center justify-center gap-0.5 text-center leading-tight ${
                partnerTab === 'new_tasks'
                  ? 'bg-[#D4AF37] text-[#06070A]'
                  : 'bg-[#0B0D13] text-slate-300 border border-white/10 hover:text-[#F4E4B0]'
              }`}
            >
              <span>{isUr ? 'Pending Jobs' : 'Pending Jobs'}</span>
              {tabCounts.isLoading ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin opacity-80 shrink-0" />
              ) : (
                <span className="text-xs sm:text-sm font-extrabold tabular-nums">
                  {tabCounts.newTasks}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setPartnerTab('my_bids')}
              className={`min-h-[54px] px-1.5 sm:px-3 py-2 rounded-lg text-[11px] sm:text-sm font-bold cursor-pointer transition-colors flex flex-col items-center justify-center gap-0.5 text-center leading-tight ${
                partnerTab === 'my_bids'
                  ? 'bg-[#D4AF37] text-[#06070A]'
                  : 'bg-[#0B0D13] text-slate-300 border border-white/10 hover:text-[#F4E4B0]'
              }`}
            >
              <span>{isUr ? 'Rate Sent Jobs' : 'Rate Sent Jobs'}</span>
              {tabCounts.isLoading ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin opacity-80 shrink-0" />
              ) : (
                <span className="text-xs sm:text-sm font-extrabold tabular-nums">
                  {tabCounts.myBids}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setPartnerTab('my_jobs')}
              className={`relative min-h-[54px] px-1.5 sm:px-3 py-2 rounded-lg text-[11px] sm:text-sm font-bold cursor-pointer transition-colors flex flex-col items-center justify-center gap-0.5 text-center leading-tight ${
                partnerTab === 'my_jobs'
                  ? 'bg-[#D4AF37] text-[#06070A]'
                  : 'bg-[#0B0D13] text-slate-300 border border-white/10 hover:text-[#F4E4B0]'
              }`}
            >
              <span>{isUr ? 'Confirmed Jobs' : 'Confirmed Jobs'}</span>
              {tabCounts.isAcceptedLoading || isLoading ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin opacity-80 shrink-0" />
              ) : (
                <span className="text-xs sm:text-sm font-extrabold tabular-nums">
                  {unifiedActiveCount}
                </span>
              )}
              {tabCounts.newlyConfirmedCount > 0 && (
                <span className="absolute -top-1.5 -right-1 px-1.5 py-0.5 rounded-full bg-red-500 text-white text-[9px] font-extrabold leading-none">
                  +{tabCounts.newlyConfirmedCount}
                </span>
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
              className="min-h-[40px] px-3.5 py-2 rounded-xl bg-emerald-600/20 border border-emerald-500/45 hover:bg-emerald-600/30 text-xs font-bold text-emerald-300 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Bell className="w-3.5 h-3.5" />
              <span>{isUr ? 'Naye Kaam Alert On Karein' : 'Enable Free Task Alerts'}</span>
            </button>
          )}
        </div>

        {partnerTab === 'my_jobs' && (
        <>
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pt-2 border-t border-white/10">
          <div>
            <h1 className="font-display text-2xl sm:text-3xl font-bold text-white flex items-center gap-2">
              <CheckCircle2 className="w-6 h-6 text-emerald-400 shrink-0" />
              <span>{isUr ? 'Confirmed Jobs' : 'Confirmed Jobs'}</span>
            </h1>
            <p className="mt-1 text-sm sm:text-base text-slate-400">
              {isUr
                ? 'Aapke naam par confirm kiye gaye sab kaam — chat, OTP aur fixed bookings ek jagah.'
                : 'All jobs confirmed & assigned to you — chat offers and instant courier deliveries in one unified list.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {isAdmin && (
              <div
                className="inline-flex items-center gap-1 p-1 bg-[#131620] border border-[#D4AF37]/20 rounded-xl"
                role="group"
                aria-label={isUr ? 'Kaam ki taqseem chunein' : 'Filter job assignment scope'}
              >
                <button
                  type="button"
                  onClick={() => setScopeMode('assigned')}
                  className={`min-h-[40px] px-3.5 py-1.5 rounded-lg text-sm font-semibold cursor-pointer transition-colors ${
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
                  className={`min-h-[40px] px-3.5 py-1.5 rounded-lg text-sm font-semibold cursor-pointer transition-colors ${
                    scopeMode === 'all'
                      ? 'bg-[#D4AF37] text-[#06070A]'
                      : 'text-slate-300 hover:text-[#E5C76B]'
                  }`}
                >
                  {isUr ? 'Sab Kaam' : 'All Jobs'}
                </button>
              </div>
            )}

            <div
              className="inline-flex items-center gap-1 p-1 bg-[#131620] border border-[#D4AF37]/20 rounded-xl"
              role="tablist"
              aria-label={isUr ? 'Kaam ki halat ke mutabiq dekhein' : 'Job status filter'}
            >
              <button
                type="button"
                role="tab"
                aria-selected={statusTab === 'Active'}
                onClick={() => setStatusTab('Active')}
                className={`min-h-[40px] px-3.5 py-1.5 rounded-lg text-sm font-semibold cursor-pointer transition-colors tabular-nums ${
                  statusTab === 'Active'
                    ? 'bg-[#D4AF37] text-[#06070A]'
                    : 'text-slate-300 hover:text-[#E5C76B]'
                }`}
              >
                {isUr
                  ? isLoading || tabCounts.isAcceptedLoading
                    ? 'Jaari'
                    : `Jaari (${unifiedActiveCount})`
                  : isLoading || tabCounts.isAcceptedLoading
                  ? 'Active'
                  : `Active (${unifiedActiveCount})`}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={statusTab === 'Completed'}
                onClick={() => setStatusTab('Completed')}
                className={`min-h-[40px] px-3.5 py-1.5 rounded-lg text-sm font-semibold cursor-pointer transition-colors tabular-nums ${
                  statusTab === 'Completed'
                    ? 'bg-[#D4AF37] text-[#06070A]'
                    : 'text-slate-300 hover:text-[#E5C76B]'
                }`}
              >
                {isUr
                  ? isLoading || tabCounts.isAcceptedLoading
                    ? 'Mukammal'
                    : `Mukammal (${unifiedCompletedCount})`
                  : isLoading || tabCounts.isAcceptedLoading
                  ? 'Completed'
                  : `Completed (${unifiedCompletedCount})`}
              </button>
            </div>
          </div>
        </div>

        {/* Worker 80% / Platform 20% Unified Earnings Summary */}
        <section
          aria-label={isUr ? 'Partner 80 fisad payout ka hisab' : 'Partner 80 percent payout summary'}
          className="grid grid-cols-1 sm:grid-cols-3 gap-3"
        >
          <div className="rounded-2xl bg-[#0B0D13] border border-emerald-500/35 p-4">
            <span className="block text-xs font-semibold text-emerald-300">
              {isUr ? 'Mukammal Kamai (80% Partner Payout)' : 'Completed Earnings (80% Partner Payout)'}
            </span>
            <span className="mt-1 block text-xl sm:text-2xl font-extrabold text-emerald-400 tabular-nums">
              {formatPKR(workerEarningsSummary.completedWorkerTotal)}
            </span>
          </div>

          <div className="rounded-2xl bg-[#0B0D13] border border-[#D4AF37]/35 p-4">
            <span className="block text-xs font-semibold text-[#F4E4B0]">
              {isUr ? 'Jaari Kaam ka Hissa (80% Partner Payout)' : 'Active Jobs Share (80% Partner Payout)'}
            </span>
            <span className="mt-1 block text-xl sm:text-2xl font-extrabold text-[#E5C76B] tabular-nums">
              {formatPKR(workerEarningsSummary.activeWorkerTotal)}
            </span>
          </div>

          <div className="rounded-2xl bg-[#0B0D13] border border-white/15 p-4">
            <span className="block text-xs font-semibold text-slate-400">
              {isUr ? 'Platform Fee (20% Mukammal Par)' : 'Platform Fee (20% on Completed)'}
            </span>
            <span className="mt-1 block text-xl sm:text-2xl font-extrabold text-white tabular-nums">
              {formatPKR(workerEarningsSummary.completedAdminTotal)}
            </span>
          </div>
        </section>
        </>
        )}

        {/* Always mounted so free sound/bell alerts stay active across tabs */}
        <PartnerBiddingJobsPanel
          partnerUid={currentUser.id}
          workerProfile={workerProfile}
          language={language}
          activeTab={partnerTab}
          statusFilter={statusTab}
          onOpenMyJobs={() => setPartnerTab('my_jobs')}
          onCountsChange={handleCountsChange}
          onExitToCustomerApp={handlePartnerHome}
          isFirestoreApproved={isFirestoreApproved}
          onRefreshApproval={onRefreshApproval}
        />

        {partnerTab === 'my_jobs' && (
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
          !(statusTab === 'Active' && (tabCounts.pendingVerificationCount || 0) > 0) ? (
          <div className="bg-[#0B0D13] rounded-2xl border border-[#D4AF37]/25 p-10 text-center">
            <Wrench className="w-8 h-8 text-[#D4AF37] mx-auto mb-3" />
            <h2 className="font-display text-xl font-bold text-white">
              {isUr
                ? statusTab === 'Active'
                  ? 'Abhi koi jaari kaam nahi hai'
                  : 'Abhi koi mukammal kaam nahi hai'
                : `No ${statusTab.toLowerCase()} jobs right now`}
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
              const updatedAtLabel = formatUpdatedTimestamp(job.workerUpdatedAt, isUr);
              const localized = getLocalizedBookingTitle(job, isUr);

              const isExpanded = Boolean(expandedBookingIds[job.id]);
              const areaSnippet = job.address?.split(',').slice(-1)[0]?.trim() || 'Lahore';

              return (
                <article
                  key={job.id}
                  className="bg-[#0B0D13] rounded-2xl border border-[#D4AF37]/25 p-3.5 sm:p-4 space-y-2.5"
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
                          <span>{job.date} · {job.timeSlot}</span>
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="w-3.5 h-3.5 text-[#D4AF37] shrink-0" />
                          <span>{areaSnippet}</span>
                        </span>
                        {updatedAtLabel && (
                          <span className="text-slate-500 tabular-nums">{updatedAtLabel}</span>
                        )}
                      </div>
                    </div>

                    <div className="sm:text-right shrink-0 space-y-0.5">
                      <span className="block text-base sm:text-lg font-bold text-white tabular-nums">
                        {formatPKR(job.price, localized.priceUnit)}
                      </span>
                      {(() => {
                        const { workerShare, adminFee } = calcWorkerSplit(job.price);
                        return (
                          <div className="flex flex-wrap sm:justify-end items-center gap-1.5 text-[11px] font-bold tabular-nums">
                            <span className="text-emerald-400">
                              80%: {formatPKR(workerShare)}
                            </span>
                            <span className="text-slate-600" aria-hidden="true">·</span>
                            <span className="text-[#E5C76B]">
                              20%: {formatPKR(adminFee)}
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
                        <span>{isExpanded ? 'Hide Details' : 'View Details'}</span>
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
                  <div className="pt-3 border-t border-[#D4AF37]/15">
                    <span className="block text-xs font-semibold text-slate-400 mb-2">
                      {isUr ? 'Kaam Ki Halat Update Karein' : 'Update Job Status'}
                    </span>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      {PROGRESS_STEPS.map((step) => {
                        const isCurrent = currentProgress === step.value;
                        const isJobFinished =
                          job.status === 'Completed' || currentProgress === 'Job Completed';
                        const isDisabled =
                          updatingId === job.id ||
                          isCurrent ||
                          (isJobFinished && step.value !== 'Job Completed');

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
                                : isJobFinished
                                ? 'bg-[#131620] text-slate-600 border border-[#D4AF37]/10'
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
