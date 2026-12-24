import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Eye,
  EyeOff,
  Film,
  ImagePlus,
  Loader2,
  ShieldAlert,
  Tag,
} from 'lucide-react';
import { formatPKR } from '../../data/services';
import {
  createRentalItemListing,
  detectContactLeakage,
  togglePartnerRentalItemStatus,
  uploadRentalItemMediaFile,
  validatePartnerMediaFile,
  validateRentalItemVideo15To30s,
} from '../../services/rentalPartnerService';
import { LanguageMode } from '../../types';
import {
  JEWELLERY_MANDATORY_LABEL,
  RENTAL_SUBCATEGORY_PRICING,
  RentalFulfillmentMethod,
  RentalItem,
  RentalItemPhotos,
  RentalPartner,
  RentalSubCategory,
} from '../../types/rental';
import { RentalWatermarkedPhoto } from './RentalWatermarkedMedia';
import { PhotoLightboxModal } from '../PhotoLightboxModal';

interface PartnerItemUploadPanelProps {
  partner: RentalPartner | null;
  items: RentalItem[];
  language: LanguageMode;
}

type PhotoSlotKey = keyof RentalItemPhotos;

const PHOTO_SLOTS: {
  key: PhotoSlotKey;
  labelEn: string;
  labelUr: string;
}[] = [
  { key: 'front', labelEn: '1. Front Full View', labelUr: '1. Samne Full Photo' },
  { key: 'back', labelEn: '2. Back Full View', labelUr: '2. Peeche Full Photo' },
  { key: 'closeUp', labelEn: '3. Embroidery / Work Close-up', labelUr: '3. Kaam / Design Close-up' },
  { key: 'flareGher', labelEn: '4. Flare / Gher or Full Set', labelUr: '4. Gher / Poora Set Photo' },
  { key: 'wearSample', labelEn: '5. Mannequin / Wear Sample', labelUr: '5. Dummy Wear Sample' },
  { key: 'defectOrTag', labelEn: '6. Condition / Inside Seam Proof', labelUr: '6. Halat / Tag Saboot' },
];

export const PartnerItemUploadPanel: React.FC<PartnerItemUploadPanelProps> = ({
  partner,
  items,
  language,
}) => {
  const isUr = language === 'ur';
  const isVerifiedPartner = partner?.verificationStatus === 'verified';

  const [subCategory, setSubCategory] =
    useState<RentalSubCategory>('bridal_dress');
  const [titleEn, setTitleEn] = useState('');
  const [titleRoman, setTitleRoman] = useState('');
  const [descriptionEn, setDescriptionEn] = useState('');
  const [descriptionRoman, setDescriptionRoman] = useState('');
  const [size, setSize] = useState('Medium / Alterable (36-40)');
  const [color, setColor] = useState('Crimson Red & Antique Gold');
  const [deliveryEstimate, setDeliveryEstimate] = useState(
    'Same Day / Within 24h in Lahore'
  );
  const [deliveryFee, setDeliveryFee] = useState('500');
  const [allowDelivery, setAllowDelivery] = useState(true);
  const [allowSelfPickup, setAllowSelfPickup] = useState(true);

  const [photoFiles, setPhotoFiles] = useState<Partial<Record<PhotoSlotKey, File>>>(
    {}
  );
  const [photoPreviews, setPhotoPreviews] = useState<Partial<Record<PhotoSlotKey, string>>>({});
  const [lightbox, setLightbox] = useState<{ url: string; caption?: string } | null>(null);

  useEffect(() => {
    const next: Partial<Record<PhotoSlotKey, string>> = {};
    (Object.keys(photoFiles) as PhotoSlotKey[]).forEach((key) => {
      const f = photoFiles[key];
      if (f) next[key] = URL.createObjectURL(f);
    });
    setPhotoPreviews(next);
    return () => {
      Object.values(next).forEach((u) => {
        if (u) URL.revokeObjectURL(u);
      });
    };
  }, [photoFiles]);
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [videoDurationSec, setVideoDurationSec] = useState<number | null>(null);
  const [videoChecking, setVideoChecking] = useState(false);
  const [noFaceNoShopConfirmed, setNoFaceNoShopConfirmed] = useState(false);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [togglingItemId, setTogglingItemId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const pricing = RENTAL_SUBCATEGORY_PRICING[subCategory];

  const handlePhotoChange = (key: PhotoSlotKey, file: File | null) => {
    setErrorMsg('');
    if (!file) return;
    const err = validatePartnerMediaFile(file, 'image', key, language);
    if (err) {
      setErrorMsg(err);
      return;
    }
    setPhotoFiles((prev) => ({ ...prev, [key]: file }));
  };

  const handleVideoChange = async (file: File | null) => {
    setErrorMsg('');
    setVideoFile(null);
    setVideoDurationSec(null);
    if (!file) return;

    setVideoChecking(true);
    try {
      const duration = await validateRentalItemVideo15To30s(file, language);
      setVideoFile(file);
      setVideoDurationSec(duration);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : isUr
          ? 'Video 15 se 30 seconds ke darmiyan honi chahiye.'
          : 'Video must be between 15 and 30 seconds.'
      );
    } finally {
      setVideoChecking(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');

    if (!partner || !isVerifiedPartner) {
      setErrorMsg(
        isUr
          ? 'Item upload karne ke liye Partner account ka verified hona zaroori hai.'
          : 'Your Partner account must be Admin-verified before uploading items.'
      );
      return;
    }

    if (titleEn.trim().length < 3 || titleRoman.trim().length < 3) {
      setErrorMsg(
        isUr
          ? 'English aur Roman Urdu dono titles kam az kam 3 huroof likhein.'
          : 'Please enter both English and Roman Urdu item titles.'
      );
      return;
    }

    const combinedText = `${titleEn} ${titleRoman} ${descriptionEn} ${descriptionRoman} ${size} ${color} ${deliveryEstimate}`;
    if (detectContactLeakage(combinedText)) {
      setErrorMsg(
        isUr
          ? 'Sakht Mana: Title ya tafseel mein phone number, WhatsApp, website ya social media handle na likhein.'
          : 'Anti-Leakage Violation: Remove any phone numbers, WhatsApp, links, or social handles from text fields.'
      );
      return;
    }

    const fulfillmentOptions: RentalFulfillmentMethod[] = [];
    if (allowDelivery) fulfillmentOptions.push('partner_delivery');
    if (allowSelfPickup) fulfillmentOptions.push('customer_self_pickup');
    if (fulfillmentOptions.length === 0) {
      setErrorMsg(
        isUr
          ? 'Kam az kam 1 Fulfillment option (Delivery ya Self-Pickup) chunein.'
          : 'Select at least 1 fulfillment option (Partner Delivery or Self-Pickup).'
      );
      return;
    }

    const missingPhotos = PHOTO_SLOTS.filter((slot) => !photoFiles[slot.key]);
    if (missingPhotos.length > 0) {
      setErrorMsg(
        isUr
          ? `Tamam 6 photos upload karna zaroori hai. Baqi hain: ${missingPhotos.length}`
          : `All 6 photos are mandatory before uploading. Missing: ${missingPhotos.length}`
      );
      return;
    }

    if (!videoFile || !videoDurationSec || videoDurationSec < 15 || videoDurationSec > 30) {
      setErrorMsg(
        isUr
          ? '15 se 30 seconds ki 360° video upload karna lazmi hai.'
          : 'A validated 15–30 second 360° video is mandatory.'
      );
      return;
    }

    if (!noFaceNoShopConfirmed) {
      setErrorMsg(
        isUr
          ? 'No Face / No Shop Board / No Number compliance checkbox tick karein.'
          : 'Please confirm the No Face / No Shop Board / No Number compliance checkbox.'
      );
      return;
    }

    setIsSubmitting(true);
    try {
      const itemId = `item-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const uploadedEntries = await Promise.all(
        PHOTO_SLOTS.map(async (slot) => {
          const url = await uploadRentalItemMediaFile(
            partner.partnerUid,
            itemId,
            slot.key,
            photoFiles[slot.key]!,
            'image',
            language
          );
          return [slot.key, url] as const;
        })
      );
      const photos = Object.fromEntries(uploadedEntries) as unknown as RentalItemPhotos;

      const videoUrl = await uploadRentalItemMediaFile(
        partner.partnerUid,
        itemId,
        'video360',
        videoFile,
        'video',
        language
      );

      await createRentalItemListing({
        itemId,
        partnerUid: partner.partnerUid,
        subCategory,
        displayOrder: items.length + 1,
        titleEn,
        titleRoman,
        descriptionEn,
        descriptionRoman,
        deliveryFee: Number(deliveryFee) || 0,
        photos,
        videoUrl,
        videoDurationSec,
        size,
        color,
        deliveryEstimate,
        fulfillmentOptions,
      });

      setTitleEn('');
      setTitleRoman('');
      setDescriptionEn('');
      setDescriptionRoman('');
      setPhotoFiles({});
      setVideoFile(null);
      setVideoDurationSec(null);
      setNoFaceNoShopConfirmed(false);
      setSuccessMsg(
        isUr
          ? 'Item upload ho gaya! Admin ki 6 photos + 360° video tasdeeq ke baad catalogue mein live ho jayega.'
          : 'Item uploaded! It will appear live in the catalogue once Admin approves media compliance.'
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : isUr
          ? 'Item upload nahi ho saka.'
          : 'Unable to upload item listing.'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleToggleVisibility = async (item: RentalItem) => {
    setErrorMsg('');
    setTogglingItemId(item.itemId);
    try {
      const nextStatus = item.status === 'active' ? 'inactive' : 'active';
      await togglePartnerRentalItemStatus(item, nextStatus);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : isUr
          ? 'Status tabdeel nahi ho saka.'
          : 'Failed to update listing status.'
      );
    } finally {
      setTogglingItemId(null);
    }
  };

  return (
    <div className="space-y-6">
      {!isVerifiedPartner && (
        <div className="rounded-2xl bg-amber-950/40 border border-amber-500/40 p-4 flex items-start gap-3">
          <ShieldAlert className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
          <p className="text-xs text-amber-100 leading-relaxed">
            {isUr
              ? 'Item upload karne ke liye pehle Partner Registration mukammal kar ke Admin se verify karwayein.'
              : 'Item uploads unlock as soon as your Partner Registration is verified by Admin.'}
          </p>
        </div>
      )}

      {/* Upload Form */}
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="rounded-2xl bg-[#0B0D13] border border-[#D4AF37]/30 p-5 sm:p-6 space-y-5"
      >
        <div>
          <h2 className="font-display text-xl font-bold text-white">
            {isUr
              ? 'Naya Shadi Jora / Jewellery Upload Karein'
              : 'Upload New Rental / Sale Listing'}
          </h2>
          <p className="text-xs text-slate-300 mt-1">
            {isUr
              ? '6 saaf photos + 15–30s 360° video lazmi hai. Tasaveer par No Face / No Shop Board / No Phone Number.'
              : 'Requires 6 distinct photos + 15–30s 360° video. Strictly No Face, No Shop Board, and No Phone Number.'}
          </p>
        </div>

        {errorMsg && (
          <div className="p-3.5 rounded-xl bg-red-950/60 border border-red-500/45 text-xs font-semibold text-red-200 flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}
        {successMsg && (
          <div className="p-3.5 rounded-xl bg-emerald-950/60 border border-emerald-500/45 text-xs font-semibold text-emerald-200 flex items-start gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{successMsg}</span>
          </div>
        )}

        {/* Sub-category + Locked Official Pricing Preview */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {(
            ['bridal_dress', 'groom_dress', 'bridal_jewellery'] as RentalSubCategory[]
          ).map((sub) => {
            const spec = RENTAL_SUBCATEGORY_PRICING[sub];
            const active = subCategory === sub;
            return (
              <button
                key={sub}
                type="button"
                onClick={() => {
                  setSubCategory(sub);
                  if (sub === 'bridal_jewellery') {
                    setSize('Standard Bridal Set (Free Size)');
                  }
                }}
                className={`p-3.5 rounded-xl border text-left cursor-pointer transition-all ${
                  active
                    ? 'bg-[#D4AF37] text-[#09090B] border-[#D4AF37]'
                    : 'bg-[#131620] text-white border-white/15 hover:border-[#D4AF37]/60'
                }`}
              >
                <p className="text-xs font-extrabold">{spec.titleEn}</p>
                <p
                  className={`mt-1 text-[11px] font-bold tabular-nums ${
                    active ? 'text-[#09090B]' : 'text-[#F4E4B0]'
                  }`}
                >
                  {formatPKR(spec.rentPrice)} Rent + {formatPKR(spec.depositAmount)}{' '}
                  Deposit = {formatPKR(spec.totalUpfront)}
                </p>
                <p
                  className={`text-[11px] tabular-nums ${
                    active ? 'text-[#09090B]/80' : 'text-slate-400'
                  }`}
                >
                  Sale: {formatPKR(spec.salePrice)} · Late:{' '}
                  {formatPKR(spec.lateFeePerDay)}/day
                </p>
              </button>
            );
          })}
        </div>

        {subCategory === 'bridal_jewellery' && (
          <div className="rounded-xl bg-[#D4AF37]/15 border border-[#D4AF37]/50 px-4 py-2.5 text-xs font-extrabold text-[#F4E4B0]">
            {JEWELLERY_MANDATORY_LABEL}
          </div>
        )}

        {/* Structured Attributes (#3) */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-bold text-[#F4E4B0] mb-1.5">
              {isUr ? 'Item Title (English) *' : 'Item Title (English) *'}
            </label>
            <input
              type="text"
              value={titleEn}
              onChange={(e) => setTitleEn(e.target.value)}
              placeholder="e.g. Royal Crimson Zardozi Bridal Lehenga"
              className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-[#131620] border border-white/15 text-sm text-white focus:outline-none focus:border-[#D4AF37]"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-[#F4E4B0] mb-1.5">
              {isUr ? 'Item Title (Roman Urdu) *' : 'Item Title (Roman Urdu) *'}
            </label>
            <input
              type="text"
              value={titleRoman}
              onChange={(e) => setTitleRoman(e.target.value)}
              placeholder="e.g. Shahi Surkh Zardozi Bridal Lehenga"
              className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-[#131620] border border-white/15 text-sm text-white focus:outline-none focus:border-[#D4AF37]"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-[#F4E4B0] mb-1.5">
              {isUr
                ? 'Size (Quick Button Jawab Ke Liye) *'
                : 'Size (Auto-answers Quick Button) *'}
            </label>
            <input
              type="text"
              value={size}
              onChange={(e) => setSize(e.target.value)}
              placeholder="e.g. Medium / Alterable (36-40)"
              className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-[#131620] border border-white/15 text-sm text-white focus:outline-none focus:border-[#D4AF37]"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-[#F4E4B0] mb-1.5">
              {isUr
                ? 'Rang / Colour (Quick Button Jawab) *'
                : 'Colour (Auto-answers Quick Button) *'}
            </label>
            <input
              type="text"
              value={color}
              onChange={(e) => setColor(e.target.value)}
              placeholder="e.g. Deep Maroon & Antique Gold"
              className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-[#131620] border border-white/15 text-sm text-white focus:outline-none focus:border-[#D4AF37]"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-[#F4E4B0] mb-1.5">
              {isUr
                ? 'Delivery Time (Quick Button Jawab) *'
                : 'Delivery Estimate (Quick Button) *'}
            </label>
            <input
              type="text"
              value={deliveryEstimate}
              onChange={(e) => setDeliveryEstimate(e.target.value)}
              placeholder="Same Day / Within 24h in Lahore"
              className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-[#131620] border border-white/15 text-sm text-white focus:outline-none focus:border-[#D4AF37]"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-[#F4E4B0] mb-1.5">
              {isUr
                ? 'Delivery Charges PKR (100% Partner Ko Milegi) *'
                : 'Delivery Fee PKR (100% Partner Share) *'}
            </label>
            <input
              type="number"
              min={0}
              max={50000}
              value={deliveryFee}
              onChange={(e) => setDeliveryFee(e.target.value)}
              className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-[#131620] border border-white/15 text-sm text-white tabular-nums focus:outline-none focus:border-[#D4AF37]"
            />
          </div>
        </div>

        {/* Fulfillment Checkboxes */}
        <div className="rounded-xl bg-[#131620] border border-white/15 p-4 space-y-2">
          <p className="text-xs font-bold text-[#F4E4B0]">
            {isUr
              ? 'Fulfillment Options (Pickup / Delivery Quick Button Jawab) *'
              : 'Fulfillment Options (Auto-answers Pickup / Delivery Quick Button) *'}
          </p>
          <div className="flex flex-wrap gap-4 text-xs text-white">
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={allowDelivery}
                onChange={(e) => setAllowDelivery(e.target.checked)}
                className="w-4 h-4 accent-[#D4AF37]"
              />
              <span>
                {isUr
                  ? 'Partner Delivery (Doorstep Lahore)'
                  : 'Partner Delivery (Doorstep Lahore)'}
              </span>
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={allowSelfPickup}
                onChange={(e) => setAllowSelfPickup(e.target.checked)}
                className="w-4 h-4 accent-[#D4AF37]"
              />
              <span>
                {isUr
                  ? 'Customer Self-Pickup (Video + CNIC + Live Photo)'
                  : 'Customer Self-Pickup (Video + CNIC + Live Photo)'}
              </span>
            </label>
          </div>
        </div>

        {/* Optional Short Descriptions */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-bold text-[#F4E4B0] mb-1.5">
              {isUr ? 'Tafseel (English)' : 'Description (English)'}
            </label>
            <textarea
              rows={2}
              value={descriptionEn}
              onChange={(e) => setDescriptionEn(e.target.value)}
              placeholder="Fabric, hand embroidery, dupatta, or set pieces..."
              className="w-full px-3.5 py-2 rounded-xl bg-[#131620] border border-white/15 text-xs text-white focus:outline-none focus:border-[#D4AF37]"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-[#F4E4B0] mb-1.5">
              {isUr ? 'Tafseel (Roman Urdu)' : 'Description (Roman Urdu)'}
            </label>
            <textarea
              rows={2}
              value={descriptionRoman}
              onChange={(e) => setDescriptionRoman(e.target.value)}
              placeholder="Kapra, kaam, dupatta ya set ki tafseel..."
              className="w-full px-3.5 py-2 rounded-xl bg-[#131620] border border-white/15 text-xs text-white focus:outline-none focus:border-[#D4AF37]"
            />
          </div>
        </div>

        {/* 6 Mandatory Photos */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#D4AF37]">
              {isUr
                ? '6 Lazmi Photos (Watermark Khud Lagega)'
                : '6 Mandatory Photos (Auto-Watermarked)'}
            </h3>
            <span className="text-xs text-slate-400 tabular-nums">
              {Object.keys(photoFiles).length} / 6
            </span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            {PHOTO_SLOTS.map((slot) => {
              const file = photoFiles[slot.key];
              const previewUrl = photoPreviews[slot.key];
              return (
                <div
                  key={slot.key}
                  className={`relative rounded-xl border border-dashed p-3 flex flex-col items-center justify-center text-center gap-1.5 transition-colors overflow-hidden ${
                    file
                      ? 'border-emerald-500/55 bg-emerald-950/20'
                      : 'border-white/20 bg-[#131620] hover:border-[#D4AF37]'
                  }`}
                >
                  {previewUrl ? (
                    <>
                      <button
                        type="button"
                        onClick={() =>
                          setLightbox({
                            url: previewUrl,
                            caption: isUr ? slot.labelUr : slot.labelEn,
                          })
                        }
                        className="relative w-full h-24 rounded-lg overflow-hidden border border-emerald-500/40 cursor-pointer group"
                        aria-label={isUr ? `${slot.labelUr} bara dekhein` : `Preview ${slot.labelEn}`}
                      >
                        <img
                          src={previewUrl}
                          alt={isUr ? slot.labelUr : slot.labelEn}
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                        />
                        <span className="absolute bottom-1 right-1 w-6 h-6 rounded-full bg-black/75 border border-[#D4AF37]/60 text-[#F4E4B0] flex items-center justify-center">
                          <Eye className="w-3.5 h-3.5" />
                        </span>
                      </button>
                      <span className="text-xs font-bold text-white">
                        {isUr ? slot.labelUr : slot.labelEn}
                      </span>
                      <label className="text-[11px] font-bold text-emerald-300 underline underline-offset-2 cursor-pointer">
                        {isUr ? 'Photo badlein' : 'Change photo'}
                        <input
                          type="file"
                          accept="image/*"
                          onChange={(e) =>
                            handlePhotoChange(slot.key, e.target.files?.[0] || null)
                          }
                          className="hidden"
                        />
                      </label>
                    </>
                  ) : (
                    <label className="w-full py-2 flex flex-col items-center justify-center gap-1.5 cursor-pointer">
                      <ImagePlus className="w-5 h-5 text-[#D4AF37]" />
                      <span className="text-xs font-bold text-white">
                        {isUr ? slot.labelUr : slot.labelEn}
                      </span>
                      <span className="text-[11px] text-slate-400">
                        {isUr ? 'Photo chunein' : 'Select photo'}
                      </span>
                      <input
                        type="file"
                        accept="image/*"
                        onChange={(e) =>
                          handlePhotoChange(slot.key, e.target.files?.[0] || null)
                        }
                        className="hidden"
                      />
                    </label>
                  )}
                </div>
              );
            })}
          </div>
          <PhotoLightboxModal
            imageUrl={lightbox?.url || null}
            caption={lightbox?.caption}
            onClose={() => setLightbox(null)}
          />
        </div>

        {/* 1 Mandatory 15-30s Video */}
        <label
          className={`rounded-xl border border-dashed p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 cursor-pointer transition-colors ${
            videoFile && videoDurationSec
              ? 'border-emerald-500/55 bg-emerald-950/20'
              : 'border-[#D4AF37]/40 bg-[#131620] hover:border-[#D4AF37]'
          }`}
        >
          <div className="flex items-center gap-3">
            <Film className="w-6 h-6 text-[#D4AF37] shrink-0" />
            <div>
              <p className="text-xs font-bold text-white">
                {isUr
                  ? '1 Lazmi 360° Video (Sirf 15–30 Seconds) *'
                  : '1 Mandatory 360° Video (Strictly 15–30 Seconds) *'}
              </p>
              <p className="text-[11px] text-slate-400">
                {videoChecking
                  ? isUr
                    ? 'Video duration check ho rahi hai...'
                    : 'Validating video duration...'
                  : videoFile && videoDurationSec
                  ? `${videoFile.name} · Verified ${videoDurationSec}s`
                  : isUr
                  ? 'MP4 / MOV chunein (<= 40MB, 15s se 30s tak)'
                  : 'Select MP4 / MOV (<= 40MB, must be 15s–30s)'}
              </p>
            </div>
          </div>
          <span className="px-3 py-1.5 rounded-lg bg-[#D4AF37] text-[#09090B] text-xs font-extrabold shrink-0">
            {isUr ? 'Video Chunein' : 'Choose Video'}
          </span>
          <input
            type="file"
            accept="video/*"
            onChange={(e) => void handleVideoChange(e.target.files?.[0] || null)}
            className="hidden"
          />
        </label>

        {/* Anti-Leakage Compliance Attestation */}
        <label className="flex items-start gap-3 rounded-xl bg-[#131620] border border-red-500/35 p-4 cursor-pointer">
          <input
            type="checkbox"
            checked={noFaceNoShopConfirmed}
            onChange={(e) => setNoFaceNoShopConfirmed(e.target.checked)}
            className="mt-0.5 w-4 h-4 accent-[#D4AF37]"
          />
          <span className="text-xs text-slate-200 leading-relaxed">
            {isUr
              ? 'Main tasdeeq karta/karti hoon ke tamam 6 photos aur 360° video mein kisi insaan ka chehra (No Face), dukaan ka board (No Shop Board), ya phone number / WhatsApp (No Number) shamil nahi hai.'
              : 'I confirm that all 6 photos and the 360° video contain strictly NO human face, NO shop signboard/logo, and NO phone number, WhatsApp, or social media handles.'}
          </span>
        </label>

        <button
          type="submit"
          disabled={isSubmitting || !isVerifiedPartner}
          className="w-full min-h-[48px] px-5 py-3 rounded-xl bg-[#D4AF37] hover:bg-[#E5C76B] disabled:opacity-50 text-[#09090B] text-sm font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer"
        >
          {isSubmitting && <Loader2 className="w-4 h-4 animate-spin" />}
          <span>
            {isSubmitting
              ? isUr
                ? '6 Photos aur Video Upload Ho Rahe Hain...'
                : 'Uploading 6 Photos & 360° Video...'
              : isUr
              ? 'Item Upload Karein (Admin Tasdeeq Ke Liye)'
              : 'Submit Listing for Admin Compliance Review'}
          </span>
        </button>
      </form>

      {/* Uploaded Inventory */}
      <section className="rounded-2xl bg-[#0B0D13] border border-[#D4AF37]/25 p-5 sm:p-6 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-display text-lg font-bold text-white">
            {isUr ? 'Meri Uploaded Listings' : 'My Uploaded Inventory'}
          </h3>
          <span className="text-xs font-bold text-[#D4AF37] tabular-nums">
            {items.length} {isUr ? 'Items' : 'Items'}
          </span>
        </div>

        {items.length === 0 ? (
          <p className="text-xs text-slate-400">
            {isUr
              ? 'Abhi tak koi shadi jora ya jewellery upload nahi ki gayi.'
              : 'No wedding dress or jewellery listings uploaded yet.'}
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {items.map((item) => (
              <div
                key={item.itemId}
                className="rounded-xl bg-[#131620] border border-white/10 overflow-hidden flex flex-col sm:flex-row"
              >
                <div className="sm:w-36 aspect-[16/10] sm:aspect-auto shrink-0">
                  <RentalWatermarkedPhoto
                    src={item.photos.front}
                    alt={item.titleEn}
                  />
                </div>
                <div className="p-3.5 flex-1 flex flex-col justify-between gap-2">
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-bold uppercase text-[#D4AF37]">
                        {item.subCategory.replace('_', ' ')}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-md text-[10px] font-extrabold ${
                          item.status === 'active'
                            ? 'bg-emerald-500/20 text-emerald-300'
                            : item.status === 'pending_admin_review'
                            ? 'bg-amber-500/20 text-amber-300'
                            : 'bg-white/10 text-slate-300'
                        }`}
                      >
                        {item.status}
                      </span>
                    </div>
                    <h4 className="text-sm font-bold text-white mt-1">
                      {isUr ? item.titleRoman : item.titleEn}
                    </h4>
                    <p className="text-[11px] text-slate-300 mt-0.5 tabular-nums">
                      <Tag className="w-3 h-3 inline mr-1 text-[#D4AF37]" />
                      {formatPKR(item.rentPrice)} Rent ·{' '}
                      {formatPKR(item.depositAmount)} Deposit ·{' '}
                      {item.videoDurationSec}s video
                    </p>
                    <p className="text-[11px] text-slate-400 mt-0.5">
                      Size: {item.size} · {item.color}
                    </p>
                  </div>

                  {item.mediaComplianceVerified &&
                    (item.status === 'active' || item.status === 'inactive') && (
                      <button
                        type="button"
                        disabled={togglingItemId === item.itemId}
                        onClick={() => void handleToggleVisibility(item)}
                        className="min-h-[34px] px-3 py-1 rounded-lg border border-[#D4AF37]/35 hover:bg-[#D4AF37]/10 text-xs font-bold text-[#F4E4B0] inline-flex items-center gap-1.5 cursor-pointer self-start"
                      >
                        {item.status === 'active' ? (
                          <>
                            <EyeOff className="w-3.5 h-3.5" />
                            <span>{isUr ? 'Pause Karein' : 'Set Inactive'}</span>
                          </>
                        ) : (
                          <>
                            <Eye className="w-3.5 h-3.5" />
                            <span>{isUr ? 'Live Karein' : 'Activate Listing'}</span>
                          </>
                        )}
                      </button>
                    )}

                  {!item.mediaComplianceVerified && (
                    <span className="inline-flex items-center gap-1 text-[11px] text-amber-300">
                      <Clock className="w-3 h-3" />
                      {isUr
                        ? 'Admin compliance check baqi hai'
                        : 'Awaiting Admin media approval'}
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
