// Central commission & payout rules for LahoreTask.
// Refundable deposits ALWAYS have 0% commission and return 100% to the customer.

export const SERVICE_PLATFORM_FEE_RATE = 0.2 as const; // 20% Platform Fee
export const SERVICE_PARTNER_PAYOUT_RATE = 0.8 as const; // 80% Partner Payout

export const WEDDING_RENT_PLATFORM_FEE_RATE = 0.15 as const; // 15% Rent Fee
export const WEDDING_RENT_PARTNER_PAYOUT_RATE = 0.85 as const; // 85% Owner/Partner Payout

export const WEDDING_SALE_PLATFORM_FEE_RATE = 0.1 as const; // 10% Sale Fee
export const WEDDING_SALE_PARTNER_PAYOUT_RATE = 0.9 as const; // 90% Owner/Partner Payout

export const DEPOSIT_COMMISSION_RATE = 0 as const; // 0% Commission — 100% Refundable

export const SERVICE_ESCROW_ADVANCE_RATE = 0.2 as const; // 20% online escrow confirmation for fixed services
export const SERVICE_REMAINING_RATE = 0.8 as const; // 80% balance upon completion / partner payout basis

export interface CommissionSplit {
  grossAmount: number;
  platformFeeRate: number;
  partnerPayoutRate: number;
  platformFeePercent: number;
  partnerPayoutPercent: number;
  platformFee: number;
  partnerPayout: number;
}

/**
 * Handyman, Solar, Mobile Car Wash, and City Courier:
 * Platform Fee: 20% | Partner Payout: 80%
 */
export function computeServiceCommissionSplit(amount: number): CommissionSplit {
  const grossAmount = Math.max(0, Math.round(Number(amount) || 0));
  const platformFee = Math.round(grossAmount * SERVICE_PLATFORM_FEE_RATE);
  const partnerPayout = Math.max(0, grossAmount - platformFee);
  return {
    grossAmount,
    platformFeeRate: SERVICE_PLATFORM_FEE_RATE,
    partnerPayoutRate: SERVICE_PARTNER_PAYOUT_RATE,
    platformFeePercent: 20,
    partnerPayoutPercent: 80,
    platformFee,
    partnerPayout,
  };
}

/**
 * Wedding Dress & Jewellery Rental:
 * - Rent: 15% Platform Fee | 85% Partner Payout
 * - Sale: 10% Platform Fee | 90% Partner Payout
 * - Deposit: 0% Commission (100% refundable to customer)
 */
export function computeWeddingCommissionSplit(
  baseAmount: number,
  orderType: 'rent' | 'sale',
  depositAmount = 0
): CommissionSplit & { depositRefundable: number; depositCommission: 0 } {
  const grossAmount = Math.max(0, Math.round(Number(baseAmount) || 0));
  const feeRate =
    orderType === 'sale'
      ? WEDDING_SALE_PLATFORM_FEE_RATE
      : WEDDING_RENT_PLATFORM_FEE_RATE;
  const payoutRate = 1 - feeRate;
  const platformFee = Math.round(grossAmount * feeRate);
  const partnerPayout = Math.max(0, grossAmount - platformFee);
  return {
    grossAmount,
    platformFeeRate: feeRate,
    partnerPayoutRate: payoutRate,
    platformFeePercent: Math.round(feeRate * 100),
    partnerPayoutPercent: Math.round(payoutRate * 100),
    platformFee,
    partnerPayout,
    depositRefundable: Math.max(0, Math.round(Number(depositAmount) || 0)),
    depositCommission: 0,
  };
}

/**
 * Returns ONLY the first name of a customer/partner to protect privacy.
 * Never exposes full name to bidding or unconfirmed partners.
 */
export function extractFirstNameOnly(fullName?: string, fallback = 'Customer'): string {
  const cleaned = (fullName || '').trim().replace(/\s+/g, ' ');
  if (!cleaned) return fallback;
  const first = cleaned.split(' ')[0];
  return first || fallback;
}
