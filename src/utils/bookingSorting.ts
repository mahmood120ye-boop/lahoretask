import { BookingRecord } from '../types';
import {
  isRateSentStatus,
  ServiceJobBid,
  ServiceJobRequest,
  ServiceJobRevisedQuote,
} from '../types/jobs';
import type { JobChatUnreadSummary } from '../services/jobsService';
import {
  isJobAdvanceAwaitingVerification,
  isJobEscrowConfirmed,
  isJobOfferAcceptedAwaitingPayment,
  isJobPaymentRejected,
} from '../services/jobsService';
import {
  extractIsoDateFromLabel,
  isFixedBookingMarkedExpired,
  isServiceJobMarkedExpired,
  isUrgentTimeSlot,
  parseSlotStartMinutes,
} from './handymanAutoDetect';

/**
 * Customer Bookings sorting tiers (1 = top priority, 5 = bottom):
 * 1: New bid / offer waiting for customer decision (newest offer first)
 * 2: Advance payment waiting to be paid (latest activity first)
 * 3: Confirmed / active upcoming bookings (nearest scheduled date/time first)
 * 4: Pending bookings with no bids yet (newest activity first)
 * 5: Completed and Cancelled / Expired at the bottom (newest activity first)
 */
export type CustomerBookingPriorityTier = 1 | 2 | 3 | 4 | 5;

export type CustomerBookingsFilterTab =
  | 'Action Needed'
  | 'Upcoming'
  | 'Completed'
  | 'All';

export function parseTimeMs(value?: string | null): number {
  if (!value) return 0;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : 0;
}

/**
 * Parses a booking/job's scheduled start date + time in Asia/Karachi (UTC+5) to UTC ms.
 * Returns Number.MAX_SAFE_INTEGER if no parseable date exists so dateless items sort after
 * concrete nearest-upcoming visits.
 */
export function getScheduledStartMs(
  dateStr?: string | null,
  timeStr?: string | null,
  createdAt?: string | null
): number {
  const isoDate = extractIsoDateFromLabel(dateStr);
  if (!isoDate) return Number.MAX_SAFE_INTEGER;
  const [y, m, d] = isoDate.split('-').map(Number);
  if (!y || !m || !d) return Number.MAX_SAFE_INTEGER;

  if (isUrgentTimeSlot(timeStr)) {
    const createdMs = parseTimeMs(createdAt);
    if (createdMs > 0) return createdMs;
    return Date.UTC(y, m - 1, d, 9, 0) - 5 * 60 * 60 * 1000;
  }

  const startMin = parseSlotStartMinutes(timeStr);
  const effectiveMin = startMin !== null ? startMin : 23 * 60 + 59;
  return Date.UTC(y, m - 1, d, 0, effectiveMin) - 5 * 60 * 60 * 1000;
}

export interface ServiceJobSortInput {
  job: ServiceJobRequest;
  bids?: ServiceJobBid[];
  quotes?: ServiceJobRevisedQuote[];
  chatSummary?: JobChatUnreadSummary;
  hasLocalSubmittedTxn?: boolean;
}

export function getServiceJobLastActivityMs(input: ServiceJobSortInput): number {
  const { job, bids = [], quotes = [], chatSummary } = input;
  let maxMs = Math.max(
    parseTimeMs(job.updatedAt),
    parseTimeMs(job.createdAt),
    parseTimeMs(job.escrowPaidAt),
    parseTimeMs(job.afterWorkUploadedAt),
    parseTimeMs(job.completeOtpVerifiedAt),
    parseTimeMs(job.releasedAt),
    parseTimeMs(job.feedbackSubmittedAt),
    chatSummary?.latestActivityAtMs || 0,
    chatSummary?.latestOfferAtMs || 0
  );
  for (const bid of bids) {
    const bMs = Math.max(parseTimeMs(bid.updatedAt), parseTimeMs(bid.createdAt));
    if (bMs > maxMs) maxMs = bMs;
  }
  for (const quote of quotes) {
    const qMs = Math.max(parseTimeMs(quote.updatedAt), parseTimeMs(quote.createdAt));
    if (qMs > maxMs) maxMs = qMs;
  }
  return maxMs;
}

export function getFixedBookingLastActivityMs(booking: BookingRecord): number {
  return Math.max(
    parseTimeMs(booking.workerUpdatedAt),
    parseTimeMs(booking.feedbackSubmittedAt),
    parseTimeMs(booking.createdAt)
  );
}

export function countPendingOffersForServiceJob(input: ServiceJobSortInput): number {
  const { job, bids = [], chatSummary, hasLocalSubmittedTxn = false } = input;
  const st = String(job.status || '').trim().toLowerCase();
  if (
    st === 'cancelled' ||
    st === 'released' ||
    st === 'completed_awaiting_release' ||
    st === 'completed' ||
    st === 'disputed' ||
    isServiceJobMarkedExpired(job)
  ) {
    return 0;
  }
  const isEscrowActive = isJobEscrowConfirmed(job);
  const isOfferAcceptedAwaitingPayment = isJobOfferAcceptedAwaitingPayment(job);
  const isAwaitingVerification =
    isJobAdvanceAwaitingVerification(job) || hasLocalSubmittedTxn;
  if (
    isEscrowActive ||
    isOfferAcceptedAwaitingPayment ||
    isAwaitingVerification ||
    st === 'bid_accepted_awaiting_escrow' ||
    st === 'escrow_confirmed' ||
    st === 'in_progress' ||
    st === 'confirmed'
  ) {
    return 0;
  }

  const pendingBidsCount = bids.filter((b) => b.status === 'pending').length;
  const chatPendingCount = chatSummary?.pendingOffersCount || 0;
  const hasPartnerRateOffer =
    typeof job.partnerRate === 'number' && job.partnerRate > 0;
  const recordedBidsCount = job.bidsCount || 0;

  const total = Math.max(
    pendingBidsCount,
    chatPendingCount,
    hasPartnerRateOffer ? 1 : 0,
    recordedBidsCount
  );
  if (total > 0) return total;
  return isRateSentStatus(job.status) ? 1 : 0;
}

export function getServiceJobLatestOfferMs(input: ServiceJobSortInput): number {
  const { job, bids = [], chatSummary } = input;
  let maxMs = chatSummary?.latestOfferAtMs || 0;
  for (const bid of bids) {
    if (bid.status === 'pending') {
      const bMs = Math.max(parseTimeMs(bid.updatedAt), parseTimeMs(bid.createdAt));
      if (bMs > maxMs) maxMs = bMs;
    }
  }
  if (maxMs > 0) return maxMs;
  return getServiceJobLastActivityMs(input);
}

export interface CustomerClassifiedBooking {
  tier: CustomerBookingPriorityTier;
  isCompleted: boolean;
  isCancelledOrExpired: boolean;
  isActionNeeded: boolean;
  isPaymentDue: boolean;
  newOffersCount: number;
  lastActivityMs: number;
  latestOfferMs: number;
  scheduledStartMs: number;
  hasRejectedPayment: boolean;
}

export function classifyServiceJobForCustomer(
  input: ServiceJobSortInput,
  nowMs: number = Date.now()
): CustomerClassifiedBooking {
  const { job, hasLocalSubmittedTxn = false } = input;
  const st = String(job.status || '').trim().toLowerCase();
  const isCompleted =
    st === 'released' || st === 'completed_awaiting_release' || st === 'completed';
  const isExpired = isServiceJobMarkedExpired(job, nowMs);
  const isCancelled = st === 'cancelled';
  const lastActivityMs = getServiceJobLastActivityMs(input);
  const scheduledStartMs = getScheduledStartMs(
    job.preferredDate,
    job.preferredTime,
    job.createdAt
  );

  if (isCompleted) {
    return {
      tier: 5,
      isCompleted: true,
      isCancelledOrExpired: false,
      isActionNeeded: false,
      isPaymentDue: false,
      newOffersCount: 0,
      lastActivityMs,
      latestOfferMs: 0,
      scheduledStartMs,
      hasRejectedPayment: false,
    };
  }

  if (isCancelled || isExpired) {
    return {
      tier: 5,
      isCompleted: false,
      isCancelledOrExpired: true,
      isActionNeeded: false,
      isPaymentDue: false,
      newOffersCount: 0,
      lastActivityMs,
      latestOfferMs: 0,
      scheduledStartMs,
      hasRejectedPayment: false,
    };
  }

  const isEscrowActive = isJobEscrowConfirmed(job);
  const isAwaitingVerification =
    isJobAdvanceAwaitingVerification(job) || hasLocalSubmittedTxn;
  const isOfferAcceptedAwaitingPayment = isJobOfferAcceptedAwaitingPayment(job);

  // Tier 2: Advance payment waiting to be paid (offer accepted, no TID awaiting verification yet)
  if (isOfferAcceptedAwaitingPayment && !isEscrowActive && !isAwaitingVerification) {
    return {
      tier: 2,
      isCompleted: false,
      isCancelledOrExpired: false,
      isActionNeeded: true,
      isPaymentDue: true,
      newOffersCount: 0,
      lastActivityMs,
      latestOfferMs: 0,
      scheduledStartMs,
      hasRejectedPayment: isJobPaymentRejected(job),
    };
  }

  // Tier 3: Confirmed / verified / in-progress / awaiting admin verification / disputed upcoming visits
  if (isEscrowActive || isAwaitingVerification || st === 'disputed') {
    return {
      tier: 3,
      isCompleted: false,
      isCancelledOrExpired: false,
      isActionNeeded: false,
      isPaymentDue: false,
      newOffersCount: 0,
      lastActivityMs,
      latestOfferMs: 0,
      scheduledStartMs,
      hasRejectedPayment: false,
    };
  }

  // Tier 1: New bid / offer waiting for customer decision
  const newOffersCount = countPendingOffersForServiceJob(input);
  if (newOffersCount > 0) {
    return {
      tier: 1,
      isCompleted: false,
      isCancelledOrExpired: false,
      isActionNeeded: true,
      isPaymentDue: false,
      newOffersCount,
      lastActivityMs,
      latestOfferMs: getServiceJobLatestOfferMs(input),
      scheduledStartMs,
      hasRejectedPayment: false,
    };
  }

  // Tier 4: Pending booking with no bids yet
  return {
    tier: 4,
    isCompleted: false,
    isCancelledOrExpired: false,
    isActionNeeded: false,
    isPaymentDue: false,
    newOffersCount: 0,
    lastActivityMs,
    latestOfferMs: 0,
    scheduledStartMs,
    hasRejectedPayment: false,
  };
}

export function classifyFixedBookingForCustomer(
  booking: BookingRecord,
  nowMs: number = Date.now()
): CustomerClassifiedBooking {
  const st = String(booking.status || '').trim().toLowerCase();
  const isCompleted = st === 'completed';
  const isExpired = isFixedBookingMarkedExpired(booking, nowMs);
  const isCancelled = st === 'cancelled';
  const lastActivityMs = getFixedBookingLastActivityMs(booking);
  const scheduledStartMs = getScheduledStartMs(
    booking.date,
    booking.timeSlot,
    booking.createdAt
  );

  if (isCompleted) {
    return {
      tier: 5,
      isCompleted: true,
      isCancelledOrExpired: false,
      isActionNeeded: false,
      isPaymentDue: false,
      newOffersCount: 0,
      lastActivityMs,
      latestOfferMs: 0,
      scheduledStartMs,
      hasRejectedPayment: false,
    };
  }

  if (isCancelled || isExpired) {
    return {
      tier: 5,
      isCompleted: false,
      isCancelledOrExpired: true,
      isActionNeeded: false,
      isPaymentDue: false,
      newOffersCount: 0,
      lastActivityMs,
      latestOfferMs: 0,
      scheduledStartMs,
      hasRejectedPayment: false,
    };
  }

  // Fixed booking needing advance payment sent (Direct Transfer selected, still Pending, no TID)
  const isAdvanceTransferPending =
    booking.paymentMethod === 'Direct Transfer to Admin JazzCash/EasyPaisa' &&
    booking.paymentStatus === 'Pending' &&
    !String(booking.transactionId || '').trim();

  if (isAdvanceTransferPending) {
    return {
      tier: 2,
      isCompleted: false,
      isCancelledOrExpired: false,
      isActionNeeded: true,
      isPaymentDue: true,
      newOffersCount: 0,
      lastActivityMs,
      latestOfferMs: 0,
      scheduledStartMs,
      hasRejectedPayment: false,
    };
  }

  // Tier 3: Confirmed / Cash on Arrival / Awaiting verification upcoming visit
  return {
    tier: 3,
    isCompleted: false,
    isCancelledOrExpired: false,
    isActionNeeded: false,
    isPaymentDue: false,
    newOffersCount: 0,
    lastActivityMs,
    latestOfferMs: 0,
    scheduledStartMs,
    hasRejectedPayment: false,
  };
}

export function compareClassifiedCustomerBookings(
  a: CustomerClassifiedBooking,
  b: CustomerClassifiedBooking
): number {
  if (a.tier !== b.tier) return a.tier - b.tier;

  // Tier 1: Newest offer / latest activity first
  if (a.tier === 1) {
    const offerDiff = b.latestOfferMs - a.latestOfferMs;
    if (offerDiff !== 0) return offerDiff;
    return b.lastActivityMs - a.lastActivityMs;
  }

  // Tier 2: Rejected payments first, then latest activity first
  if (a.tier === 2) {
    if (a.hasRejectedPayment !== b.hasRejectedPayment) {
      return a.hasRejectedPayment ? -1 : 1;
    }
    return b.lastActivityMs - a.lastActivityMs;
  }

  // Tier 3: Confirmed upcoming bookings -> nearest scheduled date/time first, tie-break by latest activity
  if (a.tier === 3) {
    if (a.scheduledStartMs !== b.scheduledStartMs) {
      return a.scheduledStartMs - b.scheduledStartMs;
    }
    return b.lastActivityMs - a.lastActivityMs;
  }

  // Tier 4 & Tier 5: Latest activity / newest first
  return b.lastActivityMs - a.lastActivityMs;
}

export function matchesCustomerBookingsFilterTab(
  c: CustomerClassifiedBooking,
  tab: CustomerBookingsFilterTab
): boolean {
  if (tab === 'All') return true;
  if (tab === 'Action Needed') return c.tier === 1 || c.tier === 2;
  if (tab === 'Upcoming') return c.tier >= 1 && c.tier <= 4;
  if (tab === 'Completed') return c.isCompleted;
  return true;
}

export interface CustomerActionCountParams {
  bookings: BookingRecord[];
  handymanJobs: ServiceJobRequest[];
  bidsByJob?: Record<string, ServiceJobBid[]>;
  quotesByJob?: Record<string, ServiceJobRevisedQuote[]>;
  chatSummaryByJob?: Record<string, JobChatUnreadSummary>;
  pendingChatOffersByJob?: Record<string, number>;
  submittedTxnByJob?: Record<string, boolean>;
  nowMs?: number;
}

/**
 * Single shared source of truth for Customer "Action" tab count AND
 * TopBar / BottomTabBar Bookings badge count.
 */
export function getCustomerActionCount(params: CustomerActionCountParams): number {
  const {
    bookings,
    handymanJobs,
    bidsByJob = {},
    quotesByJob = {},
    chatSummaryByJob = {},
    pendingChatOffersByJob = {},
    submittedTxnByJob = {},
    nowMs = Date.now(),
  } = params;

  const seenIds = new Set<string>();
  let actionCount = 0;

  for (const job of handymanJobs) {
    const key = `job:${job.jobId}`;
    if (seenIds.has(key)) continue;
    seenIds.add(key);
    const existingChat = chatSummaryByJob[job.jobId];
    const fallbackPending = pendingChatOffersByJob[job.jobId] || 0;
    const chatSummary: JobChatUnreadSummary | undefined =
      existingChat ||
      (fallbackPending > 0
        ? {
            unreadCount: 0,
            latestMessageAtMs: 0,
            pendingOffersCount: fallbackPending,
            latestOfferAtMs: 0,
            latestPendingOfferAmount: 0,
            latestActivityAtMs: 0,
          }
        : undefined);
    const classified = classifyServiceJobForCustomer(
      {
        job,
        bids: bidsByJob[job.jobId] || [],
        quotes: quotesByJob[job.jobId] || [],
        chatSummary,
        hasLocalSubmittedTxn: Boolean(submittedTxnByJob[job.jobId]),
      },
      nowMs
    );
    if (matchesCustomerBookingsFilterTab(classified, 'Action Needed')) {
      actionCount += 1;
    }
  }

  for (const booking of bookings) {
    const key = `booking:${booking.id}`;
    if (seenIds.has(key)) continue;
    seenIds.add(key);
    const classified = classifyFixedBookingForCustomer(booking, nowMs);
    if (matchesCustomerBookingsFilterTab(classified, 'Action Needed')) {
      actionCount += 1;
    }
  }

  return actionCount;
}

/**
 * Worker confirmed upcoming job comparator:
 * In-progress / started jobs needing completion first, then nearest scheduled date/time first,
 * tie-breaking by latest activity descending.
 */
export function compareWorkerConfirmedUpcomingJobs(
  a: ServiceJobRequest,
  b: ServiceJobRequest
): number {
  const rankA = a.status === 'in_progress' ? 0 : 1;
  const rankB = b.status === 'in_progress' ? 0 : 1;
  if (rankA !== rankB) return rankA - rankB;

  const schedA = getScheduledStartMs(a.preferredDate, a.preferredTime, a.createdAt);
  const schedB = getScheduledStartMs(b.preferredDate, b.preferredTime, b.createdAt);
  if (schedA !== schedB) return schedA - schedB;

  return Math.max(parseTimeMs(b.updatedAt), parseTimeMs(b.createdAt)) -
    Math.max(parseTimeMs(a.updatedAt), parseTimeMs(a.createdAt));
}
