import React, { useMemo } from 'react';
import {
  Award,
  CheckCircle2,
  Clock,
  ShieldCheck,
  Sparkles,
  Wallet,
} from 'lucide-react';
import { formatPKR } from '../../data/services';
import { computeOrderSettlementPreview } from '../../services/rentalPartnerService';
import { LanguageMode } from '../../types';
import {
  RENTAL_LAUNCH_BOOKINGS_PER_PARTNER_CAP,
  RentalOrder,
  RentalPartner,
} from '../../types/rental';

interface PartnerEarningsPanelProps {
  partner: RentalPartner | null;
  orders: RentalOrder[];
  language: LanguageMode;
}

export const PartnerEarningsPanel: React.FC<PartnerEarningsPanelProps> = ({
  partner,
  orders,
  language,
}) => {
  const isUr = language === 'ur';
  const totalOrdersCount = orders.filter((o) => o.orderStatus !== 'cancelled').length;

  const summary = useMemo(() => {
    let settledPayoutTotal = 0;
    let pendingEscrowPayoutTotal = 0;
    let totalCommissionPaid = 0;
    let totalDelivery100Partner = 0;

    orders.forEach((order) => {
      if (order.orderStatus === 'cancelled') return;

      const preview = computeOrderSettlementPreview(order, partner, 0);
      const isSettled =
        order.escrowStatus === 'settled_returned' ||
        order.escrowStatus === 'settled_sold';

      if (isSettled) {
        const net = order.partnerPayoutAmount ?? preview.partnerPayoutAmount;
        const comm =
          order.platformCommissionAmount ?? preview.platformCommissionAmount;
        settledPayoutTotal += net;
        totalCommissionPaid += comm;
        totalDelivery100Partner += order.deliveryFee;
      } else if (
        order.escrowStatus === 'held_in_escrow' ||
        order.escrowStatus === 'settling'
      ) {
        pendingEscrowPayoutTotal += preview.partnerPayoutAmount;
        totalDelivery100Partner += order.deliveryFee;
      }
    });

    return {
      settledPayoutTotal,
      pendingEscrowPayoutTotal,
      totalCommissionPaid,
      totalDelivery100Partner,
    };
  }, [orders, partner]);

  return (
    <div className="space-y-6">
      {/* Flat Wedding Rental Commission Banner */}
      <section className="rounded-2xl bg-[#0B0D13] border border-[#D4AF37]/45 p-5 sm:p-6 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#D4AF37]/20 border border-[#D4AF37]/45 flex items-center justify-center shrink-0">
              <Sparkles className="w-5 h-5 text-[#D4AF37]" />
            </div>
            <div>
              <h2 className="font-display text-lg font-bold text-white">
                {isUr
                  ? 'Wedding Rent & Sale Payout Structure'
                  : 'Wedding Rent & Sale Payout Structure'}
              </h2>
              <p className="text-xs text-slate-300 mt-0.5">
                {isUr
                  ? 'Har Rent order par flat 85% Partner Payout (15% fee), Sale par 90% Partner Payout (10% fee), aur Refundable Deposit par 0% commission.'
                  : 'Flat 85% Partner Payout on Rent (15% fee), 90% Partner Payout on Sale (10% fee), and 0% commission on Refundable Deposit.'}
              </p>
            </div>
          </div>

          <span className="px-3.5 py-1.5 rounded-xl text-xs font-extrabold tabular-nums shrink-0 bg-emerald-500/20 border border-emerald-400/45 text-emerald-300">
            {totalOrdersCount} {isUr ? 'Orders' : 'Orders'} · 85% Rent / 90% Sale
          </span>
        </div>
      </section>

      {/* 4 Financial KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="rounded-2xl bg-[#0B0D13] border border-emerald-500/40 p-4">
          <span className="flex items-center gap-1.5 text-xs font-bold text-emerald-300">
            <CheckCircle2 className="w-4 h-4" />
            <span>{isUr ? 'Settled Kamai' : 'Settled Payouts'}</span>
          </span>
          <span className="mt-1.5 block text-2xl font-extrabold text-emerald-400 tabular-nums">
            {formatPKR(summary.settledPayoutTotal)}
          </span>
        </div>

        <div className="rounded-2xl bg-[#0B0D13] border border-[#D4AF37]/40 p-4">
          <span className="flex items-center gap-1.5 text-xs font-bold text-[#F4E4B0]">
            <Clock className="w-4 h-4" />
            <span>{isUr ? 'Pending Escrow' : 'Pending Escrow Share'}</span>
          </span>
          <span className="mt-1.5 block text-2xl font-extrabold text-[#F4E4B0] tabular-nums">
            {formatPKR(summary.pendingEscrowPayoutTotal)}
          </span>
        </div>

        <div className="rounded-2xl bg-[#0B0D13] border border-white/15 p-4">
          <span className="flex items-center gap-1.5 text-xs font-bold text-slate-300">
            <Wallet className="w-4 h-4 text-[#D4AF37]" />
            <span>
              {isUr ? 'Delivery (100% Partner)' : 'Delivery (100% Partner)'}
            </span>
          </span>
          <span className="mt-1.5 block text-2xl font-extrabold text-white tabular-nums">
            {formatPKR(summary.totalDelivery100Partner)}
          </span>
        </div>

        <div className="rounded-2xl bg-[#0B0D13] border border-white/15 p-4">
          <span className="flex items-center gap-1.5 text-xs font-bold text-slate-300">
            <Award className="w-4 h-4 text-[#D4AF37]" />
            <span>
              {isUr ? 'Platform Commission' : 'Platform Commission'}
            </span>
          </span>
          <span className="mt-1.5 block text-2xl font-extrabold text-white tabular-nums">
            {formatPKR(summary.totalCommissionPaid)}
          </span>
        </div>
      </div>

      {/* Commission Transparency Notice */}
      <div className="rounded-xl bg-[#131620] border border-[#D4AF37]/30 px-4 py-3 flex items-center gap-2.5 text-xs text-slate-200">
        <ShieldCheck className="w-4 h-4 text-[#D4AF37] shrink-0" />
        <span>
          {isUr
            ? 'Usul: Refundable Deposit par 0% Commission (100% customer refund). Delivery Charges 100% Partner ke hain. Wedding Rent: 15% Fee / 85% Payout · Sale: 10% Fee / 90% Payout.'
            : 'Rule: 0% Commission on Refundable Deposit (100% returned to customer). 100% Delivery Fee goes to Partner. Wedding Rent = 15% Fee / 85% Payout · Sale = 10% Fee / 90% Payout.'}
        </span>
      </div>

      {/* Order Ledger */}
      <section className="rounded-2xl bg-[#0B0D13] border border-[#D4AF37]/25 overflow-hidden">
        <div className="px-5 py-4 border-b border-white/10">
          <h3 className="font-display text-base font-bold text-white">
            {isUr
              ? 'Order-by-Order Escrow aur Commission Hisab'
              : 'Order Escrow & Commission Breakdown'}
          </h3>
        </div>

        {orders.length === 0 ? (
          <p className="p-6 text-xs text-slate-400">
            {isUr
              ? 'Abhi tak koi order darj nahi hua.'
              : 'No rental or sale orders recorded yet.'}
          </p>
        ) : (
          <div className="divide-y divide-white/10">
            {orders.map((order) => {
              const preview = computeOrderSettlementPreview(order, partner, 0);
              const isSettled =
                order.escrowStatus === 'settled_returned' ||
                order.escrowStatus === 'settled_sold';
              const netPayout =
                order.partnerPayoutAmount ?? preview.partnerPayoutAmount;
              const commAmount =
                order.platformCommissionAmount ??
                preview.platformCommissionAmount;

              return (
                <div
                  key={order.orderId}
                  className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-extrabold text-[#F4E4B0] tabular-nums">
                        {order.referenceCode}
                      </span>
                      <span className="px-2 py-0.5 rounded bg-white/10 text-white uppercase font-bold">
                        {order.orderType}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded font-bold ${
                          isSettled
                            ? 'bg-emerald-500/20 text-emerald-300'
                            : order.escrowStatus === 'cancelled_refunded'
                            ? 'bg-red-500/20 text-red-300'
                            : 'bg-amber-500/20 text-amber-300'
                        }`}
                      >
                        {order.escrowStatus}
                      </span>
                    </div>
                    <p className="text-slate-400 tabular-nums">
                      Gross:{' '}
                      {formatPKR(
                        order.orderType === 'sale'
                          ? order.salePrice
                          : order.rentAmount
                      )}{' '}
                      · Deposit: {formatPKR(order.depositAmount)} (0% Comm) ·
                      Delivery: {formatPKR(order.deliveryFee)} (100% Partner)
                    </p>
                  </div>

                  <div className="sm:text-right tabular-nums space-y-0.5">
                    <p className="text-sm font-extrabold text-emerald-400">
                      {isUr ? 'Partner Share' : 'Partner Payout'}:{' '}
                      {order.orderStatus === 'cancelled'
                        ? formatPKR(0)
                        : formatPKR(netPayout)}
                    </p>
                    <p className="text-[11px] text-slate-400">
                      {Math.round(order.commissionRate * 100)}% Comm:{' '}
                      {order.orderStatus === 'cancelled'
                        ? formatPKR(0)
                        : formatPKR(commAmount)}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
