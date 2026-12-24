import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Clock,
  FileText,
  Film,
  Loader2,
  MessageCircle,
  PackageCheck,
  Phone,
  ShieldAlert,
  Truck,
  Upload,
} from 'lucide-react';
import { formatPKR } from '../../data/services';
import {
  computeOrderSettlementPreview,
  markOrderReadyForSelfPickup,
  markPartnerDeliveryDelivered72h,
  partnerApproveReturnNoDamage,
  partnerConvertOverdueToSoldNoReturn,
  partnerReportReturnDamageDispute,
  submitSelfPickupHandoverProofs,
  uploadDispatchPackingAndMarkDispatched,
} from '../../services/rentalPartnerService';
import {
  buildOfficialWhatsappSupportUrl,
  initiateMaskedCallBridge,
} from '../../services/rentalService';
import { LanguageMode } from '../../types';
import { RentalItem, RentalOrder, RentalPartner } from '../../types/rental';

interface PartnerOrdersInspectionPanelProps {
  partner: RentalPartner | null;
  orders: RentalOrder[];
  items: RentalItem[];
  language: LanguageMode;
  onViewAgreement: (order: RentalOrder) => void;
}

function formatCountdown(deadlineIso: string | undefined, nowMs: number): string {
  if (!deadlineIso) return '--';
  const diff = new Date(deadlineIso).getTime() - nowMs;
  if (diff <= 0) return '00h 00m 00s';
  const h = Math.floor(diff / 3600000);
  const m = Math.floor((diff % 3600000) / 60000);
  const s = Math.floor((diff % 60000) / 1000);
  return `${String(h).padStart(2, '0')}h ${String(m).padStart(2, '0')}m ${String(
    s
  ).padStart(2, '0')}s`;
}

export const PartnerOrdersInspectionPanel: React.FC<
  PartnerOrdersInspectionPanelProps
> = ({ partner, orders, items, language, onViewAgreement }) => {
  const isUr = language === 'ur';
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [filterTab, setFilterTab] = useState<'active' | 'inspection' | 'history'>(
    'active'
  );
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState('');
  const [infoMsg, setInfoMsg] = useState('');

  // Per-order media drafts
  const [dispatchVideos, setDispatchVideos] = useState<Record<string, File | null>>(
    {}
  );
  const [pickupProofs, setPickupProofs] = useState<
    Record<
      string,
      {
        conditionVideo: File | null;
        customerCnicPhoto: File | null;
        customerLivePhoto: File | null;
      }
    >
  >({});

  // Per-order damage dispute form
  const [openDisputeOrderId, setOpenDisputeOrderId] = useState<string | null>(
    null
  );
  const [damageClaimByOrder, setDamageClaimByOrder] = useState<
    Record<string, string>
  >({});
  const [damageFilesByOrder, setDamageFilesByOrder] = useState<
    Record<string, File[]>
  >({});
  const [receiptFileByOrder, setReceiptFileByOrder] = useState<
    Record<string, File | null>
  >({});

  useEffect(() => {
    const t = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, []);

  const itemById = useMemo(() => {
    const map = new Map<string, RentalItem>();
    items.forEach((it) => map.set(it.itemId, it));
    return map;
  }, [items]);

  const inspectionOrders = useMemo(
    () =>
      orders.filter(
        (o) =>
          o.orderStatus === 'return_submitted_6h_inspect' ||
          o.orderStatus === 'disputed'
      ),
    [orders]
  );

  const activeOrders = useMemo(
    () =>
      orders.filter((o) =>
        [
          'awaiting_escrow_payment',
          'escrow_locked',
          'dispatched',
          'ready_for_pickup',
          'active_rental_72h',
          'overdue',
        ].includes(o.orderStatus)
      ),
    [orders]
  );

  const historyOrders = useMemo(
    () =>
      orders.filter((o) =>
        ['completed_returned', 'sold_no_return', 'cancelled'].includes(
          o.orderStatus
        )
      ),
    [orders]
  );

  const displayedOrders =
    filterTab === 'inspection'
      ? inspectionOrders
      : filterTab === 'history'
      ? historyOrders
      : activeOrders;

  const handleDispatchUpload = async (order: RentalOrder) => {
    const file = dispatchVideos[order.orderId];
    if (!file) {
      setErrorMsg(
        isUr
          ? 'Dispatch karne se pehle packing video (halat + seal + waybill) upload karein.'
          : 'Please select Dispatch Packing Video (Item Condition + Seal + Waybill) first.'
      );
      return;
    }
    setErrorMsg('');
    setInfoMsg('');
    setBusyOrderId(order.orderId);
    try {
      await uploadDispatchPackingAndMarkDispatched(order, file, language);
      setDispatchVideos((prev) => ({ ...prev, [order.orderId]: null }));
      setInfoMsg(
        isUr
          ? 'Dispatch packing video upload ho gayi aur order Dispatched mark ho gaya.'
          : 'Dispatch packing video uploaded and order marked Dispatched.'
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Unable to mark order dispatched.'
      );
    } finally {
      setBusyOrderId(null);
    }
  };

  const handleMarkDelivered = async (order: RentalOrder) => {
    setErrorMsg('');
    setInfoMsg('');
    setBusyOrderId(order.orderId);
    try {
      await markPartnerDeliveryDelivered72h(order);
      setInfoMsg(
        isUr
          ? 'Delivery darj ho gayi — 72 ghante kiraya timer shuru ho gaya!'
          : 'Marked delivered — 72-hour rental timer has started!'
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Unable to mark delivered.'
      );
    } finally {
      setBusyOrderId(null);
    }
  };

  const handleReadyPickup = async (order: RentalOrder) => {
    setErrorMsg('');
    setInfoMsg('');
    setBusyOrderId(order.orderId);
    try {
      await markOrderReadyForSelfPickup(order);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Unable to mark ready for pickup.'
      );
    } finally {
      setBusyOrderId(null);
    }
  };

  const handleSelfPickupHandover = async (order: RentalOrder) => {
    const proofs = pickupProofs[order.orderId];
    if (
      !proofs?.conditionVideo ||
      !proofs?.customerCnicPhoto ||
      !proofs?.customerLivePhoto
    ) {
      setErrorMsg(
        isUr
          ? 'Self-Pickup ke liye teeno saboot lazmi hain: Item Condition Video + Customer CNIC Photo + Customer Live Photo.'
          : 'All 3 proofs are mandatory before handover: Item Condition Video + Customer CNIC Photo + Live Photo.'
      );
      return;
    }
    setErrorMsg('');
    setInfoMsg('');
    setBusyOrderId(order.orderId);
    try {
      await submitSelfPickupHandoverProofs(
        order,
        {
          conditionVideo: proofs.conditionVideo,
          customerCnicPhoto: proofs.customerCnicPhoto,
          customerLivePhoto: proofs.customerLivePhoto,
        },
        language
      );
      setInfoMsg(
        isUr
          ? 'Self-Pickup handover mukammal — 72 ghante kiraya timer shuru ho gaya!'
          : 'Self-Pickup verified & handed over — 72-hour rental timer started!'
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Unable to complete self-pickup handover.'
      );
    } finally {
      setBusyOrderId(null);
    }
  };

  const handleApproveNoDamage = async (order: RentalOrder) => {
    if (!partner) return;
    setErrorMsg('');
    setInfoMsg('');
    setBusyOrderId(order.orderId);
    try {
      await partnerApproveReturnNoDamage(order, partner);
      setInfoMsg(
        isUr
          ? 'Return approve ho gaya! Escrow settle aur Launch counter update ho gaya.'
          : 'Return approved! Escrow settled and per-partner launch counter updated.'
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Unable to approve return.'
      );
    } finally {
      setBusyOrderId(null);
    }
  };

  const handleSubmitDamageDispute = async (order: RentalOrder) => {
    const claimAmount = Number(damageClaimByOrder[order.orderId] || 0);
    const proofFiles = damageFilesByOrder[order.orderId] || [];
    const repairReceiptFile = receiptFileByOrder[order.orderId] || null;
    setErrorMsg('');
    setInfoMsg('');
    setBusyOrderId(order.orderId);
    try {
      await partnerReportReturnDamageDispute(
        order,
        {
          claimAmount,
          proofFiles,
          repairReceiptFile,
        },
        language
      );
      setOpenDisputeOrderId(null);
      setInfoMsg(
        isUr
          ? 'Nuqsan ki shikayat aur saboot Admin review ke liye bhej diye gaye.'
          : 'Damage dispute & proof submitted for Admin escrow mediation.'
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Unable to submit damage report.'
      );
    } finally {
      setBusyOrderId(null);
    }
  };

  const handleConvertSoldNoReturn = async (order: RentalOrder) => {
    if (!partner) return;
    setErrorMsg('');
    setInfoMsg('');
    setBusyOrderId(order.orderId);
    try {
      await partnerConvertOverdueToSoldNoReturn(order, partner);
      setInfoMsg(
        isUr
          ? 'Order sold_no_return (10% Sale Fee · 90% Payout) mein tabdeel ho gaya.'
          : 'Overdue order converted to sold_no_return (10% Sale Fee · 90% Payout).'
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Unable to convert overdue order to sale.'
      );
    } finally {
      setBusyOrderId(null);
    }
  };

  const handleMaskedCall = async (order: RentalOrder) => {
    if (!partner) return;
    try {
      const bridge = await initiateMaskedCallBridge({
        orderId: order.orderId,
        itemId: order.itemId,
        callerUid: partner.partnerUid,
        calleeUid: order.customerUid,
        callerRole: 'partner',
      });
      setInfoMsg(
        isUr
          ? `Masked Call Bridge Tayar: ${bridge.maskedBridgeLabel} (No personal numbers exposed)`
          : `Masked Call Bridge Active: ${bridge.maskedBridgeLabel} (Numbers masked)`
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Unable to initiate masked call.'
      );
    }
  };

  return (
    <div className="space-y-5">
      {/* Sub-tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-[#131620] border border-[#D4AF37]/25">
          {[
            {
              id: 'active' as const,
              label: isUr
                ? `Orders / Dispatch (${activeOrders.length})`
                : `Orders & Dispatch (${activeOrders.length})`,
            },
            {
              id: 'inspection' as const,
              label: isUr
                ? `6h Inspection (${inspectionOrders.length})`
                : `6h Inspection (${inspectionOrders.length})`,
            },
            {
              id: 'history' as const,
              label: isUr
                ? `Mukammal (${historyOrders.length})`
                : `Completed (${historyOrders.length})`,
            },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilterTab(tab.id)}
              className={`min-h-[40px] px-3.5 py-1.5 rounded-lg text-xs font-extrabold cursor-pointer transition-colors tabular-nums ${
                filterTab === tab.id
                  ? 'bg-[#D4AF37] text-[#09090B]'
                  : 'text-slate-300 hover:text-[#F4E4B0]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <a
          href={buildOfficialWhatsappSupportUrl(
            'Assalam-o-Alaikum LahoreTask Support, Partner Rental Order madad chahiye.'
          )}
          target="_blank"
          rel="noreferrer"
          className="min-h-[40px] px-3.5 py-2 rounded-xl bg-emerald-600/20 border border-emerald-500/45 text-xs font-bold text-emerald-300 inline-flex items-center gap-1.5"
        >
          <MessageCircle className="w-4 h-4" />
          <span>{isUr ? 'Official WhatsApp Madad' : 'Official WhatsApp Support'}</span>
        </a>
      </div>

      {errorMsg && (
        <div className="p-3.5 rounded-xl bg-red-950/60 border border-red-500/45 text-xs font-semibold text-red-200">
          {errorMsg}
        </div>
      )}
      {infoMsg && (
        <div className="p-3.5 rounded-xl bg-emerald-950/60 border border-emerald-500/45 text-xs font-semibold text-emerald-200">
          {infoMsg}
        </div>
      )}

      {displayedOrders.length === 0 ? (
        <div className="rounded-2xl bg-[#0B0D13] border border-[#D4AF37]/25 p-8 text-center space-y-2">
          <PackageCheck className="w-8 h-8 text-[#D4AF37] mx-auto" />
          <p className="font-display text-lg font-bold text-white">
            {filterTab === 'inspection'
              ? isUr
                ? 'Abhi koi 6h Inspection pending nahi hai'
                : 'No 6-hour return inspections pending'
              : filterTab === 'history'
              ? isUr
                ? 'Abhi koi mukammal order nahi hai'
                : 'No settled rental or sale history yet'
              : isUr
              ? 'Abhi koi faal order nahi hai'
              : 'No active orders right now'}
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {displayedOrders.map((order) => {
            const matchedItem = itemById.get(order.itemId);
            const isBusy = busyOrderId === order.orderId;
            const is72hOverdue =
              (order.orderStatus === 'active_rental_72h' ||
                order.orderStatus === 'overdue') &&
              Boolean(order.returnDeadlineAt) &&
              nowMs > new Date(order.returnDeadlineAt!).getTime();

            const damageClaimValue = Number(damageClaimByOrder[order.orderId] || 0);
            const preview = computeOrderSettlementPreview(
              order,
              partner,
              openDisputeOrderId === order.orderId ? damageClaimValue : 0
            );
            const currentPickupDraft = pickupProofs[order.orderId] || {
              conditionVideo: null,
              customerCnicPhoto: null,
              customerLivePhoto: null,
            };

            return (
              <article
                key={order.orderId}
                className="rounded-2xl bg-[#0B0D13] border border-[#D4AF37]/30 p-5 space-y-4"
              >
                {/* Top Order Header */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-white/10">
                  <div>
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-extrabold text-[#F4E4B0] tabular-nums">
                        {order.referenceCode}
                      </span>
                      <span className="px-2 py-0.5 rounded-md bg-white/10 text-white font-bold uppercase">
                        {order.orderType}
                      </span>
                      <span className="px-2 py-0.5 rounded-md bg-[#D4AF37]/20 text-[#F4E4B0] font-bold">
                        {order.orderStatus}
                      </span>
                      <span className="px-2 py-0.5 rounded-md bg-emerald-500/15 text-emerald-300 font-bold tabular-nums">
                        {Math.round(order.commissionRate * 100)}% Comm
                        {order.isLaunchOfferApplied ? ' (Launch)' : ''}
                      </span>
                    </div>
                    <h3 className="text-base font-bold text-white mt-1">
                      {matchedItem
                        ? isUr
                          ? matchedItem.titleRoman
                          : matchedItem.titleEn
                        : order.subCategory.replace('_', ' ')}
                    </h3>
                    <p className="text-xs text-slate-400">
                      {order.fulfillmentMethod === 'partner_delivery'
                        ? isUr
                          ? `Partner Delivery: ${order.deliveryAddress || 'Lahore'}`
                          : `Partner Delivery: ${order.deliveryAddress || 'Lahore'}`
                        : isUr
                        ? 'Customer Self-Pickup (CNIC + Live Photo + Video)'
                        : 'Customer Self-Pickup (CNIC + Live Photo + Video)'}
                    </p>
                  </div>

                  <div className="text-left sm:text-right text-xs space-y-1 tabular-nums">
                    <p className="text-sm font-extrabold text-[#F4E4B0]">
                      {isUr ? 'Kul Escrow' : 'Total Escrow'}:{' '}
                      {formatPKR(order.totalPaidInApp)}
                    </p>
                    <p className="text-slate-400">
                      Rent {formatPKR(order.rentAmount)} + Deposit{' '}
                      {formatPKR(order.depositAmount)} + Delivery{' '}
                      {formatPKR(order.deliveryFee)}
                    </p>
                    <div className="flex flex-wrap sm:justify-end gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => void handleMaskedCall(order)}
                        className="px-2.5 py-1.5 rounded-lg bg-[#131620] border border-[#D4AF37]/35 text-[11px] font-bold text-[#F4E4B0] inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Phone className="w-3 h-3" />
                        <span>{isUr ? 'Masked Call' : 'Masked Call'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onViewAgreement(order)}
                        className="px-2.5 py-1.5 rounded-lg bg-[#131620] border border-white/15 text-[11px] font-bold text-white inline-flex items-center gap-1 cursor-pointer"
                      >
                        <FileText className="w-3 h-3 text-[#D4AF37]" />
                        <span>{isUr ? 'Agreement' : 'Agreement'}</span>
                      </button>
                    </div>
                  </div>
                </div>

                {/* #5 Partner Delivery Workflow */}
                {order.fulfillmentMethod === 'partner_delivery' &&
                  order.orderStatus === 'escrow_locked' && (
                    <div className="rounded-xl bg-[#131620] border border-[#D4AF37]/35 p-4 space-y-3">
                      <div className="flex items-center gap-2 text-xs font-extrabold text-[#F4E4B0]">
                        <Truck className="w-4 h-4 text-[#D4AF37]" />
                        <span>
                          {isUr
                            ? 'Qadam 1: Dispatch Packing Video (Item Halat + Seal + Waybill) Lazmi Upload Karein'
                            : 'Step 1: Upload Dispatch Packing Video (Condition + Seal + Waybill) to Mark Dispatched'}
                        </span>
                      </div>
                      <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                        <label className="flex-1 min-h-[42px] px-3 py-2 rounded-xl border border-dashed border-white/25 bg-[#0B0D13] text-xs text-slate-200 flex items-center justify-between gap-2 cursor-pointer">
                          <span className="inline-flex items-center gap-2 truncate">
                            <Film className="w-4 h-4 text-[#D4AF37] shrink-0" />
                            <span className="truncate">
                              {dispatchVideos[order.orderId]?.name ||
                                (isUr
                                  ? 'Packing Video chunein (<= 40MB)'
                                  : 'Select Dispatch Packing Video (<= 40MB)')}
                            </span>
                          </span>
                          <input
                            type="file"
                            accept="video/*"
                            onChange={(e) =>
                              setDispatchVideos((prev) => ({
                                ...prev,
                                [order.orderId]: e.target.files?.[0] || null,
                              }))
                            }
                            className="hidden"
                          />
                        </label>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleDispatchUpload(order)}
                          className="min-h-[42px] px-4 py-2 rounded-xl bg-[#D4AF37] hover:bg-[#E5C76B] text-[#09090B] text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
                        >
                          {isBusy && <Loader2 className="w-4 h-4 animate-spin" />}
                          <span>
                            {isUr
                              ? 'Upload aur Dispatched Karein'
                              : 'Upload & Mark Dispatched'}
                          </span>
                        </button>
                      </div>
                    </div>
                  )}

                {order.fulfillmentMethod === 'partner_delivery' &&
                  order.orderStatus === 'dispatched' && (
                    <div className="rounded-xl bg-[#131620] border border-emerald-500/35 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="text-xs text-slate-200 space-y-1">
                        <p className="font-bold text-emerald-300">
                          {isUr
                            ? 'Packing Video Upload Ho Chuki · Raste Mein Hai'
                            : 'Dispatch Packing Video Verified · In Transit'}
                        </p>
                        {order.dispatchPackingVideoUrl && (
                          <a
                            href={order.dispatchPackingVideoUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="text-[#F4E4B0] underline"
                          >
                            {isUr ? 'Packing Video Dekhein' : 'View Dispatch Video'}
                          </a>
                        )}
                      </div>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleMarkDelivered(order)}
                        className="min-h-[42px] px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-[#09090B] text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
                      >
                        {isBusy && <Loader2 className="w-4 h-4 animate-spin" />}
                        <span>
                          {isUr
                            ? 'Delivered Mark Karein (72h Timer Shuru)'
                            : 'Mark Delivered & Start 72h Timer'}
                        </span>
                      </button>
                    </div>
                  )}

                {/* #6 Customer Self-Pickup Handover Verification */}
                {order.fulfillmentMethod === 'customer_self_pickup' &&
                  (order.orderStatus === 'escrow_locked' ||
                    order.orderStatus === 'ready_for_pickup') && (
                    <div className="rounded-xl bg-[#131620] border border-[#D4AF37]/35 p-4 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-xs font-extrabold text-[#F4E4B0]">
                          {isUr
                            ? 'Self-Pickup Handover: Condition Video + Customer CNIC + Live Photo Lazmi'
                            : 'Self-Pickup Handover: Condition Video + Customer CNIC + Live Photo Mandatory'}
                        </p>
                        {order.orderStatus === 'escrow_locked' && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleReadyPickup(order)}
                            className="px-3 py-1.5 rounded-lg border border-[#D4AF37]/40 text-[11px] font-bold text-[#F4E4B0] cursor-pointer"
                          >
                            {isUr ? 'Ready for Pickup Mark Karein' : 'Mark Ready for Pickup'}
                          </button>
                        )}
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <label className="rounded-xl border border-dashed border-white/25 bg-[#0B0D13] p-3 text-center cursor-pointer space-y-1">
                          <Film className="w-4 h-4 text-[#D4AF37] mx-auto" />
                          <span className="block text-[11px] font-bold text-white">
                            {isUr ? '1. Item Condition Video *' : '1. Condition Video *'}
                          </span>
                          <span className="block text-[10px] text-slate-400 truncate">
                            {currentPickupDraft.conditionVideo?.name || 'Select video'}
                          </span>
                          <input
                            type="file"
                            accept="video/*"
                            onChange={(e) =>
                              setPickupProofs((prev) => ({
                                ...prev,
                                [order.orderId]: {
                                  ...currentPickupDraft,
                                  conditionVideo: e.target.files?.[0] || null,
                                },
                              }))
                            }
                            className="hidden"
                          />
                        </label>

                        <label className="rounded-xl border border-dashed border-white/25 bg-[#0B0D13] p-3 text-center cursor-pointer space-y-1">
                          <Upload className="w-4 h-4 text-[#D4AF37] mx-auto" />
                          <span className="block text-[11px] font-bold text-white">
                            {isUr ? '2. Customer CNIC Photo *' : '2. Customer CNIC Photo *'}
                          </span>
                          <span className="block text-[10px] text-slate-400 truncate">
                            {currentPickupDraft.customerCnicPhoto?.name || 'Select photo'}
                          </span>
                          <input
                            type="file"
                            accept="image/*"
                            onChange={(e) =>
                              setPickupProofs((prev) => ({
                                ...prev,
                                [order.orderId]: {
                                  ...currentPickupDraft,
                                  customerCnicPhoto: e.target.files?.[0] || null,
                                },
                              }))
                            }
                            className="hidden"
                          />
                        </label>

                        <label className="rounded-xl border border-dashed border-white/25 bg-[#0B0D13] p-3 text-center cursor-pointer space-y-1">
                          <Camera className="w-4 h-4 text-[#D4AF37] mx-auto" />
                          <span className="block text-[11px] font-bold text-white">
                            {isUr ? '3. Customer Live Photo *' : '3. Customer Live Photo *'}
                          </span>
                          <span className="block text-[10px] text-slate-400 truncate">
                            {currentPickupDraft.customerLivePhoto?.name || 'Capture photo'}
                          </span>
                          <input
                            type="file"
                            accept="image/*"
                            capture="environment"
                            onChange={(e) =>
                              setPickupProofs((prev) => ({
                                ...prev,
                                [order.orderId]: {
                                  ...currentPickupDraft,
                                  customerLivePhoto: e.target.files?.[0] || null,
                                },
                              }))
                            }
                            className="hidden"
                          />
                        </label>
                      </div>

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleSelfPickupHandover(order)}
                        className="w-full min-h-[42px] px-4 py-2 rounded-xl bg-[#D4AF37] hover:bg-[#E5C76B] text-[#09090B] text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
                      >
                        {isBusy && <Loader2 className="w-4 h-4 animate-spin" />}
                        <span>
                          {isUr
                            ? 'Handover Mukammal Karein (72h Timer Shuru)'
                            : 'Complete Self-Pickup Handover & Start 72h Timer'}
                        </span>
                      </button>
                    </div>
                  )}

                {/* Active 72-Hour Timer & Overdue Sale Conversion */}
                {(order.orderStatus === 'active_rental_72h' ||
                  order.orderStatus === 'overdue') && (
                  <div className="rounded-xl bg-[#131620] border border-white/15 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 text-xs">
                      <Clock
                        className={`w-5 h-5 ${
                          is72hOverdue ? 'text-red-400' : 'text-[#D4AF37]'
                        }`}
                      />
                      <div>
                        <p className="font-bold text-white tabular-nums">
                          {is72hOverdue
                            ? isUr
                              ? '72 Ghante Muddat Khatam — Overdue!'
                              : '72-Hour Return Deadline Passed — Overdue!'
                            : isUr
                            ? `Baqi 72h Waqt: ${formatCountdown(order.returnDeadlineAt, nowMs)}`
                            : `72h Remaining: ${formatCountdown(order.returnDeadlineAt, nowMs)}`}
                        </p>
                        <p className="text-[11px] text-slate-400">
                          {isUr
                            ? 'Wapisi video milne par 6h Inspection Window khud shuru hogi.'
                            : '6h Inspection starts automatically once Customer uploads return video.'}
                        </p>
                      </div>
                    </div>

                    {is72hOverdue && order.orderType === 'rent' && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleConvertSoldNoReturn(order)}
                        className="min-h-[40px] px-3.5 py-2 rounded-xl bg-red-600/20 border border-red-500/45 text-xs font-extrabold text-red-200 cursor-pointer"
                      >
                        {isUr
                          ? 'Convert to sold_no_return (10% Sale Fee)'
                          : 'Convert to sold_no_return (10% Sale Fee)'}
                      </button>
                    )}
                  </div>
                )}

                {/* #7 6-Hour Inspection Screen */}
                {order.orderStatus === 'return_submitted_6h_inspect' &&
                  order.inspectionStatus === 'pending_6h' && (
                    <div className="rounded-xl bg-[#131620] border-2 border-[#D4AF37]/60 p-4 space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <Clock className="w-5 h-5 text-[#D4AF37]" />
                          <div>
                            <p className="text-xs font-extrabold uppercase tracking-wider text-[#F4E4B0]">
                              {isUr
                                ? '6-Ghante Inspection Window Jaari'
                                : '6-Hour Return Inspection Window Active'}
                            </p>
                            <p className="text-sm font-extrabold text-white tabular-nums">
                              {isUr ? 'Baqi Waqt' : 'Time Left'}:{' '}
                              {formatCountdown(order.inspectionDeadlineAt, nowMs)}
                            </p>
                          </div>
                        </div>
                        <span className="text-[11px] text-amber-300">
                          {isUr
                            ? '6h mein jawab na dene par refund khud approve ho jayega'
                            : 'Auto-approves refund if 6h elapses without response'}
                        </span>
                      </div>

                      {/* Side-by-Side Before & After Media Compare */}
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                        <div className="rounded-xl bg-[#0B0D13] border border-white/10 p-3 space-y-2">
                          <p className="font-bold text-[#F4E4B0]">
                            {isUr
                              ? 'Bhejne Se Pehle Ka Saboot (Original)'
                              : 'Before Dispatch / Pickup Proof'}
                          </p>
                          {(order.dispatchPackingVideoUrl ||
                            order.pickupConditionVideoUrl) && (
                            <video
                              src={
                                order.dispatchPackingVideoUrl ||
                                order.pickupConditionVideoUrl
                              }
                              controls
                              className="w-full max-h-44 rounded-lg bg-black"
                            />
                          )}
                          {matchedItem && (
                            <div className="flex gap-1.5 overflow-x-auto pt-1">
                              {Object.values(matchedItem.photos).map((u, idx) => (
                                <img
                                  key={idx}
                                  src={u}
                                  alt={`Original ${idx + 1}`}
                                  className="w-12 h-12 rounded-md object-cover border border-white/15 shrink-0"
                                />
                              ))}
                            </div>
                          )}
                        </div>

                        <div className="rounded-xl bg-[#0B0D13] border border-white/10 p-3 space-y-2">
                          <p className="font-bold text-emerald-300">
                            {isUr
                              ? 'Customer Wapisi Video (Return)'
                              : 'Customer Return Handover Video'}
                          </p>
                          {order.returnHandoverVideoUrl ? (
                            <video
                              src={order.returnHandoverVideoUrl}
                              controls
                              className="w-full max-h-44 rounded-lg bg-black"
                            />
                          ) : (
                            <p className="text-slate-400">No video found</p>
                          )}
                        </div>
                      </div>

                      {/* Auto-Deduction Preview */}
                      <div className="rounded-xl bg-[#0B0D13] border border-[#D4AF37]/30 p-3.5 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs tabular-nums">
                        <div>
                          <span className="block text-slate-400">
                            {isUr ? 'Late Days & Fee' : 'Late Fee Deducted'}
                          </span>
                          <span className="font-bold text-white">
                            {order.lateDaysCount || 0}d ·{' '}
                            {formatPKR(preview.lateFeeDeducted)}
                          </span>
                        </div>
                        <div>
                          <span className="block text-slate-400">
                            {isUr ? 'Nuqsan Katoti' : 'Damage Deduction'}
                          </span>
                          <span className="font-bold text-amber-300">
                            {formatPKR(preview.damageDeducted)}
                          </span>
                        </div>
                        <div>
                          <span className="block text-slate-400">
                            {isUr ? 'Customer Deposit Wapisi' : 'Customer Deposit Refund'}
                          </span>
                          <span className="font-bold text-emerald-400">
                            {formatPKR(preview.customerRefundAmount)}
                          </span>
                        </div>
                        <div>
                          <span className="block text-slate-400">
                            {isUr ? 'Partner Net Payout' : 'Partner Net Payout'}
                          </span>
                          <span className="font-extrabold text-[#F4E4B0]">
                            {formatPKR(preview.partnerPayoutAmount)}
                          </span>
                        </div>
                      </div>

                      {/* Inspection Decision Actions */}
                      <div className="flex flex-col sm:flex-row gap-3">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleApproveNoDamage(order)}
                          className="flex-1 min-h-[44px] px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-[#09090B] text-xs font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                        >
                          {isBusy ? (
                            <Loader2 className="w-4 h-4 animate-spin" />
                          ) : (
                            <CheckCircle2 className="w-4 h-4" />
                          )}
                          <span>
                            {isUr
                              ? 'Bilkul Theek Hai — Return Approve Karein'
                              : 'Approve Return (No Damage) & Settle'}
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={() =>
                            setOpenDisputeOrderId((prev) =>
                              prev === order.orderId ? null : order.orderId
                            )
                          }
                          className="min-h-[44px] px-4 py-2.5 rounded-xl bg-red-600/20 border border-red-500/45 hover:bg-red-600/30 text-xs font-extrabold text-red-200 inline-flex items-center justify-center gap-2 cursor-pointer"
                        >
                          <ShieldAlert className="w-4 h-4" />
                          <span>
                            {isUr
                              ? 'Nuqsan Report Karein (Dispute)'
                              : 'Report Damage & Upload Proof'}
                          </span>
                        </button>
                      </div>

                      {/* Expandable Damage Report Form */}
                      {openDisputeOrderId === order.orderId && (
                        <div className="rounded-xl bg-[#0B0D13] border border-red-500/40 p-4 space-y-3">
                          <p className="text-xs font-bold text-red-200">
                            {isUr
                              ? 'Nuqsan ka saboot aur repair / tailor raseed upload karein (Admin faisla karega):'
                              : 'Upload Damage Proof Photo/Video + Tailor Repair Receipt for Admin Escrow Review:'}
                          </p>
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                            <div>
                              <label className="block text-[11px] font-bold text-[#F4E4B0] mb-1">
                                {isUr
                                  ? `Claim Raqam (Max ${formatPKR(
                                      order.depositAmount
                                    )}) *`
                                  : `Claim Amount PKR (Max ${formatPKR(
                                      order.depositAmount
                                    )}) *`}
                              </label>
                              <input
                                type="number"
                                min={1}
                                max={order.depositAmount}
                                value={damageClaimByOrder[order.orderId] || ''}
                                onChange={(e) =>
                                  setDamageClaimByOrder((prev) => ({
                                    ...prev,
                                    [order.orderId]: e.target.value,
                                  }))
                                }
                                placeholder="e.g. 5000"
                                className="w-full min-h-[40px] px-3 py-1.5 rounded-xl bg-[#131620] border border-white/15 text-xs text-white tabular-nums"
                              />
                            </div>

                            <label className="rounded-xl border border-dashed border-white/25 bg-[#131620] p-2.5 text-center cursor-pointer">
                              <span className="block text-[11px] font-bold text-white">
                                {isUr
                                  ? 'Damage Photo / Video *'
                                  : 'Damage Proof Photos/Video *'}
                              </span>
                              <span className="block text-[10px] text-slate-400 truncate mt-0.5">
                                {(damageFilesByOrder[order.orderId] || []).length >
                                0
                                  ? `${
                                      damageFilesByOrder[order.orderId].length
                                    } file(s)`
                                  : 'Select proof'}
                              </span>
                              <input
                                type="file"
                                multiple
                                accept="image/*,video/*"
                                onChange={(e) =>
                                  setDamageFilesByOrder((prev) => ({
                                    ...prev,
                                    [order.orderId]: Array.from(
                                      e.target.files || []
                                    ).slice(0, 5),
                                  }))
                                }
                                className="hidden"
                              />
                            </label>

                            <label className="rounded-xl border border-dashed border-white/25 bg-[#131620] p-2.5 text-center cursor-pointer">
                              <span className="block text-[11px] font-bold text-white">
                                {isUr
                                  ? 'Tailor / Repair Receipt'
                                  : 'Repair Estimate Receipt'}
                              </span>
                              <span className="block text-[10px] text-slate-400 truncate mt-0.5">
                                {receiptFileByOrder[order.orderId]?.name ||
                                  'Optional receipt'}
                              </span>
                              <input
                                type="file"
                                accept="image/*"
                                onChange={(e) =>
                                  setReceiptFileByOrder((prev) => ({
                                    ...prev,
                                    [order.orderId]: e.target.files?.[0] || null,
                                  }))
                                }
                                className="hidden"
                              />
                            </label>
                          </div>

                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleSubmitDamageDispute(order)}
                            className="w-full min-h-[42px] px-4 py-2 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-extrabold cursor-pointer disabled:opacity-60"
                          >
                            {isBusy
                              ? isUr
                                ? 'Saboot Upload Ho Rahe Hain...'
                                : 'Submitting Damage Claim...'
                              : isUr
                              ? 'Admin Ko Damage Dispute Bhejein'
                              : 'Submit Damage Dispute to Admin'}
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                {order.orderStatus === 'disputed' && (
                  <div className="rounded-xl bg-red-950/40 border border-red-500/40 p-3.5 text-xs text-red-200 flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
                    <span>
                      {isUr
                        ? `Damage Dispute Admin review mein hai · Claim: ${formatPKR(
                            order.damageClaimAmount || 0
                          )}`
                        : `Damage Dispute under Admin mediation · Claim: ${formatPKR(
                            order.damageClaimAmount || 0
                          )}`}
                    </span>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};
