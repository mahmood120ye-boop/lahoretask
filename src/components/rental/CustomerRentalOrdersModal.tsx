import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  FileCheck2,
  Loader2,
  Lock,
  MessageCircle,
  PhoneCall,
  Upload,
  X,
  XCircle,
} from 'lucide-react';
import { formatPKR } from '../../data/services';
import {
  buildOfficialWhatsappSupportUrl,
  cancelRentalOrderBeforeDelivery,
  initiateMaskedCallBridge,
  submitCustomerReturnHandoverVideo,
  triggerCustomerAutoApproveTimeout,
} from '../../services/rentalService';
import { LanguageMode } from '../../types';
import { RENTAL_CANCELLATION_FEE_PKR, RentalOrder } from '../../types/rental';

interface CustomerRentalOrdersModalProps {
  isOpen: boolean;
  orders: RentalOrder[];
  language: LanguageMode;
  onClose: () => void;
  onViewAgreement: (order: RentalOrder) => void;
}

function formatCountdown(targetIso: string | undefined, nowMs: number): string {
  if (!targetIso) return '--:--:--';
  const diffMs = new Date(targetIso).getTime() - nowMs;
  if (diffMs <= 0) return '00h 00m 00s';
  const totalSec = Math.floor(diffMs / 1000);
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  return `${String(hrs).padStart(2, '0')}h ${String(mins).padStart(2, '0')}m ${String(secs).padStart(2, '0')}s`;
}

export const CustomerRentalOrdersModal: React.FC<
  CustomerRentalOrdersModalProps
> = ({ isOpen, orders, language, onClose, onViewAgreement }) => {
  const isUr = language === 'ur';
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);
  const [confirmCancelId, setConfirmCancelId] = useState<string | null>(null);
  const [actionError, setActionError] = useState('');
  const [bridgeMsg, setBridgeMsg] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!isOpen) return;
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [isOpen]);

  if (!isOpen) return null;

  const handleCancelBeforeDelivery = async (order: RentalOrder) => {
    setActionError('');
    setBusyOrderId(order.orderId);
    try {
      await cancelRentalOrderBeforeDelivery(order);
      setConfirmCancelId(null);
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Unable to cancel order.'
      );
    } finally {
      setBusyOrderId(null);
    }
  };

  const handleReturnVideoChange = async (
    order: RentalOrder,
    file: File | undefined
  ) => {
    if (!file) return;
    setActionError('');
    setBusyOrderId(order.orderId);
    try {
      await submitCustomerReturnHandoverVideo(order, file, language);
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Unable to upload return video.'
      );
    } finally {
      setBusyOrderId(null);
    }
  };

  const handleAutoApprove = async (order: RentalOrder) => {
    setActionError('');
    setBusyOrderId(order.orderId);
    try {
      await triggerCustomerAutoApproveTimeout(order);
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Auto-approval unavailable yet.'
      );
    } finally {
      setBusyOrderId(null);
    }
  };

  const handleMaskedCall = async (order: RentalOrder) => {
    try {
      const session = await initiateMaskedCallBridge({
        orderId: order.orderId,
        itemId: order.itemId,
        callerUid: order.customerUid,
        calleeUid: order.partnerUid,
        callerRole: 'customer',
      });
      setBridgeMsg((prev) => ({
        ...prev,
        [order.orderId]: session.maskedBridgeLabel,
      }));
    } catch {
      setBridgeMsg((prev) => ({
        ...prev,
        [order.orderId]: isUr ? 'WhatsApp Support use karein' : 'Use WhatsApp Support',
      }));
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label={isUr ? 'Mere Rental Orders' : 'My Rental Orders'}
    >
      <div className="w-full max-w-2xl rounded-2xl bg-[#0B0D13] border border-[#D4AF37]/45 text-white shadow-2xl overflow-hidden my-auto">
        <div className="px-5 py-4 border-b border-white/10 bg-[#131620] flex items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-bold text-white">
              {isUr ? 'Mere Shadi Dress & Jewellery Orders' : 'My Rental & Escrow Orders'}
            </h2>
            <p className="text-xs text-slate-400">
              {isUr
                ? '72 ghante timer, Digital Agreement, Return Video aur Cancellation.'
                : '72h timer, Digital Agreement, Return Video & Cancellation.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-xl bg-white/5 hover:bg-white/10 flex items-center justify-center text-slate-300 cursor-pointer"
            aria-label={isUr ? 'Band karein' : 'Close'}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 max-h-[82vh] overflow-y-auto">
          {actionError && (
            <div className="rounded-xl bg-red-950/70 border border-red-500/45 p-3 text-xs text-red-200">
              {actionError}
            </div>
          )}

          {orders.length === 0 ? (
            <div className="rounded-xl bg-[#131620] border border-white/10 p-8 text-center">
              <Clock className="w-8 h-8 text-[#D4AF37] mx-auto mb-2" />
              <p className="font-bold text-white">
                {isUr ? 'Abhi koi rental order nahi' : 'No rental orders yet'}
              </p>
              <p className="text-xs text-slate-400 mt-1">
                {isUr
                  ? 'Bridal, Groom ya Bridal Jewellery folder se koi item book karein.'
                  : 'Browse Bridal, Groom, or Bridal Jewellery items to book via escrow.'}
              </p>
            </div>
          ) : (
            orders.map((order) => {
              const isBeforeDelivery =
                order.orderStatus === 'awaiting_escrow_payment' ||
                order.orderStatus === 'escrow_locked';
              const isActiveRental =
                order.orderStatus === 'active_rental_72h' ||
                order.orderStatus === 'overdue';
              const isInspecting =
                order.orderStatus === 'return_submitted_6h_inspect' &&
                order.inspectionStatus === 'pending_6h';
              const inspectionExpired =
                isInspecting &&
                order.inspectionDeadlineAt &&
                nowMs >= new Date(order.inspectionDeadlineAt).getTime();

              return (
                <article
                  key={order.orderId}
                  className="rounded-xl bg-[#131620] border border-[#D4AF37]/30 p-4 space-y-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="text-xs font-extrabold text-[#F4E4B0] tabular-nums">
                        {order.referenceCode} · {order.orderStatus}
                      </p>
                      <p className="text-xs text-slate-300 mt-0.5">
                        {order.orderType.toUpperCase()} · {order.paymentMethod} · Escrow:{' '}
                        {order.escrowStatus}
                      </p>
                    </div>
                    <span className="text-base font-extrabold text-[#F4E4B0] tabular-nums">
                      {formatPKR(order.totalPaidInApp)}
                    </span>
                  </div>

                  {isActiveRental && order.returnDeadlineAt && (
                    <div className="rounded-lg bg-[#0B0D13] border border-[#D4AF37]/40 px-3 py-2 flex items-center justify-between gap-2 text-xs">
                      <span className="text-slate-300">
                        {isUr ? '72h Wapisi Countdown' : 'Exact 72h Return Timer'}
                      </span>
                      <span className="font-extrabold text-[#F4E4B0] tabular-nums">
                        {formatCountdown(order.returnDeadlineAt, nowMs)}
                      </span>
                    </div>
                  )}

                  {isInspecting && order.inspectionDeadlineAt && (
                    <div className="rounded-lg bg-emerald-950/40 border border-emerald-500/40 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="text-emerald-200">
                        {isUr
                          ? 'Partner 6h Inspection Window'
                          : '6h Partner Inspection Window'}
                        : {formatCountdown(order.inspectionDeadlineAt, nowMs)}
                      </span>
                      {inspectionExpired && (
                        <button
                          type="button"
                          disabled={busyOrderId === order.orderId}
                          onClick={() => handleAutoApprove(order)}
                          className="px-3 py-1.5 rounded-lg bg-emerald-500 text-[#09090B] font-extrabold cursor-pointer"
                        >
                          {isUr
                            ? 'Auto-Approve Refund Hasil Karein'
                            : 'Claim Auto-Approved Deposit Refund'}
                        </button>
                      )}
                    </div>
                  )}

                  {order.orderStatus === 'completed_returned' && (
                    <div className="rounded-lg bg-emerald-950/50 border border-emerald-500/40 px-3 py-2 text-xs text-emerald-300 flex items-center gap-2">
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                      <span>
                        {isUr
                          ? `Wapisi Mukammal · Deposit Refund (24-48h): ${formatPKR(
                              order.customerRefundAmount ?? 0
                            )}`
                          : `Return Complete · Deposit Refund (24-48h): ${formatPKR(
                              order.customerRefundAmount ?? 0
                            )}`}
                      </span>
                    </div>
                  )}

                  {order.orderStatus === 'cancelled' && (
                    <div className="rounded-lg bg-white/5 border border-white/10 px-3 py-2 text-xs text-slate-300 flex items-center gap-2">
                      <XCircle className="w-4 h-4 text-slate-400 shrink-0" />
                      <span>
                        {isUr
                          ? `Order Cancel · Cancellation Fee: ${formatPKR(
                              order.cancellationFee ?? RENTAL_CANCELLATION_FEE_PKR
                            )} · Refund: ${formatPKR(
                              order.cancellationRefundAmount ?? 0
                            )}`
                          : `Cancelled · Cancellation Fee: ${formatPKR(
                              order.cancellationFee ?? RENTAL_CANCELLATION_FEE_PKR
                            )} · Refund: ${formatPKR(
                              order.cancellationRefundAmount ?? 0
                            )}`}
                      </span>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => onViewAgreement(order)}
                      className="px-3 py-2 rounded-lg bg-[#0B0D13] border border-[#D4AF37]/40 text-xs font-bold text-[#F4E4B0] inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <FileCheck2 className="w-3.5 h-3.5" />
                      <span>{isUr ? 'Digital Agreement' : 'Digital Agreement'}</span>
                    </button>

                    {isActiveRental && (
                      <label className="px-3 py-2 rounded-lg bg-[#D4AF37] text-[#09090B] text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer">
                        {busyOrderId === order.orderId ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Upload className="w-3.5 h-3.5" />
                        )}
                        <span>
                          {isUr
                            ? 'Return Handover Video Upload Karein'
                            : 'Upload Return Handover Video'}
                        </span>
                        <input
                          type="file"
                          accept="video/*"
                          className="hidden"
                          onChange={(e) =>
                            void handleReturnVideoChange(
                              order,
                              e.target.files?.[0]
                            )
                          }
                        />
                      </label>
                    )}

                    {isBeforeDelivery ? (
                      confirmCancelId === order.orderId ? (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={busyOrderId === order.orderId}
                            onClick={() => void handleCancelBeforeDelivery(order)}
                            className="px-3 py-2 rounded-lg bg-red-600 text-white text-xs font-bold cursor-pointer"
                          >
                            {isUr
                              ? `Haan Cancel (${formatPKR(RENTAL_CANCELLATION_FEE_PKR)} Fee)`
                              : `Confirm Cancel (-${formatPKR(RENTAL_CANCELLATION_FEE_PKR)} Fee)`}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmCancelId(null)}
                            className="px-2.5 py-2 rounded-lg border border-white/15 text-xs text-slate-300 cursor-pointer"
                          >
                            {isUr ? 'Nahi' : 'Keep'}
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmCancelId(order.orderId)}
                          className="px-3 py-2 rounded-lg border border-red-500/45 text-xs font-bold text-red-300 hover:bg-red-950/40 cursor-pointer"
                        >
                          {isUr
                            ? `Cancel Karein (${formatPKR(RENTAL_CANCELLATION_FEE_PKR)} Fee)`
                            : `Cancel Before Delivery (${formatPKR(RENTAL_CANCELLATION_FEE_PKR)} Fee)`}
                        </button>
                      )
                    ) : (
                      order.orderStatus !== 'cancelled' &&
                      order.orderStatus !== 'completed_returned' && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/5 text-[11px] text-slate-400">
                          <Lock className="w-3 h-3" />
                          <span>
                            {isUr
                              ? 'Delivery ke baad Cancel Lock'
                              : 'Cancellation Locked After Delivery'}
                          </span>
                        </span>
                      )
                    )}

                    <button
                      type="button"
                      onClick={() => void handleMaskedCall(order)}
                      className="px-3 py-2 rounded-lg bg-[#0B0D13] border border-white/15 text-xs font-semibold text-slate-200 inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <PhoneCall className="w-3.5 h-3.5 text-[#D4AF37]" />
                      <span>{isUr ? 'Masked Call' : 'Masked Call'}</span>
                    </button>

                    <a
                      href={buildOfficialWhatsappSupportUrl(
                        `LahoreTask Order ${order.referenceCode} Support`
                      )}
                      target="_blank"
                      rel="noreferrer"
                      className="px-3 py-2 rounded-lg bg-emerald-600/20 border border-emerald-500/40 text-xs font-semibold text-emerald-300 inline-flex items-center gap-1.5"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      <span>{isUr ? 'WhatsApp (9 AM-9 PM)' : 'WhatsApp Support'}</span>
                    </a>
                  </div>

                  {bridgeMsg[order.orderId] && (
                    <p className="text-[11px] text-emerald-300">
                      {bridgeMsg[order.orderId]}
                    </p>
                  )}
                </article>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
