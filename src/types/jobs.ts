import { HandymanSubCategoryId } from '../data/handyman';

export const SERVICE_JOB_STATUS = {
  OPEN_FOR_BIDS: 'open_for_bids',
  PENDING: 'Pending',
  RATE_SENT: 'Rate Sent',
  PAYMENT_WAITING: 'Payment Waiting',
  CONFIRMED: 'Confirmed',
  BID_ACCEPTED_AWAITING_ESCROW: 'bid_accepted_awaiting_escrow',
  ESCROW_CONFIRMED: 'escrow_confirmed',
  IN_PROGRESS: 'in_progress',
  COMPLETED_AWAITING_RELEASE: 'completed_awaiting_release',
  RELEASED: 'released',
  DISPUTED: 'disputed',
  CANCELLED: 'cancelled',
} as const;

export type ServiceJobStatus = (typeof SERVICE_JOB_STATUS)[keyof typeof SERVICE_JOB_STATUS];

export const SERVICE_JOB_ESCROW_STATUS = {
  NOT_FUNDED: 'not_funded',
  AWAITING_VERIFICATION: 'awaiting_verification',
  HELD_IN_ESCROW: 'held_in_escrow',
  RELEASED: 'released',
  REFUNDED: 'refunded',
  DISPUTED: 'disputed',
} as const;

export type ServiceJobEscrowStatus =
  (typeof SERVICE_JOB_ESCROW_STATUS)[keyof typeof SERVICE_JOB_ESCROW_STATUS];

export const OPEN_POOL_STATUSES = [
  SERVICE_JOB_STATUS.OPEN_FOR_BIDS,
  SERVICE_JOB_STATUS.PENDING,
  'pending',
  'open',
  'Open',
  'Open for Bids',
] as const;

// Used ONLY for Firestore `status in [...]` reads so partners can also discover
// jobs awaiting competing bids, while `isOpenForBidsStatus` strictly excludes
// rate_sent / confirmed from Pending Jobs once this partner has already bid.
export const PARTNER_QUERY_STATUSES = [
  ...OPEN_POOL_STATUSES,
  SERVICE_JOB_STATUS.RATE_SENT,
  'rate_sent',
] as const;

export const ACTIVE_ASSIGNED_STATUSES = [
  SERVICE_JOB_STATUS.CONFIRMED,
  SERVICE_JOB_STATUS.PAYMENT_WAITING,
  SERVICE_JOB_STATUS.BID_ACCEPTED_AWAITING_ESCROW,
  SERVICE_JOB_STATUS.ESCROW_CONFIRMED,
  SERVICE_JOB_STATUS.IN_PROGRESS,
  SERVICE_JOB_STATUS.COMPLETED_AWAITING_RELEASE,
  SERVICE_JOB_STATUS.RELEASED,
  SERVICE_JOB_STATUS.DISPUTED,
  'confirmed',
  'Confirmed',
] as const;

export const isOpenForBidsStatus = (status: string): boolean => {
  const clean = (status || '').trim().toLowerCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ');
  return clean === 'open for bids' || clean === 'pending' || clean === 'open';
};

export const isRateSentStatus = (status: string): boolean => {
  const clean = (status || '').trim().toLowerCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ');
  return clean === 'rate sent';
};

export const isWorkerProfileApproved = (
  profile?: { active?: boolean; verified?: boolean; status?: string } | null
): boolean => {
  if (!profile) return false;
  const normalizedStatus = String(profile.status || '').trim().toLowerCase();
  return Boolean(
    profile.active === true ||
      profile.verified === true ||
      normalizedStatus === 'approved' ||
      normalizedStatus === 'verified & active'
  );
};

export type PartnerApplicationUiState =
  | 'not_applied'
  | 'pending'
  | 'approved'
  | 'rejected';

/**
 * Maps existing Firestore workers.{status, active, verified, rejectReason} fields
 * to the 4 Profile UI states without creating or writing any new status values.
 */
export const getPartnerApplicationUiState = (
  profile?: {
    active?: boolean;
    verified?: boolean;
    status?: string;
    rejectReason?: string;
  } | null
): PartnerApplicationUiState => {
  if (!profile) return 'not_applied';
  const normalizedStatus = String(profile.status || '').trim().toLowerCase();
  if (
    normalizedStatus === 'rejected / blocked' ||
    normalizedStatus === 'rejected' ||
    normalizedStatus === 'blocked'
  ) {
    return 'rejected';
  }
  if (isWorkerProfileApproved(profile)) {
    return 'approved';
  }
  if (String(profile.rejectReason || '').trim().length > 0) {
    return 'rejected';
  }
  return 'pending';
};

export const hasSubmittedPartnerDocuments = (
  profile?: {
    cnicNumber?: string;
    cnicFrontUrl?: string;
    cnicBackUrl?: string;
    selfieUrl?: string;
  } | null
): boolean => {
  if (!profile) return false;
  const cnicDigits = String(profile.cnicNumber || '').replace(/\D/g, '');
  return Boolean(
    cnicDigits.length === 13 &&
      String(profile.cnicFrontUrl || '').trim() &&
      String(profile.cnicBackUrl || '').trim() &&
      String(profile.selfieUrl || '').trim()
  );
};

export const isAwaitingEscrowStatus = (status: string): boolean =>
  status === SERVICE_JOB_STATUS.BID_ACCEPTED_AWAITING_ESCROW;

export const isEscrowConfirmedStatus = (status: string): boolean =>
  status === SERVICE_JOB_STATUS.ESCROW_CONFIRMED;

export const isInProgressStatus = (status: string): boolean =>
  status === SERVICE_JOB_STATUS.IN_PROGRESS;

export const isCompletedAwaitingReleaseStatus = (status: string): boolean =>
  status === SERVICE_JOB_STATUS.COMPLETED_AWAITING_RELEASE;

export const isReleasedStatus = (status: string): boolean =>
  status === SERVICE_JOB_STATUS.RELEASED;

export const isDisputedStatus = (status: string): boolean =>
  status === SERVICE_JOB_STATUS.DISPUTED;

export const isCancelledStatus = (status: string): boolean =>
  status === SERVICE_JOB_STATUS.CANCELLED;

export type BidStatus = 'pending' | 'accepted' | 'rejected' | 'expired';

export type RevisedQuoteStatus = 'pending_customer_approval' | 'approved' | 'rejected';

export interface ServiceJobRequest {
  jobId: string;
  referenceCode: string;
  categoryId: 'handyman' | 'solar' | 'rentals' | 'carwash' | 'courier';
  subCategoryId: HandymanSubCategoryId | string;
  subCategoryTitle: string;
  issueTitle: string;
  issueDescription: string;
  photos: string[]; // Max 3 optional photos
  voiceNoteUrl?: string; // Optional audio voice note URL stored in Firebase Storage
  voiceNoteDurationSec?: number;
  autoDetectedCategory?: boolean;
  lahoreArea: string; // General area ONLY (e.g., DHA, Gulberg). NEVER full address here!
  preferredDate: string;
  preferredTime: string;
  customerUid: string;
  userId?: string;
  phone?: string; // Stored for customer lookup/persistence only; NEVER displayed to partners!
  customerFirstName: string; // FIRST NAME ONLY — never full name, never phone!
  customerName?: string;
  customerFullName?: string;
  customerPhone?: string;
  address?: string;
  fullAddress?: string;
  status: ServiceJobStatus;
  escrowStatus: ServiceJobEscrowStatus;
  bidsCount: number;
  partnerRate?: number;
  partnerId?: string;
  partnerName?: string;
  workerId?: string;
  workerName?: string;
  workerPhone?: string;
  acceptedBidId?: string;
  acceptedPartnerUid?: string;
  acceptedPartnerName?: string;
  acceptedPartnerPhone?: string;
  acceptedPartnerVerified?: boolean;
  agreedAmount?: number;
  baseBidAmount?: number;
  revisedQuotesTotal?: number;
  escrowAdvancePercent?: number; // Always 20% online in Escrow for Handyman
  escrowAdvanceAmount?: number; // 20% paid online to confirm booking
  remainingAfterWorkAmount?: number; // 80% remaining paid after work complete
  platformFeeRate: number; // Always 0.20 (20%)
  platformFeeAmount?: number;
  partnerPayoutAmount?: number;
  bidLockExpiresAt?: string; // 30 minutes from bid accept
  paymentMethod?: 'JazzCash' | 'EasyPaisa';
  escrowTransactionId?: string;
  escrowPaidAt?: string;
  startOtpVerifiedAt?: string;
  startOtpAttempt?: string;
  beforeWorkPhotoUrl?: string;
  beforeWorkUploadedAt?: string;
  afterWorkPhotoUrl?: string;
  afterWorkUploadedAt?: string;
  completeOtpVerifiedAt?: string;
  completeOtpAttempt?: string;
  autoReleaseAt?: string; // +24 hours from afterWorkUploadedAt
  customerConfirmedAt?: string;
  releasedAt?: string;
  disputeReason?: string;
  disputedAt?: string;
  disputedByUid?: string;
  adminResolutionNote?: string;
  customerRating?: number;
  customerReview?: string;
  feedbackSubmittedAt?: string;
  createdAt: string;
  updatedAt: string;
  // Transient runtime-only diagnostic metadata (never persisted to Firestore)
  rawStatus?: string;
  sourceDatabaseId?: string;
  sourceCollection?: string;
}

export const HANDYMAN_ADDRESS_AREA_OPTIONS = [
  'DHA',
  'Gulberg',
  'Johar Town',
  'Model Town',
  'Bahria Town',
  'Valencia',
  'Wapda Town',
  'Cantt',
  'Ichhra',
  'Faisal Town',
  'Garden Town',
  'Allama Iqbal Town',
  'Samanabad',
  'Township',
  'Shadman',
  'Shadbagh',
  'Gulshan-e-Ravi',
  'Askari',
  'Cavalry Ground',
  'Liberty',
  'Mozang',
  'Anarkali',
  'Islampura',
  'Garhi Shahu',
  'Mughalpura',
  'Baghbanpura',
  'Shalimar',
  'Dharampura',
  'Harbanspura',
  'Shahdara',
  'Ravi Road',
  'Sabzazar',
  'Mustafa Town',
  'Green Town',
  'Kot Lakhpat',
  'Walton',
  'Nishtar Colony',
  'Chungi Amar Sidhu',
  'Thokar Niaz Baig',
  'Canal Road',
  'Raiwind Road',
  'Lake City',
  'Paragon City',
  'Bahria Orchard',
  'LDA Avenue',
  'Jubilee Town',
  'Engineers Town',
  'PIA Housing Society',
  'NFC Housing Society',
  'State Life',
  'Sui Gas Society',
  'Pak Arab Society',
  'Central Park',
  'Tajpura',
  'Al-Rehman Garden',
  'Other',
] as const;

export const CUSTOM_BOOKING_AREA_MAX_LENGTH = 60;

export function validateCustomBookingArea(raw: string): {
  valid: boolean;
  value: string;
  errorEn: string;
  errorUr: string;
} {
  const cleaned = (raw || '').trim().replace(/\s+/g, ' ');
  if (!cleaned) {
    return {
      valid: false,
      value: '',
      errorEn: 'Please type your area name.',
      errorUr: 'Meharbani kar ke apna area likhein.',
    };
  }
  if (cleaned.length < 2) {
    return {
      valid: false,
      value: cleaned,
      errorEn: 'Area name must be at least 2 characters.',
      errorUr: 'Area ka naam kam az kam 2 harf ka hona chahiye.',
    };
  }
  if (cleaned.length > CUSTOM_BOOKING_AREA_MAX_LENGTH) {
    return {
      valid: false,
      value: cleaned,
      errorEn: `Area name must be ${CUSTOM_BOOKING_AREA_MAX_LENGTH} characters or fewer.`,
      errorUr: `Area ka naam ${CUSTOM_BOOKING_AREA_MAX_LENGTH} harf ya us se kam hona chahiye.`,
    };
  }
  if (/\d/.test(cleaned)) {
    return {
      valid: false,
      value: cleaned,
      errorEn: 'Please do not enter numbers or phone numbers in the area name.',
      errorUr: 'Area ke naam mein numbers ya phone number na likhein.',
    };
  }
  if (cleaned.toLowerCase() === 'other') {
    return {
      valid: false,
      value: cleaned,
      errorEn: 'Please type your actual area name (not "Other").',
      errorUr: 'Apna asli area likhein ("Other" na likhein).',
    };
  }
  return { valid: true, value: cleaned, errorEn: '', errorUr: '' };
}

/**
 * Private escrow-unlocked details stored at:
 * service_job_requests/{jobId}/private/escrow_details
 * Readable ONLY by customerUid, acceptedPartnerUid (ONLY after bid is accepted AND escrowStatus is held_in_escrow/released/disputed), and Admin.
 */
export interface ServiceJobEscrowDetails {
  jobId: string;
  fullAddress: string;
  address?: string;
  area?: string;
  customerPhone?: string;
  contactlessNotes?: string;
  updatedAt: string;
}

/**
 * Private OTP secrets stored at:
 * service_job_requests/{jobId}/private/otp
 * Readable ONLY by customerUid and Admin. Partners verify by writing startOtpAttempt/completeOtpAttempt
 * checked directly in Firestore Security Rules.
 */
export interface ServiceJobOtpSecrets {
  jobId: string;
  startOtp: string; // 4-digit code
  completeOtp: string; // 4-digit code
  updatedAt: string;
}

export interface ServiceJobBid {
  bidId: string;
  jobId: string;
  partnerUid: string;
  partnerFirstName: string;
  partnerDisplayName: string;
  partnerVerified: boolean;
  partnerRating: number;
  partnerReviewsCount: number;
  bidAmount: number;
  visitTime: string;
  note: string;
  status: BidStatus;
  createdAt: string;
  updatedAt: string;
}

export interface ServiceJobRevisedQuote {
  quoteId: string;
  jobId: string;
  partnerUid: string;
  additionalAmount: number;
  newTotalAmount: number;
  reason: string;
  status: RevisedQuoteStatus;
  escrowTopUpTransactionId?: string;
  escrowTopUpMethod?: 'JazzCash' | 'EasyPaisa';
  approvedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export type ChatMessageType = 'text' | 'offer' | 'system';
export type ChatOfferStatus = 'pending' | 'accepted' | 'rejected';

export interface ServiceJobChatMessage {
  messageId: string;
  jobId: string;
  senderUid: string;
  senderRole: 'customer' | 'partner' | 'admin' | 'system';
  senderDisplayName: string;
  text: string;
  type?: ChatMessageType;
  partnerUid?: string; // Links message to worker's thread
  offerAmount?: number;
  offerStatus?: ChatOfferStatus;
  workerName?: string;
  workerSpecialty?: string;
  workerArea?: string;
  workerRating?: number | string;
  workerPhone?: string;
  wasRedacted: boolean;
  blockedReasons?: string[];
  isQuickReply?: boolean;
  createdAt: string;
}

export const BID_LOCK_DURATION_MINUTES = 30;
export const AUTO_RELEASE_HOURS = 24;
export const MAX_JOB_REQUEST_PHOTOS = 3;
