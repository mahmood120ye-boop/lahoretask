import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Calendar,
  CheckCircle2,
  Clock,
  CreditCard,
  KeyRound,
  Loader2,
  Lock,
  MapPin,
  MessageCircle,
  MessageSquare,
  Mic,
  RotateCcw,
  ShieldCheck,
  Star,
  Trash2,
  Truck,
  UserCheck,
  Wrench,
  XCircle,
} from 'lucide-react';
import {
  formatAreaOptionLabel,
  formatPKR,
  SERVICE_CATEGORIES,
} from '../data/services';
import { extractFirestoreErrorMessage } from '../firebase';
import {
  customerAcceptBid,
  customerAcceptPartnerRate,
  customerApproveRevisedQuote,
  customerCancelOpenJob,
  customerConfirmAndReleaseEscrow,
  customerDeleteOpenJob,
  customerRateCompletedJob,
  customerRejectPartnerRate,
  customerRejectRevisedQuote,
  customerSubmitEscrowPayment,
  fetchEscrowDetails,
  fetchJobOtpSecrets,
  raiseJobDispute,
  subscribeBidsForJob,
  subscribeCustomerServiceJobs,
  subscribeRevisedQuotes,
} from '../services/jobsService';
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
  ServiceJobBid,
  ServiceJobEscrowDetails,
  ServiceJobOtpSecrets,
  ServiceJobRequest,
  ServiceJobRevisedQuote,
} from '../types/jobs';
import {
  computeHandymanEscrowAdvance,
  formatTimeAgo,
  getJobCategoryDisplayName,
  isJobTimeExpired,
} from '../utils/handymanAutoDetect';
import { getStoredLanguage } from '../utils/i18n';
import { MaskedJobChatModal } from './jobs/MaskedJobChatModal';
import { ManualEscrowPaymentSection } from './ManualEscrowPaymentSection';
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
}

type FilterTab = 'All' | BookingStatus;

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
}) => {
  const isUr = language === 'ur';
  const ratingLabels = isUr ? RATING_LABELS_UR : RATING_LABELS_EN;
  const usesLiftedJobs = liftedHandymanJobs !== undefined;

  const [filter, setFilter] = useState<FilterTab>('All');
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
  const [escrowDetailsByJob, setEscrowDetailsByJob] = useState<
    Record<string, ServiceJobEscrowDetails>
  >({});
  const [chatJob, setChatJob] = useState<ServiceJobRequest | null>(null);
  const [lightbox, setLightbox] = useState<{ url: string; caption?: string } | null>(null);
  const [actionBusyId, setActionBusyId] = useState<string | null>(null);
  const [actionInfoMsg, setActionInfoMsg] = useState('');
  const [, setCountdownTick] = useState(0);
  const [payMethodByJob, setPayMethodByJob] = useState<Record<string, 'JazzCash' | 'EasyPaisa'>>({});
  const [tidByJob, setTidByJob] = useState<Record<string, string>>({});
  const [senderMobileByJob, setSenderMobileByJob] = useState<Record<string, string>>({});
  const [txnErrorByJob, setTxnErrorByJob] = useState<Record<string, string>>({});
  const [quoteTidById, setQuoteTidById] = useState<Record<string, string>>({});
  const [disputeByJob, setDisputeByJob] = useState<Record<string, string>>({});
  const [showDisputeJobId, setShowDisputeJobId] = useState<string | null>(null);
  const [jobRatingByJob, setJobRatingByJob] = useState<Record<string, number>>({});
  const [jobReviewByJob, setJobReviewByJob] = useState<Record<string, string>>({});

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
          `Firestore error loading Handyman bookings: ${extractFirestoreErrorMessage(err)}`
        );
        setLocalHandymanJobsLoading(false);
      },
      currentUser.phone
    );
    return () => unsub();
  }, [currentUser?.id, currentUser?.phone, usesLiftedJobs]);

  const handymanJobs = usesLiftedJobs ? liftedHandymanJobs : localHandymanJobs;
  const handymanJobsLoading = usesLiftedJobs
    ? Boolean(liftedHandymanJobsLoading)
    : localHandymanJobsLoading;
  const handymanJobsError = usesLiftedJobs
    ? liftedHandymanJobsError || ''
    : localHandymanJobsError;

  useEffect(() => {
    const unsubs: (() => void)[] = [];
    handymanJobs.forEach((job) => {
      unsubs.push(
        subscribeBidsForJob(job.jobId, (bids) => {
          setBidsByJob((prev) => ({ ...prev, [job.jobId]: bids }));
        })
      );
      unsubs.push(
        subscribeRevisedQuotes(job.jobId, (quotes) => {
          setQuotesByJob((prev) => ({ ...prev, [job.jobId]: quotes }));
        })
      );
      if (
        (job.escrowStatus === 'held_in_escrow' || job.status === 'in_progress') &&
        !otpsByJob[job.jobId]
      ) {
        void fetchJobOtpSecrets(job.jobId).then((secrets) => {
          if (secrets) {
            setOtpsByJob((prev) => ({ ...prev, [job.jobId]: secrets }));
          }
        });
      }
      if (!escrowDetailsByJob[job.jobId]) {
        void fetchEscrowDetails(job.jobId).then((details) => {
          if (details) {
            setEscrowDetailsByJob((prev) => ({ ...prev, [job.jobId]: details }));
          }
        });
      }
    });
    return () => unsubs.forEach((u) => u());
  }, [handymanJobs, otpsByJob, escrowDetailsByJob]);

  const hasActiveCountdown = handymanJobs.some(
    (j) =>
      j.status === 'bid_accepted_awaiting_escrow' || j.status === 'completed_awaiting_release'
  );
  useEffect(() => {
    if (!hasActiveCountdown) return;
    const timer = window.setInterval(() => setCountdownTick((n) => n + 1), 1000);
    return () => window.clearInterval(timer);
  }, [hasActiveCountdown]);

  const runHandymanAction = async (id: string, fn: () => Promise<void>, successText: string) => {
    setCancelError('');
    setActionInfoMsg('');
    setActionBusyId(id);
    try {
      await fn();
      setActionInfoMsg(successText);
    } catch (err) {
      setCancelError(`Firestore error: ${extractFirestoreErrorMessage(err)}`);
    } finally {
      setActionBusyId(null);
    }
  };

  const mapJobStatusToBookingStatus = (job: ServiceJobRequest): BookingStatus | 'Expired' => {
    if (job.status === 'released') return 'Completed';
    if (job.status === 'cancelled') return 'Cancelled';
    if (isJobTimeExpired(job)) return 'Expired';
    return 'Upcoming';
  };

  const counts = {
    All: bookings.length + handymanJobs.length,
    Upcoming:
      bookings.filter((b) => b.status === 'Upcoming').length +
      handymanJobs.filter((j) => mapJobStatusToBookingStatus(j) === 'Upcoming').length,
    Completed:
      bookings.filter((b) => b.status === 'Completed').length +
      handymanJobs.filter((j) => mapJobStatusToBookingStatus(j) === 'Completed').length,
    Cancelled:
      bookings.filter((b) => b.status === 'Cancelled').length +
      handymanJobs.filter((j) => {
        const s = mapJobStatusToBookingStatus(j);
        return s === 'Cancelled' || s === 'Expired';
      }).length,
  };

  const filtered =
    filter === 'All' ? bookings : bookings.filter((b) => b.status === filter);
  const filteredHandymanJobs =
    filter === 'All'
      ? handymanJobs
      : handymanJobs.filter((j) => {
          const s = mapJobStatusToBookingStatus(j);
          if (filter === 'Cancelled') return s === 'Cancelled' || s === 'Expired';
          return s === filter;
        });
  const totalVisibleCount = filtered.length + filteredHandymanJobs.length;
  const combinedLoading = (isLoading || handymanJobsLoading) && totalVisibleCount === 0 && !handymanJobsError;

  const handleConfirmHandymanJobAction = async (jobId: string, action: 'cancel' | 'delete') => {
    setCancelError('');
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
        await onDeleteHandymanJob(jobId);
      } else {
        const res = await customerDeleteOpenJob(jobId);
        if (res === 'deleted') {
          setLocalHandymanJobs((prev) => prev.filter((j) => j.jobId !== jobId));
        } else {
          setLocalHandymanJobs((prev) =>
            prev.map((j) => (j.jobId === jobId ? { ...j, status: 'cancelled' } : j))
          );
        }
      }
    } catch (err: unknown) {
      setCancelError(
        `Firestore error: ${extractFirestoreErrorMessage(err)}`
      );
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
    if (!isUr) return tab;
    if (tab === 'All') return 'Sab';
    return formatStatusLabel(tab, language);
  };

  const getEmptyHeading = () => {
    if (!isUr) {
      return `No ${filter === 'All' ? '' : filter.toLowerCase() + ' '}bookings yet`;
    }
    if (filter === 'Upcoming') return 'Abhi koi aanay wali booking nahi';
    if (filter === 'Completed') return 'Abhi koi mukammal booking nahi';
    if (filter === 'Cancelled') return 'Abhi koi mansookh booking nahi';
    return 'Abhi koi booking nahi';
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

      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-6">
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
          className="inline-flex items-center gap-1 p-1 bg-[#131620] border border-[#D4AF37]/20 rounded-xl overflow-x-auto"
          role="tablist"
          aria-label={isUr ? 'Status ke mutabiq bookings chunein' : 'Filter bookings by status'}
        >
          {(['All', 'Upcoming', 'Completed', 'Cancelled'] as FilterTab[]).map((tab) => {
            const active = filter === tab;
            return (
              <button
                key={tab}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setFilter(tab)}
                className={`min-h-[42px] px-3.5 py-2 rounded-lg text-sm font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors tabular-nums ${
                  active
                    ? 'bg-[#D4AF37] text-[#06070A] shadow-sm'
                    : 'text-slate-300 hover:text-[#E5C76B]'
                }`}
              >
                {getTabLabel(tab)} ({counts[tab]})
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
          {filteredHandymanJobs.map((job) => {
            const jobStatus = mapJobStatusToBookingStatus(job);
            const isExpired = jobStatus === 'Expired';
            const bids = bidsByJob[job.jobId] || [];
            const quotes = quotesByJob[job.jobId] || [];
            const otps = otpsByJob[job.jobId];
            const isEscrowActive =
              job.escrowStatus === 'held_in_escrow' ||
              job.escrowStatus === 'released' ||
              job.escrowStatus === 'disputed';
            const bidLockCountdown = formatCountdown(job.bidLockExpiresAt);
            const autoReleaseCountdown = formatCountdown(job.autoReleaseAt);
            const chosenPayMethod = payMethodByJob[job.jobId] || 'JazzCash';
            const canCancelOrDelete =
              isOpenForBidsStatus(job.status) &&
              bids.length === 0 &&
              (job.bidsCount ?? 0) === 0;
            const categoryLabel = getJobCategoryDisplayName(
              job.subCategoryId,
              job.subCategoryTitle,
              isUr
            );
            const postedAgo = formatTimeAgo(job.createdAt, isUr);
            const escrowSplit = computeHandymanEscrowAdvance(
              job.agreedAmount || job.partnerRate || job.baseBidAmount || 0
            );
            const hasPartnerRateOffer =
              typeof job.partnerRate === 'number' &&
              job.partnerRate > 0 &&
              job.status !== 'bid_accepted_awaiting_escrow' &&
              job.status !== 'escrow_confirmed' &&
              job.status !== 'in_progress' &&
              job.status !== 'completed_awaiting_release' &&
              job.status !== 'disputed' &&
              job.status !== 'Confirmed' &&
              job.status !== 'cancelled' &&
              job.status !== 'released';
            const statusText = isExpired
              ? 'Expired / Time Passed'
              : job.status === 'Confirmed'
              ? 'Confirmed'
              : job.status === 'Rate Sent' || hasPartnerRateOffer
              ? 'Rate Sent'
              : isOpenForBidsStatus(job.status)
              ? 'Pending'
              : job.status === 'bid_accepted_awaiting_escrow'
              ? job.escrowStatus === 'awaiting_verification'
                ? isUr
                  ? 'Payment Verify Ho Rahi Hai'
                  : 'Payment Submitted — Pending Verification'
                : isUr
                ? '20% Escrow Payment Baqi'
                : 'Awaiting 20% Escrow Payment'
              : job.status === 'escrow_confirmed'
              ? isUr
                ? '20% Escrow Mehfooz'
                : '20% Escrow Confirmed'
              : job.status === 'in_progress'
              ? isUr
                ? 'Kaam Jaari Hai'
                : 'In Progress'
              : job.status === 'completed_awaiting_release'
              ? isUr
                ? 'Approval Ka Intezar'
                : 'Awaiting Completion Approval'
              : job.status === 'released'
              ? isUr
                ? 'Mukammal'
                : 'Completed'
              : job.status === 'disputed'
              ? isUr
                ? 'Review Mein Hai'
                : 'Under Review'
              : isUr
              ? 'Mansookh'
              : 'Cancelled';

            const pendingActionForJob =
              pendingJobActionId?.jobId === job.jobId ? pendingJobActionId.action : null;

            return (
              <article
                key={job.jobId}
                className={`bg-[#0B0D13] rounded-2xl border p-5 sm:p-6 space-y-4 transition-colors ${
                  isExpired
                    ? 'border-red-500/45 hover:border-red-400/70'
                    : 'border-[#D4AF37]/35 hover:border-[#D4AF37]/60'
                }`}
              >
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                  <div className="flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-sm text-slate-400">
                      <span className="font-semibold text-[#E5C76B] tabular-nums">
                        {job.referenceCode}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {isUr ? 'Handyman Aur Ghar Ke Kaam' : 'Handyman & Home Services'} ({categoryLabel})
                      </span>
                      <span aria-hidden="true">·</span>
                      <span
                        className={`inline-flex items-center gap-1 font-semibold ${
                          isExpired
                            ? 'text-red-300'
                            : jobStatus === 'Completed' || job.status === 'Confirmed'
                            ? 'text-emerald-400'
                            : jobStatus === 'Cancelled'
                            ? 'text-slate-400'
                            : 'text-[#E5C76B]'
                        }`}
                      >
                        {isExpired ? (
                          <Clock className="w-4 h-4 text-red-400" />
                        ) : jobStatus === 'Completed' || job.status === 'Confirmed' ? (
                          <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                        ) : jobStatus === 'Cancelled' ? (
                          <XCircle className="w-4 h-4 text-slate-400" />
                        ) : (
                          <Clock className="w-4 h-4 text-[#D4AF37]" />
                        )}
                        <span>{statusText}</span>
                      </span>
                    </div>

                    <h2 className="mt-1.5 text-xl font-semibold text-white">
                      {job.issueTitle}
                    </h2>
                    {job.issueDescription && job.issueDescription !== job.issueTitle && (
                      <p className="mt-1 text-sm text-slate-300 leading-relaxed">
                        {job.issueDescription}
                      </p>
                    )}

                    <div className="mt-2.5 flex flex-col sm:flex-row sm:items-center flex-wrap gap-2 sm:gap-5 text-sm text-slate-300">
                      <span
                        className={`inline-flex items-center gap-1.5 tabular-nums font-medium ${
                          isExpired ? 'text-red-200' : 'text-slate-200'
                        }`}
                      >
                        <Calendar className={`w-4 h-4 ${isExpired ? 'text-red-400' : 'text-[#D4AF37]'}`} />
                        <span>
                          {job.preferredDate} · {job.preferredTime}
                        </span>
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <MapPin className="w-4 h-4 text-[#D4AF37] shrink-0" />
                        <span>{formatAreaOptionLabel(job.lahoreArea, language)}</span>
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <Clock className="w-4 h-4 text-[#D4AF37] shrink-0" />
                        <span>{postedAgo}</span>
                      </span>
                      {(escrowDetailsByJob[job.jobId]?.fullAddress ||
                        escrowDetailsByJob[job.jobId]?.address ||
                        job.fullAddress ||
                        job.address) && (
                        <span className="inline-flex items-center gap-1.5 text-slate-200 break-words">
                          <span className="text-slate-400 font-semibold">
                            {isUr ? 'Address:' : 'Address:'}
                          </span>
                          <span>
                            {escrowDetailsByJob[job.jobId]?.fullAddress ||
                              escrowDetailsByJob[job.jobId]?.address ||
                              job.fullAddress ||
                              job.address}
                          </span>
                        </span>
                      )}
                      {job.acceptedPartnerName && (
                        <span className="inline-flex items-center gap-1.5 font-medium text-white">
                          <UserCheck className="w-4 h-4 text-[#D4AF37] shrink-0" />
                          <span>Partner: {job.acceptedPartnerName}</span>
                          {job.acceptedPartnerVerified && <VerifiedBadge language={language} />}
                        </span>
                      )}
                    </div>

                    {job.voiceNoteUrl && (
                      <div className="mt-3 rounded-xl bg-[#131620] border border-[#D4AF37]/35 p-2.5 flex flex-wrap items-center gap-2.5">
                        <Mic className="w-4 h-4 text-[#D4AF37] shrink-0" />
                        <span className="text-xs font-bold text-[#F4E4B0]">
                          {isUr ? 'Voice Note' : 'Voice Note'}
                        </span>
                        <audio controls src={job.voiceNoteUrl} className="flex-1 min-w-[180px] h-8" />
                      </div>
                    )}

                    {Array.isArray(job.photos) && job.photos.length > 0 && (
                      <div className="mt-3 flex gap-2.5 overflow-x-auto pb-1">
                        {job.photos.map((url, idx) => (
                          <button
                            key={`${job.jobId}-bk-photo-${idx}`}
                            type="button"
                            onClick={() =>
                              setLightbox({
                                url,
                                caption: isUr
                                  ? `Kaam Photo ${idx + 1} / ${job.photos.length}`
                                  : `Booking Photo ${idx + 1} of ${job.photos.length}`,
                              })
                            }
                            className="w-20 h-20 rounded-xl overflow-hidden border border-[#D4AF37]/35 hover:border-[#D4AF37] shrink-0 cursor-pointer group"
                            aria-label={isUr ? `Photo ${idx + 1} bara dekhein` : `View photo ${idx + 1}`}
                          >
                            <img
                              src={url}
                              alt={`Booking photo ${idx + 1}`}
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover transition-transform group-hover:scale-105"
                            />
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="sm:text-right flex sm:flex-col items-center sm:items-end justify-between gap-2 pt-3 sm:pt-0 border-t sm:border-t-0 border-[#D4AF37]/15 shrink-0">
                    {job.status === 'Confirmed' && (job.agreedAmount || job.partnerRate) ? (
                      <>
                        <span className="text-xl font-bold text-emerald-400 tabular-nums">
                          Rs. {job.agreedAmount || job.partnerRate}
                        </span>
                        <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-300">
                          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                          <span>Confirmed</span>
                        </span>
                      </>
                    ) : job.agreedAmount ? (
                      <>
                        <span className="text-xl font-bold text-[#E5C76B] tabular-nums">
                          {formatPKR(job.agreedAmount)}
                        </span>
                        <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-300 tabular-nums">
                          <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                          <span>
                            20% Escrow: {formatPKR(escrowSplit.advance20Online)}
                          </span>
                        </span>
                        <span className="text-[11px] text-slate-400 tabular-nums">
                          {isUr
                            ? `80% kaam ke baad: ${formatPKR(escrowSplit.remaining80AfterWork)}`
                            : `80% after work: ${formatPKR(escrowSplit.remaining80AfterWork)}`}
                        </span>
                      </>
                    ) : hasPartnerRateOffer ? (
                      <span className="text-sm font-bold text-[#F4E4B0] tabular-nums">
                        Rs. {job.partnerRate}
                      </span>
                    ) : (
                      <span className="text-xs font-bold text-[#F4E4B0] tabular-nums">
                        {isUr
                          ? `${bids.length || job.bidsCount || 0} Partner Rates`
                          : `${bids.length || job.bidsCount || 0} ${(bids.length || job.bidsCount || 0) === 1 ? 'Bid' : 'Bids'}`}
                      </span>
                    )}

                    {canCancelOrDelete && (
                      pendingActionForJob ? (
                        <div className="flex items-center gap-1.5 mt-1">
                          <button
                            type="button"
                            disabled={busyJobId === job.jobId}
                            onClick={() =>
                              void handleConfirmHandymanJobAction(job.jobId, pendingActionForJob)
                            }
                            className="min-h-[36px] px-3 py-1.5 rounded-lg bg-red-700 hover:bg-red-600 text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-60"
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
                            className="min-h-[36px] px-2.5 py-1.5 rounded-lg border border-[#D4AF37]/30 text-slate-200 text-xs font-semibold cursor-pointer"
                          >
                            {isUr ? 'Rehne Do' : 'Keep'}
                          </button>
                        </div>
                      ) : (
                        <div className="flex items-center gap-2 mt-1">
                          <button
                            type="button"
                            onClick={() =>
                              setPendingJobActionId({ jobId: job.jobId, action: 'cancel' })
                            }
                            className="min-h-[36px] px-3 py-1.5 rounded-lg border border-amber-400/45 text-amber-200 hover:bg-amber-950/50 text-xs font-semibold cursor-pointer transition-colors"
                          >
                            {isUr ? 'Cancel' : 'Cancel'}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setPendingJobActionId({ jobId: job.jobId, action: 'delete' })
                            }
                            className="min-h-[36px] px-3 py-1.5 rounded-lg border border-red-500/55 text-red-200 hover:bg-red-950/55 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>{isUr ? 'Delete' : 'Delete'}</span>
                          </button>
                        </div>
                      )
                    )}
                  </div>
                </div>

                {/* Direct Partner Rate Offer: Accept or Reject */}
                {hasPartnerRateOffer && (
                  <div className="rounded-xl bg-[#131620] border border-[#D4AF37]/55 p-4 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <p className="text-base font-extrabold text-[#F4E4B0] tabular-nums">
                        Partner Rate: Rs. {job.partnerRate}
                      </p>
                      {job.partnerName && (
                        <p className="text-xs text-slate-300 mt-0.5">
                          {isUr ? 'Partner:' : 'Partner:'} {job.partnerName}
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
                            },
                            isUr
                              ? 'Rate manzoor ho gaya! Booking confirm karne ke liye neeche 20% Escrow payment jama karein.'
                              : 'Rate accepted! Please complete the 20% Escrow payment below to confirm your booking.'
                          )
                        }
                        className="min-h-[42px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs sm:text-sm font-extrabold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                      >
                        {actionBusyId === `${job.jobId}-accept-rate` && (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        )}
                        <span>Accept</span>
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
                              ? 'Rate mustarad kar diya gaya. Booking wapas Pending par chali gayi.'
                              : 'Partner rate rejected. Booking returned to Pending.'
                          )
                        }
                        className="min-h-[42px] px-4 py-2 rounded-xl bg-red-600/20 border border-red-500/50 hover:bg-red-600/35 text-red-200 text-xs sm:text-sm font-extrabold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                      >
                        {actionBusyId === `${job.jobId}-reject-rate` && (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        )}
                        <span>Reject</span>
                      </button>
                    </div>
                  </div>
                )}

                {/* Stage 1: Open Bids */}
                {(job.status === 'open_for_bids' || job.status === 'Pending') && (
                  <div className="space-y-2.5 pt-3 border-t border-white/10">
                    <p className="text-xs font-bold text-[#F4E4B0]">
                      {isUr ? `Verified Partner Bids (${bids.length})` : `Verified Partner Bids (${bids.length})`}
                    </p>
                    {bids.length === 0 ? (
                      <p className="text-xs text-slate-400">
                        {isUr
                          ? `${formatAreaOptionLabel(job.lahoreArea, language)} ke CNIC-verified partners ki bid ka intezar hai...`
                          : `Waiting for CNIC-Verified Partners in ${formatAreaOptionLabel(job.lahoreArea, language)} to submit bids...`}
                      </p>
                    ) : (
                      bids.map((bid) => (
                        <div
                          key={bid.bidId}
                          className="rounded-xl bg-[#131620] border border-white/10 p-3.5 flex flex-wrap items-center justify-between gap-3"
                        >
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
                            <button
                              type="button"
                              disabled={actionBusyId === bid.bidId}
                              onClick={() =>
                                void runHandymanAction(
                                  bid.bidId,
                                  () => customerAcceptBid(job, bid),
                                  isUr
                                    ? 'Bid qubool ho gayi aur 30 minute ke liye lock hai. Partner kholne ke liye neeche Escrow mein payment karein.'
                                    : 'Bid accepted & locked for 30 minutes. Pay into App Escrow below to unlock partner.'
                                )
                              }
                              className="min-h-[38px] px-4 py-1.5 rounded-xl bg-[#D4AF37] hover:bg-[#E5C76B] text-[#09090B] text-xs font-extrabold cursor-pointer"
                            >
                              {actionBusyId === bid.bidId
                                ? isUr
                                  ? 'Lock ho raha hai...'
                                  : 'Locking...'
                                : isUr
                                ? 'Bid Qubool Karein'
                                : 'Accept Bid'}
                            </button>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                )}

                {/* Stage 2: 30-Minute Bid Lock -> Pay 20% Online Escrow (80% After Work) */}
                {job.status === 'bid_accepted_awaiting_escrow' && (
                  <div className="space-y-3 pt-2">
                    {job.escrowStatus === 'awaiting_verification' && job.escrowTransactionId ? (
                      <div
                        role="status"
                        className="rounded-2xl bg-[#131620] border border-[#D4AF37]/60 p-4 space-y-2.5"
                      >
                        <div className="flex items-start gap-2.5">
                          <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
                          <div className="space-y-1">
                            <p className="text-sm font-extrabold text-[#F4E4B0]">
                              Payment submitted. Your booking will be confirmed after verification.
                            </p>
                            <p className="text-xs text-slate-300">
                              {isUr
                                ? 'Admin aapki 20% Escrow payment verify karega, us ke baad booking confirm aur partner ko address share hoga.'
                                : 'Once Admin verifies your 20% Escrow payment, your booking will be confirmed and your address will be shared with your assigned partner.'}
                            </p>
                          </div>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 rounded-xl bg-[#06070A] border border-white/10 p-3 text-xs tabular-nums">
                          <div>
                            <span className="text-slate-400 block">
                              {isUr ? 'Tariqa' : 'Payment Method'}
                            </span>
                            <span className="text-white font-bold">
                              {job.paymentMethod || chosenPayMethod}
                            </span>
                          </div>
                          <div>
                            <span className="text-slate-400 block">Transaction ID</span>
                            <span className="text-[#F4E4B0] font-bold break-all">
                              {job.escrowTransactionId}
                            </span>
                          </div>
                          <div>
                            <span className="text-slate-400 block">Escrow Advance 20%</span>
                            <span className="text-emerald-400 font-extrabold">
                              {formatPKR(escrowSplit.advance20Online)}
                            </span>
                          </div>
                        </div>
                      </div>
                    ) : (
                      <div className="space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2 px-1">
                          <span className="text-xs font-bold text-[#F4E4B0] inline-flex items-center gap-1.5">
                            <Lock className="w-4 h-4 text-[#D4AF37]" />
                            {isUr
                              ? `Rate Manzoor — 20% Escrow (${formatPKR(escrowSplit.advance20Online)}) Bhejein`
                              : `Rate Accepted — Pay 20% Escrow Advance (${formatPKR(escrowSplit.advance20Online)})`}
                          </span>
                          {bidLockCountdown && (
                            <span className="text-xs font-extrabold text-amber-300 tabular-nums">
                              Lock Timer: {bidLockCountdown}
                            </span>
                          )}
                        </div>
                        <ManualEscrowPaymentSection
                          language={language}
                          totalPriceLabel={isUr ? 'Manzoor Shuda Rate' : 'Accepted Partner Rate'}
                          totalPriceDisplay={formatPKR(escrowSplit.totalAmount)}
                          advanceAmount={escrowSplit.advance20Online}
                          remainingAmount={escrowSplit.remaining80AfterWork}
                          transactionId={tidByJob[job.jobId] || ''}
                          onTransactionIdChange={(val) => {
                            setTidByJob((prev) => ({ ...prev, [job.jobId]: val }));
                            if (txnErrorByJob[job.jobId]) {
                              setTxnErrorByJob((prev) => ({ ...prev, [job.jobId]: '' }));
                            }
                          }}
                          transactionIdError={txnErrorByJob[job.jobId]}
                          senderMobile={senderMobileByJob[job.jobId] || ''}
                          onSenderMobileChange={(val) =>
                            setSenderMobileByJob((prev) => ({ ...prev, [job.jobId]: val }))
                          }
                          onPaymentMethodSelect={(method) =>
                            setPayMethodByJob((prev) => ({ ...prev, [job.jobId]: method }))
                          }
                          idPrefix={`job-${job.jobId}`}
                        />
                        <button
                          type="button"
                          disabled={actionBusyId === job.jobId}
                          onClick={() => {
                            const cleanTid = (tidByJob[job.jobId] || '').trim();
                            if (cleanTid.length < 4) {
                              setTxnErrorByJob((prev) => ({
                                ...prev,
                                [job.jobId]: isUr
                                  ? 'Barah-e-karam apni valid Transaction ID darj karein.'
                                  : 'Please enter a valid Transaction ID (at least 4 characters).',
                              }));
                              return;
                            }
                            setTxnErrorByJob((prev) => ({ ...prev, [job.jobId]: '' }));
                            void runHandymanAction(
                              job.jobId,
                              async () => {
                                const updated = await customerSubmitEscrowPayment({
                                  job,
                                  paymentMethod: chosenPayMethod,
                                  transactionId: cleanTid,
                                });
                                setLocalHandymanJobs((prev) =>
                                  prev.map((item) =>
                                    item.jobId === updated.jobId ? updated : item
                                  )
                                );
                                onHandymanJobUpdated?.(updated);
                              },
                              'Payment submitted. Your booking will be confirmed after verification.'
                            );
                          }}
                          className="w-full sm:w-auto min-h-[44px] px-6 py-2.5 rounded-xl bg-[#D4AF37] hover:bg-[#E5C76B] text-[#09090B] text-xs sm:text-sm font-extrabold cursor-pointer disabled:opacity-60 inline-flex items-center justify-center gap-2"
                        >
                          {actionBusyId === job.jobId && (
                            <Loader2 className="w-4 h-4 animate-spin" />
                          )}
                          <span>
                            {actionBusyId === job.jobId
                              ? isUr
                                ? 'Payment jama ho rahi hai...'
                                : 'Submitting Payment...'
                              : isUr
                              ? `Payment Submit Karein (${formatPKR(escrowSplit.advance20Online)})`
                              : `Submit Payment (${formatPKR(escrowSplit.advance20Online)})`}
                          </span>
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {/* Escrow Active: OTPs + Masked Chat + Revised Quotes + Before/After + Release + Rating */}
                {isEscrowActive && (
                  <div className="space-y-3 pt-3 border-t border-white/10">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => setChatJob(job)}
                        className="min-h-[38px] px-4 py-1.5 rounded-xl bg-[#D4AF37] hover:bg-[#E5C76B] text-[#09090B] text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <MessageCircle className="w-4 h-4" />
                        <span>{isUr ? 'Safe Chat Kholein (Escrow Safe)' : 'Open Masked Chat (Escrow Safe)'}</span>
                      </button>
                      <a
                        href={buildOfficialWhatsappSupportUrl(
                          `Salam LahoreTask Support, inquiry about booking ${job.referenceCode}.`
                        )}
                        target="_blank"
                        rel="noreferrer"
                        className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-emerald-600/20 border border-emerald-500/40 text-xs font-bold text-emerald-300 inline-flex items-center gap-1.5"
                      >
                        <ShieldCheck className="w-4 h-4" />
                        <span>{isUr ? 'Official Madad' : 'Official Support'}</span>
                      </a>
                    </div>

                    {otps && job.status !== 'released' && job.status !== 'cancelled' && (
                      <div className="grid grid-cols-2 gap-3 rounded-xl bg-[#131620] border border-[#D4AF37]/30 p-3.5">
                        <div>
                          <span className="text-[11px] font-semibold text-slate-400 flex items-center gap-1">
                            <KeyRound className="w-3.5 h-3.5 text-[#D4AF37]" />
                            {isUr ? 'Kaam Shuru OTP' : 'Start Work OTP'}
                          </span>
                          <p className="text-xl font-extrabold text-[#F4E4B0] tracking-widest tabular-nums mt-0.5">
                            {otps.startOtp}
                          </p>
                          <span className="text-[10px] text-emerald-300">
                            {job.startOtpVerifiedAt
                              ? isUr
                                ? 'Verified — Kaam Shuru'
                                : 'Verified — Work Started'
                              : isUr
                              ? 'Partner ke aane par dein'
                              : 'Share on arrival'}
                          </span>
                        </div>
                        <div>
                          <span className="text-[11px] font-semibold text-slate-400 flex items-center gap-1">
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                            {isUr ? 'Kaam Mukammal OTP' : 'Complete Work OTP'}
                          </span>
                          <p className="text-xl font-extrabold text-emerald-400 tracking-widest tabular-nums mt-0.5">
                            {otps.completeOtp}
                          </p>
                          <span className="text-[10px] text-slate-400">
                            {job.completeOtpVerifiedAt
                              ? 'Verified'
                              : isUr
                              ? 'SIRF kaam check karne ke baad dein'
                              : 'Share ONLY after checking work'}
                          </span>
                        </div>
                      </div>
                    )}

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
                          <div className="flex flex-wrap items-center gap-2 pt-1">
                            <input
                              type="text"
                              placeholder={isUr ? 'Extra Escrow TID likhein' : 'Top-Up Escrow TID'}
                              value={quoteTidById[q.quoteId] || ''}
                              onChange={(e) =>
                                setQuoteTidById((prev) => ({
                                  ...prev,
                                  [q.quoteId]: e.target.value,
                                }))
                              }
                              className="min-h-[36px] px-3 rounded-lg bg-[#0B0D13] border border-white/15 text-xs text-white"
                            />
                            <button
                              type="button"
                              disabled={actionBusyId === q.quoteId}
                              onClick={() =>
                                void runHandymanAction(
                                  q.quoteId,
                                  () =>
                                    customerApproveRevisedQuote({
                                      job,
                                      quote: q,
                                      paymentMethod: 'JazzCash',
                                      transactionId: quoteTidById[q.quoteId] || '',
                                    }),
                                  isUr
                                    ? 'Naya quote manzoor ho gaya aur Escrow update ho gaya!'
                                    : 'Revised quote approved & Escrow updated!'
                                )
                              }
                              className="min-h-[36px] px-3.5 rounded-lg bg-emerald-600 text-white font-bold cursor-pointer"
                            >
                              {isUr ? 'Manzoor Karein aur Escrow Update Karein' : 'Approve & Update Escrow'}
                            </button>
                            <button
                              type="button"
                              disabled={actionBusyId === q.quoteId}
                              onClick={() =>
                                void runHandymanAction(
                                  q.quoteId,
                                  () => customerRejectRevisedQuote(job.jobId, q.quoteId),
                                  isUr ? 'Naya quote mustarad kar diya gaya.' : 'Revised quote declined.'
                                )
                              }
                              className="min-h-[36px] px-3 rounded-lg bg-red-600/20 border border-red-500/40 text-red-200 font-bold cursor-pointer"
                            >
                              {isUr ? 'Mana Karein' : 'Reject'}
                            </button>
                          </div>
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

                    {job.status === 'completed_awaiting_release' && (
                      <div className="rounded-xl bg-[#131620] border-2 border-emerald-500/50 p-4 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-xs font-bold text-emerald-300 inline-flex items-center gap-1.5">
                            <Clock className="w-4 h-4" />
                            {isUr
                              ? 'Kaam Ke Baad Photo Upload Ho Gayi — Abhi Check Karein'
                              : 'After-Work Photo Uploaded — Inspect Now'}
                          </span>
                          <span className="text-xs font-extrabold text-[#F4E4B0] tabular-nums">
                            {isUr ? 'Auto-Release' : 'Auto-Release in'}: {autoReleaseCountdown}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-300">
                          {isUr
                            ? 'Agar aap 24 ghante mein confirm ya dispute na karein to Escrow payment release ho jayegi.'
                            : 'If you do not confirm or raise a dispute within 24 hours, your Escrow payment will be automatically released.'}
                        </p>
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            disabled={actionBusyId === job.jobId}
                            onClick={() =>
                              void runHandymanAction(
                                job.jobId,
                                () => customerConfirmAndReleaseEscrow(job),
                                isUr
                                  ? 'Escrow se payment release ho gayi!'
                                  : 'Payment released from Escrow!'
                              )
                            }
                            className="min-h-[42px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold cursor-pointer"
                          >
                            {isUr ? 'Confirm Karein aur Payment Release Karein' : 'Confirm & Release Payment'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setShowDisputeJobId(job.jobId)}
                            className="min-h-[42px] px-4 py-2 rounded-xl bg-red-600/20 border border-red-500/45 text-red-200 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                          >
                            <AlertTriangle className="w-4 h-4" />
                            <span>{isUr ? 'Dispute Darj Karein (Support)' : 'Raise Dispute (Support)'}</span>
                          </button>
                        </div>
                      </div>
                    )}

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

                    {job.status === 'released' && !job.customerRating && (
                      <div className="rounded-xl bg-[#131620] border border-[#D4AF37]/30 p-3.5 space-y-2">
                        <p className="text-xs font-bold text-[#F4E4B0]">
                          {isUr ? 'Verified Partner Ko Rate Dein' : 'Rate Verified Partner'}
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
                          placeholder={isUr ? 'Chhota review likhein (optional)' : 'Short review (optional)'}
                          value={jobReviewByJob[job.jobId] || ''}
                          onChange={(e) =>
                            setJobReviewByJob((prev) => ({ ...prev, [job.jobId]: e.target.value }))
                          }
                          className="w-full min-h-[38px] px-3 rounded-lg bg-[#0B0D13] border border-white/15 text-xs text-white"
                        />
                        <button
                          type="button"
                          disabled={!jobRatingByJob[job.jobId] || actionBusyId === job.jobId}
                          onClick={() =>
                            void runHandymanAction(
                              job.jobId,
                              () =>
                                customerRateCompletedJob(
                                  job.jobId,
                                  jobRatingByJob[job.jobId] || 5,
                                  jobReviewByJob[job.jobId] || ''
                                ),
                              isUr ? 'Shukriya! Aapki rating save ho gayi.' : 'Thank you! Your rating has been saved.'
                            )
                          }
                          className="min-h-[38px] px-4 rounded-lg bg-[#D4AF37] text-[#09090B] text-xs font-extrabold cursor-pointer disabled:opacity-40"
                        >
                          {isUr ? 'Review Jama Karein' : 'Submit Review'}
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
          })}

          {filtered.map((booking) => {
            const isCompleted = booking.status.trim().toLowerCase() === 'completed';
            const isUpcoming = booking.status.trim().toLowerCase() === 'upcoming';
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
                key={booking.id}
                className="bg-[#0B0D13] rounded-2xl border border-[#D4AF37]/25 p-5 sm:p-6 transition-colors hover:border-[#D4AF37]/45"
              >
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                  <div className="flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-sm text-slate-400">
                      <span className="font-semibold text-[#E5C76B] tabular-nums">
                        {booking.referenceCode}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{displayCategoryName}</span>
                      <span aria-hidden="true">·</span>
                      <span
                        className={`inline-flex items-center gap-1 font-semibold ${
                          isUpcoming
                            ? 'text-[#E5C76B]'
                            : isCompleted
                            ? 'text-emerald-400'
                            : 'text-slate-400'
                        }`}
                      >
                        {isUpcoming && <Clock className="w-4 h-4 text-[#D4AF37]" />}
                        {isCompleted && <CheckCircle2 className="w-4 h-4 text-emerald-400" />}
                        {!isUpcoming && !isCompleted && (
                          <XCircle className="w-4 h-4 text-slate-400" />
                        )}
                        <span>{formatStatusLabel(booking.status, language)}</span>
                      </span>

                      {showLiveProgress && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="inline-flex items-center gap-1 font-semibold text-[#E5C76B]">
                            {booking.workerProgress === 'On the Way' ? (
                              <Truck className="w-4 h-4" />
                            ) : (
                              <Wrench className="w-4 h-4" />
                            )}
                            <span>
                              {formatProgressLabel(booking.workerProgress || '', language)}
                            </span>
                          </span>
                        </>
                      )}
                    </div>

                    <h2 className="mt-1.5 text-xl font-semibold text-white">
                      {displayServiceName}
                    </h2>

                    <div className="mt-2.5 flex flex-col sm:flex-row sm:items-center flex-wrap gap-2 sm:gap-5 text-sm text-slate-300">
                      <span className="inline-flex items-center gap-1.5 tabular-nums">
                        <Calendar className="w-4 h-4 text-[#D4AF37]" />
                        {booking.date} {isUr ? 'waqt' : 'at'} {booking.timeSlot}
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <MapPin className="w-4 h-4 text-[#D4AF37] shrink-0" />
                        <span className="truncate max-w-xs sm:max-w-sm">
                          {booking.address}
                        </span>
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <CreditCard className="w-4 h-4 text-[#D4AF37] shrink-0" />
                        <span>
                          {formatPaymentMethodLabel(booking.paymentMethod, language)} ·{' '}
                          {formatPaymentStatusLabel(booking.paymentStatus, language)}
                        </span>
                      </span>
                      {booking.assignedWorker ? (() => {
                        const normalized = booking.assignedWorker.trim().toLowerCase();
                        const isWorkerVerified =
                          booking.assignedWorkerVerified === true ||
                          activeWorkers.some(
                            (w) =>
                              w.active &&
                              w.name.trim().toLowerCase() === normalized
                          );
                        return (
                          <span className="inline-flex items-center gap-1.5 font-medium text-white flex-wrap">
                            <UserCheck className="w-4 h-4 text-[#D4AF37] shrink-0" />
                            <span>
                              {isUr ? 'Partner' : 'Partner'}: {booking.assignedWorker}
                            </span>
                            {isWorkerVerified && <VerifiedBadge language={language} />}
                          </span>
                        );
                      })() : isUpcoming ? (
                        <span className="inline-flex items-center gap-1.5 font-semibold text-[#F4E4B0] flex-wrap">
                          <Clock className="w-4 h-4 text-[#D4AF37] shrink-0" />
                          <span>
                            {booking.workerAssignmentStatus ===
                            'Pending Confirmation / Auto-Assign Queue'
                              ? isUr
                                ? 'Tasdeeq Baqi Hai (15 minute mein partner tay ho jayega)'
                                : 'Pending Confirmation · Auto-Assign Queue (Confirming within 15 min)'
                              : isUr
                              ? 'Admin Tasdeeq Baqi — Hamari team jald tasdeeq shuda partner tay karegi'
                              : 'Pending Admin Confirmation — Our team will confirm a verified partner shortly'}
                          </span>
                        </span>
                      ) : null}
                    </div>

                    {booking.notes && (
                      <p className="mt-2.5 text-sm text-slate-400">
                        {isUr ? 'Tafseel' : 'Notes'}: {booking.notes}
                      </p>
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
          })}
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

      {chatJob && currentUser && (
        <MaskedJobChatModal
          isOpen={Boolean(chatJob)}
          job={chatJob}
          currentUserUid={currentUser.id}
          currentUserRole="customer"
          currentUserDisplayName={currentUser.fullName}
          language={language}
          onClose={() => setChatJob(null)}
        />
      )}

      <PhotoLightboxModal
        imageUrl={lightbox?.url || null}
        caption={lightbox?.caption}
        onClose={() => setLightbox(null)}
      />
    </div>
  );
};
