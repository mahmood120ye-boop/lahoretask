export type RentalSubCategory =
  | 'bridal_dress'
  | 'groom_dress'
  | 'bridal_jewellery';

export type RentalItemStatus =
  | 'pending_admin_review'
  | 'active'
  | 'currently_rented'
  | 'sold'
  | 'inactive';

export type RentalFulfillmentMethod =
  | 'partner_delivery'
  | 'customer_self_pickup';

export type RentalOrderType = 'rent' | 'sale';

export type RentalPaymentMethod =
  | 'JazzCash'
  | 'Easypaisa'
  | 'Bank Transfer'
  | 'Debit Card';

export type RentalEscrowStatus =
  | 'awaiting_payment'
  | 'held_in_escrow'
  | 'settling'
  | 'settled_returned'
  | 'settled_sold'
  | 'cancelled_refunded';

export type RentalInspectionStatus =
  | 'not_started'
  | 'pending_6h'
  | 'partner_approved'
  | 'auto_approved_timeout'
  | 'disputed_damage'
  | 'admin_resolved';

export type RentalOrderStatus =
  | 'awaiting_escrow_payment'
  | 'escrow_locked'
  | 'dispatched'
  | 'ready_for_pickup'
  | 'active_rental_72h'
  | 'return_submitted_6h_inspect'
  | 'completed_returned'
  | 'overdue'
  | 'sold_no_return'
  | 'disputed'
  | 'cancelled';

export type RentalVerificationStatus = 'pending' | 'verified' | 'rejected';

export type CustomerKycStatus =
  | 'pending_verification'
  | 'verified'
  | 'rejected';

export interface RentalItemPhotos {
  front: string;
  back: string;
  closeUp: string;
  flareGher: string;
  wearSample: string;
  defectOrTag: string;
}

export interface RentalItem {
  itemId: string;
  partnerUid: string;
  subCategory: RentalSubCategory;
  status: RentalItemStatus;
  displayOrder: number;
  titleEn: string;
  titleUr: string;
  titleRoman: string;
  descriptionEn?: string;
  descriptionUr?: string;
  descriptionRoman?: string;
  rentPrice: number;
  depositAmount: number;
  totalUpfront: number;
  salePrice: number;
  lateFeePerDay: number;
  deliveryFee: number;
  isImitationGoldLook: boolean;
  mandatoryLabel?: string;
  photos: RentalItemPhotos;
  videoUrl: string;
  videoDurationSec: number;
  mediaComplianceVerified: boolean;
  rejectReason?: string;
  size: string;
  color: string;
  deliveryEstimate: string;
  fulfillmentOptions: RentalFulfillmentMethod[];
  createdAt: string;
  updatedAt: string;
}

export interface RentalPartner {
  partnerUid: string;
  internalPartnerCode: string;
  ownerName: string;
  phone?: string;
  cnicNumber: string;
  ntnNumber?: string;
  cnicFrontUrl: string;
  cnicBackUrl: string;
  selfieUrl: string;
  payoutAccount: string;
  maskedCallId?: string;
  completedLaunchBookingsCount: number;
  lastSettledOrderId?: string;
  termsAcceptedAt: string;
  termsVersion: string;
  verificationStatus: RentalVerificationStatus;
  rejectReason?: string;
  adminNotes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface CustomerKyc {
  userId: string;
  fullName: string;
  phone?: string;
  cnicNumber: string;
  cnicFrontUrl: string;
  cnicBackUrl: string;
  liveSelfieUrl: string;
  kycStatus: CustomerKycStatus;
  rejectReason?: string;
  verifiedAt?: string;
  verifiedByAdminUid?: string;
  createdAt: string;
  updatedAt: string;
}

export interface RentalDigitalAgreement {
  orderId: string;
  referenceCode: string;
  generatedAt: string;
  customerUid: string;
  customerName: string;
  customerCnicNumber: string;
  customerLiveSelfieUrl: string;
  itemId: string;
  itemTitle: string;
  itemPhotos: RentalItemPhotos;
  itemVideoUrl: string;
  rentAmount: number;
  depositAmount: number;
  salePrice: number;
  deliveryFee: number;
  totalPaidInApp: number;
  returnHours: number;
  lateFeePerDay: number;
  cancellationFee: number;
  nonReturnBecomesSaleClause: string;
  jewelleryImitationClause?: string;
}

export interface RentalOrder {
  orderId: string;
  referenceCode: string;
  itemId: string;
  subCategory: RentalSubCategory;
  partnerUid: string;
  customerUid: string;
  orderType: RentalOrderType;
  fulfillmentMethod: RentalFulfillmentMethod;
  deliveryAddress?: string;
  paymentMethod: RentalPaymentMethod;
  transactionId?: string;
  rentAmount: number;
  depositAmount: number;
  salePrice: number;
  deliveryFee: number;
  totalPaidInApp: number;
  lateFeePerDay: number;
  escrowStatus: RentalEscrowStatus;
  isLaunchOfferApplied?: boolean;
  launchBookingNumber?: number;
  commissionRate: number;
  platformCommissionAmount?: number;
  jewelleryDisclaimerChecked: boolean;
  jewelleryDisclaimerText?: string;
  digitalAgreement: RentalDigitalAgreement | Record<string, unknown>;
  dispatchPackingVideoUrl?: string;
  pickupConditionVideoUrl?: string;
  pickupCustomerCnicPhotoUrl?: string;
  pickupCustomerLivePhotoUrl?: string;
  returnHandoverVideoUrl?: string;
  handoverTimestamp?: string;
  returnDeadlineAt?: string;
  returnedAt?: string;
  lateDaysCount?: number;
  lateFeeDeducted?: number;
  inspectionStartedAt?: string;
  inspectionDeadlineAt?: string;
  inspectionStatus: RentalInspectionStatus;
  damageClaimAmount?: number;
  damageProofUrls?: string[];
  damageRepairReceiptUrl?: string;
  adminResolutionNotes?: string;
  partnerPayoutAmount?: number;
  customerRefundAmount?: number;
  cancellationFee?: number;
  cancelledAt?: string;
  cancellationRefundAmount?: number;
  refundCompletedAt?: string;
  orderStatus: RentalOrderStatus;
  createdAt: string;
  updatedAt: string;
}

export interface RentalSubCategoryItemCaps {
  bridal_dress: number;
  groom_dress: number;
  bridal_jewellery: number;
}

export interface RentalPlatformConfig {
  launchRentCommissionRate: number;
  standardRentCommissionRate: number;
  saleCommissionRate: number;
  cancellationFeePkr: number;
  maxItemsPerSubCategory: number;
  subCategoryItemCaps?: RentalSubCategoryItemCaps;
  officialSupportWhatsapp: string;
  supportHoursStart: string;
  supportHoursEnd: string;
  policyVersion?: number;
  updatedAt: string;
}

export type RentalEscrowLedgerEntryType =
  | 'escrow_hold'
  | 'platform_commission'
  | 'partner_payout'
  | 'late_fee_deduction'
  | 'damage_deduction'
  | 'customer_deposit_refund'
  | 'cancellation_fee_retained'
  | 'customer_cancellation_refund'
  | 'sale_conversion_payout';

export interface RentalEscrowLedgerEntry {
  ledgerId: string;
  orderId: string;
  referenceCode: string;
  partnerUid: string;
  customerUid: string;
  entryType: RentalEscrowLedgerEntryType;
  direction: 'debit' | 'credit';
  amountPkr: number;
  note: string;
  actorUid: string;
  actorRole: 'customer' | 'partner' | 'admin' | 'system';
  createdAt: string;
}

export interface RentalCommissionAuditLog {
  logId: string;
  adminUid: string;
  adminEmail: string;
  oldLaunchRentCommissionRate: number;
  newLaunchRentCommissionRate: number;
  oldStandardRentCommissionRate: number;
  newStandardRentCommissionRate: number;
  oldSaleCommissionRate: number;
  newSaleCommissionRate: number;
  oldCancellationFeePkr: number;
  newCancellationFeePkr: number;
  reason: string;
  createdAt: string;
}

export interface RentalMaskedCall {
  callId: string;
  orderId?: string;
  itemId: string;
  callerUid: string;
  calleeUid: string;
  callerRole: 'customer' | 'partner';
  maskedBridgeLabel: string;
  status: 'initiated' | 'ringing' | 'connected' | 'ended';
  createdAt: string;
}

export interface RentalPartnerStats {
  partnerUid: string;
  internalPartnerCode: string;
  verified: boolean;
  completedLaunchBookingsCount: number;
  updatedAt: string;
}

export interface RentalSubCategoryPricingSpec {
  subCategory: RentalSubCategory;
  titleEn: string;
  titleUr: string;
  titleRoman: string;
  rentPrice: number;
  depositAmount: number;
  totalUpfront: number;
  salePrice: number;
  lateFeePerDay: number;
  mandatoryLabel?: string;
}

export const RENTAL_DURATION_HOURS = 72;
export const RENTAL_INSPECTION_WINDOW_HOURS = 6;
export const RENTAL_DEPOSIT_REFUND_MIN_HOURS = 24;
export const RENTAL_DEPOSIT_REFUND_MAX_HOURS = 48;
export const RENTAL_CANCELLATION_FEE_PKR = 500;
export const RENTAL_INITIAL_INVENTORY_LIMIT = 15;
export const RENTAL_LAUNCH_BOOKINGS_PER_PARTNER_CAP = 0; // Deprecated: flat 15% rent / 85% partner applies from booking #1
export const RENTAL_LAUNCH_COMMISSION_RATE = 0.15 as const; // Flat 15% Rent Platform Fee
export const RENTAL_STANDARD_COMMISSION_RATE = 0.15 as const; // 15% Rent Platform Fee (85% Partner Payout)
export const RENTAL_SALE_COMMISSION_RATE = 0.1 as const; // 10% Sale Platform Fee (90% Partner Payout)

export const RENTAL_IN_APP_PAYMENT_METHODS: readonly RentalPaymentMethod[] = [
  'JazzCash',
  'Easypaisa',
  'Bank Transfer',
  'Debit Card',
] as const;

export const JEWELLERY_MANDATORY_LABEL =
  '1 Carat Gold Plated Look (Imitation / Gold Plated)';

export const JEWELLERY_MANDATORY_DISCLAIMER_TEXT =
  'Main samajhta/samajhti hoon ke ye 1 Carat Gold Plated Look (Imitation / Gold Plated) hai, asli sona nahi.';

export const RENTAL_SUBCATEGORY_PRICING: Record<
  RentalSubCategory,
  RentalSubCategoryPricingSpec
> = {
  bridal_dress: {
    subCategory: 'bridal_dress',
    titleEn: 'Bridal Dresses - Rent & Sale',
    titleUr: 'دلہن کے ملبوسات - کرایہ اور خریداری',
    titleRoman: 'Bridal Dresses - Rent & Sale',
    rentPrice: 8000,
    depositAmount: 32000,
    totalUpfront: 40000,
    salePrice: 40000,
    lateFeePerDay: 1000,
  },
  groom_dress: {
    subCategory: 'groom_dress',
    titleEn: 'Groom Dresses - Rent & Sale',
    titleUr: 'دولہا کے ملبوسات - کرایہ اور خریداری',
    titleRoman: 'Groom Dresses - Rent & Sale',
    rentPrice: 3000,
    depositAmount: 12000,
    totalUpfront: 15000,
    salePrice: 15000,
    lateFeePerDay: 800,
  },
  bridal_jewellery: {
    subCategory: 'bridal_jewellery',
    titleEn: 'Bridal Jewellery - 1 Carat Gold Plated Look (New Design)',
    titleUr: 'دلہن کی جیولری - 1 قیراط گولڈ پلیٹڈ لک (نیا ڈیزائن)',
    titleRoman: 'Bridal Jewellery - 1 Carat Gold Plated Look (New Design)',
    rentPrice: 3000,
    depositAmount: 12000,
    totalUpfront: 15000,
    salePrice: 15000,
    lateFeePerDay: 500,
    mandatoryLabel: JEWELLERY_MANDATORY_LABEL,
  },
};
