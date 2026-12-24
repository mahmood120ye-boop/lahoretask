import React, { useState } from 'react';
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  CreditCard,
  Loader2,
  Lock,
  ShieldCheck,
  Smartphone,
  Truck,
  UserCheck,
  X,
} from 'lucide-react';
import { formatPKR } from '../../data/services';
import { createRentalEscrowOrder } from '../../services/rentalService';
import { LanguageMode, UserProfile } from '../../types';
import {
  CustomerKyc,
  JEWELLERY_MANDATORY_DISCLAIMER_TEXT,
  JEWELLERY_MANDATORY_LABEL,
  RENTAL_CANCELLATION_FEE_PKR,
  RENTAL_DURATION_HOURS,
  RENTAL_IN_APP_PAYMENT_METHODS,
  RentalFulfillmentMethod,
  RentalItem,
  RentalOrder,
  RentalOrderType,
  RentalPaymentMethod,
} from '../../types/rental';

interface RentalCheckoutModalProps {
  isOpen: boolean;
  item: RentalItem;
  user: UserProfile;
  customerKyc: CustomerKyc | null;
  initialOrderType: RentalOrderType;
  initialJewelleryChecked: boolean;
  language: LanguageMode;
  onClose: () => void;
  onOpenKycModal: () => void;
  onOrderCreated: (order: RentalOrder) => void;
}

export const RentalCheckoutModal: React.FC<RentalCheckoutModalProps> = ({
  isOpen,
  item,
  user,
  customerKyc,
  initialOrderType,
  initialJewelleryChecked,
  language,
  onClose,
  onOpenKycModal,
  onOrderCreated,
}) => {
  const isUr = language === 'ur';
  const [orderType, setOrderType] = useState<RentalOrderType>(initialOrderType);
  const [fulfillmentMethod, setFulfillmentMethod] =
    useState<RentalFulfillmentMethod>(
      item.fulfillmentOptions[0] || 'partner_delivery'
    );
  const [deliveryAddress, setDeliveryAddress] = useState(user.address || '');
  const [paymentMethod, setPaymentMethod] =
    useState<RentalPaymentMethod>('JazzCash');
  const [transactionId, setTransactionId] = useState('');
  const [jewelleryChecked, setJewelleryChecked] = useState(
    initialJewelleryChecked
  );
  const [policyAccepted, setPolicyAccepted] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  if (!isOpen) return null;

  const isKycVerified = customerKyc?.kycStatus === 'verified';
  const isJewellery = item.subCategory === 'bridal_jewellery';
  const effectiveDeliveryFee =
    fulfillmentMethod === 'partner_delivery' ? item.deliveryFee : 0;
  const subtotal =
    orderType === 'sale'
      ? item.salePrice
      : item.rentPrice + item.depositAmount;
  const grandTotal = subtotal + effectiveDeliveryFee;

  const canPay =
    isKycVerified &&
    policyAccepted &&
    (!isJewellery || jewelleryChecked) &&
    transactionId.trim().length >= 6 &&
    (fulfillmentMethod !== 'partner_delivery' ||
      deliveryAddress.trim().length >= 8);

  const handleConfirmEscrow = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    if (!customerKyc || !isKycVerified) {
      setErrorMsg(
        isUr
          ? 'Book karne ke liye pehle Customer KYC tasdeeq mukammal karein.'
          : 'Customer KYC must be verified before confirming checkout.'
      );
      return;
    }
    if (isJewellery && !jewelleryChecked) {
      setErrorMsg(
        isUr
          ? '1 Carat Gold Plated Look disclaimer par tick lagana lazmi hai.'
          : 'You must tick the 1 Carat Gold Plated Look disclaimer checkbox.'
      );
      return;
    }
    if (
      fulfillmentMethod === 'partner_delivery' &&
      deliveryAddress.trim().length < 8
    ) {
      setErrorMsg(
        isUr
          ? 'Delivery ka mukammal Lahore pata likhein.'
          : 'Please enter your complete Lahore delivery address.'
      );
      return;
    }
    if (transactionId.trim().length < 6) {
      setErrorMsg(
        isUr
          ? 'In-App Transaction ID / Reference likhein (kam az kam 6 haroof).'
          : 'Please enter a valid In-App Payment Transaction Reference (min 6 chars).'
      );
      return;
    }

    setIsSubmitting(true);
    try {
      const order = await createRentalEscrowOrder({
        item,
        customerKyc,
        orderType,
        fulfillmentMethod,
        deliveryAddress,
        paymentMethod,
        transactionId,
        jewelleryDisclaimerChecked: jewelleryChecked,
        lang: language,
      });
      onOrderCreated(order);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : isUr
          ? 'Order save nahi ho saka. Dobara koshish karein.'
          : 'Unable to lock escrow order right now.'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label={isUr ? 'Escrow Checkout' : 'In-App Escrow Checkout'}
    >
      <div className="w-full max-w-xl rounded-2xl bg-[#0B0D13] border border-[#D4AF37]/50 text-white shadow-2xl overflow-hidden my-auto">
        <div className="px-5 py-4 border-b border-white/10 bg-[#131620] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Lock className="w-5 h-5 text-[#D4AF37]" />
            <div>
              <h2 className="font-display text-lg font-bold text-white">
                {isUr
                  ? 'Mehfooz In-App Escrow Checkout'
                  : 'Secure In-App Escrow Checkout'}
              </h2>
              <p className="text-xs text-slate-400">
                {isUr ? item.titleRoman : item.titleEn}
              </p>
            </div>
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

        <form
          onSubmit={handleConfirmEscrow}
          className="p-5 space-y-4 max-h-[82vh] overflow-y-auto"
        >
          {/* KYC Lock Status Banner */}
          {!isKycVerified ? (
            <div className="rounded-xl bg-red-950/60 border border-red-500/45 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <Lock className="w-5 h-5 text-red-400 shrink-0 mt-0.5" />
                <div>
                  <p className="text-sm font-bold text-red-200">
                    {isUr
                      ? 'Book Now Lock Hai — Customer KYC Zaroori Hai'
                      : 'Booking Locked — Customer KYC Verification Required'}
                  </p>
                  <p className="text-xs text-red-200/80 mt-0.5">
                    {customerKyc?.kycStatus === 'pending_verification'
                      ? isUr
                        ? 'Aapki KYC Admin review mein hai.'
                        : 'Your KYC is currently pending Admin verification.'
                      : isUr
                      ? 'CNIC Front/Back aur 1 Live Selfie upload karein.'
                      : 'Upload CNIC Front/Back and 1 Live Selfie to unlock booking.'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onOpenKycModal}
                className="px-3.5 py-2 rounded-xl bg-[#D4AF37] text-[#09090B] text-xs font-extrabold whitespace-nowrap cursor-pointer"
              >
                {isUr ? 'KYC Kholain' : 'Verify KYC'}
              </button>
            </div>
          ) : (
            <div className="rounded-xl bg-emerald-950/50 border border-emerald-500/35 px-4 py-2.5 flex items-center gap-2 text-xs font-semibold text-emerald-300">
              <UserCheck className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>
                {isUr
                  ? `KYC Tasdeeq Shuda: ${customerKyc.fullName} (${customerKyc.cnicNumber})`
                  : `KYC Verified: ${customerKyc.fullName} (${customerKyc.cnicNumber})`}
              </span>
            </div>
          )}

          {/* Order Type: Rent (3 Days / 72h) vs Buy Outright */}
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-slate-400 mb-2">
              {isUr ? 'Tareeqa Chunein' : 'Select Option'}
            </p>
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setOrderType('rent')}
                className={`p-3 rounded-xl border text-left cursor-pointer transition-all ${
                  orderType === 'rent'
                    ? 'bg-[#D4AF37]/15 border-[#D4AF37] text-white'
                    : 'bg-[#131620] border-white/10 text-slate-300'
                }`}
              >
                <p className="text-xs font-bold text-[#F4E4B0]">
                  {isUr
                    ? `Kiraya (${RENTAL_DURATION_HOURS} Ghante / 3 Din)`
                    : `Rent (${RENTAL_DURATION_HOURS} Hours / 3 Days)`}
                </p>
                <p className="text-sm font-extrabold mt-1 tabular-nums">
                  {formatPKR(item.rentPrice)} + {formatPKR(item.depositAmount)}{' '}
                  {isUr ? 'Deposit' : 'Deposit'}
                </p>
              </button>

              <button
                type="button"
                onClick={() => setOrderType('sale')}
                className={`p-3 rounded-xl border text-left cursor-pointer transition-all ${
                  orderType === 'sale'
                    ? 'bg-[#D4AF37]/15 border-[#D4AF37] text-white'
                    : 'bg-[#131620] border-white/10 text-slate-300'
                }`}
              >
                <p className="text-xs font-bold text-[#F4E4B0]">
                  {isUr ? 'Khareedein (Outright Sale)' : 'Buy Outright (Sale)'}
                </p>
                <p className="text-sm font-extrabold mt-1 tabular-nums">
                  {formatPKR(item.salePrice)}
                </p>
              </button>
            </div>
          </div>

          {/* Fulfillment Options */}
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-slate-400 mb-2">
              {isUr ? 'Vasooli Ka Tareeqa' : 'Handover Method'}
            </p>
            <div className="grid grid-cols-2 gap-3">
              {item.fulfillmentOptions.includes('partner_delivery') && (
                <button
                  type="button"
                  onClick={() => setFulfillmentMethod('partner_delivery')}
                  className={`p-3 rounded-xl border text-left cursor-pointer flex items-center gap-2.5 ${
                    fulfillmentMethod === 'partner_delivery'
                      ? 'bg-[#D4AF37]/15 border-[#D4AF37] text-white'
                      : 'bg-[#131620] border-white/10 text-slate-300'
                  }`}
                >
                  <Truck className="w-4 h-4 text-[#D4AF37] shrink-0" />
                  <div>
                    <p className="text-xs font-bold">
                      {isUr ? 'Partner Delivery' : 'Partner Delivery'}
                    </p>
                    <p className="text-[11px] text-slate-400 tabular-nums">
                      +{formatPKR(item.deliveryFee)}
                    </p>
                  </div>
                </button>
              )}
              {item.fulfillmentOptions.includes('customer_self_pickup') && (
                <button
                  type="button"
                  onClick={() => setFulfillmentMethod('customer_self_pickup')}
                  className={`p-3 rounded-xl border text-left cursor-pointer flex items-center gap-2.5 ${
                    fulfillmentMethod === 'customer_self_pickup'
                      ? 'bg-[#D4AF37]/15 border-[#D4AF37] text-white'
                      : 'bg-[#131620] border-white/10 text-slate-300'
                  }`}
                >
                  <Building2 className="w-4 h-4 text-[#D4AF37] shrink-0" />
                  <div>
                    <p className="text-xs font-bold">
                      {isUr ? 'Khud Pickup (Self-Pickup)' : 'Customer Self-Pickup'}
                    </p>
                    <p className="text-[11px] text-slate-400">
                      {isUr ? 'Rs. 0 Delivery' : 'Rs. 0 Delivery'}
                    </p>
                  </div>
                </button>
              )}
            </div>
          </div>

          {fulfillmentMethod === 'partner_delivery' && (
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">
                {isUr ? 'Lahore Delivery Pata' : 'Lahore Delivery Address'} *
              </label>
              <input
                type="text"
                value={deliveryAddress}
                onChange={(e) => setDeliveryAddress(e.target.value)}
                maxLength={240}
                placeholder={
                  isUr
                    ? 'Ghar number, street, sector/block, Lahore'
                    : 'House #, street, sector/block, Lahore'
                }
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#131620] border border-white/15 focus:border-[#D4AF37] text-sm text-white focus:outline-none"
              />
            </div>
          )}

          {/* Mandatory Jewellery Imitation Label + Checkbox */}
          {isJewellery && (
            <div className="rounded-xl bg-[#D4AF37]/10 border border-[#D4AF37]/45 p-3.5 space-y-2">
              <p className="text-xs font-extrabold uppercase tracking-wider text-[#F4E4B0]">
                {JEWELLERY_MANDATORY_LABEL}
              </p>
              <label className="flex items-start gap-2.5 cursor-pointer text-xs text-slate-100">
                <input
                  type="checkbox"
                  checked={jewelleryChecked}
                  onChange={(e) => setJewelleryChecked(e.target.checked)}
                  className="mt-0.5 accent-[#D4AF37] w-4 h-4 shrink-0"
                />
                <span>
                  {isUr
                    ? JEWELLERY_MANDATORY_DISCLAIMER_TEXT
                    : 'I understand that this is 1 Carat Gold Plated Look (Imitation / Gold Plated), not real gold.'}
                </span>
              </label>
            </div>
          )}

          {/* Clear Upfront Breakdown */}
          <div className="rounded-xl bg-[#131620] border border-[#D4AF37]/30 p-4 space-y-2 text-xs sm:text-sm">
            {orderType === 'rent' ? (
              <>
                <div className="flex justify-between text-slate-300">
                  <span>{isUr ? 'Kiraya (3 Din / 72 Ghante)' : 'Rent (3 Days / 72 Hours)'}</span>
                  <span className="tabular-nums font-semibold">{formatPKR(item.rentPrice)}</span>
                </div>
                <div className="flex justify-between text-slate-300">
                  <span>{isUr ? 'Wapisi Shuda Deposit' : 'Refundable Security Deposit'}</span>
                  <span className="tabular-nums font-semibold">{formatPKR(item.depositAmount)}</span>
                </div>
              </>
            ) : (
              <div className="flex justify-between text-slate-300">
                <span>{isUr ? 'Khareedari Qeemat' : 'Sale Price'}</span>
                <span className="tabular-nums font-semibold">{formatPKR(item.salePrice)}</span>
              </div>
            )}
            <div className="flex justify-between text-slate-300">
              <span>{isUr ? 'Delivery Charges (Alag)' : 'Delivery Charges (Separate)'}</span>
              <span className="tabular-nums font-semibold">{formatPKR(effectiveDeliveryFee)}</span>
            </div>
            <div className="pt-2 border-t border-white/10 flex justify-between font-extrabold text-base text-[#F4E4B0]">
              <span>{isUr ? 'Kul In-App Escrow' : 'Total Upfront (In-App Escrow)'}</span>
              <span className="tabular-nums">{formatPKR(grandTotal)}</span>
            </div>
          </div>

          {/* IN-APP ONLY PAYMENT METHODS (NO CASH) */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <p className="text-xs font-bold uppercase tracking-wider text-slate-400">
                {isUr
                  ? 'In-App Adayegi Chunein (Cash Band Hai)'
                  : 'Select In-App Payment (No Direct Cash)'}
              </p>
              <span className="text-[11px] font-semibold text-emerald-400">
                {isUr ? '100% Escrow Hifazat' : '100% Escrow Protected'}
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {RENTAL_IN_APP_PAYMENT_METHODS.map((method) => {
                const selected = paymentMethod === method;
                return (
                  <button
                    key={method}
                    type="button"
                    onClick={() => setPaymentMethod(method)}
                    className={`px-2.5 py-2.5 rounded-xl border text-xs font-bold flex flex-col items-center justify-center gap-1 cursor-pointer transition-all ${
                      selected
                        ? 'bg-[#D4AF37] text-[#09090B] border-[#D4AF37]'
                        : 'bg-[#131620] text-slate-200 border-white/15 hover:border-[#D4AF37]/50'
                    }`}
                  >
                    {method === 'Debit Card' ? (
                      <CreditCard className="w-4 h-4" />
                    ) : method === 'Bank Transfer' ? (
                      <Building2 className="w-4 h-4" />
                    ) : (
                      <Smartphone className="w-4 h-4" />
                    )}
                    <span className="text-center leading-tight">{method}</span>
                  </button>
                );
              })}
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">
                {isUr
                  ? `${paymentMethod} Transaction ID / Reference Number`
                  : `${paymentMethod} Transaction ID / Reference`} *
              </label>
              <input
                type="text"
                value={transactionId}
                onChange={(e) => setTransactionId(e.target.value)}
                maxLength={60}
                placeholder={
                  isUr ? 'Maslan TID-88492011' : 'e.g. TID-88492011'
                }
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#131620] border border-white/15 focus:border-[#D4AF37] text-sm text-white tabular-nums focus:outline-none"
              />
            </div>
          </div>

          {/* Cancellation Fee & 72h Rules Disclosure */}
          <div className="rounded-xl bg-[#131620] border border-white/10 p-3.5 space-y-2 text-xs text-slate-300">
            <div className="flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-[#D4AF37] shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p>
                  {isUr
                    ? `Delivery se pehle cancel karne par ${formatPKR(
                        RENTAL_CANCELLATION_FEE_PKR
                      )} Cancellation Fee kategi. Delivery/Dispatch ke baad cancel band hai.`
                    : `Cancellation before delivery incurs a ${formatPKR(
                        RENTAL_CANCELLATION_FEE_PKR
                      )} cancellation fee. No cancellation after delivery/dispatch.`}
                </p>
                <p>
                  {isUr
                    ? `Late Fee: ${formatPKR(
                        item.lateFeePerDay
                      )}/din. 72 ghante ke baad wapis na karne par order sale ("sold_no_return") ho jayega.`
                    : `Late fee: ${formatPKR(
                        item.lateFeePerDay
                      )}/day. Non-return after 72h converts order to sold_no_return.`}
                </p>
              </div>
            </div>
            <label className="flex items-start gap-2 cursor-pointer text-white font-medium pt-1">
              <input
                type="checkbox"
                checked={policyAccepted}
                onChange={(e) => setPolicyAccepted(e.target.checked)}
                className="mt-0.5 accent-[#D4AF37] w-4 h-4 shrink-0"
              />
              <span>
                {isUr
                  ? 'Main Digital Agreement aur LahoreTask Escrow sharaait se muttafiq hoon.'
                  : 'I agree to the Auto Digital Agreement and LahoreTask Escrow terms.'}
              </span>
            </label>
          </div>

          {errorMsg && (
            <div className="rounded-xl bg-red-950/70 border border-red-500/45 p-3 text-xs text-red-200">
              {errorMsg}
            </div>
          )}

          <button
            type="submit"
            disabled={!canPay || isSubmitting}
            className="w-full min-h-[48px] rounded-xl bg-[#D4AF37] hover:bg-[#E5C76B] text-[#09090B] text-sm font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {isSubmitting ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : !isKycVerified ? (
              <Lock className="w-4 h-4" />
            ) : (
              <ShieldCheck className="w-4 h-4" />
            )}
            <span>
              {isSubmitting
                ? isUr
                  ? 'Escrow Lock Ho Raha Hai...'
                  : 'Locking Escrow...'
                : !isKycVerified
                ? isUr
                  ? 'Book Now Lock (KYC Zaroori)'
                  : 'Locked — Verify KYC First'
                : isUr
                ? `In-App Escrow Ada Karein (${formatPKR(grandTotal)})`
                : `Pay ${formatPKR(grandTotal)} to Escrow`}
            </span>
          </button>

          {isKycVerified && (
            <p className="text-[11px] text-center text-slate-400 flex items-center justify-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
              <span>
                {isUr
                  ? 'Direct cash/bahar adayegi sakhti se mana hai.'
                  : 'Direct outside cash payment is strictly prohibited.'}
              </span>
            </p>
          )}
        </form>
      </div>
    </div>
  );
};
