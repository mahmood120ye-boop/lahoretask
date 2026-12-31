import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  MessageCircle,
  Mic,
  Phone,
  Plus,
  ShieldCheck,
  Star,
} from 'lucide-react';
import { formatAreaOptionLabel, formatPKR } from '../../data/services';
import { extractFirestoreErrorMessage } from '../../firebase';
import {
  computeHandymanEscrowAdvance,
  formatTimeAgo,
  getJobCategoryDisplayName,
  isPendingServiceJobExpired,
  isServiceJobMarkedExpired,
} from '../../utils/handymanAutoDetect';
import {
  cancelExpiredRejectedJob,
  expireStalePendingServiceJob,
  customerAcceptBid,
  customerApproveRevisedQuote,
  customerCancelOpenJob,
  customerConfirmAndReleaseEscrow,
  customerDeleteOpenJob,
  customerRateCompletedJob,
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
} from '../../services/jobsService';
import { triggerFreeCustomerPaymentAlert } from '../../services/taskNotificationService';
import { computeServiceCommissionSplit } from '../../utils/commission';
import { buildOfficialWhatsappSupportUrl } from '../../services/rentalService';
import { LanguageMode, UserProfile } from '../../types';
import {
  SERVICE_JOB_STATUS,
  ServiceJobBid,
  ServiceJobEscrowDetails,
  ServiceJobOtpSecrets,
  ServiceJobRequest,
  ServiceJobRevisedQuote,
} from '../../types/jobs';
import { JobEscrowPaymentModal } from './JobEscrowPaymentModal';
import { JobReleaseSuccessModal } from './JobReleaseSuccessModal';
import { MaskedJobChatModal } from './MaskedJobChatModal';
import { PaymentVerificationActions } from './PaymentVerificationActions';
import { PostJobRequestModal } from './PostJobRequestModal';
import { PhotoLightboxModal } from '../PhotoLightboxModal';
import { VerifiedBadge } from '../VerifiedBadge';
import {
  formatJobDisplayStatusLabel,
  formatPreferredDateDisplay,
  formatPreferredTimeDisplay,
  getAdvancePayButtonLabel,
  getEscrowBreakdownLabels,
} from '../../utils/i18n';
import {
  classifyServiceJobForCustomer,
  compareClassifiedCustomerBookings,
} from '../../utils/bookingSorting';

interface CustomerBiddingJobsPanelProps {
  currentUser: UserProfile | null;
  language: LanguageMode;
  onRequireLogin: () => void;
  hideHeaderPostButton?: boolean;
  recentJobs?: ServiceJobRequest[];
  onJobPosted?: (job: ServiceJobRequest) => void;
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

export const CustomerBiddingJobsPanel: React.FC<CustomerBiddingJobsPanelProps> = ({
  currentUser,
  language,
  onRequireLogin,
  hideHeaderPostButton = false,
  recentJobs = [],
  onJobPosted,
}) => {
  const isUr = language === 'ur';
  const breakdownLabels = getEscrowBreakdownLabels(language);
  const [jobs, setJobs] = useState<ServiceJobRequest[]>([]);
  const [bidsByJob, setBidsByJob] = useState<Record<string, ServiceJobBid[]>>({});
  const [quotesByJob, setQuotesByJob] = useState<Record<string, ServiceJobRevisedQuote[]>>({});
  const [otpsByJob, setOtpsByJob] = useState<Record<string, ServiceJobOtpSecrets>>({});
  const [escrowDetailsByJob, setEscrowDetailsByJob] = useState<
    Record<string, ServiceJobEscrowDetails>
  >({});
  const [isPostOpen, setIsPostOpen] = useState(false);
  const [chatJob, setChatJob] = useState<ServiceJobRequest | null>(null);
  const [paymentModalJob, setPaymentModalJob] = useState<ServiceJobRequest | null>(null);
  const [releaseSuccessJob, setReleaseSuccessJob] = useState<ServiceJobRequest | null>(null);
  const [chatUnreadByJob, setChatUnreadByJob] = useState<Record<string, JobChatUnreadSummary>>({});
  const [lightbox, setLightbox] = useState<{ url: string; caption?: string } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState('');
  const [infoMsg, setInfoMsg] = useState('');
  const [errorByJob, setErrorByJob] = useState<Record<string, string>>({});
  const [expandedCardIds, setExpandedCardIds] = useState<Record<string, boolean>>({});
  const [tick, setTick] = useState(0);

  const [submittedTxnByJob, setSubmittedTxnByJob] = useState<Record<string, boolean>>({});
  const [quoteTidById, setQuoteTidById] = useState<Record<string, string>>({});
  const [disputeByJob, setDisputeByJob] = useState<Record<string, string>>({});
  const [showDisputeJobId, setShowDisputeJobId] = useState<string | null>(null);
  const [ratingByJob, setRatingByJob] = useState<Record<string, number>>({});
  const [revealedOtpByKey, setRevealedOtpByKey] = useState<Record<string, boolean>>({});
  const [reviewByJob, setReviewByJob] = useState<Record<string, string>>({});
  const [ratingToast, setRatingToast] = useState<string>('');

  useEffect(() => {
    if (!ratingToast) return;
    const t = window.setTimeout(() => setRatingToast(''), 4500);
    return () => window.clearTimeout(t);
  }, [ratingToast]);

  useEffect(() => {
    setJobs([]);
    setBidsByJob({});
    setQuotesByJob({});
    setOtpsByJob({});
    setErrorMsg('');
    setInfoMsg('');
    if (!currentUser?.id) return;
    const unsub = subscribeCustomerServiceJobs(
      currentUser.id,
      setJobs,
      (err) => {
        setErrorMsg(
          isUr
            ? `Kaam load karne mein masla aaya: ${extractFirestoreErrorMessage(err)}`
            : `Error loading jobs: ${extractFirestoreErrorMessage(err)}`
        );
      },
      currentUser.phone,
      currentUser.email
    );
    return () => unsub();
  }, [currentUser?.id, currentUser?.phone, currentUser?.email, isUr]);

  const fetchedOtpIdsRef = useRef<Set<string>>(new Set());
  const fetchedEscrowIdsRef = useRef<Set<string>>(new Set());
  const hasActiveCountdown = jobs.some(
    (j) =>
      j.status === 'bid_accepted_awaiting_escrow' || j.status === 'completed_awaiting_release'
  );
  const displayedJobs = useMemo(() => {
    const byKey = new Map<string, ServiceJobRequest>();
    // Merge listener results + server-confirmed newly posted jobs (never unconfirmed drafts)
    [...jobs, ...recentJobs].forEach((j) => {
      const dedupKey = j.referenceCode || j.jobId;
      const existing = byKey.get(dedupKey);
      if (!existing || (existing.photos.length === 0 && j.photos.length > 0)) {
        byKey.set(dedupKey, j);
      }
    });
    return Array.from(byKey.values()).sort((a, b) => (b.createdAt > a.createdAt ? 1 : -1));
  }, [jobs, recentJobs]);

  const jobsSubKey = displayedJobs
    .map((j) => `${j.jobId}:${j.status}:${j.escrowStatus}`)
    .sort()
    .join('|');

  useEffect(() => {
    if (!hasActiveCountdown) return;
    const timer = window.setInterval(() => setTick((n) => n + 1), 1000);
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
    for (const job of displayedJobs) {
      if (!isPendingServiceJobExpired(job, now)) continue;
      const lastAttemptMs = autoExpiredPendingAtRef.current.get(job.jobId) || 0;
      if (lastAttemptMs > 0 && now - lastAttemptMs < 30000) continue;
      autoExpiredPendingAtRef.current.set(job.jobId, now);
      void expireStalePendingServiceJob(job, false).catch((err) => {
        console.warn('[CustomerBiddingJobsPanel] auto-expire pending job failed:', err);
      });
    }
  }, [displayedJobs, expiryTick]);

  useEffect(() => {
    const now = Date.now();
    for (const job of displayedJobs) {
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
            console.warn('[CustomerBiddingJobsPanel] auto-cancel expired booking failed:', err);
          });
      }
    }
  }, [displayedJobs, tick, isUr]);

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

    displayedJobs.forEach((job) => {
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
  }, [jobsSubKey, currentUser?.id]);

  const runAction = async (
    id: string,
    fn: () => Promise<void>,
    successText: string,
    jobId?: string
  ) => {
    setErrorMsg('');
    setInfoMsg('');
    if (jobId) {
      setErrorByJob((prev) => ({ ...prev, [jobId]: '' }));
    }
    setBusyId(id);
    try {
      await fn();
      setInfoMsg(successText);
    } catch (err) {
      const msg = isUr
        ? `Ye amal mukammal nahi ho saka: ${extractFirestoreErrorMessage(err)}`
        : `Unable to complete action: ${extractFirestoreErrorMessage(err)}`;
      setErrorMsg(msg);
      if (jobId) {
        setErrorByJob((prev) => ({ ...prev, [jobId]: msg }));
      }
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-lg sm:text-xl font-bold text-white">
            {isUr ? 'Mere Kaam' : 'My Jobs'}
          </h2>
          <p className="text-xs text-slate-400">
            {isUr
              ? 'Booking confirm karne ke liye 20% advance Escrow mein jama karein, baqi 80% kaam mukammal hone ke baad dein.'
              : 'Pay 20% advance in Escrow to confirm booking, remaining 80% after work completion.'}
          </p>
        </div>
        {!hideHeaderPostButton && (
          <button
            type="button"
            onClick={() => (currentUser ? setIsPostOpen(true) : onRequireLogin())}
            className="min-h-[42px] px-4 py-2 rounded-xl bg-[#D4AF37] hover:bg-[#E5C76B] text-[#09090B] text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>{isUr ? 'Rate Lagwayein' : 'Get Rates'}</span>
          </button>
        )}
      </div>

      {errorMsg && (
        <div
          role="alert"
          className="p-3.5 rounded-xl bg-red-950/75 border border-red-500/65 text-xs sm:text-sm font-semibold text-red-100"
        >
          {errorMsg}
        </div>
      )}
      {infoMsg && (
        <div className="p-3 rounded-xl bg-emerald-950/50 border border-emerald-500/40 text-xs text-emerald-200">
          {infoMsg}
        </div>
      )}

      {displayedJobs.length === 0 ? (
        <div className="rounded-2xl bg-[#0B0D13] border border-[#D4AF37]/25 p-6 text-center text-xs text-slate-400">
          {isUr ? 'Abhi koi kaam nahi lagaya.' : 'No jobs posted yet.'}
        </div>
      ) : (
        <div className="space-y-4">
          {[...displayedJobs]
            .map((job) => ({
              job,
              classified: classifyServiceJobForCustomer({
                job,
                bids: bidsByJob[job.jobId] || [],
                quotes: quotesByJob[job.jobId] || [],
                chatSummary: chatUnreadByJob[job.jobId],
                hasLocalSubmittedTxn: Boolean(submittedTxnByJob[job.jobId]),
              }),
            }))
            .sort((a, b) => compareClassifiedCustomerBookings(a.classified, b.classified))
            .map(({ job, classified }) => {
            const bids = bidsByJob[job.jobId] || [];
            const quotes = quotesByJob[job.jobId] || [];
            const otps = otpsByJob[job.jobId];
            const isEscrowActive = isJobEscrowConfirmed(job);
            const isOfferAcceptedAwaitingPayment = isJobOfferAcceptedAwaitingPayment(job);
            const isJobAwaitingVerification =
              isJobAdvanceAwaitingVerification(job) || Boolean(submittedTxnByJob[job.jobId]);
            const bidLockCountdown = formatCountdown(job.bidLockExpiresAt);
            const autoReleaseCountdown = formatCountdown(job.autoReleaseAt);
            const escrowSplit = getJobEscrowBreakdownAmounts(job);
            const categoryLabel = getJobCategoryDisplayName(
              job.subCategoryId,
              job.subCategoryTitle,
              isUr
            );
            const postedAgo = formatTimeAgo(job.createdAt, isUr);
            const isExpired = isServiceJobMarkedExpired(job);
            const isCancelledJob = job.status === 'cancelled';
            const canCancelJob =
              job.status === 'open_for_bids' &&
              !isExpired &&
              bids.length === 0 &&
              (job.bidsCount ?? 0) === 0;
            const canDeleteJob =
              isCancelledJob ||
              ((job.status === 'open_for_bids' || isExpired) &&
                bids.length === 0 &&
                (job.bidsCount ?? 0) === 0);
            const canCancelOrDelete = canCancelJob || canDeleteJob;
            const chatSummary = chatUnreadByJob[job.jobId] || {
              unreadCount: 0,
              pendingOffersCount: 0,
              totalMessagesCount: 0,
            };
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
            const effectiveBidsCount = Math.max(
              bids.length,
              job.bidsCount || 0,
              chatSummary.pendingOffersCount || 0,
              hasPartnerRateOffer ? 1 : 0
            );
            const isFixedOfferJob = job.categoryId === 'carwash';
            const partnerNameDisplay =
              (job.workerName || job.acceptedPartnerName || job.partnerName || '').trim();
            const partnerPhoneClean = (job.workerPhone || job.acceptedPartnerPhone || '').trim();
            const partnerWaDigits = partnerPhoneClean.replace(/\D/g, '').replace(/^0/, '92');
            const fullSplit = computeServiceCommissionSplit(
              job.agreedAmount || job.partnerRate || job.baseBidAmount || 0
            );
            const isCompletedStage =
              job.status === 'completed_awaiting_release' || job.status === 'released';

            const isExpanded = Boolean(expandedCardIds[job.jobId]);
            const fullAddressValue =
              escrowDetailsByJob[job.jobId]?.fullAddress ||
              escrowDetailsByJob[job.jobId]?.address ||
              job.fullAddress ||
              job.address;
            const hasExpandableDetails = Boolean(
              job.issueDescription ||
                fullAddressValue ||
                job.voiceNoteUrl ||
                job.photos.length > 0 ||
                job.beforeWorkPhotoUrl ||
                job.afterWorkPhotoUrl
            );
            const isOpenBidsStage =
              job.status === 'open_for_bids' || job.status === 'Pending';

            return (
              <article
                id={`panel-job-card-${job.jobId}`}
                key={job.jobId}
                className="rounded-2xl bg-[#0B0D13] border border-[#D4AF37]/30 p-3.5 sm:p-4 space-y-2.5"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-bold">
                      <span className="text-[#D4AF37] tabular-nums">{job.referenceCode}</span>
                      <span className="text-slate-600">·</span>
                      <span className="text-slate-300">{categoryLabel}</span>
                      <span className="text-slate-600">·</span>
                      <span className="text-[#F4E4B0]">{formatAreaOptionLabel(job.lahoreArea, language)}</span>
                      <span className="text-slate-600">·</span>
                      <span className="text-slate-400 font-medium">{postedAgo}</span>
                    </div>
                    <h3 className="text-sm sm:text-base font-bold text-white mt-0.5 leading-snug">
                      {job.issueTitle}
                    </h3>
                    <p className="text-[11px] text-slate-300 mt-0.5 font-medium tabular-nums">
                      {formatPreferredDateDisplay(job.preferredDate, language)} ·{' '}
                      {formatPreferredTimeDisplay(job.preferredTime, language)}
                      {effectiveBidsCount > 0
                        ? isFixedOfferJob
                          ? ` · ${effectiveBidsCount} ${effectiveBidsCount === 1 ? 'Offer' : 'Offers'}`
                          : isUr
                          ? ` · ${effectiveBidsCount} ${effectiveBidsCount === 1 ? 'Rate' : 'Rates'}`
                          : ` · ${effectiveBidsCount} ${effectiveBidsCount === 1 ? 'Bid' : 'Bids'}`
                        : ''}
                    </p>
                  </div>
                  <div className="text-right shrink-0 space-y-1 flex flex-col items-end">
                    {classified.tier === 1 && classified.newOffersCount > 0 && (
                      <span
                        data-testid={`panel-job-new-offer-badge-${job.jobId}`}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-600 text-white text-[10px] font-extrabold leading-none tabular-nums shadow-sm"
                      >
                        {classified.newOffersCount}{' '}
                        {isUr
                          ? 'Nayi Offer'
                          : classified.newOffersCount === 1
                          ? 'New Offer'
                          : 'New Offers'}
                      </span>
                    )}
                    <span
                      className={`inline-block px-2 py-0.5 rounded-lg border text-[10px] font-bold uppercase ${
                        isExpired
                          ? 'bg-red-950/60 border-red-500/50 text-red-200'
                          : job.status === 'cancelled'
                          ? 'bg-slate-900 border-slate-600 text-slate-300'
                          : isJobAwaitingVerification
                          ? 'bg-amber-950/75 border-amber-400/55 text-amber-200'
                          : isOfferAcceptedAwaitingPayment
                          ? 'bg-amber-950/65 border-[#D4AF37]/60 text-[#F4E4B0]'
                          : isEscrowActive
                          ? 'bg-emerald-950/75 border-emerald-500/50 text-emerald-300'
                          : 'bg-[#131620] border-[#D4AF37]/35 text-[#F4E4B0]'
                      }`}
                    >
                      {formatJobDisplayStatusLabel(
                        {
                          status: job.status,
                          isExpired,
                          isEscrowActive,
                          isOfferAcceptedAwaitingPayment,
                          isAwaitingVerification: isJobAwaitingVerification,
                          hasPartnerRateOffer,
                        },
                        language
                      )}
                    </span>
                    {job.agreedAmount !== undefined && (
                      <p className="text-xs font-extrabold text-[#F4E4B0] tabular-nums">
                        {formatPKR(escrowSplit.totalAmount)}
                      </p>
                    )}
                  </div>
                </div>

                {/* Expandable Details (Description, Address, Voice Note, Photos) */}
                {isExpanded && hasExpandableDetails && (
                  <div className="rounded-xl bg-[#131620] border border-white/10 p-3 space-y-2.5 text-xs">
                    {job.issueDescription && (
                      <p className="text-slate-200 leading-relaxed">{job.issueDescription}</p>
                    )}
                    {fullAddressValue && (
                      <p className="text-[11px] text-slate-200 break-words">
                        <span className="text-slate-400 font-semibold">
                          {isUr ? 'Poora Pata: ' : 'Address: '}
                        </span>
                        {fullAddressValue}
                      </p>
                    )}
                    {(job.agreedAmount !== undefined || escrowSplit.totalAmount > 0) && (() => {
                      const cardAdvanceState: 'pending' | 'submitted' | 'confirmed' =
                        isEscrowActive
                          ? 'confirmed'
                          : isJobAwaitingVerification
                          ? 'submitted'
                          : 'pending';
                      const cardLabels = getEscrowBreakdownLabels(language, cardAdvanceState);
                      return (
                        <div className="rounded-lg bg-[#06070A] border border-white/10 p-2.5 space-y-1.5 text-[11px] tabular-nums">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-slate-300 font-semibold">{cardLabels.totalRate}</span>
                            <span className="text-white font-extrabold">
                              {formatPKR(escrowSplit.totalAmount)}
                            </span>
                          </div>
                          <div className="flex items-start justify-between gap-2 pt-1 border-t border-white/10">
                            <span className="text-[#F4E4B0] font-bold">
                              {cardLabels.advanceTitle}
                              <span className="block text-[10px] font-normal text-slate-400">
                                {cardLabels.advanceSub}
                              </span>
                            </span>
                            <span className="text-[#F4E4B0] font-extrabold shrink-0">
                              {formatPKR(escrowSplit.advance20Online)}
                            </span>
                          </div>
                          <div className="flex items-start justify-between gap-2 pt-1 border-t border-white/10">
                            <span className="text-emerald-300 font-bold">
                              {cardLabels.afterWorkTitle}
                              <span className="block text-[10px] font-normal text-slate-400">
                                {cardLabels.afterWorkSub}
                              </span>
                            </span>
                            <span className="text-emerald-400 font-extrabold shrink-0">
                              {formatPKR(escrowSplit.remaining80AfterWork)}
                            </span>
                          </div>
                          {isOfferAcceptedAwaitingPayment && !isJobAwaitingVerification && (
                          <button
                            type="button"
                            onClick={() => setPaymentModalJob(job)}
                            className="mt-2 w-full min-h-[40px] px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                          >
                            <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                            <span>
                              {getAdvancePayButtonLabel(language, formatPKR(escrowSplit.advance20Online))}
                            </span>
                          </button>
                        )}
                      </div>
                      );
                    })()}
                    {job.voiceNoteUrl && (
                      <div className="rounded-lg bg-[#0B0D13] border border-[#D4AF37]/30 p-2 flex flex-wrap items-center gap-2">
                        <Mic className="w-3.5 h-3.5 text-[#D4AF37] shrink-0" />
                        <span className="text-[11px] font-bold text-[#F4E4B0]">
                          {isUr ? 'Awaz Paigham' : 'Voice Note'}
                        </span>
                        <audio controls src={job.voiceNoteUrl} className="flex-1 min-w-[160px] h-7" />
                      </div>
                    )}
                    {job.photos.length > 0 && (
                      <div className="flex gap-2 overflow-x-auto pb-1">
                        {job.photos.map((url, idx) => (
                          <button
                            key={`${job.jobId}-p-${idx}`}
                            type="button"
                            onClick={() =>
                              setLightbox({
                                url,
                                caption: isUr
                                  ? `Kaam Photo ${idx + 1} / ${job.photos.length}`
                                  : `Issue Photo ${idx + 1} of ${job.photos.length}`,
                              })
                            }
                            className="w-16 h-16 rounded-lg overflow-hidden border border-[#D4AF37]/35 hover:border-[#D4AF37] shrink-0 cursor-pointer group"
                            aria-label={isUr ? `Photo ${idx + 1} bara dekhein` : `View photo ${idx + 1}`}
                          >
                            <img
                              src={url}
                              alt={`Issue ${idx + 1}`}
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover transition-transform group-hover:scale-105"
                            />
                          </button>
                        ))}
                      </div>
                    )}
                    {(job.beforeWorkPhotoUrl || job.afterWorkPhotoUrl) && (
                      <div className="grid grid-cols-2 gap-2.5 pt-1">
                        {job.beforeWorkPhotoUrl && (
                          <div className="space-y-1">
                            <span className="text-[10px] font-bold text-slate-300">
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
                              className="w-full h-24 rounded-lg overflow-hidden border border-white/15 hover:border-[#D4AF37] cursor-pointer block"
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
                            <span className="text-[10px] font-bold text-emerald-300">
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
                              className="w-full h-24 rounded-lg overflow-hidden border border-emerald-500/40 hover:border-emerald-400 cursor-pointer block"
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
                  </div>
                )}

                {/* Compact Action Row: Chat & Offers + View Details + Cancel/Delete */}
                <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-white/10">
                  {job.status !== 'cancelled' &&
                    job.status !== 'released' &&
                    !isExpired &&
                    (bids.length > 0 ||
                      (job.bidsCount || 0) > 0 ||
                      Boolean(job.partnerRate && job.partnerRate > 0) ||
                      Boolean(job.workerId || job.acceptedPartnerUid) ||
                      chatSummary.pendingOffersCount > 0 ||
                      chatSummary.unreadCount > 0) && (
                      <button
                        type="button"
                        onClick={() => setChatJob(job)}
                        className="min-h-[38px] px-3.5 rounded-xl bg-[#D4AF37] hover:bg-[#E5C76B] text-[#09090B] text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <MessageCircle className="w-4 h-4" />
                        <span>{isUr ? 'Chat aur Offers Kholein' : 'Chat & Offers'}</span>
                        {chatSummary.pendingOffersCount > 0 && (
                          <span className="px-1.5 py-0.5 rounded-full bg-emerald-600 text-white text-[10px] font-extrabold tabular-nums">
                            {chatSummary.pendingOffersCount}
                          </span>
                        )}
                        {chatSummary.unreadCount > 0 && (
                          <span className="px-1.5 py-0.5 rounded-full bg-red-600 text-white text-[10px] font-extrabold tabular-nums">
                            {chatSummary.unreadCount}
                          </span>
                        )}
                      </button>
                    )}

                  {hasExpandableDetails && (
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedCardIds((prev) => ({
                          ...prev,
                          [job.jobId]: !prev[job.jobId],
                        }))
                      }
                      className="min-h-[38px] px-3 rounded-xl bg-[#131620] border border-white/15 hover:border-[#D4AF37]/40 text-xs font-bold text-[#F4E4B0] inline-flex items-center gap-1 cursor-pointer"
                    >
                      {isExpanded ? (
                        <>
                          <ChevronUp className="w-3.5 h-3.5" />
                          <span>{isUr ? 'Chhupayein' : 'Hide Details'}</span>
                        </>
                      ) : (
                        <>
                          <ChevronDown className="w-3.5 h-3.5" />
                          <span>{isUr ? 'Tafseel' : 'View Details'}</span>
                        </>
                      )}
                    </button>
                  )}

                  {canCancelOrDelete && (
                    <div className="ml-auto space-y-1">
                      <div className="flex items-center justify-end gap-1.5">
                        {canCancelJob && (
                          <button
                            type="button"
                            disabled={busyId === job.jobId}
                            onClick={() =>
                              void runAction(
                                job.jobId,
                                () => customerCancelOpenJob(job.jobId),
                                isUr ? 'Job cancel kar di gayi.' : 'Job cancelled.',
                                job.jobId
                              )
                            }
                            className="min-h-[34px] px-2.5 py-1 rounded-lg border border-amber-400/50 text-amber-200 hover:bg-amber-950/50 text-[11px] font-bold cursor-pointer disabled:opacity-50"
                          >
                            {isUr ? 'Mansookh' : 'Cancel'}
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={busyId === job.jobId}
                          onClick={() =>
                            void runAction(
                              job.jobId,
                              async () => {
                                const res = await customerDeleteOpenJob(job.jobId);
                                if (res === 'deleted') {
                                  setJobs((prev) =>
                                    prev.filter((j) => j.jobId !== job.jobId)
                                  );
                                }
                              },
                              isUr ? 'Job delete kar di gayi.' : 'Job deleted.',
                              job.jobId
                            )
                          }
                          className="min-h-[34px] px-2.5 py-1 rounded-lg border border-red-500/60 text-red-200 hover:bg-red-950/60 text-[11px] font-bold cursor-pointer disabled:opacity-50"
                        >
                          {isUr ? 'Delete Karein' : 'Delete'}
                        </button>
                      </div>
                      <p className="text-[10px] text-slate-400 text-right leading-snug">
                        {canCancelJob
                          ? isUr
                            ? 'Cancel: record rahega · Delete: hamesha ke liye hat jayegi'
                            : 'Cancel: keeps record · Delete: removes permanently'
                          : isUr
                          ? 'Delete: booking hamesha ke liye hat jayegi'
                          : 'Delete: removes permanently'}
                      </p>
                    </div>
                  )}
                </div>

                {/* Stage 1: Open Bids */}
                {isOpenBidsStage && (
                  <div className="space-y-2 pt-2 border-t border-white/10">
                    <p className="text-[11px] font-bold text-[#F4E4B0]">
                      {isFixedOfferJob
                        ? `Verified Partner Offers (${effectiveBidsCount})`
                        : isUr
                        ? `Tasdeeq Shuda Partner Bids (${effectiveBidsCount})`
                        : `Verified Partner Bids (${effectiveBidsCount})`}
                    </p>
                    {errorByJob[job.jobId] && (
                      <div
                        role="alert"
                        className="p-2.5 rounded-xl bg-red-950/80 border border-red-500/70 text-xs font-semibold text-red-100"
                      >
                        {errorByJob[job.jobId]}
                      </div>
                    )}
                    {bids.length === 0 ? (
                      effectiveBidsCount > 0 ? (
                        <div className="w-full px-3.5 py-2.5 rounded-xl bg-[#131620] border border-[#D4AF37]/40 text-xs font-semibold text-[#F4E4B0]">
                          {isUr
                            ? `${effectiveBidsCount} Partner Offer aayi hai — upar "Chat aur Offers Kholein" dabayein`
                            : `${effectiveBidsCount} Partner Offer(s) received — tap "Chat & Offers" above to review`}
                        </div>
                      ) : (
                        <p className="text-[11px] text-slate-400">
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
                          className="rounded-xl bg-[#131620] border border-white/10 p-2.5 space-y-2"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="text-xs font-bold text-white">
                                  {bid.partnerDisplayName}
                                </span>
                                {bid.partnerVerified && <VerifiedBadge language={language} />}
                                <span className="text-[11px] text-amber-300 font-semibold tabular-nums">
                                  ★ {bid.partnerRating.toFixed(1)} ({bid.partnerReviewsCount})
                                </span>
                              </div>
                              <p className="text-[11px] text-slate-300 truncate">
                                {isUr ? 'Aane ka waqt' : 'Visit'}: {bid.visitTime}
                                {bid.note ? ` · "${bid.note}"` : ''}
                              </p>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              <span className="text-sm font-extrabold text-[#F4E4B0] tabular-nums">
                                {formatPKR(bid.bidAmount)}
                              </span>
                              {bid.status === 'accepted' ? (
                                <span className="px-2.5 py-1 rounded-lg bg-emerald-950/90 border border-emerald-500/50 text-emerald-300 text-[11px] font-extrabold">
                                  {isUr ? 'Manzoor Shuda' : 'Accepted'}
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  disabled={busyId === bid.bidId}
                                  onClick={() =>
                                    void runAction(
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
                                        setJobs((prev) =>
                                          prev.map((item) =>
                                            item.jobId === job.jobId ? acceptedJob : item
                                          )
                                        );
                                        setPaymentModalJob(acceptedJob);
                                      },
                                      isUr
                                        ? 'Aap ne offer accept kar liya hai! Ab 20% advance payment submit karein.'
                                        : 'Offer accepted! Please submit your 20% advance payment.',
                                      job.jobId
                                    )
                                  }
                                  className="min-h-[34px] px-3 py-1 rounded-xl bg-[#D4AF37] hover:bg-[#E5C76B] text-[#09090B] text-xs font-extrabold cursor-pointer disabled:opacity-60"
                                >
                                  {busyId === bid.bidId
                                    ? isUr
                                      ? 'Accept ho raha hai...'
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
                            <div className="rounded-lg bg-[#06070A] border border-white/10 p-2.5 space-y-1.5 text-[11px] tabular-nums">
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-slate-300 font-semibold">{breakdownLabels.totalRate}</span>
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
                                <span className="text-slate-300 font-semibold">{submittedLabels.totalRate}</span>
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
                            <span className="text-xs font-extrabold text-amber-300 tabular-nums">
                              {isUr ? 'Lock Waqt:' : 'Lock Timer:'} {bidLockCountdown}
                            </span>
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
                            <span className="text-slate-300 font-semibold">{breakdownLabels.totalRate}</span>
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
                            {getAdvancePayButtonLabel(language, formatPKR(escrowSplit.advance20Online))}
                          </span>
                        </button>
                      </div>
                      );
                    })()}
                  </div>
                )}

                {/* Escrow Active: Call/WhatsApp Worker + Masked Chat + OTPs + Revised Quotes + Breakup */}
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
                            `Salam ${partnerNameDisplay || 'Partner'}, regarding LahoreTask job ${job.referenceCode}.`
                          )}`}
                          target="_blank"
                          rel="noreferrer"
                          className="w-full min-h-[40px] px-3 rounded-xl bg-[#25D366] hover:bg-[#20ba5a] text-black text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer"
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
                          ? `Assalam o Alaikum LahoreTask Support, job ${job.referenceCode} ke baray mein madad chahiye.`
                          : `Hello LahoreTask Support, inquiry about job ${job.referenceCode}.`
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

                    {/* Customer 4-Digit In-App OTPs */}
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
                              {isUr ? 'Kaam Shuru OTP' : 'Start Job OTP'}
                            </span>
                            <button
                              type="button"
                              aria-pressed={isStartRevealed}
                              aria-label={
                                isStartRevealed
                                  ? isUr
                                    ? 'Start OTP chhupayein'
                                    : 'Hide Start Job OTP'
                                  : isUr
                                  ? 'Start OTP dekhein'
                                  : 'Tap to reveal Start Job OTP'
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
                                {isUr ? 'Verified — Kaam Shuru' : 'Verified — Job Started'}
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
                              {isUr ? 'Kaam Mukammal OTP' : 'Complete Job OTP'}
                            </span>
                            <button
                              type="button"
                              aria-pressed={isCompleteRevealed}
                              aria-label={
                                isCompleteRevealed
                                  ? isUr
                                    ? 'Completion OTP chhupayein'
                                    : 'Hide Complete Job OTP'
                                  : isUr
                                  ? 'Completion OTP dekhein'
                                  : 'Tap to reveal Complete Job OTP'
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

                    {/* Pending Revised Quotes */}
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
                              ? 'Confirm hone ke baad rate lock ho jata hai — rate, commission aur payout tabdeel nahi ho sakte.'
                              : 'Rate is locked after Confirmed. Agreed rate, commission & payout cannot be changed.'}
                          </p>
                        )}
                      </div>
                    ))}

                    {/* Before & After Work Photos moved inside View Details */}

                    {/* 24-Hour Auto-Release Countdown + Confirm / Dispute */}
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
                            disabled={busyId === job.jobId}
                            onClick={() =>
                              void runAction(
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
                                  setJobs((prev) =>
                                    prev.map((item) =>
                                      item.jobId === job.jobId ? releasedJob : item
                                    )
                                  );
                                  if (!releasedJob.customerRating && !releasedJob.feedbackSubmittedAt) {
                                    setReleaseSuccessJob(releasedJob);
                                  }
                                },
                                '',
                                job.jobId
                              )
                            }
                            className="min-h-[42px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold cursor-pointer inline-flex items-center gap-1.5"
                          >
                            {busyId === job.jobId && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                            <span>
                              {isUr ? 'Confirm Karein aur Payment Release Karein' : 'Confirm & Release Payment'}
                            </span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setShowDisputeJobId(job.jobId)}
                            className="min-h-[42px] px-4 py-2 rounded-xl bg-red-600/20 border border-red-500/45 text-red-200 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                          >
                            <AlertTriangle className="w-4 h-4" />
                            <span>{isUr ? 'Shikayat Darj Karein' : 'Raise Dispute (Support)'}</span>
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Dispute Form */}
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
                          disabled={busyId === job.jobId}
                          onClick={() =>
                            void runAction(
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
                          {busyId === job.jobId && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                          <span>{isUr ? 'Escrow Hold Karein aur Admin Ko Bhejein' : 'Hold Escrow & Send to Admin'}</span>
                        </button>
                      </div>
                    )}

                    {/* Rating & Review after completion */}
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
                                setRatingByJob((prev) => ({ ...prev, [job.jobId]: star }))
                              }
                              className="cursor-pointer p-1"
                            >
                              <Star
                                className={`w-5 h-5 ${
                                  (ratingByJob[job.jobId] || 0) >= star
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
                          value={reviewByJob[job.jobId] || ''}
                          onChange={(e) =>
                            setReviewByJob((prev) => ({ ...prev, [job.jobId]: e.target.value }))
                          }
                          className="w-full min-h-[38px] px-3 rounded-lg bg-[#0B0D13] border border-white/15 text-xs text-white"
                        />
                        <button
                          type="button"
                          disabled={!ratingByJob[job.jobId] || busyId === job.jobId}
                          onClick={() => {
                            const selectedStars = ratingByJob[job.jobId] || 0;
                            const cleanReview = (reviewByJob[job.jobId] || '').trim().slice(0, 400);
                            if (selectedStars < 1) return;
                            const successMsg = isUr
                              ? 'Shukriya! Aap ki rating jama ho gayi.'
                              : 'Thank you! Your rating has been submitted.';
                            void runAction(
                              job.jobId,
                              async () => {
                                await customerRateCompletedJob(
                                  job.jobId,
                                  selectedStars,
                                  cleanReview
                                );
                                const submittedAt = new Date().toISOString();
                                setJobs((prev) =>
                                  prev.map((item) =>
                                    item.jobId === job.jobId
                                      ? {
                                          ...item,
                                          customerRating: selectedStars,
                                          customerReview: cleanReview,
                                          feedbackSubmittedAt: submittedAt,
                                        }
                                      : item
                                  )
                                );
                                setRatingToast(successMsg);
                              },
                              successMsg,
                              job.jobId
                            );
                          }}
                          className="min-h-[38px] px-4 rounded-lg bg-[#D4AF37] text-[#09090B] text-xs font-extrabold cursor-pointer disabled:opacity-40 inline-flex items-center gap-1.5"
                        >
                          {busyId === job.jobId && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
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
          })}
        </div>
      )}

      <PostJobRequestModal
        isOpen={isPostOpen}
        currentUser={currentUser}
        language={language}
        onClose={() => setIsPostOpen(false)}
        onRequireLogin={onRequireLogin}
        onCreated={(created) => {
          onJobPosted?.(created);
          setInfoMsg(
            isUr
              ? `Aap ka kaam (${created.referenceCode}) save ho kar confirm ho gaya! Verified Partners rate bhej sakte hain.`
              : `Job (${created.referenceCode}) verified and saved in Firestore! Verified Partners can now submit rates.`
          );
        }}
      />

      {chatJob && currentUser && (
        <MaskedJobChatModal
          isOpen={Boolean(chatJob)}
          job={displayedJobs.find((j) => j.jobId === chatJob.jobId) || chatJob}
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
            setJobs((prev) =>
              prev.map((item) => (item.jobId === updatedJob.jobId ? updatedJob : item))
            );
          }}
          onOpenPayment={(updatedJob) => {
            setJobs((prev) =>
              prev.map((item) => (item.jobId === updatedJob.jobId ? updatedJob : item))
            );
            setChatJob(null);
            setPaymentModalJob(updatedJob);
          }}
        />
      )}

      <JobEscrowPaymentModal
        isOpen={Boolean(paymentModalJob)}
        job={
          paymentModalJob
            ? displayedJobs.find((j) => j.jobId === paymentModalJob.jobId) || paymentModalJob
            : null
        }
        language={language}
        onClose={() => setPaymentModalJob(null)}
        onPaymentSubmitted={(updatedJob) => {
          setSubmittedTxnByJob((prev) => ({ ...prev, [updatedJob.jobId]: true }));
          setJobs((prev) =>
            prev.map((item) => (item.jobId === updatedJob.jobId ? updatedJob : item))
          );
          setInfoMsg(
            isUr
              ? 'Payment tasdeeq baqi hai! Admin tasdeeq ke baad booking confirm hogi.'
              : 'Payment Verification Pending! Booking will confirm after Admin verifies your TXN ID.'
          );
        }}
      />

      <JobReleaseSuccessModal
        job={
          releaseSuccessJob
            ? displayedJobs.find((j) => j.jobId === releaseSuccessJob.jobId) || releaseSuccessJob
            : null
        }
        language={language}
        onClose={() => setReleaseSuccessJob(null)}
        onRated={(jobId, rating, review, submittedAt) => {
          setJobs((prev) =>
            prev.map((item) =>
              item.jobId === jobId
                ? {
                    ...item,
                    status: 'released',
                    escrowStatus: 'released',
                    customerRating: rating,
                    customerReview: review,
                    feedbackSubmittedAt: submittedAt,
                  }
                : item
            )
          );
          const successMsg = isUr
            ? 'Shukriya! Aap ki rating jama ho gayi.'
            : 'Thank you! Your rating has been submitted.';
          setInfoMsg(successMsg);
          setRatingToast(successMsg);
          setReleaseSuccessJob(null);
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
    </section>
  );
};
