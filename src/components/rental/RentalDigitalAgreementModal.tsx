import React from 'react';
import { FileCheck2, Printer, ShieldCheck, X } from 'lucide-react';
import { formatPKR } from '../../data/services';
import { LanguageMode } from '../../types';
import { RentalDigitalAgreement, RentalOrder } from '../../types/rental';
import { RentalWatermarkedPhoto } from './RentalWatermarkedMedia';
import { formatPkDateTime } from '../../utils/i18n';

interface RentalDigitalAgreementModalProps {
  order: RentalOrder | null;
  language: LanguageMode;
  onClose: () => void;
}

export const RentalDigitalAgreementModal: React.FC<
  RentalDigitalAgreementModalProps
> = ({ order, language, onClose }) => {
  if (!order) return null;

  const isUr = language === 'ur';
  const agreement = order.digitalAgreement as Partial<RentalDigitalAgreement>;
  const photos = agreement.itemPhotos;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label={isUr ? 'Digital Muahida' : 'Auto Digital Agreement'}
    >
      <div className="w-full max-w-2xl rounded-2xl bg-[#0B0D13] border border-[#D4AF37]/50 text-white shadow-2xl overflow-hidden my-auto">
        <div className="px-5 py-4 border-b border-white/10 bg-[#131620] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <FileCheck2 className="w-5 h-5 text-[#D4AF37]" />
            <div>
              <h2 className="font-display text-lg font-bold text-white">
                {isUr
                  ? 'Digital Rental aur Escrow Muahida'
                  : 'Digital Rental & Escrow Agreement'}
              </h2>
              <p className="text-xs text-[#F4E4B0] tabular-nums">
                {order.referenceCode} · {order.orderId}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="px-3 py-1.5 rounded-lg bg-[#D4AF37]/20 border border-[#D4AF37]/45 text-xs font-bold text-[#F4E4B0] inline-flex items-center gap-1.5 cursor-pointer hover:bg-[#D4AF37]/30"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>{isUr ? 'Print / PDF' : 'Print / PDF'}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="w-9 h-9 rounded-xl bg-white/5 hover:bg-white/10 flex items-center justify-center text-slate-300 cursor-pointer"
              aria-label={isUr ? 'Band karein' : 'Close'}
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="p-5 space-y-4 max-h-[80vh] overflow-y-auto text-sm">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="rounded-xl bg-[#131620] border border-white/10 p-3.5 space-y-1">
              <p className="text-[11px] font-bold uppercase tracking-wider text-[#D4AF37]">
                {isUr ? 'Customer Ki Tasdeeq' : 'Verified Customer'}
              </p>
              <p className="font-bold text-white">
                {agreement.customerName || 'Verified Customer'}
              </p>
              <p className="text-xs text-slate-300 tabular-nums">
                CNIC: {agreement.customerCnicNumber || 'Verified'}
              </p>
              <p className="text-xs text-slate-400 tabular-nums">
                {isUr ? 'Waqt' : 'Timestamp'}:{' '}
                {formatPkDateTime(agreement.generatedAt || order.createdAt)}
              </p>
            </div>

            <div className="rounded-xl bg-[#131620] border border-white/10 p-3.5 flex items-center justify-between gap-3">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-[#D4AF37]">
                  {isUr ? 'In-App Escrow Breakdown' : 'In-App Escrow Breakdown'}
                </p>
                <p className="text-xs text-slate-300 mt-1">
                  {order.orderType === 'sale'
                    ? `${isUr ? 'Sale Qeemat' : 'Sale Price'}: ${formatPKR(order.salePrice)}`
                    : `${isUr ? 'Kiraya (3 Din)' : 'Rent (3 Days)'}: ${formatPKR(
                        order.rentAmount
                      )} + ${isUr ? 'Deposit' : 'Deposit'}: ${formatPKR(
                        order.depositAmount
                      )}`}
                </p>
                <p className="text-xs text-slate-300">
                  {isUr ? 'Delivery' : 'Delivery'}: {formatPKR(order.deliveryFee)}
                </p>
                <p className="text-sm font-extrabold text-[#F4E4B0] mt-1 tabular-nums">
                  {isUr ? 'Kul Ada Shuda' : 'Total Paid'}:{' '}
                  {formatPKR(order.totalPaidInApp)} ({order.paymentMethod})
                </p>
              </div>
              {agreement.customerLiveSelfieUrl && (
                <img
                  src={agreement.customerLiveSelfieUrl}
                  alt="Customer KYC"
                  className="w-14 h-14 rounded-xl object-cover border border-[#D4AF37]/50 shrink-0"
                />
              )}
            </div>
          </div>

          <div className="rounded-xl bg-[#131620] border border-[#D4AF37]/30 p-4 space-y-2">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#D4AF37] flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4" />
              <span>
                {isUr ? 'Muahide Ki Aham Sharaait' : 'Binding Agreement Clauses'}
              </span>
            </h3>
            <ul className="space-y-1.5 text-xs text-slate-200 list-disc pl-4">
              <li>
                {isUr
                  ? `Wapisi ki muddat: Delivery/Pickup ke waqt se pooray 72 ghante.`
                  : `Exact Return Deadline: 72 hours from Delivery/Pickup handover timestamp${
                      order.returnDeadlineAt
                        ? ` (${formatPkDateTime(order.returnDeadlineAt)})`
                        : ''
                    }.`}
              </li>
              <li>
                {isUr
                  ? `Late Fee: ${formatPKR(order.lateFeePerDay)}/din aur tasdeeq shuda nuqsan deposit se kata jayega.`
                  : `Late Fee & Damage Clause: ${formatPKR(
                      order.lateFeePerDay
                    )}/day late fee and verified damage repair cost deducted from deposit.`}
              </li>
              <li>
                {isUr
                  ? 'Wapis na karne ki soorat mein order "sold_no_return" ban jayega aur deposit wapis nahi hoga.'
                  : 'Non-Return Clause: Unreturned items automatically convert to "sold_no_return" with zero deposit refund.'}
              </li>
              <li>
                {isUr
                  ? 'Delivery se pehle cancel karne par Rs. 500 Cancellation Fee kategi. Delivery ke baad cancel nahi ho sakta.'
                  : 'Cancellation Policy: Rs. 500 fee before delivery; strictly locked after delivery/dispatch.'}
              </li>
              {agreement.jewelleryImitationClause && (
                <li className="text-[#F4E4B0] font-semibold">
                  {agreement.jewelleryImitationClause}
                </li>
              )}
            </ul>
          </div>

          {photos && (
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-slate-400 mb-2">
                {isUr
                  ? 'Item Ke 6 Tasdeeq Shuda Angles aur Video Reference'
                  : 'Item 6 Reference Angles & Video'}
              </p>
              <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                {[
                  ['Front', photos.front],
                  ['Back', photos.back],
                  ['Close-Up', photos.closeUp],
                  ['Flare', photos.flareGher],
                  ['Wearing', photos.wearSample],
                  ['Tag', photos.defectOrTag],
                ].map(([lbl, url]) => (
                  <div key={lbl} className="space-y-1">
                    <div className="aspect-square rounded-lg overflow-hidden border border-white/10">
                      <RentalWatermarkedPhoto src={url} alt={lbl} />
                    </div>
                    <p className="text-[10px] text-center text-slate-400">{lbl}</p>
                  </div>
                ))}
              </div>
              {agreement.itemVideoUrl && (
                <a
                  href={agreement.itemVideoUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-block mt-2 text-xs font-semibold text-[#D4AF37] underline"
                >
                  {isUr
                    ? '360° Item Video Reference Dekhein'
                    : 'View Item 360° Video Reference'}
                </a>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
