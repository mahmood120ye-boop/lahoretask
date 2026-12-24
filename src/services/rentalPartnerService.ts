import {
  collection,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  Unsubscribe,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { getDownloadURL, ref, uploadBytes } from 'firebase/storage';
import { db, handleFirestoreError, OperationType, storage } from '../firebase';
import { LanguageMode } from '../types';
import {
  RENTAL_DURATION_HOURS,
  RENTAL_LAUNCH_BOOKINGS_PER_PARTNER_CAP,
  RENTAL_LAUNCH_COMMISSION_RATE,
  RENTAL_SALE_COMMISSION_RATE,
  RENTAL_STANDARD_COMMISSION_RATE,
  RENTAL_SUBCATEGORY_PRICING,
  RentalFulfillmentMethod,
  RentalItem,
  RentalItemPhotos,
  RentalOrder,
  RentalPartner,
  RentalSubCategory,
  RentalVerificationStatus,
} from '../types/rental';

export const RENTAL_PARTNER_TERMS_VERSION = 'v1.0-2026';

function toIsoString(val: unknown): string {
  if (val instanceof Timestamp) {
    return val.toDate().toISOString();
  }
  if (typeof val === 'string') return val;
  return new Date().toISOString();
}

function toOptionalIsoString(val: unknown): string | undefined {
  if (val instanceof Timestamp) {
    return val.toDate().toISOString();
  }
  return typeof val === 'string' && val ? val : undefined;
}

export function detectContactLeakage(text: string): boolean {
  const s = text.trim();
  if (!s) return false;
  const phonePattern = /(\+?92[\s-]?3\d{2}|03\d{2})[\s-]?\d{7}\b|\b\d{10,13}\b/;
  const socialOrUrlPattern =
    /(https?:\/\/|www\.|whatsapp|wa\.me|instagram|insta\b|facebook|fb\.com|tiktok|snapchat|@[\w.]{2,})/i;
  return phonePattern.test(s) || socialOrUrlPattern.test(s);
}

export function validatePartnerMediaFile(
  file: File,
  kind: 'image' | 'video',
  label: string,
  lang: LanguageMode
): string | null {
  const isUr = lang === 'ur';
  if (file.size <= 0) {
    return isUr
      ? `${label}: File khali hai, dobara chunein.`
      : `${label}: File is empty. Please choose a valid file.`;
  }
  if (kind === 'image') {
    if (file.size > 5 * 1024 * 1024) {
      return isUr
        ? `${label}: Tasveer 5 MB se choti honi chahiye.`
        : `${label}: Image must be smaller than 5 MB.`;
    }
    if (file.type && !file.type.startsWith('image/')) {
      return isUr
        ? `${label}: Sirf JPG, PNG ya WEBP tasveer chunein.`
        : `${label}: Please select a JPG, PNG, or WEBP image.`;
    }
  } else {
    if (file.size > 40 * 1024 * 1024) {
      return isUr
        ? `${label}: Video 40 MB se choti honi chahiye.`
        : `${label}: Video must be smaller than 40 MB.`;
    }
    if (file.type && !file.type.startsWith('video/')) {
      return isUr
        ? `${label}: Sirf MP4 ya MOV video chunein.`
        : `${label}: Please select an MP4 or MOV video file.`;
    }
  }
  return null;
}

export function measureVideoDurationSeconds(file: File): Promise<number> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement('video');
    video.preload = 'metadata';

    const cleanup = () => {
      URL.revokeObjectURL(url);
      video.removeAttribute('src');
    };

    video.onloadedmetadata = () => {
      const duration = Math.round(video.duration);
      cleanup();
      if (!Number.isFinite(duration) || duration <= 0) {
        reject(new Error('Could not read video duration.'));
        return;
      }
      resolve(duration);
    };

    video.onerror = () => {
      cleanup();
      reject(new Error('Unable to decode video metadata.'));
    };

    video.src = url;
  });
}

export async function validateRentalItemVideo15To30s(
  file: File,
  lang: LanguageMode
): Promise<number> {
  const isUr = lang === 'ur';
  const basicErr = validatePartnerMediaFile(file, 'video', '360° Video', lang);
  if (basicErr) throw new Error(basicErr);

  const durationSec = await measureVideoDurationSeconds(file);
  if (durationSec < 15 || durationSec > 30) {
    throw new Error(
      isUr
        ? `Video ki muddat ${durationSec} seconds hai. 15 se 30 seconds ke darmiyan 360° video zaroori hai.`
        : `Video duration is ${durationSec}s. It must be strictly between 15 and 30 seconds.`
    );
  }
  return durationSec;
}

export async function uploadRentalPartnerKycFile(
  partnerUid: string,
  kind: 'cnicFront' | 'cnicBack' | 'selfie',
  file: File,
  lang: LanguageMode
): Promise<string> {
  const err = validatePartnerMediaFile(file, 'image', kind, lang);
  if (err) throw new Error(err);

  const ext = (file.name.split('.').pop() || 'jpg').toLowerCase();
  const baseFolder = kind === 'selfie' ? 'worker-selfie' : 'worker-cnic';
  const path = `${baseFolder}/${partnerUid}/rental-partner-${kind}-${Date.now()}.${ext}`;
  const storageRef = ref(storage, path);
  const snap = await uploadBytes(storageRef, file, {
    contentType: file.type || 'image/jpeg',
    customMetadata: { partnerUid, kind },
  });
  return getDownloadURL(snap.ref);
}

export async function uploadRentalItemMediaFile(
  partnerUid: string,
  itemId: string,
  slot: keyof RentalItemPhotos | 'video360',
  file: File,
  kind: 'image' | 'video',
  lang: LanguageMode
): Promise<string> {
  const err = validatePartnerMediaFile(file, kind, String(slot), lang);
  if (err) throw new Error(err);

  const ext = (file.name.split('.').pop() || (kind === 'image' ? 'jpg' : 'mp4')).toLowerCase();
  const path = `rental-items/${partnerUid}/${itemId}/${slot}-${Date.now()}.${ext}`;
  const storageRef = ref(storage, path);
  const snap = await uploadBytes(storageRef, file, {
    contentType: file.type || (kind === 'image' ? 'image/jpeg' : 'video/mp4'),
    customMetadata: { partnerUid, itemId, slot: String(slot) },
  });
  return getDownloadURL(snap.ref);
}

export async function uploadRentalPartnerOrderProof(
  orderId: string,
  kind:
    | 'dispatchPacking'
    | 'pickupCondition'
    | 'pickupCustomerCnic'
    | 'pickupCustomerLive'
    | 'damageProof'
    | 'damageReceipt',
  file: File,
  mediaKind: 'image' | 'video',
  lang: LanguageMode
): Promise<string> {
  const err = validatePartnerMediaFile(file, mediaKind, kind, lang);
  if (err) throw new Error(err);

  const ext = (file.name.split('.').pop() || (mediaKind === 'image' ? 'jpg' : 'mp4')).toLowerCase();
  const path = `rental-handover/${orderId}/${kind}-${Date.now()}.${ext}`;
  const storageRef = ref(storage, path);
  const snap = await uploadBytes(storageRef, file, {
    contentType: file.type || (mediaKind === 'image' ? 'image/jpeg' : 'video/mp4'),
    customMetadata: { orderId, kind },
  });
  return getDownloadURL(snap.ref);
}

export function subscribeMyRentalPartner(
  partnerUid: string,
  onUpdate: (partner: RentalPartner | null) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const refDoc = doc(db, 'rental_partners', partnerUid);
  return onSnapshot(
    refDoc,
    (snap) => {
      if (!snap.exists()) {
        onUpdate(null);
        return;
      }
      const data = snap.data();
      onUpdate({
        ...(data as RentalPartner),
        partnerUid: (data.partnerUid as string) || snap.id,
        verificationStatus: data.verificationStatus as RentalVerificationStatus,
        completedLaunchBookingsCount: Number(data.completedLaunchBookingsCount || 0),
        termsAcceptedAt: toIsoString(data.termsAcceptedAt),
        createdAt: toIsoString(data.createdAt),
        updatedAt: toIsoString(data.updatedAt),
      });
    },
    (error) => {
      if (onError) onError(error);
    }
  );
}

export async function registerOrUpdateRentalPartner(payload: {
  partnerUid: string;
  ownerName: string;
  phone: string;
  cnicNumber: string;
  ntnNumber?: string;
  cnicFrontUrl: string;
  cnicBackUrl: string;
  selfieUrl: string;
  payoutAccount: string;
  existingPartner?: RentalPartner | null;
}): Promise<void> {
  const path = `rental_partners/${payload.partnerUid}`;
  const partnerRef = doc(db, 'rental_partners', payload.partnerUid);

  try {
    if (payload.existingPartner) {
      await updateDoc(partnerRef, {
        ownerName: payload.ownerName.trim(),
        phone: payload.phone.trim(),
        cnicNumber: payload.cnicNumber.trim(),
        ntnNumber: payload.ntnNumber?.trim() || '',
        cnicFrontUrl: payload.cnicFrontUrl,
        cnicBackUrl: payload.cnicBackUrl,
        selfieUrl: payload.selfieUrl,
        payoutAccount: payload.payoutAccount.trim(),
        verificationStatus: 'pending',
        updatedAt: serverTimestamp(),
      });
    } else {
      const codeNum = Math.floor(1000 + Math.random() * 9000);
      await setDoc(partnerRef, {
        partnerUid: payload.partnerUid,
        internalPartnerCode: `LTP-${codeNum}`,
        ownerName: payload.ownerName.trim(),
        phone: payload.phone.trim(),
        cnicNumber: payload.cnicNumber.trim(),
        ...(payload.ntnNumber?.trim() ? { ntnNumber: payload.ntnNumber.trim() } : {}),
        cnicFrontUrl: payload.cnicFrontUrl,
        cnicBackUrl: payload.cnicBackUrl,
        selfieUrl: payload.selfieUrl,
        payoutAccount: payload.payoutAccount.trim(),
        completedLaunchBookingsCount: 0,
        termsAcceptedAt: serverTimestamp(),
        termsVersion: RENTAL_PARTNER_TERMS_VERSION,
        verificationStatus: 'pending',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export function subscribePartnerRentalItems(
  partnerUid: string,
  onUpdate: (items: RentalItem[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const q = query(
    collection(db, 'rental_items'),
    where('partnerUid', '==', partnerUid),
    limit(50)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list: RentalItem[] = snap.docs.map((d) => {
        const data = d.data();
        return {
          ...(data as RentalItem),
          itemId: (data.itemId as string) || d.id,
          createdAt: toIsoString(data.createdAt),
          updatedAt: toIsoString(data.updatedAt),
        };
      });
      list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      onUpdate(list);
    },
    (error) => {
      if (onError) onError(error);
    }
  );
}

export async function createRentalItemListing(payload: {
  itemId: string;
  partnerUid: string;
  subCategory: RentalSubCategory;
  displayOrder: number;
  titleEn: string;
  titleRoman: string;
  descriptionEn: string;
  descriptionRoman: string;
  deliveryFee: number;
  photos: RentalItemPhotos;
  videoUrl: string;
  videoDurationSec: number;
  size: string;
  color: string;
  deliveryEstimate: string;
  fulfillmentOptions: RentalFulfillmentMethod[];
}): Promise<void> {
  const pricing = RENTAL_SUBCATEGORY_PRICING[payload.subCategory];
  const path = `rental_items/${payload.itemId}`;

  const docData = {
    itemId: payload.itemId,
    partnerUid: payload.partnerUid,
    subCategory: payload.subCategory,
    status: 'pending_admin_review' as const,
    displayOrder: Math.max(1, Math.min(10000, payload.displayOrder)),
    titleEn: payload.titleEn.trim(),
    titleUr: payload.titleRoman.trim(),
    titleRoman: payload.titleRoman.trim(),
    descriptionEn: payload.descriptionEn.trim(),
    descriptionUr: payload.descriptionRoman.trim(),
    descriptionRoman: payload.descriptionRoman.trim(),
    rentPrice: pricing.rentPrice,
    depositAmount: pricing.depositAmount,
    totalUpfront: pricing.totalUpfront,
    salePrice: pricing.salePrice,
    lateFeePerDay: pricing.lateFeePerDay,
    deliveryFee: Math.max(0, Math.min(50000, Math.round(payload.deliveryFee))),
    isImitationGoldLook: payload.subCategory === 'bridal_jewellery',
    ...(pricing.mandatoryLabel ? { mandatoryLabel: pricing.mandatoryLabel } : {}),
    photos: payload.photos,
    videoUrl: payload.videoUrl,
    videoDurationSec: Math.round(payload.videoDurationSec),
    mediaComplianceVerified: false,
    size: payload.size.trim(),
    color: payload.color.trim(),
    deliveryEstimate: payload.deliveryEstimate.trim(),
    fulfillmentOptions: payload.fulfillmentOptions,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'rental_items', payload.itemId), docData);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function togglePartnerRentalItemStatus(
  item: RentalItem,
  nextStatus: 'active' | 'inactive'
): Promise<void> {
  if (!item.mediaComplianceVerified) {
    throw new Error('Item must be approved by Admin before toggling live visibility.');
  }
  const path = `rental_items/${item.itemId}`;
  try {
    await updateDoc(doc(db, 'rental_items', item.itemId), {
      status: nextStatus,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export function subscribePartnerRentalOrders(
  partnerUid: string,
  onUpdate: (orders: RentalOrder[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const q = query(
    collection(db, 'rental_orders'),
    where('partnerUid', '==', partnerUid),
    limit(50)
  );
  return onSnapshot(
    q,
    (snap) => {
      const orders: RentalOrder[] = snap.docs.map((d) => {
        const data = d.data();
        return {
          ...(data as RentalOrder),
          orderId: (data.orderId as string) || d.id,
          handoverTimestamp: toOptionalIsoString(data.handoverTimestamp),
          returnDeadlineAt: toOptionalIsoString(data.returnDeadlineAt),
          returnedAt: toOptionalIsoString(data.returnedAt),
          inspectionStartedAt: toOptionalIsoString(data.inspectionStartedAt),
          inspectionDeadlineAt: toOptionalIsoString(data.inspectionDeadlineAt),
          cancelledAt: toOptionalIsoString(data.cancelledAt),
          refundCompletedAt: toOptionalIsoString(data.refundCompletedAt),
          createdAt: toIsoString(data.createdAt),
          updatedAt: toIsoString(data.updatedAt),
        };
      });
      orders.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      onUpdate(orders);
    },
    (error) => {
      if (onError) onError(error);
    }
  );
}

export async function uploadDispatchPackingAndMarkDispatched(
  order: RentalOrder,
  packingVideoFile: File,
  lang: LanguageMode
): Promise<void> {
  if (
    order.orderStatus !== 'escrow_locked' ||
    order.fulfillmentMethod !== 'partner_delivery'
  ) {
    throw new Error('Order is not awaiting Partner Delivery dispatch packing video.');
  }
  const dispatchPackingVideoUrl = await uploadRentalPartnerOrderProof(
    order.orderId,
    'dispatchPacking',
    packingVideoFile,
    'video',
    lang
  );
  const path = `rental_orders/${order.orderId}`;
  try {
    await updateDoc(doc(db, 'rental_orders', order.orderId), {
      dispatchPackingVideoUrl,
      orderStatus: 'dispatched',
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function markPartnerDeliveryDelivered72h(
  order: RentalOrder
): Promise<void> {
  if (
    order.orderStatus !== 'dispatched' ||
    order.fulfillmentMethod !== 'partner_delivery'
  ) {
    throw new Error('Order must be dispatched before marking delivered.');
  }
  const deadline = new Date(Date.now() + RENTAL_DURATION_HOURS * 3600 * 1000);
  const path = `rental_orders/${order.orderId}`;
  try {
    await updateDoc(doc(db, 'rental_orders', order.orderId), {
      handoverTimestamp: serverTimestamp(),
      returnDeadlineAt: Timestamp.fromDate(deadline),
      orderStatus: 'active_rental_72h',
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function markOrderReadyForSelfPickup(
  order: RentalOrder
): Promise<void> {
  if (
    order.orderStatus !== 'escrow_locked' ||
    order.fulfillmentMethod !== 'customer_self_pickup'
  ) {
    throw new Error('Order is not eligible for self-pickup ready status.');
  }
  const path = `rental_orders/${order.orderId}`;
  try {
    await updateDoc(doc(db, 'rental_orders', order.orderId), {
      orderStatus: 'ready_for_pickup',
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function submitSelfPickupHandoverProofs(
  order: RentalOrder,
  files: {
    conditionVideo: File;
    customerCnicPhoto: File;
    customerLivePhoto: File;
  },
  lang: LanguageMode
): Promise<void> {
  if (
    order.fulfillmentMethod !== 'customer_self_pickup' ||
    (order.orderStatus !== 'escrow_locked' &&
      order.orderStatus !== 'ready_for_pickup')
  ) {
    throw new Error('Order is not ready for self-pickup handover.');
  }

  const [pickupConditionVideoUrl, pickupCustomerCnicPhotoUrl, pickupCustomerLivePhotoUrl] =
    await Promise.all([
      uploadRentalPartnerOrderProof(
        order.orderId,
        'pickupCondition',
        files.conditionVideo,
        'video',
        lang
      ),
      uploadRentalPartnerOrderProof(
        order.orderId,
        'pickupCustomerCnic',
        files.customerCnicPhoto,
        'image',
        lang
      ),
      uploadRentalPartnerOrderProof(
        order.orderId,
        'pickupCustomerLive',
        files.customerLivePhoto,
        'image',
        lang
      ),
    ]);

  const deadline = new Date(Date.now() + RENTAL_DURATION_HOURS * 3600 * 1000);
  const path = `rental_orders/${order.orderId}`;
  try {
    await updateDoc(doc(db, 'rental_orders', order.orderId), {
      pickupConditionVideoUrl,
      pickupCustomerCnicPhotoUrl,
      pickupCustomerLivePhotoUrl,
      handoverTimestamp: serverTimestamp(),
      returnDeadlineAt: Timestamp.fromDate(deadline),
      orderStatus: 'active_rental_72h',
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export function computeOrderSettlementPreview(
  order: RentalOrder,
  partner: RentalPartner | null,
  damageDeduction = 0
): {
  effectiveCommissionRate: number;
  commissionBase: number;
  platformCommissionAmount: number;
  lateFeeDeducted: number;
  damageDeducted: number;
  customerRefundAmount: number;
  partnerPayoutAmount: number;
} {
  const commissionBase =
    order.orderType === 'sale' ? order.salePrice : order.rentAmount;
  const fallbackRate: number =
    order.orderType === 'sale'
      ? RENTAL_SALE_COMMISSION_RATE
      : RENTAL_STANDARD_COMMISSION_RATE;
  const effectiveCommissionRate = order.commissionRate || fallbackRate;
  const platformCommissionAmount = Math.round(
    commissionBase * effectiveCommissionRate
  );
  const lateFeeDeducted = Math.min(order.depositAmount, order.lateFeeDeducted || 0);
  const maxDamageCap = Math.max(0, order.depositAmount - lateFeeDeducted);
  const damageDeducted = Math.min(maxDamageCap, Math.max(0, Math.round(damageDeduction)));
  const customerRefundAmount =
    order.orderType === 'sale'
      ? 0
      : Math.max(0, order.depositAmount - lateFeeDeducted - damageDeducted);
  const partnerPayoutAmount = Math.max(
    0,
    commissionBase -
      platformCommissionAmount +
      order.deliveryFee +
      lateFeeDeducted +
      damageDeducted
  );

  return {
    effectiveCommissionRate,
    commissionBase,
    platformCommissionAmount,
    lateFeeDeducted,
    damageDeducted,
    customerRefundAmount,
    partnerPayoutAmount,
  };
}

export async function partnerApproveReturnNoDamage(
  order: RentalOrder,
  partner: RentalPartner
): Promise<void> {
  if (
    order.orderStatus !== 'return_submitted_6h_inspect' ||
    order.inspectionStatus !== 'pending_6h'
  ) {
    throw new Error('6-hour inspection window is not active on this order.');
  }

  const preview = computeOrderSettlementPreview(order, partner, 0);
  const orderRef = doc(db, 'rental_orders', order.orderId);
  const partnerRef = doc(db, 'rental_partners', partner.partnerUid);
  const partnerStatsRef = doc(db, 'rental_partner_stats', partner.partnerUid);
  const itemRef = doc(db, 'rental_items', order.itemId);

  const [statsSnap, itemSnap] = await Promise.all([
    getDoc(partnerStatsRef).catch(() => null),
    getDoc(itemRef).catch(() => null),
  ]);

  const batch = writeBatch(db);
  batch.update(orderRef, {
    inspectionStatus: 'partner_approved',
    orderStatus: 'completed_returned',
    escrowStatus: 'settled_returned',
    platformCommissionAmount: preview.platformCommissionAmount,
    partnerPayoutAmount: preview.partnerPayoutAmount,
    customerRefundAmount: preview.customerRefundAmount,
    refundCompletedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  const nextLaunchCount = partner.completedLaunchBookingsCount + 1;
  batch.update(partnerRef, {
    completedLaunchBookingsCount: nextLaunchCount,
    lastSettledOrderId: order.orderId,
    updatedAt: serverTimestamp(),
  });

  if (statsSnap && statsSnap.exists()) {
    batch.update(partnerStatsRef, {
      completedLaunchBookingsCount: nextLaunchCount,
      updatedAt: serverTimestamp(),
    });
  }

  if (
    itemSnap &&
    itemSnap.exists() &&
    itemSnap.data()?.mediaComplianceVerified === true
  ) {
    batch.update(itemRef, {
      status: 'active',
      updatedAt: serverTimestamp(),
    });
  }

  const commLedgerId = `led-${order.orderId}-comm`;
  const payLedgerId = `led-${order.orderId}-payout`;
  const refLedgerId = `led-${order.orderId}-refund`;

  batch.set(doc(db, 'rental_escrow_ledger', commLedgerId), {
    ledgerId: commLedgerId,
    orderId: order.orderId,
    referenceCode: order.referenceCode,
    partnerUid: order.partnerUid,
    customerUid: order.customerUid,
    entryType: 'platform_commission',
    direction: 'credit',
    amountPkr: preview.platformCommissionAmount,
    note: `Partner return approved commission (${Math.round(preview.effectiveCommissionRate * 100)}%, 0% on deposit)`,
    actorUid: partner.partnerUid,
    actorRole: 'partner',
    createdAt: serverTimestamp(),
  });
  batch.set(doc(db, 'rental_escrow_ledger', payLedgerId), {
    ledgerId: payLedgerId,
    orderId: order.orderId,
    referenceCode: order.referenceCode,
    partnerUid: order.partnerUid,
    customerUid: order.customerUid,
    entryType: 'partner_payout',
    direction: 'debit',
    amountPkr: preview.partnerPayoutAmount,
    note: `Partner payout (Rent - Commission + Delivery Rs. ${order.deliveryFee})`,
    actorUid: partner.partnerUid,
    actorRole: 'partner',
    createdAt: serverTimestamp(),
  });
  if (preview.lateFeeDeducted > 0) {
    const lateLedgerId = `led-${order.orderId}-late`;
    batch.set(doc(db, 'rental_escrow_ledger', lateLedgerId), {
      ledgerId: lateLedgerId,
      orderId: order.orderId,
      referenceCode: order.referenceCode,
      partnerUid: order.partnerUid,
      customerUid: order.customerUid,
      entryType: 'late_fee_deduction',
      direction: 'debit',
      amountPkr: preview.lateFeeDeducted,
      note: `Late return fee deducted from deposit (${order.lateDaysCount || 1} day(s))`,
      actorUid: partner.partnerUid,
      actorRole: 'partner',
      createdAt: serverTimestamp(),
    });
  }
  batch.set(doc(db, 'rental_escrow_ledger', refLedgerId), {
    ledgerId: refLedgerId,
    orderId: order.orderId,
    referenceCode: order.referenceCode,
    partnerUid: order.partnerUid,
    customerUid: order.customerUid,
    entryType: 'customer_deposit_refund',
    direction: 'debit',
    amountPkr: preview.customerRefundAmount,
    note: 'Partner approved return — customer deposit refund (24-48h processing)',
    actorUid: partner.partnerUid,
    actorRole: 'partner',
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `rental_orders/${order.orderId}`);
  }
}

export async function partnerReportReturnDamageDispute(
  order: RentalOrder,
  payload: {
    claimAmount: number;
    proofFiles: File[];
    repairReceiptFile?: File | null;
  },
  lang: LanguageMode
): Promise<void> {
  if (
    order.orderStatus !== 'return_submitted_6h_inspect' ||
    order.inspectionStatus !== 'pending_6h'
  ) {
    throw new Error('6-hour inspection window is not active on this order.');
  }
  if (payload.proofFiles.length === 0) {
    throw new Error('At least 1 damage proof photo or video is required.');
  }
  const cleanClaim = Math.round(payload.claimAmount);
  if (cleanClaim <= 0 || cleanClaim > order.depositAmount) {
    throw new Error(
      `Damage claim must be between Rs. 1 and Rs. ${order.depositAmount.toLocaleString('en-PK')}.`
    );
  }

  const uploadedProofUrls = await Promise.all(
    payload.proofFiles.map((file) =>
      uploadRentalPartnerOrderProof(
        order.orderId,
        'damageProof',
        file,
        file.type?.startsWith('video/') ? 'video' : 'image',
        lang
      )
    )
  );

  let damageRepairReceiptUrl: string | undefined;
  if (payload.repairReceiptFile) {
    damageRepairReceiptUrl = await uploadRentalPartnerOrderProof(
      order.orderId,
      'damageReceipt',
      payload.repairReceiptFile,
      'image',
      lang
    );
  }

  const path = `rental_orders/${order.orderId}`;
  try {
    await updateDoc(doc(db, 'rental_orders', order.orderId), {
      inspectionStatus: 'disputed_damage',
      orderStatus: 'disputed',
      damageClaimAmount: cleanClaim,
      damageProofUrls: uploadedProofUrls,
      ...(damageRepairReceiptUrl ? { damageRepairReceiptUrl } : {}),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function partnerConvertOverdueToSoldNoReturn(
  order: RentalOrder,
  partner: RentalPartner
): Promise<void> {
  if (
    (order.orderStatus !== 'active_rental_72h' && order.orderStatus !== 'overdue') ||
    !order.returnDeadlineAt ||
    Date.now() <= new Date(order.returnDeadlineAt).getTime()
  ) {
    throw new Error('Order has not passed its 72-hour return deadline yet.');
  }

  const cfgSnap = await getDoc(
    doc(db, 'rental_platform_config', 'default')
  ).catch(() => null);
  const cfgData = cfgSnap?.exists() ? cfgSnap.data() : null;
  const saleRate =
    cfgData?.policyVersion === 2 && typeof cfgData?.saleCommissionRate === 'number'
      ? Number(cfgData.saleCommissionRate)
      : RENTAL_SALE_COMMISSION_RATE;

  const platformCommissionAmount = Math.round(order.salePrice * saleRate);
  const partnerPayoutAmount = Math.max(
    0,
    order.salePrice - platformCommissionAmount + order.deliveryFee
  );

  const orderRef = doc(db, 'rental_orders', order.orderId);
  const partnerRef = doc(db, 'rental_partners', partner.partnerUid);
  const partnerStatsRef = doc(db, 'rental_partner_stats', partner.partnerUid);
  const itemRef = doc(db, 'rental_items', order.itemId);

  const [statsSnap, itemSnap] = await Promise.all([
    getDoc(partnerStatsRef).catch(() => null),
    getDoc(itemRef).catch(() => null),
  ]);

  const batch = writeBatch(db);
  batch.update(orderRef, {
    orderStatus: 'sold_no_return',
    escrowStatus: 'settled_sold',
    platformCommissionAmount,
    partnerPayoutAmount,
    customerRefundAmount: 0,
    updatedAt: serverTimestamp(),
  });

  const nextLaunchCount = partner.completedLaunchBookingsCount + 1;
  batch.update(partnerRef, {
    completedLaunchBookingsCount: nextLaunchCount,
    lastSettledOrderId: order.orderId,
    updatedAt: serverTimestamp(),
  });

  if (statsSnap && statsSnap.exists()) {
    batch.update(partnerStatsRef, {
      completedLaunchBookingsCount: nextLaunchCount,
      updatedAt: serverTimestamp(),
    });
  }

  if (
    itemSnap &&
    itemSnap.exists() &&
    itemSnap.data()?.mediaComplianceVerified === true
  ) {
    batch.update(itemRef, {
      status: 'sold',
      updatedAt: serverTimestamp(),
    });
  }

  const commLedgerId = `led-${order.orderId}-salec`;
  const salePayLedgerId = `led-${order.orderId}-salep`;
  batch.set(doc(db, 'rental_escrow_ledger', commLedgerId), {
    ledgerId: commLedgerId,
    orderId: order.orderId,
    referenceCode: order.referenceCode,
    partnerUid: order.partnerUid,
    customerUid: order.customerUid,
    entryType: 'platform_commission',
    direction: 'credit',
    amountPkr: platformCommissionAmount,
    note: `Non-return sale conversion commission (${Math.round(saleRate * 100)}% of Sale Price)`,
    actorUid: partner.partnerUid,
    actorRole: 'partner',
    createdAt: serverTimestamp(),
  });
  batch.set(doc(db, 'rental_escrow_ledger', salePayLedgerId), {
    ledgerId: salePayLedgerId,
    orderId: order.orderId,
    referenceCode: order.referenceCode,
    partnerUid: order.partnerUid,
    customerUid: order.customerUid,
    entryType: 'sale_conversion_payout',
    direction: 'debit',
    amountPkr: partnerPayoutAmount,
    note: `sold_no_return settlement (Sale Price - ${Math.round(saleRate * 100)}% + Delivery, No Refund)`,
    actorUid: partner.partnerUid,
    actorRole: 'partner',
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `rental_orders/${order.orderId}`);
  }
}
