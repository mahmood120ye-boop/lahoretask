import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Clock,
  CreditCard,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  MapPin,
  MessageCircle,
  MessageSquare,
  Mic,
  Phone,
  RotateCcw,
  ShieldCheck,
  Star,
  Trash2,
  Truck,
  UserCheck,
  Wrench,
  X,
  XCircle,
} from 'lucide-react';
import {
  formatAreaOptionLabel,
  formatPKR,
  SERVICE_CATEGORIES,
} from '../data/services';
import { extractFirestoreErrorMessage } from '../firebase';
import {
  cancelExpiredRejectedJob,
  expireStalePendingServiceJob,
  customerAcceptBid,
  customerAcceptPartnerRate,
  customerApproveRevisedQuote,
  customerCancelOpenJob,
  customerConfirmAndReleaseEscrow,
  customerDeleteOpenJob,
  customerRateCompletedJob,
  customerRejectPartnerRate,
  customerRejectRevisedQuote,
  extractPaymentRejectionReason,
  fetchEscrowDetails,
  fetchJobOtpSecrets,
  getJobEscrowBreakdownAmounts,
  isJobAdvanceAwaitingVerification,
  isJobEscrowConfirmed,
  isJobOfferAcceptedAwaitingPayment,
  isJobPaymentRejected,
  isUnpaidOfferTimerExpired,
  JobChatUnreadSummary,
  raiseJobDispute,
  REJECTED_PAYMENT_BANNER_EN,
  REJECTED_PAYMENT_BANNER_UR,
  REJECTED_TIMER_WARNING_EN,
  REJECTED_TIMER_WARNING_UR,
  subscribeBidsForJob,
  subscribeCustomerServiceJobs,
  subscribeJobChatUnreadSummary,
  subscribeRevisedQuotes,
} from '../services/jobsService';
import { triggerFreeCustomerPaymentAlert } from '../services/taskNotificationService';
import { buildOfficialWhatsappSupportUrl } from '../services/rentalService';
import {
  ActiveWorkerOption,
  BookingRecord,
  BookingStatus,
  LanguageMode,
  ServiceCategory,
  SubService,
  UserProfile,
} from '../types';
import {
  isOpenForBidsStatus,
  SERVICE_JOB_STATUS,
  ServiceJobBid,
  ServiceJobEscrowDetails,
  ServiceJobOtpSecrets,
  ServiceJobRequest,
  ServiceJobRevisedQuote,
} from '../types/jobs';
import { computeServiceCommissionSplit } from '../utils/commission';
import {
  computeHandymanEscrowAdvance,
  formatTimeAgo,
  getJobCategoryDisplayName,
  isFixedBookingMarkedExpired,
  isPendingServiceJobExpired,
  isServiceJobMarkedExpired,
} from '../utils/handymanAutoDetect';
import {
  formatJobDisplayStatusLabel,
  formatPreferredDateDisplay,
  formatPreferredTimeDisplay,
  getAdvancePayButtonLabel,
  getEscrowBreakdownLabels,
  getStoredLanguage,
} from '../utils/i18n';
import {
  classifyFixedBookingForCustomer,
  classifyServiceJobForCustomer,
  compareClassifiedCustomerBookings,
  CustomerBookingsFilterTab,
  CustomerClassifiedBooking,
  getCustomerActionCount,
  matchesCustomerBookingsFilterTab,
} from '../utils/bookingSorting';
import { JobEscrowPaymentModal } from './jobs/JobEscrowPaymentModal';
import { MaskedJobChatModal } from './jobs/MaskedJobChatModal';
import { JobReleaseSuccessModal } from './jobs/JobReleaseSuccessModal';
import { PaymentVerificationActions } from './jobs/PaymentVerificationActions';
import { PhotoLightboxModal } from './PhotoLightboxModal';
import { VerifiedBadge } from './VerifiedBadge';

interface BookingsViewProps {
  bookings: BookingRecord[];
  handymanJobs?: ServiceJobRequest[];
  handymanJobsLoading?: boolean;
  handymanJobsError?: string;
  activeWorkers?: ActiveWorkerOption[];
  currentUser?: UserProfile | null;
  language?: LanguageMode;
  isLoading: boolean;
  onCancelBooking: (bookingId: string) => Promise<void>;
  onCancelHandymanJob?: (jobId: string) => Promise<void>;
  onDeleteHandymanJob?: (jobId: string) => Promise<'deleted' | 'cancelled'>;
  onHandymanJobUpdated?: (updated: ServiceJobRequest) => void;
  onSubmitFeedback: (bookingId: string, rating: number, review: string) => Promise<void>;
  onRebookService: (service: SubService, category: ServiceCategory) => void;
  onBrowseServices: () => void;
  onRequireLogin?: () => void;
  deepLinkAction?: {
    nonce: number;
    source: 'service_job' | 'booking';
    targetId: string;
    targetModal: 'details' | 'otp' | 'chat_offers' | 'rate';
  } | null;
  onDeepLinkHandled?: () => void;
}

type FilterTab = CustomerBookingsFilterTab;

const RATING_LABELS_EN: Record<number, string> = {
  1: 'Poor',
  2: 'Fair',
  3: 'Good',
  4: 'Very Good',
  5: 'Excellent',
};

const RATING_LABELS_UR: Record<number, string> = {
  1: 'Kharab',
  2: 'Theek',
  3: 'Acha',
  4: 'Bohat Acha',
  5: 'Shandaar',
};

function formatStatusLabel(status: BookingStatus, lang: LanguageMode): string {
  if (lang !== 'ur') return status;
  if (status === 'Upcoming') return 'Aanay Wali';
  if (status === 'Completed') return 'Mukammal';
  if (status === 'Cancelled') return 'Mansookh';
  return status;
}

function formatProgressLabel(progress: string, lang: LanguageMode): string {
  if (lang !== 'ur') return progress;
  if (progress === 'On the Way') return 'Raste Mein';
  if (progress === 'Started Work') return 'Kaam Shuru';
  if (progress === 'Job Completed') return 'Kaam Mukammal';
  if (progress === 'Pending') return 'Intezar';
  return progress;
}

function formatPaymentMethodLabel(method: string, lang: LanguageMode): string {
  if (lang !== 'ur') return method;
  if (method === 'Direct Transfer to Admin JazzCash/EasyPaisa') {
    return 'JazzCash / EasyPaisa Advance';
  }
  if (method === 'Cash on Arrival') {
    return 'Kaam Ke Waqt Naqad';
  }
  return method;
}

function formatPaymentStatusLabel(status: string, lang: LanguageMode): string {
  if (lang !== 'ur') return status;
  if (status === 'Paid') return 'Ada Shuda';
  if (status === 'Pending') return 'Baqi';
  if (status === 'Awaiting Wallet PIN') return 'PIN Ka Intezar';
  return status;
}

function formatCountdown(targetIso?: string): string {
  if (!targetIso) return '';
  const diff = new Date(targetIso).getTime() - Date.now();
  if (diff <= 0) return '00:00:00';
  const h = Math.floor(diff / 3600000);
  const m = Math.floor((diff % 3600000) / 60000);
  const s = Math.floor((diff % 60000) / 1000);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function getServiceParentCategoryTitle(
  categoryId: string | undefined,
  lang: LanguageMode
): string {
  const isUr = lang === 'ur';
  const matched = categoryId
    ? SERVICE_CATEGORIES.find((c) => c.id === categoryId)
    : undefined;
  if (matched) {
    return isUr ? matched.romanTitle : matched.name;
  }
  return isUr ? 'Handyman Aur Ghar Ke Kaam' : 'Handyman & Home Services';
}

export const BookingsView: React.FC<BookingsViewProps> = ({
  bookings,
  handymanJobs: liftedHandymanJobs,
  handymanJobsLoading: liftedHandymanJobsLoading,
  handymanJobsError: liftedHandymanJobsError,
  activeWorkers = [],
  currentUser = null,
  language = getStoredLanguage(),
  isLoading,
  onCancelBooking,
  onCancelHandymanJob,
  onDeleteHandymanJob,
  onHandymanJobUpdated,
  onSubmitFeedback,
  onRebookService,
  onBrowseServices,
  onRequireLogin: _onRequireLogin = () => {},
  deepLinkAction = null,
  onDeepLinkHandled,
}) => {
  const isUr = language === 'ur';
  const breakdownLabels = getEscrowBreakdownLabels(language);
  const ratingLabels = isUr ? RATING_LABELS_UR : RATING_LABELS_EN;
  const usesLiftedJobs = liftedHandymanJobs !== undefined;

  const hasUserSelectedFilterRef = useRef(false);
  const [filter, setFilter] = useState<FilterTab>('Upcoming');
  const [localHandymanJobs, setLocalHandymanJobs] = useState<ServiceJobRequest[]>([]);
  const [localHandymanJobsLoading, setLocalHandymanJobsLoading] = useState(false);
  const [localHandymanJobsError, setLocalHandymanJobsError] = useState('');
  const [pendingCancelId, setPendingCancelId] = useState<string | null>(null);
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const [pendingJobActionId, setPendingJobActionId] = useState<{
    jobId: string;
    action: 'cancel' | 'delete';
  } | null>(null);
  const [busyJobId, setBusyJobId] = useState<string | null>(null);
  const [cancelError, setCancelError] = useState<string>('');

  const [ratingDrafts, setRatingDrafts] = useState<Record<string, number>>({});
  const [hoverRating, setHoverRating] = useState<Record<string, number>>({});
  const [reviewDrafts, setReviewDrafts] = useState<Record<string, string>>({});
  const [submittingFeedbackId, setSubmittingFeedbackId] = useState<string | null>(null);
  const [feedbackErrors, setFeedbackErrors] = useState<Record<string, string>>({});
  const reviewRefs = useRef<Record<string, HTMLTextAreaElement | null>>({});

  // Handyman booking lifecycle state (bids, 20% Escrow, OTPs, chat, revised quotes, release/rating)
  const [bidsByJob, setBidsByJob] = useState<Record<string, ServiceJobBid[]>>({});
  const [quotesByJob, setQuotesByJob] = useState<Record<string, ServiceJobRevisedQuote[]>>({});
  const [otpsByJob, setOtpsByJob] = useState<Record<string, ServiceJobOtpSecrets>>({});
  const [revealedOtpByKey, setRevealedOtpByKey] = useState<Record<string, boolean>>({});
  const [escrowDetailsByJob, setEscrowDetailsByJob] = useState<
    Record<string, ServiceJobEscrowDetails>
  >({});
  const [chatJob, setChatJob] = useState<ServiceJobRequest | null>(null);
  const [paymentModalJob, setPaymentModalJob] = useState<ServiceJobRequest | null>(null);
  const [releaseSuccessJob, setReleaseSuccessJob] = useState<ServiceJobRequest | null>(null);
  const [chatUnreadByJob, setChatUnreadByJob] = useState<Record<string, JobChatUnreadSummary>>({});
  const [selectedDetailJobId, setSelectedDetailJobId] = useState<string | null>(null);
  const [lightbox, setLightbox] = useState<{ url: string; caption?: string } | null>(null);
  const [actionBusyId, setActionBusyId] = useState<string | null>(null);
  const [actionInfoMsg, setActionInfoMsg] = useState('');
  const [jobActionErrors, setJobActionErrors] = useState<Record<string, string>>({});
  const [expandedCardIds, setExpandedCardIds] = useState<Record<string, boolean>>({});
  const [expandedBookingIds, setExpandedBookingIds] = useState<Record<string, boolean>>({});
  const [countdownTick, setCountdownTick] = useState(0);
  const [submittedTxnByJob, setSubmittedTxnByJob] = useState<Record<string, boolean>>({});
  const [quoteTidById, setQuoteTidById] = useState<Record<string, string>>({});
  const [disputeByJob, setDisputeByJob] = useState<Record<string, string>>({});
  const [showDisputeJobId, setShowDisputeJobId] = useState<string | null>(null);
  const [jobRatingByJob, setJobRatingByJob] = useState<Record<string, number>>({});
  const [jobReviewByJob, setJobReviewByJob] = useState<Record<string, string>>({});
  const [ratingToast, setRatingToast] = useState<string>('');
  const [releasedJobsMap, setReleasedJobsMap] = useState<Record<string, ServiceJobRequest>>({});

  useEffect(() => {
    if (!ratingToast) return;
    const t = window.setTimeout(() => setRatingToast(''), 4500);
    return () => window.clearTimeout(t);
  }, [ratingToast]);

  useEffect(() => {
    if (usesLiftedJobs) return;
    if (!currentUser?.id) {
      setLocalHandymanJobs([]);
      setLocalHandymanJobsError('');
      setLocalHandymanJobsLoading(false);
      return;
    }
    setLocalHandymanJobsLoading(true);
    setLocalHandymanJobsError('');
    const unsub = subscribeCustomerServiceJobs(
      currentUser.id,
      (jobs) => {
        setLocalHandymanJobs(jobs);
        setLocalHandymanJobsLoading(false);
      },
      (err) => {
        setLocalHandymanJobsError(
          isUr
            ? `Bookings load karne mein masla aaya: ${extractFirestoreErrorMessage(err)}`
            : `Firestore error loading Handyman bookings: ${extractFirestoreErrorMessage(err)}`
        );
        setLocalHandymanJobsLoading(false);
      },
      currentUser.phone,
      currentUser.email
    );
    return () => unsub();
  }, [currentUser?.id, currentUser?.phone, currentUser?.email, usesLiftedJobs]);

  const handymanJobs = usesLiftedJobs ? liftedHandymanJobs : localHandymanJobs;
  const handymanJobsLoading = usesLiftedJobs
    ? Boolean(liftedHandymanJobsLoading)
    : localHandymanJobsLoading;
  const handymanJobsError = usesLiftedJobs
    ? liftedHandymanJobsError || ''
    : localHandymanJobsError;

  const selectedDetailJob = selectedDetailJobId
    ? handymanJobs.find((j) => j.jobId === selectedDetailJobId) || null
    : null;

  useEffect(() => {
    if (!selectedDetailJobId) return;
    const handleKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape' && !lightbox) {
        setSelectedDetailJobId(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [selectedDetailJobId, lightbox]);

  const fetchedOtpIdsRef = useRef<Set<string>>(new Set());
  const fetchedEscrowIdsRef = useRef<Set<string>>(new Set());
  const handymanJobsSubKey = handymanJobs
    .map((j) => `${j.jobId}:${j.status}:${j.escrowStatus}`)
    .sort()
    .join('|');

  useEffect(() => {
    const unsubs: (() => void)[] = [];
    const unlockedEscrowStatuses = new Set(['held_in_escrow', 'released', 'disputed']);
    const unlockedJobStatuses = new Set([
      'escrow_confirmed',
      'in_progress',
      'completed_awaiting_release',
      'completed',
      'released',
      'disputed',
    ]);

    handymanJobs.forEach((job) => {
      unsubs.push(
        subscribeBidsForJob(job.jobId, (bids) => {
          setBidsByJob((prev) => {
            const existing = prev[job.jobId];
            if (
              existing &&
              existing.length === bids.length &&
              existing.every(
                (b, i) =>
                  b.bidId === bids[i]?.bidId &&
                  b.status === bids[i]?.status &&
                  b.bidAmount === bids[i]?.bidAmount &&
                  b.updatedAt === bids[i]?.updatedAt
              )
            ) {
              return prev;
            }
            return { ...prev, [job.jobId]: bids };
          });
        })
      );
      unsubs.push(
        subscribeRevisedQuotes(job.jobId, (quotes) => {
          setQuotesByJob((prev) => {
            const existing = prev[job.jobId];
            if (
              existing &&
              existing.length === quotes.length &&
              existing.every(
                (q, i) =>
                  q.quoteId === quotes[i]?.quoteId &&
                  q.status === quotes[i]?.status &&
                  q.updatedAt === quotes[i]?.updatedAt
              )
            ) {
              return prev;
            }
            return { ...prev, [job.jobId]: quotes };
          });
        })
      );
      if (
        (job.escrowStatus === 'held_in_escrow' || job.status === 'in_progress') &&
        !fetchedOtpIdsRef.current.has(job.jobId)
      ) {
        fetchedOtpIdsRef.current.add(job.jobId);
        void fetchJobOtpSecrets(job.jobId).then((secrets) => {
          if (secrets) {
            setOtpsByJob((prev) => ({ ...prev, [job.jobId]: secrets }));
          }
        });
      }
      if (
        (isJobEscrowConfirmed(job) ||
          unlockedEscrowStatuses.has(job.escrowStatus) ||
          unlockedJobStatuses.has(job.status)) &&
        !fetchedEscrowIdsRef.current.has(job.jobId)
      ) {
        fetchedEscrowIdsRef.current.add(job.jobId);
        void fetchEscrowDetails(job.jobId).then((details) => {
          if (details) {
            setEscrowDetailsByJob((prev) => ({ ...prev, [job.jobId]: details }));
          }
        });
      }
      if (currentUser?.id) {
        unsubs.push(
          subscribeJobChatUnreadSummary(job.jobId, currentUser.id, (summary) => {
            setChatUnreadByJob((prev) => {
              const existing = prev[job.jobId];
              if (
                existing &&
                existing.unreadCount === summary.unreadCount &&
                existing.pendingOffersCount === summary.pendingOffersCount &&
                existing.totalMessagesCount === summary.totalMessagesCount &&
                existing.latestOfferAtMs === summary.latestOfferAtMs &&
                existing.latestActivityAtMs === summary.latestActivityAtMs
              ) {
                return prev;
              }
              return { ...prev, [job.jobId]: summary };
            });
          })
        );
      }
    });
    return () => unsubs.forEach((u) => u());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [handymanJobsSubKey, currentUser?.id]);

  const hasActiveCountdown = handymanJobs.some(
    (j) =>
      j.status === 'bid_accepted_awaiting_escrow' || j.status === 'completed_awaiting_release'
  );
  useEffect(() => {
    if (!hasActiveCountdown) return;
    const timer = window.setInterval(() => setCountdownTick((n) => n + 1), 1000);
    return () => window.clearInterval(timer);
  }, [hasActiveCountdown]);

  const notifiedRejectionKeysRef = useRef<Set<string>>(new Set());
  const autoCancelledTimerAtRef = useRef<Map<string, number>>(new Map());
  const autoExpiredPendingAtRef = useRef<Map<string, number>>(new Map());
  const [expiryTick, setExpiryTick] = useState(0);

  useEffect(() => {
    const timer = window.setInterval(() => setExpiryTick((n) => n + 1), 60000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const now = Date.now();
    for (const job of handymanJobs) {
      if (!isPendingServiceJobExpired(job, now)) continue;
      const lastAttemptMs = autoExpiredPendingAtRef.current.get(job.jobId) || 0;
      if (lastAttemptMs > 0 && now - lastAttemptMs < 30000) continue;
      autoExpiredPendingAtRef.current.set(job.jobId, now);
      void expireStalePendingServiceJob(job, false).catch((err) => {
        console.warn('[BookingsView] auto-expire pending job failed:', err);
      });
    }
  }, [handymanJobs, expiryTick]);

  useEffect(() => {
    const now = Date.now();
    for (const job of handymanJobs) {
      if (isJobPaymentRejected(job)) {
        setSubmittedTxnByJob((prev) => {
          if (!prev[job.jobId]) return prev;
          const next = { ...prev };
          delete next[job.jobId];
          return next;
        });
        const rejectionKey = `${job.jobId}:${job.updatedAt || job.adminResolutionNote || ''}`;
        if (!notifiedRejectionKeysRef.current.has(rejectionKey)) {
          notifiedRejectionKeysRef.current.add(rejectionKey);
          const ref = job.referenceCode || job.jobId;
          void triggerFreeCustomerPaymentAlert({
            jobId: job.jobId,
            title: isUr ? 'Payment Reject Ho Gayi' : 'Payment Rejected',
            body: isUr
              ? `Booking ${ref} ki payment reject ho gayi. Sahi TID ke sath dobara bhejein.`
              : `Payment rejected for booking ${ref}. Please resubmit with correct TID.`,
            tag: `lt-rejected-${job.jobId}-${job.updatedAt || ''}`,
          });
        }
      }

      if (isUnpaidOfferTimerExpired(job, now)) {
        const lastAttemptMs = autoCancelledTimerAtRef.current.get(job.jobId) || 0;
        if (lastAttemptMs > 0 && now - lastAttemptMs < 15000) continue;
        autoCancelledTimerAtRef.current.set(job.jobId, now);
        void cancelExpiredRejectedJob(job)
          .then(() => {
            const ref = job.referenceCode || job.jobId;
            void triggerFreeCustomerPaymentAlert({
              jobId: job.jobId,
              title: isUr ? 'Booking Cancel Ho Gayi' : 'Booking Cancelled',
              body: isUr
                ? `Booking ${ref} cancel ho gayi kyun ke payment timer khatam ho gaya.`
                : `Booking ${ref} was cancelled because the advance payment timer ended.`,
              tag: `lt-cancelled-${job.jobId}`,
            });
          })
          .catch((err) => {
            console.warn('[BookingsView] auto-cancel expired booking failed:', err);
          });
      }
    }
  }, [handymanJobs, countdownTick, isUr]);

  const handledDeepLinkNonceRef = useRef<number | null>(null);
  useEffect(() => {
    if (!deepLinkAction || handledDeepLinkNonceRef.current === deepLinkAction.nonce) {
      return;
    }

    if (deepLinkAction.source === 'service_job') {
      const targetJob = handymanJobs.find(
        (j) =>
          j.jobId === deepLinkAction.targetId ||
          j.referenceCode === deepLinkAction.targetId
      );
      if (!targetJob) {
        if (!handymanJobsLoading) {
          handledDeepLinkNonceRef.current = deepLinkAction.nonce;
          onDeepLinkHandled?.();
        }
        return;
      }

      handledDeepLinkNonceRef.current = deepLinkAction.nonce;
      hasUserSelectedFilterRef.current = true;
      setFilter('All');
      setSelectedDetailJobId(null);
      setExpandedCardIds((prev) => ({ ...prev, [targetJob.jobId]: true }));

      if (deepLinkAction.targetModal === 'chat_offers') {
        setChatJob(targetJob);
      } else if (
        deepLinkAction.targetModal === 'rate' &&
        !targetJob.customerRating &&
        !targetJob.feedbackSubmittedAt
      ) {
        setReleaseSuccessJob(targetJob);
      } else if (deepLinkAction.targetModal === 'otp' && !otpsByJob[targetJob.jobId]) {
        fetchedOtpIdsRef.current.add(targetJob.jobId);
        void fetchJobOtpSecrets(targetJob.jobId).then((secrets) => {
          if (secrets) {
            setOtpsByJob((prev) => ({ ...prev, [targetJob.jobId]: secrets }));
          }
        });
      }

      const scrollTarget = () => {
        const el = document.getElementById(`customer-job-card-${targetJob.jobId}`);
        el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      };
      window.setTimeout(scrollTarget, 120);
      window.setTimeout(scrollTarget, 280);
      onDeepLinkHandled?.();
      return;
    }

    const targetBooking = bookings.find(
      (b) =>
        b.id === deepLinkAction.targetId ||
        b.referenceCode === deepLinkAction.targetId
    );
    if (!targetBooking) {
      if (!isLoading) {
        handledDeepLinkNonceRef.current = deepLinkAction.nonce;
        onDeepLinkHandled?.();
      }
      return;
    }

    handledDeepLinkNonceRef.current = deepLinkAction.nonce;
    hasUserSelectedFilterRef.current = true;
    setFilter('All');
    setExpandedBookingIds((prev) => ({ ...prev, [targetBooking.id]: true }));
    const scrollFixedTarget = () => {
      const el = document.getElementById(`customer-booking-card-${targetBooking.id}`);
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      if (deepLinkAction.targetModal === 'rate') {
        reviewRefs.current[targetBooking.id]?.focus();
      }
    };
    window.setTimeout(scrollFixedTarget, 120);
    window.setTimeout(scrollFixedTarget, 280);
    onDeepLinkHandled?.();
  }, [deepLinkAction, handymanJobs, bookings, handymanJobsLoading, isLoading, otpsByJob, onDeepLinkHandled]);

  const runHandymanAction = async (
    id: string,
    fn: () => Promise<void>,
    successText: string,
    jobId?: string
  ) => {
    setCancelError('');
    setActionInfoMsg('');
    if (jobId) {
      setJobActionErrors((prev) => {
        const next = { ...prev };
        delete next[jobId];
        return next;
      });
    }
    setActionBusyId(id);
    try {
      await fn();
      setActionInfoMsg(successText);
    } catch (err) {
      const msg = isUr
        ? `Karwai mukammal nahi ho saki: ${extractFirestoreErrorMessage(err)}`
        : `Unable to complete action: ${extractFirestoreErrorMessage(err)}`;
      setCancelError(msg);
      if (jobId) {
        setJobActionErrors((prev) => ({ ...prev, [jobId]: msg }));
      }
    } finally {
      setActionBusyId(null);
    }
  };

  const mapJobStatusToBookingStatus = (job: ServiceJobRequest): BookingStatus | 'Expired' => {
    if (job.status === 'released' || job.status === 'completed_awaiting_release') return 'Completed';
    if (isServiceJobMarkedExpired(job)) return 'Expired';
    if (job.status === 'cancelled') return 'Cancelled';
    return 'Upcoming';
  };

  const mapFixedBookingBucket = (b: BookingRecord): BookingStatus | 'Expired' => {
    if (b.status === 'Completed') return 'Completed';
    if (isFixedBookingMarkedExpired(b)) return 'Expired';
    return b.status;
  };

  const classifiedEntries = useMemo(() => {
    const nowMs = Date.now();
    const serviceEntries = handymanJobs.map((job) => ({
      kind: 'service_job' as const,
      id: `job:${job.jobId}`,
      job,
      classified: classifyServiceJobForCustomer(
        {
          job,
          bids: bidsByJob[job.jobId] || [],
          quotes: quotesByJob[job.jobId] || [],
          chatSummary: chatUnreadByJob[job.jobId],
          hasLocalSubmittedTxn: Boolean(submittedTxnByJob[job.jobId]),
        },
        nowMs
      ),
    }));
    const fixedEntries = bookings.map((booking) => ({
      kind: 'booking' as const,
      id: `booking:${booking.id}`,
      booking,
      classified: classifyFixedBookingForCustomer(booking, nowMs),
    }));
    return [...serviceEntries, ...fixedEntries].sort((a, b) =>
      compareClassifiedCustomerBookings(a.classified, b.classified)
    );
  }, [handymanJobs, bookings, bidsByJob, quotesByJob, chatUnreadByJob, submittedTxnByJob, expiryTick]);

  const actionTabCount = useMemo(
    () =>
      getCustomerActionCount({
        bookings,
        handymanJobs,
        bidsByJob,
        quotesByJob,
        chatSummaryByJob: chatUnreadByJob,
        submittedTxnByJob,
      }),
    [bookings, handymanJobs, bidsByJob, quotesByJob, chatUnreadByJob, submittedTxnByJob, expiryTick]
  );

  const counts: Record<FilterTab, number> = {
    'Action Needed': actionTabCount,
    Upcoming: classifiedEntries.filter((e) =>
      matchesCustomerBookingsFilterTab(e.classified, 'Upcoming')
    ).length,
    Completed: classifiedEntries.filter((e) =>
      matchesCustomerBookingsFilterTab(e.classified, 'Completed')
    ).length,
    All: classifiedEntries.length,
  };

  useEffect(() => {
    console.info('[DEBUG][BookingsBadge] Action tab', {
      actionTabCount: counts['Action Needed'],
      badgeCount: counts['Action Needed'],
      upcomingCount: counts.Upcoming,
    });
  }, [counts['Action Needed'], counts.Upcoming]);

  useEffect(() => {
    if (hasUserSelectedFilterRef.current) return;
    setFilter(counts['Action Needed'] > 0 ? 'Action Needed' : 'Upcoming');
  }, [counts['Action Needed']]);

  const visibleBookingEntries = useMemo(
    () =>
      classifiedEntries.filter((e) =>
        matchesCustomerBookingsFilterTab(e.classified, filter)
      ),
    [classifiedEntries, filter]
  );
  const totalVisibleCount = visibleBookingEntries.length;
  const combinedLoading = (isLoading || handymanJobsLoading) && totalVisibleCount === 0 && !handymanJobsError;

  const handleConfirmHandymanJobAction = async (jobId: string, action: 'cancel' | 'delete') => {
    setCancelError('');
    setJobActionErrors((prev) => {
      const next = { ...prev };
      delete next[jobId];
      return next;
    });
    setBusyJobId(jobId);
    try {
      if (action === 'cancel') {
        if (onCancelHandymanJob) {
          await onCancelHandymanJob(jobId);
        } else {
          await customerCancelOpenJob(jobId);
          setLocalHandymanJobs((prev) =>
            prev.map((j) => (j.jobId === jobId ? { ...j, status: 'cancelled' } : j))
          );
        }
      } else if (onDeleteHandymanJob) {
        const res = await onDeleteHandymanJob(jobId);
        if (res === 'deleted') {
          setLocalHandymanJobs((prev) => prev.filter((j) => j.jobId !== jobId));
          setSelectedDetailJobId((prev) => (prev === jobId ? null : prev));
        }
      } else {
        const res = await customerDeleteOpenJob(jobId);
        if (res === 'deleted') {
          setLocalHandymanJobs((prev) => prev.filter((j) => j.jobId !== jobId));
          setSelectedDetailJobId((prev) => (prev === jobId ? null : prev));
        } else {
          setLocalHandymanJobs((prev) =>
            prev.map((j) => (j.jobId === jobId ? { ...j, status: 'cancelled' } : j))
          );
        }
      }
    } catch (err: unknown) {
      const rawMsg = err instanceof Error ? err.message : String(err);
      let friendlyMsg: string;
      if (rawMsg === 'DELETE_TIMEOUT') {
        friendlyMsg = isUr
          ? 'Delete mein zyada waqt lag raha tha (internet slow hai). Dobara koshish karein.'
          : 'Delete timed out due to a slow connection. Please try again.';
      } else if (rawMsg === 'DELETE_PERMISSION_DENIED') {
        friendlyMsg = isUr
          ? 'Yeh booking abhi server se delete nahi ho saki (Firestore permission band hai). WhatsApp par rabta karein ya Admin se rules publish karwayein.'
          : 'Could not delete this booking from the server (permission denied by Firestore rules). Please contact support or ask Admin to publish the updated delete rule.';
      } else {
        friendlyMsg = isUr
          ? `${action === 'delete' ? 'Delete' : 'Cancel'} nahi ho saka: ${extractFirestoreErrorMessage(err)}`
          : `Could not ${action}: ${extractFirestoreErrorMessage(err)}`;
      }
      setCancelError(friendlyMsg);
      setJobActionErrors((prev) => ({ ...prev, [jobId]: friendlyMsg }));
    } finally {
      setBusyJobId(null);
      setPendingJobActionId(null);
    }
  };

  const handleBookAgain = (booking: BookingRecord) => {
    const category = SERVICE_CATEGORIES.find((c) => c.id === booking.categoryId);
    const service = category?.subServices.find((s) => s.id === booking.serviceId);
    if (category && service) {
      onRebookService(service, category);
    }
  };

  const handleFocusReview = (bookingId: string) => {
    const el = reviewRefs.current[bookingId];
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      el.focus();
    }
  };

  const handleConfirmCancel = async (bookingId: string) => {
    setCancelError('');
    setCancellingId(bookingId);
    try {
      await onCancelBooking(bookingId);
    } catch (err: unknown) {
      setCancelError(
        err instanceof Error
          ? err.message
          : isUr
          ? 'Booking cancel nahi ho saki.'
          : 'Could not cancel booking.'
      );
    } finally {
      setCancellingId(null);
      setPendingCancelId(null);
    }
  };

  const handleSendFeedback = async (bookingId: string) => {
    const selectedStars = ratingDrafts[bookingId] || 0;
    const reviewText = reviewDrafts[bookingId] || '';

    if (selectedStars < 1 || selectedStars > 5) {
      setFeedbackErrors((prev) => ({
        ...prev,
        [bookingId]: isUr
          ? 'Pehle 1 se 5 stars select karein.'
          : 'Please tap 1 to 5 stars first.',
      }));
      return;
    }

    setFeedbackErrors((prev) => ({ ...prev, [bookingId]: '' }));
    setSubmittingFeedbackId(bookingId);
    try {
      await onSubmitFeedback(bookingId, selectedStars, reviewText);
    } catch (err: unknown) {
      setFeedbackErrors((prev) => ({
        ...prev,
        [bookingId]:
          err instanceof Error
            ? err.message
            : isUr
            ? 'Review save nahi ho saka.'
            : 'Unable to save review right now.',
      }));
    } finally {
      setSubmittingFeedbackId(null);
    }
  };

  const getTabLabel = (tab: FilterTab) => {
    if (tab === 'Action Needed') return isUr ? 'Karwai' : 'Action';
    if (!isUr) return tab;
    if (tab === 'Upcoming') return 'Aanay Wali';
    if (tab === 'Completed') return 'Mukammal';
    return 'Sab';
  };

  const getEmptyHeading = () => {
    if (!isUr) {
      if (filter === 'Action Needed') return 'No bookings need your action right now';
      return `No ${filter === 'All' ? '' : filter.toLowerCase() + ' '}bookings yet`;
    }
    if (filter === 'Action Needed') return 'Abhi kisi booking par karwai baqi nahi';
    if (filter === 'Upcoming') return 'Abhi koi aanay wali booking nahi';
    if (filter === 'Completed') return 'Abhi koi mukammal booking nahi';
    return 'Abhi koi booking nahi';
  };

  const renderServiceJobCard = (
    job: ServiceJobRequest,
    classified: CustomerClassifiedBooking
  ) => {
    const jobStatus = mapJobStatusToBookingStatus(job);
    const isExpired = jobStatus === 'Expired';
    const bids = bidsByJob[job.jobId] || [];
    const quotes = quotesByJob[job.jobId] || [];
    const otps = otpsByJob[job.jobId];
    const isEscrowActive = isJobEscrowConfirmed(job);
    const isOfferAcceptedAwaitingPayment = isJobOfferAcceptedAwaitingPayment(job);
    const isJobAwaitingVerification =
      isJobAdvanceAwaitingVerification(job) || Boolean(submittedTxnByJob[job.jobId]);
    const bidLockCountdown = formatCountdown(job.bidLockExpiresAt);
    const autoReleaseCountdown = formatCountdown(job.autoReleaseAt);
    const isCancelledJob = job.status === 'cancelled';
    const canCancelJob =
      isOpenForBidsStatus(job.status) &&
      !isExpired &&
      bids.length === 0 &&
      (job.bidsCount ?? 0) === 0;
    const canDeleteJob =
      isCancelledJob ||
      ((isOpenForBidsStatus(job.status) || isExpired) &&
        bids.length === 0 &&
        (job.bidsCount ?? 0) === 0);
    const canCancelOrDelete = canCancelJob || canDeleteJob;
    const categoryLabel = getJobCategoryDisplayName(
      job.subCategoryId,
      job.subCategoryTitle,
      isUr
    );
    const postedAgo = formatTimeAgo(job.createdAt, isUr);
    const escrowSplit = getJobEscrowBreakdownAmounts(job);
    const hasPartnerRateOffer =
      typeof job.partnerRate === 'number' &&
      job.partnerRate > 0 &&
      !isOfferAcceptedAwaitingPayment &&
      !isEscrowActive &&
      job.status !== 'bid_accepted_awaiting_escrow' &&
      job.status !== 'escrow_confirmed' &&
      job.status !== 'in_progress' &&
      job.status !== 'completed_awaiting_release' &&
      job.status !== 'disputed' &&
      job.status !== 'Confirmed' &&
      job.status !== 'cancelled' &&
      job.status !== 'released';
    const statusText = formatJobDisplayStatusLabel(
      {
        status: job.status,
        isExpired,
        isEscrowActive,
        isOfferAcceptedAwaitingPayment,
        isAwaitingVerification: isJobAwaitingVerification,
        hasPartnerRateOffer,
      },
      language
    );

    const pendingActionForJob =
      pendingJobActionId?.jobId === job.jobId ? pendingJobActionId.action : null;
    const chatSummary = chatUnreadByJob[job.jobId] || {
      unreadCount: 0,
      pendingOffersCount: 0,
      totalMessagesCount: 0,
    };
    const effectiveBidsCount = Math.max(
      bids.length,
      job.bidsCount || 0,
      chatSummary.pendingOffersCount || 0,
      hasPartnerRateOffer ? 1 : 0
    );
    const isFixedOfferJob = job.categoryId === 'carwash';
    const partnerNameDisplay = (
      job.workerName ||
      job.acceptedPartnerName ||
      job.partnerName ||
      ''
    ).trim();
    const partnerPhoneClean = (job.workerPhone || job.acceptedPartnerPhone || '').trim();
    const partnerWaDigits = partnerPhoneClean.replace(/\D/g, '').replace(/^0/, '92');
    const fullSplit = computeServiceCommissionSplit(
      job.agreedAmount || job.partnerRate || job.baseBidAmount || 0
    );
    const isCompletedStage =
      job.status === 'completed_awaiting_release' || job.status === 'released';

    return (
      <article
        id={`customer-job-card-${job.jobId}`}
        key={job.jobId}
        role="button"
        tabIndex={0}
        onClick={(e) => {
          if (
            (e.target as HTMLElement).closest(
              'button, a, input, textarea, select, audio, label'
            )
          ) {
            return;
          }
          setSelectedDetailJobId(job.jobId);
        }}
        onKeyDown={(e) => {
          if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
            e.preventDefault();
            setSelectedDetailJobId(job.jobId);
          }
        }}
        aria-label={
          isUr
            ? `${job.issueTitle} ki tafseel dekhein`
            : `View details for ${job.issueTitle}`
        }
        className={`bg-[#0B0D13] rounded-2xl border p-3.5 sm:p-4 space-y-2.5 transition-colors cursor-pointer ${
          isExpired
            ? 'border-red-500/45 hover:border-red-400/70'
            : classified.tier === 1
            ? 'border-emerald-500/60 hover:border-emerald-400/80'
            : 'border-[#D4AF37]/35 hover:border-[#D4AF37]/60'
        }`}
      >
        {(() => {
          const isExpanded = Boolean(expandedCardIds[job.jobId]);
          const resolvedFullAddress =
            escrowDetailsByJob[job.jobId]?.fullAddress ||
            escrowDetailsByJob[job.jobId]?.address ||
            job.fullAddress ||
            job.address ||
            '';
          const hasExtraDetails = Boolean(
            (job.issueDescription && job.issueDescription !== job.issueTitle) ||
              resolvedFullAddress ||
              job.voiceNoteUrl ||
              (Array.isArray(job.photos) && job.photos.length > 0) ||
              partnerNameDisplay
          );
          return (
            <>
              <div className="flex items-start justify-between gap-3">
                <div className="flex-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-400">
                    <span className="font-semibold text-[#E5C76B] tabular-nums">
                      {job.referenceCode}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{categoryLabel}</span>
                    <span aria-hidden="true">·</span>
                    <span
                      className={`inline-flex items-center gap-1 font-semibold ${
                        isExpired
                          ? 'text-red-300'
                          : jobStatus === 'Completed' || isEscrowActive
                          ? 'text-emerald-400'
                          : jobStatus === 'Cancelled'
                          ? 'text-slate-400'
                          : 'text-[#E5C76B]'
                      }`}
                    >
                      {isExpired ? (
                        <Clock className="w-3.5 h-3.5 text-red-400" />
                      ) : jobStatus === 'Completed' || isEscrowActive ? (
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                      ) : jobStatus === 'Cancelled' ? (
                        <XCircle className="w-3.5 h-3.5 text-slate-400" />
                      ) : (
                        <Clock className="w-3.5 h-3.5 text-[#D4AF37]" />
                      )}
                      <span>{statusText}</span>
                    </span>
                    {classified.tier === 1 && classified.newOffersCount > 0 && (
                      <span
                        data-testid={`job-card-new-offer-badge-${job.jobId}`}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-600 text-white text-[11px] font-extrabold leading-none tabular-nums shadow-sm"
                      >
                        {classified.newOffersCount}{' '}
                        {isUr
                          ? 'Nayi Offer'
                          : classified.newOffersCount === 1
                          ? 'New Offer'
                          : 'New Offers'}
                      </span>
                    )}
                  </div>

                  <h2 className="mt-1 text-base sm:text-lg font-semibold text-white truncate">
                    {job.issueTitle}
                  </h2>

                  <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-300">
                    <span
                      className={`inline-flex items-center gap-1 tabular-nums font-medium ${
                        isExpired ? 'text-red-200' : 'text-slate-200'
                      }`}
                    >
                      <Calendar
                        className={`w-3.5 h-3.5 ${
                          isExpired ? 'text-red-400' : 'text-[#D4AF37]'
                        }`}
                      />
                      <span>
                        {formatPreferredDateDisplay(job.preferredDate, language)} ·{' '}
                        {formatPreferredTimeDisplay(job.preferredTime, language)}
                      </span>
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <MapPin className="w-3.5 h-3.5 text-[#D4AF37] shrink-0" />
                      <span>{formatAreaOptionLabel(job.lahoreArea, language)}</span>
                    </span>
                    {postedAgo && (
                      <span className="text-slate-400">{postedAgo}</span>
                    )}
                  </div>
                </div>

                <div className="text-right flex flex-col items-end gap-1 shrink-0">
                  {isEscrowActive && (job.agreedAmount || job.partnerRate) ? (
                    <span className="text-base sm:text-lg font-extrabold text-emerald-400 tabular-nums">
                      Rs. {(job.agreedAmount || job.partnerRate || 0).toLocaleString()}
                    </span>
                  ) : job.agreedAmount ? (
                    <span className="text-base sm:text-lg font-extrabold text-[#E5C76B] tabular-nums">
                      {formatPKR(job.agreedAmount)}
                    </span>
                  ) : hasPartnerRateOffer ? (
                    <span className="text-sm font-extrabold text-[#F4E4B0] tabular-nums">
                      Rs. {job.partnerRate}
                    </span>
                  ) : (
                    <span className="text-xs font-bold text-[#F4E4B0] tabular-nums">
                      {isFixedOfferJob
                        ? `${effectiveBidsCount} ${
                            effectiveBidsCount === 1 ? 'Offer' : 'Offers'
                          }`
                        : isUr
                        ? `${effectiveBidsCount} Rates`
                        : `${effectiveBidsCount} ${
                            effectiveBidsCount === 1 ? 'Bid' : 'Bids'
                          }`}
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setExpandedCardIds((prev) => ({
                        ...prev,
                        [job.jobId]: !prev[job.jobId],
                      }));
                    }}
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
                    {isExpanded ? (
                      <ChevronUp className="w-3.5 h-3.5" />
                    ) : (
                      <ChevronDown className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>
              </div>

                      {/* Expandable Details (Description, Full Address, Voice Note, Photos, Partner/Escrow breakdown) */}
                      {isExpanded && hasExtraDetails && (
                        <div className="pt-2.5 border-t border-white/10 space-y-2 text-xs text-slate-300">
                          {job.issueDescription && job.issueDescription !== job.issueTitle && (
                            <p className="text-slate-200 leading-relaxed">{job.issueDescription}</p>
                          )}
                          {resolvedFullAddress && (
                            <p className="text-slate-200 break-words">
                              <span className="text-slate-400 font-semibold">
                                {isUr ? 'Poora Pata: ' : 'Full Address: '}
                              </span>
                              {resolvedFullAddress}
                            </p>
                          )}
                          {partnerNameDisplay && (
                            <p className="inline-flex items-center gap-1.5 font-medium text-white">
                              <UserCheck className="w-3.5 h-3.5 text-[#D4AF37] shrink-0" />
                              <span>
                                {isUr ? 'Partner:' : 'Partner:'} {partnerNameDisplay}
                              </span>
                              {job.acceptedPartnerVerified && <VerifiedBadge language={language} />}
                            </p>
                          )}
                          {job.agreedAmount ? (
                            (() => {
                              const cardAdvanceState: 'pending' | 'submitted' | 'confirmed' =
                                isEscrowActive
                                  ? 'confirmed'
                                  : isJobAwaitingVerification
                                  ? 'submitted'
                                  : 'pending';
                              const cardBreakdownLabels = getEscrowBreakdownLabels(
                                language,
                                cardAdvanceState
                              );
                              return (
                                <div className="rounded-xl bg-[#131620] border border-white/10 p-2.5 space-y-1.5 text-xs tabular-nums">
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="text-slate-300 font-semibold">
                                      {cardBreakdownLabels.totalRate}
                                    </span>
                                    <span className="text-white font-extrabold">
                                      {formatPKR(escrowSplit.totalAmount)}
                                    </span>
                                  </div>
                                  <div className="flex items-start justify-between gap-2 pt-1 border-t border-white/10">
                                    <span className="text-[#F4E4B0] font-bold">
                                      {cardBreakdownLabels.advanceTitle}
                                      <span className="block text-[10px] font-normal text-slate-400">
                                        {cardBreakdownLabels.advanceSub}
                                      </span>
                                    </span>
                                    <span className="text-[#F4E4B0] font-extrabold shrink-0">
                                      {formatPKR(escrowSplit.advance20Online)}
                                    </span>
                                  </div>
                                  <div className="flex items-start justify-between gap-2 pt-1 border-t border-white/10">
                                    <span className="text-emerald-300 font-bold">
                                      {cardBreakdownLabels.afterWorkTitle}
                                      <span className="block text-[10px] font-normal text-slate-400">
                                        {cardBreakdownLabels.afterWorkSub}
                                      </span>
                                    </span>
                                    <span className="text-emerald-400 font-extrabold shrink-0">
                                      {formatPKR(escrowSplit.remaining80AfterWork)}
                                    </span>
                                  </div>
                                </div>
                              );
                            })()
                          ) : null}
                          {job.voiceNoteUrl && (
                            <div className="rounded-xl bg-[#131620] border border-[#D4AF37]/35 p-2 flex flex-wrap items-center gap-2">
                              <Mic className="w-3.5 h-3.5 text-[#D4AF37] shrink-0" />
                              <audio controls src={job.voiceNoteUrl} className="flex-1 min-w-[160px] h-8" />
                            </div>
                          )}
                          {Array.isArray(job.photos) && job.photos.length > 0 && (
                            <div className="flex gap-2 overflow-x-auto pb-1">
                              {job.photos.map((url, idx) => (
                                <button
                                  key={`${job.jobId}-bk-photo-${idx}`}
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setLightbox({
                                      url,
                                      caption: isUr
                                        ? `Kaam Photo ${idx + 1} / ${job.photos.length}`
                                        : `Booking Photo ${idx + 1} of ${job.photos.length}`,
                                    });
                                  }}
                                  className="w-16 h-16 rounded-xl overflow-hidden border border-[#D4AF37]/35 hover:border-[#D4AF37] shrink-0 cursor-pointer"
                                  aria-label={isUr ? `Photo ${idx + 1} bara dekhein` : `View photo ${idx + 1}`}
                                >
                                  <img
                                    src={url}
                                    alt={`Booking photo ${idx + 1}`}
                                    referrerPolicy="no-referrer"
                                    className="w-full h-full object-cover"
                                  />
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      )}

                      {canCancelOrDelete && (
                        pendingActionForJob && (pendingActionForJob === 'delete' || canCancelJob) ? (
                          <div className="flex flex-wrap items-center gap-1.5 pt-1">
                            <button
                              type="button"
                              disabled={busyJobId === job.jobId}
                              onClick={() =>
                                void handleConfirmHandymanJobAction(job.jobId, pendingActionForJob)
                              }
                              className="min-h-[34px] px-3 py-1 rounded-lg bg-red-700 hover:bg-red-600 text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-60"
                            >
                              {busyJobId === job.jobId && (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              )}
                              <span>
                                {pendingActionForJob === 'delete'
                                  ? isUr
                                    ? 'Haan Delete'
                                    : 'Confirm Delete'
                                  : isUr
                                  ? 'Haan Cancel'
                                  : 'Confirm Cancel'}
                              </span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setPendingJobActionId(null)}
                              className="min-h-[34px] px-2.5 py-1 rounded-lg border border-[#D4AF37]/30 text-slate-200 text-xs font-semibold cursor-pointer"
                            >
                              {isUr ? 'Rehne Do' : 'Keep'}
                            </button>
                          </div>
                        ) : (
                          <div className="space-y-1">
                            <div className="flex flex-wrap items-center justify-end gap-2">
                              {canCancelJob && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setPendingJobActionId({ jobId: job.jobId, action: 'cancel' })
                                  }
                                  className="min-h-[32px] px-2.5 py-1 rounded-lg border border-amber-400/45 text-amber-200 hover:bg-amber-950/50 text-xs font-semibold cursor-pointer transition-colors"
                                >
                                  {isUr ? 'Mansookh' : 'Cancel'}
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() =>
                                  setPendingJobActionId({ jobId: job.jobId, action: 'delete' })
                                }
                                className="min-h-[32px] px-2.5 py-1 rounded-lg border border-red-500/55 text-red-200 hover:bg-red-950/55 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer transition-colors"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                <span>{isUr ? 'Delete Karein' : 'Delete'}</span>
                              </button>
                            </div>
                            <p className="text-[10.5px] text-slate-400 text-right leading-snug">
                              {canCancelJob
                                ? isUr
                                  ? 'Cancel: booking band hogi (record rahega) · Delete: hamesha ke liye hat jayegi'
                                  : 'Cancel: closes booking (keeps record) · Delete: removes permanently'
                                : isUr
                                ? 'Delete: booking hamesha ke liye list se hat jayegi'
                                : 'Delete: removes this booking permanently'}
                            </p>
                          </div>
                        )
                      )}
                      {jobActionErrors[job.jobId] && (
                        <div
                          role="alert"
                          className="p-2.5 rounded-xl bg-red-950/85 border border-red-500/70 text-xs font-semibold text-red-100"
                        >
                          {jobActionErrors[job.jobId]}
                        </div>
                      )}
                    </>
                  );
                })()}

                {/* Direct Partner Rate Offer: Accept or Reject */}
                {hasPartnerRateOffer && (() => {
                  const directOfferAdv = computeHandymanEscrowAdvance(job.partnerRate || 0);
                  return (
                  <div className="rounded-xl bg-[#131620] border border-[#D4AF37]/55 p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <p className="text-base font-extrabold text-[#F4E4B0] tabular-nums">
                          {isUr ? 'Partner Rate:' : 'Partner Rate:'} Rs. {job.partnerRate}
                        </p>
                        {job.partnerName && (
                          <p className="text-xs text-slate-300 mt-0.5">
                            Partner: {job.partnerName}
                          </p>
                        )}
                      </div>
                      <div className="flex items-center gap-2.5">
                        <button
                          type="button"
                          disabled={actionBusyId === `${job.jobId}-accept-rate`}
                          onClick={() =>
                            void runHandymanAction(
                              `${job.jobId}-accept-rate`,
                              async () => {
                                const updated = await customerAcceptPartnerRate(job);
                                setLocalHandymanJobs((prev) =>
                                  prev.map((item) =>
                                    item.jobId === updated.jobId ? updated : item
                                  )
                                );
                                onHandymanJobUpdated?.(updated);
                                setPaymentModalJob(updated);
                              },
                              isUr
                                ? 'Aap ne offer accept kar liya hai! Booking pakki karne ke liye 20% advance payment jama karein.'
                                : 'Offer accepted! Please submit your 20% advance payment to confirm your booking.'
                            )
                          }
                          className="min-h-[42px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs sm:text-sm font-extrabold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                        >
                          {actionBusyId === `${job.jobId}-accept-rate` && (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          )}
                          <span>{isUr ? 'Qubool Karein' : 'Accept'}</span>
                        </button>
                        <button
                          type="button"
                          disabled={actionBusyId === `${job.jobId}-reject-rate`}
                          onClick={() =>
                            void runHandymanAction(
                              `${job.jobId}-reject-rate`,
                              async () => {
                                const updated = await customerRejectPartnerRate(job.jobId);
                                setLocalHandymanJobs((prev) =>
                                  prev.map((item) =>
                                    item.jobId === updated.jobId ? updated : item
                                  )
                                );
                                onHandymanJobUpdated?.(updated);
                              },
                              isUr
                                ? 'Rate mustarad kar diya gaya. Booking wapas intezar par chali gayi.'
                                : 'Partner rate rejected. Booking returned to Pending.'
                            )
                          }
                          className="min-h-[42px] px-4 py-2 rounded-xl bg-red-600/20 border border-red-500/50 hover:bg-red-600/35 text-red-200 text-xs sm:text-sm font-extrabold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                        >
                          {actionBusyId === `${job.jobId}-reject-rate` && (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          )}
                          <span>{isUr ? 'Mustarad' : 'Reject'}</span>
                        </button>
                      </div>
                    </div>
                    <div className="rounded-xl bg-[#06070A] border border-white/10 p-2.5 space-y-1.5 text-xs tabular-nums">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-slate-300 font-semibold">
                          {breakdownLabels.totalRate}
                        </span>
                        <span className="text-white font-extrabold">
                          {formatPKR(directOfferAdv.totalAmount)}
                        </span>
                      </div>
                      <div className="flex items-start justify-between gap-2 pt-1 border-t border-white/10">
                        <span className="text-[#F4E4B0] font-bold">
                          {breakdownLabels.advanceTitle}
                          <span className="block text-[10px] font-normal text-slate-400">
                            {breakdownLabels.advanceSub}
                          </span>
                        </span>
                        <span className="text-[#F4E4B0] font-extrabold shrink-0">
                          {formatPKR(directOfferAdv.advance20Online)}
                        </span>
                      </div>
                      <div className="flex items-start justify-between gap-2 pt-1 border-t border-white/10">
                        <span className="text-emerald-300 font-bold">
                          {breakdownLabels.afterWorkTitle}
                          <span className="block text-[10px] font-normal text-slate-400">
                            {breakdownLabels.afterWorkSub}
                          </span>
                        </span>
                        <span className="text-emerald-400 font-extrabold shrink-0">
                          {formatPKR(directOfferAdv.remaining80AfterWork)}
                        </span>
                      </div>
                    </div>
                  </div>
                  );
                })()}

                {/* Chat & Offers Bar (Shown only once at least 1 bid/offer/partner exists) */}
                {job.status !== 'cancelled' &&
                  job.status !== 'released' &&
                  !isExpired &&
                  (bids.length > 0 ||
                    (job.bidsCount || 0) > 0 ||
                    hasPartnerRateOffer ||
                    Boolean(job.workerId || job.acceptedPartnerUid) ||
                    chatSummary.pendingOffersCount > 0 ||
                    chatSummary.unreadCount > 0) && (
                    <div className="pt-2 border-t border-white/10">
                      <button
                        type="button"
                        onClick={() => setChatJob(job)}
                        className="w-full min-h-[42px] px-4 rounded-xl bg-[#D4AF37] hover:bg-[#E5C76B] text-[#09090B] text-xs sm:text-sm font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer shadow-md"
                      >
                        <MessageCircle className="w-4 h-4" />
                        <span>
                          {isUr ? 'Chat aur Offers' : 'Chat & Offers'}
                        </span>
                        {chatSummary.pendingOffersCount > 0 && (
                          <span className="px-2 py-0.5 rounded-full bg-emerald-600 text-white text-[11px] font-extrabold tabular-nums">
                            {chatSummary.pendingOffersCount}{' '}
                            {isUr
                              ? 'Offer'
                              : chatSummary.pendingOffersCount === 1
                              ? 'Offer'
                              : 'Offers'}
                          </span>
                        )}
                        {chatSummary.unreadCount > 0 && (
                          <span className="px-2 py-0.5 rounded-full bg-red-600 text-white text-[11px] font-extrabold tabular-nums">
                            {chatSummary.unreadCount} {isUr ? 'Naya' : 'New'}
                          </span>
                        )}
                      </button>
                    </div>
                  )}

                {/* Stage 1: Open Bids */}
                {(job.status === 'open_for_bids' || job.status === 'Pending') && (
                  <div className="space-y-2 pt-2 border-t border-white/10">
                    <p className="text-xs font-bold text-[#F4E4B0]">
                      {isFixedOfferJob
                        ? `Verified Partner Offers (${effectiveBidsCount})`
                        : isUr
                        ? `Tasdeeq Shuda Partner Bids (${effectiveBidsCount})`
                        : `Verified Partner Bids (${effectiveBidsCount})`}
                    </p>
                    {jobActionErrors[job.jobId] && (
                      <div
                        role="alert"
                        className="p-2.5 rounded-xl bg-red-950/85 border border-red-500/70 text-xs font-semibold text-red-100"
                      >
                        {jobActionErrors[job.jobId]}
                      </div>
                    )}
                    {bids.length === 0 ? (
                      effectiveBidsCount > 0 || hasPartnerRateOffer ? (
                        effectiveBidsCount > 0 ? (
                          <div className="w-full px-3.5 py-2.5 rounded-xl bg-[#131620] border border-[#D4AF37]/40 text-xs font-semibold text-[#F4E4B0]">
                            {isUr
                              ? `${effectiveBidsCount} Partner Offer aayi hai — upar "Chat aur Offers" dabayein`
                              : `${effectiveBidsCount} Partner Offer(s) received — tap "Chat & Offers" above to review`}
                          </div>
                        ) : null
                      ) : (
                        <p className="text-xs text-slate-400">
                          {isFixedOfferJob
                            ? isUr
                              ? 'Partner offers ka intezar...'
                              : 'Waiting for partner offers...'
                            : isUr
                            ? `${formatAreaOptionLabel(job.lahoreArea, language)} ke CNIC tasdeeq shuda partners ki bid ka intezar hai...`
                            : `Waiting for CNIC-Verified Partners in ${formatAreaOptionLabel(job.lahoreArea, language)} to submit bids...`}
                        </p>
                      )
                    ) : (
                      bids.map((bid) => {
                        const bidAdv = computeHandymanEscrowAdvance(bid.bidAmount || 0);
                        return (
                        <div
                          key={bid.bidId}
                          className="rounded-xl bg-[#131620] border border-white/10 p-2.5 sm:p-3 space-y-2.5"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2.5">
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="text-xs sm:text-sm font-bold text-white">
                                  {bid.partnerDisplayName}
                                </span>
                                {bid.partnerVerified && <VerifiedBadge language={language} />}
                                <span className="text-[11px] text-amber-300 font-semibold tabular-nums">
                                  ★ {bid.partnerRating.toFixed(1)}
                                </span>
                              </div>
                            </div>
                            <div className="flex items-center gap-2.5 shrink-0">
                              <span className="text-sm sm:text-base font-extrabold text-[#F4E4B0] tabular-nums">
                                {formatPKR(bid.bidAmount)}
                              </span>
                              {bid.status === 'accepted' ? (
                                <span className="px-2.5 py-1 rounded-lg bg-emerald-950/90 border border-emerald-500/50 text-emerald-300 text-xs font-bold">
                                  {isUr ? 'Manzoor Shuda' : 'Accepted'}
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  disabled={actionBusyId === bid.bidId}
                                  onClick={() =>
                                    void runHandymanAction(
                                      bid.bidId,
                                      async () => {
                                        await customerAcceptBid(job, bid);
                                        const split = computeServiceCommissionSplit(bid.bidAmount);
                                        const adv = computeHandymanEscrowAdvance(bid.bidAmount);
                                        const acceptedJob: ServiceJobRequest = {
                                          ...job,
                                          status: SERVICE_JOB_STATUS.BID_ACCEPTED_AWAITING_ESCROW,
                                          escrowStatus: 'not_funded',
                                          agreedAmount: bid.bidAmount,
                                          baseBidAmount: bid.bidAmount,
                                          partnerRate: bid.bidAmount,
                                          workerId: bid.partnerUid,
                                          workerName: bid.partnerDisplayName,
                                          acceptedPartnerUid: bid.partnerUid,
                                          acceptedPartnerName: bid.partnerDisplayName,
                                          partnerId: bid.partnerUid,
                                          partnerName: bid.partnerDisplayName,
                                          escrowAdvancePercent: 20,
                                          escrowAdvanceAmount: adv.advance20Online,
                                          remainingAfterWorkAmount: adv.remaining80AfterWork,
                                          platformFeeRate: 0.2,
                                          platformFeeAmount: split.platformFee,
                                          partnerPayoutAmount: split.partnerPayout,
                                        };
                                        setLocalHandymanJobs((prev) =>
                                          prev.map((item) =>
                                            item.jobId === job.jobId ? acceptedJob : item
                                          )
                                        );
                                        onHandymanJobUpdated?.(acceptedJob);
                                        setPaymentModalJob(acceptedJob);
                                      },
                                      isUr
                                        ? 'Aap ne offer accept kar liya hai! Ab 20% advance payment submit karein.'
                                        : 'Offer accepted! Please submit your 20% advance payment.',
                                      job.jobId
                                    )
                                  }
                                  className="min-h-[36px] px-3.5 py-1 rounded-xl bg-[#D4AF37] hover:bg-[#E5C76B] text-[#09090B] text-xs font-extrabold cursor-pointer disabled:opacity-60"
                                >
                                  {actionBusyId === bid.bidId
                                    ? isUr
                                      ? 'Confirm ho raha hai...'
                                      : 'Accepting...'
                                    : isFixedOfferJob
                                    ? isUr
                                      ? 'Offer Qubool Karein'
                                      : 'Accept Offer'
                                    : isUr
                                    ? 'Bid Qubool Karein'
                                    : 'Accept Bid'}
                                </button>
                              )}
                            </div>
                          </div>
                          {bid.status !== 'accepted' && (
                            <div className="rounded-lg bg-[#06070A] border border-white/10 p-2.5 space-y-1.5 text-xs tabular-nums">
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-slate-300 font-semibold">
                                  {breakdownLabels.totalRate}
                                </span>
                                <span className="text-white font-extrabold">{formatPKR(bidAdv.totalAmount)}</span>
                              </div>
                              <div className="flex items-start justify-between gap-2 pt-1 border-t border-white/10">
                                <span className="text-[#F4E4B0] font-bold">
                                  {breakdownLabels.advanceTitle}
                                  <span className="block text-[10px] font-normal text-slate-400">
                                    {breakdownLabels.advanceSub}
                                  </span>
                                </span>
                                <span className="text-[#F4E4B0] font-extrabold shrink-0">
                                  {formatPKR(bidAdv.advance20Online)}
                                </span>
                              </div>
                              <div className="flex items-start justify-between gap-2 pt-1 border-t border-white/10">
                                <span className="text-emerald-300 font-bold">
                                  {breakdownLabels.afterWorkTitle}
                                  <span className="block text-[10px] font-normal text-slate-400">
                                    {breakdownLabels.afterWorkSub}
                                  </span>
                                </span>
                                <span className="text-emerald-400 font-extrabold shrink-0">
                                  {formatPKR(bidAdv.remaining80AfterWork)}
                                </span>
                              </div>
                            </div>
                          )}
                        </div>
                        );
                      })
                    )}
                  </div>
                )}

                {/* Stage 2: Accepted Offer -> Payment Verification Pending OR Persistent Advance Payment CTA */}
                {isOfferAcceptedAwaitingPayment && (
                  <div className="space-y-3 pt-2">
                    {isJobAwaitingVerification ? (
                      (() => {
                        const submittedLabels = getEscrowBreakdownLabels(language, 'submitted');
                        return (
                          <div
                            role="status"
                            className="rounded-2xl bg-[#131620] border border-amber-400/60 p-4 space-y-3"
                          >
                            <div className="flex items-start gap-2.5">
                              <Clock className="w-5 h-5 text-amber-300 shrink-0 mt-0.5" />
                              <div className="space-y-1">
                                <p className="text-sm font-extrabold text-amber-200">
                                  {isUr ? 'Payment Tasdeeq Baqi Hai' : 'Payment Verification Pending'}
                                </p>
                                <p className="text-xs text-slate-300">
                                  {isUr
                                    ? 'Aap ka Transaction ID mil gaya hai. Admin tasdeeq ke baad booking confirm ho jayegi.'
                                    : 'Your Transaction ID has been submitted. Booking will be confirmed after Admin verification.'}
                                </p>
                              </div>
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 rounded-xl bg-[#06070A] border border-white/10 p-3 text-xs tabular-nums">
                              <div>
                                <span className="text-slate-400 block">
                                  {isUr ? 'Tariqa' : 'Payment Method'}
                                </span>
                                <span className="text-white font-bold">
                                  {job.paymentMethod || 'JazzCash'}
                                </span>
                              </div>
                              <div>
                                <span className="text-slate-400 block">
                                  {isUr ? 'Transaction ID (TXN)' : 'Transaction ID'}
                                </span>
                                <span className="text-[#F4E4B0] font-bold break-all">
                                  {job.escrowTransactionId || '—'}
                                </span>
                              </div>
                            </div>
                            <div className="rounded-xl bg-[#06070A] border border-white/10 p-3 space-y-1.5 text-xs tabular-nums">
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-slate-300 font-semibold">
                                  {submittedLabels.totalRate}
                                </span>
                                <span className="text-white font-extrabold">{formatPKR(escrowSplit.totalAmount)}</span>
                              </div>
                              <div className="flex items-start justify-between gap-2 pt-1 border-t border-white/10">
                                <span className="text-[#F4E4B0] font-bold">
                                  {submittedLabels.advanceTitle}
                                  <span className="block text-[10px] font-normal text-slate-400">
                                    {submittedLabels.advanceSub}
                                  </span>
                                </span>
                                <span className="text-[#F4E4B0] font-extrabold shrink-0">
                                  {formatPKR(escrowSplit.advance20Online)}
                                </span>
                              </div>
                              <div className="flex items-start justify-between gap-2 pt-1 border-t border-white/10">
                                <span className="text-emerald-300 font-bold">
                                  {submittedLabels.afterWorkTitle}
                                  <span className="block text-[10px] font-normal text-slate-400">
                                    {submittedLabels.afterWorkSub}
                                  </span>
                                </span>
                                <span className="text-emerald-400 font-extrabold shrink-0">
                                  {formatPKR(escrowSplit.remaining80AfterWork)}
                                </span>
                              </div>
                            </div>
                            <PaymentVerificationActions
                              jobKey={job.jobId}
                              referenceCode={job.referenceCode}
                              txnId={job.escrowTransactionId}
                              language={language}
                            />
                            <button
                              type="button"
                              disabled
                              className="w-full min-h-[48px] px-4 rounded-xl bg-slate-800 border border-amber-500/40 text-amber-200 text-sm font-extrabold inline-flex items-center justify-center gap-2 opacity-75 cursor-not-allowed"
                            >
                              <Clock className="w-4 h-4 text-amber-300" />
                              <span>
                                {isUr
                                  ? 'Jama Ho Gayi — Payment Tasdeeq Baqi Hai'
                                  : 'Submitted — Payment Verification Pending'}
                              </span>
                            </button>
                          </div>
                        );
                      })()
                    ) : (() => {
                      const isRejectedPayment =
                        isJobPaymentRejected(job) && !submittedTxnByJob[job.jobId];
                      const rejectionReason = isRejectedPayment
                        ? extractPaymentRejectionReason(job)
                        : '';
                      return (
                      <div
                        className={`rounded-2xl p-4 space-y-3 border ${
                          isRejectedPayment
                            ? 'bg-red-950/60 border-red-500/80'
                            : 'bg-[#131620] border-[#D4AF37]/50'
                        }`}
                      >
                        {isRejectedPayment && (
                          <div
                            role="alert"
                            className="rounded-xl bg-red-900/60 border border-red-400/70 p-3 flex items-start gap-2.5 text-red-100"
                          >
                            <AlertTriangle className="w-5 h-5 text-red-300 shrink-0 mt-0.5" />
                            <div className="space-y-1 text-xs leading-relaxed">
                              <p className="font-extrabold text-white">
                                {isUr ? REJECTED_PAYMENT_BANNER_UR : REJECTED_PAYMENT_BANNER_EN}
                              </p>
                              {rejectionReason && (
                                <p className="text-red-100">
                                  <strong>{isUr ? 'Wajah:' : 'Reason:'}</strong> {rejectionReason}
                                </p>
                              )}
                            </div>
                          </div>
                        )}
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span
                            className={`text-xs sm:text-sm font-extrabold inline-flex items-center gap-1.5 ${
                              isRejectedPayment ? 'text-red-200' : 'text-[#F4E4B0]'
                            }`}
                          >
                            <Lock
                              className={`w-4 h-4 shrink-0 ${
                                isRejectedPayment ? 'text-red-300' : 'text-[#D4AF37]'
                              }`}
                            />
                            <span>
                              {isRejectedPayment
                                ? isUr
                                  ? 'Payment Reject — Dobara Bhejein'
                                  : 'Payment Rejected — Resubmit Advance'
                                : isUr
                                ? 'Advance Payment Baqi Hai'
                                : 'Payment Pending (Advance Due)'}
                            </span>
                          </span>
                          {bidLockCountdown && (
                            <div className="text-right">
                              <span className="text-xs font-extrabold text-amber-300 tabular-nums">
                                {isUr ? 'Lock Waqt:' : 'Lock Timer:'} {bidLockCountdown}
                              </span>
                            </div>
                          )}
                        </div>
                        {isRejectedPayment && bidLockCountdown && (
                          <p className="text-[11px] font-bold text-red-200 bg-red-950/70 border border-red-500/40 rounded-lg px-2.5 py-1.5">
                            {isUr ? REJECTED_TIMER_WARNING_UR : REJECTED_TIMER_WARNING_EN}
                          </p>
                        )}
                        <p className="text-xs text-slate-200">
                          {isUr
                            ? 'Aap ne offer accept kar liya hai. Payment yahan se kar dein, ya Bookings mein ja kar bhi kar sakte hain.'
                            : 'You accepted the offer. Pay here now, or pay anytime later from Bookings.'}
                        </p>
                        <div className="rounded-xl bg-[#06070A] border border-white/10 p-3 space-y-1.5 text-xs tabular-nums">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-slate-300 font-semibold">
                              {breakdownLabels.totalRate}
                            </span>
                            <span className="text-white font-extrabold">{formatPKR(escrowSplit.totalAmount)}</span>
                          </div>
                          <div className="flex items-start justify-between gap-2 pt-1 border-t border-white/10">
                            <span className="text-[#F4E4B0] font-bold">
                              {breakdownLabels.advanceTitle}
                              <span className="block text-[10px] font-normal text-slate-400">
                                {breakdownLabels.advanceSub}
                              </span>
                            </span>
                            <span className="text-[#F4E4B0] font-extrabold shrink-0">
                              {formatPKR(escrowSplit.advance20Online)}
                            </span>
                          </div>
                          <div className="flex items-start justify-between gap-2 pt-1 border-t border-white/10">
                            <span className="text-emerald-300 font-bold">
                              {breakdownLabels.afterWorkTitle}
                              <span className="block text-[10px] font-normal text-slate-400">
                                {breakdownLabels.afterWorkSub}
                              </span>
                            </span>
                            <span className="text-emerald-400 font-extrabold shrink-0">
                              {formatPKR(escrowSplit.remaining80AfterWork)}
                            </span>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => setPaymentModalJob(job)}
                          className="w-full min-h-[50px] px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-extrabold cursor-pointer inline-flex items-center justify-center gap-2 shadow-lg transition-colors"
                        >
                          <ShieldCheck className="w-4 h-4 shrink-0" />
                          <span>
                            {getAdvancePayButtonLabel(
                              language,
                              formatPKR(escrowSplit.advance20Online)
                            )}
                          </span>
                        </button>
                      </div>
                      );
                    })()}
                  </div>
                )}

                {/* Escrow Active: Post-Payment Call/WhatsApp + Chat + OTPs + Revised Quotes + Breakup */}
                {isEscrowActive && (
                  <div className="space-y-3 pt-3 border-t border-white/10">
                    {partnerPhoneClean && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <a
                          href={`tel:${partnerPhoneClean}`}
                          className="w-full min-h-[52px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-extrabold inline-flex items-center justify-center gap-2 shadow-md cursor-pointer"
                        >
                          <Phone className="w-4 h-4" />
                          <span>
                            {isUr
                              ? `${partnerNameDisplay || 'Partner'} Ko Call Karein`
                              : `Call ${partnerNameDisplay || 'Worker'}`}
                          </span>
                        </a>
                        <a
                          href={`https://wa.me/${partnerWaDigits}?text=${encodeURIComponent(
                            `Salam ${partnerNameDisplay || 'Partner'}, regarding LahoreTask booking ${job.referenceCode}.`
                          )}`}
                          target="_blank"
                          rel="noreferrer"
                          className="w-full min-h-[42px] px-3 rounded-xl bg-[#25D366] hover:bg-[#20ba5a] text-black text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <MessageCircle className="w-4 h-4" />
                          <span>
                            {isUr
                              ? `${partnerNameDisplay || 'Partner'} WhatsApp`
                              : `WhatsApp ${partnerNameDisplay || 'Worker'}`}
                          </span>
                        </a>
                      </div>
                    )}

                    <a
                      href={buildOfficialWhatsappSupportUrl(
                        isUr
                          ? `Assalam o Alaikum LahoreTask Support, booking ${job.referenceCode} ke baray mein madad chahiye.`
                          : `Hello LahoreTask Support, inquiry about booking ${job.referenceCode}.`
                      )}
                      target="_blank"
                      rel="noreferrer"
                      className="w-full min-h-[48px] px-4 rounded-xl bg-emerald-600/20 border border-emerald-500/40 text-sm font-bold text-emerald-300 inline-flex items-center justify-center gap-2"
                    >
                      <ShieldCheck className="w-5 h-5" />
                      <span>{isUr ? 'Madad' : 'Official Support'}</span>
                    </a>

                    {isCompletedStage && fullSplit.grossAmount > 0 && (
                      <div className="rounded-xl bg-emerald-950/35 border border-emerald-500/40 p-3.5 space-y-1.5 text-xs">
                        <p className="font-extrabold text-emerald-300">
                          {isUr ? 'Kaam Mukammal — Payment Hisaab' : 'Job Completed — Payment Breakup'}
                        </p>
                        <div className="grid grid-cols-3 gap-2 tabular-nums">
                          <div>
                            <span className="text-slate-400 block">{isUr ? 'Kul' : 'Total'}</span>
                            <span className="text-white font-bold">{formatPKR(fullSplit.grossAmount)}</span>
                          </div>
                          <div>
                            <span className="text-slate-400 block">
                              {isUr ? 'Partner Ko Cash Dein (80%)' : 'Pay Cash to Partner (80%)'}
                            </span>
                            <span className="text-emerald-300 font-bold">{formatPKR(fullSplit.partnerPayout)}</span>
                          </div>
                          <div>
                            <span className="text-slate-400 block">
                              {isUr ? 'Company Ko Advance Ada (20%)' : 'Advance Paid to Company (20%)'}
                            </span>
                            <span className="text-[#F4E4B0] font-bold">{formatPKR(fullSplit.platformFee)}</span>
                          </div>
                        </div>
                      </div>
                    )}

                    {otps && job.status !== 'released' && job.status !== 'cancelled' && (() => {
                      const startOtpKey = `${job.jobId}:start`;
                      const completeOtpKey = `${job.jobId}:complete`;
                      const isStartRevealed = Boolean(revealedOtpByKey[startOtpKey]);
                      const isCompleteRevealed = Boolean(revealedOtpByKey[completeOtpKey]);
                      return (
                      <div className="rounded-xl bg-[#131620] border border-[#D4AF37]/30 p-3.5 space-y-2.5">
                        <div className="grid grid-cols-2 gap-3">
                          <div>
                            <span className="text-[11px] font-semibold text-slate-400 flex items-center gap-1">
                              <KeyRound className="w-3.5 h-3.5 text-[#D4AF37]" />
                              {isUr ? 'Kaam Shuru OTP' : 'Start Work OTP'}
                            </span>
                            <button
                              type="button"
                              aria-pressed={isStartRevealed}
                              aria-label={
                                isStartRevealed
                                  ? isUr
                                    ? 'Start OTP chhupayein'
                                    : 'Hide Start Work OTP'
                                  : isUr
                                  ? 'Start OTP dekhein'
                                  : 'Tap to reveal Start Work OTP'
                              }
                              onClick={() =>
                                setRevealedOtpByKey((prev) => ({
                                  ...prev,
                                  [startOtpKey]: !prev[startOtpKey],
                                }))
                              }
                              className="mt-1 inline-flex items-center gap-2 px-2.5 py-1 rounded-lg bg-[#0B0D13] border border-[#D4AF37]/30 hover:border-[#D4AF37]/65 text-left cursor-pointer transition-colors"
                            >
                              <span className="text-lg sm:text-xl font-extrabold text-[#F4E4B0] tracking-widest tabular-nums">
                                {isStartRevealed ? otps.startOtp : '••••'}
                              </span>
                              {isStartRevealed ? (
                                <EyeOff className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                              ) : (
                                <Eye className="w-3.5 h-3.5 text-[#D4AF37] shrink-0" />
                              )}
                            </button>
                            <span className="text-[10px] text-slate-400 block mt-0.5">
                              {isStartRevealed
                                ? isUr
                                  ? 'Chhupane ke liye tap karein'
                                  : 'Tap to hide'
                                : isUr
                                ? 'Dekhne ke liye tap karein'
                                : 'Tap to view'}
                            </span>
                            {job.startOtpVerifiedAt ? (
                              <span className="text-[10px] text-emerald-300 font-semibold block">
                                {isUr ? 'Tasdeeq Shuda — Kaam Shuru' : 'Verified — Work Started'}
                              </span>
                            ) : job.status !== 'in_progress' && !isCompletedStage && job.status !== 'disputed' ? (
                              <span className="text-[10px] text-emerald-300 block">
                                {isUr ? 'Partner ke aane par dein' : 'Share on arrival'}
                              </span>
                            ) : null}
                          </div>
                          <div>
                            <span className="text-[11px] font-semibold text-slate-400 flex items-center gap-1">
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                              {isUr ? 'Kaam Mukammal OTP' : 'Complete Work OTP'}
                            </span>
                            <button
                              type="button"
                              aria-pressed={isCompleteRevealed}
                              aria-label={
                                isCompleteRevealed
                                  ? isUr
                                    ? 'Completion OTP chhupayein'
                                    : 'Hide Complete Work OTP'
                                  : isUr
                                  ? 'Completion OTP dekhein'
                                  : 'Tap to reveal Complete Work OTP'
                              }
                              onClick={() =>
                                setRevealedOtpByKey((prev) => ({
                                  ...prev,
                                  [completeOtpKey]: !prev[completeOtpKey],
                                }))
                              }
                              className="mt-1 inline-flex items-center gap-2 px-2.5 py-1 rounded-lg bg-[#0B0D13] border border-emerald-500/35 hover:border-emerald-400/70 text-left cursor-pointer transition-colors"
                            >
                              <span className="text-lg sm:text-xl font-extrabold text-emerald-400 tracking-widest tabular-nums">
                                {isCompleteRevealed ? otps.completeOtp : '••••'}
                              </span>
                              {isCompleteRevealed ? (
                                <EyeOff className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                              ) : (
                                <Eye className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                              )}
                            </button>
                            <span className="text-[10px] text-slate-400 block mt-0.5">
                              {isCompleteRevealed
                                ? isUr
                                  ? 'Chhupane ke liye tap karein'
                                  : 'Tap to hide'
                                : isUr
                                ? 'Dekhne ke liye tap karein'
                                : 'Tap to view'}
                            </span>
                            {job.completeOtpVerifiedAt ? (
                              <span className="text-[10px] text-emerald-300 font-semibold block">
                                {isUr ? 'Tasdeeq Shuda' : 'Verified'}
                              </span>
                            ) : !isCompletedStage && job.status !== 'disputed' ? (
                              <span className="text-[10px] text-amber-300 font-semibold block">
                                {isUr
                                  ? 'SIRF kaam check karne ke baad dein'
                                  : 'Share ONLY after checking work'}
                              </span>
                            ) : null}
                          </div>
                        </div>
                        {!job.completeOtpVerifiedAt && !isCompletedStage && job.status !== 'disputed' && (
                          <div
                            role="note"
                            className="rounded-lg bg-amber-950/55 border border-amber-400/55 px-2.5 py-2 flex items-start gap-2 text-[11px] font-bold text-amber-100"
                          >
                            <AlertTriangle className="w-3.5 h-3.5 text-amber-300 shrink-0 mt-0.5" />
                            <span>
                              {isUr
                                ? escrowSplit.remaining80AfterWork > 0
                                  ? `Kaam pasand aye tab hi cash (${formatPKR(escrowSplit.remaining80AfterWork)}) dein aur OTP batayein.`
                                  : 'Kaam pasand aye tab hi cash dein aur OTP batayein.'
                                : escrowSplit.remaining80AfterWork > 0
                                ? `Pay cash (${formatPKR(escrowSplit.remaining80AfterWork)}) and share OTP only when satisfied with the work.`
                                : 'Pay cash and share OTP only when satisfied with the work.'}
                            </span>
                          </div>
                        )}
                      </div>
                      );
                    })()}

                    {quotes.map((q) => (
                      <div
                        key={q.quoteId}
                        className="rounded-xl bg-amber-950/30 border border-amber-400/40 p-3.5 space-y-2 text-xs"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-bold text-amber-200">
                            {isUr
                              ? `Naya Quote (+${formatPKR(q.additionalAmount)} → Naya Total ${formatPKR(q.newTotalAmount)})`
                              : `Revised Quote (+${formatPKR(q.additionalAmount)} → New Total ${formatPKR(q.newTotalAmount)})`}
                          </span>
                          <span className="uppercase text-[10px] font-bold text-amber-300">
                            {q.status.replace(/_/g, ' ')}
                          </span>
                        </div>
                        <p className="text-slate-200">{q.reason}</p>
                        {q.status === 'pending_customer_approval' && (
                          <p className="text-[11px] font-bold text-emerald-300 pt-1">
                            {isUr
                              ? 'Booking confirm hone ke baad rate lock hai. Rate, commission aur payout tabdeel nahi ho sakte.'
                              : 'Rate is locked after Confirmed. Agreed rate, commission & payout cannot be changed.'}
                          </p>
                        )}
                      </div>
                    ))}

                    {(job.beforeWorkPhotoUrl || job.afterWorkPhotoUrl) && (
                      <div className="grid grid-cols-2 gap-3">
                        {job.beforeWorkPhotoUrl && (
                          <div className="space-y-1">
                            <span className="text-[11px] font-bold text-slate-300">
                              {isUr ? 'Kaam Se Pehle Photo' : 'Before Work'}
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                setLightbox({
                                  url: job.beforeWorkPhotoUrl || '',
                                  caption: isUr ? 'Kaam Se Pehle Photo' : 'Before Work Photo',
                                })
                              }
                              className="w-full h-32 rounded-xl overflow-hidden border border-white/15 hover:border-[#D4AF37] cursor-pointer block"
                            >
                              <img
                                src={job.beforeWorkPhotoUrl}
                                alt="Before work"
                                referrerPolicy="no-referrer"
                                className="w-full h-full object-cover"
                              />
                            </button>
                          </div>
                        )}
                        {job.afterWorkPhotoUrl && (
                          <div className="space-y-1">
                            <span className="text-[11px] font-bold text-emerald-300">
                              {isUr ? 'Kaam Ke Baad Photo' : 'After Work'}
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                setLightbox({
                                  url: job.afterWorkPhotoUrl || '',
                                  caption: isUr ? 'Kaam Ke Baad Photo' : 'After Work Photo',
                                })
                              }
                              className="w-full h-32 rounded-xl overflow-hidden border border-emerald-500/40 hover:border-emerald-400 cursor-pointer block"
                            >
                              <img
                                src={job.afterWorkPhotoUrl}
                                alt="After work"
                                referrerPolicy="no-referrer"
                                className="w-full h-full object-cover"
                              />
                            </button>
                          </div>
                        )}
                      </div>
                    )}

                    {(() => {
                      const isJobReleased =
                        job.status === 'released' ||
                        job.escrowStatus === 'released' ||
                        Boolean(releasedJobsMap[job.jobId]);

                      if (isJobReleased && job.status !== 'cancelled' && job.status !== 'disputed') {
                        return (
                          <div className="rounded-xl bg-emerald-950/35 border border-emerald-500/45 p-3.5 flex items-center gap-2 text-xs font-bold text-emerald-300">
                            <CheckCircle2 className="w-4 h-4 shrink-0" />
                            <span>
                              {isUr
                                ? 'Payment Release Ho Gayi — Kaam Mukammal'
                                : 'Payment Released — Job Completed'}
                            </span>
                          </div>
                        );
                      }

                      if (job.status !== 'completed_awaiting_release') return null;

                      return (
                      <div className="rounded-xl bg-[#131620] border-2 border-emerald-500/50 p-4 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-xs font-bold text-emerald-300 inline-flex items-center gap-1.5">
                            <Clock className="w-4 h-4" />
                            {isUr
                              ? 'Kaam Ke Baad Photo Upload Ho Gayi — Abhi Check Karein'
                              : 'After-Work Photo Uploaded — Inspect Now'}
                          </span>
                          <span className="text-xs font-extrabold text-[#F4E4B0] tabular-nums">
                            {isUr ? 'Khudkar Release' : 'Auto-Release in'}: {autoReleaseCountdown}
                          </span>
                        </div>
                        <div
                          role="note"
                          className="rounded-xl bg-emerald-950/45 border border-emerald-500/40 px-3 py-2 flex items-start gap-2 text-xs font-semibold text-emerald-100"
                        >
                          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                          <span>
                            {isUr
                              ? 'Kaam mukammal ho gaya hai. Photo check karke Tasdeeq Karein dabayein, ya masla ho to Shikayat Darj Karein.'
                              : 'Work is complete. Check the photo and tap Confirm, or file a complaint if there is a problem.'}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-300">
                          {isUr
                            ? 'Agar aap confirm na karein to booking 24 ghantay (1 din) baad khud auto-confirm ho jayegi.'
                            : 'If you do not confirm, the booking will automatically confirm after 24 hours (1 day).'}
                        </p>
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            disabled={actionBusyId === job.jobId || isJobReleased}
                            onClick={() => {
                              if (actionBusyId === job.jobId || isJobReleased) return;
                              void runHandymanAction(
                                job.jobId,
                                async () => {
                                  await customerConfirmAndReleaseEscrow(job);
                                  const nowIso = new Date().toISOString();
                                  const releasedJob: ServiceJobRequest = {
                                    ...job,
                                    status: 'released',
                                    escrowStatus: 'released',
                                    customerConfirmedAt: nowIso,
                                    releasedAt: nowIso,
                                  };
                                  setReleasedJobsMap((prev) => ({
                                    ...prev,
                                    [job.jobId]: releasedJob,
                                  }));
                                  setLocalHandymanJobs((prev) =>
                                    prev.map((item) =>
                                      item.jobId === job.jobId ? releasedJob : item
                                    )
                                  );
                                  onHandymanJobUpdated?.(releasedJob);
                                  if (!releasedJob.customerRating && !releasedJob.feedbackSubmittedAt) {
                                    setReleaseSuccessJob(releasedJob);
                                  }
                                },
                                '',
                                job.jobId
                              );
                            }}
                            className="min-h-[42px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-55 disabled:cursor-not-allowed text-white text-xs font-extrabold cursor-pointer inline-flex items-center gap-1.5"
                          >
                            {actionBusyId === job.jobId && (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            )}
                            <span>
                              {actionBusyId === job.jobId
                                ? isUr
                                  ? 'Release Ho Raha Hai...'
                                  : 'Releasing...'
                                : isUr
                                ? 'Tasdeeq Karein aur Payment Release Karein'
                                : 'Confirm & Release Payment'}
                            </span>
                          </button>
                          <button
                            type="button"
                            disabled={actionBusyId === job.jobId}
                            onClick={() => setShowDisputeJobId(job.jobId)}
                            className="min-h-[42px] px-4 py-2 rounded-xl bg-red-600/20 border border-red-500/45 text-red-200 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                          >
                            <AlertTriangle className="w-4 h-4" />
                            <span>{isUr ? 'Shikayat Darj Karein' : 'Raise Dispute (Support)'}</span>
                          </button>
                        </div>
                      </div>
                      );
                    })()}

                    {showDisputeJobId === job.jobId && job.status !== 'disputed' && (
                      <div className="rounded-xl bg-red-950/40 border border-red-500/45 p-3.5 space-y-2">
                        <textarea
                          rows={2}
                          placeholder={
                            isUr
                              ? 'LahoreTask Admin ke liye masla likhein (faisla hone tak Escrow safe rahega)...'
                              : 'Explain issue for LahoreTask Admin (Escrow remains held until Admin decision)...'
                          }
                          value={disputeByJob[job.jobId] || ''}
                          onChange={(e) =>
                            setDisputeByJob((prev) => ({
                              ...prev,
                              [job.jobId]: e.target.value,
                            }))
                          }
                          className="w-full px-3 py-2 rounded-lg bg-[#0B0D13] border border-red-500/35 text-xs text-white"
                        />
                        <button
                          type="button"
                          disabled={actionBusyId === job.jobId}
                          onClick={() =>
                            void runHandymanAction(
                              job.jobId,
                              () =>
                                raiseJobDispute(
                                  job.jobId,
                                  currentUser?.id || '',
                                  disputeByJob[job.jobId] || ''
                                ),
                              isUr
                                ? 'Dispute LahoreTask Admin ko bhej diya gaya. Escrow safe hold rahega.'
                                : 'Dispute sent to LahoreTask Admin. Escrow stays safely held.'
                            ).then(() => setShowDisputeJobId(null))
                          }
                          className="min-h-[38px] px-4 rounded-lg bg-red-600 text-white text-xs font-bold cursor-pointer inline-flex items-center gap-1.5"
                        >
                          {actionBusyId === job.jobId && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                          <span>{isUr ? 'Escrow Hold Karein aur Admin Ko Bhejein' : 'Hold Escrow & Send to Admin'}</span>
                        </button>
                      </div>
                    )}

                    {job.status === 'released' && !job.customerRating && !job.feedbackSubmittedAt && (
                      <div className="rounded-xl bg-[#131620] border border-[#D4AF37]/30 p-3.5 space-y-2">
                        <p className="text-xs font-bold text-[#F4E4B0]">
                          {isUr ? 'Tasdeeq Shuda Partner Ko Rate Dein' : 'Rate Verified Partner'}
                        </p>
                        <div className="flex items-center gap-1">
                          {[1, 2, 3, 4, 5].map((star) => (
                            <button
                              key={star}
                              type="button"
                              onClick={() =>
                                setJobRatingByJob((prev) => ({ ...prev, [job.jobId]: star }))
                              }
                              className="cursor-pointer p-1"
                            >
                              <Star
                                className={`w-5 h-5 ${
                                  (jobRatingByJob[job.jobId] || 0) >= star
                                    ? 'text-[#D4AF37] fill-[#D4AF37]'
                                    : 'text-slate-500'
                                }`}
                              />
                            </button>
                          ))}
                        </div>
                        <input
                          type="text"
                          placeholder={isUr ? 'Chhota review likhein (zaroori nahi)' : 'Short review (optional)'}
                          value={jobReviewByJob[job.jobId] || ''}
                          onChange={(e) =>
                            setJobReviewByJob((prev) => ({ ...prev, [job.jobId]: e.target.value }))
                          }
                          className="w-full min-h-[38px] px-3 rounded-lg bg-[#0B0D13] border border-white/15 text-xs text-white"
                        />
                        <button
                          type="button"
                          disabled={!jobRatingByJob[job.jobId] || actionBusyId === job.jobId}
                          onClick={() => {
                            const selectedStars = jobRatingByJob[job.jobId] || 0;
                            const cleanReview = (jobReviewByJob[job.jobId] || '').trim().slice(0, 400);
                            if (selectedStars < 1) return;
                            const successMsg = isUr
                              ? 'Shukriya! Aap ki rating jama ho gayi.'
                              : 'Thank you! Your rating has been submitted.';
                            void runHandymanAction(
                              job.jobId,
                              async () => {
                                await customerRateCompletedJob(
                                  job.jobId,
                                  selectedStars,
                                  cleanReview
                                );
                                const submittedAt = new Date().toISOString();
                                const ratedJob: ServiceJobRequest = {
                                  ...job,
                                  customerRating: selectedStars,
                                  customerReview: cleanReview,
                                  feedbackSubmittedAt: submittedAt,
                                };
                                setLocalHandymanJobs((prev) =>
                                  prev.map((item) => (item.jobId === job.jobId ? ratedJob : item))
                                );
                                onHandymanJobUpdated?.(ratedJob);
                                setRatingToast(successMsg);
                              },
                              successMsg,
                              job.jobId
                            );
                          }}
                          className="min-h-[38px] px-4 rounded-lg bg-[#D4AF37] text-[#09090B] text-xs font-extrabold cursor-pointer disabled:opacity-40 inline-flex items-center gap-1.5"
                        >
                          {actionBusyId === job.jobId && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                          <span>{isUr ? 'Rating Jama Karein' : 'Submit Rating'}</span>
                        </button>
                      </div>
                    )}
                    {job.customerRating && (
                      <p className="text-xs text-emerald-300 font-semibold">
                        {isUr ? 'Rating' : 'Rated'} ★ {job.customerRating}/5
                        {job.customerReview ? ` · "${job.customerReview}"` : ''}
                      </p>
                    )}
                  </div>
                )}
      </article>
    );
  };

  const renderFixedBookingCard = (booking: BookingRecord) => {
            const isExpiredFixed = isFixedBookingMarkedExpired(booking);
            const isCompleted = booking.status.trim().toLowerCase() === 'completed';
            const isUpcoming =
              booking.status.trim().toLowerCase() === 'upcoming' && !isExpiredFixed;
            const activeRating =
              hoverRating[booking.id] ?? ratingDrafts[booking.id] ?? 0;
            const hasSubmittedRating =
              typeof booking.customerRating === 'number' && booking.customerRating >= 1;
            const showLiveProgress =
              isUpcoming &&
              booking.workerProgress &&
              booking.workerProgress !== 'Pending';

            const matchedCategory = SERVICE_CATEGORIES.find(
              (c) => c.id === booking.categoryId
            );
            const matchedService = matchedCategory?.subServices.find(
              (s) => s.id === booking.serviceId
            );
            const displayCategoryName = isUr
              ? matchedCategory?.romanTitle || booking.categoryName
              : matchedCategory?.name || booking.categoryName;
            const displayServiceName = isUr
              ? matchedService?.romanName || booking.serviceName
              : matchedService?.name || booking.serviceName;
            const displayPriceUnit = isUr
              ? matchedService?.romanPriceUnit ?? booking.priceUnit
              : matchedService?.priceUnit ?? booking.priceUnit;

            return (
              <article
                id={`customer-booking-card-${booking.id}`}
                key={booking.id}
                className="bg-[#0B0D13] rounded-2xl border border-[#D4AF37]/25 p-3.5 sm:p-4 transition-colors hover:border-[#D4AF37]/45"
              >
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div className="flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-400">
                      <span className="font-semibold text-[#E5C76B] tabular-nums">
                        {booking.referenceCode}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{displayCategoryName}</span>
                      <span aria-hidden="true">·</span>
                      <span
                        className={`inline-flex items-center gap-1 font-semibold ${
                          isExpiredFixed
                            ? 'text-red-300'
                            : isUpcoming
                            ? 'text-[#E5C76B]'
                            : isCompleted
                            ? 'text-emerald-400'
                            : 'text-slate-400'
                        }`}
                      >
                        {isExpiredFixed && <Clock className="w-3.5 h-3.5 text-red-400" />}
                        {!isExpiredFixed && isUpcoming && <Clock className="w-3.5 h-3.5 text-[#D4AF37]" />}
                        {!isExpiredFixed && isCompleted && <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />}
                        {!isExpiredFixed && !isUpcoming && !isCompleted && (
                          <XCircle className="w-3.5 h-3.5 text-slate-400" />
                        )}
                        <span>
                          {isExpiredFixed
                            ? isUr
                              ? 'Waqt Guzar Gaya'
                              : 'Expired / Time Passed'
                            : formatStatusLabel(booking.status, language)}
                        </span>
                      </span>

                      {showLiveProgress && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="inline-flex items-center gap-1 font-semibold text-[#E5C76B]">
                            {booking.workerProgress === 'On the Way' ? (
                              <Truck className="w-3.5 h-3.5" />
                            ) : (
                              <Wrench className="w-3.5 h-3.5" />
                            )}
                            <span>
                              {formatProgressLabel(booking.workerProgress || '', language)}
                            </span>
                          </span>
                        </>
                      )}
                    </div>

                    <h2 className="mt-1 text-base sm:text-lg font-semibold text-white truncate">
                      {displayServiceName}
                    </h2>

                    <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-300">
                      <span className="inline-flex items-center gap-1 tabular-nums">
                        <Calendar className="w-3.5 h-3.5 text-[#D4AF37]" />
                        {booking.date} · {booking.timeSlot}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="w-3.5 h-3.5 text-[#D4AF37] shrink-0" />
                        <span>{booking.address?.split(',').slice(-1)[0]?.trim() || 'Lahore'}</span>
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <CreditCard className="w-3.5 h-3.5 text-[#D4AF37] shrink-0" />
                        <span>{formatPaymentStatusLabel(booking.paymentStatus, language)}</span>
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedBookingIds((prev) => ({
                            ...prev,
                            [booking.id]: !prev[booking.id],
                          }))
                        }
                        className="inline-flex items-center gap-1 text-xs font-semibold text-[#D4AF37] hover:text-[#F4E4B0] cursor-pointer"
                      >
                        <span>
                          {expandedBookingIds[booking.id]
                            ? isUr
                              ? 'Chhupayein'
                              : 'Hide Details'
                            : isUr
                            ? 'Tafseel Dekhein'
                            : 'View Details'}
                        </span>
                        {expandedBookingIds[booking.id] ? (
                          <ChevronUp className="w-3.5 h-3.5" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>

                    {expandedBookingIds[booking.id] && (
                      <div className="mt-2 pt-2 border-t border-white/10 space-y-1 text-xs text-slate-300">
                        {booking.address && (
                          <p className="break-words">
                            <span className="text-slate-400 font-semibold">
                              {isUr ? 'Poora Pata: ' : 'Full Address: '}
                            </span>
                            {booking.address}
                          </p>
                        )}
                        <p>
                          <span className="text-slate-400 font-semibold">
                            {isUr ? 'Adaigi: ' : 'Payment: '}
                          </span>
                          {formatPaymentMethodLabel(booking.paymentMethod, language)} ·{' '}
                          {formatPaymentStatusLabel(booking.paymentStatus, language)}
                        </p>
                        {booking.assignedWorker && (
                          <p className="inline-flex items-center gap-1.5 font-medium text-white flex-wrap">
                            <UserCheck className="w-3.5 h-3.5 text-[#D4AF37] shrink-0" />
                            <span>
                              {isUr ? 'Partner:' : 'Partner:'} {booking.assignedWorker}
                            </span>
                            {(booking.assignedWorkerVerified === true ||
                              activeWorkers.some(
                                (w) =>
                                  w.active &&
                                  w.name.trim().toLowerCase() ===
                                    booking.assignedWorker!.trim().toLowerCase()
                              )) && <VerifiedBadge language={language} />}
                          </p>
                        )}
                        {booking.notes && (
                          <p className="text-slate-300">
                            <span className="text-slate-400 font-semibold">
                              {isUr ? 'Tafseel: ' : 'Notes: '}
                            </span>
                            {booking.notes}
                          </p>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="sm:text-right flex sm:flex-col items-center sm:items-end justify-between gap-3 pt-3 sm:pt-0 border-t sm:border-t-0 border-[#D4AF37]/15 shrink-0">
                    <span className="text-xl font-bold text-[#E5C76B] tabular-nums">
                      {formatPKR(booking.price, displayPriceUnit)}
                    </span>

                    {isUpcoming ? (
                      pendingCancelId === booking.id ? (
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={cancellingId === booking.id}
                            onClick={() => handleConfirmCancel(booking.id)}
                            className="min-h-[42px] px-3.5 py-2 rounded-lg bg-red-700 hover:bg-red-600 text-white text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                          >
                            {cancellingId === booking.id && (
                              <Loader2 className="w-4 h-4 animate-spin" />
                            )}
                            <span>
                              {cancellingId === booking.id
                                ? isUr
                                  ? 'Cancel Ho Rahi Hai...'
                                  : 'Cancelling...'
                                : isUr
                                ? 'Haan Cancel Karo'
                                : 'Confirm Cancel'}
                            </span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setPendingCancelId(null)}
                            className="min-h-[42px] px-3.5 py-2 rounded-lg border border-[#D4AF37]/30 text-slate-200 text-sm font-semibold cursor-pointer"
                          >
                            {isUr ? 'Rehne Do' : 'Keep'}
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setPendingCancelId(booking.id)}
                          className="min-h-[44px] px-4 py-2 rounded-xl border border-[#D4AF37]/30 hover:border-red-400/60 hover:text-red-300 text-sm font-semibold text-slate-200 cursor-pointer transition-colors"
                        >
                          {isUr ? 'Visit Cancel Karo' : 'Cancel Visit'}
                        </button>
                      )
                    ) : (
                      <div className="flex flex-wrap items-center justify-end gap-2">
                        {isCompleted && !hasSubmittedRating && (
                          <button
                            type="button"
                            onClick={() => handleFocusReview(booking.id)}
                            className="min-h-[44px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                          >
                            <Star className="w-4 h-4 fill-white text-white" />
                            <span>{isUr ? 'Rating Do' : 'Rate Service'}</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleBookAgain(booking)}
                          className="min-h-[44px] px-4 py-2 rounded-xl bg-[#D4AF37] hover:bg-[#E5C76B] text-[#06070A] text-sm font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                        >
                          <RotateCcw className="w-4 h-4" />
                          <span>{isUr ? 'Dobara Book Karo' : 'Book Again'}</span>
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                {/* Rating & Review Section */}
                {isCompleted && (
                  <div className="mt-4 pt-4 border-t border-[#D4AF37]/15">
                    {hasSubmittedRating ? (
                      <div className="rounded-xl bg-[#131620] border border-[#D4AF37]/25 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <div
                              className="flex items-center gap-0.5"
                              aria-label={
                                isUr
                                  ? `5 mein se ${booking.customerRating} stars`
                                  : `Rated ${booking.customerRating} out of 5 stars`
                              }
                            >
                              {[1, 2, 3, 4, 5].map((star) => (
                                <Star
                                  key={star}
                                  className={`w-4 h-4 ${
                                    star <= (booking.customerRating || 0)
                                      ? 'fill-[#D4AF37] text-[#D4AF37]'
                                      : 'text-slate-600'
                                  }`}
                                />
                              ))}
                            </div>
                            <span className="text-sm font-semibold text-white tabular-nums">
                              {booking.customerRating} / 5
                            </span>
                            <span className="text-sm text-slate-500" aria-hidden="true">
                              ·
                            </span>
                            <span className="text-sm font-medium text-emerald-400">
                              {isUr ? 'Review save ho gaya' : 'Review saved'}
                            </span>
                          </div>

                          {booking.customerReview ? (
                            <p className="text-sm text-slate-300 leading-relaxed">
                              &ldquo;{booking.customerReview}&rdquo;
                            </p>
                          ) : (
                            <p className="text-sm text-slate-400">
                              {isUr
                                ? 'Is kaam par rating dene ka shukriya.'
                                : 'Thank you for rating this visit.'}
                            </p>
                          )}
                        </div>
                      </div>
                    ) : (
                      <div className="rounded-xl bg-[#131620] border border-[#D4AF37]/40 p-4 space-y-3">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                          <div>
                            <h3 className="text-sm font-bold text-white flex items-center gap-1.5">
                              <MessageSquare className="w-4 h-4 text-[#D4AF37]" />
                              <span>
                                {isUr
                                  ? 'Khidmat Ki Rating (1–5 Stars)'
                                  : 'Rate Service (1–5 Stars)'}
                              </span>
                            </h3>
                            <p className="text-sm text-slate-400 mt-0.5">
                              {isUr
                                ? `${booking.assignedWorker || 'Hamare partner'} ka kaam kaisa raha?`
                                : `How was ${booking.assignedWorker || 'our partner'}'s work?`}
                            </p>
                          </div>

                          <div className="flex items-center gap-2">
                            <div
                              className="flex items-center gap-1"
                              role="radiogroup"
                              aria-label={
                                isUr
                                  ? `${booking.referenceCode} ke liye star rating`
                                  : `Star rating for ${booking.referenceCode}`
                              }
                            >
                              {[1, 2, 3, 4, 5].map((star) => {
                                const filled = star <= activeRating;
                                return (
                                  <button
                                    key={star}
                                    type="button"
                                    aria-label={
                                      isUr
                                        ? `5 mein se ${star} stars dein`
                                        : `Rate ${star} out of 5 stars`
                                    }
                                    onMouseEnter={() =>
                                      setHoverRating((prev) => ({
                                        ...prev,
                                        [booking.id]: star,
                                      }))
                                    }
                                    onMouseLeave={() =>
                                      setHoverRating((prev) => {
                                        const next = { ...prev };
                                        delete next[booking.id];
                                        return next;
                                      })
                                    }
                                    onClick={() => {
                                      setRatingDrafts((prev) => ({
                                        ...prev,
                                        [booking.id]: star,
                                      }));
                                      setFeedbackErrors((prev) => ({
                                        ...prev,
                                        [booking.id]: '',
                                      }));
                                    }}
                                    className="min-w-[40px] min-h-[40px] rounded-lg flex items-center justify-center cursor-pointer transition-transform hover:scale-105 focus:outline-none focus:ring-2 focus:ring-[#D4AF37]"
                                  >
                                    <Star
                                      className={`w-6 h-6 transition-colors ${
                                        filled
                                          ? 'fill-[#D4AF37] text-[#D4AF37]'
                                          : 'text-slate-600 hover:text-[#D4AF37]'
                                      }`}
                                    />
                                  </button>
                                );
                              })}
                            </div>
                            {activeRating > 0 && (
                              <span className="text-sm font-semibold text-[#E5C76B] tabular-nums whitespace-nowrap">
                                {activeRating}/5 · {ratingLabels[activeRating]}
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="flex flex-col sm:flex-row gap-2.5">
                          <textarea
                            ref={(el) => {
                              reviewRefs.current[booking.id] = el;
                            }}
                            rows={2}
                            maxLength={500}
                            value={reviewDrafts[booking.id] || ''}
                            onChange={(e) =>
                              setReviewDrafts((prev) => ({
                                ...prev,
                                [booking.id]: e.target.value,
                              }))
                            }
                            placeholder={
                              isUr ? 'Apna tajurba likhein...' : 'Write your review...'
                            }
                            aria-label={
                              isUr
                                ? `${booking.referenceCode} ke liye review likhein`
                                : `Write a review for ${booking.referenceCode}`
                            }
                            className="flex-1 px-3.5 py-2.5 rounded-xl border border-[#D4AF37]/30 bg-[#0B0D13] text-base text-white placeholder:text-slate-500 focus:outline-none focus:border-[#D4AF37] resize-none"
                          />
                          <button
                            type="button"
                            disabled={submittingFeedbackId === booking.id}
                            onClick={() => void handleSendFeedback(booking.id)}
                            className="min-h-[46px] px-5 py-2.5 rounded-xl bg-[#D4AF37] hover:bg-[#E5C76B] text-[#06070A] text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer transition-colors shrink-0 disabled:opacity-60 self-end sm:self-stretch"
                          >
                            {submittingFeedbackId === booking.id && (
                              <Loader2 className="w-4 h-4 animate-spin" />
                            )}
                            <span>
                              {submittingFeedbackId === booking.id
                                ? isUr
                                  ? 'Save Ho Raha Hai...'
                                  : 'Saving...'
                                : isUr
                                ? 'Review Bhejein'
                                : 'Submit Review'}
                            </span>
                          </button>
                        </div>

                        {feedbackErrors[booking.id] && (
                          <p className="text-sm font-medium text-red-300">
                            {feedbackErrors[booking.id]}
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                )}
      </article>
    );
  };

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-10 py-6 sm:py-8">
      <button
        type="button"
        onClick={onBrowseServices}
        className="inline-flex items-center gap-2 min-h-[44px] text-sm font-semibold text-[#D4AF37] hover:text-[#F4E4B0] mb-3 cursor-pointer transition-colors"
      >
        <ArrowLeft className="w-4 h-4" />
        <span>{isUr ? 'Home Par Jayein' : 'Back to Home'}</span>
      </button>

      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 mb-6">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-white">
            {isUr ? 'Aap Ki Bookings' : 'Booking History'}
          </h1>
          <p className="mt-1 text-sm sm:text-base text-slate-400">
            {isUr
              ? 'Apni bookings dekhein, star rating dein, ya asani se dobara book karein.'
              : 'Track visits, give star ratings, or book again easily.'}
          </p>
        </div>

        {/* Filter Tabs */}
        <div
          className="grid grid-cols-4 gap-1 p-1 w-full lg:w-auto lg:min-w-[440px] bg-[#131620] border border-[#D4AF37]/20 rounded-xl"
          role="tablist"
          aria-label={isUr ? 'Status ke mutabiq bookings chunein' : 'Filter bookings by status'}
        >
          {(['Action Needed', 'Upcoming', 'Completed', 'All'] as FilterTab[]).map((tab) => {
            const active = filter === tab;
            const isActionNeededWithItems = tab === 'Action Needed' && counts[tab] > 0;
            return (
              <button
                key={tab}
                type="button"
                role="tab"
                aria-selected={active}
                data-testid={`bookings-filter-tab-${tab.toLowerCase().replace(/\s+/g, '-')}`}
                onClick={() => {
                  hasUserSelectedFilterRef.current = true;
                  setFilter(tab);
                }}
                className={`min-h-[38px] px-1 sm:px-2.5 py-1.5 rounded-lg text-[10px] sm:text-xs font-semibold tracking-tight leading-tight min-w-0 cursor-pointer transition-colors tabular-nums inline-flex items-center justify-center gap-0.5 sm:gap-1 text-center ${
                  active
                    ? 'bg-[#D4AF37] text-[#06070A] shadow-sm'
                    : isActionNeededWithItems
                    ? 'text-emerald-300 hover:text-emerald-200'
                    : 'text-slate-300 hover:text-[#E5C76B]'
                }`}
              >
                <span className="truncate">{getTabLabel(tab)}</span>
                <span
                  className={
                    isActionNeededWithItems && !active
                      ? 'px-1 py-0.5 rounded-full bg-emerald-600 text-white text-[9px] sm:text-[10px] font-extrabold leading-none shrink-0'
                      : 'shrink-0'
                  }
                >
                  {isActionNeededWithItems && !active ? counts[tab] : `(${counts[tab]})`}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {handymanJobsError && (
        <div
          role="alert"
          className="mb-4 p-3.5 rounded-xl bg-red-950/75 border border-red-500/65 text-sm font-semibold text-red-100"
        >
          {handymanJobsError}
        </div>
      )}

      {cancelError && (
        <div
          role="alert"
          className="mb-4 p-3.5 rounded-xl bg-red-950/75 border border-red-500/65 text-sm text-red-100"
        >
          {cancelError}
        </div>
      )}

      {actionInfoMsg && (
        <div className="mb-4 p-3.5 rounded-xl bg-emerald-950/55 border border-emerald-500/45 text-sm text-emerald-200 font-medium">
          {actionInfoMsg}
        </div>
      )}

      {combinedLoading ? (
        <div
          className="space-y-4"
          aria-busy="true"
          aria-label={isUr ? 'Bookings khul rahi hain' : 'Loading bookings'}
        >
          {[1, 2].map((n) => (
            <div
              key={n}
              className="bg-[#0B0D13] rounded-2xl border border-[#D4AF37]/20 p-6 animate-pulse space-y-3"
            >
              <div className="h-3 w-40 bg-[#1A1F2E] rounded" />
              <div className="h-5 w-64 bg-[#1A1F2E] rounded" />
              <div className="h-3 w-80 bg-[#131620] rounded" />
            </div>
          ))}
        </div>
      ) : totalVisibleCount === 0 ? (
        <div className="bg-[#0B0D13] rounded-2xl border border-[#D4AF37]/25 p-10 text-center">
          <Calendar className="w-8 h-8 text-[#D4AF37] mx-auto mb-3" />
          <h2 className="font-display text-xl font-bold text-white">{getEmptyHeading()}</h2>
          <p className="mt-1.5 text-sm sm:text-base text-slate-400 max-w-md mx-auto">
            {isUr
              ? 'Handyman Aur Ghar Ke Kaam, Solar Safai, Shadi Jora aur Jewellery Kiraya, Ghar Pe Gari Dhulai, ya Shehar Courier chand minton mein book karein.'
              : 'Book Handyman & Home Services, Solar Service, Wedding Dress & Jewellery Rental, Mobile Car Wash, or City Courier in minutes.'}
          </p>
          <button
            type="button"
            onClick={onBrowseServices}
            className="mt-5 min-h-[46px] px-5 py-2.5 rounded-xl bg-[#D4AF37] hover:bg-[#E5C76B] text-[#06070A] text-sm sm:text-base font-bold cursor-pointer transition-colors"
          >
            {isUr ? 'Khidmat Dekhein' : 'Explore Services'}
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          {visibleBookingEntries.map((entry) =>
            entry.kind === 'service_job'
              ? renderServiceJobCard(entry.job, entry.classified)
              : renderFixedBookingCard(entry.booking)
          )}
        </div>
      )}

      {!combinedLoading && totalVisibleCount > 0 && (
        <div className="mt-8 pt-6 border-t border-[#D4AF37]/20 flex justify-center">
          <button
            type="button"
            onClick={onBrowseServices}
            className="min-h-[48px] px-6 py-3 rounded-xl border border-[#D4AF37]/70 bg-[#131620] hover:bg-[#D4AF37] text-[#F4E4B0] hover:text-[#06070A] text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer transition-colors shadow-[0_6px_20px_rgba(212,175,55,0.12)]"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>{isUr ? 'Home Par Jayein' : 'Back to Home'}</span>
          </button>
        </div>
      )}

      {selectedDetailJob && (() => {
        const detailJob = selectedDetailJob;
        const detailStatus = mapJobStatusToBookingStatus(detailJob);
        const detailExpired = detailStatus === 'Expired';
        const detailIsEscrowActive = isJobEscrowConfirmed(detailJob);
        const detailIsOfferAcceptedAwaitingPayment = isJobOfferAcceptedAwaitingPayment(detailJob);
        const detailIsAwaitingVerification =
          isJobAdvanceAwaitingVerification(detailJob) || Boolean(submittedTxnByJob[detailJob.jobId]);
        const detailBids = bidsByJob[detailJob.jobId] || [];
        const detailHasPartnerRateValue =
          typeof detailJob.partnerRate === 'number' &&
          detailJob.partnerRate > 0 &&
          !detailIsOfferAcceptedAwaitingPayment &&
          !detailIsEscrowActive &&
          detailJob.status !== 'bid_accepted_awaiting_escrow' &&
          detailJob.status !== 'escrow_confirmed' &&
          detailJob.status !== 'in_progress' &&
          detailJob.status !== 'completed_awaiting_release' &&
          detailJob.status !== 'disputed' &&
          detailJob.status !== 'Confirmed' &&
          detailJob.status !== 'cancelled' &&
          detailJob.status !== 'released';
        const detailEffectiveBidsCount = Math.max(
          detailBids.length,
          detailJob.bidsCount || 0,
          chatUnreadByJob[detailJob.jobId]?.pendingOffersCount || 0,
          detailHasPartnerRateValue ? 1 : 0
        );
        const detailCategory = getJobCategoryDisplayName(
          detailJob.subCategoryId,
          detailJob.subCategoryTitle,
          isUr
        );
        const detailPostedAgo = formatTimeAgo(detailJob.createdAt, isUr);
        const detailAddress =
          escrowDetailsByJob[detailJob.jobId]?.fullAddress ||
          escrowDetailsByJob[detailJob.jobId]?.address ||
          detailJob.fullAddress ||
          detailJob.address ||
          '';
        const detailIsCancelled = detailJob.status === 'cancelled';
        const detailCanCancelJob =
          isOpenForBidsStatus(detailJob.status) &&
          !detailExpired &&
          detailBids.length === 0 &&
          (detailJob.bidsCount ?? 0) === 0;
        const detailCanDeleteJob =
          detailIsCancelled ||
          ((isOpenForBidsStatus(detailJob.status) || detailExpired) &&
            detailBids.length === 0 &&
            (detailJob.bidsCount ?? 0) === 0);
        const detailCanCancelOrDelete = detailCanCancelJob || detailCanDeleteJob;
        const detailPendingAction =
          pendingJobActionId?.jobId === detailJob.jobId ? pendingJobActionId.action : null;
        const detailHasPartnerRate = detailHasPartnerRateValue;
        const detailStatusText = formatJobDisplayStatusLabel(
          {
            status: detailJob.status,
            isExpired: detailExpired,
            isEscrowActive: detailIsEscrowActive,
            isOfferAcceptedAwaitingPayment: detailIsOfferAcceptedAwaitingPayment,
            isAwaitingVerification: detailIsAwaitingVerification,
            hasPartnerRateOffer: detailHasPartnerRate,
          },
          language
        );
        const detailPhotos: Array<{ url: string; caption: string }> = [
          ...(Array.isArray(detailJob.photos) ? detailJob.photos : []).map((url, idx, arr) => ({
            url,
            caption: isUr
              ? `Kaam Photo ${idx + 1} / ${arr.length}`
              : `Booking Photo ${idx + 1} of ${arr.length}`,
          })),
          ...(detailJob.beforeWorkPhotoUrl
            ? [{ url: detailJob.beforeWorkPhotoUrl, caption: isUr ? 'Kaam Se Pehle Photo' : 'Before Work Photo' }]
            : []),
          ...(detailJob.afterWorkPhotoUrl
            ? [{ url: detailJob.afterWorkPhotoUrl, caption: isUr ? 'Kaam Ke Baad Photo' : 'After Work Photo' }]
            : []),
        ];

        return (
          <div
            role="dialog"
            aria-modal="true"
            aria-label={isUr ? 'Booking Ki Tafseel' : 'Booking Details'}
            onClick={(e) => {
              if (e.target === e.currentTarget) {
                setSelectedDetailJobId(null);
              }
            }}
            className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6 overflow-y-auto"
          >
            <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl bg-[#0B0D13] border border-[#D4AF37]/45 shadow-2xl">
              {/* Sticky header */}
              <div className="sticky top-0 z-10 bg-[#0B0D13]/95 backdrop-blur border-b border-[#D4AF37]/20 px-5 py-4 flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
                    <span className="font-bold text-[#E5C76B] tabular-nums">
                      {detailJob.referenceCode}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span
                      className={`font-semibold ${
                        detailExpired
                          ? 'text-red-300'
                          : detailStatus === 'Completed' || detailIsEscrowActive
                          ? 'text-emerald-400'
                          : detailStatus === 'Cancelled'
                          ? 'text-slate-400'
                          : 'text-[#E5C76B]'
                      }`}
                    >
                      {detailStatusText}
                    </span>
                  </div>
                  <h2 className="mt-1 font-display text-xl sm:text-2xl font-bold text-white break-words">
                    {detailJob.issueTitle}
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedDetailJobId(null)}
                  aria-label={isUr ? 'Band karein' : 'Close details'}
                  className="w-10 h-10 rounded-full bg-[#131620] border border-[#D4AF37]/30 hover:border-[#D4AF37] text-slate-200 hover:text-white flex items-center justify-center shrink-0 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="p-5 space-y-5">
                {cancelError && (
                  <div
                    role="alert"
                    className="p-3 rounded-xl bg-red-950/75 border border-red-500/65 text-xs sm:text-sm text-red-100"
                  >
                    {cancelError}
                  </div>
                )}

                {actionInfoMsg && (
                  <div className="p-3 rounded-xl bg-emerald-950/55 border border-emerald-500/45 text-xs sm:text-sm text-emerald-200 font-medium">
                    {actionInfoMsg}
                  </div>
                )}

                {/* Core details grid */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-xl bg-[#131620] border border-[#D4AF37]/20 p-4 text-sm">
                  <div className="space-y-0.5">
                    <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-400 block">
                      {isUr ? 'Khidmat' : 'Service'}
                    </span>
                    <span className="text-white font-semibold inline-flex items-center gap-1.5">
                      <Wrench className="w-4 h-4 text-[#D4AF37] shrink-0" />
                      <span>
                        {getServiceParentCategoryTitle(detailJob.categoryId, language)} ({detailCategory})
                      </span>
                    </span>
                  </div>

                  <div className="space-y-0.5">
                    <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-400 block">
                      {isUr ? 'Tareekh aur Waqt' : 'Date & Time'}
                    </span>
                    <span className="text-white font-semibold inline-flex items-center gap-1.5 tabular-nums">
                      <Calendar className="w-4 h-4 text-[#D4AF37] shrink-0" />
                      <span>
                        {formatPreferredDateDisplay(detailJob.preferredDate, language)} ·{' '}
                        {formatPreferredTimeDisplay(detailJob.preferredTime, language)}
                      </span>
                    </span>
                    <span className="text-xs text-slate-400 block">{detailPostedAgo}</span>
                  </div>

                  <div className="space-y-0.5">
                    <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-400 block">
                      {isUr ? 'Ilaqa' : 'Area'}
                    </span>
                    <span className="text-white font-semibold inline-flex items-center gap-1.5">
                      <MapPin className="w-4 h-4 text-[#D4AF37] shrink-0" />
                      <span>{formatAreaOptionLabel(detailJob.lahoreArea, language)}</span>
                    </span>
                  </div>

                  <div className="space-y-0.5">
                    <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-400 block">
                      {isUr ? 'Pata' : 'Address'}
                    </span>
                    <span className="text-slate-100 font-medium break-words block">
                      {detailAddress || (isUr ? 'Darj nahi kiya gaya' : 'Not provided')}
                    </span>
                  </div>
                </div>

                {/* Payment Breakdown on Booking Details page after acceptance */}
                {(() => {
                  const detailEscrowSplit = getJobEscrowBreakdownAmounts(detailJob);
                  const isDetailAcceptedStage =
                    detailEscrowSplit.totalAmount > 0 &&
                    (detailIsEscrowActive || detailIsOfferAcceptedAwaitingPayment);
                  if (!isDetailAcceptedStage) return null;
                  const detailAdvanceState: 'pending' | 'submitted' | 'confirmed' =
                    detailIsEscrowActive
                      ? 'confirmed'
                      : detailIsAwaitingVerification
                      ? 'submitted'
                      : 'pending';
                  const detailBreakdownLabels = getEscrowBreakdownLabels(
                    language,
                    detailAdvanceState
                  );
                  return (
                    <div className="rounded-xl bg-[#131620] border border-[#D4AF37]/40 p-4 space-y-2.5 text-xs sm:text-sm tabular-nums">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold uppercase tracking-wide text-[#F4E4B0]">
                          {isUr ? 'Adaigi Ki Tafseel' : 'Payment Breakdown'}
                        </span>
                        <span className="text-[11px] font-extrabold text-amber-200">
                          {detailStatusText}
                        </span>
                      </div>
                      <div className="rounded-xl bg-[#06070A] border border-white/10 p-3 space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-slate-300 font-semibold">
                            {detailBreakdownLabels.totalRate}
                          </span>
                          <span className="text-white font-extrabold">
                            {formatPKR(detailEscrowSplit.totalAmount)}
                          </span>
                        </div>
                        <div className="flex items-start justify-between gap-2 pt-1.5 border-t border-white/10">
                          <span className="text-[#F4E4B0] font-bold">
                            {detailBreakdownLabels.advanceTitle}
                            <span className="block text-[11px] font-normal text-slate-400">
                              {detailBreakdownLabels.advanceSub}
                            </span>
                          </span>
                          <span className="text-[#F4E4B0] font-extrabold shrink-0">
                            {formatPKR(detailEscrowSplit.advance20Online)}
                          </span>
                        </div>
                        <div className="flex items-start justify-between gap-2 pt-1.5 border-t border-white/10">
                          <span className="text-emerald-300 font-bold">
                            {detailBreakdownLabels.afterWorkTitle}
                            <span className="block text-[11px] font-normal text-slate-400">
                              {detailBreakdownLabels.afterWorkSub}
                            </span>
                          </span>
                          <span className="text-emerald-400 font-extrabold shrink-0">
                            {formatPKR(detailEscrowSplit.remaining80AfterWork)}
                          </span>
                        </div>
                      </div>
                      {detailIsOfferAcceptedAwaitingPayment &&
                        (detailIsAwaitingVerification ? (
                          <div className="space-y-2.5">
                            <div
                              role="status"
                              className="w-full min-h-[44px] px-4 py-2 rounded-xl bg-amber-950/50 border border-amber-400/50 text-amber-200 text-xs sm:text-sm font-extrabold inline-flex items-center justify-center gap-2"
                            >
                              <Clock className="w-4 h-4 text-amber-300 shrink-0" />
                              <span>
                                {isUr ? 'Payment Tasdeeq Baqi Hai' : 'Payment Verification Pending'}
                              </span>
                            </div>
                            <PaymentVerificationActions
                              jobKey={detailJob.jobId}
                              referenceCode={detailJob.referenceCode}
                              txnId={detailJob.escrowTransactionId}
                              language={language}
                            />
                          </div>
                        ) : (
                          <div className="space-y-2.5">
                            {isJobPaymentRejected(detailJob) && !submittedTxnByJob[detailJob.jobId] && (
                              <div
                                role="alert"
                                className="rounded-xl bg-red-950/85 border-2 border-red-500/80 p-3 space-y-1 text-red-100"
                              >
                                <p className="text-xs font-extrabold text-white flex items-start gap-2">
                                  <AlertTriangle className="w-4 h-4 text-red-300 shrink-0 mt-0.5" />
                                  <span>
                                    {isUr ? REJECTED_PAYMENT_BANNER_UR : REJECTED_PAYMENT_BANNER_EN}
                                  </span>
                                </p>
                                {extractPaymentRejectionReason(detailJob) && (
                                  <p className="text-xs text-red-100 pl-6">
                                    <strong>{isUr ? 'Wajah:' : 'Reason:'}</strong>{' '}
                                    {extractPaymentRejectionReason(detailJob)}
                                  </p>
                                )}
                                {formatCountdown(detailJob.bidLockExpiresAt) && (
                                  <p className="text-[11px] font-bold text-red-200 pl-6">
                                    {isUr ? REJECTED_TIMER_WARNING_UR : REJECTED_TIMER_WARNING_EN}
                                  </p>
                                )}
                              </div>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedDetailJobId(null);
                                setPaymentModalJob(detailJob);
                              }}
                              className="w-full min-h-[46px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs sm:text-sm font-extrabold cursor-pointer transition-colors inline-flex items-center justify-center gap-2 shadow-md"
                            >
                              <ShieldCheck className="w-4 h-4 shrink-0" />
                              <span>
                                {getAdvancePayButtonLabel(
                                  language,
                                  formatPKR(detailEscrowSplit.advance20Online)
                                )}
                              </span>
                            </button>
                          </div>
                        ))}
                    </div>
                  );
                })()}

                {/* Description */}
                <div className="space-y-1.5">
                  <h3 className="text-xs font-bold uppercase tracking-wide text-[#F4E4B0]">
                    {isUr ? 'Tafseel / Masla' : 'Description'}
                  </h3>
                  <p className="rounded-xl bg-[#131620] border border-white/10 p-4 text-sm text-slate-200 leading-relaxed whitespace-pre-wrap break-words">
                    {detailJob.issueDescription || detailJob.issueTitle}
                  </p>
                </div>

                {/* Voice note if present */}
                {detailJob.voiceNoteUrl && (
                  <div className="rounded-xl bg-[#131620] border border-[#D4AF37]/35 p-3 flex flex-wrap items-center gap-2.5">
                    <Mic className="w-4 h-4 text-[#D4AF37] shrink-0" />
                    <span className="text-xs font-bold text-[#F4E4B0]">
                      {isUr ? 'Awaz Paigham' : 'Voice Note'}
                    </span>
                    <audio controls src={detailJob.voiceNoteUrl} className="flex-1 min-w-[180px] h-8" />
                  </div>
                )}

                {/* Photos */}
                <div className="space-y-2">
                  <h3 className="text-xs font-bold uppercase tracking-wide text-[#F4E4B0] tabular-nums">
                    {isUr
                      ? `Photos (${detailPhotos.length})`
                      : `Photos (${detailPhotos.length})`}
                  </h3>
                  {detailPhotos.length === 0 ? (
                    <p className="rounded-xl bg-[#131620] border border-white/10 p-4 text-xs text-slate-400">
                      {isUr
                        ? 'Is booking ke sath koi photo nahi lagayi gayi.'
                        : 'No photos were attached to this booking.'}
                    </p>
                  ) : (
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                      {detailPhotos.map((photo, idx) => (
                        <button
                          key={`${detailJob.jobId}-detail-photo-${idx}`}
                          type="button"
                          onClick={() =>
                            setLightbox({
                              url: photo.url,
                              caption: photo.caption,
                            })
                          }
                          className="group relative aspect-square rounded-xl overflow-hidden border border-[#D4AF37]/35 hover:border-[#D4AF37] bg-[#131620] cursor-pointer"
                          aria-label={isUr ? `${photo.caption} bara dekhein` : `Enlarge ${photo.caption}`}
                        >
                          <img
                            src={photo.url}
                            alt={photo.caption}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover transition-transform group-hover:scale-105"
                          />
                          <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 to-transparent px-2 py-1.5 text-[11px] font-semibold text-white text-left">
                            {isUr ? 'Bara dekhein' : 'Tap to enlarge'}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* In-App Chat & Offers + Post-Payment Call/WhatsApp inside Detail Modal */}
                {detailJob.status !== 'cancelled' && !detailExpired && (
                  <div className="space-y-2.5">
                    {((bidsByJob[detailJob.jobId] || []).length > 0 ||
                      (detailJob.bidsCount || 0) > 0 ||
                      Boolean(detailJob.partnerRate && detailJob.partnerRate > 0) ||
                      Boolean(detailJob.workerId || detailJob.acceptedPartnerUid) ||
                      (chatUnreadByJob[detailJob.jobId]?.pendingOffersCount || 0) > 0 ||
                      (chatUnreadByJob[detailJob.jobId]?.unreadCount || 0) > 0) && (
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedDetailJobId(null);
                          setChatJob(detailJob);
                        }}
                        className="w-full min-h-[52px] px-4 rounded-xl bg-[#D4AF37] hover:bg-[#E5C76B] text-[#09090B] text-sm font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer shadow-md"
                      >
                        <MessageCircle className="w-5 h-5" />
                        <span>
                          {isUr ? 'Chat aur Offers Kholein' : 'Open Chat & Offers'}
                        </span>
                        {(chatUnreadByJob[detailJob.jobId]?.pendingOffersCount || 0) > 0 && (
                          <span className="px-2 py-0.5 rounded-full bg-emerald-600 text-white text-[11px] font-extrabold tabular-nums">
                            {chatUnreadByJob[detailJob.jobId]?.pendingOffersCount}{' '}
                            {isUr ? 'Offers' : 'Offers'}
                          </span>
                        )}
                        {(chatUnreadByJob[detailJob.jobId]?.unreadCount || 0) > 0 && (
                          <span className="px-2 py-0.5 rounded-full bg-red-600 text-white text-[11px] font-extrabold tabular-nums">
                            {chatUnreadByJob[detailJob.jobId]?.unreadCount}{' '}
                            {isUr ? 'Naya' : 'New'}
                          </span>
                        )}
                      </button>
                    )}

                    {detailIsEscrowActive &&
                      (detailJob.workerPhone || detailJob.acceptedPartnerPhone) && (() => {
                        const phone = detailJob.workerPhone || detailJob.acceptedPartnerPhone || '';
                        const name = detailJob.workerName || detailJob.acceptedPartnerName || 'Worker';
                        return (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            <a
                              href={`tel:${phone}`}
                              className="w-full min-h-[44px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                            >
                              <Phone className="w-4 h-4" />
                              <span>{isUr ? `${name} Ko Call Karein` : `Call ${name}`}</span>
                            </a>
                            <a
                              href={`https://wa.me/${phone
                                .replace(/\D/g, '')
                                .replace(/^0/, '92')}?text=${encodeURIComponent(
                                `Salam ${name}, regarding LahoreTask booking ${detailJob.referenceCode}.`
                              )}`}
                              target="_blank"
                              rel="noreferrer"
                              className="w-full min-h-[44px] px-4 rounded-xl bg-[#25D366] hover:bg-[#20ba5a] text-black text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                            >
                              <MessageCircle className="w-4 h-4" />
                              <span>{isUr ? `${name} WhatsApp` : `WhatsApp ${name}`}</span>
                            </a>
                          </div>
                        );
                      })()}
                  </div>
                )}

                {/* Bids / Direct Partner Rate */}
                {(() => {
                  const isDetailFixedOfferJob = detailJob.categoryId === 'carwash';
                  return (
                <div className="space-y-2.5">
                  <h3 className="text-xs font-bold uppercase tracking-wide text-[#F4E4B0] tabular-nums">
                    {isDetailFixedOfferJob
                      ? `Verified Partner Offers (${detailEffectiveBidsCount})`
                      : isUr
                      ? `Rates / Bids (${detailEffectiveBidsCount})`
                      : `Bids (${detailEffectiveBidsCount})`}
                  </h3>
                  {jobActionErrors[detailJob.jobId] && (
                    <div
                      role="alert"
                      className="p-2.5 rounded-xl bg-red-950/80 border border-red-500/70 text-xs font-semibold text-red-100"
                    >
                      {jobActionErrors[detailJob.jobId]}
                    </div>
                  )}

                  {detailHasPartnerRate && (() => {
                    const detailDirectAdv = computeHandymanEscrowAdvance(detailJob.partnerRate || 0);
                    return (
                    <div className="rounded-xl bg-[#131620] border border-[#D4AF37]/55 p-4 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div>
                          <p className="text-base font-extrabold text-[#F4E4B0] tabular-nums">
                            Partner Rate: Rs. {detailJob.partnerRate}
                          </p>
                          {detailJob.partnerName && (
                            <p className="text-xs text-slate-300 mt-0.5">
                              Partner: {detailJob.partnerName}
                            </p>
                          )}
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={actionBusyId === `${detailJob.jobId}-accept-rate`}
                            onClick={() =>
                              void runHandymanAction(
                                `${detailJob.jobId}-accept-rate`,
                                async () => {
                                  const updated = await customerAcceptPartnerRate(detailJob);
                                  setLocalHandymanJobs((prev) =>
                                    prev.map((item) =>
                                      item.jobId === updated.jobId ? updated : item
                                    )
                                  );
                                  onHandymanJobUpdated?.(updated);
                                  setSelectedDetailJobId(null);
                                  setPaymentModalJob(updated);
                                },
                                isUr
                                  ? 'Aap ne offer accept kar liya hai! Booking pakki karne ke liye 20% advance payment jama karein.'
                                  : 'Offer accepted! Please submit your 20% advance payment to confirm your booking.',
                                detailJob.jobId
                              )
                            }
                            className="min-h-[40px] px-4 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                          >
                            {actionBusyId === `${detailJob.jobId}-accept-rate` && (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            )}
                            <span>{isUr ? 'Qubool Karein' : 'Accept'}</span>
                          </button>
                          <button
                            type="button"
                            disabled={actionBusyId === `${detailJob.jobId}-reject-rate`}
                            onClick={() =>
                              void runHandymanAction(
                                `${detailJob.jobId}-reject-rate`,
                                async () => {
                                  const updated = await customerRejectPartnerRate(detailJob.jobId);
                                  setLocalHandymanJobs((prev) =>
                                    prev.map((item) =>
                                      item.jobId === updated.jobId ? updated : item
                                    )
                                  );
                                  onHandymanJobUpdated?.(updated);
                                },
                                isUr
                                  ? 'Rate mustarad kar diya gaya. Booking wapas intezar par chali gayi.'
                                  : 'Partner rate rejected. Booking returned to Pending.'
                              )
                            }
                            className="min-h-[40px] px-4 py-1.5 rounded-xl bg-red-600/20 border border-red-500/50 hover:bg-red-600/35 text-red-200 text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                          >
                            {actionBusyId === `${detailJob.jobId}-reject-rate` && (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            )}
                            <span>{isUr ? 'Mustarad' : 'Reject'}</span>
                          </button>
                        </div>
                      </div>
                      <div className="rounded-lg bg-[#06070A] border border-white/10 p-2.5 space-y-1.5 text-xs tabular-nums">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-slate-300 font-semibold">
                            {breakdownLabels.totalRate}
                          </span>
                          <span className="text-white font-extrabold">{formatPKR(detailDirectAdv.totalAmount)}</span>
                        </div>
                        <div className="flex items-start justify-between gap-2 pt-1 border-t border-white/10">
                          <span className="text-[#F4E4B0] font-bold">
                            {breakdownLabels.advanceTitle}
                            <span className="block text-[10px] font-normal text-slate-400">
                              {breakdownLabels.advanceSub}
                            </span>
                          </span>
                          <span className="text-[#F4E4B0] font-extrabold shrink-0">
                            {formatPKR(detailDirectAdv.advance20Online)}
                          </span>
                        </div>
                        <div className="flex items-start justify-between gap-2 pt-1 border-t border-white/10">
                          <span className="text-emerald-300 font-bold">
                            {breakdownLabels.afterWorkTitle}
                            <span className="block text-[10px] font-normal text-slate-400">
                              {breakdownLabels.afterWorkSub}
                            </span>
                          </span>
                          <span className="text-emerald-400 font-extrabold shrink-0">
                            {formatPKR(detailDirectAdv.remaining80AfterWork)}
                          </span>
                        </div>
                      </div>
                    </div>
                    );
                  })()}

                  {detailBids.length === 0 ? (
                    detailEffectiveBidsCount > 0 ? (
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedDetailJobId(null);
                          setChatJob(detailJob);
                        }}
                        className="w-full min-h-[44px] px-4 py-2 rounded-xl bg-[#131620] border border-[#D4AF37]/50 hover:border-[#D4AF37] text-xs font-bold text-[#F4E4B0] flex items-center justify-between gap-2 cursor-pointer"
                      >
                        <span>
                          {isUr
                            ? `${detailEffectiveBidsCount} Partner Offer aayi hai — Chat aur Offers mein dekhein`
                            : `${detailEffectiveBidsCount} Partner Offer(s) received — Open Chat & Offers to review`}
                        </span>
                        <MessageCircle className="w-4 h-4 text-[#D4AF37] shrink-0" />
                      </button>
                    ) : !detailHasPartnerRate ? (
                      <p className="rounded-xl bg-[#131620] border border-white/10 p-4 text-xs text-slate-400">
                        {isDetailFixedOfferJob
                          ? isUr
                            ? 'Partner offers ka intezar...'
                            : 'Waiting for partner offers...'
                          : isUr
                          ? `${formatAreaOptionLabel(detailJob.lahoreArea, language)} ke CNIC tasdeeq shuda partners ki bid ka intezar hai...`
                          : `No bids received yet for ${formatAreaOptionLabel(detailJob.lahoreArea, language)}.`}
                      </p>
                    ) : null
                  ) : (
                    <div className="space-y-2.5">
                      {detailBids.map((bid) => {
                        const detailBidAdv = computeHandymanEscrowAdvance(bid.bidAmount || 0);
                        return (
                        <div
                          key={bid.bidId}
                          className="rounded-xl bg-[#131620] border border-white/10 p-3.5 space-y-2.5"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-3">
                            <div className="space-y-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="text-sm font-bold text-white">
                                  {bid.partnerDisplayName}
                                </span>
                                {bid.partnerVerified && <VerifiedBadge language={language} />}
                                <span className="text-xs text-amber-300 font-semibold tabular-nums">
                                  ★ {bid.partnerRating.toFixed(1)} ({bid.partnerReviewsCount})
                                </span>
                              </div>
                              <p className="text-xs text-slate-300">
                                {isUr ? 'Visit waqt' : 'Visit'}: {bid.visitTime}
                                {bid.note ? ` · "${bid.note}"` : ''}
                              </p>
                            </div>
                            <div className="flex items-center gap-3">
                              <span className="text-base font-extrabold text-[#F4E4B0] tabular-nums">
                                {formatPKR(bid.bidAmount)}
                              </span>
                              {(detailJob.status === 'open_for_bids' ||
                                detailJob.status === 'Pending') && (
                                <button
                                  type="button"
                                  disabled={actionBusyId === bid.bidId}
                                  onClick={() =>
                                    void runHandymanAction(
                                      bid.bidId,
                                      async () => {
                                        await customerAcceptBid(detailJob, bid);
                                        const split = computeServiceCommissionSplit(bid.bidAmount);
                                        const adv = computeHandymanEscrowAdvance(bid.bidAmount);
                                        const acceptedJob: ServiceJobRequest = {
                                          ...detailJob,
                                          status: SERVICE_JOB_STATUS.BID_ACCEPTED_AWAITING_ESCROW,
                                          escrowStatus: 'not_funded',
                                          agreedAmount: bid.bidAmount,
                                          baseBidAmount: bid.bidAmount,
                                          partnerRate: bid.bidAmount,
                                          workerId: bid.partnerUid,
                                          workerName: bid.partnerDisplayName,
                                          acceptedPartnerUid: bid.partnerUid,
                                          acceptedPartnerName: bid.partnerDisplayName,
                                          partnerId: bid.partnerUid,
                                          partnerName: bid.partnerDisplayName,
                                          escrowAdvancePercent: 20,
                                          escrowAdvanceAmount: adv.advance20Online,
                                          remainingAfterWorkAmount: adv.remaining80AfterWork,
                                          platformFeeRate: 0.2,
                                          platformFeeAmount: split.platformFee,
                                          partnerPayoutAmount: split.partnerPayout,
                                        };
                                        setLocalHandymanJobs((prev) =>
                                          prev.map((item) =>
                                            item.jobId === detailJob.jobId ? acceptedJob : item
                                          )
                                        );
                                        onHandymanJobUpdated?.(acceptedJob);
                                        setSelectedDetailJobId(null);
                                        setPaymentModalJob(acceptedJob);
                                      },
                                      isUr
                                        ? 'Aap ne offer accept kar liya hai! Ab 20% advance payment submit karein.'
                                        : 'Offer accepted! Please submit your 20% advance payment.',
                                      detailJob.jobId
                                    )
                                  }
                                  className="min-h-[38px] px-4 py-1.5 rounded-xl bg-[#D4AF37] hover:bg-[#E5C76B] text-[#09090B] text-xs font-extrabold cursor-pointer disabled:opacity-60"
                                >
                                  {actionBusyId === bid.bidId
                                    ? isUr
                                      ? 'Confirm ho raha hai...'
                                      : 'Accepting...'
                                    : isDetailFixedOfferJob
                                    ? isUr
                                      ? 'Offer Qubool Karein'
                                      : 'Accept Offer'
                                    : isUr
                                    ? 'Bid Qubool Karein'
                                    : 'Accept Bid'}
                                </button>
                              )}
                            </div>
                          </div>
                          {bid.status !== 'accepted' && (
                            <div className="rounded-lg bg-[#06070A] border border-white/10 p-2.5 space-y-1.5 text-xs tabular-nums">
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-slate-300 font-semibold">
                                  {breakdownLabels.totalRate}
                                </span>
                                <span className="text-white font-extrabold">{formatPKR(detailBidAdv.totalAmount)}</span>
                              </div>
                              <div className="flex items-start justify-between gap-2 pt-1 border-t border-white/10">
                                <span className="text-[#F4E4B0] font-bold">
                                  {breakdownLabels.advanceTitle}
                                  <span className="block text-[10px] font-normal text-slate-400">
                                    {breakdownLabels.advanceSub}
                                  </span>
                                </span>
                                <span className="text-[#F4E4B0] font-extrabold shrink-0">
                                  {formatPKR(detailBidAdv.advance20Online)}
                                </span>
                              </div>
                              <div className="flex items-start justify-between gap-2 pt-1 border-t border-white/10">
                                <span className="text-emerald-300 font-bold">
                                  {breakdownLabels.afterWorkTitle}
                                  <span className="block text-[10px] font-normal text-slate-400">
                                    {breakdownLabels.afterWorkSub}
                                  </span>
                                </span>
                                <span className="text-emerald-400 font-extrabold shrink-0">
                                  {formatPKR(detailBidAdv.remaining80AfterWork)}
                                </span>
                              </div>
                            </div>
                          )}
                        </div>
                        );
                      })}
                    </div>
                  )}
                </div>
                  );
                })()}

                {/* Footer Actions */}
                <div className="pt-4 border-t border-[#D4AF37]/20 flex flex-wrap items-center justify-between gap-3">
                  {detailCanCancelOrDelete ? (
                    detailPendingAction && (detailPendingAction === 'delete' || detailCanCancelJob) ? (
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={busyJobId === detailJob.jobId}
                          onClick={() =>
                            void handleConfirmHandymanJobAction(
                              detailJob.jobId,
                              detailPendingAction
                            )
                          }
                          className="min-h-[42px] px-4 py-2 rounded-xl bg-red-700 hover:bg-red-600 text-white text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                        >
                          {busyJobId === detailJob.jobId && (
                            <Loader2 className="w-4 h-4 animate-spin" />
                          )}
                          <span>
                            {detailPendingAction === 'delete'
                              ? isUr
                                ? 'Haan Delete'
                                : 'Confirm Delete'
                              : isUr
                              ? 'Haan Cancel'
                              : 'Confirm Cancel'}
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setPendingJobActionId(null)}
                          className="min-h-[42px] px-4 py-2 rounded-xl border border-[#D4AF37]/30 text-slate-200 text-xs sm:text-sm font-semibold cursor-pointer"
                        >
                          {isUr ? 'Rehne Do' : 'Keep'}
                        </button>
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-center gap-2">
                        {detailCanCancelJob && (
                          <button
                            type="button"
                            onClick={() =>
                              setPendingJobActionId({
                                jobId: detailJob.jobId,
                                action: 'cancel',
                              })
                            }
                            className="min-h-[42px] px-4 py-2 rounded-xl border border-amber-400/45 text-amber-200 hover:bg-amber-950/50 text-xs sm:text-sm font-semibold cursor-pointer transition-colors"
                          >
                            {isUr ? 'Mansookh' : 'Cancel'}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            setPendingJobActionId({
                              jobId: detailJob.jobId,
                              action: 'delete',
                            })
                          }
                          className="min-h-[42px] px-4 py-2 rounded-xl border border-red-500/55 text-red-200 hover:bg-red-950/55 text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                        >
                          <Trash2 className="w-4 h-4" />
                          <span>{isUr ? 'Delete Karein' : 'Delete'}</span>
                        </button>
                      </div>
                    )
                  ) : (
                    <span className="text-xs text-slate-400">
                      {detailExpired
                        ? isUr
                          ? 'Is booking ka waqt guzar chuka hai.'
                          : 'This booking has expired.'
                        : detailJob.categoryId === 'carwash'
                        ? isUr
                          ? 'Offer aane ya booking confirm hone ke baad cancel/delete band ho jata hai.'
                          : 'Cancel/Delete is available while waiting for offers.'
                        : isUr
                        ? 'Bid aane ya booking confirm hone ke baad cancel/delete band ho jata hai.'
                        : 'Cancel/Delete is available while waiting for bids.'}
                    </span>
                  )}

                  <button
                    type="button"
                    onClick={() => setSelectedDetailJobId(null)}
                    className="min-h-[42px] px-5 py-2 rounded-xl bg-[#131620] border border-[#D4AF37]/40 hover:border-[#D4AF37] text-[#F4E4B0] text-xs sm:text-sm font-bold cursor-pointer transition-colors ml-auto"
                  >
                    {isUr ? 'Band Karein' : 'Close'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {chatJob && currentUser && (
        <MaskedJobChatModal
          isOpen={Boolean(chatJob)}
          job={handymanJobs.find((j) => j.jobId === chatJob.jobId) || chatJob}
          currentUserUid={currentUser.id}
          currentUserRole="customer"
          currentUserDisplayName={currentUser.fullName}
          language={language}
          onClose={() => setChatJob(null)}
          onMessagesRead={(readJobId) => {
            setChatUnreadByJob((prev) => {
              const existing = prev[readJobId];
              if (!existing || existing.unreadCount === 0) return prev;
              return {
                ...prev,
                [readJobId]: { ...existing, unreadCount: 0 },
              };
            });
          }}
          onJobUpdated={(updatedJob) => {
            setChatJob(updatedJob);
            setLocalHandymanJobs((prev) =>
              prev.map((item) => (item.jobId === updatedJob.jobId ? updatedJob : item))
            );
            onHandymanJobUpdated?.(updatedJob);
          }}
          onOpenPayment={(updatedJob) => {
            setLocalHandymanJobs((prev) =>
              prev.map((item) => (item.jobId === updatedJob.jobId ? updatedJob : item))
            );
            onHandymanJobUpdated?.(updatedJob);
            setChatJob(null);
            setSelectedDetailJobId(null);
            setPaymentModalJob(updatedJob);
          }}
        />
      )}

      <JobEscrowPaymentModal
        isOpen={Boolean(paymentModalJob)}
        job={
          paymentModalJob
            ? handymanJobs.find((j) => j.jobId === paymentModalJob.jobId) || paymentModalJob
            : null
        }
        language={language}
        onClose={() => setPaymentModalJob(null)}
        onPaymentSubmitted={(updatedJob) => {
          setSubmittedTxnByJob((prev) => ({ ...prev, [updatedJob.jobId]: true }));
          setLocalHandymanJobs((prev) =>
            prev.map((item) => (item.jobId === updatedJob.jobId ? updatedJob : item))
          );
          onHandymanJobUpdated?.(updatedJob);
          setActionInfoMsg(
            isUr
              ? 'Payment tasdeeq baqi hai! Admin tasdeeq ke baad booking confirm hogi.'
              : 'Payment Verification Pending! Booking will confirm after Admin verifies your TXN ID.'
          );
        }}
      />

      <JobReleaseSuccessModal
        job={
          releaseSuccessJob
            ? handymanJobs.find((j) => j.jobId === releaseSuccessJob.jobId) || releaseSuccessJob
            : null
        }
        language={language}
        onClose={() => {
          const closingJob = releaseSuccessJob
            ? releasedJobsMap[releaseSuccessJob.jobId] ||
              handymanJobs.find((j) => j.jobId === releaseSuccessJob.jobId) ||
              releaseSuccessJob
            : null;
          if (closingJob && (closingJob.status === 'released' || closingJob.escrowStatus === 'released' || releasedJobsMap[closingJob.jobId])) {
            const releasedState: ServiceJobRequest = {
              ...closingJob,
              status: 'released',
              escrowStatus: 'released',
            };
            setReleasedJobsMap((prev) => ({
              ...prev,
              [releasedState.jobId]: releasedState,
            }));
            setLocalHandymanJobs((prev) =>
              prev.map((item) => (item.jobId === releasedState.jobId ? releasedState : item))
            );
            onHandymanJobUpdated?.(releasedState);
          }
          setReleaseSuccessJob(null);
        }}
        onRated={(jobId, rating, review, submittedAt) => {
          const current =
            releasedJobsMap[jobId] ||
            handymanJobs.find((j) => j.jobId === jobId) ||
            releaseSuccessJob;
          if (current) {
            const ratedJob: ServiceJobRequest = {
              ...current,
              status: 'released',
              escrowStatus: 'released',
              customerRating: rating,
              customerReview: review,
              feedbackSubmittedAt: submittedAt,
            };
            setReleasedJobsMap((prev) => ({
              ...prev,
              [jobId]: ratedJob,
            }));
            setLocalHandymanJobs((prev) =>
              prev.map((item) => (item.jobId === jobId ? ratedJob : item))
            );
            onHandymanJobUpdated?.(ratedJob);
          }
          const successMsg = isUr
            ? 'Shukriya! Aap ki rating jama ho gayi.'
            : 'Thank you! Your rating has been submitted.';
          setActionInfoMsg(successMsg);
        }}
      />

      <PhotoLightboxModal
        imageUrl={lightbox?.url || null}
        caption={lightbox?.caption}
        onClose={() => setLightbox(null)}
      />

      {ratingToast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-24 md:bottom-6 left-1/2 -translate-x-1/2 z-50 px-5 py-3 rounded-2xl bg-[#0B0D13] border border-emerald-400/60 ring-1 ring-[#D4AF37]/45 shadow-[0_14px_40px_rgba(0,0,0,0.65),0_0_20px_rgba(212,175,55,0.18)] flex items-center gap-2.5 text-sm font-bold text-[#F4E4B0] max-w-[92vw]"
        >
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{ratingToast}</span>
        </div>
      )}
    </div>
  );
};
