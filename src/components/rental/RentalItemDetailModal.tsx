import React, { useState } from 'react';
import {
  ArrowRight,
  Building2,
  CheckCircle2,
  Clock,
  Lock,
  MessageCircle,
  Palette,
  PhoneCall,
  Ruler,
  ShieldCheck,
  Truck,
  Video,
  X,
} from 'lucide-react';
import { formatPKR } from '../../data/services';
import {
  buildOfficialWhatsappSupportUrl,
  initiateMaskedCallBridge,
} from '../../services/rentalService';
import { LanguageMode, UserProfile } from '../../types';
import {
  CustomerKyc,
  JEWELLERY_MANDATORY_DISCLAIMER_TEXT,
  JEWELLERY_MANDATORY_LABEL,
  RENTAL_DURATION_HOURS,
  RentalItem,
  RentalOrderType,
} from '../../types/rental';
import {
  RentalWatermarkedPhoto,
  RentalWatermarkedVideo,
} from './RentalWatermarkedMedia';

interface RentalItemDetailModalProps {
  item: RentalItem | null;
  user: UserProfile | null;
  customerKyc: CustomerKyc | null;
  language: LanguageMode;
  onClose: () => void;
  onRequireSignIn: () => void;
  onOpenKycModal: () => void;
  onProceedToCheckout: (
    item: RentalItem,
    orderType: RentalOrderType,
    jewelleryDisclaimerChecked: boolean
  ) => void;
}

type MediaSlotKey =
  | 'front'
  | 'back'
  | 'closeUp'
  | 'flareGher'
  | 'wearSample'
  | 'defectOrTag'
  | 'video';

export const RentalItemDetailModal: React.FC<RentalItemDetailModalProps> = ({
  item,
  user,
  customerKyc,
  language,
  onClose,
  onRequireSignIn,
  onOpenKycModal,
  onProceedToCheckout,
}) => {
  const isUr = language === 'ur';
  const [activeMedia, setActiveMedia] = useState<MediaSlotKey>('front');
  const [selectedOrderType, setSelectedOrderType] =
    useState<RentalOrderType>('rent');
  const [jewelleryChecked, setJewelleryChecked] = useState(false);
  const [quickQuestionReply, setQuickQuestionReply] = useState<string>('');
  const [maskedCallStatus, setMaskedCallStatus] = useState<string>('');
  const [callingBridge, setCallingBridge] = useState(false);

  if (!item) return null;

  const title = isUr ? item.titleRoman : item.titleEn;
  const description = isUr
    ? item.descriptionRoman || item.descriptionEn
    : item.descriptionEn;
  const isJewellery = item.subCategory === 'bridal_jewellery';
  const isKycVerified = customerKyc?.kycStatus === 'verified';
  const isUnavailable =
    item.status !== 'active' && item.status !== 'currently_rented';
  const isCurrentlyRented = item.status === 'currently_rented';

  const photoSlots: { key: Exclude<MediaSlotKey, 'video'>; label: string; url: string }[] = [
    { key: 'front', label: isUr ? 'Samne' : 'Front', url: item.photos.front },
    { key: 'back', label: isUr ? 'Peechay' : 'Back', url: item.photos.back },
    { key: 'closeUp', label: isUr ? 'Qareeb Work' : 'Close-Up', url: item.photos.closeUp },
    { key: 'flareGher', label: isUr ? 'Gher / Flare' : 'Flare', url: item.photos.flareGher },
    { key: 'wearSample', label: isUr ? 'Pehna Hua' : 'Wearing', url: item.photos.wearSample },
    { key: 'defectOrTag', label: isUr ? 'Tag / Haalat' : 'Tag / Note', url: item.photos.defectOrTag },
  ];

  const currentPhoto =
    photoSlots.find((p) => p.key === activeMedia) || photoSlots[0];

  const canBookNow =
    !isUnavailable &&
    !isCurrentlyRented &&
    Boolean(user) &&
    isKycVerified &&
    (!isJewellery || jewelleryChecked);

  const handleQuickQuestion = (qIndex: 1 | 2 | 3 | 4) => {
    if (qIndex === 1) {
      setQuickQuestionReply(
        isUr
          ? `Size & Fitting: ${item.size} | Color: ${item.color} (Partner verified).`
          : `Size & Fitting: ${item.size} | Color: ${item.color} (Partner verified).`
      );
    } else if (qIndex === 2) {
      setQuickQuestionReply(
        isCurrentlyRented
          ? isUr
            ? 'Ye item abhi kisi customer ke paas rent par hai. Wapisi ke baad dastiyab hoga.'
            : 'Currently rented out. Available right after return & 6h inspection.'
          : isUr
          ? 'Ye item abhi booking ke liye dastiyab hai!'
          : 'This item is currently available for immediate booking!'
      );
    } else if (qIndex === 3) {
      setQuickQuestionReply(
        isUr
          ? `Delivery waqt: ${item.deliveryEstimate} (Charges: ${formatPKR(item.deliveryFee)}).`
          : `Estimated delivery: ${item.deliveryEstimate} (Charges: ${formatPKR(item.deliveryFee)}).`
      );
    } else {
      const hasPickup = item.fulfillmentOptions.includes('customer_self_pickup');
      setQuickQuestionReply(
        hasPickup
          ? isUr
            ? 'Self-Pickup dastiyab hai! Escrow lock hone ke baad verified Lahore pickup point share hota hai.'
            : 'Customer Self-Pickup is available! Verified Lahore pickup point unlocks after escrow confirmation.'
          : isUr
          ? 'Is item ke liye sirf Partner Delivery dastiyab hai.'
          : 'Partner Delivery only for this item.'
      );
    }
  };

  const handleMaskedCall = async () => {
    if (!user) {
      onRequireSignIn();
      return;
    }
    setCallingBridge(true);
    setMaskedCallStatus('');
    try {
      const session = await initiateMaskedCallBridge({
        itemId: item.itemId,
        callerUid: user.id,
        calleeUid: item.partnerUid,
        callerRole: 'customer',
      });
      setMaskedCallStatus(
        isUr
          ? `Masked Call Jari (${session.maskedBridgeLabel}) — Personal numbers chhupay hue hain.`
          : `Masked Call Bridge Active (${session.maskedBridgeLabel}) — Phone numbers stay hidden.`
      );
    } catch {
      setMaskedCallStatus(
        isUr
          ? 'Masked bridge busy hai — barah-e-karam Official WhatsApp Support use karein.'
          : 'Masked bridge unavailable — please use Official WhatsApp Support (9 AM - 9 PM).'
      );
    } finally {
      setCallingBridge(false);
    }
  };

  const handlePrimaryCTA = () => {
    if (!user) {
      onRequireSignIn();
      return;
    }
    if (!isKycVerified) {
      onOpenKycModal();
      return;
    }
    if (isJewellery && !jewelleryChecked) {
      return;
    }
    onProceedToCheckout(item, selectedOrderType, jewelleryChecked);
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div className="w-full max-w-3xl rounded-2xl bg-[#0B0D13] border border-[#D4AF37]/45 text-white shadow-2xl overflow-hidden my-auto">
        <div className="px-5 py-4 border-b border-white/10 bg-[#131620] flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="font-display text-lg sm:text-xl font-bold text-white truncate">
              {title}
            </h2>
            {isJewellery && (
              <p className="text-[11px] font-extrabold text-[#F4E4B0] uppercase tracking-wider mt-0.5">
                {JEWELLERY_MANDATORY_LABEL}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-xl bg-white/5 hover:bg-white/10 flex items-center justify-center text-slate-300 cursor-pointer shrink-0"
            aria-label={isUr ? 'Band karein' : 'Close'}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 sm:p-6 space-y-5 max-h-[84vh] overflow-y-auto">
          {/* 1. 6 Watermarked Photos + In-App 360° Video Player */}
          <div className="space-y-3">
            {activeMedia === 'video' ? (
              <RentalWatermarkedVideo
                videoUrl={item.videoUrl}
                durationSec={item.videoDurationSec}
                label={title}
              />
            ) : (
              <div className="aspect-[16/10] sm:aspect-[16/9] rounded-xl overflow-hidden border border-[#D4AF37]/30">
                <RentalWatermarkedPhoto
                  src={currentPhoto.url}
                  alt={`${title} - ${currentPhoto.label}`}
                  badgeText={currentPhoto.label}
                  className="w-full h-full object-contain bg-black"
                />
              </div>
            )}

            <div className="grid grid-cols-4 sm:grid-cols-7 gap-2">
              {photoSlots.map((slot) => (
                <button
                  key={slot.key}
                  type="button"
                  onClick={() => setActiveMedia(slot.key)}
                  className={`rounded-lg overflow-hidden border text-left cursor-pointer transition-all ${
                    activeMedia === slot.key
                      ? 'border-[#D4AF37] ring-2 ring-[#D4AF37]/40'
                      : 'border-white/15 opacity-80 hover:opacity-100'
                  }`}
                >
                  <div className="aspect-square">
                    <RentalWatermarkedPhoto src={slot.url} alt={slot.label} />
                  </div>
                  <p className="text-[10px] font-semibold text-center py-1 bg-[#131620] text-slate-200 truncate px-1">
                    {slot.label}
                  </p>
                </button>
              ))}

              <button
                type="button"
                onClick={() => setActiveMedia('video')}
                className={`rounded-lg border flex flex-col items-center justify-center p-2 cursor-pointer transition-all ${
                  activeMedia === 'video'
                    ? 'bg-[#D4AF37] text-[#09090B] border-[#D4AF37]'
                    : 'bg-[#131620] text-[#F4E4B0] border-[#D4AF37]/40 hover:border-[#D4AF37]'
                }`}
              >
                <Video className="w-5 h-5 mb-1" />
                <span className="text-[10px] font-extrabold text-center leading-tight">
                  360° Video ({item.videoDurationSec}s)
                </span>
              </button>
            </div>
          </div>

          {/* 2. Clear Rent + Deposit = Total Upfront & Sale Price Breakdown */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => setSelectedOrderType('rent')}
              className={`rounded-xl p-4 border text-left cursor-pointer transition-all ${
                selectedOrderType === 'rent'
                  ? 'bg-[#D4AF37]/15 border-[#D4AF37]'
                  : 'bg-[#131620] border-white/15'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold uppercase tracking-wider text-[#D4AF37]">
                  {isUr
                    ? `Kiraya (${RENTAL_DURATION_HOURS} Ghante / 3 Din)`
                    : `Rent (${RENTAL_DURATION_HOURS}h / 3 Days)`}
                </span>
                <span className="text-lg font-extrabold text-[#F4E4B0] tabular-nums">
                  {formatPKR(item.totalUpfront)}
                </span>
              </div>
              <p className="text-xs text-slate-200 mt-1.5 tabular-nums">
                {formatPKR(item.rentPrice)} {isUr ? 'Kiraya' : 'Rent'} +{' '}
                {formatPKR(item.depositAmount)}{' '}
                {isUr ? 'Wapisi Deposit' : 'Refundable Deposit'}
              </p>
              <p className="text-[11px] text-slate-400 mt-1 tabular-nums">
                {isUr ? 'Late Fee' : 'Late Fee'}: {formatPKR(item.lateFeePerDay)}/day ·{' '}
                {isUr ? 'Delivery alag' : 'Delivery separate'}: {formatPKR(item.deliveryFee)}
              </p>
            </button>

            <button
              type="button"
              onClick={() => setSelectedOrderType('sale')}
              className={`rounded-xl p-4 border text-left cursor-pointer transition-all ${
                selectedOrderType === 'sale'
                  ? 'bg-[#D4AF37]/15 border-[#D4AF37]'
                  : 'bg-[#131620] border-white/15'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold uppercase tracking-wider text-[#D4AF37]">
                  {isUr ? 'Khareedari (Buy Outright)' : 'Buy Outright (Sale)'}
                </span>
                <span className="text-lg font-extrabold text-[#F4E4B0] tabular-nums">
                  {formatPKR(item.salePrice)}
                </span>
              </div>
              <p className="text-xs text-slate-200 mt-1.5">
                {isUr
                  ? 'Poora jora ya set aapka, koi wapisi nahi.'
                  : 'Full ownership — no return required.'}
              </p>
              <p className="text-[11px] text-slate-400 mt-1 tabular-nums">
                {isUr ? 'Delivery alag' : 'Delivery separate'}: {formatPKR(item.deliveryFee)}
              </p>
            </button>
          </div>

          {/* 3. Structured Attributes */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
            <div className="rounded-xl bg-[#131620] border border-white/10 p-3">
              <span className="flex items-center gap-1 text-slate-400">
                <Ruler className="w-3.5 h-3.5 text-[#D4AF37]" />
                <span>{isUr ? 'Size' : 'Size'}</span>
              </span>
              <p className="font-bold text-white mt-1 truncate">{item.size}</p>
            </div>
            <div className="rounded-xl bg-[#131620] border border-white/10 p-3">
              <span className="flex items-center gap-1 text-slate-400">
                <Palette className="w-3.5 h-3.5 text-[#D4AF37]" />
                <span>{isUr ? 'Rang' : 'Color'}</span>
              </span>
              <p className="font-bold text-white mt-1 truncate">{item.color}</p>
            </div>
            <div className="rounded-xl bg-[#131620] border border-white/10 p-3">
              <span className="flex items-center gap-1 text-slate-400">
                <Clock className="w-3.5 h-3.5 text-[#D4AF37]" />
                <span>{isUr ? 'Delivery Waqt' : 'Delivery Est.'}</span>
              </span>
              <p className="font-bold text-white mt-1 truncate">{item.deliveryEstimate}</p>
            </div>
            <div className="rounded-xl bg-[#131620] border border-white/10 p-3">
              <span className="flex items-center gap-1 text-slate-400">
                <Truck className="w-3.5 h-3.5 text-[#D4AF37]" />
                <span>{isUr ? 'Vasooli' : 'Handover'}</span>
              </span>
              <p className="font-bold text-white mt-1 truncate">
                {item.fulfillmentOptions.includes('customer_self_pickup')
                  ? isUr
                    ? 'Delivery / Self-Pickup'
                    : 'Delivery / Pickup'
                  : isUr
                  ? 'Partner Delivery'
                  : 'Partner Delivery'}
              </p>
            </div>
          </div>

          {description && (
            <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
              {description}
            </p>
          )}

          {/* 4. 4 Quick Pre-Booking Questions + Masked Call + Official WhatsApp Support */}
          <div className="rounded-xl bg-[#131620] border border-white/10 p-4 space-y-3">
            <p className="text-xs font-bold uppercase tracking-wider text-[#D4AF37]">
              {isUr
                ? 'Tez Sawalat, Masked Call aur Support'
                : 'Quick Questions, Masked Call & Support'}
            </p>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <button
                type="button"
                onClick={() => handleQuickQuestion(1)}
                className="px-2.5 py-2 rounded-lg bg-[#0B0D13] border border-white/15 hover:border-[#D4AF37] text-[11px] font-semibold text-slate-200 cursor-pointer"
              >
                {isUr ? 'Size aur Fitting?' : 'Size & Fitting?'}
              </button>
              <button
                type="button"
                onClick={() => handleQuickQuestion(2)}
                className="px-2.5 py-2 rounded-lg bg-[#0B0D13] border border-white/15 hover:border-[#D4AF37] text-[11px] font-semibold text-slate-200 cursor-pointer"
              >
                {isUr ? 'Item Dastiyab Hai?' : 'Is Item Available?'}
              </button>
              <button
                type="button"
                onClick={() => handleQuickQuestion(3)}
                className="px-2.5 py-2 rounded-lg bg-[#0B0D13] border border-white/15 hover:border-[#D4AF37] text-[11px] font-semibold text-slate-200 cursor-pointer"
              >
                {isUr ? 'Delivery Waqt?' : 'Delivery Time?'}
              </button>
              <button
                type="button"
                onClick={() => handleQuickQuestion(4)}
                className="px-2.5 py-2 rounded-lg bg-[#0B0D13] border border-white/15 hover:border-[#D4AF37] text-[11px] font-semibold text-slate-200 cursor-pointer"
              >
                {isUr ? 'Self-Pickup?' : 'Self-Pickup?'}
              </button>
            </div>

            {quickQuestionReply && (
              <div className="rounded-lg bg-[#0B0D13] border border-[#D4AF37]/35 px-3 py-2 text-xs text-[#F4E4B0]">
                {quickQuestionReply}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              <button
                type="button"
                disabled={callingBridge}
                onClick={handleMaskedCall}
                className="px-3.5 py-2 rounded-xl bg-[#0B0D13] border border-[#D4AF37]/45 hover:border-[#D4AF37] text-xs font-bold text-[#F4E4B0] inline-flex items-center gap-1.5 cursor-pointer"
              >
                <PhoneCall className="w-3.5 h-3.5 text-[#D4AF37]" />
                <span>
                  {callingBridge
                    ? isUr
                      ? 'Bridge Jari...'
                      : 'Connecting Bridge...'
                    : isUr
                    ? 'Masked Call Partner'
                    : 'Masked Call Partner'}
                </span>
              </button>

              <a
                href={buildOfficialWhatsappSupportUrl(
                  `Assalam-o-Alaikum LahoreTask Support, mujhe item "${item.titleEn}" (${item.itemId}) ke baray mein madad chahiye.`
                )}
                target="_blank"
                rel="noreferrer"
                className="px-3.5 py-2 rounded-xl bg-emerald-600/20 border border-emerald-500/45 hover:bg-emerald-600/30 text-xs font-bold text-emerald-300 inline-flex items-center gap-1.5"
              >
                <MessageCircle className="w-3.5 h-3.5" />
                <span>
                  {isUr
                    ? 'WhatsApp Madad (Subah 9 – Raat 9)'
                    : 'WhatsApp Support (9 AM – 9 PM)'}
                </span>
              </a>
            </div>

            {maskedCallStatus && (
              <p className="text-[11px] text-emerald-300">{maskedCallStatus}</p>
            )}
          </div>

          {/* 5. Mandatory Jewellery Imitation Checkbox */}
          {isJewellery && (
            <div className="rounded-xl bg-[#D4AF37]/10 border border-[#D4AF37]/50 p-4 space-y-2">
              <p className="text-xs font-extrabold uppercase tracking-wider text-[#F4E4B0]">
                {JEWELLERY_MANDATORY_LABEL}
              </p>
              <label className="flex items-start gap-2.5 cursor-pointer text-xs sm:text-sm text-white">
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

          {/* 6. End CTA — KYC Locked until verified */}
          <div className="pt-2 border-t border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="text-xs text-slate-300">
              {!user ? (
                <span>
                  {isUr
                    ? 'Book karne ke liye pehle Sign In aur KYC tasdeeq zaroori hai.'
                    : 'Sign In and Customer KYC verification required before booking.'}
                </span>
              ) : !isKycVerified ? (
                <button
                  type="button"
                  onClick={onOpenKycModal}
                  className="inline-flex items-center gap-1.5 font-bold text-[#F4E4B0] underline cursor-pointer"
                >
                  <ShieldCheck className="w-4 h-4 text-[#D4AF37]" />
                  <span>
                    {customerKyc?.kycStatus === 'pending_verification'
                      ? isUr
                        ? 'KYC Admin Review Mein Hai (Tafseel Dekhein)'
                        : 'KYC Pending Review (View Status)'
                      : isUr
                      ? 'Book Now Kholne Ke Liye Abhi KYC Karein'
                      : 'Complete CNIC + Live Selfie KYC to Unlock Book Now'}
                  </span>
                </button>
              ) : (
                <span className="inline-flex items-center gap-1.5 text-emerald-400 font-semibold">
                  <CheckCircle2 className="w-4 h-4" />
                  <span>
                    {isUr
                      ? 'KYC Tasdeeq Shuda — Book Now Khula Hai'
                      : 'KYC Verified — Book Now Unlocked'}
                  </span>
                </span>
              )}
            </div>

            <button
              type="button"
              onClick={handlePrimaryCTA}
              disabled={
                isUnavailable ||
                isCurrentlyRented ||
                (Boolean(user) && isKycVerified && isJewellery && !jewelleryChecked)
              }
              className={`min-h-[48px] px-6 py-2.5 rounded-xl text-sm font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer transition-all whitespace-nowrap shrink-0 ${
                canBookNow || !user || !isKycVerified
                  ? 'bg-[#D4AF37] hover:bg-[#E5C76B] text-[#09090B] disabled:opacity-45 disabled:cursor-not-allowed'
                  : 'bg-[#1A1F2E] text-slate-400 border border-white/10 cursor-not-allowed'
              }`}
            >
              {!user || !isKycVerified ? (
                <Lock className="w-4 h-4" />
              ) : (
                <Building2 className="w-4 h-4 hidden" />
              )}
              <span>
                {isCurrentlyRented
                  ? isUr
                    ? 'Abhi Rent Par Hai'
                    : 'Currently Rented'
                  : !user
                  ? isUr
                    ? 'Sign In Kar Ke Book Karein'
                    : 'Sign In to Book'
                  : !isKycVerified
                  ? isUr
                    ? 'Book Now Lock (KYC Karein)'
                    : 'Book Now Locked — Verify KYC'
                  : selectedOrderType === 'sale'
                  ? isUr
                    ? 'Abhi Khareedein (Escrow)'
                    : 'Buy Now (In-App Escrow)'
                  : isUr
                  ? 'Abhi Book Karo (Escrow)'
                  : 'Book Now (In-App Escrow)'}
              </span>
              {canBookNow && <ArrowRight className="w-4 h-4" />}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
