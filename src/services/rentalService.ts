import {
  collection,
  doc,
  getDoc,
  getDocs,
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
import { ADMIN_CONTACT_PHONE } from '../data/services';
import { auth, db, handleFirestoreError, OperationType, storage } from '../firebase';
import { LanguageMode } from '../types';
import {
  CustomerKyc,
  CustomerKycStatus,
  JEWELLERY_MANDATORY_DISCLAIMER_TEXT,
  RENTAL_CANCELLATION_FEE_PKR,
  RENTAL_DURATION_HOURS,
  RENTAL_INITIAL_INVENTORY_LIMIT,
  RENTAL_INSPECTION_WINDOW_HOURS,
  RENTAL_LAUNCH_BOOKINGS_PER_PARTNER_CAP,
  RENTAL_LAUNCH_COMMISSION_RATE,
  RENTAL_SALE_COMMISSION_RATE,
  RENTAL_STANDARD_COMMISSION_RATE,
  RentalDigitalAgreement,
  RentalFulfillmentMethod,
  RentalItem,
  RentalMaskedCall,
  RentalOrder,
  RentalOrderType,
  RentalPartnerStats,
  RentalPaymentMethod,
  RentalPlatformConfig,
} from '../types/rental';

export const DEFAULT_RENTAL_PLATFORM_CONFIG: RentalPlatformConfig = {
  launchRentCommissionRate: RENTAL_LAUNCH_COMMISSION_RATE,
  standardRentCommissionRate: RENTAL_STANDARD_COMMISSION_RATE,
  saleCommissionRate: RENTAL_SALE_COMMISSION_RATE,
  cancellationFeePkr: RENTAL_CANCELLATION_FEE_PKR,
  maxItemsPerSubCategory: RENTAL_INITIAL_INVENTORY_LIMIT,
  officialSupportWhatsapp: ADMIN_CONTACT_PHONE,
  supportHoursStart: '09:00',
  supportHoursEnd: '21:00',
  updatedAt: new Date().toISOString(),
};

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

export function buildOfficialWhatsappSupportUrl(message?: string): string {
  const digits = ADMIN_CONTACT_PHONE.replace(/\D/g, '');
  const intl = digits.startsWith('0') ? `92${digits.slice(1)}` : digits;
  const text =
    message ||
    'Assalam-o-Alaikum LahoreTask Wedding Rental Support, mujhe madad chahiye.';
  return `https://wa.me/${intl}?text=${encodeURIComponent(text)}`;
}

export function validateRentalUploadFile(
  file: File,
  kind: 'image' | 'video',
  label: string,
  lang: LanguageMode
): string | null {
  const isUr = lang === 'ur';
  if (file.size <= 0) {
    return isUr
      ? `${label}: File khali hai, dobara chunein.`
      : `${label}: File is empty. Please select a valid file.`;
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
        ? `${label}: Sirf MP4 ya MOV video file chunein.`
        : `${label}: Please select an MP4 or MOV video file.`;
    }
  }
  return null;
}

export async function uploadRentalKycFile(
  uid: string,
  kind: 'cnicFront' | 'cnicBack' | 'liveSelfie',
  file: File,
  lang: LanguageMode
): Promise<string> {
  const err = validateRentalUploadFile(file, 'image', kind, lang);
  if (err) throw new Error(err);

  const ext = (file.name.split('.').pop() || 'jpg').toLowerCase();
  const path = `customer-kyc/${uid}/${kind}-${Date.now()}.${ext}`;
  const storageRef = ref(storage, path);
  const snapshot = await uploadBytes(storageRef, file, {
    contentType: file.type || 'image/jpeg',
    customMetadata: { uid, kind },
  });
  return getDownloadURL(snapshot.ref);
}

export async function uploadRentalHandoverVideo(
  orderId: string,
  kind: 'returnHandover',
  file: File,
  lang: LanguageMode
): Promise<string> {
  const err = validateRentalUploadFile(file, 'video', 'Return Video', lang);
  if (err) throw new Error(err);

  const ext = (file.name.split('.').pop() || 'mp4').toLowerCase();
  const path = `rental-handover/${orderId}/${kind}-${Date.now()}.${ext}`;
  const storageRef = ref(storage, path);
  const snapshot = await uploadBytes(storageRef, file, {
    contentType: file.type || 'video/mp4',
    customMetadata: { orderId, kind },
  });
  return getDownloadURL(snapshot.ref);
}

export function subscribeRentalItemsCatalogue(
  onUpdate: (items: RentalItem[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const q = query(
    collection(db, 'rental_items'),
    where('status', 'in', ['active', 'currently_rented']),
    limit(60)
  );

  if (!auth.currentUser) {
    let cancelled = false;
    void getDocs(q)
      .then((snap) => {
        if (cancelled) return;
        const items: RentalItem[] = snap.docs.map((d) => {
          const data = d.data();
          return {
            ...(data as RentalItem),
            itemId: (data.itemId as string) || d.id,
            createdAt: toIsoString(data.createdAt),
            updatedAt: toIsoString(data.updatedAt),
          };
        });
        items.sort((a, b) => (a.displayOrder || 0) - (b.displayOrder || 0));
        onUpdate(items);
      })
      .catch((error) => {
        const code = (error as { code?: string })?.code || 'unknown';
        const message = error instanceof Error ? error.message : String(error);
        console.error('[FirestoreQueryError]', {
          collection: 'rental_items',
          operation: 'getDocs/list',
          query: "where('status', 'in', ['active', 'currently_rented']), limit(60)",
          authenticated: false,
          code,
          message,
        });
        if (!cancelled) {
          if (onError) onError(error instanceof Error ? error : new Error(String(error)));
          else onUpdate([]);
        }
      });
    return () => {
      cancelled = true;
    };
  }

  return onSnapshot(
    q,
    (snap) => {
      const items: RentalItem[] = snap.docs.map((d) => {
        const data = d.data();
        return {
          ...(data as RentalItem),
          itemId: (data.itemId as string) || d.id,
          createdAt: toIsoString(data.createdAt),
          updatedAt: toIsoString(data.updatedAt),
        };
      });
      items.sort((a, b) => (a.displayOrder || 0) - (b.displayOrder || 0));
      onUpdate(items);
    },
    (error) => {
      const code = (error as { code?: string })?.code || 'unknown';
      const message = error instanceof Error ? error.message : String(error);
      console.error('[FirestoreQueryError]', {
        collection: 'rental_items',
        operation: 'onSnapshot/list',
        query: "where('status', 'in', ['active', 'currently_rented']), limit(60)",
        authenticated: Boolean(auth.currentUser),
        code,
        message,
      });
      if (onError) onError(error);
    }
  );
}

export function subscribeRentalPlatformConfig(
  onUpdate: (config: RentalPlatformConfig) => void
): Unsubscribe {
  const refDoc = doc(db, 'rental_platform_config', 'default');

  if (!auth.currentUser) {
    let cancelled = false;
    void getDoc(refDoc)
      .then((snap) => {
        if (cancelled) return;
        if (!snap.exists()) {
          onUpdate(DEFAULT_RENTAL_PLATFORM_CONFIG);
          return;
        }
        const data = snap.data();
        onUpdate({
          ...DEFAULT_RENTAL_PLATFORM_CONFIG,
          ...(data as Partial<RentalPlatformConfig>),
          updatedAt: toIsoString(data.updatedAt),
        });
      })
      .catch(() => {
        if (!cancelled) onUpdate(DEFAULT_RENTAL_PLATFORM_CONFIG);
      });
    return () => {
      cancelled = true;
    };
  }

  return onSnapshot(
    refDoc,
    (snap) => {
      if (!snap.exists()) {
        onUpdate(DEFAULT_RENTAL_PLATFORM_CONFIG);
        return;
      }
      const data = snap.data();
      onUpdate({
        ...DEFAULT_RENTAL_PLATFORM_CONFIG,
        ...(data as Partial<RentalPlatformConfig>),
        updatedAt: toIsoString(data.updatedAt),
      });
    },
    () => {
      onUpdate(DEFAULT_RENTAL_PLATFORM_CONFIG);
    }
  );
}

export function subscribeCustomerKyc(
  userId: string,
  onUpdate: (kyc: CustomerKyc | null) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const refDoc = doc(db, 'customer_kyc', userId);
  return onSnapshot(
    refDoc,
    (snap) => {
      if (!snap.exists()) {
        onUpdate(null);
        return;
      }
      const data = snap.data();
      onUpdate({
        ...(data as CustomerKyc),
        userId: (data.userId as string) || snap.id,
        kycStatus: data.kycStatus as CustomerKycStatus,
        verifiedAt: toOptionalIsoString(data.verifiedAt),
        createdAt: toIsoString(data.createdAt),
        updatedAt: toIsoString(data.updatedAt),
      });
    },
    (error) => {
      if (onError) onError(error);
    }
  );
}

export async function submitCustomerKyc(payload: {
  userId: string;
  fullName: string;
  phone?: string;
  cnicNumber: string;
  cnicFrontUrl: string;
  cnicBackUrl: string;
  liveSelfieUrl: string;
  isUpdate?: boolean;
}): Promise<void> {
  const path = `customer_kyc/${payload.userId}`;
  try {
    const refDoc = doc(db, 'customer_kyc', payload.userId);
    if (payload.isUpdate) {
      await updateDoc(refDoc, {
        fullName: payload.fullName.trim(),
        phone: payload.phone?.trim() || '',
        cnicNumber: payload.cnicNumber.trim(),
        cnicFrontUrl: payload.cnicFrontUrl,
        cnicBackUrl: payload.cnicBackUrl,
        liveSelfieUrl: payload.liveSelfieUrl,
        kycStatus: 'pending_verification',
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(refDoc, {
        userId: payload.userId,
        fullName: payload.fullName.trim(),
        phone: payload.phone?.trim() || '',
        cnicNumber: payload.cnicNumber.trim(),
        cnicFrontUrl: payload.cnicFrontUrl,
        cnicBackUrl: payload.cnicBackUrl,
        liveSelfieUrl: payload.liveSelfieUrl,
        kycStatus: 'pending_verification',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function getRentalPartnerPublicStats(
  partnerUid: string
): Promise<RentalPartnerStats | null> {
  try {
    const snap = await getDoc(doc(db, 'rental_partner_stats', partnerUid));
    if (!snap.exists()) return null;
    const data = snap.data();
    return {
      partnerUid: (data.partnerUid as string) || snap.id,
      internalPartnerCode: (data.internalPartnerCode as string) || 'LTP-PARTNER',
      verified: Boolean(data.verified),
      completedLaunchBookingsCount: Number(data.completedLaunchBookingsCount || 0),
      updatedAt: toIsoString(data.updatedAt),
    };
  } catch {
    return null;
  }
}

export function subscribeCustomerRentalOrders(
  customerUid: string,
  onUpdate: (orders: RentalOrder[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const q = query(
    collection(db, 'rental_orders'),
    where('customerUid', '==', customerUid),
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

export interface CreateRentalOrderPayload {
  item: RentalItem;
  customerKyc: CustomerKyc;
  orderType: RentalOrderType;
  fulfillmentMethod: RentalFulfillmentMethod;
  deliveryAddress: string;
  paymentMethod: RentalPaymentMethod;
  transactionId: string;
  jewelleryDisclaimerChecked: boolean;
  lang: LanguageMode;
}

export async function createRentalEscrowOrder(
  payload: CreateRentalOrderPayload
): Promise<RentalOrder> {
  const {
    item,
    customerKyc,
    orderType,
    fulfillmentMethod,
    deliveryAddress,
    paymentMethod,
    transactionId,
    jewelleryDisclaimerChecked,
  } = payload;

  if (customerKyc.kycStatus !== 'verified') {
    throw new Error('Customer KYC verification is mandatory before booking.');
  }
  if (item.subCategory === 'bridal_jewellery' && !jewelleryDisclaimerChecked) {
    throw new Error('Jewellery 1 Carat Gold Plated Look disclaimer must be checked.');
  }

  const [partnerStats, cfgSnap] = await Promise.all([
    getRentalPartnerPublicStats(item.partnerUid),
    getDoc(doc(db, 'rental_platform_config', 'default')).catch(() => null),
  ]);
  const liveCfg = cfgSnap?.exists()
    ? (cfgSnap.data() as Partial<RentalPlatformConfig>)
    : {};
  const isV2Policy = liveCfg.policyVersion === 2;
  const standardRate =
    isV2Policy && typeof liveCfg.standardRentCommissionRate === 'number'
      ? liveCfg.standardRentCommissionRate
      : RENTAL_STANDARD_COMMISSION_RATE; // 0.15 (15% Fee / 85% Partner Payout)
  const saleRate =
    isV2Policy && typeof liveCfg.saleCommissionRate === 'number'
      ? liveCfg.saleCommissionRate
      : RENTAL_SALE_COMMISSION_RATE; // 0.10 (10% Fee / 90% Partner Payout)
  const liveCancellationFee =
    typeof liveCfg.cancellationFeePkr === 'number'
      ? liveCfg.cancellationFeePkr
      : RENTAL_CANCELLATION_FEE_PKR;

  const isLaunchOfferApplied = false;
  const commissionRate = orderType === 'sale' ? saleRate : standardRate;

  const effectiveDeliveryFee =
    fulfillmentMethod === 'partner_delivery' ? item.deliveryFee : 0;

  const rentAmount = item.rentPrice;
  const depositAmount = item.depositAmount;
  const totalPaidInApp =
    orderType === 'sale'
      ? item.salePrice + effectiveDeliveryFee
      : item.rentPrice + item.depositAmount + effectiveDeliveryFee;

  const orderId = `ord-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const randomDigits = Math.floor(10000 + Math.random() * 90000);
  const referenceCode = `LTR-${randomDigits}`;
  const nowIso = new Date().toISOString();

  const digitalAgreement: RentalDigitalAgreement = {
    orderId,
    referenceCode,
    generatedAt: nowIso,
    customerUid: customerKyc.userId,
    customerName: customerKyc.fullName,
    customerCnicNumber: customerKyc.cnicNumber,
    customerLiveSelfieUrl: customerKyc.liveSelfieUrl,
    itemId: item.itemId,
    itemTitle: item.titleEn,
    itemPhotos: item.photos,
    itemVideoUrl: item.videoUrl,
    rentAmount: item.rentPrice,
    depositAmount: item.depositAmount,
    salePrice: item.salePrice,
    deliveryFee: effectiveDeliveryFee,
    totalPaidInApp,
    returnHours: RENTAL_DURATION_HOURS,
    lateFeePerDay: item.lateFeePerDay,
    cancellationFee: liveCancellationFee,
    nonReturnBecomesSaleClause:
      'If item is not returned after 72 hours, the order converts to sold_no_return (10% Sale Commission / 90% Partner Payout applies, no deposit refund).',
    ...(item.subCategory === 'bridal_jewellery'
      ? { jewelleryImitationClause: JEWELLERY_MANDATORY_DISCLAIMER_TEXT }
      : {}),
  };

  const batch = writeBatch(db);
  const orderRef = doc(db, 'rental_orders', orderId);
  const itemRef = doc(db, 'rental_items', item.itemId);

  const orderDocPayload = {
    orderId,
    referenceCode,
    itemId: item.itemId,
    subCategory: item.subCategory,
    partnerUid: item.partnerUid,
    customerUid: customerKyc.userId,
    orderType,
    fulfillmentMethod,
    deliveryAddress:
      fulfillmentMethod === 'partner_delivery'
        ? deliveryAddress.trim()
        : 'Customer Self-Pickup (Verified Bridge)',
    paymentMethod,
    transactionId: transactionId.trim(),
    rentAmount,
    depositAmount,
    salePrice: item.salePrice,
    deliveryFee: effectiveDeliveryFee,
    totalPaidInApp,
    lateFeePerDay: item.lateFeePerDay,
    escrowStatus: 'held_in_escrow' as const,
    isLaunchOfferApplied,
    launchBookingNumber: (partnerStats?.completedLaunchBookingsCount || 0) + 1,
    commissionRate,
    jewelleryDisclaimerChecked: Boolean(jewelleryDisclaimerChecked),
    ...(item.subCategory === 'bridal_jewellery'
      ? { jewelleryDisclaimerText: JEWELLERY_MANDATORY_DISCLAIMER_TEXT }
      : {}),
    digitalAgreement,
    inspectionStatus: 'not_started' as const,
    orderStatus: 'escrow_locked' as const,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  const holdLedgerId = `led-${orderId}-hold`;
  batch.set(orderRef, orderDocPayload);
  batch.update(itemRef, {
    status: 'currently_rented',
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, 'rental_escrow_ledger', holdLedgerId), {
    ledgerId: holdLedgerId,
    orderId,
    referenceCode,
    partnerUid: item.partnerUid,
    customerUid: customerKyc.userId,
    entryType: 'escrow_hold',
    direction: 'credit',
    amountPkr: totalPaidInApp,
    note: `In-app escrow locked via ${paymentMethod} (TXN: ${transactionId.trim() || 'N/A'})`,
    actorUid: customerKyc.userId,
    actorRole: 'customer',
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `rental_orders/${orderId}`);
  }

  return {
    ...orderDocPayload,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

export async function cancelRentalOrderBeforeDelivery(
  order: RentalOrder
): Promise<void> {
  if (
    order.orderStatus !== 'awaiting_escrow_payment' &&
    order.orderStatus !== 'escrow_locked'
  ) {
    throw new Error('Cancellation is locked after delivery/dispatch.');
  }

  const cfgSnap = await getDoc(
    doc(db, 'rental_platform_config', 'default')
  ).catch(() => null);
  const feePkr =
    cfgSnap?.exists() && typeof cfgSnap.data()?.cancellationFeePkr === 'number'
      ? Number(cfgSnap.data().cancellationFeePkr)
      : RENTAL_CANCELLATION_FEE_PKR;

  const cancellationRefundAmount = Math.max(0, order.totalPaidInApp - feePkr);
  const actorUid = auth.currentUser?.uid || order.customerUid;

  const batch = writeBatch(db);
  batch.update(doc(db, 'rental_orders', order.orderId), {
    orderStatus: 'cancelled',
    escrowStatus: 'cancelled_refunded',
    cancellationFee: feePkr,
    cancelledAt: serverTimestamp(),
    cancellationRefundAmount,
    customerRefundAmount: cancellationRefundAmount,
    updatedAt: serverTimestamp(),
  });

  const itemSnap = await getDoc(doc(db, 'rental_items', order.itemId)).catch(
    () => null
  );
  if (
    itemSnap?.exists() &&
    itemSnap.data()?.status === 'currently_rented' &&
    itemSnap.data()?.mediaComplianceVerified === true
  ) {
    batch.update(doc(db, 'rental_items', order.itemId), {
      status: 'active',
      updatedAt: serverTimestamp(),
    });
  }

  const feeLedgerId = `led-${order.orderId}-canfee`;
  const refundLedgerId = `led-${order.orderId}-canref`;
  batch.set(doc(db, 'rental_escrow_ledger', feeLedgerId), {
    ledgerId: feeLedgerId,
    orderId: order.orderId,
    referenceCode: order.referenceCode,
    partnerUid: order.partnerUid,
    customerUid: order.customerUid,
    entryType: 'cancellation_fee_retained',
    direction: 'credit',
    amountPkr: feePkr,
    note: `Pre-delivery cancellation fee retained (Rs. ${feePkr})`,
    actorUid,
    actorRole: 'customer',
    createdAt: serverTimestamp(),
  });
  batch.set(doc(db, 'rental_escrow_ledger', refundLedgerId), {
    ledgerId: refundLedgerId,
    orderId: order.orderId,
    referenceCode: order.referenceCode,
    partnerUid: order.partnerUid,
    customerUid: order.customerUid,
    entryType: 'customer_cancellation_refund',
    direction: 'debit',
    amountPkr: cancellationRefundAmount,
    note: `Customer pre-delivery cancellation refund (Total Paid minus Rs. ${feePkr})`,
    actorUid,
    actorRole: 'customer',
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(
      err,
      OperationType.UPDATE,
      `rental_orders/${order.orderId}`
    );
  }
}

export async function submitCustomerReturnHandoverVideo(
  order: RentalOrder,
  returnVideoFile: File,
  lang: LanguageMode
): Promise<void> {
  if (
    order.orderStatus !== 'active_rental_72h' &&
    order.orderStatus !== 'overdue'
  ) {
    throw new Error('Return video can only be uploaded for an active rental.');
  }

  const returnHandoverVideoUrl = await uploadRentalHandoverVideo(
    order.orderId,
    'returnHandover',
    returnVideoFile,
    lang
  );

  const nowMs = Date.now();
  const inspectionDeadlineDate = new Date(
    nowMs + RENTAL_INSPECTION_WINDOW_HOURS * 3600 * 1000
  );

  let lateDaysCount = 0;
  let lateFeeDeducted = 0;
  if (order.returnDeadlineAt) {
    const deadlineMs = new Date(order.returnDeadlineAt).getTime();
    if (nowMs > deadlineMs) {
      lateDaysCount = Math.ceil((nowMs - deadlineMs) / (24 * 3600 * 1000));
      lateFeeDeducted = Math.min(
        order.depositAmount,
        lateDaysCount * order.lateFeePerDay
      );
    }
  }

  try {
    await updateDoc(doc(db, 'rental_orders', order.orderId), {
      returnHandoverVideoUrl,
      returnedAt: serverTimestamp(),
      inspectionStartedAt: serverTimestamp(),
      inspectionDeadlineAt: Timestamp.fromDate(inspectionDeadlineDate),
      inspectionStatus: 'pending_6h',
      lateDaysCount,
      lateFeeDeducted,
      orderStatus: 'return_submitted_6h_inspect',
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(
      err,
      OperationType.UPDATE,
      `rental_orders/${order.orderId}`
    );
  }
}

export async function triggerCustomerAutoApproveTimeout(
  order: RentalOrder
): Promise<void> {
  if (
    order.orderStatus !== 'return_submitted_6h_inspect' ||
    order.inspectionStatus !== 'pending_6h' ||
    !order.inspectionDeadlineAt
  ) {
    throw new Error('6h auto-approval window is not active.');
  }
  if (Date.now() < new Date(order.inspectionDeadlineAt).getTime()) {
    throw new Error('6h inspection window has not elapsed yet.');
  }

  const commissionBase =
    order.orderType === 'sale' ? order.salePrice : order.rentAmount;
  const platformCommissionAmount = Math.round(
    commissionBase * order.commissionRate
  );
  const lateFee = Math.min(order.depositAmount, order.lateFeeDeducted || 0);
  const customerRefundAmount = Math.max(0, order.depositAmount - lateFee);
  const partnerPayoutAmount = Math.max(
    0,
    commissionBase - platformCommissionAmount + order.deliveryFee + lateFee
  );

  const partnerRef = doc(db, 'rental_partners', order.partnerUid);
  const partnerStatsRef = doc(db, 'rental_partner_stats', order.partnerUid);
  const itemRef = doc(db, 'rental_items', order.itemId);
  const [partnerSnap, statsSnap, itemSnap] = await Promise.all([
    getDoc(partnerRef).catch(() => null),
    getDoc(partnerStatsRef).catch(() => null),
    getDoc(itemRef).catch(() => null),
  ]);

  const actorUid = auth.currentUser?.uid || order.customerUid;
  const batch = writeBatch(db);

  batch.update(doc(db, 'rental_orders', order.orderId), {
    inspectionStatus: 'auto_approved_timeout',
    orderStatus: 'completed_returned',
    escrowStatus: 'settled_returned',
    platformCommissionAmount,
    partnerPayoutAmount,
    customerRefundAmount,
    refundCompletedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  if (partnerSnap?.exists()) {
    const nextLaunchCount =
      Number(partnerSnap.data()?.completedLaunchBookingsCount || 0) + 1;
    batch.update(partnerRef, {
      completedLaunchBookingsCount: nextLaunchCount,
      lastSettledOrderId: order.orderId,
      updatedAt: serverTimestamp(),
    });
    if (statsSnap?.exists()) {
      batch.update(partnerStatsRef, {
        completedLaunchBookingsCount: nextLaunchCount,
        updatedAt: serverTimestamp(),
      });
    }
  }

  if (
    itemSnap?.exists() &&
    itemSnap.data()?.status === 'currently_rented' &&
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
    amountPkr: platformCommissionAmount,
    note: `6h auto-approve settlement commission (${Math.round(order.commissionRate * 100)}%, 0% on deposit)`,
    actorUid,
    actorRole: 'customer',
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
    amountPkr: partnerPayoutAmount,
    note: `Partner payout (Rent - Commission + 100% Delivery Rs. ${order.deliveryFee})`,
    actorUid,
    actorRole: 'customer',
    createdAt: serverTimestamp(),
  });
  if (lateFee > 0) {
    const lateLedgerId = `led-${order.orderId}-late`;
    batch.set(doc(db, 'rental_escrow_ledger', lateLedgerId), {
      ledgerId: lateLedgerId,
      orderId: order.orderId,
      referenceCode: order.referenceCode,
      partnerUid: order.partnerUid,
      customerUid: order.customerUid,
      entryType: 'late_fee_deduction',
      direction: 'debit',
      amountPkr: lateFee,
      note: `Late return fee deducted from deposit (${order.lateDaysCount || 1} day(s))`,
      actorUid,
      actorRole: 'customer',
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
    amountPkr: customerRefundAmount,
    note: '6h timeout auto-approved deposit refund (24-48h processing)',
    actorUid,
    actorRole: 'customer',
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(
      err,
      OperationType.UPDATE,
      `rental_orders/${order.orderId}`
    );
  }
}

export async function initiateMaskedCallBridge(payload: {
  orderId?: string;
  itemId: string;
  callerUid: string;
  calleeUid: string;
  callerRole: 'customer' | 'partner';
}): Promise<RentalMaskedCall> {
  const callId = `call-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const maskedBridgeLabel = `LahoreTask Masked Bridge · LT-${Math.floor(
    1000 + Math.random() * 9000
  )}`;
  const docData = {
    callId,
    ...(payload.orderId ? { orderId: payload.orderId } : {}),
    itemId: payload.itemId,
    callerUid: payload.callerUid,
    calleeUid: payload.calleeUid,
    callerRole: payload.callerRole,
    maskedBridgeLabel,
    status: 'initiated' as const,
    createdAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'rental_masked_calls', callId), docData);
  } catch (err) {
    handleFirestoreError(
      err,
      OperationType.CREATE,
      `rental_masked_calls/${callId}`
    );
  }

  return {
    ...docData,
    createdAt: new Date().toISOString(),
  };
}
