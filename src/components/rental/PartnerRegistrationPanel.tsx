import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Clock,
  CreditCard,
  Eye,
  FileCheck,
  Loader2,
  ShieldCheck,
  Upload,
  Wallet,
} from 'lucide-react';
import {
  registerOrUpdateRentalPartner,
  RENTAL_PARTNER_TERMS_VERSION,
  uploadRentalPartnerKycFile,
} from '../../services/rentalPartnerService';
import { LanguageMode, UserProfile } from '../../types';
import {
  RENTAL_INSPECTION_WINDOW_HOURS,
  RENTAL_LAUNCH_BOOKINGS_PER_PARTNER_CAP,
  RentalPartner,
} from '../../types/rental';
import { PhotoLightboxModal } from '../PhotoLightboxModal';

interface PartnerRegistrationPanelProps {
  user: UserProfile;
  partner: RentalPartner | null;
  language: LanguageMode;
  onRegistered?: () => void;
}

export const PartnerRegistrationPanel: React.FC<PartnerRegistrationPanelProps> = ({
  user,
  partner,
  language,
  onRegistered,
}) => {
  const isUr = language === 'ur';

  const [ownerName, setOwnerName] = useState(
    partner?.ownerName || user.fullName || ''
  );
  const [phone, setPhone] = useState(partner?.phone || user.phone || '');
  const [cnicNumber, setCnicNumber] = useState(partner?.cnicNumber || '');
  const [ntnNumber, setNtnNumber] = useState(partner?.ntnNumber || '');
  const [payoutAccount, setPayoutAccount] = useState(
    partner?.payoutAccount || ''
  );

  const [cnicFrontFile, setCnicFrontFile] = useState<File | null>(null);
  const [cnicBackFile, setCnicBackFile] = useState<File | null>(null);
  const [selfieFile, setSelfieFile] = useState<File | null>(null);
  const [previews, setPreviews] = useState<{
    front?: string;
    back?: string;
    selfie?: string;
  }>({});
  const [lightbox, setLightbox] = useState<{ url: string; caption?: string } | null>(null);

  useEffect(() => {
    const next: { front?: string; back?: string; selfie?: string } = {};
    if (cnicFrontFile) next.front = URL.createObjectURL(cnicFrontFile);
    if (cnicBackFile) next.back = URL.createObjectURL(cnicBackFile);
    if (selfieFile) next.selfie = URL.createObjectURL(selfieFile);
    setPreviews(next);
    return () => {
      Object.values(next).forEach((u) => {
        if (u) URL.revokeObjectURL(u);
      });
    };
  }, [cnicFrontFile, cnicBackFile, selfieFile]);
  const [termsAccepted, setTermsAccepted] = useState(
    Boolean(partner?.termsAcceptedAt)
  );

  const [isSaving, setIsSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [savedNotice, setSavedNotice] = useState(false);

  const isVerified = partner?.verificationStatus === 'verified';
  const isPending = partner?.verificationStatus === 'pending';
  const isRejected = partner?.verificationStatus === 'rejected';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSavedNotice(false);

    if (ownerName.trim().length < 2) {
      setErrorMsg(
        isUr
          ? 'Malik ya shop representative ka poora naam likhein.'
          : 'Please enter owner full name (at least 2 characters).'
      );
      return;
    }

    const cnicDigits = cnicNumber.replace(/\D/g, '');
    if (cnicDigits.length !== 13) {
      setErrorMsg(
        isUr
          ? '13 hindson ka sahi CNIC number darj karein (maslan 35202-1234567-1).'
          : 'Please enter a valid 13-digit CNIC number (e.g., 35202-1234567-1).'
      );
      return;
    }

    if (payoutAccount.trim().length < 6) {
      setErrorMsg(
        isUr
          ? 'JazzCash, Easypaisa ya Bank IBAN payout account likhein.'
          : 'Please enter a valid JazzCash, Easypaisa, or Bank IBAN payout account.'
      );
      return;
    }

    if (!partner && (!cnicFrontFile || !cnicBackFile || !selfieFile)) {
      setErrorMsg(
        isUr
          ? 'CNIC Front, CNIC Back aur Partner ki Live Selfie upload karna zaroori hai.'
          : 'CNIC Front, CNIC Back, and Partner Selfie photos are required.'
      );
      return;
    }

    if (!termsAccepted) {
      setErrorMsg(
        isUr
          ? 'Aage barhne ke liye LahoreTask Partner Terms aur Commission rules qubool karein.'
          : 'You must accept the Partner Commission, Inspection & Video rules to continue.'
      );
      return;
    }

    setIsSaving(true);
    try {
      const [cnicFrontUrl, cnicBackUrl, selfieUrl] = await Promise.all([
        cnicFrontFile
          ? uploadRentalPartnerKycFile(
              user.id,
              'cnicFront',
              cnicFrontFile,
              language
            )
          : Promise.resolve(partner?.cnicFrontUrl || ''),
        cnicBackFile
          ? uploadRentalPartnerKycFile(
              user.id,
              'cnicBack',
              cnicBackFile,
              language
            )
          : Promise.resolve(partner?.cnicBackUrl || ''),
        selfieFile
          ? uploadRentalPartnerKycFile(user.id, 'selfie', selfieFile, language)
          : Promise.resolve(partner?.selfieUrl || ''),
      ]);

      await registerOrUpdateRentalPartner({
        partnerUid: user.id,
        ownerName,
        phone,
        cnicNumber,
        ntnNumber,
        cnicFrontUrl,
        cnicBackUrl,
        selfieUrl,
        payoutAccount,
        existingPartner: partner,
      });

      setSavedNotice(true);
      onRegistered?.();
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : isUr
          ? 'Partner registration save nahi ho saki.'
          : 'Unable to submit partner registration.'
      );
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Status Banner */}
      {isVerified ? (
        <div className="rounded-2xl bg-emerald-950/50 border border-emerald-500/45 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <CheckCircle2 className="w-6 h-6 text-emerald-400 shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-extrabold text-emerald-300">
                {isUr
                  ? 'Tasdeeq Shuda Shadi Rental Shop Partner'
                  : 'Verified Wedding Rental Shop Partner'}
              </p>
              <p className="text-xs text-slate-300 mt-0.5">
                {isUr
                  ? `Internal Partner Code: ${partner.internalPartnerCode} · Terms ${partner.termsVersion} Qubool Shuda`
                  : `Internal Partner Code: ${partner.internalPartnerCode} · Terms ${partner.termsVersion} Accepted`}
              </p>
            </div>
          </div>
          <span className="px-3 py-1.5 rounded-xl bg-emerald-500/20 border border-emerald-400/40 text-xs font-extrabold text-emerald-200 tabular-nums shrink-0">
            {isUr
              ? 'Rent: 85% Payout · Sale: 90% Payout'
              : 'Rent: 85% Payout · Sale: 90% Payout'}
          </span>
        </div>
      ) : isRejected ? (
        <div className="rounded-2xl bg-red-950/50 border border-red-500/45 p-5 flex items-start gap-3">
          <AlertTriangle className="w-6 h-6 text-red-400 shrink-0 mt-0.5" />
          <div>
            <p className="text-sm font-extrabold text-red-300">
              {isUr
                ? 'Darkhwast Mustarad — Dobara Documents Upload Karein'
                : 'Application Rejected — Please Re-Submit'}
            </p>
            <p className="text-xs text-red-200 mt-1">
              {partner?.rejectReason ||
                (isUr
                  ? 'CNIC, NTN ya Selfie saaf upload karein.'
                  : 'Please upload clear CNIC, Selfie, and valid Payout details.')}
            </p>
          </div>
        </div>
      ) : isPending ? (
        <div className="rounded-2xl bg-amber-950/40 border border-amber-500/40 p-5 flex items-start gap-3">
          <Clock className="w-6 h-6 text-amber-400 shrink-0 mt-0.5" />
          <div>
            <p className="text-sm font-extrabold text-amber-300">
              {isUr
                ? 'Admin Tasdeeq Ke Intizar Mein'
                : 'Pending Admin Verification'}
            </p>
            <p className="text-xs text-slate-300 mt-1">
              {isUr
                ? `Aapka code ${partner?.internalPartnerCode} ban gaya hai. Admin ki manzoori ke baad aap items upload aur orders handle kar sakeinge.`
                : `Your partner profile (${partner?.internalPartnerCode}) is queued for Admin review. Once verified, item upload and orders unlock automatically.`}
            </p>
          </div>
        </div>
      ) : (
        <div className="rounded-2xl bg-[#131620] border border-[#D4AF37]/35 p-5 flex items-start gap-3">
          <ShieldCheck className="w-6 h-6 text-[#D4AF37] shrink-0 mt-0.5" />
          <div>
            <p className="text-sm font-extrabold text-[#F4E4B0]">
              {isUr
                ? 'Shop Partner Registration — Pehla Qadam'
                : 'Shop Partner Onboarding — Step 1'}
            </p>
            <p className="text-xs text-slate-300 mt-1">
              {isUr
                ? 'Bridal Dress, Groom Dress aur 1 Carat Gold Plated Look Jewellery list karne ke liye CNIC, NTN (ikhtiyari), Selfie aur Payout Account darj karein.'
                : 'Register with CNIC, optional NTN, Live Selfie, and Payout Account to sell & rent Bridal Dresses, Groom Dresses, and 1 Carat Gold Plated Look Jewellery.'}
            </p>
          </div>
        </div>
      )}

      {/* Terms & Commission Policy Card (#4 Accept Terms) */}
      <section className="rounded-2xl bg-[#0B0D13] border border-[#D4AF37]/30 p-5 sm:p-6 space-y-4">
        <div className="flex items-center gap-2">
          <FileCheck className="w-5 h-5 text-[#D4AF37]" />
          <h2 className="font-display text-lg font-bold text-white">
            {isUr
              ? 'LahoreTask Partner Commission aur Escrow Qawaneen'
              : 'Partner Commission, Inspection & Video Rules'}
          </h2>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <div className="rounded-xl bg-[#131620] border border-[#D4AF37]/30 p-3.5">
            <span className="block text-slate-400">
              {isUr ? 'Wedding Rent Commission' : 'Wedding Rent Commission'}
            </span>
            <span className="mt-1 block text-base font-extrabold text-emerald-400">
              {isUr ? '15% Fee · 85% Payout' : '15% Fee · 85% Payout'}
            </span>
            <span className="mt-0.5 block text-[11px] text-slate-400">
              {isUr
                ? 'Pehli booking se flat 85% Partner Payout'
                : 'Flat 85% Partner Payout from booking #1'}
            </span>
          </div>

          <div className="rounded-xl bg-[#131620] border border-white/10 p-3.5">
            <span className="block text-slate-400">
              {isUr ? 'Wedding Sale Commission' : 'Wedding Sale Commission'}
            </span>
            <span className="mt-1 block text-base font-extrabold text-[#F4E4B0]">
              {isUr ? '10% Fee · 90% Payout' : '10% Fee · 90% Payout'}
            </span>
            <span className="mt-0.5 block text-[11px] text-slate-400">
              {isUr
                ? 'Deposit par 0% · 100% refundable'
                : '0% on Deposit · 100% Delivery to Partner'}
            </span>
          </div>

          <div className="rounded-xl bg-[#131620] border border-white/10 p-3.5">
            <span className="block text-slate-400">
              {isUr ? '6 Ghante Inspection Window' : '6-Hour Inspection Window'}
            </span>
            <span className="mt-1 block text-base font-extrabold text-white">
              {isUr
                ? `${RENTAL_INSPECTION_WINDOW_HOURS} Ghante Wapisi Jaanch`
                : `${RENTAL_INSPECTION_WINDOW_HOURS}h Return Check`}
            </span>
            <span className="mt-0.5 block text-[11px] text-slate-400">
              {isUr
                ? 'Waqt guzarne par khud auto-approve ho jata hai'
                : 'Auto-approves refund if partner does not respond'}
            </span>
          </div>

          <div className="rounded-xl bg-[#131620] border border-white/10 p-3.5">
            <span className="block text-slate-400">
              {isUr ? 'Video aur No-Leakage Qanoon' : 'Video & Anti-Leakage Rule'}
            </span>
            <span className="mt-1 block text-base font-extrabold text-white">
              {isUr ? 'Dispatch + Pickup Video' : 'Dispatch + Pickup Video'}
            </span>
            <span className="mt-0.5 block text-[11px] text-slate-400">
              {isUr
                ? 'Listings par No Face / No Shop Board / No Number'
                : 'Strictly No Face / No Shop Board / No Number'}
            </span>
          </div>
        </div>
      </section>

      {/* Registration Form */}
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="rounded-2xl bg-[#0B0D13] border border-[#D4AF37]/30 p-5 sm:p-6 space-y-5"
      >
        <h2 className="font-display text-lg font-bold text-white">
          {isUr
            ? 'Partner Tasdeeq aur Payout Tafseelat'
            : 'Partner Verification & Payout Form'}
        </h2>

        {errorMsg && (
          <div className="p-3.5 rounded-xl bg-red-950/60 border border-red-500/45 text-xs font-semibold text-red-200">
            {errorMsg}
          </div>
        )}
        {savedNotice && (
          <div className="p-3.5 rounded-xl bg-emerald-950/60 border border-emerald-500/45 text-xs font-semibold text-emerald-200">
            {isUr
              ? 'Partner darkhwast save ho gayi hai! Admin tasdeeq ke baad dashboard khul jayega.'
              : 'Partner registration submitted! Admin verification is in progress.'}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-bold text-[#F4E4B0] mb-1.5">
              {isUr ? 'Malik Ka Poora Naam *' : 'Owner Full Name *'}
            </label>
            <input
              type="text"
              value={ownerName}
              onChange={(e) => setOwnerName(e.target.value)}
              disabled={isVerified}
              placeholder={isUr ? 'Maslan: Bilal Ahmed' : 'e.g. Bilal Ahmed'}
              className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-[#131620] border border-white/15 text-sm text-white focus:outline-none focus:border-[#D4AF37] disabled:opacity-60"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-[#F4E4B0] mb-1.5">
              {isUr ? 'Mobile Number *' : 'Mobile Number *'}
            </label>
            <input
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              disabled={isVerified}
              placeholder="03XX-XXXXXXX"
              className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-[#131620] border border-white/15 text-sm text-white tabular-nums focus:outline-none focus:border-[#D4AF37] disabled:opacity-60"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-[#F4E4B0] mb-1.5">
              <span className="inline-flex items-center gap-1.5">
                <CreditCard className="w-3.5 h-3.5 text-[#D4AF37]" />
                <span>{isUr ? 'CNIC Number (13 Hindse) *' : 'CNIC Number (13 Digits) *'}</span>
              </span>
            </label>
            <input
              type="text"
              value={cnicNumber}
              onChange={(e) => setCnicNumber(e.target.value)}
              disabled={isVerified}
              placeholder="35202-1234567-1"
              className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-[#131620] border border-white/15 text-sm text-white tabular-nums focus:outline-none focus:border-[#D4AF37] disabled:opacity-60"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-[#F4E4B0] mb-1.5">
              {isUr
                ? 'NTN Number (Ikhtiyari — Agar Hai)'
                : 'NTN Number (Optional)'}
            </label>
            <input
              type="text"
              value={ntnNumber}
              onChange={(e) => setNtnNumber(e.target.value)}
              disabled={isVerified}
              placeholder="e.g. 4123456-7"
              className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-[#131620] border border-white/15 text-sm text-white tabular-nums focus:outline-none focus:border-[#D4AF37] disabled:opacity-60"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-bold text-[#F4E4B0] mb-1.5">
            <span className="inline-flex items-center gap-1.5">
              <Wallet className="w-3.5 h-3.5 text-[#D4AF37]" />
              <span>
                {isUr
                  ? 'Payout Account (JazzCash / Easypaisa / Bank IBAN) *'
                  : 'Payout Account (JazzCash / Easypaisa / Bank IBAN) *'}
              </span>
            </span>
          </label>
          <input
            type="text"
            value={payoutAccount}
            onChange={(e) => setPayoutAccount(e.target.value)}
            disabled={isVerified}
            placeholder={
              isUr
                ? 'Maslan: JazzCash 0300-1234567 ya Meezan IBAN'
                : 'e.g. JazzCash 0300-1234567 or Bank IBAN'
            }
            className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-[#131620] border border-white/15 text-sm text-white focus:outline-none focus:border-[#D4AF37] disabled:opacity-60"
          />
        </div>

        {/* 3 KYC Photo Uploads */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          {[
            {
              key: 'front' as const,
              label: isUr ? 'CNIC Front Photo *' : 'CNIC Front Photo *',
              file: cnicFrontFile,
              previewUrl: previews.front || partner?.cnicFrontUrl,
              onSelect: setCnicFrontFile,
              icon: Upload,
            },
            {
              key: 'back' as const,
              label: isUr ? 'CNIC Back Photo *' : 'CNIC Back Photo *',
              file: cnicBackFile,
              previewUrl: previews.back || partner?.cnicBackUrl,
              onSelect: setCnicBackFile,
              icon: Upload,
            },
            {
              key: 'selfie' as const,
              label: isUr ? 'Partner Live Selfie *' : 'Partner Live Selfie *',
              file: selfieFile,
              previewUrl: previews.selfie || partner?.selfieUrl,
              onSelect: setSelfieFile,
              icon: Camera,
            },
          ].map((slot) => {
            const Icon = slot.icon;
            return (
              <div
                key={slot.key}
                className={`rounded-xl border border-dashed p-3.5 flex flex-col items-center justify-center text-center gap-2 transition-colors ${
                  isVerified
                    ? 'border-emerald-500/40 bg-emerald-950/20'
                    : slot.previewUrl
                    ? 'border-[#D4AF37]/60 bg-[#131620]'
                    : 'border-white/25 bg-[#131620] hover:border-[#D4AF37]'
                }`}
              >
                {slot.previewUrl ? (
                  <>
                    <button
                      type="button"
                      onClick={() =>
                        setLightbox({
                          url: slot.previewUrl || '',
                          caption: slot.label,
                        })
                      }
                      className="relative w-full h-24 rounded-lg overflow-hidden border border-[#D4AF37]/40 cursor-pointer group"
                      aria-label={isUr ? `${slot.label} bara dekhein` : `Preview ${slot.label}`}
                    >
                      <img
                        src={slot.previewUrl}
                        alt={slot.label}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                      />
                      <span className="absolute bottom-1 right-1 w-6 h-6 rounded-full bg-black/75 border border-[#D4AF37]/60 text-[#F4E4B0] flex items-center justify-center">
                        <Eye className="w-3.5 h-3.5" />
                      </span>
                    </button>
                    <span className="text-xs font-bold text-white">{slot.label}</span>
                    {!isVerified && (
                      <label className="text-[11px] font-bold text-[#F4E4B0] underline underline-offset-2 cursor-pointer">
                        {isUr ? 'Photo badlein' : 'Change photo'}
                        <input
                          type="file"
                          accept="image/*"
                          capture={slot.key === 'selfie' ? 'user' : undefined}
                          onChange={(e) => slot.onSelect(e.target.files?.[0] || null)}
                          className="hidden"
                        />
                      </label>
                    )}
                  </>
                ) : (
                  <label className="w-full py-2 flex flex-col items-center justify-center gap-2 cursor-pointer">
                    <Icon className="w-5 h-5 text-[#D4AF37]" />
                    <span className="text-xs font-bold text-white">{slot.label}</span>
                    <span className="text-[11px] text-slate-300">
                      {isUr ? 'Photo chunein (<= 5MB)' : 'Tap to select (<= 5MB)'}
                    </span>
                    {!isVerified && (
                      <input
                        type="file"
                        accept="image/*"
                        capture={slot.key === 'selfie' ? 'user' : undefined}
                        onChange={(e) => slot.onSelect(e.target.files?.[0] || null)}
                        className="hidden"
                      />
                    )}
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

        {/* Mandatory Terms Acceptance */}
        <label className="flex items-start gap-3 rounded-xl bg-[#131620] border border-[#D4AF37]/35 p-4 cursor-pointer">
          <input
            type="checkbox"
            checked={termsAccepted}
            disabled={isVerified}
            onChange={(e) => setTermsAccepted(e.target.checked)}
            className="mt-0.5 w-4 h-4 accent-[#D4AF37]"
          />
          <span className="text-xs text-slate-200 leading-relaxed">
            {isUr
              ? 'Main qubool karta/karti hoon ke Wedding Rent par 15% Platform Fee (85% Partner Payout), Sale par 10% Platform Fee (90% Partner Payout), aur Refundable Deposit par 0% Commission (100% customer refund) lagu hoga. Delivery 100% Partner ki hai, aur 6h Inspection + Dispatch/Pickup Video + No Face/Shop/Number rules ki mukammal pabandi karunga.'
              : 'I accept the LahoreTask Rental Terms: 15% Rent Platform Fee (85% Partner Payout), 10% Sale Platform Fee (90% Partner Payout), 0% Commission on Refundable Deposit (100% refundable to customer), 100% Delivery to Partner, 6h Inspection auto-approval window, mandatory Dispatch/Self-Pickup verification videos, and strictly No Face / No Shop Board / No Phone Number on listings.'}
          </span>
        </label>

        {!isVerified && (
          <button
            type="submit"
            disabled={isSaving}
            className="w-full min-h-[48px] px-5 py-3 rounded-xl bg-[#D4AF37] hover:bg-[#E5C76B] disabled:opacity-60 text-[#09090B] text-sm font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer"
          >
            {isSaving && <Loader2 className="w-4 h-4 animate-spin" />}
            <span>
              {isSaving
                ? isUr
                  ? 'Upload aur Save Ho Raha Hai...'
                  : 'Uploading & Saving...'
                : partner
                ? isUr
                  ? 'Tasdeeq Ke Liye Dobara Bhejein'
                  : 'Update & Re-Submit for Verification'
                : isUr
                ? 'Terms Qubool Karein aur Submit Karein'
                : 'Accept Terms & Submit Registration'}
            </span>
          </button>
        )}
      </form>
    </div>
  );
};
