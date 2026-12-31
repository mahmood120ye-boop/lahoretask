import { BookingRecord, LanguageMode } from '../types';
import {
  isRateSentStatus,
  ServiceJobRequest,
} from '../types/jobs';
import {
  computeHandymanEscrowAdvance,
  getJobCategoryDisplayName,
  isFixedBookingMarkedExpired,
  isJobTimeExpired,
  isServiceJobMarkedExpired,
} from './handymanAutoDetect';
import { formatPKR } from '../data/services';
import {
  extractPaymentRejectionReason,
  isJobAdvanceAwaitingVerification,
  isJobEscrowConfirmed,
  isJobOfferAcceptedAwaitingPayment,
  isJobPaymentRejected,
  REJECTED_PAYMENT_BANNER_EN,
  REJECTED_PAYMENT_BANNER_UR,
} from '../services/jobsService';

export type CustomerActionKind =
  | 'release_payment'
  | 'payment_rejected'
  | 'booking_confirmed'
  | 'start_otp'
  | 'offers'
  | 'on_the_way'
  | 'rate';

export type CustomerActionTargetModal =
  | 'details'
  | 'otp'
  | 'chat_offers'
  | 'rate';

export interface CustomerActionItem {
  id: string;
  kind: CustomerActionKind;
  priority: 1 | 2 | 3 | 4 | 5;
  source: 'service_job' | 'booking';
  targetId: string;
  referenceCode: string;
  serviceTitle: string;
  partnerName?: string;
  statusLine: string;
  buttonLabel: string;
  targetModal: CustomerActionTargetModal;
  dismissible: boolean;
  sortTimestamp: number;
  offerCount?: number;
}

const DISMISSED_ACTIONS_SESSION_KEY = 'lahoretask_dismissed_actions_v1';

export function readDismissedActionIds(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.sessionStorage.getItem(DISMISSED_ACTIONS_SESSION_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((id): id is string => typeof id === 'string')
      : [];
  } catch {
    return [];
  }
}

export function saveDismissedActionIds(ids: string[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(
      DISMISSED_ACTIONS_SESSION_KEY,
      JSON.stringify(Array.from(new Set(ids)))
    );
  } catch {
    // ignore storage errors
  }
}

function toTimestampMs(value?: string): number {
  if (!value) return 0;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function readOptionalProgress(record: unknown): string {
  if (!record || typeof record !== 'object') return '';
  const val = (record as Record<string, unknown>).workerProgress;
  return typeof val === 'string' ? val.trim() : '';
}

export function getCustomerActionRequiredItems(params: {
  bookings: BookingRecord[];
  handymanJobs: ServiceJobRequest[];
  pendingChatOffersByJob?: Record<string, number>;
  pendingChatOfferAmountsByJob?: Record<string, number>;
  language: LanguageMode;
}): CustomerActionItem[] {
  const {
    bookings,
    handymanJobs,
    pendingChatOffersByJob = {},
    pendingChatOfferAmountsByJob = {},
    language,
  } = params;
  const isUr = language === 'ur';
  const items: CustomerActionItem[] = [];

  for (const job of handymanJobs) {
    const statusRaw = String(job.status || '').trim().toLowerCase();
    const escrowRaw = String(job.escrowStatus || '').trim().toLowerCase();
    const isCancelled = statusRaw === 'cancelled';
    const isDisputed = statusRaw === 'disputed';
    const isReleased = statusRaw === 'released';
    const isCompletedAwaitingRelease = statusRaw === 'completed_awaiting_release';

    if (isCancelled || isDisputed) continue;

    const refCode = job.referenceCode || job.jobId;
    const serviceTitle =
      (job.issueTitle || '').trim() ||
      getJobCategoryDisplayName(job.subCategoryId, job.subCategoryTitle, isUr);
    const partnerName = (
      job.acceptedPartnerName ||
      job.workerName ||
      job.partnerName ||
      ''
    ).trim() || undefined;
    const sortTimestamp = toTimestampMs(
      job.updatedAt || job.afterWorkUploadedAt || job.releasedAt || job.createdAt
    );

    // Priority 1: Work completed awaiting payment release (cannot be dismissed)
    if (isCompletedAwaitingRelease) {
      items.push({
        id: `job:${job.jobId}:release_payment`,
        kind: 'release_payment',
        priority: 1,
        source: 'service_job',
        targetId: job.jobId,
        referenceCode: refCode,
        serviceTitle,
        partnerName,
        statusLine: isUr
          ? 'Kaam mukammal ho gaya — tasdeeq karein aur payment release karein.'
          : 'Work completed — confirm and release payment.',
        buttonLabel: isUr ? 'Tasdeeq aur Release' : 'Confirm & Release',
        targetModal: 'details',
        dismissible: false,
        sortTimestamp,
      });
      continue;
    }

    // Priority 1: Payment rejected by Admin — show clear red banner until customer submits a new TID
    if (isJobPaymentRejected(job)) {
      const reason = extractPaymentRejectionReason(job);
      const baseMsg = isUr ? REJECTED_PAYMENT_BANNER_UR : REJECTED_PAYMENT_BANNER_EN;
      items.push({
        id: `job:${job.jobId}:payment_rejected`,
        kind: 'payment_rejected',
        priority: 1,
        source: 'service_job',
        targetId: job.jobId,
        referenceCode: refCode,
        serviceTitle: isUr ? 'Payment Reject Ho Gayi' : 'Payment Rejected',
        partnerName,
        statusLine: reason
          ? `${baseMsg} (${isUr ? 'Wajah:' : 'Reason:'} ${reason})`
          : baseMsg,
        buttonLabel: isUr ? 'Dobara Advance Bhejein' : 'Resubmit Advance',
        targetModal: 'details',
        dismissible: false,
        sortTimestamp,
      });
      continue;
    }

    // Priority 2: Start OTP needed
    // Strict rule: ONLY when payment is confirmed (escrow held_in_escrow / escrow_confirmed)
    // AND (workerProgress = Arrived OR partner tapped Start Job / requested Start OTP).
    // Never prompt immediately after payment verification or while On the Way / idle.
    const isPaymentConfirmed =
      escrowRaw === 'held_in_escrow' ||
      statusRaw === 'escrow_confirmed' ||
      isJobEscrowConfirmed(job);
    const jobProgressLower = readOptionalProgress(job).toLowerCase();
    const hasArrivedOrStartSignal =
      jobProgressLower === 'arrived' ||
      (statusRaw === 'in_progress' && !job.startOtpVerifiedAt) ||
      (Boolean(job.startOtpAttempt) && !job.startOtpVerifiedAt);

    if (
      isPaymentConfirmed &&
      !isReleased &&
      !job.startOtpVerifiedAt &&
      jobProgressLower !== 'on the way' &&
      hasArrivedOrStartSignal
    ) {
      items.push({
        id: `job:${job.jobId}:start_otp`,
        kind: 'start_otp',
        priority: 2,
        source: 'service_job',
        targetId: job.jobId,
        referenceCode: refCode,
        serviceTitle,
        partnerName,
        statusLine: isUr
          ? 'Partner pahunch gaya hai — kaam shuru karne ke liye Start OTP dein.'
          : 'Partner is ready to start — share your Start OTP.',
        buttonLabel: isUr ? 'Start OTP Dekhein' : 'View Start OTP',
        targetModal: 'otp',
        dismissible: true,
        sortTimestamp,
      });
      continue;
    }

    // Priority 2: Booking Confirmed after Admin verifies 20% advance payment
    if (
      isPaymentConfirmed &&
      !isReleased &&
      !job.startOtpVerifiedAt &&
      jobProgressLower !== 'on the way' &&
      !hasArrivedOrStartSignal
    ) {
      const totalAmt = job.agreedAmount || job.partnerRate || job.baseBidAmount || 0;
      const advSplit = computeHandymanEscrowAdvance(totalAmt);
      const cashAfterWork = formatPKR(advSplit.remaining80AfterWork);
      const confirmedPartner = partnerName || (isUr ? 'Partner' : 'Partner');
      items.push({
        id: `job:${job.jobId}:booking_confirmed`,
        kind: 'booking_confirmed',
        priority: 2,
        source: 'service_job',
        targetId: job.jobId,
        referenceCode: refCode,
        serviceTitle: isUr
          ? `${refCode}, ${confirmedPartner} confirm ho gaya hai`
          : `${refCode}, ${partnerName ? `${partnerName} is confirmed` : 'booking confirmed'}`,
        statusLine: isUr
          ? totalAmt > 0
            ? `Cash ${cashAfterWork} kaam ke baad dein.`
            : 'Aap ki booking confirm ho gayi hai.'
          : totalAmt > 0
          ? `Pay cash ${cashAfterWork} after work.`
          : 'Your booking is confirmed.',
        buttonLabel: isUr ? 'Booking Dekhein' : 'View Booking',
        targetModal: 'details',
        dismissible: true,
        sortTimestamp,
      });
      continue;
    }

    // Priority 3: New offer received / rate_sent with no acceptance yet
    const isOfferAcceptedOrBeyond =
      isPaymentConfirmed ||
      isReleased ||
      isJobOfferAcceptedAwaitingPayment(job) ||
      isJobAdvanceAwaitingVerification(job) ||
      statusRaw === 'bid_accepted_awaiting_escrow' ||
      statusRaw === 'escrow_confirmed' ||
      statusRaw === 'in_progress' ||
      statusRaw === 'confirmed';

    const pendingChatOffers = pendingChatOffersByJob[job.jobId] || 0;
    const hasPartnerRateOffer =
      typeof job.partnerRate === 'number' && job.partnerRate > 0;
    const hasBids = (job.bidsCount || 0) > 0;
    const hasOffers =
      !isOfferAcceptedOrBeyond &&
      !isJobTimeExpired(job) &&
      (isRateSentStatus(job.status) ||
        hasPartnerRateOffer ||
        hasBids ||
        pendingChatOffers > 0);

    if (hasOffers) {
      const offerCount = Math.max(
        pendingChatOffers,
        job.bidsCount || 0,
        hasPartnerRateOffer ? 1 : 0
      );
      const chatOfferAmount = pendingChatOfferAmountsByJob[job.jobId] || 0;
      const latestOfferAmount =
        chatOfferAmount > 0
          ? chatOfferAmount
          : hasPartnerRateOffer
          ? Number(job.partnerRate)
          : 0;
      const formattedAmount =
        latestOfferAmount > 0
          ? `Rs. ${Math.round(latestOfferAmount).toLocaleString('en-PK')}`
          : '';
      const offerTitle = isUr
        ? formattedAmount
          ? `Aap ko nayi offer mili hai: ${formattedAmount}`
          : 'Aap ko nayi offer mili hai'
        : formattedAmount
        ? `You have a new offer: ${formattedAmount}`
        : 'You have a new offer';
      const offerSubtext = isUr
        ? offerCount > 1
          ? `${offerCount} partners ne offers bheji hain`
          : 'Partner ne aap ki booking par offer bheji hai.'
        : offerCount > 1
        ? `${offerCount} partners have sent offers`
        : 'A partner has sent an offer for your booking.';
      items.push({
        id: `job:${job.jobId}:offers`,
        kind: 'offers',
        priority: 3,
        source: 'service_job',
        targetId: job.jobId,
        referenceCode: refCode,
        serviceTitle: offerTitle,
        partnerName,
        statusLine: offerSubtext,
        buttonLabel: isUr ? 'Offers Dekhein' : 'View Offers',
        targetModal: 'chat_offers',
        dismissible: true,
        sortTimestamp,
        offerCount,
      });
      continue;
    }

    // Priority 4 (defensive check if a service job carries workerProgress = On the Way)
    if (
      !isReleased &&
      !isJobTimeExpired(job) &&
      jobProgressLower === 'on the way'
    ) {
      items.push({
        id: `job:${job.jobId}:on_the_way`,
        kind: 'on_the_way',
        priority: 4,
        source: 'service_job',
        targetId: job.jobId,
        referenceCode: refCode,
        serviceTitle,
        partnerName,
        statusLine: isUr
          ? partnerName
            ? `${partnerName} raste mein hai.`
            : 'Partner raste mein hai.'
          : partnerName
          ? `${partnerName} is on the way.`
          : 'Your partner is on the way.',
        buttonLabel: isUr ? 'Booking Dekhein' : 'View Booking',
        targetModal: 'details',
        dismissible: true,
        sortTimestamp,
      });
      continue;
    }

    // Priority 5: Rating pending (job released and customerRating / feedbackSubmittedAt missing)
    const hasJobRating =
      (typeof job.customerRating === 'number' && job.customerRating >= 1) ||
      Boolean(job.feedbackSubmittedAt);
    if (isReleased && !hasJobRating) {
      items.push({
        id: `job:${job.jobId}:rate`,
        kind: 'rate',
        priority: 5,
        source: 'service_job',
        targetId: job.jobId,
        referenceCode: refCode,
        serviceTitle,
        partnerName,
        statusLine: isUr
          ? 'Kaam mukammal ho gaya — partner ko apni rating dein.'
          : 'Job completed — share a rating for your partner.',
        buttonLabel: isUr ? 'Rating Dein' : 'Rate Now',
        targetModal: 'rate',
        dismissible: true,
        sortTimestamp,
      });
    }
  }

  for (const booking of bookings) {
    const statusLower = String(booking.status || '').trim().toLowerCase();
    const refCode = booking.referenceCode || booking.id;
    const serviceTitle = (booking.serviceName || booking.categoryName || '').trim();
    const partnerName = (
      booking.assignedWorker ||
      booking.workerName ||
      ''
    ).trim() || undefined;
    const sortTimestamp = toTimestampMs(
      booking.workerUpdatedAt || booking.createdAt
    );

    // Priority 4: Partner on the way (workerProgress = On the Way)
    if (statusLower === 'upcoming' && booking.workerProgress === 'On the Way') {
      items.push({
        id: `booking:${booking.id}:on_the_way`,
        kind: 'on_the_way',
        priority: 4,
        source: 'booking',
        targetId: booking.id,
        referenceCode: refCode,
        serviceTitle,
        partnerName,
        statusLine: isUr
          ? partnerName
            ? `${partnerName} raste mein hai.`
            : 'Partner raste mein hai.'
          : partnerName
          ? `${partnerName} is on the way.`
          : 'Your partner is on the way.',
        buttonLabel: isUr ? 'Booking Dekhein' : 'View Booking',
        targetModal: 'details',
        dismissible: true,
        sortTimestamp,
      });
      continue;
    }

    // Priority 5: Rating pending (booking completed and customerRating / feedbackSubmittedAt missing)
    const hasBookingRating =
      (typeof booking.customerRating === 'number' && booking.customerRating >= 1) ||
      Boolean(booking.feedbackSubmittedAt);
    if (statusLower === 'completed' && !hasBookingRating) {
      items.push({
        id: `booking:${booking.id}:rate`,
        kind: 'rate',
        priority: 5,
        source: 'booking',
        targetId: booking.id,
        referenceCode: refCode,
        serviceTitle,
        partnerName,
        statusLine: isUr
          ? 'Kaam mukammal ho gaya — partner ko apni rating dein.'
          : 'Job completed — share a rating for your partner.',
        buttonLabel: isUr ? 'Rating Dein' : 'Rate Now',
        targetModal: 'rate',
        dismissible: true,
        sortTimestamp,
      });
    }
  }

  items.sort((a, b) => {
    if (a.priority !== b.priority) return a.priority - b.priority;
    return b.sortTimestamp - a.sortTimestamp;
  });

  return items;
}

/**
 * Strict derived count for the Customer Bookings red badge.
 * Deduplicates by referenceCode/ID across both service_job_requests and bookings.
 * Counts a booking ONLY when real customer action is required:
 * - Payment pending / pay now (accepted offer awaiting unpaid advance, or rejected payment)
 * - New offer received (consistent with the Action Required card)
 * - Start OTP to share (partner arrived / tapped Start Job / requested Start OTP, not yet verified)
 * - Completion confirm pending (completed_awaiting_release or after-work photo uploaded)
 * - Rating/review pending (completed/released with missing customerRating and feedbackSubmittedAt)
 *
 * Explicitly excludes: Confirmed (no action yet), Upcoming, On the Way, In Progress,
 * Payment Verification Pending (TID already submitted), Completed (already rated),
 * Cancelled, Disputed, and Expired bookings.
 */
export function getCustomerActionBadgeCount(params: {
  bookings: BookingRecord[];
  handymanJobs: ServiceJobRequest[];
  pendingChatOffersByJob?: Record<string, number>;
}): number {
  const { bookings, handymanJobs, pendingChatOffersByJob = {} } = params;
  const actionIds = new Set<string>();
  const nowMs = Date.now();

  for (const job of handymanJobs) {
    const statusRaw = String(job.status || '').trim().toLowerCase();
    const escrowRaw = String(job.escrowStatus || '').trim().toLowerCase();
    const isCancelled = statusRaw === 'cancelled';
    const isDisputed = statusRaw === 'disputed';
    const isReleased = statusRaw === 'released';
    const isCompletedStatus = statusRaw === 'completed';
    const isCompletedAwaitingRelease = statusRaw === 'completed_awaiting_release';
    const isExpired = isServiceJobMarkedExpired(job, nowMs);

    if (isCancelled || isDisputed) continue;

    const dedupKey =
      job.referenceCode && job.referenceCode !== 'LTJ-0000'
        ? job.referenceCode
        : job.jobId;
    if (!dedupKey || actionIds.has(dedupKey)) continue;

    const hasJobRating =
      (typeof job.customerRating === 'number' && job.customerRating >= 1) ||
      Boolean(job.feedbackSubmittedAt);

    // 1. Completion confirm pending (awaiting release or after-work photo uploaded)
    if (
      isCompletedAwaitingRelease ||
      (Boolean(job.afterWorkPhotoUrl) && !isReleased && !isCompletedStatus)
    ) {
      actionIds.add(dedupKey);
      continue;
    }

    // 2. Rating/review pending (completed/released and not yet rated)
    if (isReleased || isCompletedStatus) {
      if (!hasJobRating) {
        actionIds.add(dedupKey);
      }
      continue;
    }

    // Ignore expired non-completed jobs for remaining active actions
    if (isExpired) continue;

    const isPaymentConfirmed =
      escrowRaw === 'held_in_escrow' ||
      statusRaw === 'escrow_confirmed' ||
      isJobEscrowConfirmed(job);
    const isAwaitingVerification =
      isJobAdvanceAwaitingVerification(job) ||
      Boolean(String(job.escrowTransactionId || '').trim() && !isPaymentConfirmed);

    // 3. Payment pending / pay now (rejected payment OR accepted offer with unpaid advance)
    if (isJobPaymentRejected(job)) {
      actionIds.add(dedupKey);
      continue;
    }
    if (
      isJobOfferAcceptedAwaitingPayment(job) &&
      !isPaymentConfirmed &&
      !isAwaitingVerification
    ) {
      actionIds.add(dedupKey);
      continue;
    }

    // 4. Start OTP to share (ONLY when partner arrived / started / requested Start OTP)
    const jobProgressLower = readOptionalProgress(job).toLowerCase();
    const hasArrivedOrStartSignal =
      jobProgressLower === 'arrived' ||
      (statusRaw === 'in_progress' && !job.startOtpVerifiedAt) ||
      (Boolean(job.startOtpAttempt) && !job.startOtpVerifiedAt);
    if (
      isPaymentConfirmed &&
      !job.startOtpVerifiedAt &&
      jobProgressLower !== 'on the way' &&
      hasArrivedOrStartSignal
    ) {
      actionIds.add(dedupKey);
      continue;
    }

    // 5. New offer received (matches Action Required card)
    const isOfferAcceptedOrBeyond =
      isPaymentConfirmed ||
      isAwaitingVerification ||
      isJobOfferAcceptedAwaitingPayment(job) ||
      statusRaw === 'bid_accepted_awaiting_escrow' ||
      statusRaw === 'escrow_confirmed' ||
      statusRaw === 'in_progress' ||
      statusRaw === 'confirmed';
    const pendingChatOffers = pendingChatOffersByJob[job.jobId] || 0;
    const hasPartnerRateOffer =
      typeof job.partnerRate === 'number' && job.partnerRate > 0;
    const hasBids = (job.bidsCount || 0) > 0;
    const hasOffers =
      !isOfferAcceptedOrBeyond &&
      !isJobTimeExpired(job) &&
      (isRateSentStatus(job.status) ||
        hasPartnerRateOffer ||
        hasBids ||
        pendingChatOffers > 0);
    if (hasOffers) {
      actionIds.add(dedupKey);
    }
  }

  for (const booking of bookings) {
    const statusLower = String(booking.status || '').trim().toLowerCase();
    if (statusLower === 'cancelled') continue;

    const dedupKey =
      booking.referenceCode && booking.referenceCode !== 'GS-0000'
        ? booking.referenceCode
        : booking.id;
    if (!dedupKey || actionIds.has(dedupKey)) continue;

    const hasBookingRating =
      (typeof booking.customerRating === 'number' && booking.customerRating >= 1) ||
      Boolean(booking.feedbackSubmittedAt);

    // 1. Rating/review pending on completed fixed booking
    if (statusLower === 'completed') {
      if (!hasBookingRating) {
        actionIds.add(dedupKey);
      }
      continue;
    }

    if (isFixedBookingMarkedExpired(booking, nowMs)) continue;

    // 2. Payment pending on fixed booking (Direct Transfer selected, still Pending, no TID submitted)
    const isAdvanceTransferPending =
      booking.paymentMethod === 'Direct Transfer to Admin JazzCash/EasyPaisa' &&
      booking.paymentStatus === 'Pending' &&
      !String(booking.transactionId || '').trim();
    if (isAdvanceTransferPending) {
      actionIds.add(dedupKey);
    }
  }

  return actionIds.size;
}

