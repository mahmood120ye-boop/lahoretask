import {
  collection,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  Timestamp,
  Unsubscribe,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { ADMIN_CONTACT_PHONE } from '../data/services';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { LanguageMode, UserProfile } from '../types';
import {
  CustomerKyc,
  CustomerKycStatus,
  RENTAL_CANCELLATION_FEE_PKR,
  RENTAL_INITIAL_INVENTORY_LIMIT,
  RENTAL_LAUNCH_COMMISSION_RATE,
  RENTAL_SALE_COMMISSION_RATE,
  RENTAL_STANDARD_COMMISSION_RATE,
  RentalCommissionAuditLog,
  RentalEscrowLedgerEntry,
  RentalItem,
  RentalOrder,
  RentalPartner,
  RentalPlatformConfig,
  RentalSubCategoryItemCaps,
  RentalVerificationStatus,
} from '../types/rental';
import { uploadRentalPartnerOrderProof } from './rentalPartnerService';
import { DEFAULT_RENTAL_PLATFORM_CONFIG } from './rentalService';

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

export function subscribeAllRentalOrdersAdmin(
  onUpdate: (orders: RentalOrder[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const q = query(collection(db, 'rental_orders'), limit(100));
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

export function subscribeAllRentalPartnersAdmin(
  onUpdate: (partners: RentalPartner[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const q = query(collection(db, 'rental_partners'), limit(100));
  return onSnapshot(
    q,
    (snap) => {
      const list: RentalPartner[] = snap.docs.map((d) => {
        const data = d.data();
        return {
          ...(data as RentalPartner),
          partnerUid: (data.partnerUid as string) || d.id,
          verificationStatus: data.verificationStatus as RentalVerificationStatus,
          completedLaunchBookingsCount: Number(data.completedLaunchBookingsCount || 0),
          termsAcceptedAt: toIsoString(data.termsAcceptedAt),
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

export function subscribeAllCustomerKycAdmin(
  onUpdate: (kycs: CustomerKyc[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const q = query(collection(db, 'customer_kyc'), limit(100));
  return onSnapshot(
    q,
    (snap) => {
      const list: CustomerKyc[] = snap.docs.map((d) => {
        const data = d.data();
        return {
          ...(data as CustomerKyc),
          userId: (data.userId as string) || d.id,
          kycStatus: data.kycStatus as CustomerKycStatus,
          verifiedAt: toOptionalIsoString(data.verifiedAt),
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

export function subscribeAllRentalItemsAdmin(
  onUpdate: (items: RentalItem[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const q = query(collection(db, 'rental_items'), limit(120));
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

export function subscribeEscrowLedgerAdmin(
  onUpdate: (entries: RentalEscrowLedgerEntry[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const q = query(collection(db, 'rental_escrow_ledger'), limit(150));
  return onSnapshot(
    q,
    (snap) => {
      const entries: RentalEscrowLedgerEntry[] = snap.docs.map((d) => {
        const data = d.data();
        return {
          ...(data as RentalEscrowLedgerEntry),
          ledgerId: (data.ledgerId as string) || d.id,
          createdAt: toIsoString(data.createdAt),
        };
      });
      entries.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      onUpdate(entries);
    },
    (error) => {
      if (onError) onError(error);
    }
  );
}

export function subscribeCommissionAuditLogsAdmin(
  onUpdate: (logs: RentalCommissionAuditLog[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const q = query(collection(db, 'rental_commission_audit_logs'), limit(60));
  return onSnapshot(
    q,
    (snap) => {
      const logs: RentalCommissionAuditLog[] = snap.docs.map((d) => {
        const data = d.data();
        return {
          ...(data as RentalCommissionAuditLog),
          logId: (data.logId as string) || d.id,
          createdAt: toIsoString(data.createdAt),
        };
      });
      logs.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      onUpdate(logs);
    },
    (error) => {
      if (onError) onError(error);
    }
  );
}

export async function adminSetRentalPartnerVerification(
  partner: RentalPartner,
  status: 'verified' | 'rejected',
  rejectReason?: string
): Promise<void> {
  if (status === 'rejected' && !rejectReason?.trim()) {
    throw new Error('Rejection reason is mandatory when rejecting a Partner.');
  }
  const batch = writeBatch(db);
  const partnerRef = doc(db, 'rental_partners', partner.partnerUid);
  const statsRef = doc(db, 'rental_partner_stats', partner.partnerUid);

  batch.update(partnerRef, {
    verificationStatus: status,
    rejectReason: status === 'rejected' ? rejectReason!.trim() : '',
    updatedAt: serverTimestamp(),
  });

  batch.set(
    statsRef,
    {
      partnerUid: partner.partnerUid,
      internalPartnerCode: partner.internalPartnerCode,
      verified: status === 'verified',
      completedLaunchBookingsCount: Number(partner.completedLaunchBookingsCount || 0),
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `rental_partners/${partner.partnerUid}`);
  }
}

export async function adminSetCustomerKycVerification(
  kyc: CustomerKyc,
  status: 'verified' | 'rejected',
  adminUid: string,
  rejectReason?: string
): Promise<void> {
  if (status === 'rejected' && !rejectReason?.trim()) {
    throw new Error('Rejection reason is mandatory when rejecting Customer KYC.');
  }
  const refDoc = doc(db, 'customer_kyc', kyc.userId);
  try {
    if (status === 'verified') {
      await updateDoc(refDoc, {
        kycStatus: 'verified',
        rejectReason: '',
        verifiedAt: serverTimestamp(),
        verifiedByAdminUid: adminUid,
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(refDoc, {
        kycStatus: 'rejected',
        rejectReason: rejectReason!.trim(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `customer_kyc/${kyc.userId}`);
  }
}

export async function adminSetRentalItemApproval(
  item: RentalItem,
  approved: boolean,
  rejectReason?: string
): Promise<void> {
  if (!approved && !rejectReason?.trim()) {
    throw new Error('Rejection reason is mandatory (e.g. Face, Shop Board, or Phone visible).');
  }
  const refDoc = doc(db, 'rental_items', item.itemId);
  try {
    await updateDoc(refDoc, {
      status: approved ? 'active' : 'inactive',
      mediaComplianceVerified: approved,
      rejectReason: approved ? '' : rejectReason!.trim(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `rental_items/${item.itemId}`);
  }
}

export function calculateOverdueLateFee(order: RentalOrder, nowMs = Date.now()): {
  isOverdue: boolean;
  lateDaysCount: number;
  lateFeeDeducted: number;
} {
  if (!order.returnDeadlineAt) {
    return { isOverdue: false, lateDaysCount: 0, lateFeeDeducted: 0 };
  }
  const deadlineMs = new Date(order.returnDeadlineAt).getTime();
  if (!Number.isFinite(deadlineMs) || nowMs <= deadlineMs) {
    return { isOverdue: false, lateDaysCount: 0, lateFeeDeducted: 0 };
  }
  const lateDaysCount = Math.ceil((nowMs - deadlineMs) / (24 * 3600 * 1000));
  const lateFeeDeducted = Math.min(
    order.depositAmount,
    lateDaysCount * order.lateFeePerDay
  );
  return { isOverdue: true, lateDaysCount, lateFeeDeducted };
}

export async function adminApplyOverdueLateFees(order: RentalOrder): Promise<void> {
  if (order.orderStatus !== 'active_rental_72h' && order.orderStatus !== 'overdue') {
    throw new Error('Order is not in active 72h rental.');
  }
  const { isOverdue, lateDaysCount, lateFeeDeducted } = calculateOverdueLateFee(order);
  if (!isOverdue) {
    throw new Error('72-hour deadline has not passed yet.');
  }

  try {
    await updateDoc(doc(db, 'rental_orders', order.orderId), {
      orderStatus: 'overdue',
      lateDaysCount,
      lateFeeDeducted,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `rental_orders/${order.orderId}`);
  }
}

export async function adminSimulate72hOverdueForTest(
  order: RentalOrder
): Promise<void> {
  if (
    order.orderStatus !== 'active_rental_72h' &&
    order.orderStatus !== 'overdue'
  ) {
    throw new Error('Order must be in active_rental_72h to simulate overdue.');
  }
  const pastHandover = Timestamp.fromDate(new Date(Date.now() - 97 * 3600 * 1000));
  const pastDeadline = Timestamp.fromDate(new Date(Date.now() - 25 * 3600 * 1000));
  try {
    await updateDoc(doc(db, 'rental_orders', order.orderId), {
      handoverTimestamp: pastHandover,
      returnDeadlineAt: pastDeadline,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `rental_orders/${order.orderId}`);
  }
}

export async function adminSimulate6hElapsedForTest(
  order: RentalOrder
): Promise<void> {
  if (
    order.orderStatus !== 'return_submitted_6h_inspect' ||
    order.inspectionStatus !== 'pending_6h'
  ) {
    throw new Error('Order must be in return_submitted_6h_inspect (pending_6h).');
  }
  const pastStart = Timestamp.fromDate(new Date(Date.now() - 7 * 3600 * 1000));
  const pastDeadline = Timestamp.fromDate(new Date(Date.now() - 10 * 60 * 1000));
  try {
    await updateDoc(doc(db, 'rental_orders', order.orderId), {
      inspectionStartedAt: pastStart,
      inspectionDeadlineAt: pastDeadline,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `rental_orders/${order.orderId}`);
  }
}

export async function adminForceSettleAutoApprove6h(
  order: RentalOrder,
  partner: RentalPartner | null,
  adminUid: string
): Promise<void> {
  if (
    order.orderStatus !== 'return_submitted_6h_inspect' ||
    order.inspectionStatus !== 'pending_6h' ||
    !order.inspectionDeadlineAt
  ) {
    throw new Error('6-hour inspection timer is not active on this order.');
  }
  if (Date.now() < new Date(order.inspectionDeadlineAt).getTime()) {
    throw new Error('6-hour inspection deadline has not elapsed yet.');
  }

  const commissionBase =
    order.orderType === 'sale' ? order.salePrice : order.rentAmount;
  const platformCommissionAmount = Math.round(commissionBase * order.commissionRate);
  const lateFee = Math.min(order.depositAmount, order.lateFeeDeducted || 0);
  const customerRefundAmount = Math.max(0, order.depositAmount - lateFee);
  const partnerPayoutAmount = Math.max(
    0,
    commissionBase - platformCommissionAmount + order.deliveryFee + lateFee
  );

  const batch = writeBatch(db);
  const orderRef = doc(db, 'rental_orders', order.orderId);
  batch.update(orderRef, {
    inspectionStatus: 'auto_approved_timeout',
    orderStatus: 'completed_returned',
    escrowStatus: 'settled_returned',
    platformCommissionAmount,
    partnerPayoutAmount,
    customerRefundAmount,
    refundCompletedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  if (partner) {
    const nextLaunchCount = partner.completedLaunchBookingsCount + 1;
    batch.update(doc(db, 'rental_partners', partner.partnerUid), {
      completedLaunchBookingsCount: nextLaunchCount,
      lastSettledOrderId: order.orderId,
      updatedAt: serverTimestamp(),
    });
    const statsSnap = await getDoc(
      doc(db, 'rental_partner_stats', partner.partnerUid)
    ).catch(() => null);
    if (statsSnap?.exists()) {
      batch.update(doc(db, 'rental_partner_stats', partner.partnerUid), {
        completedLaunchBookingsCount: nextLaunchCount,
        updatedAt: serverTimestamp(),
      });
    }
  }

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
    note: `Auto-6h timeout commission (${Math.round(order.commissionRate * 100)}%, 0% on deposit)`,
    actorUid: adminUid,
    actorRole: 'admin',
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
    note: `Partner payout after 6h auto-approval (+ Delivery Rs. ${order.deliveryFee})`,
    actorUid: adminUid,
    actorRole: 'admin',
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
      note: `Auto late fee deducted from deposit (${order.lateDaysCount || 1} day(s))`,
      actorUid: adminUid,
      actorRole: 'admin',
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
    note: '6h Partner no-response -> Auto-Approved customer refund triggered (24-48h)',
    actorUid: adminUid,
    actorRole: 'admin',
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `rental_orders/${order.orderId}`);
  }
}

export async function adminResolveRentalDispute(
  order: RentalOrder,
  partner: RentalPartner | null,
  payload: {
    approvedDamageAmount: number;
    adminResolutionNotes: string;
    repairReceiptFile?: File | null;
    adminUid: string;
    lang: LanguageMode;
  }
): Promise<void> {
  if (!payload.adminResolutionNotes.trim()) {
    throw new Error('Admin final resolution notes are mandatory.');
  }

  let effectiveReceiptUrl = order.damageRepairReceiptUrl;
  if (payload.repairReceiptFile) {
    effectiveReceiptUrl = await uploadRentalPartnerOrderProof(
      order.orderId,
      'damageReceipt',
      payload.repairReceiptFile,
      'image',
      payload.lang
    );
  }

  const cleanDamage = Math.max(0, Math.round(payload.approvedDamageAmount));
  if (cleanDamage > 0) {
    const hasProofMedia = (order.damageProofUrls?.length ?? 0) >= 1;
    if (!hasProofMedia || !effectiveReceiptUrl) {
      throw new Error(
        'Damage deduction CANNOT be approved without both Photo/Video Proof and a Repair Receipt.'
      );
    }
  }

  const lateFee = Math.min(order.depositAmount, order.lateFeeDeducted || 0);
  const maxRemainingDeposit = Math.max(0, order.depositAmount - lateFee);
  const approvedDamage = Math.min(maxRemainingDeposit, cleanDamage);

  const commissionBase =
    order.orderType === 'sale' ? order.salePrice : order.rentAmount;
  const platformCommissionAmount = Math.round(commissionBase * order.commissionRate);
  const customerRefundAmount = Math.max(
    0,
    order.depositAmount - lateFee - approvedDamage
  );
  const partnerPayoutAmount = Math.max(
    0,
    commissionBase -
      platformCommissionAmount +
      order.deliveryFee +
      lateFee +
      approvedDamage
  );

  const batch = writeBatch(db);
  batch.update(doc(db, 'rental_orders', order.orderId), {
    inspectionStatus: 'admin_resolved',
    orderStatus: 'completed_returned',
    escrowStatus: 'settled_returned',
    damageClaimAmount: approvedDamage,
    ...(effectiveReceiptUrl ? { damageRepairReceiptUrl: effectiveReceiptUrl } : {}),
    adminResolutionNotes: payload.adminResolutionNotes.trim(),
    platformCommissionAmount,
    partnerPayoutAmount,
    customerRefundAmount,
    refundCompletedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  if (partner) {
    const nextLaunchCount = partner.completedLaunchBookingsCount + 1;
    batch.update(doc(db, 'rental_partners', partner.partnerUid), {
      completedLaunchBookingsCount: nextLaunchCount,
      lastSettledOrderId: order.orderId,
      updatedAt: serverTimestamp(),
    });
    const statsSnap = await getDoc(
      doc(db, 'rental_partner_stats', partner.partnerUid)
    ).catch(() => null);
    if (statsSnap?.exists()) {
      batch.update(doc(db, 'rental_partner_stats', partner.partnerUid), {
        completedLaunchBookingsCount: nextLaunchCount,
        updatedAt: serverTimestamp(),
      });
    }
  }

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
    note: `Admin dispute resolved commission (${Math.round(order.commissionRate * 100)}%, 0% on deposit)`,
    actorUid: payload.adminUid,
    actorRole: 'admin',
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
    note: `Admin dispute settlement payout (+ Delivery Rs. ${order.deliveryFee}, Approved Damage Rs. ${approvedDamage})`,
    actorUid: payload.adminUid,
    actorRole: 'admin',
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
      actorUid: payload.adminUid,
      actorRole: 'admin',
      createdAt: serverTimestamp(),
    });
  }
  if (approvedDamage > 0) {
    const dmgLedgerId = `led-${order.orderId}-dmg`;
    batch.set(doc(db, 'rental_escrow_ledger', dmgLedgerId), {
      ledgerId: dmgLedgerId,
      orderId: order.orderId,
      referenceCode: order.referenceCode,
      partnerUid: order.partnerUid,
      customerUid: order.customerUid,
      entryType: 'damage_deduction',
      direction: 'debit',
      amountPkr: approvedDamage,
      note: `Admin verified damage deduction against repair receipt: ${payload.adminResolutionNotes.trim().slice(0, 140)}`,
      actorUid: payload.adminUid,
      actorRole: 'admin',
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
    note: `Dispute finalized — Customer deposit refund Rs. ${customerRefundAmount}`,
    actorUid: payload.adminUid,
    actorRole: 'admin',
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `rental_orders/${order.orderId}`);
  }
}

export async function adminConvertOrderToSoldNoReturn(
  order: RentalOrder,
  partner: RentalPartner | null,
  adminUid: string,
  adminNote: string
): Promise<void> {
  if (
    order.orderStatus !== 'active_rental_72h' &&
    order.orderStatus !== 'overdue'
  ) {
    throw new Error('Only active 72h or overdue orders can be converted to sold_no_return.');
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

  const batch = writeBatch(db);
  batch.update(doc(db, 'rental_orders', order.orderId), {
    orderStatus: 'sold_no_return',
    escrowStatus: 'settled_sold',
    platformCommissionAmount,
    partnerPayoutAmount,
    customerRefundAmount: 0,
    adminResolutionNotes:
      adminNote.trim() ||
      'Non-return past 72h deadline converted to sold_no_return by Admin.',
    updatedAt: serverTimestamp(),
  });

  if (partner) {
    const nextLaunchCount = partner.completedLaunchBookingsCount + 1;
    batch.update(doc(db, 'rental_partners', partner.partnerUid), {
      completedLaunchBookingsCount: nextLaunchCount,
      lastSettledOrderId: order.orderId,
      updatedAt: serverTimestamp(),
    });
    const statsSnap = await getDoc(
      doc(db, 'rental_partner_stats', partner.partnerUid)
    ).catch(() => null);
    if (statsSnap?.exists()) {
      batch.update(doc(db, 'rental_partner_stats', partner.partnerUid), {
        completedLaunchBookingsCount: nextLaunchCount,
        updatedAt: serverTimestamp(),
      });
    }
  }

  const itemSnap = await getDoc(doc(db, 'rental_items', order.itemId)).catch(
    () => null
  );
  if (itemSnap?.exists()) {
    batch.update(doc(db, 'rental_items', order.itemId), {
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
    note: `Admin sold_no_return commission (${Math.round(saleRate * 100)}% on Sale Price)`,
    actorUid: adminUid,
    actorRole: 'admin',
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
    note: `sold_no_return payout (Sale Price - ${Math.round(saleRate * 100)}% + Delivery, No Deposit Refund)`,
    actorUid: adminUid,
    actorRole: 'admin',
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `rental_orders/${order.orderId}`);
  }
}

export async function runAutomatedRentalEscrowSweep(
  orders: RentalOrder[],
  partners: RentalPartner[],
  adminUid: string
): Promise<{ updatedOverdueCount: number; autoApproved6hCount: number }> {
  const nowMs = Date.now();
  let updatedOverdueCount = 0;
  let autoApproved6hCount = 0;

  for (const order of orders) {
    if (order.orderStatus === 'active_rental_72h' || order.orderStatus === 'overdue') {
      const { isOverdue, lateDaysCount, lateFeeDeducted } = calculateOverdueLateFee(
        order,
        nowMs
      );
      if (
        isOverdue &&
        (order.orderStatus !== 'overdue' ||
          order.lateDaysCount !== lateDaysCount ||
          order.lateFeeDeducted !== lateFeeDeducted)
      ) {
        await updateDoc(doc(db, 'rental_orders', order.orderId), {
          orderStatus: 'overdue',
          lateDaysCount,
          lateFeeDeducted,
          updatedAt: serverTimestamp(),
        }).catch(() => {});
        updatedOverdueCount += 1;
      }
    }

    if (
      order.orderStatus === 'return_submitted_6h_inspect' &&
      order.inspectionStatus === 'pending_6h' &&
      order.inspectionDeadlineAt &&
      nowMs >= new Date(order.inspectionDeadlineAt).getTime()
    ) {
      const partner = partners.find((p) => p.partnerUid === order.partnerUid) || null;
      await adminForceSettleAutoApprove6h(order, partner, adminUid).catch(() => {});
      autoApproved6hCount += 1;
    }
  }

  return { updatedOverdueCount, autoApproved6hCount };
}

export async function adminUpdateCommissionRatesWithAudit(
  currentConfig: RentalPlatformConfig,
  next: {
    launchRentCommissionRate: number;
    standardRentCommissionRate: number;
    saleCommissionRate: number;
    cancellationFeePkr: number;
    reason: string;
  },
  adminUser: UserProfile
): Promise<void> {
  if (!next.reason.trim() || next.reason.trim().length < 3) {
    throw new Error('Audit reason is mandatory when overriding commission rates.');
  }

  const validateRate = (r: number, label: string) => {
    if (!Number.isFinite(r) || r < 0 || r > 0.6) {
      throw new Error(`${label} must be between 0% and 60%.`);
    }
  };
  validateRate(next.launchRentCommissionRate, 'Launch Rent Commission');
  validateRate(next.standardRentCommissionRate, 'Standard Rent Commission');
  validateRate(next.saleCommissionRate, 'Sale Commission');

  const cleanCancelFee = Math.round(next.cancellationFeePkr);
  if (!Number.isFinite(cleanCancelFee) || cleanCancelFee < 0 || cleanCancelFee > 10000) {
    throw new Error('Cancellation Fee must be between Rs. 0 and Rs. 10,000.');
  }

  const cfgRef = doc(db, 'rental_platform_config', 'default');
  const logId = `aud-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const logRef = doc(db, 'rental_commission_audit_logs', logId);

  const subCaps: RentalSubCategoryItemCaps = currentConfig.subCategoryItemCaps || {
    bridal_dress:
      currentConfig.maxItemsPerSubCategory || RENTAL_INITIAL_INVENTORY_LIMIT,
    groom_dress:
      currentConfig.maxItemsPerSubCategory || RENTAL_INITIAL_INVENTORY_LIMIT,
    bridal_jewellery:
      currentConfig.maxItemsPerSubCategory || RENTAL_INITIAL_INVENTORY_LIMIT,
  };

  const batch = writeBatch(db);
  batch.set(
    cfgRef,
    {
      launchRentCommissionRate: Number(next.launchRentCommissionRate.toFixed(4)),
      standardRentCommissionRate: Number(next.standardRentCommissionRate.toFixed(4)),
      saleCommissionRate: Number(next.saleCommissionRate.toFixed(4)),
      cancellationFeePkr: cleanCancelFee,
      maxItemsPerSubCategory:
        currentConfig.maxItemsPerSubCategory || RENTAL_INITIAL_INVENTORY_LIMIT,
      subCategoryItemCaps: subCaps,
      officialSupportWhatsapp:
        currentConfig.officialSupportWhatsapp || ADMIN_CONTACT_PHONE,
      supportHoursStart: currentConfig.supportHoursStart || '09:00',
      supportHoursEnd: currentConfig.supportHoursEnd || '21:00',
      policyVersion: 2,
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );

  batch.set(logRef, {
    logId,
    adminUid: adminUser.id,
    adminEmail: adminUser.email || 'lahoretask@gmail.com',
    oldLaunchRentCommissionRate:
      currentConfig.launchRentCommissionRate ?? RENTAL_LAUNCH_COMMISSION_RATE,
    newLaunchRentCommissionRate: Number(next.launchRentCommissionRate.toFixed(4)),
    oldStandardRentCommissionRate:
      currentConfig.standardRentCommissionRate ?? RENTAL_STANDARD_COMMISSION_RATE,
    newStandardRentCommissionRate: Number(next.standardRentCommissionRate.toFixed(4)),
    oldSaleCommissionRate:
      currentConfig.saleCommissionRate ?? RENTAL_SALE_COMMISSION_RATE,
    newSaleCommissionRate: Number(next.saleCommissionRate.toFixed(4)),
    oldCancellationFeePkr:
      currentConfig.cancellationFeePkr ?? RENTAL_CANCELLATION_FEE_PKR,
    newCancellationFeePkr: cleanCancelFee,
    reason: next.reason.trim(),
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'rental_platform_config/default');
  }
}

export async function adminUpdateInventoryCaps(
  currentConfig: RentalPlatformConfig,
  caps: RentalSubCategoryItemCaps
): Promise<void> {
  const validateCap = (n: number, label: string) => {
    if (!Number.isFinite(n) || n < 12 || n > 500) {
      throw new Error(`${label} inventory cap must be between 12 and 500 items.`);
    }
  };
  const cleanCaps: RentalSubCategoryItemCaps = {
    bridal_dress: Math.round(caps.bridal_dress),
    groom_dress: Math.round(caps.groom_dress),
    bridal_jewellery: Math.round(caps.bridal_jewellery),
  };
  validateCap(cleanCaps.bridal_dress, 'Bridal Dress');
  validateCap(cleanCaps.groom_dress, 'Groom Dress');
  validateCap(cleanCaps.bridal_jewellery, 'Bridal Jewellery');

  const maxCap = Math.max(
    cleanCaps.bridal_dress,
    cleanCaps.groom_dress,
    cleanCaps.bridal_jewellery
  );

  const cfgRef = doc(db, 'rental_platform_config', 'default');
  const base = { ...DEFAULT_RENTAL_PLATFORM_CONFIG, ...currentConfig };
  try {
    const batch = writeBatch(db);
    batch.set(
      cfgRef,
      {
        launchRentCommissionRate: base.launchRentCommissionRate,
        standardRentCommissionRate: base.standardRentCommissionRate,
        saleCommissionRate: base.saleCommissionRate,
        cancellationFeePkr: base.cancellationFeePkr,
        maxItemsPerSubCategory: maxCap,
        subCategoryItemCaps: cleanCaps,
        officialSupportWhatsapp: base.officialSupportWhatsapp || ADMIN_CONTACT_PHONE,
        supportHoursStart: base.supportHoursStart || '09:00',
        supportHoursEnd: base.supportHoursEnd || '21:00',
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'rental_platform_config/default');
  }
}
