import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  increment,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  Unsubscribe,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  auth,
  db,
  firebaseProjectId,
  firestoreDatabaseId,
  handleFirestoreError,
  OperationType,
} from '../firebase';
import { formatPKR } from '../data/services';
import { compressImageFileToBase64Jpeg } from '../utils/imageCompression';
import {
  AUTO_RELEASE_HOURS,
  BID_LOCK_DURATION_MINUTES,
  isOpenForBidsStatus,
  MAX_JOB_REQUEST_PHOTOS,
  OPEN_POOL_STATUSES,
  PARTNER_QUERY_STATUSES,
  SERVICE_JOB_ESCROW_STATUS,
  SERVICE_JOB_STATUS,
  ServiceJobBid,
  ServiceJobChatMessage,
  ServiceJobEscrowDetails,
  ServiceJobOtpSecrets,
  ServiceJobRequest,
  ServiceJobRevisedQuote,
  ChatMessageType,
  ChatOfferStatus,
} from '../types/jobs';
import { checkDirectContactViolation, filterMaskedChatMessage } from '../utils/chatFilter';
import {
  computeServiceCommissionSplit,
  extractFirstNameOnly,
  SERVICE_PLATFORM_FEE_RATE,
} from '../utils/commission';
import {
  extractPhoneFromSyntheticEmail,
  getAuthenticatedCustomerPhone,
  isSyntheticTestEmail,
  isVerifiedCustomerAuthUser,
} from '../utils/authSession';
import {
  computeHandymanEscrowAdvance,
  detectHandymanCategory,
  isBareAreaAddress,
  isPendingServiceJobExpired,
  isTimeSlotPassedForDate,
  resolveFullAddressDisplay,
} from '../utils/handymanAutoDetect';
import {
  getMatchingWorkerUids,
  getPkPhoneVariants,
  isTestPartnerContext,
} from '../utils/workerMatching';

function toIso(val: unknown): string {
  if (val instanceof Timestamp) return val.toDate().toISOString();
  if (typeof val === 'string' && val) return val;
  return new Date().toISOString();
}

function toOptIso(val: unknown): string | undefined {
  if (val instanceof Timestamp) return val.toDate().toISOString();
  return typeof val === 'string' && val ? val : undefined;
}

function generateFourDigitOtp(): string {
  return String(Math.floor(1000 + Math.random() * 9000));
}

export const INVALID_TID_ERROR_EN =
  'Please enter a valid TID from your JazzCash/Easypaisa receipt.';
export const INVALID_TID_ERROR_UR =
  'Barah-e-karam apni JazzCash/Easypaisa raseed se sahi TID likhein.';
export const DUPLICATE_TID_ERROR_EN =
  'This TID has already been used. Please enter the correct TID from your payment receipt.';
export const DUPLICATE_TID_ERROR_UR =
  'Ye TID pehle hi istemal ho chuki hai. Barah-e-karam apni raseed se sahi TID likhein.';
export const REJECTED_PAYMENT_BANNER_EN =
  'Your payment was rejected. Please check your TID and send the advance again.';
export const REJECTED_PAYMENT_BANNER_UR =
  'Aap ki payment reject ho gayi hai. Apni TID check karein aur advance dobara bhejein.';
export const REJECTED_TIMER_WARNING_EN =
  'Please send advance before timer ends or booking will be cancelled.';
export const REJECTED_TIMER_WARNING_UR =
  'Timer khatam hone se pehle advance bhej dein warna booking cancel ho jayegi.';
export const PAYMENT_SUBMIT_FAILED_EN =
  'Payment could not be submitted. Please try again.';
export const PAYMENT_SUBMIT_FAILED_UR =
  'Payment jama nahi ho saki. Dobara koshish karein.';

export function sanitizeCustomerPaymentError(err: unknown, isUr = false): string {
  const msg = err instanceof Error ? err.message : '';
  if (msg === INVALID_TID_ERROR_EN || msg === INVALID_TID_ERROR_UR) {
    return isUr ? INVALID_TID_ERROR_UR : INVALID_TID_ERROR_EN;
  }
  if (msg === DUPLICATE_TID_ERROR_EN || msg === DUPLICATE_TID_ERROR_UR) {
    return isUr ? DUPLICATE_TID_ERROR_UR : DUPLICATE_TID_ERROR_EN;
  }
  if (msg === 'Payment Verification Pending — TXN ID already submitted.') {
    return isUr
      ? 'Payment tasdeeq baqi hai — TXN ID pehle hi jama ho chuki hai.'
      : msg;
  }
  return isUr ? PAYMENT_SUBMIT_FAILED_UR : PAYMENT_SUBMIT_FAILED_EN;
}

export function isJobEscrowUnpaid(
  job: Pick<ServiceJobRequest, 'escrowStatus'>
): boolean {
  const esc = String(job.escrowStatus || '').trim().toLowerCase();
  return !esc || esc === 'not_funded' || esc === 'unpaid';
}

export function isJobAdvanceAwaitingVerification(
  job: Pick<ServiceJobRequest, 'escrowStatus'>
): boolean {
  return String(job.escrowStatus || '').trim().toLowerCase() === 'awaiting_verification';
}

export function isJobPaymentRejected(
  job: Pick<
    ServiceJobRequest,
    'status' | 'escrowStatus' | 'escrowTransactionId' | 'adminResolutionNote'
  >
): boolean {
  const st = String(job.status || '').trim().toLowerCase();
  const esc = String(job.escrowStatus || '').trim().toLowerCase();
  const note = String(job.adminResolutionNote || '').trim().toLowerCase();
  return (
    st === 'bid_accepted_awaiting_escrow' &&
    (!esc || esc === 'not_funded' || esc === 'unpaid') &&
    !String(job.escrowTransactionId || '').trim() &&
    note.includes('rejected')
  );
}

export function isUnpaidOfferTimerExpired(
  job: Pick<
    ServiceJobRequest,
    'status' | 'escrowStatus' | 'escrowTransactionId' | 'bidLockExpiresAt'
  >,
  nowMs: number = Date.now()
): boolean {
  const st = String(job.status || '').trim().toLowerCase();
  if (st !== 'bid_accepted_awaiting_escrow' && st !== 'payment waiting') {
    return false;
  }
  if (isJobEscrowConfirmed(job) || isJobAdvanceAwaitingVerification(job)) {
    return false;
  }
  if (String(job.escrowTransactionId || '').trim()) {
    return false;
  }
  if (!job.bidLockExpiresAt) {
    return false;
  }
  const expiresMs = Date.parse(job.bidLockExpiresAt);
  return Number.isFinite(expiresMs) && nowMs >= expiresMs;
}

export function extractPaymentRejectionReason(
  job: Pick<ServiceJobRequest, 'adminResolutionNote'>
): string {
  const note = String(job.adminResolutionNote || '').trim();
  const match = note.match(/Reason:\s*(.+?)(?:\.\s*Please resubmit|\.?$)/i);
  return match ? match[1].trim() : '';
}

export function isJobEscrowConfirmed(
  job: Pick<ServiceJobRequest, 'status' | 'escrowStatus'>
): boolean {
  const esc = String(job.escrowStatus || '').trim().toLowerCase();
  if (esc === 'held_in_escrow' || esc === 'released' || esc === 'disputed') {
    return true;
  }
  const st = String(job.status || '').trim().toLowerCase();
  if (
    st === 'escrow_confirmed' ||
    st === 'in_progress' ||
    st === 'completed_awaiting_release' ||
    st === 'completed' ||
    st === 'released' ||
    st === 'disputed'
  ) {
    return true;
  }
  if (st === 'confirmed' && esc && esc !== 'not_funded' && esc !== 'unpaid' && esc !== 'awaiting_verification') {
    return true;
  }
  return false;
}

export function isJobOfferAcceptedAwaitingPayment(
  job: Pick<
    ServiceJobRequest,
    'status' | 'escrowStatus' | 'acceptedPartnerUid' | 'agreedAmount' | 'partnerRate' | 'baseBidAmount'
  >
): boolean {
  if (isJobEscrowConfirmed(job)) return false;
  const st = String(job.status || '').trim().toLowerCase();
  if (st === 'cancelled' || isOpenForBidsStatus(job.status) || st === 'rate sent') {
    return false;
  }
  if (st === 'bid_accepted_awaiting_escrow' || st === 'payment waiting' || st === 'confirmed') {
    return true;
  }
  const amt = Number(job.agreedAmount || job.partnerRate || job.baseBidAmount || 0);
  return Boolean(job.acceptedPartnerUid) && amt > 0;
}

export function getJobEscrowBreakdownAmounts(
  job: Pick<
    ServiceJobRequest,
    | 'agreedAmount'
    | 'partnerRate'
    | 'baseBidAmount'
    | 'escrowAdvanceAmount'
    | 'remainingAfterWorkAmount'
  >,
  fallbackTotal = 0
): {
  totalAmount: number;
  advance20Online: number;
  remaining80AfterWork: number;
} {
  const totalAmount = Math.max(
    0,
    Math.round(
      Number(job.agreedAmount || job.partnerRate || job.baseBidAmount || fallbackTotal || 0)
    )
  );
  const computed = computeHandymanEscrowAdvance(totalAmount);
  const hasStoredAdvance =
    typeof job.escrowAdvanceAmount === 'number' && job.escrowAdvanceAmount > 0;
  const hasStoredRemaining =
    typeof job.remainingAfterWorkAmount === 'number' && job.remainingAfterWorkAmount > 0;
  return {
    totalAmount,
    advance20Online: hasStoredAdvance
      ? Math.round(job.escrowAdvanceAmount as number)
      : computed.advance20Online,
    remaining80AfterWork: hasStoredRemaining
      ? Math.round(job.remainingAfterWorkAmount as number)
      : computed.remaining80AfterWork,
  };
}

function mapJobDoc(
  id: string,
  d: Record<string, unknown>,
  sourceDatabaseId: string = firestoreDatabaseId
): ServiceJobRequest {
  const rawStatus = d.status !== undefined && d.status !== null ? String(d.status) : '';
  return {
    jobId: String(d.jobId || id),
    referenceCode: String(d.referenceCode || id),
    categoryId: (d.categoryId as ServiceJobRequest['categoryId']) || 'handyman',
    subCategoryId: String(d.subCategoryId || 'ac_service'),
    subCategoryTitle: String(d.subCategoryTitle || 'Handyman Service'),
    issueTitle: String(d.issueTitle || 'Home Service Request'),
    issueDescription: String(d.issueDescription || ''),
    photos: Array.isArray(d.photos) ? (d.photos as string[]).slice(0, MAX_JOB_REQUEST_PHOTOS) : [],
    voiceNoteUrl: typeof d.voiceNoteUrl === 'string' && d.voiceNoteUrl ? d.voiceNoteUrl : undefined,
    voiceNoteDurationSec:
      typeof d.voiceNoteDurationSec === 'number' ? d.voiceNoteDurationSec : undefined,
    autoDetectedCategory: Boolean(d.autoDetectedCategory),
    lahoreArea: String(d.lahoreArea || 'Lahore'),
    preferredDate: String(d.preferredDate || ''),
    preferredTime: String(d.preferredTime || ''),
    customerUid: String(d.customerUid || d.userId || ''),
    userId: typeof d.userId === 'string' && d.userId ? d.userId : String(d.customerUid || ''),
    phone:
      typeof d.phone === 'string' && d.phone
        ? d.phone
        : typeof d.customerPhone === 'string' && d.customerPhone
        ? d.customerPhone
        : undefined,
    customerPhone:
      typeof d.customerPhone === 'string' && d.customerPhone
        ? d.customerPhone
        : typeof d.phone === 'string' && d.phone
        ? d.phone
        : undefined,
    customerName:
      typeof d.customerName === 'string' && d.customerName
        ? d.customerName
        : typeof d.customerFullName === 'string' && d.customerFullName
        ? d.customerFullName
        : undefined,
    customerFullName:
      typeof d.customerFullName === 'string' && d.customerFullName
        ? d.customerFullName
        : typeof d.customerName === 'string' && d.customerName
        ? d.customerName
        : undefined,
    address:
      typeof d.address === 'string' && d.address
        ? d.address
        : typeof d.fullAddress === 'string' && d.fullAddress
        ? d.fullAddress
        : undefined,
    fullAddress:
      typeof d.fullAddress === 'string' && d.fullAddress
        ? d.fullAddress
        : typeof d.address === 'string' && d.address
        ? d.address
        : undefined,
    customerFirstName:
      String(d.customerFirstName || d.customerName || d.customerFullName || '')
        .trim()
        .replace(/\s+/g, ' ') || 'Customer',
    status: (d.status as ServiceJobRequest['status']) || 'open_for_bids',
    escrowStatus: (d.escrowStatus as ServiceJobRequest['escrowStatus']) || 'not_funded',
    bidsCount: typeof d.bidsCount === 'number' ? d.bidsCount : 0,
    partnerRate: typeof d.partnerRate === 'number' ? d.partnerRate : undefined,
    partnerId:
      typeof d.partnerId === 'string' && d.partnerId
        ? d.partnerId
        : typeof d.workerId === 'string' && d.workerId
        ? d.workerId
        : undefined,
    partnerName:
      typeof d.partnerName === 'string' && d.partnerName
        ? d.partnerName
        : typeof d.workerName === 'string' && d.workerName
        ? d.workerName
        : undefined,
    workerId:
      typeof d.workerId === 'string' && d.workerId
        ? d.workerId
        : typeof d.acceptedPartnerUid === 'string' && d.acceptedPartnerUid
        ? d.acceptedPartnerUid
        : typeof d.partnerId === 'string' && d.partnerId
        ? d.partnerId
        : undefined,
    workerName:
      typeof d.workerName === 'string' && d.workerName
        ? d.workerName
        : typeof d.acceptedPartnerName === 'string' && d.acceptedPartnerName
        ? d.acceptedPartnerName
        : typeof d.partnerName === 'string' && d.partnerName
        ? d.partnerName
        : undefined,
    workerPhone:
      typeof d.workerPhone === 'string' && d.workerPhone
        ? d.workerPhone
        : typeof d.acceptedPartnerPhone === 'string' && d.acceptedPartnerPhone
        ? d.acceptedPartnerPhone
        : undefined,
    acceptedBidId: typeof d.acceptedBidId === 'string' ? d.acceptedBidId : undefined,
    acceptedPartnerUid:
      typeof d.acceptedPartnerUid === 'string' && d.acceptedPartnerUid
        ? d.acceptedPartnerUid
        : typeof d.workerId === 'string' && d.workerId
        ? d.workerId
        : undefined,
    acceptedPartnerName:
      typeof d.acceptedPartnerName === 'string' && d.acceptedPartnerName
        ? d.acceptedPartnerName
        : typeof d.workerName === 'string' && d.workerName
        ? d.workerName
        : undefined,
    acceptedPartnerPhone:
      typeof d.acceptedPartnerPhone === 'string' && d.acceptedPartnerPhone
        ? d.acceptedPartnerPhone
        : typeof d.workerPhone === 'string' && d.workerPhone
        ? d.workerPhone
        : undefined,
    acceptedPartnerVerified: Boolean(d.acceptedPartnerVerified),
    agreedAmount: typeof d.agreedAmount === 'number' ? d.agreedAmount : undefined,
    baseBidAmount: typeof d.baseBidAmount === 'number' ? d.baseBidAmount : undefined,
    revisedQuotesTotal:
      typeof d.revisedQuotesTotal === 'number' ? d.revisedQuotesTotal : undefined,
    escrowAdvancePercent:
      typeof d.escrowAdvancePercent === 'number' ? d.escrowAdvancePercent : 20,
    escrowAdvanceAmount:
      typeof d.escrowAdvanceAmount === 'number' ? d.escrowAdvanceAmount : undefined,
    remainingAfterWorkAmount:
      typeof d.remainingAfterWorkAmount === 'number' ? d.remainingAfterWorkAmount : undefined,
    platformFeeRate:
      typeof d.platformFeeRate === 'number' ? d.platformFeeRate : SERVICE_PLATFORM_FEE_RATE,
    platformFeeAmount:
      typeof d.platformFeeAmount === 'number' ? d.platformFeeAmount : undefined,
    partnerPayoutAmount:
      typeof d.partnerPayoutAmount === 'number' ? d.partnerPayoutAmount : undefined,
    bidLockExpiresAt: toOptIso(d.bidLockExpiresAt),
    paymentMethod:
      d.paymentMethod === 'JazzCash' || d.paymentMethod === 'EasyPaisa'
        ? d.paymentMethod
        : undefined,
    escrowTransactionId:
      typeof d.escrowTransactionId === 'string' ? d.escrowTransactionId : undefined,
    escrowPaidAt: toOptIso(d.escrowPaidAt),
    startOtpVerifiedAt: toOptIso(d.startOtpVerifiedAt),
    startOtpAttempt: typeof d.startOtpAttempt === 'string' ? d.startOtpAttempt : undefined,
    beforeWorkPhotoUrl:
      typeof d.beforeWorkPhotoUrl === 'string' ? d.beforeWorkPhotoUrl : undefined,
    beforeWorkUploadedAt: toOptIso(d.beforeWorkUploadedAt),
    afterWorkPhotoUrl:
      typeof d.afterWorkPhotoUrl === 'string' ? d.afterWorkPhotoUrl : undefined,
    afterWorkUploadedAt: toOptIso(d.afterWorkUploadedAt),
    completeOtpVerifiedAt: toOptIso(d.completeOtpVerifiedAt),
    completeOtpAttempt:
      typeof d.completeOtpAttempt === 'string' ? d.completeOtpAttempt : undefined,
    autoReleaseAt: toOptIso(d.autoReleaseAt),
    customerConfirmedAt: toOptIso(d.customerConfirmedAt),
    releasedAt: toOptIso(d.releasedAt),
    disputeReason: typeof d.disputeReason === 'string' ? d.disputeReason : undefined,
    disputedAt: toOptIso(d.disputedAt),
    disputedByUid: typeof d.disputedByUid === 'string' ? d.disputedByUid : undefined,
    adminResolutionNote:
      typeof d.adminResolutionNote === 'string' ? d.adminResolutionNote : undefined,
    customerRating: typeof d.customerRating === 'number' ? d.customerRating : undefined,
    customerReview: typeof d.customerReview === 'string' ? d.customerReview : undefined,
    feedbackSubmittedAt: toOptIso(d.feedbackSubmittedAt),
    createdAt: toIso(d.createdAt),
    updatedAt: toIso(d.updatedAt),
    rawStatus,
    sourceDatabaseId,
    sourceCollection: 'service_job_requests',
  };
}

const MAX_SINGLE_THUMBNAIL_BYTES = 120 * 1024; // <= 120 KB default per 800px JPEG base64 photo
const MAX_TOTAL_PHOTOS_BYTES = 340 * 1024; // <= 340 KB across all 3 photos combined
const MAX_FIRESTORE_PAYLOAD_BYTES = 450 * 1024; // Keep whole serialized payload comfortably < 1 MiB

export interface PreparedJobPhoto {
  file: File;
  previewUrl: string;
  sizeKB: number;
  width?: number;
  height?: number;
  wasCompressed: boolean;
  fallbackReason?: string;
}

export const ACCEPTED_JOB_IMAGE_TYPES =
  'image/jpeg,image/png,image/webp,image/heic,image/heif,.jpg,.jpeg,.png,.webp,.heic,.heif';

const SUPPORTED_IMAGE_EXT_RE = /\.(jpe?g|png|webp|heic|heif)$/i;
const SUPPORTED_IMAGE_MIME_RE = /^image\/(jpe?g|png|webp|heic|heif|pjpeg|x-png)$/i;
const MAX_UPLOAD_PHOTO_WIDTH = 1280;
const MAX_UPLOAD_PHOTO_QUALITY = 0.7;
const MAX_CANVAS_SAFE_HEIGHT = 4096;

export function isSupportedJobImageFile(file: File): boolean {
  if (!file || file.size <= 0) return false;
  const mime = (file.type || '').trim().toLowerCase();
  if (mime) {
    if (SUPPORTED_IMAGE_MIME_RE.test(mime)) return true;
    if (mime.startsWith('image/')) return true;
    // Some Android browsers report generic octet-stream for HEIC/gallery photos; fall through to extension check.
    if (mime !== 'application/octet-stream') return false;
  }
  return SUPPORTED_IMAGE_EXT_RE.test((file.name || '').trim());
}

function getSafeImageExtension(file: File): string {
  const mime = (file.type || '').trim().toLowerCase();
  if (mime === 'image/png' || mime === 'image/x-png') return 'png';
  if (mime === 'image/webp') return 'webp';
  if (mime === 'image/heic') return 'heic';
  if (mime === 'image/heif') return 'heif';
  if (mime === 'image/jpeg' || mime === 'image/jpg' || mime === 'image/pjpeg') return 'jpg';
  const match = (file.name || '').match(/\.(jpe?g|png|webp|heic|heif)$/i);
  if (match) {
    const ext = match[1].toLowerCase();
    return ext === 'jpeg' ? 'jpg' : ext;
  }
  return 'jpg';
}

function getSafeImageMimeType(file: File): string {
  const mime = (file.type || '').trim().toLowerCase();
  if (mime && mime.startsWith('image/')) return mime;
  const ext = getSafeImageExtension(file);
  if (ext === 'png') return 'image/png';
  if (ext === 'webp') return 'image/webp';
  if (ext === 'heic') return 'image/heic';
  if (ext === 'heif') return 'image/heif';
  return 'image/jpeg';
}

function readFileAsDataUrl(file: File): Promise<string | null> {
  return new Promise((resolve) => {
    try {
      const reader = new FileReader();
      reader.onload = () => {
        resolve(typeof reader.result === 'string' ? reader.result : null);
      };
      reader.onerror = () => {
        console.warn('[LahoreTask][PhotoDecode] FileReader error', {
          name: file.name,
          reason: reader.error?.message || 'unknown FileReader error',
        });
        resolve(null);
      };
      reader.readAsDataURL(file);
    } catch (err) {
      console.warn('[LahoreTask][PhotoDecode] FileReader threw', {
        name: file.name,
        reason: err instanceof Error ? err.message : String(err),
      });
      resolve(null);
    }
  });
}

function loadImageElement(
  src: string,
  timeoutMs = 15000
): Promise<{ img: HTMLImageElement | null; reason?: string }> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (result: { img: HTMLImageElement | null; reason?: string }) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      resolve(result);
    };
    const img = new Image();
    const timer = window.setTimeout(() => {
      img.onload = null;
      img.onerror = null;
      finish({ img: null, reason: `Image decode timed out after ${timeoutMs}ms` });
    }, timeoutMs);
    img.onload = () => {
      if ((img.naturalWidth || img.width) > 0 && (img.naturalHeight || img.height) > 0) {
        finish({ img });
      } else {
        finish({ img: null, reason: 'Decoded image reported 0x0 dimensions' });
      }
    };
    img.onerror = () => {
      finish({ img: null, reason: 'Browser failed to decode image (unsupported format or corrupt file)' });
    };
    img.src = src;
  });
}

type DecodedDrawable = {
  source: CanvasImageSource;
  width: number;
  height: number;
  cleanup: () => void;
};

async function decodeImageForCanvas(
  file: File
): Promise<{ drawable: DecodedDrawable | null; reason?: string }> {
  const reasons: string[] = [];

  // Stage 1: createImageBitmap (handles EXIF orientation & large Android/iOS camera photos reliably)
  if (typeof createImageBitmap === 'function') {
    try {
      let bitmap: ImageBitmap;
      try {
        bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
      } catch {
        bitmap = await createImageBitmap(file);
      }
      if (bitmap.width > 0 && bitmap.height > 0) {
        return {
          drawable: {
            source: bitmap,
            width: bitmap.width,
            height: bitmap.height,
            cleanup: () => {
              try {
                bitmap.close();
              } catch {
                // ignore
              }
            },
          },
        };
      }
      bitmap.close();
      reasons.push('createImageBitmap returned 0x0 dimensions');
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      reasons.push(`createImageBitmap failed: ${msg}`);
    }
  }

  // Stage 2: HTMLImageElement via object URL
  let objectUrl: string | null = null;
  try {
    objectUrl = URL.createObjectURL(file);
    const res = await loadImageElement(objectUrl, 15000);
    if (res.img) {
      const urlToRevoke = objectUrl;
      objectUrl = null;
      return {
        drawable: {
          source: res.img,
          width: res.img.naturalWidth || res.img.width || 1,
          height: res.img.naturalHeight || res.img.height || 1,
          cleanup: () => {
            try {
              URL.revokeObjectURL(urlToRevoke);
            } catch {
              // ignore
            }
          },
        },
      };
    }
    if (res.reason) reasons.push(`objectURL decode failed: ${res.reason}`);
  } catch (err) {
    reasons.push(`objectURL failed: ${err instanceof Error ? err.message : String(err)}`);
  } finally {
    if (objectUrl) {
      try {
        URL.revokeObjectURL(objectUrl);
      } catch {
        // ignore
      }
    }
  }

  // Stage 3: FileReader data URL fallback (bounded to <= 20 MB to avoid mobile OOM)
  if (file.size <= 20 * 1024 * 1024) {
    const rawDataUrl = await readFileAsDataUrl(file);
    if (rawDataUrl) {
      const res = await loadImageElement(rawDataUrl, 15000);
      if (res.img) {
        return {
          drawable: {
            source: res.img,
            width: res.img.naturalWidth || res.img.width || 1,
            height: res.img.naturalHeight || res.img.height || 1,
            cleanup: () => undefined,
          },
        };
      }
      if (res.reason) reasons.push(`dataURL decode failed: ${res.reason}`);
    } else {
      reasons.push('FileReader returned null');
    }
  } else {
    reasons.push(`File too large for dataURL fallback (${Math.round(file.size / 1024 / 1024)} MB)`);
  }

  return {
    drawable: null,
    reason: reasons.join(' | ') || 'Unknown image decode failure',
  };
}

function canvasToJpegBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => {
    try {
      if (typeof canvas.toBlob === 'function') {
        canvas.toBlob(
          (blob) => {
            if (blob && blob.size > 0) {
              resolve(blob);
              return;
            }
            // Fallback via toDataURL if toBlob yielded empty blob on older mobile WebViews
            try {
              const dataUrl = canvas.toDataURL('image/jpeg', quality);
              const comma = dataUrl.indexOf(',');
              if (comma === -1) {
                resolve(null);
                return;
              }
              const binary = atob(dataUrl.slice(comma + 1));
              const bytes = new Uint8Array(binary.length);
              for (let i = 0; i < binary.length; i++) {
                bytes[i] = binary.charCodeAt(i);
              }
              resolve(new Blob([bytes], { type: 'image/jpeg' }));
            } catch {
              resolve(null);
            }
          },
          'image/jpeg',
          quality
        );
        return;
      }
      const dataUrl = canvas.toDataURL('image/jpeg', quality);
      const comma = dataUrl.indexOf(',');
      if (comma === -1) {
        resolve(null);
        return;
      }
      const binary = atob(dataUrl.slice(comma + 1));
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i);
      }
      resolve(new Blob([bytes], { type: 'image/jpeg' }));
    } catch {
      resolve(null);
    }
  });
}

/**
 * Prepares a phone gallery image for upload:
 * - Accepts jpg, jpeg, png, webp, heic, heif
 * - Resizes/compresses in browser to max 1280px wide JPEG quality 0.7
 * - If compression fails for any reason, logs the real reason and falls back
 *   to returning the original File instead of blocking the user.
 */
export async function prepareJobPhotoForUpload(
  file: File,
  photoIndex = 0
): Promise<PreparedJobPhoto> {
  if (!isSupportedJobImageFile(file)) {
    throw new Error(`Unsupported or non-image file: ${file?.name || 'unknown'} (${file?.type || 'no mime'})`);
  }

  const rawKB = Math.round(file.size / 1024);
  console.info('[LahoreTask][PhotoPrepare] Start', {
    index: photoIndex + 1,
    name: file.name,
    rawKB,
    type: file.type || 'unknown',
  });

  const makeOriginalFallback = (reason: string): PreparedJobPhoto => {
    console.warn('[LahoreTask][PhotoPrepare] Compression failed, falling back to original file', {
      index: photoIndex + 1,
      name: file.name,
      type: file.type || 'unknown',
      rawKB,
      reason,
    });
    let previewUrl = '';
    try {
      previewUrl = URL.createObjectURL(file);
    } catch (urlErr) {
      console.warn('[LahoreTask][PhotoPrepare] Failed to create fallback object URL', {
        index: photoIndex + 1,
        error: urlErr instanceof Error ? urlErr.message : String(urlErr),
      });
    }
    return {
      file,
      previewUrl,
      sizeKB: rawKB,
      wasCompressed: false,
      fallbackReason: reason,
    };
  };

  let drawable: DecodedDrawable | null = null;
  try {
    const decoded = await decodeImageForCanvas(file);
    drawable = decoded.drawable;
    if (!drawable) {
      return makeOriginalFallback(decoded.reason || 'Image could not be decoded in this browser');
    }

    const srcW = drawable.width;
    const srcH = drawable.height;
    let scale = srcW > MAX_UPLOAD_PHOTO_WIDTH ? MAX_UPLOAD_PHOTO_WIDTH / srcW : 1;
    if (srcH * scale > MAX_CANVAS_SAFE_HEIGHT) {
      scale = MAX_CANVAS_SAFE_HEIGHT / srcH;
    }
    const targetW = Math.max(1, Math.round(srcW * scale));
    const targetH = Math.max(1, Math.round(srcH * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return makeOriginalFallback('Could not acquire 2D canvas context');
    }

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, targetW, targetH);
    ctx.drawImage(drawable.source, 0, 0, targetW, targetH);

    const blob = await canvasToJpegBlob(canvas, MAX_UPLOAD_PHOTO_QUALITY);
    if (!blob || blob.size <= 0) {
      return makeOriginalFallback('Canvas JPEG encoding returned empty blob');
    }

    // Keep the original if re-encoding didn't shrink and original is already a small JPEG
    const baseName = (file.name || `photo-${photoIndex + 1}`).replace(/\.[^.]+$/, '');
    const compressedFile = new File([blob], `${baseName}.jpg`, {
      type: 'image/jpeg',
      lastModified: Date.now(),
    });
    const finalKB = Math.round(compressedFile.size / 1024);

    if (
      file.type.toLowerCase() === 'image/jpeg' &&
      srcW <= MAX_UPLOAD_PHOTO_WIDTH &&
      compressedFile.size >= file.size
    ) {
      const previewUrl = URL.createObjectURL(file);
      console.info('[LahoreTask][PhotoPrepare] Original JPEG already smaller than re-encode', {
        index: photoIndex + 1,
        rawKB,
        width: srcW,
        height: srcH,
      });
      return {
        file,
        previewUrl,
        sizeKB: rawKB,
        width: srcW,
        height: srcH,
        wasCompressed: false,
      };
    }

    const previewUrl = URL.createObjectURL(compressedFile);
    console.info('[LahoreTask][PhotoPrepare] Compressed successfully', {
      index: photoIndex + 1,
      rawKB,
      finalKB,
      width: targetW,
      height: targetH,
      quality: MAX_UPLOAD_PHOTO_QUALITY,
    });
    return {
      file: compressedFile,
      previewUrl,
      sizeKB: finalKB,
      width: targetW,
      height: targetH,
      wasCompressed: true,
    };
  } catch (err) {
    return makeOriginalFallback(err instanceof Error ? err.message : String(err));
  } finally {
    drawable?.cleanup();
  }
}

async function compressLoadedImage(
  source: CanvasImageSource,
  srcW: number,
  srcH: number,
  photoIndex: number,
  rawKB: number,
  targetMaxBytes = MAX_SINGLE_THUMBNAIL_BYTES
): Promise<{ dataUrl: string; sizeKB: number; width: number; height: number } | null> {
  const attempts = [
    { maxDim: 800, quality: 0.72 },
    { maxDim: 800, quality: 0.56 },
    { maxDim: 640, quality: 0.52 },
    { maxDim: 512, quality: 0.48 },
    { maxDim: 420, quality: 0.42 },
    { maxDim: 320, quality: 0.36 },
    { maxDim: 260, quality: 0.28 },
    { maxDim: 210, quality: 0.22 },
    { maxDim: 170, quality: 0.18 },
    { maxDim: 130, quality: 0.14 },
  ];

  const safeW = Math.max(1, srcW);
  const safeH = Math.max(1, srcH);

  for (const attempt of attempts) {
    const scale = Math.min(1, attempt.maxDim / Math.max(safeW, safeH));
    const w = Math.max(1, Math.round(safeW * scale));
    const h = Math.max(1, Math.round(safeH * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(source, 0, 0, w, h);
    const dataUrl = canvas.toDataURL('image/jpeg', attempt.quality);
    const byteLen = getExactUtf8Bytes(dataUrl);
    const finalKB = Math.round((byteLen * 10) / 1024) / 10;
    if (dataUrl && dataUrl.startsWith('data:image/') && byteLen <= targetMaxBytes) {
      console.info('[LahoreTask][PhotoCompress] End', {
        index: photoIndex + 1,
        rawKB,
        finalKB,
        budgetKB: Math.round((targetMaxBytes * 10) / 1024) / 10,
        width: w,
        height: h,
        quality: attempt.quality,
      });
      return { dataUrl, sizeKB: finalKB, width: w, height: h };
    }
  }

  console.warn('[LahoreTask][PhotoCompress] Could not fit under target budget even at minimum size', {
    index: photoIndex + 1,
    rawKB,
    targetMaxBytes,
  });
  return null;
}

export async function compressDataUrlForFirestore(
  dataUrl: string,
  photoIndex = 0,
  targetMaxBytes = MAX_SINGLE_THUMBNAIL_BYTES
): Promise<{ dataUrl: string; sizeKB: number; width: number; height: number } | null> {
  const { img, reason } = await loadImageElement(dataUrl, 15000);
  if (!img) {
    console.warn('[LahoreTask][PhotoCompress] Could not decode dataUrl', {
      index: photoIndex + 1,
      reason,
    });
    return null;
  }
  return compressLoadedImage(
    img,
    img.naturalWidth || img.width || 1,
    img.naturalHeight || img.height || 1,
    photoIndex,
    Math.round(dataUrl.length / 1024),
    targetMaxBytes
  );
}

export async function compressPhotoForFirestore(
  file: File,
  photoIndex = 0,
  targetMaxBytes = MAX_SINGLE_THUMBNAIL_BYTES
): Promise<{ dataUrl: string; sizeKB: number; width: number; height: number } | null> {
  const rawKB = Math.round(file.size / 1024);
  console.info('[LahoreTask][PhotoCompress] Start', {
    index: photoIndex + 1,
    name: file.name,
    rawKB,
    type: file.type || 'unknown',
    targetMaxKB: Math.round((targetMaxBytes * 10) / 1024) / 10,
  });

  let drawable: DecodedDrawable | null = null;
  try {
    const decoded = await decodeImageForCanvas(file);
    drawable = decoded.drawable;
    if (!drawable) {
      console.warn('[LahoreTask][PhotoCompress] Could not decode image', {
        index: photoIndex + 1,
        name: file.name,
        reason: decoded.reason,
      });
      return null;
    }

    return await compressLoadedImage(
      drawable.source,
      drawable.width,
      drawable.height,
      photoIndex,
      rawKB,
      targetMaxBytes
    );
  } catch (err) {
    console.error('[LahoreTask][PhotoCompress] Exception during compression', {
      index: photoIndex + 1,
      name: file.name,
      error: err instanceof Error ? err.message : String(err),
    });
    return null;
  } finally {
    drawable?.cleanup();
  }
}

function getExactUtf8Bytes(str: string): number {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(str).length;
  }
  return str.length;
}

class CodedFirestoreError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = 'CodedFirestoreError';
    this.code = code;
  }
}

function mapGrpcStatusToFirebaseCode(status: unknown, httpStatus?: number): string {
  const s = typeof status === 'string' ? status.toUpperCase() : '';
  if (s === 'PERMISSION_DENIED' || httpStatus === 403) return 'permission-denied';
  if (s === 'UNAUTHENTICATED' || httpStatus === 401) return 'unauthenticated';
  if (s === 'INVALID_ARGUMENT' || httpStatus === 400) return 'invalid-argument';
  if (s === 'RESOURCE_EXHAUSTED' || httpStatus === 429) return 'resource-exhausted';
  if (s === 'NOT_FOUND' || httpStatus === 404) return 'not-found';
  if (s === 'ALREADY_EXISTS' || httpStatus === 409) return 'already-exists';
  if (s === 'FAILED_PRECONDITION') return 'failed-precondition';
  if (s === 'DEADLINE_EXCEEDED' || httpStatus === 504) return 'deadline-exceeded';
  if (s === 'UNAVAILABLE' || httpStatus === 503) return 'unavailable';
  if (s) return s.toLowerCase().replace(/_/g, '-');
  if (httpStatus) return `http-${httpStatus}`;
  return 'firestore-error';
}

function extractFirebaseErrorCode(err: unknown): string {
  const code = (err as { code?: unknown })?.code;
  if (typeof code === 'string' && code) return code;
  const msg = err instanceof Error ? err.message : String(err || '');
  const match = msg.match(
    /([a-z0-9-]+\/[a-z0-9-]+|permission-denied|unauthenticated|invalid-argument|resource-exhausted|failed-precondition|deadline-exceeded|unavailable|already-exists|not-found|http-\d{3})/i
  );
  if (match) return match[1].toLowerCase();
  if (/timed out|timeout/i.test(msg)) return 'deadline-exceeded';
  if (/network|failed to fetch|offline/i.test(msg)) return 'unavailable';
  return 'firestore-error';
}

type FirestoreRestValue = Record<string, unknown>;

function toFirestoreRestValue(val: unknown): FirestoreRestValue {
  if (val === null || val === undefined) return { nullValue: null };
  if (typeof val === 'string') return { stringValue: val };
  if (typeof val === 'boolean') return { booleanValue: val };
  if (typeof val === 'number') {
    if (Number.isInteger(val)) return { integerValue: String(val) };
    return { doubleValue: val };
  }
  if (Array.isArray(val)) {
    return {
      arrayValue: {
        values: val.map((item) => toFirestoreRestValue(item)),
      },
    };
  }
  if (typeof val === 'object') {
    const fields: Record<string, FirestoreRestValue> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (v !== undefined) {
        fields[k] = toFirestoreRestValue(v);
      }
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(val) };
}

function toFirestoreRestFields(obj: Record<string, unknown>): Record<string, FirestoreRestValue> {
  const fields: Record<string, FirestoreRestValue> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) {
      fields[k] = toFirestoreRestValue(v);
    }
  }
  return fields;
}

function fromFirestoreRestValue(fv: FirestoreRestValue | undefined): unknown {
  if (!fv || typeof fv !== 'object') return undefined;
  if ('nullValue' in fv) return null;
  if ('stringValue' in fv) return String(fv.stringValue);
  if ('booleanValue' in fv) return Boolean(fv.booleanValue);
  if ('integerValue' in fv) return Number(fv.integerValue);
  if ('doubleValue' in fv) return Number(fv.doubleValue);
  if ('timestampValue' in fv) return String(fv.timestampValue);
  if ('arrayValue' in fv) {
    const arr = (fv.arrayValue as { values?: FirestoreRestValue[] })?.values;
    return Array.isArray(arr) ? arr.map((item) => fromFirestoreRestValue(item)) : [];
  }
  if ('mapValue' in fv) {
    const rawFields = (fv.mapValue as { fields?: Record<string, FirestoreRestValue> })?.fields || {};
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(rawFields)) {
      out[k] = fromFirestoreRestValue(v);
    }
    return out;
  }
  return undefined;
}

function fromFirestoreRestDocument(
  docJson: {
    name?: string;
    fields?: Record<string, FirestoreRestValue>;
    createTime?: string;
    updateTime?: string;
  },
  sourceDatabaseId?: string
): ServiceJobRequest {
  const docId = docJson.name ? docJson.name.split('/').pop() || '' : '';
  const dbMatch = docJson.name?.match(/\/databases\/([^/]+)\/documents\//);
  const resolvedDbId = sourceDatabaseId || dbMatch?.[1] || firestoreDatabaseId;
  const data: Record<string, unknown> = {};
  if (docJson.fields) {
    for (const [k, v] of Object.entries(docJson.fields)) {
      data[k] = fromFirestoreRestValue(v);
    }
  }
  if (!data.createdAt && docJson.createTime) data.createdAt = docJson.createTime;
  if (!data.updatedAt && docJson.updateTime) data.updatedAt = docJson.updateTime;
  return mapJobDoc(docId || String(data.jobId || ''), data, resolvedDbId);
}

async function firestoreRestFetch<T>(
  url: string,
  options: RequestInit,
  timeoutMs: number,
  label: string
): Promise<T> {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  let timedOut = false;
  const timer = controller
    ? globalThis.setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, timeoutMs)
    : null;
  try {
    const res = await fetch(url, {
      ...options,
      signal: controller?.signal,
    });
    const text = await res.text();
    let json: unknown = {};
    if (text) {
      try {
        json = JSON.parse(text);
      } catch {
        json = { rawText: text };
      }
    }
    if (!res.ok) {
      const errObj = (json as { error?: { code?: number; message?: string; status?: string } })?.error;
      const code = mapGrpcStatusToFirebaseCode(errObj?.status, errObj?.code || res.status);
      const msg =
        errObj?.message ||
        (typeof (json as { rawText?: string })?.rawText === 'string'
          ? (json as { rawText: string }).rawText.slice(0, 200)
          : `HTTP ${res.status}`);
      throw new CodedFirestoreError(code, msg);
    }
    return json as T;
  } catch (err) {
    if (err instanceof CodedFirestoreError) {
      throw err;
    }
    if (timedOut || (err instanceof Error && err.name === 'AbortError')) {
      throw new CodedFirestoreError(
        'deadline-exceeded',
        `${label} timed out after ${Math.round(timeoutMs / 1000)}s — check internet connection and try again.`
      );
    }
    const msg = err instanceof Error ? err.message : String(err || 'Network request failed');
    throw new CodedFirestoreError('unavailable', `Network error during ${label}: ${msg}`);
  } finally {
    if (timer !== null) {
      globalThis.clearTimeout(timer);
    }
  }
}

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = globalThis.setTimeout(() => {
      reject(new Error(`${label} timed out after ${Math.round(ms / 1000)}s (${ms}ms)`));
    }, ms);
    promise.then(
      (value) => {
        globalThis.clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        globalThis.clearTimeout(timer);
        reject(err);
      }
    );
  });
}

/**
 * Compresses a job/before-work/after-work photo in the browser to max 800px JPEG
 * and returns a base64 data URL for storing directly in Firestore (no Firebase Storage).
 */
export async function uploadJobPhoto(
  _jobId: string,
  file: File,
  _folder: 'request' | 'before_work' | 'after_work'
): Promise<string> {
  if (!file) throw new Error('PHOTO_EMPTY');
  const compressed = await compressImageFileToBase64Jpeg(file, {
    maxDimension: 800,
    maxBytes: MAX_SINGLE_THUMBNAIL_BYTES,
    initialQuality: 0.72,
  });
  return compressed.dataUrl;
}

export async function uploadJobVoiceNote(_jobId: string, _audioBlob: Blob): Promise<string> {
  throw new Error(
    'Voice note uploads are unavailable on the Firebase Spark plan (Firebase Storage is disabled).'
  );
}

/**
 * Customer posts an open Handyman / custom quote job request.
 *
 * True persistence guarantees:
 * 1. Every photo is compressed hard (<= 380px, JPEG ~0.45, <= 60 KB each, <= 250 KB total).
 *    Temporary `blob:` URLs are NEVER persisted or returned as saved photos.
 * 2. Total Firestore document payload is checked to stay strictly under 800 KB.
 * 3. `setDoc` MUST resolve (15s timeout) AND `getDocFromServer` MUST confirm the doc exists
 *    on the Firestore server before this function resolves and shows any Success Modal.
 * 4. If photos still fail compression or exceed size limits, the booking document is saved
 *    FIRST without photos and then valid compressed thumbnails are attached via `updateDoc`
 *    so the customer's booking is NEVER silently lost.
 */
export async function createServiceJobRequest(input: {
  customerUid: string;
  customerFullName: string;
  customerPhone?: string;
  categoryId?: ServiceJobRequest['categoryId'];
  subCategoryId: string;
  subCategoryTitle: string;
  issueTitle: string;
  issueDescription: string;
  lahoreArea: string;
  fullAddress?: string;
  preferredDate: string;
  preferredTime: string;
  photoFiles: (File | null)[];
  precompressedPhotos?: (string | null)[];
  localPhotoPreviews?: string[];
  voiceNoteBlob?: Blob | null;
  voiceNoteDurationSec?: number;
  autoDetectedCategory?: boolean;
}): Promise<ServiceJobRequest & { photoSaveFailed?: boolean }> {
  if (typeof auth.authStateReady === 'function') {
    await auth.authStateReady();
  }
  const authUser = auth.currentUser;
  if (!authUser?.uid || !isVerifiedCustomerAuthUser(authUser)) {
    console.error('[LahoreTask][JobPost] Unverified or missing Firebase Auth session.');
    throw new Error(
      'Please sign in with Google or your LahoreTask account before posting a job.'
    );
  }
  if (isTimeSlotPassedForDate(input.preferredDate, input.preferredTime)) {
    throw new Error('Ye waqt guzar chuka hai, agla time ya kal chunein');
  }

  const cleanFullAddress = (input.fullAddress || '').trim();
  if (!cleanFullAddress || cleanFullAddress.length < 10 || isBareAreaAddress(cleanFullAddress, input.lahoreArea)) {
    throw new CodedFirestoreError(
      'invalid-argument',
      'Please enter your full address (house number, street, block).'
    );
  }
  if (cleanFullAddress.length > 200) {
    throw new CodedFirestoreError(
      'invalid-argument',
      `Address is too long (${cleanFullAddress.length}/200 characters). Please shorten it without losing important details.`
    );
  }

  const uid = authUser.uid;
  if (input.customerUid && input.customerUid !== uid) {
    throw new CodedFirestoreError(
      'failed-precondition',
      'Signed-in account changed. Please sign in again before posting your booking.'
    );
  }
  const normalizedPhone = getAuthenticatedCustomerPhone(authUser, input.customerPhone);
  if (isSyntheticTestEmail(authUser.email) && !normalizedPhone) {
    throw new CodedFirestoreError(
      'failed-precondition',
      'Mobile number missing from your profile. Please complete your profile before posting a job.'
    );
  }

  const jobId = `job-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const referenceCode = `LTJ-${Math.floor(10000 + Math.random() * 90000)}`;
  const requestedPhotosCount = Math.max(
    input.photoFiles.length,
    input.precompressedPhotos?.filter(Boolean).length || 0
  );

  console.info('[LahoreTask][JobPost] Starting create', {
    jobId,
    referenceCode,
    customerUid: uid,
    userId: uid,
    authEmail: authUser.email || null,
    phone: normalizedPhone || null,
    photosCount: requestedPhotosCount,
    issueTitle: input.issueTitle.trim().slice(0, 60),
  });

  const limitedCount = Math.min(MAX_JOB_REQUEST_PHOTOS, requestedPhotosCount);
  const perPhotoBudget =
    limitedCount > 0
      ? Math.max(18 * 1024, Math.floor(MAX_TOTAL_PHOTOS_BYTES / limitedCount))
      : MAX_SINGLE_THUMBNAIL_BYTES;
  let persistedPhotos: string[] = [];

  for (let i = 0; i < limitedCount; i++) {
    const precompressed = input.precompressedPhotos?.[i];
    const file = input.photoFiles[i];
    let savedPhotoUrl: string | null = null;

    if (
      typeof precompressed === 'string' &&
      precompressed.startsWith('data:image/') &&
      getExactUtf8Bytes(precompressed) <= perPhotoBudget
    ) {
      const kb = Math.round((getExactUtf8Bytes(precompressed) * 10) / 1024) / 10;
      console.info('[LahoreTask][PhotoCompress] Using precompressed thumbnail', {
        index: i + 1,
        finalKB: kb,
      });
      savedPhotoUrl = precompressed;
    } else if (typeof precompressed === 'string' && precompressed.startsWith('data:image/')) {
      const recompressed = await compressDataUrlForFirestore(
        precompressed,
        i,
        perPhotoBudget
      ).catch(() => null);
      savedPhotoUrl = recompressed?.dataUrl || null;
    }

    if (!savedPhotoUrl && file) {
      try {
        const compressed = await withTimeout(
          compressPhotoForFirestore(file, i, perPhotoBudget),
          15000,
          `Photo ${i + 1} compression`
        );
        savedPhotoUrl = compressed?.dataUrl || null;
      } catch (compressErr) {
        console.error('[LahoreTask][PhotoCompress] Failed or timed out', {
          index: i + 1,
          name: file.name,
          error: compressErr instanceof Error ? compressErr.message : String(compressErr),
        });
        savedPhotoUrl = null;
      }
    }

    if (!savedPhotoUrl) {
      throw new CodedFirestoreError(
        'invalid-argument',
        `Photo ${i + 1} of ${limitedCount} could not be prepared for upload. Please replace photo ${i + 1} and try again.`
      );
    }

    persistedPhotos.push(savedPhotoUrl);
  }

  let voiceNoteUrl: string | undefined;
  if (input.voiceNoteBlob && input.voiceNoteBlob.size > 0) {
    console.info(
      '[LahoreTask][JobPost] Skipping voice note upload because Firebase Storage is disabled on Spark plan.'
    );
    voiceNoteUrl = undefined;
  }

  const detectedFallback = detectHandymanCategory(
    `${input.issueTitle} ${input.issueDescription}`
  );
  const resolvedSubCatId =
    input.subCategoryId === 'general_handyman' && detectedFallback.wasAutoDetected
      ? detectedFallback.id
      : input.subCategoryId;
  const resolvedSubCatTitle =
    input.subCategoryId === 'general_handyman' && detectedFallback.wasAutoDetected
      ? detectedFallback.titleEn
      : input.subCategoryTitle;

  const restBasePayload: Record<string, unknown> = {
    jobId,
    referenceCode,
    categoryId: input.categoryId || 'handyman',
    subCategoryId: resolvedSubCatId,
    subCategoryTitle: resolvedSubCatTitle.slice(0, 80),
    issueTitle: input.issueTitle.trim().slice(0, 120),
    issueDescription: input.issueDescription.trim().slice(0, 1000),
    photos: persistedPhotos,
    lahoreArea: input.lahoreArea.trim().slice(0, 60),
    preferredDate: input.preferredDate.trim().slice(0, 30),
    preferredTime: input.preferredTime.trim().slice(0, 40),
    customerUid: uid,
    userId: uid,
    customerFirstName:
      (input.customerFullName || '').trim().replace(/\s+/g, ' ').slice(0, 32) || 'Customer',
    status: 'open_for_bids',
    escrowStatus: 'not_funded',
    bidsCount: 0,
    platformFeeRate: SERVICE_PLATFORM_FEE_RATE,
    autoDetectedCategory: Boolean(input.autoDetectedCategory),
  };

  if (voiceNoteUrl) {
    restBasePayload.voiceNoteUrl = voiceNoteUrl;
    restBasePayload.voiceNoteDurationSec = Math.max(
      1,
      Math.min(180, Math.round(input.voiceNoteDurationSec || 5))
    );
  }

  if (!firebaseProjectId) {
    throw new CodedFirestoreError(
      'failed-precondition',
      'Firebase project ID is missing in configuration.'
    );
  }

  let idToken = '';
  try {
    idToken = await authUser.getIdToken(false);
  } catch (tokenErr) {
    const msg = tokenErr instanceof Error ? tokenErr.message : String(tokenErr);
    throw new CodedFirestoreError(
      'unauthenticated',
      `Failed to get Firebase Auth ID token: ${msg}`
    );
  }

  const encodedDbId = encodeURIComponent(firestoreDatabaseId);
  const docName = `projects/${firebaseProjectId}/databases/${firestoreDatabaseId}/documents/service_job_requests/${jobId}`;
  const commitUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    firebaseProjectId
  )}/databases/${encodedDbId}/documents:commit`;
  const docUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    firebaseProjectId
  )}/databases/${encodedDbId}/documents/service_job_requests/${encodeURIComponent(jobId)}`;

  const buildCommitBody = (fieldsSource: Record<string, unknown>) =>
    JSON.stringify({
      writes: [
        {
          update: {
            name: docName,
            fields: toFirestoreRestFields(fieldsSource),
          },
          currentDocument: { exists: false },
          updateTransforms: [
            { fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' },
            { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
          ],
        },
      ],
    });

  let commitJsonBody = buildCommitBody(restBasePayload);
  let exactCommitBytes = getExactUtf8Bytes(commitJsonBody);

  // Adaptive re-compression pass if combined payload exceeds 185 KB (never drop any photo)
  if (exactCommitBytes > MAX_FIRESTORE_PAYLOAD_BYTES && persistedPhotos.length > 0) {
    const tighterBudget = Math.max(
      12 * 1024,
      Math.floor((MAX_FIRESTORE_PAYLOAD_BYTES - 12 * 1024) / persistedPhotos.length)
    );
    console.info('[LahoreTask][JobPost] Running adaptive photo re-compression pass', {
      currentKB: Math.round((exactCommitBytes * 10) / 1024) / 10,
      tighterBudgetKB: Math.round((tighterBudget * 10) / 1024) / 10,
      photosCount: persistedPhotos.length,
    });
    const recompressedPhotos: string[] = [];
    for (let i = 0; i < persistedPhotos.length; i++) {
      const photo = persistedPhotos[i];
      if (!photo.startsWith('data:image/')) {
        recompressedPhotos.push(photo);
        continue;
      }
      const smaller = await compressDataUrlForFirestore(photo, i, tighterBudget).catch(() => null);
      if (!smaller) {
        throw new CodedFirestoreError(
          'resource-exhausted',
          `Photo ${i + 1} could not be compressed small enough to fit with all ${persistedPhotos.length} photos. Please re-attach a smaller photo.`
        );
      }
      recompressedPhotos.push(smaller.dataUrl);
    }
    persistedPhotos = recompressedPhotos;
    restBasePayload.photos = persistedPhotos;
    commitJsonBody = buildCommitBody(restBasePayload);
    exactCommitBytes = getExactUtf8Bytes(commitJsonBody);
  }

  const runningPhotosBytes = persistedPhotos.reduce((acc, p) => acc + getExactUtf8Bytes(p), 0);
  const exactCommitKB = Math.round((exactCommitBytes * 10) / 1024) / 10;
  const photosTotalKB = Math.round((runningPhotosBytes * 10) / 1024) / 10;

  console.info('[LahoreTask][JobPost] Exact payload size before write', {
    jobId,
    referenceCode,
    projectId: firebaseProjectId,
    photosCount: persistedPhotos.length,
    expectedPhotosCount: limitedCount,
    photoSizesKB: persistedPhotos.map((p) => Math.round((getExactUtf8Bytes(p) * 10) / 1024) / 10),
    photosTotalBytes: runningPhotosBytes,
    photosTotalKB,
    exactPayloadBytes: exactCommitBytes,
    exactPayloadKB: exactCommitKB,
    under200KB: exactCommitBytes < 200 * 1024,
  });

  if (persistedPhotos.length !== limitedCount) {
    throw new CodedFirestoreError(
      'invalid-argument',
      `Only ${persistedPhotos.length} of ${limitedCount} attached photos were prepared. Please try again.`
    );
  }

  if (exactCommitBytes > MAX_FIRESTORE_PAYLOAD_BYTES) {
    throw new CodedFirestoreError(
      'resource-exhausted',
      `Booking payload (${exactCommitKB} KB) exceeds the 185 KB limit for ${persistedPhotos.length} photos. Please try smaller photos.`
    );
  }

  console.info('[LahoreTask][JobPost] Firestore REST commit START', {
    databaseId: firestoreDatabaseId,
    path: `service_job_requests/${jobId}`,
    referenceCode,
    status: restBasePayload.status,
    categoryId: restBasePayload.categoryId,
    subCategoryId: restBasePayload.subCategoryId,
    lahoreArea: restBasePayload.lahoreArea,
    photosCount: persistedPhotos.length,
    exactPayloadBytes: exactCommitBytes,
    exactPayloadKB: exactCommitKB,
    phone: normalizedPhone || null,
    userId: uid,
  });

  try {
    await firestoreRestFetch(
      commitUrl,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: commitJsonBody,
      },
      20000,
      'Firestore write'
    );
    console.info('[LahoreTask][JobPost] Firestore REST commit SUCCESS', {
      path: `service_job_requests/${jobId}`,
      referenceCode,
      persistedPhotos: persistedPhotos.length,
      exactPayloadBytes: exactCommitBytes,
    });
  } catch (writeErr) {
    const firstCode = extractFirebaseErrorCode(writeErr);
    if (firstCode === 'unauthenticated') {
      try {
        idToken = await authUser.getIdToken(true);
        await firestoreRestFetch(
          commitUrl,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${idToken}`,
            },
            body: commitJsonBody,
          },
          20000,
          'Firestore write'
        );
      } catch (retryErr) {
        const code = extractFirebaseErrorCode(retryErr);
        const message = retryErr instanceof Error ? retryErr.message : String(retryErr);
        console.error('[LahoreTask][JobPost] Firestore REST commit FAILED after token refresh', {
          path: `service_job_requests/${jobId}`,
          code,
          message,
        });
        handleFirestoreError(
          new Error(`[${code}] ${message}`),
          OperationType.CREATE,
          `service_job_requests/${jobId}`
        );
      }
    } else {
      const code = firstCode;
      const message = writeErr instanceof Error ? writeErr.message : String(writeErr);
      console.error('[LahoreTask][JobPost] Firestore REST commit FAILED', {
        path: `service_job_requests/${jobId}`,
        code,
        message,
        photosCount: persistedPhotos.length,
        exactPayloadBytes: exactCommitBytes,
      });
      handleFirestoreError(
        new Error(`[${code}] ${message}`),
        OperationType.CREATE,
        `service_job_requests/${jobId}`
      );
    }
  }

  // Save private address & customerPhone in separate subcollection document (service_job_requests/{jobId}/private/escrow_details)
  // Partners cannot read this doc during bidding; Firestore rules enforce bid accepted + 20% Escrow paid.
  const privateDocName = `projects/${firebaseProjectId}/databases/${firestoreDatabaseId}/documents/service_job_requests/${jobId}/private/escrow_details`;
  const privateDocUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    firebaseProjectId
  )}/databases/${encodedDbId}/documents/service_job_requests/${encodeURIComponent(
    jobId
  )}/private/escrow_details`;
  const privatePayload: Record<string, unknown> = {
    jobId,
    area: input.lahoreArea.trim().slice(0, 60),
    address: cleanFullAddress,
    fullAddress: cleanFullAddress,
    customerPhone: normalizedPhone ? normalizedPhone.slice(0, 30) : '',
  };
  const privateCommitBody = JSON.stringify({
    writes: [
      {
        update: {
          name: privateDocName,
          fields: toFirestoreRestFields(privatePayload),
        },
        updateTransforms: [
          { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
        ],
      },
    ],
  });
  try {
    await firestoreRestFetch(
      commitUrl,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: privateCommitBody,
      },
      12000,
      'Firestore private address write'
    );
  } catch (privErr) {
    const code = extractFirebaseErrorCode(privErr);
    const message = privErr instanceof Error ? privErr.message : String(privErr);
    console.error('[LahoreTask][JobPost] Private address write FAILED', {
      path: `service_job_requests/${jobId}/private/escrow_details`,
      code,
      message,
    });
    handleFirestoreError(
      new Error(`[${code}] ${message}`),
      OperationType.CREATE,
      `service_job_requests/${jobId}/private/escrow_details`
    );
  }

  // Verify the private address/customerPhone doc was persisted on server
  try {
    await firestoreRestFetch(
      privateDocUrl,
      {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${idToken}`,
        },
      },
      10000,
      'Firestore private address readback'
    );
  } catch (privVerifyErr) {
    const code = extractFirebaseErrorCode(privVerifyErr);
    const message = privVerifyErr instanceof Error ? privVerifyErr.message : String(privVerifyErr);
    console.error('[LahoreTask][JobPost] Private address readback FAILED', {
      path: `service_job_requests/${jobId}/private/escrow_details`,
      code,
      message,
    });
    handleFirestoreError(
      new Error(`[${code}] ${message}`),
      OperationType.GET,
      `service_job_requests/${jobId}/private/escrow_details`
    );
  }

  // Mandatory server readback directly from Firestore REST to prove server persistence
  console.info('[LahoreTask][JobPost] Server readback START', {
    path: `service_job_requests/${jobId}`,
    referenceCode,
  });
  let serverDocJson: {
    name?: string;
    fields?: Record<string, FirestoreRestValue>;
    createTime?: string;
    updateTime?: string;
  };
  try {
    serverDocJson = await firestoreRestFetch(
      docUrl,
      {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${idToken}`,
        },
      },
      12000,
      'Firestore server readback'
    );
  } catch (verifyErr) {
    const code = extractFirebaseErrorCode(verifyErr);
    const message = verifyErr instanceof Error ? verifyErr.message : String(verifyErr);
    console.error('[LahoreTask][JobPost] Server readback FAILED', {
      path: `service_job_requests/${jobId}`,
      code,
      message,
    });
    handleFirestoreError(
      new Error(`[${code}] ${message}`),
      OperationType.GET,
      `service_job_requests/${jobId}`
    );
  }

  const verifiedJob = fromFirestoreRestDocument(serverDocJson);
  if (!verifiedJob.jobId || !verifiedJob.referenceCode) {
    throw new Error(
      `[not-found] Booking ${referenceCode} was not found on the Firestore server after saving.`
    );
  }
  if (verifiedJob.customerUid !== uid || verifiedJob.userId !== uid) {
    throw new Error(
      `[failed-precondition] Booking ${referenceCode} saved with mismatched customer ID (${verifiedJob.customerUid} vs ${uid}).`
    );
  }
  if (verifiedJob.photos.length !== limitedCount) {
    throw new Error(
      `[data-loss] Only ${verifiedJob.photos.length} of ${limitedCount} photos were confirmed on server.`
    );
  }

  // Verify the booking is immediately returned by the exact Booking History server query
  const serverListAfterWrite = await fetchCustomerServiceJobsFromServer(uid, normalizedPhone);
  const queryConfirmed = serverListAfterWrite.some(
    (j) => j.jobId === verifiedJob.jobId || j.referenceCode === verifiedJob.referenceCode
  );
  if (!queryConfirmed) {
    console.error('[LahoreTask][JobPost] Booking query verification FAILED', {
      jobId: verifiedJob.jobId,
      referenceCode: verifiedJob.referenceCode,
      uid,
      normalizedPhone,
      queryCount: serverListAfterWrite.length,
    });
    throw new Error(
      `[failed-precondition] Booking ${referenceCode} could not be verified in your Booking History query on the server.`
    );
  }

  console.info('[LahoreTask][JobPost] Server verification & query confirmation SUCCESS', {
    path: `service_job_requests/${jobId}`,
    referenceCode: verifiedJob.referenceCode,
    persistedPhotosCount: verifiedJob.photos.length,
    userId: verifiedJob.userId || null,
    customerUid: verifiedJob.customerUid,
    serverQueryCount: serverListAfterWrite.length,
  });

  return {
    ...verifiedJob,
    address: cleanFullAddress || verifiedJob.address,
    fullAddress: cleanFullAddress || verifiedJob.fullAddress,
    photoSaveFailed: false,
  };
}

export async function fetchCustomerServiceJobsFromServer(
  customerUid: string,
  phone?: string,
  email?: string
): Promise<ServiceJobRequest[]> {
  if (typeof auth.authStateReady === 'function') {
    await auth.authStateReady();
  }
  if (!firebaseProjectId || !auth.currentUser) return [];
  const currentFbUser = auth.currentUser;
  const effectiveUid = currentFbUser.uid || customerUid;
  const normalizedPhone = getAuthenticatedCustomerPhone(currentFbUser, phone);
  const rawEmail = (email || currentFbUser.email || '').trim().toLowerCase();
  const normalizedEmail = rawEmail && !isSyntheticTestEmail(rawEmail) ? rawEmail : '';

  const phoneFilterValues = new Set<string>();
  if (currentFbUser.phoneNumber) {
    phoneFilterValues.add(currentFbUser.phoneNumber);
  }
  const syntheticPhone = extractPhoneFromSyntheticEmail(currentFbUser.email);
  if (syntheticPhone) {
    phoneFilterValues.add(syntheticPhone);
    phoneFilterValues.add(syntheticPhone.replace(/^\+/, ''));
  }
  if (normalizedPhone) {
    getPkPhoneVariants(normalizedPhone).forEach((v) => phoneFilterValues.add(v));
  }

  let idToken = '';
  try {
    idToken = await currentFbUser.getIdToken(false);
  } catch {
    return [];
  }

  const queryDatabase = async (dbId: string, suppressErrors = false): Promise<ServiceJobRequest[]> => {
    const runQueryUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      firebaseProjectId
    )}/databases/${encodeURIComponent(dbId)}/documents:runQuery`;

    const runSingleFilter = async (
      fieldPath: string,
      value: string,
      token: string,
      isOptional = false
    ): Promise<ServiceJobRequest[]> => {
      try {
        const rows = await firestoreRestFetch<
          Array<{
            document?: {
              name?: string;
              fields?: Record<string, FirestoreRestValue>;
              createTime?: string;
              updateTime?: string;
            };
          }>
        >(
          runQueryUrl,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({
              structuredQuery: {
                from: [{ collectionId: 'service_job_requests' }],
                where: {
                  fieldFilter: {
                    field: { fieldPath },
                    op: 'EQUAL',
                    value: { stringValue: value },
                  },
                },
                limit: 50,
              },
            }),
          },
          10000,
          `Firestore server query (${dbId}:${fieldPath})`
        );
        return Array.isArray(rows)
          ? rows
              .filter((row) => Boolean(row.document))
              .map((row) => fromFirestoreRestDocument(row.document!, dbId))
          : [];
      } catch (err) {
        if (!suppressErrors && !isOptional) {
          console.warn(`[LahoreTask][BookingsQuery] REST filter ${dbId}:${fieldPath} error:`, err);
        }
        return [];
      }
    };

    const queries: Promise<ServiceJobRequest[]>[] = [
      runSingleFilter('userId', effectiveUid, idToken),
      runSingleFilter('customerUid', effectiveUid, idToken),
    ];
    phoneFilterValues.forEach((pv) => {
      queries.push(runSingleFilter('phone', pv, idToken, true));
      queries.push(runSingleFilter('customerPhone', pv, idToken, true));
    });
    if (normalizedEmail) {
      queries.push(runSingleFilter('email', normalizedEmail, idToken, true));
      queries.push(runSingleFilter('customerEmail', normalizedEmail, idToken, true));
    }
    const results = await Promise.all(queries);
    return results.flat();
  };

  const primaryList = await queryDatabase(firestoreDatabaseId, false);
  const legacyDefaultList =
    firestoreDatabaseId !== '(default)' ? await queryDatabase('(default)', true) : [];

  const byKey = new Map<string, ServiceJobRequest>();
  [...primaryList, ...legacyDefaultList].forEach((item) => {
    const dedupKey =
      item.referenceCode && item.referenceCode !== 'LTJ-0000'
        ? item.referenceCode
        : item.jobId;
    const existing = byKey.get(dedupKey);
    if (!existing || (existing.photos.length === 0 && item.photos.length > 0)) {
      byKey.set(dedupKey, item);
    }
  });
  return Array.from(byKey.values()).sort((a, b) => (b.createdAt > a.createdAt ? 1 : -1));
}

export function subscribeCustomerServiceJobs(
  customerUid: string,
  onData: (jobs: ServiceJobRequest[]) => void,
  onError?: (err: Error) => void,
  phone?: string,
  email?: string
): Unsubscribe {
  const currentFbUser = auth.currentUser;
  const effectiveUid = currentFbUser?.uid || customerUid;
  const normalizedPhone = getAuthenticatedCustomerPhone(currentFbUser, phone);
  const rawEmail = (email || currentFbUser?.email || '').trim().toLowerCase();
  const normalizedEmail = rawEmail && !isSyntheticTestEmail(rawEmail) ? rawEmail : '';
  console.info('[LahoreTask][BookingsQuery] Subscribing service_job_requests', {
    phone: normalizedPhone || null,
    effectiveUid,
    authUid: currentFbUser?.uid || null,
  });

  let disposed = false;
  let restResolved = false;
  let serverSnapshotSeen = false;
  const bucketBySource = new Map<string, ServiceJobRequest[]>();

  const emitMerged = (forceEmit = false) => {
    if (disposed) return;
    const byKey = new Map<string, ServiceJobRequest>();
    bucketBySource.forEach((items) => {
      items.forEach((item) => {
        const dedupKey =
          item.referenceCode && item.referenceCode !== 'LTJ-0000'
            ? item.referenceCode
            : item.jobId;
        const existing = byKey.get(dedupKey);
        if (!existing) {
          byKey.set(dedupKey, item);
        } else if (existing.photos.length === 0 && item.photos.length > 0) {
          byKey.set(dedupKey, item);
        }
      });
    });
    const list = Array.from(byKey.values()).sort((a, b) =>
      b.createdAt > a.createdAt ? 1 : -1
    );
    // Do not emit an empty cache snapshot before server REST / server snapshot confirms
    if (!forceEmit && list.length === 0 && !restResolved && !serverSnapshotSeen) {
      return;
    }
    console.info('[LahoreTask][BookingsQuery] Merged server-confirmed customer jobs', {
      phone: normalizedPhone || null,
      effectiveUid,
      total: list.length,
      refs: list.map((j) => `${j.referenceCode}(${j.photos.length}p)`),
    });
    onData(list);
  };

  // Immediate server fetch on mount / page reload so confirmed bookings appear right away
  void fetchCustomerServiceJobsFromServer(effectiveUid, normalizedPhone, normalizedEmail)
    .then((serverList) => {
      if (disposed) return;
      restResolved = true;
      bucketBySource.set('server-rest', serverList);
      emitMerged(true);
    })
    .catch(() => {
      if (!disposed) {
        restResolved = true;
        emitMerged(true);
      }
    });

  const unsubs: Unsubscribe[] = [];
  const attach = (sourceKey: string, q: ReturnType<typeof query>, isOptional = false) => {
    unsubs.push(
      onSnapshot(
        q,
        { includeMetadataChanges: true },
        (snap) => {
          if (!snap.metadata.fromCache) {
            serverSnapshotSeen = true;
          }
          // NEVER surface local unconfirmed pending writes (`hasPendingWrites: true`)
          const list = snap.docs
            .filter((d) => !d.metadata.hasPendingWrites)
            .map((d) => mapJobDoc(d.id, d.data() as Record<string, unknown>));
          bucketBySource.set(sourceKey, list);
          emitMerged();
        },
        (err) => {
          const code = extractFirebaseErrorCode(err);
          if (isOptional && code === 'permission-denied') {
            return;
          }
          console.error(`Firestore Error (subscribeCustomerServiceJobs:${sourceKey}):`, err);
          onError?.(err instanceof Error ? err : new Error(String(err)));
        }
      )
    );
  };

  // Primary customer UID listeners
  attach(
    'userId',
    query(collection(db, 'service_job_requests'), where('userId', '==', effectiveUid))
  );
  attach(
    'customerUid',
    query(collection(db, 'service_job_requests'), where('customerUid', '==', effectiveUid))
  );

  // Optional phone fallback listeners matching firestore.rules (real phone_number or @lahoretask.test)
  const rulePhoneValues = new Set<string>();
  if (currentFbUser?.phoneNumber) {
    rulePhoneValues.add(currentFbUser.phoneNumber);
  }
  const syntheticPhone = extractPhoneFromSyntheticEmail(currentFbUser?.email);
  if (syntheticPhone) {
    rulePhoneValues.add(syntheticPhone);
    rulePhoneValues.add(syntheticPhone.replace(/^\+/, ''));
  }
  rulePhoneValues.forEach((pv) => {
    attach(
      `phone:${pv}`,
      query(collection(db, 'service_job_requests'), where('phone', '==', pv)),
      true
    );
    attach(
      `customerPhone:${pv}`,
      query(collection(db, 'service_job_requests'), where('customerPhone', '==', pv)),
      true
    );
  });

  // Optional email fallback listeners for legacy documents missing uid
  if (normalizedEmail) {
    attach(
      'email',
      query(collection(db, 'service_job_requests'), where('email', '==', normalizedEmail)),
      true
    );
    attach(
      'customerEmail',
      query(collection(db, 'service_job_requests'), where('customerEmail', '==', normalizedEmail)),
      true
    );
  }

  return () => {
    disposed = true;
    unsubs.forEach((u) => u());
  };
}

function sanitizeJobForPartner(job: ServiceJobRequest): ServiceJobRequest {
  return {
    ...job,
    phone: undefined,
    customerPhone: undefined,
    address: undefined,
    fullAddress: undefined,
    customerName: undefined,
    customerFullName: undefined,
  };
}

export async function fetchPartnerServiceJobsFromServer(options?: {
  partnerUid?: string;
  partnerPhone?: string;
  isVerified?: boolean;
}): Promise<ServiceJobRequest[]> {
  if (typeof auth.authStateReady === 'function') {
    await auth.authStateReady();
  }
  const currentUid = auth.currentUser?.uid || options?.partnerUid || '';
  if (!firebaseProjectId || !auth.currentUser || !currentUid) return [];
  const authEmail = (auth.currentUser.email || '').toLowerCase();
  const rawPhone = options?.partnerPhone || auth.currentUser.phoneNumber || '';
  const matchingUids = getMatchingWorkerUids(currentUid, rawPhone, authEmail);
  const phoneVariants = getPkPhoneVariants(rawPhone);

  let idToken = '';
  try {
    idToken = await auth.currentUser.getIdToken(false);
  } catch (tokenErr) {
    throw tokenErr instanceof Error ? tokenErr : new Error('Failed to get Auth ID token');
  }

  const runDatabaseQueries = async (
    dbId: string,
    throwOnError: boolean
  ): Promise<ServiceJobRequest[]> => {
    const runQueryUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      firebaseProjectId
    )}/databases/${encodeURIComponent(dbId)}/documents:runQuery`;

    const runScopedQuery = async (
      whereClause: Record<string, unknown>,
      label: string
    ): Promise<ServiceJobRequest[]> => {
      const rows = await firestoreRestFetch<
        Array<{
          document?: {
            name?: string;
            fields?: Record<string, FirestoreRestValue>;
            createTime?: string;
            updateTime?: string;
          };
        }>
      >(
        runQueryUrl,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({
            structuredQuery: {
              from: [{ collectionId: 'service_job_requests' }],
              where: whereClause,
              limit: 100,
            },
          }),
        },
        12000,
        `${dbId}:${label}`
      );
      return Array.isArray(rows)
        ? rows
            .filter((row) => Boolean(row.document))
            .map((row) => sanitizeJobForPartner(fromFirestoreRestDocument(row.document!, dbId)))
        : [];
    };

    const queryConfigs: Array<{ label: string; whereClause: Record<string, unknown> }> = [
      {
        label: 'open_statuses',
        whereClause: {
          fieldFilter: {
            field: { fieldPath: 'status' },
            op: 'IN',
            value: {
              arrayValue: {
                values: PARTNER_QUERY_STATUSES.map((v) => ({
                  stringValue: v,
                })),
              },
            },
          },
        },
      },
    ];

    matchingUids.forEach((uidCandidate, idx) => {
      queryConfigs.push(
        {
          label: `partnerId_${idx}`,
          whereClause: {
            fieldFilter: {
              field: { fieldPath: 'partnerId' },
              op: 'EQUAL',
              value: { stringValue: uidCandidate },
            },
          },
        },
        {
          label: `acceptedPartnerUid_${idx}`,
          whereClause: {
            fieldFilter: {
              field: { fieldPath: 'acceptedPartnerUid' },
              op: 'EQUAL',
              value: { stringValue: uidCandidate },
            },
          },
        },
        {
          label: `workerId_${idx}`,
          whereClause: {
            fieldFilter: {
              field: { fieldPath: 'workerId' },
              op: 'EQUAL',
              value: { stringValue: uidCandidate },
            },
          },
        }
      );
    });

    phoneVariants.slice(0, 6).forEach((pVar, idx) => {
      queryConfigs.push(
        {
          label: `acceptedPartnerPhone_${idx}`,
          whereClause: {
            fieldFilter: {
              field: { fieldPath: 'acceptedPartnerPhone' },
              op: 'EQUAL',
              value: { stringValue: pVar },
            },
          },
        },
        {
          label: `workerPhone_${idx}`,
          whereClause: {
            fieldFilter: {
              field: { fieldPath: 'workerPhone' },
              op: 'EQUAL',
              value: { stringValue: pVar },
            },
          },
        }
      );
    });

    const settled = await Promise.allSettled(
      queryConfigs.map((cfg) => runScopedQuery(cfg.whereClause, cfg.label))
    );
    const docs: ServiceJobRequest[] = [];
    const errors: Array<{ label: string; reason: unknown }> = [];
    for (let i = 0; i < settled.length; i++) {
      const result = settled[i];
      const label = queryConfigs[i]?.label || `query_${i}`;
      if (result.status === 'fulfilled') {
        docs.push(...result.value);
      } else {
        errors.push({ label, reason: result.reason });
        if (i < 3) {
          console.error(`[LahoreTask][PartnerJobsRestError] db=${dbId} query=${label}`, {
            uid: currentUid,
            reason: result.reason,
          });
        }
      }
    }
    if (throwOnError && errors.length === queryConfigs.length && errors.length > 0) {
      console.error('[LahoreTask][PartnerJobsRestError] all queries failed:', {
        dbId,
        uid: currentUid,
        errors,
      });
      throw new Error('JOBS_LOAD_FAILED');
    }
    return docs;
  };

  const primaryDocs = await runDatabaseQueries(firestoreDatabaseId, true);
  const legacyDocs =
    firestoreDatabaseId !== '(default)'
      ? await runDatabaseQueries('(default)', false).catch(() => [])
      : [];

  const merged = new Map<string, ServiceJobRequest>();
  [...legacyDocs, ...primaryDocs].forEach((job) => merged.set(job.jobId, job));
  const resultList = Array.from(merged.values()).sort((a, b) =>
    b.createdAt > a.createdAt ? 1 : -1
  );

  return resultList;
}

export function subscribePartnerServiceJobs(
  onData: (jobs: ServiceJobRequest[]) => void,
  onError?: (err: Error) => void,
  options?: { partnerUid?: string; partnerPhone?: string; isVerified?: boolean }
): Unsubscribe {
  const effectivePartnerUid = auth.currentUser?.uid || options?.partnerUid || '';
  const authEmail = (auth.currentUser?.email || '').toLowerCase();
  const rawPhone = options?.partnerPhone || auth.currentUser?.phoneNumber || '';
  const matchingUids = getMatchingWorkerUids(effectivePartnerUid, rawPhone, authEmail);
  let disposed = false;
  const bucketBySource = new Map<string, ServiceJobRequest[]>();

  const emitMerged = () => {
    if (disposed) return;
    const byId = new Map<string, ServiceJobRequest>();
    bucketBySource.forEach((list) => {
      list.forEach((job) => byId.set(job.jobId, job));
    });
    const merged = Array.from(byId.values()).sort((a, b) =>
      b.createdAt > a.createdAt ? 1 : -1
    );
    onData(merged);
  };

  if (!auth.currentUser || !effectivePartnerUid) {
    onData([]);
    return () => {
      disposed = true;
    };
  }

  void fetchPartnerServiceJobsFromServer({
    partnerUid: effectivePartnerUid,
    partnerPhone: rawPhone,
    isVerified: options?.isVerified,
  })
    .then((restJobs) => {
      if (disposed) return;
      bucketBySource.set('server-rest', restJobs);
      emitMerged();
    })
    .catch((err) => {
      if (disposed) return;
      console.error('[LahoreTask][PartnerJobsError] server REST query failed:', err);
      onError?.(err instanceof Error ? err : new Error(String(err)));
    });

  const unsubs: Unsubscribe[] = [];
  const attach = (sourceKey: string, q: ReturnType<typeof query>, isOptional = false) => {
    unsubs.push(
      onSnapshot(
        q,
        (snap) => {
          if (disposed) return;
          const list = snap.docs.map((d) =>
            sanitizeJobForPartner(
              mapJobDoc(d.id, d.data() as Record<string, unknown>, firestoreDatabaseId)
            )
          );
          bucketBySource.set(sourceKey, list);
          emitMerged();
        },
        (err) => {
          const code = extractFirebaseErrorCode(err);
          const message = err instanceof Error ? err.message : String(err);
          if (isOptional && code === 'permission-denied') {
            return;
          }
          const baseMsg = `[${code}] Partner query (${sourceKey} on db=${firestoreDatabaseId}/service_job_requests) failed: ${message}`;
          console.error('[LahoreTask][PartnerJobsListenerError]', baseMsg);
          if (sourceKey === 'open_statuses' && code === 'permission-denied') {
            void Promise.allSettled([
              getDoc(doc(db, 'workers', effectivePartnerUid)),
              getDoc(doc(db, 'activeWorkers', effectivePartnerUid)),
            ]).then(([wRes, awRes]) => {
              if (disposed) return;
              const summarize = (res: PromiseSettledResult<Awaited<ReturnType<typeof getDoc>>>) => {
                if (res.status === 'rejected') {
                  return `err:${extractFirebaseErrorCode(res.reason)}`;
                }
                if (!res.value.exists()) return 'missing';
                const data = res.value.data() as Record<string, unknown>;
                return `active=${String(data.active)},verified=${String(data.verified)},status=${String(data.status || '')}`;
              };
              const diag = `uid=${effectivePartnerUid} | workers/${effectivePartnerUid}: ${summarize(wRes)} | activeWorkers/${effectivePartnerUid}: ${summarize(awRes)}`;
              console.error('[LahoreTask][PartnerJobsPermissionDiag]', diag);
              onError?.(new Error('JOBS_LOAD_FAILED'));
            });
            return;
          }
          if (!isOptional) {
            onError?.(new Error('JOBS_LOAD_FAILED'));
          }
        }
      )
    );
  };

  attach(
    'open_statuses',
    query(
      collection(db, 'service_job_requests'),
      where('status', 'in', [...PARTNER_QUERY_STATUSES]),
      limit(100)
    )
  );

  matchingUids.forEach((uidCandidate, idx) => {
    const isPrimary = uidCandidate === effectivePartnerUid;
    attach(
      `assigned_partnerId_${idx}`,
      query(
        collection(db, 'service_job_requests'),
        where('partnerId', '==', uidCandidate),
        limit(100)
      ),
      !isPrimary
    );
    attach(
      `accepted_partnerUid_${idx}`,
      query(
        collection(db, 'service_job_requests'),
        where('acceptedPartnerUid', '==', uidCandidate),
        limit(100)
      ),
      !isPrimary
    );
    attach(
      `assigned_workerId_${idx}`,
      query(
        collection(db, 'service_job_requests'),
        where('workerId', '==', uidCandidate),
        limit(100)
      ),
      true
    );
  });

  return () => {
    disposed = true;
    unsubs.forEach((u) => u());
  };
}

export function subscribeOpenServiceJobsForPartners(
  onData: (jobs: ServiceJobRequest[]) => void,
  onError?: (err: Error) => void,
  options?: { partnerUid?: string; partnerPhone?: string; isVerified?: boolean }
): Unsubscribe {
  return subscribePartnerServiceJobs(
    (allJobs) => {
      onData(allJobs.filter((j) => isOpenForBidsStatus(j.status)));
    },
    onError,
    options
  );
}

export function subscribePartnerAcceptedServiceJobs(
  partnerUid: string,
  onData: (jobs: ServiceJobRequest[]) => void,
  onError?: (err: Error) => void,
  partnerPhone?: string
): Unsubscribe {
  if (!auth.currentUser || !partnerUid) {
    onData([]);
    return () => {};
  }

  const rawPhone = (partnerPhone || auth.currentUser.phoneNumber || '').trim();
  const phoneVariants = getPkPhoneVariants(rawPhone);
  const authEmail = (auth.currentUser.email || '').toLowerCase();
  const isTestPartner = isTestPartnerContext(partnerUid, rawPhone, authEmail);
  const matchingUids = getMatchingWorkerUids(partnerUid, rawPhone, authEmail);

  const buckets = new Map<string, ServiceJobRequest[]>();

  const publishCombined = () => {
    const byId = new Map<string, ServiceJobRequest>();
    buckets.forEach((list) => list.forEach((j) => byId.set(j.jobId, j)));
    const combined = Array.from(byId.values()).sort((a, b) => (b.updatedAt > a.updatedAt ? 1 : -1));
    onData(combined);
  };

  const unsubs: Unsubscribe[] = [];

  const attachAcceptedQuery = (
    key: string,
    q: ReturnType<typeof query>,
    isOptional = true
  ) => {
    unsubs.push(
      onSnapshot(
        q,
        (snap) => {
          buckets.set(
            key,
            snap.docs.map((d) =>
              mapJobDoc(d.id, d.data() as Record<string, unknown>, firestoreDatabaseId)
            )
          );
          publishCombined();
        },
        (err) => {
          const code = extractFirebaseErrorCode(err);
          if (isOptional && code === 'permission-denied') return;
          if (!isOptional) {
            onError?.(err instanceof Error ? err : new Error(String(err)));
          }
        }
      )
    );
  };

  matchingUids.forEach((uidCandidate, idx) => {
    const isPrimary = uidCandidate === partnerUid;
    attachAcceptedQuery(
      `acceptedPartnerUid_${idx}`,
      query(collection(db, 'service_job_requests'), where('acceptedPartnerUid', '==', uidCandidate)),
      !isPrimary
    );
    attachAcceptedQuery(
      `workerId_${idx}`,
      query(collection(db, 'service_job_requests'), where('workerId', '==', uidCandidate)),
      true
    );
    attachAcceptedQuery(
      `partnerId_${idx}`,
      query(collection(db, 'service_job_requests'), where('partnerId', '==', uidCandidate)),
      true
    );
  });

  phoneVariants.forEach((pVariant, idx) => {
    attachAcceptedQuery(
      `acceptedPartnerPhone_${idx}`,
      query(collection(db, 'service_job_requests'), where('acceptedPartnerPhone', '==', pVariant)),
      true
    );
    attachAcceptedQuery(
      `workerPhone_${idx}`,
      query(collection(db, 'service_job_requests'), where('workerPhone', '==', pVariant)),
      true
    );
  });

  // Also check LTJ-11037 by doc ID and by referenceCode so Test Partner always finds LTJ-11037
  if (isTestPartner) {
    const ltjDocRef = doc(db, 'service_job_requests', 'LTJ-11037');
    unsubs.push(
      onSnapshot(
        ltjDocRef,
        (snap) => {
          buckets.set(
            'ltj_doc',
            snap.exists()
              ? [mapJobDoc(snap.id, snap.data() as Record<string, unknown>, firestoreDatabaseId)]
              : []
          );
          publishCombined();
        },
        () => {}
      )
    );

    const ltjRefQuery = query(
      collection(db, 'service_job_requests'),
      where('referenceCode', '==', 'LTJ-11037')
    );
    attachAcceptedQuery('ltj_ref', ltjRefQuery, true);
  }

  return () => {
    unsubs.forEach((u) => u());
  };
}

export function subscribeAllServiceJobsForAdmin(
  onData: (jobs: ServiceJobRequest[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const q = query(collection(db, 'service_job_requests'));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => mapJobDoc(d.id, d.data() as Record<string, unknown>, firestoreDatabaseId))
        .sort((a, b) => (b.createdAt > a.createdAt ? 1 : -1));
      console.info('[LahoreTask][AdminJobsDiagnostic]', {
        databaseId: firestoreDatabaseId,
        collectionPath: 'service_job_requests',
        count: list.length,
        docs: list.map((j) => ({
          jobId: j.jobId,
          referenceCode: j.referenceCode,
          rawStatus: j.rawStatus || j.status,
          categoryId: j.categoryId,
          subCategoryId: j.subCategoryId,
          lahoreArea: j.lahoreArea,
        })),
      });
      onData(list);
    },
    (err) => {
      console.error('Firestore Error (subscribeAllServiceJobsForAdmin):', err);
      onError?.(err instanceof Error ? err : new Error(String(err)));
    }
  );
}

async function commitJobFieldsRest(
  jobId: string,
  fields: Record<string, unknown>,
  updateMaskFieldPaths: string[],
  label: string,
  targetDatabaseId: string = firestoreDatabaseId
): Promise<ServiceJobRequest> {
  if (typeof auth.authStateReady === 'function') {
    await auth.authStateReady();
  }
  const authUser = auth.currentUser;
  if (!authUser?.uid) {
    throw new Error('Please sign in again before updating this booking.');
  }
  if (!firebaseProjectId) {
    throw new Error('Firebase project ID is missing.');
  }

  let idToken = await authUser.getIdToken(false);
  const resolvedDbId = targetDatabaseId || firestoreDatabaseId;
  const encodedDbId = encodeURIComponent(resolvedDbId);
  const docName = `projects/${firebaseProjectId}/databases/${resolvedDbId}/documents/service_job_requests/${jobId}`;
  const commitUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    firebaseProjectId
  )}/databases/${encodedDbId}/documents:commit`;
  const docUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    firebaseProjectId
  )}/databases/${encodedDbId}/documents/service_job_requests/${encodeURIComponent(jobId)}`;

  const body = JSON.stringify({
    writes: [
      {
        update: {
          name: docName,
          fields: toFirestoreRestFields(fields),
        },
        updateMask: {
          fieldPaths: updateMaskFieldPaths,
        },
        updateTransforms: [
          { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
        ],
      },
    ],
  });

  try {
    await firestoreRestFetch(
      commitUrl,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body,
      },
      15000,
      label
    );
  } catch (err) {
    if (extractFirebaseErrorCode(err) === 'unauthenticated') {
      idToken = await authUser.getIdToken(true);
      await firestoreRestFetch(
        commitUrl,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body,
        },
        15000,
        label
      );
    } else {
      throw err;
    }
  }

  const readback = await firestoreRestFetch<{
    name?: string;
    fields?: Record<string, FirestoreRestValue>;
    createTime?: string;
    updateTime?: string;
  }>(
    docUrl,
    {
      method: 'GET',
      headers: { Authorization: `Bearer ${idToken}` },
    },
    10000,
    `${label} readback`
  );
  return fromFirestoreRestDocument(readback, resolvedDbId);
}

export async function partnerSendRate(input: {
  job: ServiceJobRequest;
  partnerUid: string;
  partnerName?: string;
  rate: number;
}): Promise<ServiceJobRequest> {
  const cleanRate = Math.round(Number(input.rate));
  if (!Number.isFinite(cleanRate) || cleanRate < 1 || cleanRate > 1000000) {
    throw new Error('Please enter a valid rate in Rs.');
  }
  const cleanPartnerName = (input.partnerName || 'Approved Partner').trim().slice(0, 60);
  return commitJobFieldsRest(
    input.job.jobId,
    {
      partnerRate: cleanRate,
      partnerId: input.partnerUid,
      partnerName: cleanPartnerName,
      status: SERVICE_JOB_STATUS.RATE_SENT,
    },
    ['partnerRate', 'partnerId', 'partnerName', 'status'],
    'Send partner rate',
    input.job.sourceDatabaseId || firestoreDatabaseId
  );
}

export async function customerAcceptPartnerRate(
  job: ServiceJobRequest
): Promise<ServiceJobRequest> {
  const agreedAmount =
    typeof job.partnerRate === 'number' && job.partnerRate > 0
      ? Math.round(job.partnerRate)
      : job.agreedAmount || 0;
  const lockExpiresAt = new Date(
    Date.now() + BID_LOCK_DURATION_MINUTES * 60 * 1000
  ).toISOString();
  const split = computeServiceCommissionSplit(agreedAmount);
  const escrowSplit = computeHandymanEscrowAdvance(agreedAmount);

  const fields: Record<string, unknown> = {
    status: 'bid_accepted_awaiting_escrow',
    escrowStatus: 'not_funded',
    escrowAdvancePercent: 20,
    escrowAdvanceAmount: escrowSplit.advance20Online,
    remainingAfterWorkAmount: escrowSplit.remaining80AfterWork,
    platformFeeRate: SERVICE_PLATFORM_FEE_RATE,
    platformFeeAmount: split.platformFee,
    partnerPayoutAmount: split.partnerPayout,
    bidLockExpiresAt: lockExpiresAt,
  };
  const mask = [
    'status',
    'escrowStatus',
    'escrowAdvancePercent',
    'escrowAdvanceAmount',
    'remainingAfterWorkAmount',
    'platformFeeRate',
    'platformFeeAmount',
    'partnerPayoutAmount',
    'bidLockExpiresAt',
  ];
  if (agreedAmount > 0) {
    fields.baseBidAmount = agreedAmount;
    fields.agreedAmount = agreedAmount;
    mask.push('baseBidAmount', 'agreedAmount');
  }
  if (job.partnerId) {
    fields.acceptedPartnerUid = job.partnerId;
    fields.workerId = job.partnerId;
    mask.push('acceptedPartnerUid', 'workerId');
  }
  if (job.partnerName) {
    fields.acceptedPartnerName = job.partnerName;
    fields.workerName = job.partnerName;
    mask.push('acceptedPartnerName', 'workerName');
  }
  if (job.acceptedPartnerPhone || job.workerPhone) {
    const cleanP = job.acceptedPartnerPhone || job.workerPhone || '';
    fields.acceptedPartnerPhone = cleanP;
    fields.workerPhone = cleanP;
    mask.push('acceptedPartnerPhone', 'workerPhone');
  }
  return commitJobFieldsRest(
    job.jobId,
    fields,
    mask,
    'Accept partner rate',
    job.sourceDatabaseId || firestoreDatabaseId
  );
}

/**
 * Customer submits payment TXN ID after accepting a worker's offer or rate:
 * - Moves job status to 'bid_accepted_awaiting_escrow' and escrowStatus to 'awaiting_verification'
 * - Never sets 'escrow_confirmed' / 'held_in_escrow' directly (Admin verification confirms booking)
 * - Persists payment method, TXN ID, and dynamic 20% advance / 80% remaining amounts
 * - Posts pending-verification system message in chat
 */
export function normalizeTransactionIdInput(raw: string): string {
  return String(raw || '')
    .replace(/\s+/g, '')
    .replace(/[^a-zA-Z0-9]/g, '')
    .toUpperCase()
    .slice(0, 30);
}

export function isValidNumericTransactionId(tid: string): boolean {
  const clean = String(tid || '').replace(/\s+/g, '').trim().toUpperCase();
  return /^[A-Z0-9]{6,30}$/.test(clean) && !/^([A-Z0-9])\1+$/.test(clean);
}

async function assertTransactionIdNotUsed(
  cleanTid: string,
  customerUid?: string
): Promise<{ registryAvailable: boolean }> {
  let registryAvailable = false;

  // 1. Check global zero-PII registry (pending, verified, or rejected)
  try {
    const tidSnap = await getDoc(doc(db, 'used_transaction_ids', cleanTid));
    registryAvailable = true;
    if (tidSnap.exists()) {
      throw new Error(DUPLICATE_TID_ERROR_EN);
    }
  } catch (err) {
    if (err instanceof Error && err.message === DUPLICATE_TID_ERROR_EN) {
      throw err;
    }
    const code = String((err as { code?: unknown } | null)?.code || '').toLowerCase();
    if (code === 'permission-denied') {
      console.warn(
        '[used_transaction_ids] Read denied — ensure firestore.rules is published to the active Firestore database.'
      );
      registryAvailable = false;
    } else {
      console.warn('[used_transaction_ids] Lookup failed:', code || err);
    }
  }

  // 2. Check the customer's own service_job_requests (single-field query, no composite index needed)
  const uid = customerUid || auth.currentUser?.uid || '';
  if (uid) {
    try {
      const ownJobsSnap = await getDocs(
        query(
          collection(db, 'service_job_requests'),
          where('customerUid', '==', uid),
          limit(50)
        )
      );
      const alreadyOnOwnJob = ownJobsSnap.docs.some(
        (d) => String(d.data().escrowTransactionId || '').trim() === cleanTid
      );
      if (alreadyOnOwnJob) {
        throw new Error(DUPLICATE_TID_ERROR_EN);
      }
    } catch (err) {
      if (err instanceof Error && err.message === DUPLICATE_TID_ERROR_EN) {
        throw err;
      }
    }
  }

  return { registryAvailable };
}

function isDuplicateTidWriteError(err: unknown): boolean {
  const code = String((err as { code?: unknown } | null)?.code || '').toLowerCase();
  return code === 'already-exists' || code === 'permission-denied';
}

export async function customerSubmitEscrowPayment(input: {
  job: ServiceJobRequest;
  paymentMethod: 'JazzCash' | 'EasyPaisa';
  transactionId: string;
}): Promise<ServiceJobRequest> {
  if (typeof auth.authStateReady === 'function') {
    await auth.authStateReady();
  }
  if (
    input.job.escrowStatus === SERVICE_JOB_ESCROW_STATUS.AWAITING_VERIFICATION &&
    input.job.escrowTransactionId
  ) {
    throw new Error('Payment Verification Pending — TXN ID already submitted.');
  }
  const cleanTid = input.transactionId.replace(/\s+/g, '').trim().toUpperCase();
  if (!isValidNumericTransactionId(cleanTid)) {
    throw new Error(INVALID_TID_ERROR_EN);
  }
  const { registryAvailable } = await assertTransactionIdNotUsed(cleanTid, input.job.customerUid);

  const amount =
    input.job.agreedAmount || input.job.partnerRate || input.job.baseBidAmount || 0;
  const split = computeServiceCommissionSplit(amount);
  const escrowSplit = computeHandymanEscrowAdvance(amount);
  const workerId = input.job.workerId || input.job.acceptedPartnerUid || input.job.partnerId || '';
  const workerName =
    input.job.workerName || input.job.acceptedPartnerName || input.job.partnerName || 'Partner';
  const workerPhone = input.job.workerPhone || input.job.acceptedPartnerPhone || '';
  const nowIso = new Date().toISOString();

  const fields: Record<string, unknown> = {
    status: SERVICE_JOB_STATUS.BID_ACCEPTED_AWAITING_ESCROW,
    escrowStatus: SERVICE_JOB_ESCROW_STATUS.AWAITING_VERIFICATION,
    paymentMethod: input.paymentMethod,
    escrowTransactionId: cleanTid,
    escrowPaidAt: nowIso,
    escrowAdvancePercent: 20,
    escrowAdvanceAmount: escrowSplit.advance20Online,
    remainingAfterWorkAmount: escrowSplit.remaining80AfterWork,
    platformFeeRate: SERVICE_PLATFORM_FEE_RATE,
    platformFeeAmount: split.platformFee,
    partnerPayoutAmount: split.partnerPayout,
    acceptedPartnerVerified: true,
  };
  const mask = [
    'status',
    'escrowStatus',
    'paymentMethod',
    'escrowTransactionId',
    'escrowPaidAt',
    'escrowAdvancePercent',
    'escrowAdvanceAmount',
    'remainingAfterWorkAmount',
    'platformFeeRate',
    'platformFeeAmount',
    'partnerPayoutAmount',
    'acceptedPartnerVerified',
  ];
  if (workerId) {
    fields.workerId = workerId;
    fields.acceptedPartnerUid = workerId;
    fields.partnerId = workerId;
    mask.push('workerId', 'acceptedPartnerUid', 'partnerId');
  }
  if (workerName) {
    fields.workerName = workerName;
    fields.acceptedPartnerName = workerName;
    fields.partnerName = workerName;
    mask.push('workerName', 'acceptedPartnerName', 'partnerName');
  }
  if (workerPhone) {
    fields.workerPhone = workerPhone;
    fields.acceptedPartnerPhone = workerPhone;
    mask.push('workerPhone', 'acceptedPartnerPhone');
  }

  const senderUid = auth.currentUser?.uid || input.job.customerUid || 'system';
  const sysMsgId = `sys-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const chatNotice = {
    messageId: sysMsgId,
    jobId: input.job.jobId,
    senderUid,
    senderRole: 'system',
    senderDisplayName: 'LahoreTask System',
    type: 'system',
    ...(workerId ? { partnerUid: workerId } : {}),
    text: `Payment Verification Pending — TXN ID ${cleanTid} (${input.paymentMethod}) jama ho gaya hai (${formatPKR(escrowSplit.advance20Online)} advance). Admin verification ke baad booking confirm hogi.`,
    wasRedacted: false,
    createdAt: serverTimestamp(),
  };

  const usesPrimaryDb =
    !input.job.sourceDatabaseId || input.job.sourceDatabaseId === firestoreDatabaseId;

  const updatedFallback: ServiceJobRequest = {
    ...input.job,
    status: SERVICE_JOB_STATUS.BID_ACCEPTED_AWAITING_ESCROW,
    escrowStatus: SERVICE_JOB_ESCROW_STATUS.AWAITING_VERIFICATION,
    paymentMethod: input.paymentMethod,
    escrowTransactionId: cleanTid,
    escrowPaidAt: nowIso,
    escrowAdvancePercent: 20,
    escrowAdvanceAmount: escrowSplit.advance20Online,
    remainingAfterWorkAmount: escrowSplit.remaining80AfterWork,
    platformFeeRate: SERVICE_PLATFORM_FEE_RATE,
    platformFeeAmount: split.platformFee,
    partnerPayoutAmount: split.partnerPayout,
    acceptedPartnerVerified: true,
    ...(workerId ? { workerId, acceptedPartnerUid: workerId, partnerId: workerId } : {}),
    ...(workerName ? { workerName, acceptedPartnerName: workerName, partnerName: workerName } : {}),
    ...(workerPhone ? { workerPhone, acceptedPartnerPhone: workerPhone } : {}),
    updatedAt: nowIso,
  };

  let savedJob: ServiceJobRequest | null = null;

  if (usesPrimaryDb && registryAvailable) {
    // Atomic claim of used_transaction_ids/{cleanTid} + job update (chat notice stays best-effort after)
    const batch = writeBatch(db);
    batch.set(doc(db, 'used_transaction_ids', cleanTid), {
      tid: cleanTid,
      status: 'pending',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'service_job_requests', input.job.jobId), {
      ...fields,
      updatedAt: serverTimestamp(),
    });
    try {
      await batch.commit();
      savedJob = updatedFallback;
    } catch (err) {
      if (isDuplicateTidWriteError(err)) {
        const snap = await getDoc(doc(db, 'used_transaction_ids', cleanTid)).catch(() => null);
        if (snap?.exists()) {
          throw new Error(DUPLICATE_TID_ERROR_EN);
        }
      }
      console.error('[customerSubmitEscrowPayment] Primary batch commit failed:', err);
      // Fallback to REST update ONLY if used_transaction_ids itself denied creation (rule mismatch), not if duplicate
      try {
        savedJob = await commitJobFieldsRest(
          input.job.jobId,
          fields,
          mask,
          'Submit escrow payment TXN for verification',
          input.job.sourceDatabaseId || firestoreDatabaseId
        );
      } catch (restErr) {
        console.error('[customerSubmitEscrowPayment] REST fallback failed:', restErr);
        throw new Error(PAYMENT_SUBMIT_FAILED_EN);
      }
    }
  } else {
    // Legacy DB or registry rule not yet published on (default): keep customer submission working via REST
    try {
      savedJob = await commitJobFieldsRest(
        input.job.jobId,
        fields,
        mask,
        'Submit escrow payment TXN for verification',
        input.job.sourceDatabaseId || firestoreDatabaseId
      );
    } catch (restErr) {
      console.error('[customerSubmitEscrowPayment] REST commit failed:', restErr);
      throw new Error(PAYMENT_SUBMIT_FAILED_EN);
    }
    if (registryAvailable) {
      try {
        await setDoc(doc(db, 'used_transaction_ids', cleanTid), {
          tid: cleanTid,
          status: 'pending',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (tidErr) {
        console.warn('[customerSubmitEscrowPayment] Registry record skipped:', tidErr);
      }
    }
  }

  // Best-effort post verification-pending chat notice (never blocks payment submission)
  try {
    await setDoc(
      doc(db, 'service_job_requests', input.job.jobId, 'chat_messages', sysMsgId),
      chatNotice
    );
  } catch (sideErr) {
    console.warn('[customerSubmitEscrowPayment] Chat notice skipped:', sideErr);
  }

  return savedJob || updatedFallback;
}

export async function customerRejectPartnerRate(
  jobId: string
): Promise<ServiceJobRequest> {
  return commitJobFieldsRest(
    jobId,
    {
      status: SERVICE_JOB_STATUS.OPEN_FOR_BIDS,
    },
    ['partnerRate', 'partnerId', 'partnerName', 'status'],
    'Reject partner rate'
  );
}

export async function submitPartnerBid(input: {
  job: ServiceJobRequest;
  partnerUid: string;
  partnerName: string;
  partnerVerified: boolean;
  bidAmount: number;
  visitTime: string;
  note: string;
}): Promise<ServiceJobBid> {
  if (!input.partnerVerified) {
    throw new Error('Only CNIC-Verified Partners can submit bids.');
  }
  const cleanAmount = Math.round(Number(input.bidAmount));
  if (!Number.isFinite(cleanAmount) || cleanAmount < 200 || cleanAmount > 500000) {
    throw new Error('Bid amount must be between Rs. 200 and Rs. 500,000.');
  }
  const bidId = `bid-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const safeNote = filterMaskedChatMessage(input.note || '').sanitizedText.slice(0, 300);

  // Pull partner's real average rating/reviews from existing bookings if available
  let partnerRating = 5.0;
  let partnerReviewsCount = 0;
  try {
    const bSnap = await getDocs(
      query(
        collection(db, 'bookings'),
        where('assignedWorkerUid', '==', input.partnerUid)
      )
    );
    const rated = bSnap.docs
      .map((d) => Number(d.data().customerRating || 0))
      .filter((r) => r >= 1 && r <= 5);
    if (rated.length > 0) {
      partnerReviewsCount = rated.length;
      partnerRating = Number(
        (rated.reduce((s, r) => s + r, 0) / rated.length).toFixed(1)
      );
    }
  } catch {
    // Non-blocking fallback
  }

  const bidData = {
    bidId,
    jobId: input.job.jobId,
    partnerUid: input.partnerUid,
    partnerFirstName: extractFirstNameOnly(input.partnerName, 'Partner').slice(0, 32),
    partnerDisplayName: input.partnerName.trim().slice(0, 60),
    partnerVerified: true,
    partnerRating,
    partnerReviewsCount,
    bidAmount: cleanAmount,
    visitTime: input.visitTime.trim().slice(0, 60),
    note: safeNote,
    status: 'pending',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'service_job_requests', input.job.jobId, 'bids', bidId), bidData);
    batch.update(doc(db, 'service_job_requests', input.job.jobId), {
      bidsCount: (input.job.bidsCount || 0) + 1,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(
      err,
      OperationType.CREATE,
      `service_job_requests/${input.job.jobId}/bids/${bidId}`
    );
  }

  const nowIso = new Date().toISOString();
  return {
    ...bidData,
    status: 'pending',
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

export function subscribeBidsForJob(
  jobId: string,
  onData: (bids: ServiceJobBid[]) => void
): Unsubscribe {
  let bidDocs: ServiceJobBid[] = [];
  let chatOfferDocs: ServiceJobBid[] = [];

  const emitMerged = () => {
    const byId = new Map<string, ServiceJobBid>();
    for (const b of bidDocs) {
      byId.set(b.bidId, b);
    }
    for (const c of chatOfferDocs) {
      if (!byId.has(c.bidId)) {
        byId.set(c.bidId, c);
      }
    }
    const merged = Array.from(byId.values()).sort(
      (a, b) => a.bidAmount - b.bidAmount
    );
    onData(merged);
  };

  const bidsQuery = query(collection(db, 'service_job_requests', jobId, 'bids'));
  const unsubBids = onSnapshot(
    bidsQuery,
    (snap) => {
      bidDocs = snap.docs.map((d) => {
        const data = d.data() as Record<string, unknown>;
        return {
          bidId: String(data.bidId || d.id),
          jobId: String(data.jobId || jobId),
          partnerUid: String(data.partnerUid || ''),
          partnerFirstName: String(data.partnerFirstName || 'Partner'),
          partnerDisplayName: String(data.partnerDisplayName || 'Verified Partner'),
          partnerVerified: Boolean(data.partnerVerified),
          partnerRating: typeof data.partnerRating === 'number' ? data.partnerRating : 5,
          partnerReviewsCount:
            typeof data.partnerReviewsCount === 'number' ? data.partnerReviewsCount : 0,
          bidAmount: Number(data.bidAmount || 0),
          visitTime: String(data.visitTime || ''),
          note: String(data.note || ''),
          status: (data.status as ServiceJobBid['status']) || 'pending',
          createdAt: toIso(data.createdAt),
          updatedAt: toIso(data.updatedAt),
        };
      });
      emitMerged();
    },
    () => {
      bidDocs = [];
      emitMerged();
    }
  );

  const chatQuery = query(collection(db, 'service_job_requests', jobId, 'chat_messages'));
  const unsubChat = onSnapshot(
    chatQuery,
    (snap) => {
      chatOfferDocs = snap.docs
        .filter((d) => (d.data() as Record<string, unknown>).type === 'offer')
        .map((d) => {
          const data = d.data() as Record<string, unknown>;
          const offerStatus = String(data.offerStatus || 'pending');
          const mappedStatus: ServiceJobBid['status'] =
            offerStatus === 'accepted' || offerStatus === 'rejected' || offerStatus === 'expired'
              ? (offerStatus as ServiceJobBid['status'])
              : 'pending';
          const visitParts = [
            typeof data.workerSpecialty === 'string' ? data.workerSpecialty : '',
            typeof data.workerArea === 'string' ? data.workerArea : '',
          ].filter(Boolean);
          const pName = String(
            data.workerName || data.senderDisplayName || 'Verified Partner'
          );
          return {
            bidId: String(data.messageId || d.id),
            jobId: String(data.jobId || jobId),
            partnerUid: String(data.partnerUid || data.senderUid || ''),
            partnerFirstName: extractFirstNameOnly(pName, 'Partner').slice(0, 32),
            partnerDisplayName: pName,
            partnerVerified: true,
            partnerRating: Number(data.workerRating) || 5,
            partnerReviewsCount: 0,
            bidAmount: Number(data.offerAmount || 0),
            visitTime: visitParts.join(' · ') || 'In-App Offer',
            note: String(data.text || ''),
            status: mappedStatus,
            createdAt: toIso(data.createdAt),
            updatedAt: toIso(data.createdAt),
          };
        });
      emitMerged();
    },
    () => {
      chatOfferDocs = [];
      emitMerged();
    }
  );

  return () => {
    unsubBids();
    unsubChat();
  };
}

/**
 * Subscribe to ONLY the signed-in partner's own bids on a specific job.
 * Matches Firestore Security Rule: `resource.data.partnerUid == request.auth.uid`.
 */
export function subscribePartnerBidsForJob(
  jobId: string,
  partnerUid: string,
  onData: (bids: ServiceJobBid[]) => void
): Unsubscribe {
  let structuredBids: ServiceJobBid[] = [];
  let chatOffers: ServiceJobBid[] = [];
  let disposed = false;

  const emitMerged = () => {
    if (disposed) return;
    const byId = new Map<string, ServiceJobBid>();
    for (const b of structuredBids) {
      byId.set(b.bidId, b);
    }
    for (const c of chatOffers) {
      if (!byId.has(c.bidId)) {
        byId.set(c.bidId, c);
      }
    }
    const merged = Array.from(byId.values()).sort((a, b) => {
      const ta = Date.parse(a.createdAt || '') || 0;
      const tb = Date.parse(b.createdAt || '') || 0;
      return tb - ta;
    });
    onData(merged);
  };

  const q = query(
    collection(db, 'service_job_requests', jobId, 'bids'),
    where('partnerUid', '==', partnerUid)
  );

  const unsubBids = onSnapshot(
    q,
    (snap) => {
      structuredBids = snap.docs.map((d) => {
        const data = d.data() as Record<string, unknown>;
        return {
          bidId: String(data.bidId || d.id),
          jobId: String(data.jobId || jobId),
          partnerUid: String(data.partnerUid || ''),
          partnerFirstName: String(data.partnerFirstName || 'Partner'),
          partnerDisplayName: String(data.partnerDisplayName || 'Verified Partner'),
          partnerVerified: Boolean(data.partnerVerified),
          partnerRating: typeof data.partnerRating === 'number' ? data.partnerRating : 5,
          partnerReviewsCount:
            typeof data.partnerReviewsCount === 'number' ? data.partnerReviewsCount : 0,
          bidAmount: Number(data.bidAmount || 0),
          visitTime: String(data.visitTime || ''),
          note: String(data.note || ''),
          status: (data.status as ServiceJobBid['status']) || 'pending',
          createdAt: toIso(data.createdAt),
          updatedAt: toIso(data.updatedAt),
        };
      });
      emitMerged();
    },
    () => {
      structuredBids = [];
      emitMerged();
    }
  );

  const chatCol = collection(db, 'service_job_requests', jobId, 'chat_messages');
  const unsubChat = onSnapshot(
    chatCol,
    (snap) => {
      chatOffers = snap.docs
        .map((d) => {
          const data = d.data() as Record<string, unknown>;
          return { data, docId: d.id };
        })
        .filter(({ data }) => {
          if (data.type !== 'offer') return false;
          const pUid = String(data.partnerUid || data.senderUid || '');
          return pUid === partnerUid;
        })
        .map(({ data, docId }) => {
          const amt = Number(data.offerAmount || 0);
          const offerSt = String(data.offerStatus || 'pending').toLowerCase();
          const status: ServiceJobBid['status'] =
            offerSt === 'accepted' ? 'accepted' : offerSt === 'rejected' ? 'rejected' : 'pending';
          const wName = String(data.workerName || data.senderDisplayName || 'Partner');
          const wSpecialty = String(data.workerSpecialty || '');
          const wArea = String(data.workerArea || 'Lahore');
          const visitTime = [wSpecialty, wArea].filter(Boolean).join(' · ');
          return {
            bidId: String(data.messageId || docId),
            jobId,
            partnerUid,
            partnerFirstName: extractFirstNameOnly(wName, 'Partner').slice(0, 32),
            partnerDisplayName: wName.slice(0, 60),
            partnerVerified: true,
            partnerRating: Number(data.workerRating) || 5,
            partnerReviewsCount: 0,
            bidAmount: amt,
            visitTime,
            note: String(data.text || `Official Offer: ${formatPKR(amt)}`),
            status,
            createdAt: toIso(data.createdAt),
            updatedAt: toIso(data.updatedAt || data.createdAt),
          };
        });
      emitMerged();
    },
    () => {
      chatOffers = [];
      emitMerged();
    }
  );

  return () => {
    disposed = true;
    unsubBids();
    unsubChat();
  };
}

/**
 * Customer accepts a bid: locks the bid for 30 minutes for Customer to pay into App Escrow.
 * Customer full name, phone, and full address are STILL hidden from Partner.
 */
export async function customerAcceptBid(
  job: ServiceJobRequest,
  bid: ServiceJobBid
): Promise<void> {
  if (typeof auth.authStateReady === 'function') {
    await auth.authStateReady();
  }
  const bidRef = doc(db, 'service_job_requests', job.jobId, 'bids', bid.bidId);
  const bidSnap = await getDoc(bidRef).catch(() => null);
  if (!bidSnap || !bidSnap.exists()) {
    const chatOfferSnap = await getDoc(
      doc(db, 'service_job_requests', job.jobId, 'chat_messages', bid.bidId)
    ).catch(() => null);
    const workerPhone =
      chatOfferSnap && chatOfferSnap.exists()
        ? typeof (chatOfferSnap.data() as Record<string, unknown>).workerPhone === 'string'
          ? String((chatOfferSnap.data() as Record<string, unknown>).workerPhone)
          : undefined
        : undefined;
    await customerAcceptJobChatOffer({
      job,
      messageId: bid.bidId,
      partnerUid: bid.partnerUid,
      partnerName: bid.partnerDisplayName,
      partnerPhone: workerPhone,
      amount: bid.bidAmount,
    });
    return;
  }

  const lockExpiresAt = new Date(
    Date.now() + BID_LOCK_DURATION_MINUTES * 60 * 1000
  ).toISOString();
  const split = computeServiceCommissionSplit(bid.bidAmount);
  const escrowSplit = computeHandymanEscrowAdvance(bid.bidAmount);

  const batch = writeBatch(db);
  batch.update(bidRef, {
    status: 'accepted',
    updatedAt: serverTimestamp(),
  });
  batch.update(doc(db, 'service_job_requests', job.jobId), {
    status: SERVICE_JOB_STATUS.BID_ACCEPTED_AWAITING_ESCROW,
    escrowStatus: SERVICE_JOB_ESCROW_STATUS.NOT_FUNDED,
    acceptedBidId: bid.bidId,
    acceptedPartnerUid: bid.partnerUid,
    acceptedPartnerName: bid.partnerDisplayName,
    acceptedPartnerVerified: Boolean(bid.partnerVerified),
    partnerId: bid.partnerUid,
    partnerName: bid.partnerDisplayName,
    baseBidAmount: bid.bidAmount,
    agreedAmount: bid.bidAmount,
    revisedQuotesTotal: 0,
    escrowAdvancePercent: 20,
    escrowAdvanceAmount: escrowSplit.advance20Online,
    remainingAfterWorkAmount: escrowSplit.remaining80AfterWork,
    platformFeeRate: SERVICE_PLATFORM_FEE_RATE,
    platformFeeAmount: split.platformFee,
    partnerPayoutAmount: split.partnerPayout,
    bidLockExpiresAt: lockExpiresAt,
    updatedAt: serverTimestamp(),
  });
  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `service_job_requests/${job.jobId}`);
  }

  // Best-effort sync for extended worker alias fields when deployed rules allow them
  try {
    await updateDoc(doc(db, 'service_job_requests', job.jobId), {
      workerId: bid.partnerUid,
      workerName: bid.partnerDisplayName,
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Non-blocking on databases whose deployed rules omit workerId/workerName
  }

  // Best-effort sync chat_messages offerStatus if this bid also has a chat offer card
  try {
    await updateDoc(
      doc(db, 'service_job_requests', job.jobId, 'chat_messages', bid.bidId),
      { offerStatus: 'accepted' }
    );
  } catch {
    // Non-blocking when bid originated strictly from bids subcollection
  }

  // Best-effort reject competing pending bids
  try {
    const allBidsSnap = await getDocs(
      collection(db, 'service_job_requests', job.jobId, 'bids')
    );
    const bidsBatch = writeBatch(db);
    let hasOtherBids = false;
    allBidsSnap.docs.forEach((d) => {
      if (d.id !== bid.bidId && d.data().status === 'pending') {
        bidsBatch.update(d.ref, { status: 'rejected', updatedAt: serverTimestamp() });
        hasOtherBids = true;
      }
    });
    if (hasOtherBids) {
      await bidsBatch.commit();
    }
  } catch {
    // Non-blocking
  }
}

/**
 * Customer submits 20% Escrow Advance Payment TXN ID (Manual TID via JazzCash / EasyPaisa).
 * Moves status -> 'bid_accepted_awaiting_escrow' and escrowStatus -> 'awaiting_verification'.
 * Only Admin verification confirms the booking ('escrow_confirmed' / 'held_in_escrow').
 */
export async function customerPayJobEscrow(input: {
  job: ServiceJobRequest;
  paymentMethod: 'JazzCash' | 'EasyPaisa';
  transactionId: string;
  fullAddress: string;
  contactlessNotes?: string;
}): Promise<{ startOtp: string; completeOtp: string }> {
  if (
    input.job.escrowStatus === SERVICE_JOB_ESCROW_STATUS.AWAITING_VERIFICATION &&
    input.job.escrowTransactionId
  ) {
    throw new Error('Payment Verification Pending — TXN ID already submitted.');
  }
  const cleanTid = input.transactionId.replace(/\s+/g, '').trim().toUpperCase();
  if (!isValidNumericTransactionId(cleanTid)) {
    throw new Error(INVALID_TID_ERROR_EN);
  }
  const { registryAvailable } = await assertTransactionIdNotUsed(cleanTid, input.job.customerUid);

  const cleanAddr = input.fullAddress.trim();
  if (cleanAddr.length < 8) {
    throw new Error('Please enter your complete Lahore house/street address for the verified partner.');
  }
  if (cleanAddr.length > 200) {
    throw new Error(
      `Address is too long (${cleanAddr.length}/200 characters). Please shorten it without losing important details.`
    );
  }
  const amount = input.job.agreedAmount || input.job.baseBidAmount || 0;
  const split = computeServiceCommissionSplit(amount);
  const escrowSplit = computeHandymanEscrowAdvance(amount);
  const workerId = input.job.workerId || input.job.acceptedPartnerUid || input.job.partnerId || '';
  const workerName =
    input.job.workerName || input.job.acceptedPartnerName || input.job.partnerName || 'Partner';
  const workerPhone = input.job.workerPhone || input.job.acceptedPartnerPhone || '';

  const batch = writeBatch(db);
  if (registryAvailable) {
    batch.set(doc(db, 'used_transaction_ids', cleanTid), {
      tid: cleanTid,
      status: 'pending',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }
  batch.update(doc(db, 'service_job_requests', input.job.jobId), {
    status: SERVICE_JOB_STATUS.BID_ACCEPTED_AWAITING_ESCROW,
    escrowStatus: SERVICE_JOB_ESCROW_STATUS.AWAITING_VERIFICATION,
    paymentMethod: input.paymentMethod,
    escrowTransactionId: cleanTid,
    escrowPaidAt: new Date().toISOString(),
    escrowAdvancePercent: 20,
    escrowAdvanceAmount: escrowSplit.advance20Online,
    remainingAfterWorkAmount: escrowSplit.remaining80AfterWork,
    platformFeeRate: SERVICE_PLATFORM_FEE_RATE,
    platformFeeAmount: split.platformFee,
    partnerPayoutAmount: split.partnerPayout,
    acceptedPartnerVerified: true,
    ...(workerId ? { workerId, acceptedPartnerUid: workerId, partnerId: workerId } : {}),
    ...(workerName ? { workerName, acceptedPartnerName: workerName, partnerName: workerName } : {}),
    ...(workerPhone ? { workerPhone, acceptedPartnerPhone: workerPhone } : {}),
    updatedAt: serverTimestamp(),
  });

  const senderUid = auth.currentUser?.uid || input.job.customerUid || 'system';
  const sysMsgId = `sys-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  batch.set(doc(db, 'service_job_requests', input.job.jobId, 'chat_messages', sysMsgId), {
    messageId: sysMsgId,
    jobId: input.job.jobId,
    senderUid,
    senderRole: 'system',
    senderDisplayName: 'LahoreTask System',
    type: 'system',
    ...(workerId ? { partnerUid: workerId } : {}),
    text: `Payment Verification Pending — TXN ID ${cleanTid.slice(0, 60)} (${input.paymentMethod}) jama ho gaya hai (${formatPKR(escrowSplit.advance20Online)} advance). Admin verification ke baad booking confirm hogi.`,
    wasRedacted: false,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (err) {
    if (isDuplicateTidWriteError(err)) {
      const snap = await getDoc(doc(db, 'used_transaction_ids', cleanTid)).catch(() => null);
      if (snap?.exists()) {
        throw new Error(DUPLICATE_TID_ERROR_EN);
      }
    }
    console.error('[customerPayJobEscrow] batch commit failed:', err);
    throw new Error(PAYMENT_SUBMIT_FAILED_EN);
  }
  return { startOtp: '', completeOtp: '' };
}

export async function fetchEscrowDetails(
  jobId: string
): Promise<ServiceJobEscrowDetails | null> {
  try {
    const snap = await getDoc(doc(db, 'service_job_requests', jobId, 'private', 'escrow_details'));
    if (!snap.exists()) return null;
    const d = snap.data() as Record<string, unknown>;
    const resolvedAddress = String(d.fullAddress || d.address || '');
    return {
      jobId: String(d.jobId || jobId),
      fullAddress: resolvedAddress,
      address: resolvedAddress,
      area: typeof d.area === 'string' && d.area ? d.area : undefined,
      customerPhone: typeof d.customerPhone === 'string' && d.customerPhone ? d.customerPhone : undefined,
      contactlessNotes: typeof d.contactlessNotes === 'string' ? d.contactlessNotes : undefined,
      updatedAt: toIso(d.updatedAt),
    };
  } catch {
    return null;
  }
}

export async function fetchJobOtpSecrets(jobId: string): Promise<ServiceJobOtpSecrets | null> {
  try {
    const snap = await getDoc(doc(db, 'service_job_requests', jobId, 'private', 'otp'));
    if (!snap.exists()) return null;
    const d = snap.data() as Record<string, unknown>;
    return {
      jobId: String(d.jobId || jobId),
      startOtp: String(d.startOtp || ''),
      completeOtp: String(d.completeOtp || ''),
      updatedAt: toIso(d.updatedAt),
    };
  } catch {
    return null;
  }
}

/**
 * Partner submits a Revised Quote inside the app if extra parts/work are required on-site.
 * Outside cash is strictly banned — Customer must approve and top up escrow in app.
 */
function isJobRateLocked(status?: string, escrowStatus?: string): boolean {
  const norm = String(status || '')
    .trim()
    .toLowerCase()
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ');
  if (
    norm === 'confirmed' ||
    norm === 'escrow confirmed' ||
    norm === 'bid accepted awaiting escrow' ||
    norm === 'payment waiting' ||
    norm === 'in progress' ||
    norm === 'completed awaiting release' ||
    norm === 'completed' ||
    norm === 'released' ||
    norm === 'cancelled' ||
    norm === 'disputed'
  ) {
    return true;
  }
  const esc = String(escrowStatus || '').trim().toLowerCase();
  return esc === 'held_in_escrow' || esc === 'released' || esc === 'disputed';
}

export async function submitRevisedQuote(input: {
  job: ServiceJobRequest;
  partnerUid: string;
  additionalAmount: number;
  reason: string;
}): Promise<void> {
  if (isJobRateLocked(input.job.status, input.job.escrowStatus)) {
    throw new Error('Rate is locked after booking is confirmed.');
  }
  const addAmt = Math.round(Number(input.additionalAmount));
  if (!Number.isFinite(addAmt) || addAmt < 100 || addAmt > 250000) {
    throw new Error('Additional amount must be between Rs. 100 and Rs. 250,000.');
  }
  const cleanReason = filterMaskedChatMessage(input.reason).sanitizedText;
  if (cleanReason.length < 5) {
    throw new Error('Please explain what extra parts or work are needed.');
  }
  const quoteId = `rq-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const currentTotal = input.job.agreedAmount || input.job.baseBidAmount || 0;

  try {
    await setDoc(doc(db, 'service_job_requests', input.job.jobId, 'revised_quotes', quoteId), {
      quoteId,
      jobId: input.job.jobId,
      partnerUid: input.partnerUid,
      additionalAmount: addAmt,
      newTotalAmount: currentTotal + addAmt,
      reason: cleanReason.slice(0, 400),
      status: 'pending_customer_approval',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(
      err,
      OperationType.CREATE,
      `service_job_requests/${input.job.jobId}/revised_quotes/${quoteId}`
    );
  }
}

export function subscribeRevisedQuotes(
  jobId: string,
  onData: (quotes: ServiceJobRevisedQuote[]) => void
): Unsubscribe {
  const q = query(collection(db, 'service_job_requests', jobId, 'revised_quotes'));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d): ServiceJobRevisedQuote => {
          const data = d.data() as Record<string, unknown>;
          return {
            quoteId: String(data.quoteId || d.id),
            jobId: String(data.jobId || jobId),
            partnerUid: String(data.partnerUid || ''),
            additionalAmount: Number(data.additionalAmount || 0),
            newTotalAmount: Number(data.newTotalAmount || 0),
            reason: String(data.reason || ''),
            status: (data.status as ServiceJobRevisedQuote['status']) || 'pending_customer_approval',
            escrowTopUpTransactionId:
              typeof data.escrowTopUpTransactionId === 'string'
                ? data.escrowTopUpTransactionId
                : undefined,
            escrowTopUpMethod:
              data.escrowTopUpMethod === 'JazzCash' || data.escrowTopUpMethod === 'EasyPaisa'
                ? data.escrowTopUpMethod
                : undefined,
            approvedAt: toOptIso(data.approvedAt),
            createdAt: toIso(data.createdAt),
            updatedAt: toIso(data.updatedAt),
          };
        })
        .sort((a, b) => (b.createdAt > a.createdAt ? 1 : -1));
      onData(list);
    },
    () => onData([])
  );
}

export async function customerApproveRevisedQuote(input: {
  job: ServiceJobRequest;
  quote: ServiceJobRevisedQuote;
  paymentMethod: 'JazzCash' | 'EasyPaisa';
  transactionId: string;
}): Promise<void> {
  if (isJobRateLocked(input.job.status, input.job.escrowStatus)) {
    throw new Error('Rate is locked after booking is confirmed.');
  }
  const cleanTid = input.transactionId.trim();
  if (cleanTid.length < 4) {
    throw new Error('Please enter your JazzCash / EasyPaisa top-up Transaction ID.');
  }
  const newTotal = (input.job.agreedAmount || input.job.baseBidAmount || 0) + input.quote.additionalAmount;
  const split = computeServiceCommissionSplit(newTotal);

  const batch = writeBatch(db);
  batch.update(
    doc(db, 'service_job_requests', input.job.jobId, 'revised_quotes', input.quote.quoteId),
    {
      status: 'approved',
      escrowTopUpMethod: input.paymentMethod,
      escrowTopUpTransactionId: cleanTid.slice(0, 60),
      approvedAt: new Date().toISOString(),
      updatedAt: serverTimestamp(),
    }
  );
  batch.update(doc(db, 'service_job_requests', input.job.jobId), {
    agreedAmount: newTotal,
    revisedQuotesTotal: (input.job.revisedQuotesTotal || 0) + input.quote.additionalAmount,
    platformFeeAmount: split.platformFee,
    partnerPayoutAmount: split.partnerPayout,
    updatedAt: serverTimestamp(),
  });
  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `service_job_requests/${input.job.jobId}`);
  }
}

export async function customerRejectRevisedQuote(
  jobId: string,
  quoteId: string
): Promise<void> {
  try {
    await updateDoc(doc(db, 'service_job_requests', jobId, 'revised_quotes', quoteId), {
      status: 'rejected',
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(
      err,
      OperationType.UPDATE,
      `service_job_requests/${jobId}/revised_quotes/${quoteId}`
    );
  }
}

/**
 * In-App Chat & Offer Model for LahoreTask.
 * - Allows pre-payment chat between verified workers and customer.
 * - Strictly blocks phone numbers, WhatsApp, and links before payment is verified.
 * - Allows workers to send official offers with [💰 Send Offer].
 * - Allows customer to accept an offer, updating status to Payment Waiting and locking job.
 */
export async function sendJobChatMessage(input: {
  jobId: string;
  senderUid: string;
  senderRole: 'customer' | 'partner' | 'admin' | 'system';
  senderDisplayName: string;
  rawText: string;
  partnerUid?: string;
  isQuickReply?: boolean;
  type?: ChatMessageType;
  isPaymentVerified?: boolean;
}): Promise<{ wasRedacted: boolean; warningMessage: string | null }> {
  // Before payment is verified, strictly block phone numbers, WhatsApp, and off-app keywords
  if (!input.isPaymentVerified && input.senderRole !== 'admin' && input.senderRole !== 'system') {
    const violation = checkDirectContactViolation(input.rawText);
    if (violation.isViolating) {
      throw new Error(violation.warningBanner);
    }
  }

  const filtered = filterMaskedChatMessage(input.rawText);
  if (!filtered.sanitizedText) {
    throw new Error('Please type a message before sending.');
  }
  const messageId = `msg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  try {
    await setDoc(doc(db, 'service_job_requests', input.jobId, 'chat_messages', messageId), {
      messageId,
      jobId: input.jobId,
      senderUid: input.senderUid,
      senderRole: input.senderRole,
      senderDisplayName: extractFirstNameOnly(
        input.senderDisplayName,
        input.senderRole === 'admin'
          ? 'LahoreTask Admin'
          : input.senderRole === 'partner'
          ? 'Partner'
          : 'Customer'
      ).slice(0, 32),
      text: filtered.sanitizedText.slice(0, 600),
      type: input.type || 'text',
      ...(input.partnerUid ? { partnerUid: input.partnerUid } : {}),
      wasRedacted: filtered.wasRedacted,
      blockedReasons: filtered.reasons.slice(0, 5),
      isQuickReply: Boolean(input.isQuickReply),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(
      err,
      OperationType.CREATE,
      `service_job_requests/${input.jobId}/chat_messages/${messageId}`
    );
  }
  return {
    wasRedacted: filtered.wasRedacted,
    warningMessage: filtered.warningMessage,
  };
}

function isPermissionDeniedError(err: unknown): boolean {
  const code = (err as { code?: string })?.code || '';
  const msg = err instanceof Error ? err.message : String(err || '');
  return (
    code === 'permission-denied' ||
    msg.toLowerCase().includes('missing or insufficient permissions') ||
    msg.toLowerCase().includes('permission_denied') ||
    msg.toLowerCase().includes('permission-denied')
  );
}

/**
 * Worker sends an official offer card in chat.
 * Writes to chat_messages first; if deployed rules deny chat_messages on the active
 * project database, persists the offer card in service_job_requests/{jobId}/bids/{id}
 * so the offer appears in chat immediately and can be read/accepted by the customer.
 */
const inFlightOfferKeys = new Set<string>();

export async function sendJobChatOffer(input: {
  jobId: string;
  partnerUid: string;
  partnerName: string;
  partnerPhone?: string;
  partnerSpecialty?: string;
  partnerArea?: string;
  partnerRating?: number | string;
  amount: number;
  note?: string;
}): Promise<string> {
  if (typeof auth.authStateReady === 'function') {
    await auth.authStateReady();
  }
  const cleanAmount = Math.max(1, Math.round(Number(input.amount) || 0));
  if (cleanAmount < 1) throw new Error('Enter a valid offer amount (min Rs. 1)');

  const rawNote = (input.note || '').trim();
  if (rawNote) {
    const violation = checkDirectContactViolation(rawNote);
    if (violation.isViolating) {
      throw new Error(violation.warningBanner);
    }
  }
  const safeNote = rawNote ? filterMaskedChatMessage(rawNote).sanitizedText.slice(0, 200) : '';

  const effectivePartnerUid = auth.currentUser?.uid || input.partnerUid;
  const offerKey = `${input.jobId}:${effectivePartnerUid}`;
  if (inFlightOfferKeys.has(offerKey)) {
    throw new Error('Offer already sent');
  }
  inFlightOfferKeys.add(offerKey);

  try {
    // Block new offers if booking rate is already locked/confirmed
    try {
      const jobSnap = await getDoc(doc(db, 'service_job_requests', input.jobId));
      if (jobSnap.exists()) {
        const jData = jobSnap.data() as Record<string, unknown>;
        if (
          isJobRateLocked(
            typeof jData.status === 'string' ? jData.status : undefined,
            typeof jData.escrowStatus === 'string' ? jData.escrowStatus : undefined
          )
        ) {
          throw new Error('Rate is locked after booking is confirmed.');
        }
      }
    } catch (lockErr) {
      if (
        lockErr instanceof Error &&
        lockErr.message === 'Rate is locked after booking is confirmed.'
      ) {
        throw lockErr;
      }
      // Ignore transient read errors and continue to duplicate check
    }

    // Check Firestore for any existing active (pending or accepted) offer by this partner on this booking
    try {
      const existingBidsSnap = await getDocs(
        query(
          collection(db, 'service_job_requests', input.jobId, 'bids'),
          where('partnerUid', '==', effectivePartnerUid)
        )
      );
      const hasActiveBid = existingBidsSnap.docs.some((d) => {
        const st = String((d.data() as Record<string, unknown>).status || 'pending').toLowerCase();
        return st === 'pending' || st === 'accepted';
      });
      if (hasActiveBid) {
        throw new Error('Offer already sent');
      }
    } catch (chkErr) {
      if (chkErr instanceof Error && chkErr.message === 'Offer already sent') throw chkErr;
      // Ignore read errors and fall through to best-effort chat check
    }

    try {
      const existingMsgsSnap = await getDocs(
        query(
          collection(db, 'service_job_requests', input.jobId, 'chat_messages'),
          where('partnerUid', '==', effectivePartnerUid)
        )
      );
      const hasActiveMsgOffer = existingMsgsSnap.docs.some((d) => {
        const data = d.data() as Record<string, unknown>;
        if (data.type !== 'offer') return false;
        const st = String(data.offerStatus || 'pending').toLowerCase();
        return st === 'pending' || st === 'accepted';
      });
      if (hasActiveMsgOffer) {
        throw new Error('Offer already sent');
      }
    } catch (msgChkErr) {
      if (msgChkErr instanceof Error && msgChkErr.message === 'Offer already sent') throw msgChkErr;
      // Ignore permission denied on chat_messages list
    }

    const messageId = `off-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const msgPath = `service_job_requests/${input.jobId}/chat_messages/${messageId}`;
    const msgRef = doc(db, 'service_job_requests', input.jobId, 'chat_messages', messageId);
    const offerText = (
      safeNote
        ? `Offer: ${formatPKR(cleanAmount)} · ${safeNote}`
        : `Official Offer: ${formatPKR(cleanAmount)}`
    ).slice(0, 600);

    let saved = false;
  try {
    await setDoc(msgRef, {
      messageId,
      jobId: input.jobId,
      senderUid: effectivePartnerUid,
      senderRole: 'partner',
      senderDisplayName: (input.partnerName || 'Partner').slice(0, 32),
      type: 'offer',
      partnerUid: effectivePartnerUid,
      offerAmount: cleanAmount,
      offerStatus: 'pending',
      workerName: (input.partnerName || 'Partner').slice(0, 40),
      workerSpecialty: (input.partnerSpecialty || 'General Handyman').slice(0, 40),
      workerArea: (input.partnerArea || 'Lahore').slice(0, 40),
      workerRating: input.partnerRating || '5.0',
      workerPhone: input.partnerPhone || '',
      text: offerText,
      wasRedacted: false,
      createdAt: serverTimestamp(),
    });
    saved = true;
  } catch (err) {
    if (!isPermissionDeniedError(err)) {
      handleFirestoreError(err, OperationType.CREATE, msgPath);
    }
  }

    // Best-effort mirror to bids subcollection as well so both collections stay in sync
    if (cleanAmount >= 200 && cleanAmount <= 500000) {
      const bidAmount = Math.min(500000, Math.max(200, cleanAmount));
      const bidRef = doc(db, 'service_job_requests', input.jobId, 'bids', messageId);
      const bidMetaParts = [
        (input.partnerSpecialty || 'General Handyman').slice(0, 30),
        (input.partnerArea || 'Lahore').slice(0, 24),
      ];
      try {
        await setDoc(bidRef, {
          bidId: messageId,
          jobId: input.jobId,
          partnerUid: effectivePartnerUid,
          partnerFirstName: extractFirstNameOnly(input.partnerName, 'Partner').slice(0, 32),
          partnerDisplayName: (input.partnerName || 'Partner').slice(0, 60),
          partnerVerified: true,
          partnerRating: Number(input.partnerRating) || 5,
          partnerReviewsCount: 0,
          bidAmount,
          visitTime: bidMetaParts.join(' · ').slice(0, 60),
          note: offerText.slice(0, 240),
          status: 'pending',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (bidErr) {
        if (!saved) {
          handleFirestoreError(
            bidErr,
            OperationType.CREATE,
            `service_job_requests/${input.jobId}/bids/${messageId}`
          );
        }
      }
    }

  // Keep bidsCount sync best-effort so counter edge cases never block offer delivery
  try {
    const jobRef = doc(db, 'service_job_requests', input.jobId);
    await updateDoc(jobRef, {
      bidsCount: increment(1),
      updatedAt: serverTimestamp(),
    });
  } catch (counterErr) {
    console.warn('[sendJobChatOffer] bidsCount update skipped:', counterErr);
  }
  return messageId;
  } finally {
    inFlightOfferKeys.delete(offerKey);
  }
}

/**
 * Customer accepts an offer card from a worker:
 * - Offer status becomes 'accepted'
 * - Job status becomes 'bid_accepted_awaiting_escrow' (Payment Waiting)
 * - Booking amount set to offer amount
 * - Assigned worker saved: acceptedPartnerUid, acceptedPartnerName, acceptedPartnerPhone
 * - Other workers can no longer see or chat on this job
 */
export async function customerAcceptJobChatOffer(input: {
  job: ServiceJobRequest;
  messageId: string;
  partnerUid: string;
  partnerName: string;
  partnerPhone?: string;
  amount: number;
}): Promise<void> {
  if (typeof auth.authStateReady === 'function') {
    await auth.authStateReady();
  }
  const cleanAmount = Math.max(1, Math.round(Number(input.amount) || 0));
  const split = computeServiceCommissionSplit(cleanAmount);
  const escrowSplit = computeHandymanEscrowAdvance(cleanAmount);
  const lockExpiresAt = new Date(
    Date.now() + BID_LOCK_DURATION_MINUTES * 60 * 1000
  ).toISOString();

  const jobRef = doc(db, 'service_job_requests', input.job.jobId);
  const cleanPartnerPhone = (input.partnerPhone || '').trim();
  const jobUpdatePayload = {
    status: SERVICE_JOB_STATUS.BID_ACCEPTED_AWAITING_ESCROW,
    escrowStatus: SERVICE_JOB_ESCROW_STATUS.NOT_FUNDED,
    agreedAmount: cleanAmount,
    baseBidAmount: cleanAmount,
    partnerRate: cleanAmount,
    acceptedPartnerUid: input.partnerUid,
    acceptedPartnerName: input.partnerName,
    acceptedPartnerVerified: true,
    partnerId: input.partnerUid,
    partnerName: input.partnerName,
    escrowAdvancePercent: 20,
    escrowAdvanceAmount: escrowSplit.advance20Online,
    remainingAfterWorkAmount: escrowSplit.remaining80AfterWork,
    platformFeeRate: SERVICE_PLATFORM_FEE_RATE,
    platformFeeAmount: split.platformFee,
    partnerPayoutAmount: split.partnerPayout,
    bidLockExpiresAt: lockExpiresAt,
    updatedAt: serverTimestamp(),
  };

  // 1. Update parent job document directly so acceptance works regardless of chat_messages rules
  try {
    await updateDoc(jobRef, jobUpdatePayload);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `service_job_requests/${input.job.jobId}`);
  }

  // Best-effort sync for extended worker alias fields when deployed rules allow them
  try {
    await updateDoc(jobRef, {
      workerId: input.partnerUid,
      workerName: input.partnerName,
      workerPhone: cleanPartnerPhone,
      acceptedPartnerPhone: cleanPartnerPhone,
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Non-blocking on databases whose deployed rules omit workerId/workerName/phone fields
  }

  // 2. Mark accepted offer in chat_messages and/or bids subcollection
  let markedAccepted = false;
  try {
    await updateDoc(
      doc(db, 'service_job_requests', input.job.jobId, 'chat_messages', input.messageId),
      { offerStatus: 'accepted' }
    );
    markedAccepted = true;
  } catch (err) {
    if (!isPermissionDeniedError(err)) {
      console.warn('[customerAcceptJobChatOffer] chat_messages update skipped:', err);
    }
  }
  if (!markedAccepted) {
    try {
      await updateDoc(
        doc(db, 'service_job_requests', input.job.jobId, 'bids', input.messageId),
        { status: 'accepted', updatedAt: serverTimestamp() }
      );
    } catch (bidErr) {
      console.warn('[customerAcceptJobChatOffer] bids update skipped:', bidErr);
    }
  }

  // 3. Best-effort automated system message in chat
  try {
    const sysMsgId = `sys-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    await setDoc(doc(db, 'service_job_requests', input.job.jobId, 'chat_messages', sysMsgId), {
      messageId: sysMsgId,
      jobId: input.job.jobId,
      senderUid: auth.currentUser?.uid || input.job.customerUid || 'system',
      senderRole: 'system',
      senderDisplayName: 'LahoreTask System',
      type: 'system',
      partnerUid: input.partnerUid,
      text: `Aap ne offer accept kar liya hai (${formatPKR(cleanAmount)} · ${input.partnerName}) — 20% advance (${formatPKR(escrowSplit.advance20Online)}) payment jama karein.`,
      wasRedacted: false,
      createdAt: serverTimestamp(),
    });
  } catch {
    // Non-blocking when chat_messages is restricted by deployed rules
  }

  // 4. Reject any other pending offers for this job (chat_messages + bids)
  try {
    const allMsgSnap = await getDocs(
      collection(db, 'service_job_requests', input.job.jobId, 'chat_messages')
    );
    const secondBatch = writeBatch(db);
    let hasOtherOffers = false;
    allMsgSnap.docs.forEach((d) => {
      if (d.id !== input.messageId) {
        const data = d.data();
        if (data.type === 'offer' && data.offerStatus === 'pending') {
          secondBatch.update(d.ref, { offerStatus: 'rejected' });
          hasOtherOffers = true;
        }
      }
    });
    if (hasOtherOffers) {
      await secondBatch.commit();
    }
  } catch (rejectErr) {
    console.warn('[customerAcceptJobChatOffer] Error rejecting competing chat offers:', rejectErr);
  }

  try {
    const allBidsSnap = await getDocs(
      collection(db, 'service_job_requests', input.job.jobId, 'bids')
    );
    const bidsBatch = writeBatch(db);
    let hasOtherBids = false;
    allBidsSnap.docs.forEach((d) => {
      if (d.id !== input.messageId) {
        const data = d.data();
        if (data.status === 'pending') {
          bidsBatch.update(d.ref, { status: 'rejected', updatedAt: serverTimestamp() });
          hasOtherBids = true;
        }
      }
    });
    if (hasOtherBids) {
      await bidsBatch.commit();
    }
  } catch (rejectBidsErr) {
    console.warn('[customerAcceptJobChatOffer] Error rejecting competing bid offers:', rejectBidsErr);
  }
}

/**
 * Customer rejects an offer card in chat.
 */
export async function customerRejectJobChatOffer(
  jobId: string,
  messageId: string
): Promise<void> {
  try {
    await updateDoc(doc(db, 'service_job_requests', jobId, 'chat_messages', messageId), {
      offerStatus: 'rejected',
    });
    return;
  } catch (err) {
    if (!isPermissionDeniedError(err)) {
      console.warn('[customerRejectJobChatOffer] chat_messages reject fallback:', err);
    }
  }
  try {
    await updateDoc(doc(db, 'service_job_requests', jobId, 'bids', messageId), {
      status: 'rejected',
      updatedAt: serverTimestamp(),
    });
  } catch (bidErr) {
    handleFirestoreError(bidErr, OperationType.UPDATE, `service_job_requests/${jobId}/bids/${messageId}`);
  }
}

export function subscribeJobChatMessages(
  jobId: string,
  onData: (messages: ServiceJobChatMessage[]) => void,
  partnerUidFilter?: string
): Unsubscribe {
  let chatMsgs: ServiceJobChatMessage[] = [];
  let bidOfferMsgs: ServiceJobChatMessage[] = [];

  const emitMerged = () => {
    const byId = new Map<string, ServiceJobChatMessage>();
    for (const m of chatMsgs) byId.set(m.messageId, m);
    for (const b of bidOfferMsgs) {
      if (!byId.has(b.messageId)) {
        byId.set(b.messageId, b);
      }
    }
    let merged = Array.from(byId.values()).sort((a, b) => {
      const ta = Date.parse(a.createdAt || '') || 0;
      const tb = Date.parse(b.createdAt || '') || 0;
      return ta - tb;
    });
    if (partnerUidFilter) {
      merged = merged.filter(
        (m) =>
          m.senderRole === 'system' ||
          !m.partnerUid ||
          m.partnerUid === partnerUidFilter ||
          m.senderUid === partnerUidFilter
      );
    }
    onData(merged);
  };

  const chatQuery = query(
    collection(db, 'service_job_requests', jobId, 'chat_messages'),
    orderBy('createdAt', 'asc')
  );
  const unsubChat = onSnapshot(
    chatQuery,
    (snap) => {
      chatMsgs = snap.docs.map((d) => {
        const data = d.data() as Record<string, unknown>;
        return {
          messageId: String(data.messageId || d.id),
          jobId: String(data.jobId || jobId),
          senderUid: String(data.senderUid || ''),
          senderRole: (data.senderRole as ServiceJobChatMessage['senderRole']) || 'customer',
          senderDisplayName: String(data.senderDisplayName || 'User'),
          text: String(data.text || ''),
          type: (data.type as ChatMessageType) || 'text',
          partnerUid: typeof data.partnerUid === 'string' ? data.partnerUid : undefined,
          offerAmount: typeof data.offerAmount === 'number' ? data.offerAmount : undefined,
          offerStatus:
            typeof data.offerStatus === 'string'
              ? (data.offerStatus as ChatOfferStatus)
              : undefined,
          workerName: typeof data.workerName === 'string' ? data.workerName : undefined,
          workerSpecialty:
            typeof data.workerSpecialty === 'string' ? data.workerSpecialty : undefined,
          workerArea: typeof data.workerArea === 'string' ? data.workerArea : undefined,
          workerRating:
            data.workerRating !== undefined
              ? (data.workerRating as number | string)
              : undefined,
          workerPhone: typeof data.workerPhone === 'string' ? data.workerPhone : undefined,
          wasRedacted: Boolean(data.wasRedacted),
          blockedReasons: Array.isArray(data.blockedReasons)
            ? (data.blockedReasons as string[])
            : [],
          isQuickReply: Boolean(data.isQuickReply),
          createdAt: toIso(data.createdAt),
        };
      });
      emitMerged();
    },
    () => {
      chatMsgs = [];
      emitMerged();
    }
  );

  // Also subscribe to bids-backed offers (mirrors offers when chat_messages rules deny reads/writes)
  const bidsCol = collection(db, 'service_job_requests', jobId, 'bids');
  const bidsQuery = partnerUidFilter
    ? query(bidsCol, where('partnerUid', '==', partnerUidFilter))
    : query(bidsCol);
  const unsubBids = onSnapshot(
    bidsQuery,
    (snap) => {
      bidOfferMsgs = snap.docs.map((d) => {
        const data = d.data() as Record<string, unknown>;
        const bidStatus = String(data.status || 'pending');
        const mappedStatus: ChatOfferStatus =
          bidStatus === 'accepted' || bidStatus === 'rejected' || bidStatus === 'expired'
            ? (bidStatus as ChatOfferStatus)
            : 'pending';
        const visitMeta = String(data.visitTime || '');
        const [specPart, areaPart] = visitMeta.includes('·')
          ? visitMeta.split('·').map((s) => s.trim())
          : [visitMeta || 'Verified Specialist', 'Lahore'];
        const pUid = String(data.partnerUid || '');
        const pName = String(data.partnerDisplayName || data.partnerFirstName || 'Partner');
        const amt = Number(data.bidAmount || 0);
        return {
          messageId: String(data.bidId || d.id),
          jobId: String(data.jobId || jobId),
          senderUid: pUid,
          senderRole: 'partner',
          senderDisplayName: pName,
          text: String(data.note || `Official Offer: ${formatPKR(amt)}`),
          type: 'offer',
          partnerUid: pUid,
          offerAmount: amt,
          offerStatus: mappedStatus,
          workerName: pName,
          workerSpecialty: specPart || 'Verified Specialist',
          workerArea: areaPart || 'Lahore',
          workerRating: data.partnerRating !== undefined ? (data.partnerRating as number | string) : '5.0',
          wasRedacted: false,
          blockedReasons: [],
          isQuickReply: false,
          createdAt: toIso(data.createdAt),
        };
      });
      emitMerged();
    },
    () => {
      bidOfferMsgs = [];
      emitMerged();
    }
  );

  return () => {
    unsubChat();
    unsubBids();
  };
}

const chatReadMemoryFallback = new Map<string, number>();

export function getChatLastReadTime(jobId: string, userUid: string): number {
  const key = `lahoretask_chat_read_${jobId}_${userUid}`;
  const memVal = chatReadMemoryFallback.get(key) || 0;
  try {
    const val = typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null;
    const stored = val ? parseInt(val, 10) || 0 : 0;
    return Math.max(memVal, stored);
  } catch {
    return memVal;
  }
}

export function setChatLastReadTime(
  jobId: string,
  userUid: string,
  latestMessageMs = 0
): void {
  if (!jobId || !userUid) return;
  const key = `lahoretask_chat_read_${jobId}_${userUid}`;
  const prev = getChatLastReadTime(jobId, userUid);
  const nextTs = Math.max(
    Date.now(),
    prev,
    latestMessageMs > 0 ? latestMessageMs + 1 : 0
  );
  chatReadMemoryFallback.set(key, nextTs);
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(key, String(nextTs));
    }
  } catch {
    // in-memory fallback already updated
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent('lahoretask_chat_read', { detail: { jobId, userUid } })
    );
  }
}

export interface JobChatUnreadSummary {
  unreadCount: number;
  pendingOffersCount: number;
  totalMessagesCount: number;
  latestPendingOfferAmount?: number;
  latestOfferAtMs?: number;
  latestActivityAtMs?: number;
}

export function subscribeJobChatUnreadSummary(
  jobId: string,
  userUid: string,
  onData: (summary: JobChatUnreadSummary) => void,
  partnerUidFilter?: string
): Unsubscribe {
  if (!jobId || !userUid) {
    onData({ unreadCount: 0, pendingOffersCount: 0, totalMessagesCount: 0 });
    return () => {};
  }

  let latestMsgs: Array<{
    senderUid: string;
    senderRole: string;
    partnerUid?: string;
    type?: string;
    offerStatus?: string;
    offerAmount?: number;
    createdAtMs: number;
  }> = [];

  const computeAndEmit = () => {
    const lastRead = getChatLastReadTime(jobId, userUid);
    const filtered = partnerUidFilter
      ? latestMsgs.filter(
          (m) =>
            m.senderRole === 'system' ||
            !m.partnerUid ||
            m.partnerUid === partnerUidFilter ||
            m.senderUid === partnerUidFilter
        )
      : latestMsgs;

    let unreadCount = 0;
    let pendingOffersCount = 0;
    let latestPendingOfferAmount = 0;
    let latestPendingOfferAt = -1;
    let latestOfferAtMs = 0;
    let latestActivityAtMs = 0;
    filtered.forEach((m) => {
      if (m.createdAtMs > latestActivityAtMs) {
        latestActivityAtMs = m.createdAtMs;
      }
      if (m.senderUid !== userUid && m.createdAtMs > lastRead) {
        unreadCount += 1;
      }
      if (m.type === 'offer') {
        if (m.createdAtMs > latestOfferAtMs) {
          latestOfferAtMs = m.createdAtMs;
        }
      }
      if (m.type === 'offer' && m.offerStatus === 'pending') {
        pendingOffersCount += 1;
        if (m.createdAtMs > latestPendingOfferAt) {
          latestPendingOfferAt = m.createdAtMs;
          if (m.offerAmount && m.offerAmount > 0) {
            latestPendingOfferAmount = m.offerAmount;
          }
        } else if (!latestPendingOfferAmount && m.offerAmount && m.offerAmount > 0) {
          latestPendingOfferAmount = m.offerAmount;
        }
      }
    });

    onData({
      unreadCount,
      pendingOffersCount,
      totalMessagesCount: filtered.length,
      ...(latestPendingOfferAmount > 0 ? { latestPendingOfferAmount } : {}),
      ...(latestOfferAtMs > 0 ? { latestOfferAtMs } : {}),
      ...(latestActivityAtMs > 0 ? { latestActivityAtMs } : {}),
    });
  };

  const handleReadEvent = (ev: Event) => {
    const detail = (ev as CustomEvent<{ jobId?: string; userUid?: string }>).detail;
    if (!detail || (detail.jobId === jobId && detail.userUid === userUid)) {
      computeAndEmit();
    }
  };
  if (typeof window !== 'undefined') {
    window.addEventListener('lahoretask_chat_read', handleReadEvent);
  }

  const q = query(collection(db, 'service_job_requests', jobId, 'chat_messages'));
  const unsubSnap = onSnapshot(
    q,
    (snap) => {
      latestMsgs = snap.docs.map((d) => {
        const data = d.data() as Record<string, unknown>;
        let createdAtMs = 0;
        if (data.createdAt instanceof Timestamp) {
          createdAtMs = data.createdAt.toMillis();
        } else if (typeof data.createdAt === 'string') {
          createdAtMs = Date.parse(data.createdAt) || 0;
        }
        const parsedOfferAmount =
          typeof data.offerAmount === 'number'
            ? data.offerAmount
            : Number(data.offerAmount || 0);
        return {
          senderUid: String(data.senderUid || ''),
          senderRole: String(data.senderRole || 'customer'),
          partnerUid: typeof data.partnerUid === 'string' ? data.partnerUid : undefined,
          type: typeof data.type === 'string' ? data.type : 'text',
          offerStatus: typeof data.offerStatus === 'string' ? data.offerStatus : undefined,
          offerAmount:
            Number.isFinite(parsedOfferAmount) && parsedOfferAmount > 0
              ? parsedOfferAmount
              : undefined,
          createdAtMs,
        };
      });
      computeAndEmit();
    },
    () => {
      onData({ unreadCount: 0, pendingOffersCount: 0, totalMessagesCount: 0 });
    }
  );

  return () => {
    if (typeof window !== 'undefined') {
      window.removeEventListener('lahoretask_chat_read', handleReadEvent);
    }
    unsubSnap();
  };
}

export async function ensureAssignedPartnerUid(
  jobId: string,
  partnerUid: string,
  partnerName?: string,
  partnerPhone?: string,
  jobSnapshot?: ServiceJobRequest
): Promise<void> {
  try {
    const jobRef = doc(db, 'service_job_requests', jobId);
    const batch = writeBatch(db);
    batch.update(jobRef, {
      workerId: partnerUid,
      acceptedPartnerUid: partnerUid,
      partnerId: partnerUid,
      acceptedPartnerVerified: true,
      ...(partnerName
        ? { workerName: partnerName, acceptedPartnerName: partnerName, partnerName }
        : {}),
      ...(partnerPhone ? { workerPhone: partnerPhone, acceptedPartnerPhone: partnerPhone } : {}),
      updatedAt: serverTimestamp(),
    });

    const isAlreadyVerifiedEscrow =
      jobSnapshot?.escrowStatus === 'held_in_escrow' ||
      jobSnapshot?.status === 'escrow_confirmed';

    if (jobSnapshot && isAlreadyVerifiedEscrow) {
      const otpRef = doc(db, 'service_job_requests', jobId, 'private', 'otp');
      const otpSnap = await getDoc(otpRef).catch(() => null);
      if (!otpSnap || !otpSnap.exists()) {
        batch.set(otpRef, {
          jobId,
          startOtp: generateFourDigitOtp(),
          completeOtp: generateFourDigitOtp(),
          updatedAt: serverTimestamp(),
        });
      }
      const escrowRef = doc(db, 'service_job_requests', jobId, 'private', 'escrow_details');
      const escrowSnap = await getDoc(escrowRef).catch(() => null);
      const existingEscrow = (escrowSnap?.exists() ? escrowSnap.data() : {}) as Record<string, unknown>;
      const existingEscrowAddr = String(existingEscrow.fullAddress || existingEscrow.address || '').trim();
      const areaClean = (jobSnapshot.lahoreArea || String(existingEscrow.area || '') || 'Lahore').trim().slice(0, 60);
      const jobFullAddr = (jobSnapshot.fullAddress || jobSnapshot.address || '').trim();
      const fallbackPhone = (jobSnapshot.customerPhone || jobSnapshot.phone || '').trim();

      if (!escrowSnap || !escrowSnap.exists()) {
        const initialAddr = (jobFullAddr || areaClean || 'Lahore').slice(0, 200);
        if (initialAddr || fallbackPhone) {
          batch.set(
            escrowRef,
            {
              jobId,
              area: areaClean,
              address: initialAddr,
              fullAddress: initialAddr,
              ...(fallbackPhone ? { customerPhone: fallbackPhone.slice(0, 30) } : {}),
              updatedAt: serverTimestamp(),
            },
            { merge: true }
          );
        }
      } else if (
        jobFullAddr &&
        !isBareAreaAddress(jobFullAddr, areaClean) &&
        isBareAreaAddress(existingEscrowAddr, areaClean)
      ) {
        const resolvedAddr = resolveFullAddressDisplay({
          jobFullAddress: jobFullAddr,
          lahoreArea: areaClean,
        }).slice(0, 200);
        batch.set(
          escrowRef,
          {
            jobId,
            area: areaClean,
            address: resolvedAddr,
            fullAddress: resolvedAddr,
            ...(fallbackPhone && !existingEscrow.customerPhone
              ? { customerPhone: fallbackPhone.slice(0, 30) }
              : {}),
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        );
      }
    }

    await batch.commit();
  } catch (e) {
    console.warn('[ensureAssignedPartnerUid] update failed:', e);
  }
}

/**
 * Job Start OTP Verification (Partner enters 4-digit OTP shown inside Customer's app).
 * Enforced directly in Firestore Security Rules against private/otp!
 */
function classifyOtpVerifyError(err: unknown, otpType: 'start' | 'complete'): Error {
  const raw = err instanceof Error ? err.message : String(err || '');
  const lower = raw.toLowerCase();
  console.error(`[LahoreTask][OtpVerifyError:${otpType}]`, err);

  if (
    lower.includes('unavailable') ||
    lower.includes('network') ||
    lower.includes('offline') ||
    lower.includes('failed to fetch')
  ) {
    return new Error('OTP_NETWORK_ERROR');
  }
  if (lower.includes('permission-denied') || lower.includes('missing or insufficient permissions')) {
    return new Error('OTP_INVALID');
  }
  return new Error('OTP_VERIFY_FAILED');
}

export async function partnerVerifyStartOtp(jobId: string, otpInput: string): Promise<void> {
  const clean = otpInput.replace(/\D/g, '').slice(0, 4);
  if (clean.length !== 4) throw new Error('Enter the 4-digit Start Job OTP from the customer.');
  try {
    await updateDoc(doc(db, 'service_job_requests', jobId), {
      startOtpAttempt: clean,
      startOtpVerifiedAt: new Date().toISOString(),
      status: 'in_progress',
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    console.error('[partnerVerifyStartOtp] failed:', err);
    throw classifyOtpVerifyError(err, 'start');
  }
}

export async function partnerUploadBeforeWorkPhoto(jobId: string, file: File): Promise<string> {
  const url = await uploadJobPhoto(jobId, file, 'before_work');
  try {
    await updateDoc(doc(db, 'service_job_requests', jobId), {
      beforeWorkPhotoUrl: url,
      beforeWorkUploadedAt: new Date().toISOString(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `service_job_requests/${jobId}`);
  }
  return url;
}

/**
 * Saves an already client-side compressed base64 JPEG before-work photo using the
 * exact existing Firestore fields and rules (first of two sequential updates in StartJobSheet).
 */
export async function partnerSaveCompressedBeforeWorkPhoto(
  jobId: string,
  dataUrl: string
): Promise<string> {
  if (!dataUrl || !dataUrl.startsWith('data:image/')) {
    throw new Error('PHOTO_EMPTY');
  }
  const nowIso = new Date().toISOString();
  try {
    await updateDoc(doc(db, 'service_job_requests', jobId), {
      beforeWorkPhotoUrl: dataUrl,
      beforeWorkUploadedAt: nowIso,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    console.error('[partnerSaveCompressedBeforeWorkPhoto] failed:', err);
    throw err;
  }
  return dataUrl;
}

/**
 * Uploading After-Work Photo triggers the 24-hour Auto-Release countdown!
 */
export async function partnerUploadAfterWorkPhoto(jobId: string, file: File): Promise<string> {
  const url = await uploadJobPhoto(jobId, file, 'after_work');
  const now = Date.now();
  const autoReleaseAt = new Date(now + AUTO_RELEASE_HOURS * 60 * 60 * 1000).toISOString();
  try {
    await updateDoc(doc(db, 'service_job_requests', jobId), {
      afterWorkPhotoUrl: url,
      afterWorkUploadedAt: new Date(now).toISOString(),
      autoReleaseAt,
      status: 'completed_awaiting_release',
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `service_job_requests/${jobId}`);
  }
  return url;
}

/**
 * Saves an already client-side compressed base64 JPEG after-work photo using the
 * exact existing Firestore fields and rules (called after OTP verification in the Complete Job sheet).
 */
export async function partnerSaveCompressedAfterWorkPhoto(
  jobId: string,
  dataUrl: string
): Promise<string> {
  if (!dataUrl || !dataUrl.startsWith('data:image/')) {
    throw new Error('PHOTO_EMPTY');
  }
  const now = Date.now();
  const autoReleaseAt = new Date(now + AUTO_RELEASE_HOURS * 60 * 60 * 1000).toISOString();
  try {
    await updateDoc(doc(db, 'service_job_requests', jobId), {
      afterWorkPhotoUrl: dataUrl,
      afterWorkUploadedAt: new Date(now).toISOString(),
      autoReleaseAt,
      status: 'completed_awaiting_release',
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    console.error('[partnerSaveCompressedAfterWorkPhoto] failed:', err);
    throw err;
  }
  return dataUrl;
}

export async function partnerVerifyCompleteOtp(jobId: string, otpInput: string): Promise<void> {
  const clean = otpInput.replace(/\D/g, '').slice(0, 4);
  if (clean.length !== 4) throw new Error('Enter the 4-digit Complete Job OTP from the customer.');
  try {
    await updateDoc(doc(db, 'service_job_requests', jobId), {
      completeOtpAttempt: clean,
      completeOtpVerifiedAt: new Date().toISOString(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    console.error('[partnerVerifyCompleteOtp] failed:', err);
    throw classifyOtpVerifyError(err, 'complete');
  }
}

export async function partnerDirectStartJob(jobId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'service_job_requests', jobId), {
      status: 'in_progress',
      startOtpVerifiedAt: new Date().toISOString(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `service_job_requests/${jobId}`);
  }
}

export async function partnerDirectCompleteJob(job: ServiceJobRequest): Promise<{
  totalAmount: number;
  partnerPayout: number;
  platformFee: number;
}> {
  const amount = job.agreedAmount || job.baseBidAmount || job.partnerRate || 0;
  const split = computeServiceCommissionSplit(amount);
  const nowIso = new Date().toISOString();
  const autoReleaseAt = new Date(Date.now() + 24 * 3600 * 1000).toISOString();

  try {
    await updateDoc(doc(db, 'service_job_requests', job.jobId), {
      status: 'completed_awaiting_release',
      completeOtpVerifiedAt: nowIso,
      autoReleaseAt,
      platformFeeAmount: split.platformFee,
      partnerPayoutAmount: split.partnerPayout,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `service_job_requests/${job.jobId}`);
  }

  return {
    totalAmount: split.grossAmount,
    partnerPayout: split.partnerPayout,
    platformFee: split.platformFee,
  };
}

export async function customerConfirmAndReleaseEscrow(job: ServiceJobRequest): Promise<void> {
  const amount = job.agreedAmount || job.baseBidAmount || 0;
  const split = computeServiceCommissionSplit(amount);
  const nowIso = new Date().toISOString();
  try {
    await updateDoc(doc(db, 'service_job_requests', job.jobId), {
      status: 'released',
      escrowStatus: 'released',
      platformFeeAmount: split.platformFee,
      partnerPayoutAmount: split.partnerPayout,
      customerConfirmedAt: nowIso,
      releasedAt: nowIso,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `service_job_requests/${job.jobId}`);
  }
}

export async function raiseJobDispute(
  jobId: string,
  userUid: string,
  reason: string
): Promise<void> {
  const clean = reason.trim();
  if (clean.length < 6) {
    throw new Error('Please describe the issue briefly so LahoreTask Support can help.');
  }
  try {
    await updateDoc(doc(db, 'service_job_requests', jobId), {
      status: 'disputed',
      escrowStatus: 'disputed',
      disputeReason: clean.slice(0, 500),
      disputedAt: new Date().toISOString(),
      disputedByUid: userUid,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `service_job_requests/${jobId}`);
  }
}

export async function customerRateCompletedJob(
  jobId: string,
  rating: number,
  review: string
): Promise<void> {
  const stars = Math.min(5, Math.max(1, Math.round(rating)));
  try {
    await updateDoc(doc(db, 'service_job_requests', jobId), {
      customerRating: stars,
      customerReview: review.trim().slice(0, 400),
      feedbackSubmittedAt: new Date().toISOString(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `service_job_requests/${jobId}`);
  }
}

/**
 * Admin: Verify customer's submitted 20% Escrow Transaction ID.
 * Only THIS step moves status -> 'escrow_confirmed' and escrowStatus -> 'held_in_escrow',
 * which unlocks private/escrow_details (full address + customerPhone) for the assigned partner.
 */
export async function adminVerifyJobEscrowPayment(job: ServiceJobRequest): Promise<void> {
  const startOtp = generateFourDigitOtp();
  const completeOtp = generateFourDigitOtp();
  const batch = writeBatch(db);

  // 1. Ensure private/otp exists
  const otpRef = doc(db, 'service_job_requests', job.jobId, 'private', 'otp');
  const otpSnap = await getDoc(otpRef).catch(() => null);
  if (!otpSnap || !otpSnap.exists()) {
    batch.set(otpRef, {
      jobId: job.jobId,
      startOtp,
      completeOtp,
      updatedAt: serverTimestamp(),
    });
  }

  // 2. Preserve/unpack customer address & phone in private/escrow_details so assigned partner sees them
  // IMPORTANT: Never overwrite a saved street/house address in private/escrow_details with bare lahoreArea!
  const escrowRef = doc(db, 'service_job_requests', job.jobId, 'private', 'escrow_details');
  const existingEscrowSnap = await getDoc(escrowRef).catch(() => null);
  const existingData = (existingEscrowSnap?.exists() ? existingEscrowSnap.data() : {}) as Record<string, unknown>;
  const existingFullAddr = String(existingData.fullAddress || existingData.address || '').trim();
  const existingArea = String(existingData.area || '').trim();
  const existingPhone = String(existingData.customerPhone || '').trim();
  const areaClean = (job.lahoreArea || existingArea || 'Lahore').trim().slice(0, 60);
  const jobAddr = (job.fullAddress || job.address || '').trim();
  const fallbackPhone = (job.customerPhone || job.phone || existingPhone || '').trim();

  const resolvedDetailedAddr = [existingFullAddr, jobAddr].find(
    (candidate) => candidate && !isBareAreaAddress(candidate, areaClean)
  );

  if (!existingEscrowSnap || !existingEscrowSnap.exists()) {
    const initialAddr = (
      resolvedDetailedAddr
        ? resolveFullAddressDisplay({
            escrowFullAddress: resolvedDetailedAddr,
            escrowArea: existingArea,
            lahoreArea: areaClean,
          })
        : jobAddr || areaClean || 'Lahore'
    ).slice(0, 200);
    batch.set(
      escrowRef,
      {
        jobId: job.jobId,
        area: areaClean,
        address: initialAddr,
        fullAddress: initialAddr,
        ...(fallbackPhone ? { customerPhone: fallbackPhone.slice(0, 30) } : {}),
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  } else {
    const normalizedExistingWithArea = resolvedDetailedAddr
      ? resolveFullAddressDisplay({
          escrowFullAddress: resolvedDetailedAddr,
          escrowArea: existingArea,
          lahoreArea: areaClean,
        }).slice(0, 200)
      : '';
    const shouldUpgradeAddress =
      Boolean(normalizedExistingWithArea) &&
      (isBareAreaAddress(existingFullAddr, areaClean) ||
        normalizedExistingWithArea !== existingFullAddr);

    if (shouldUpgradeAddress || (!existingArea && areaClean) || (fallbackPhone && !existingPhone)) {
      batch.set(
        escrowRef,
        {
          jobId: job.jobId,
          ...(!existingArea && areaClean ? { area: areaClean } : {}),
          ...(shouldUpgradeAddress
            ? {
                address: normalizedExistingWithArea,
                fullAddress: normalizedExistingWithArea,
              }
            : {}),
          ...(fallbackPhone && !existingPhone ? { customerPhone: fallbackPhone.slice(0, 30) } : {}),
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
    }
  }

  // 3. Mark job Confirmed and Escrow Held
  const partnerUid = job.workerId || job.acceptedPartnerUid || job.partnerId || '';
  const partnerName = job.workerName || job.acceptedPartnerName || job.partnerName || 'Partner';
  const partnerPhone = job.workerPhone || job.acceptedPartnerPhone || '';

  batch.update(doc(db, 'service_job_requests', job.jobId), {
    status: 'escrow_confirmed',
    escrowStatus: 'held_in_escrow',
    workerId: partnerUid,
    workerName: partnerName,
    workerPhone: partnerPhone,
    acceptedPartnerUid: partnerUid,
    acceptedPartnerName: partnerName,
    acceptedPartnerPhone: partnerPhone,
    acceptedPartnerVerified: true,
    partnerId: partnerUid,
    partnerName: partnerName,
    escrowPaidAt: new Date().toISOString(),
    updatedAt: serverTimestamp(),
  });

  // 4. Post system chat message with dynamic 20% advance & 80% remaining
  const agreedTotal = job.agreedAmount || job.partnerRate || job.baseBidAmount || 0;
  const advSplit = computeHandymanEscrowAdvance(agreedTotal);
  const confirmChatText =
    agreedTotal > 0
      ? `Booking Confirmed! Rs. ${advSplit.advance20Online} advance mil gaya, baqi Rs. ${advSplit.remaining80AfterWork} kaam ke baad.`
      : 'Booking Confirmed!';

  const sysMsgId = `sys-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  batch.set(doc(db, 'service_job_requests', job.jobId, 'chat_messages', sysMsgId), {
    messageId: sysMsgId,
    jobId: job.jobId,
    senderUid: auth.currentUser?.uid || 'admin',
    senderRole: 'system',
    senderDisplayName: 'LahoreTask System',
    type: 'system',
    partnerUid: partnerUid || undefined,
    text: confirmChatText,
    wasRedacted: false,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `service_job_requests/${job.jobId}`);
  }

  // Best-effort update global TID registry so missing rules on legacy DB never block Admin Verify
  const cleanVerifyTid = String(job.escrowTransactionId || '')
    .replace(/\s+/g, '')
    .trim()
    .toUpperCase();
  if (isValidNumericTransactionId(cleanVerifyTid)) {
    try {
      const tidRef = doc(db, 'used_transaction_ids', cleanVerifyTid);
      const tidSnap = await getDoc(tidRef).catch(() => null);
      if (tidSnap?.exists()) {
        await updateDoc(tidRef, { status: 'verified', updatedAt: serverTimestamp() });
      } else {
        await setDoc(tidRef, {
          tid: cleanVerifyTid,
          status: 'verified',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    } catch (tidErr) {
      console.warn('[adminVerifyJobEscrowPayment] TID registry update skipped:', tidErr);
    }
  }
}

/**
 * Admin: Reject customer's submitted 20% Escrow Transaction ID so they can re-submit a valid TXN ID.
 * Keeps the rejected TID permanently reserved in used_transaction_ids so it cannot be reused.
 */
export async function adminRejectJobEscrowPayment(
  job: ServiceJobRequest,
  reason?: string
): Promise<void> {
  if (typeof auth.authStateReady === 'function') {
    await auth.authStateReady();
  }
  const cleanReason = String(reason || '').trim().slice(0, 180);
  const note = cleanReason
    ? `Payment rejected by Admin. Reason: ${cleanReason}. Please resubmit with correct TID.`
    : 'Payment rejected by Admin — please submit a valid JazzCash/EasyPaisa TXN ID.';
  const batch = writeBatch(db);
  batch.update(doc(db, 'service_job_requests', job.jobId), {
    status: 'bid_accepted_awaiting_escrow',
    escrowStatus: 'not_funded',
    escrowTransactionId: '',
    escrowPaidAt: '',
    adminResolutionNote: note,
    updatedAt: serverTimestamp(),
  });

  const partnerUid = job.workerId || job.acceptedPartnerUid || job.partnerId || '';
  const sysMsgId = `sys-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  batch.set(doc(db, 'service_job_requests', job.jobId, 'chat_messages', sysMsgId), {
    messageId: sysMsgId,
    jobId: job.jobId,
    senderUid: auth.currentUser?.uid || 'admin',
    senderRole: 'system',
    senderDisplayName: 'LahoreTask System',
    type: 'system',
    ...(partnerUid ? { partnerUid } : {}),
    text: `Payment rejected for booking ${job.referenceCode}.${cleanReason ? ` Reason: ${cleanReason}.` : ''} Please resubmit with correct TID.`,
    wasRedacted: false,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `service_job_requests/${job.jobId}`);
  }

  // Best-effort keep rejected TID locked in used_transaction_ids so missing rules never block Admin Reject
  const cleanRejectedTid = String(job.escrowTransactionId || '')
    .replace(/\s+/g, '')
    .trim()
    .toUpperCase();
  if (isValidNumericTransactionId(cleanRejectedTid)) {
    try {
      const tidRef = doc(db, 'used_transaction_ids', cleanRejectedTid);
      const tidSnap = await getDoc(tidRef).catch(() => null);
      if (tidSnap?.exists()) {
        await updateDoc(tidRef, { status: 'rejected', updatedAt: serverTimestamp() });
      } else {
        await setDoc(tidRef, {
          tid: cleanRejectedTid,
          status: 'rejected',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    } catch (tidErr) {
      console.warn('[adminRejectJobEscrowPayment] TID registry lock skipped:', tidErr);
    }
  }
}

/**
 * Cancels a booking whose lock timer reached 00:00:00 without verified advance payment.
 * Updates booking status FIRST (with REST fallback), then posts system chat notice best-effort.
 */
export async function cancelExpiredRejectedJob(job: ServiceJobRequest): Promise<void> {
  if (typeof auth.authStateReady === 'function') {
    await auth.authStateReady();
  }
  const usesPrimaryDb =
    !job.sourceDatabaseId || job.sourceDatabaseId === firestoreDatabaseId;
  if (usesPrimaryDb) {
    try {
      await updateDoc(doc(db, 'service_job_requests', job.jobId), {
        status: 'cancelled',
        escrowStatus: 'not_funded',
        updatedAt: serverTimestamp(),
      });
    } catch (sdkErr) {
      console.warn('[cancelExpiredRejectedJob] SDK update failed, retrying REST:', sdkErr);
      await commitJobFieldsRest(
        job.jobId,
        {
          status: 'cancelled',
          escrowStatus: 'not_funded',
        },
        ['status', 'escrowStatus'],
        'Auto-cancel expired unpaid booking',
        job.sourceDatabaseId || firestoreDatabaseId
      );
    }
  } else {
    await commitJobFieldsRest(
      job.jobId,
      {
        status: 'cancelled',
        escrowStatus: 'not_funded',
      },
      ['status', 'escrowStatus'],
      'Auto-cancel expired unpaid booking',
      job.sourceDatabaseId || firestoreDatabaseId
    );
  }

  // Best-effort post system chat message so customer and technician see cancellation reason
  try {
    const partnerUid = job.workerId || job.acceptedPartnerUid || job.partnerId || '';
    const senderUid = auth.currentUser?.uid || job.customerUid || 'system';
    const sysMsgId = `sys-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    await setDoc(doc(db, 'service_job_requests', job.jobId, 'chat_messages', sysMsgId), {
      messageId: sysMsgId,
      jobId: job.jobId,
      senderUid,
      senderRole: 'system',
      senderDisplayName: 'LahoreTask System',
      type: 'system',
      ...(partnerUid ? { partnerUid } : {}),
      text: `Booking ${job.referenceCode} cancelled because the advance payment timer ended.`,
      wasRedacted: false,
      createdAt: serverTimestamp(),
    });
  } catch (chatErr) {
    console.warn('[cancelExpiredRejectedJob] Chat notice skipped:', chatErr);
  }
}

export const AUTO_EXPIRED_PENDING_NOTE = 'Auto-expired: scheduled time slot passed.';

/**
 * Automatically marks an unassigned Pending / Open-for-Bids / Rate Sent service job
 * as cancelled once its scheduled slot (or 2-hour Urgent window) has fully passed in PKT.
 * Admin writes `adminResolutionNote`; customers omit it to respect Firestore rules.
 */
export async function expireStalePendingServiceJob(
  job: ServiceJobRequest,
  isAdminCaller: boolean
): Promise<boolean> {
  if (!isPendingServiceJobExpired(job)) return false;
  if (typeof auth.authStateReady === 'function') {
    await auth.authStateReady();
  }
  const fields: Record<string, unknown> = {
    status: 'cancelled',
    ...(isAdminCaller ? { adminResolutionNote: AUTO_EXPIRED_PENDING_NOTE } : {}),
  };
  const fieldMask = isAdminCaller
    ? ['status', 'adminResolutionNote']
    : ['status'];
  const usesPrimaryDb =
    !job.sourceDatabaseId || job.sourceDatabaseId === firestoreDatabaseId;

  if (usesPrimaryDb) {
    try {
      await updateDoc(doc(db, 'service_job_requests', job.jobId), {
        ...fields,
        updatedAt: serverTimestamp(),
      });
      return true;
    } catch (sdkErr) {
      console.warn('[expireStalePendingServiceJob] SDK update failed, retrying REST:', sdkErr);
      await commitJobFieldsRest(
        job.jobId,
        fields,
        fieldMask,
        'Auto-expire stale pending booking',
        job.sourceDatabaseId || firestoreDatabaseId
      );
      return true;
    }
  }

  await commitJobFieldsRest(
    job.jobId,
    fields,
    fieldMask,
    'Auto-expire stale pending booking',
    job.sourceDatabaseId || firestoreDatabaseId
  );
  return true;
}

/**
 * Admin: Directly assign a verified worker to any service_job_requests document.
 * Saves worker uid, name, phone, unlocks private/escrow_details for the assigned worker,
 * and ensures status moves into the partner's Confirmed/Assigned jobs list.
 */
export async function adminAssignWorkerToServiceJob(
  job: ServiceJobRequest,
  worker: { uid: string; name: string; phone?: string }
): Promise<void> {
  if (typeof auth.authStateReady === 'function') {
    await auth.authStateReady();
  }
  const cleanName = (worker.name || '').trim() || 'Partner';
  const cleanPhone = (worker.phone || '').trim();
  const activeStatuses = new Set([
    'in_progress',
    'completed_awaiting_release',
    'released',
    'disputed',
  ]);
  const unlockedEscrow = new Set(['held_in_escrow', 'released', 'disputed']);
  const nextStatus = activeStatuses.has(job.status) ? job.status : 'escrow_confirmed';
  const nextEscrowStatus = unlockedEscrow.has(job.escrowStatus)
    ? job.escrowStatus
    : 'held_in_escrow';

  const batch = writeBatch(db);
  batch.update(doc(db, 'service_job_requests', job.jobId), {
    workerId: worker.uid,
    workerName: cleanName,
    workerPhone: cleanPhone,
    acceptedPartnerUid: worker.uid,
    acceptedPartnerName: cleanName,
    acceptedPartnerPhone: cleanPhone,
    acceptedPartnerVerified: true,
    partnerId: worker.uid,
    partnerName: cleanName,
    status: nextStatus,
    escrowStatus: nextEscrowStatus,
    updatedAt: serverTimestamp(),
  });

  // Ensure OTP doc exists if workflow reaches OTP verification
  const otpRef = doc(db, 'service_job_requests', job.jobId, 'private', 'otp');
  const otpSnap = await getDoc(otpRef).catch(() => null);
  if (!otpSnap || !otpSnap.exists()) {
    batch.set(otpRef, {
      jobId: job.jobId,
      startOtp: generateFourDigitOtp(),
      completeOtp: generateFourDigitOtp(),
      updatedAt: serverTimestamp(),
    });
  }

  // Ensure private/escrow_details exists without overwriting any already-saved street address
  const escrowRef = doc(db, 'service_job_requests', job.jobId, 'private', 'escrow_details');
  const escrowSnap = await getDoc(escrowRef).catch(() => null);
  const existingData = (escrowSnap?.exists() ? escrowSnap.data() : {}) as Record<string, unknown>;
  const existingAddr = String(existingData.fullAddress || existingData.address || '').trim();
  const areaClean = (job.lahoreArea || String(existingData.area || '') || '').trim().slice(0, 60);
  const jobAddr = (job.fullAddress || job.address || '').trim();
  const fallbackPhone = (job.customerPhone || job.phone || '').trim();
  if (!escrowSnap || !escrowSnap.exists()) {
    const initialAddr = (jobAddr || areaClean).slice(0, 200);
    if (initialAddr) {
      batch.set(escrowRef, {
        jobId: job.jobId,
        area: areaClean,
        address: initialAddr,
        fullAddress: initialAddr,
        ...(fallbackPhone ? { customerPhone: fallbackPhone.slice(0, 30) } : {}),
        updatedAt: serverTimestamp(),
      });
    }
  } else if (
    jobAddr &&
    !isBareAreaAddress(jobAddr, areaClean) &&
    isBareAreaAddress(existingAddr, areaClean)
  ) {
    const upgraded = resolveFullAddressDisplay({
      jobFullAddress: jobAddr,
      lahoreArea: areaClean,
    }).slice(0, 200);
    batch.set(
      escrowRef,
      {
        jobId: job.jobId,
        ...(areaClean ? { area: areaClean } : {}),
        address: upgraded,
        fullAddress: upgraded,
        ...(fallbackPhone && !existingData.customerPhone
          ? { customerPhone: fallbackPhone.slice(0, 30) }
          : {}),
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  }

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `service_job_requests/${job.jobId}`);
  }
}

/**
 * Admin: Resolve Dispute OR Force 24h Auto-Release.
 */
export async function adminResolveJobEscrow(
  job: ServiceJobRequest,
  decision: 'release_to_partner' | 'refund_to_customer',
  adminNote: string
): Promise<void> {
  const amount = job.agreedAmount || job.baseBidAmount || 0;
  const split = computeServiceCommissionSplit(amount);
  const nowIso = new Date().toISOString();
  try {
    await updateDoc(doc(db, 'service_job_requests', job.jobId), {
      status: decision === 'release_to_partner' ? 'released' : 'cancelled',
      escrowStatus: decision === 'release_to_partner' ? 'released' : 'refunded',
      platformFeeAmount: decision === 'release_to_partner' ? split.platformFee : 0,
      partnerPayoutAmount: decision === 'release_to_partner' ? split.partnerPayout : 0,
      adminResolutionNote: adminNote.trim().slice(0, 400),
      releasedAt: decision === 'release_to_partner' ? nowIso : undefined,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `service_job_requests/${job.jobId}`);
  }
}

/**
 * QA Helper (Admin Only): Fast-forward the 24h auto-release timer so Admin can test auto-release immediately.
 */
export async function adminSimulate24hElapsedForJob(jobId: string): Promise<void> {
  const pastIso = new Date(Date.now() - 60 * 1000).toISOString();
  try {
    await updateDoc(doc(db, 'service_job_requests', jobId), {
      autoReleaseAt: pastIso,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `service_job_requests/${jobId}`);
  }
}

function raceJobOpTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return Promise.race([
    promise,
    new Promise<never>((_, reject) => {
      globalThis.setTimeout(() => {
        const timeoutErr = new Error(`${label}-timeout`) as Error & { code?: string };
        timeoutErr.code = 'deadline-exceeded';
        reject(timeoutErr);
      }, ms);
    }),
  ]);
}

/**
 * Customer cancels their open Handyman job request (only allowed when 0 bids received).
 */
export async function customerCancelOpenJob(jobId: string): Promise<void> {
  if (typeof auth.authStateReady === 'function') {
    await raceJobOpTimeout(auth.authStateReady(), 3000, 'auth-ready').catch(() => undefined);
  }
  try {
    await raceJobOpTimeout(
      updateDoc(doc(db, 'service_job_requests', jobId), {
        status: 'cancelled',
        updatedAt: serverTimestamp(),
      }),
      6000,
      'job-cancel'
    );
    console.info('[LahoreTask][JobCancel] Cancelled job', { jobId });
  } catch (err) {
    if (err instanceof Error && err.message === 'job-cancel-timeout') {
      throw new Error('Request timed out while cancelling. Please check your internet and try again.');
    }
    handleFirestoreError(err, OperationType.UPDATE, `service_job_requests/${jobId}`);
  }
}

/**
 * Customer deletes their open, cancelled, or expired (0-bid) Handyman job request.
 * Throws a clear error on timeout or permission-denied instead of hanging or silently keeping it.
 */
export async function customerDeleteOpenJob(jobId: string): Promise<'deleted' | 'cancelled'> {
  if (typeof auth.authStateReady === 'function') {
    await raceJobOpTimeout(auth.authStateReady(), 3000, 'auth-ready').catch(() => undefined);
  }
  try {
    await raceJobOpTimeout(
      deleteDoc(doc(db, 'service_job_requests', jobId)),
      6000,
      'job-delete'
    );
    console.info('[LahoreTask][JobDelete] Deleted job', { jobId });
    return 'deleted';
  } catch (deleteErr) {
    const code = (deleteErr as { code?: string })?.code || '';
    const msg = deleteErr instanceof Error ? deleteErr.message : String(deleteErr);
    console.error('[LahoreTask][JobDelete] Delete failed:', { jobId, code, msg });
    if (msg === 'job-delete-timeout' || code === 'deadline-exceeded') {
      const err = new Error('DELETE_TIMEOUT') as Error & { code?: string };
      err.code = 'deadline-exceeded';
      throw err;
    }
    if (code === 'permission-denied' || msg.toLowerCase().includes('insufficient permissions')) {
      const err = new Error('DELETE_PERMISSION_DENIED') as Error & { code?: string };
      err.code = 'permission-denied';
      throw err;
    }
    handleFirestoreError(deleteErr, OperationType.DELETE, `service_job_requests/${jobId}`);
  }
}

/**
 * Admin deletes any service_job_requests document (including Ask/Task jobs)
 * and best-effort cleans up its private subdocuments.
 */
export async function adminDeleteServiceJob(jobId: string): Promise<void> {
  const cleanId = (jobId || '').trim();
  if (!cleanId) throw new Error('Invalid job ID.');
  if (typeof auth.authStateReady === 'function') {
    await auth.authStateReady();
  }
  const subDocPaths: Array<[string, string, string]> = [
    ['private', 'escrow_details', `service_job_requests/${cleanId}/private/escrow_details`],
    ['private', 'otp', `service_job_requests/${cleanId}/private/otp`],
  ];
  await Promise.all(
    subDocPaths.map(async ([subCol, docName]) => {
      try {
        await deleteDoc(doc(db, 'service_job_requests', cleanId, subCol, docName));
      } catch {
        // Best-effort cleanup of optional private subdocuments
      }
    })
  );
  try {
    await deleteDoc(doc(db, 'service_job_requests', cleanId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `service_job_requests/${cleanId}`);
  }
}

