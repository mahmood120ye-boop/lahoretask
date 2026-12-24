import React, { useState } from 'react';
import {
  Camera,
  CheckCircle2,
  CreditCard,
  Loader2,
  ShieldCheck,
  Upload,
  X,
  XCircle,
} from 'lucide-react';
import { submitCustomerKyc, uploadRentalKycFile } from '../../services/rentalService';
import { LanguageMode, UserProfile } from '../../types';
import { CustomerKyc } from '../../types/rental';

interface CustomerKycModalProps {
  isOpen: boolean;
  user: UserProfile;
  existingKyc: CustomerKyc | null;
  language: LanguageMode;
  onClose: () => void;
}

export const CustomerKycModal: React.FC<CustomerKycModalProps> = ({
  isOpen,
  user,
  existingKyc,
  language,
  onClose,
}) => {
  const isUr = language === 'ur';
  const [fullName, setFullName] = useState(existingKyc?.fullName || user.fullName || '');
  const [phone, setPhone] = useState(existingKyc?.phone || user.phone || '');
  const [cnicNumber, setCnicNumber] = useState(existingKyc?.cnicNumber || '');
  const [cnicFrontFile, setCnicFrontFile] = useState<File | null>(null);
  const [cnicBackFile, setCnicBackFile] = useState<File | null>(null);
  const [liveSelfieFile, setLiveSelfieFile] = useState<File | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [submittedOk, setSubmittedOk] = useState(false);

  if (!isOpen) return null;

  const isVerified = existingKyc?.kycStatus === 'verified';
  const isPending = existingKyc?.kycStatus === 'pending_verification';
  const isRejected = existingKyc?.kycStatus === 'rejected';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    const cleanCnicDigits = cnicNumber.replace(/\D/g, '');
    if (fullName.trim().length < 2) {
      setErrorMsg(isUr ? 'Poora naam likhein.' : 'Please enter your full name.');
      return;
    }
    if (cleanCnicDigits.length !== 13) {
      setErrorMsg(
        isUr
          ? '13 hindson wala sahih CNIC number likhein (maslan 35202-1234567-1).'
          : 'Please enter a valid 13-digit CNIC number (e.g. 35202-1234567-1).'
      );
      return;
    }

    const needFront = !cnicFrontFile && !existingKyc?.cnicFrontUrl;
    const needBack = !cnicBackFile && !existingKyc?.cnicBackUrl;
    const needSelfie = !liveSelfieFile && !existingKyc?.liveSelfieUrl;

    if (needFront || needBack || needSelfie) {
      setErrorMsg(
        isUr
          ? 'CNIC Front, CNIC Back aur 1 Live Photo upload karna lazmi hai.'
          : 'CNIC Front, CNIC Back, and 1 Live Photo are all mandatory.'
      );
      return;
    }

    setIsSubmitting(true);
    try {
      const [cnicFrontUrl, cnicBackUrl, liveSelfieUrl] = await Promise.all([
        cnicFrontFile
          ? uploadRentalKycFile(user.id, 'cnicFront', cnicFrontFile, language)
          : Promise.resolve(existingKyc?.cnicFrontUrl || ''),
        cnicBackFile
          ? uploadRentalKycFile(user.id, 'cnicBack', cnicBackFile, language)
          : Promise.resolve(existingKyc?.cnicBackUrl || ''),
        liveSelfieFile
          ? uploadRentalKycFile(user.id, 'liveSelfie', liveSelfieFile, language)
          : Promise.resolve(existingKyc?.liveSelfieUrl || ''),
      ]);

      await submitCustomerKyc({
        userId: user.id,
        fullName,
        phone,
        cnicNumber,
        cnicFrontUrl,
        cnicBackUrl,
        liveSelfieUrl,
        isUpdate: Boolean(existingKyc),
      });

      setSubmittedOk(true);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : isUr
          ? 'KYC save nahi ho saki. Dobara koshish karein.'
          : 'Could not submit KYC. Please try again.'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label={isUr ? 'Customer KYC Tasdeeq' : 'Customer KYC Verification'}
    >
      <div className="w-full max-w-lg rounded-2xl bg-[#0B0D13] border border-[#D4AF37]/45 text-white shadow-2xl overflow-hidden my-auto">
        <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between gap-3 bg-[#131620]">
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="w-5 h-5 text-[#D4AF37]" />
            <div>
              <h2 className="font-display text-lg font-bold text-white">
                {isUr ? 'Customer KYC Tasdeeq' : 'Customer KYC Verification'}
              </h2>
              <p className="text-xs text-slate-400">
                {isUr
                  ? 'Book Now kholne ke liye CNIC aur Live Photo zaroori hai.'
                  : 'CNIC + Live Photo mandatory to unlock Book Now.'}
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

        <div className="p-5 space-y-4 max-h-[82vh] overflow-y-auto">
          {isVerified && (
            <div className="rounded-xl bg-emerald-950/60 border border-emerald-500/45 p-4 flex items-start gap-3">
              <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
              <div className="text-sm">
                <p className="font-bold text-emerald-300">
                  {isUr ? 'Aapki KYC Tasdeeq Shuda Hai!' : 'Your KYC is Verified!'}
                </p>
                <p className="text-xs text-emerald-100/80 mt-0.5">
                  {isUr
                    ? 'Book Now unlock ho chuka hai. Ab aap Bridal Dress, Groom Dress ya Jewellery book kar sakte hain.'
                    : 'Book Now is unlocked. You can now rent or buy any item with escrow protection.'}
                </p>
              </div>
            </div>
          )}

          {isPending && (
            <div className="rounded-xl bg-[#D4AF37]/15 border border-[#D4AF37]/45 p-4 text-sm">
              <p className="font-bold text-[#F4E4B0]">
                {isUr ? 'KYC Admin Review Mein Hai' : 'KYC Under Admin Review'}
              </p>
              <p className="text-xs text-slate-300 mt-1">
                {isUr
                  ? 'Admin jald aapki CNIC aur Live Photo tasdeeq karega. Tasdeeq ke baad Book Now khul jayega.'
                  : 'Admin is reviewing your CNIC and Live Photo. Book Now unlocks automatically once verified.'}
              </p>
            </div>
          )}

          {isRejected && (
            <div className="rounded-xl bg-red-950/60 border border-red-500/45 p-4 flex items-start gap-3">
              <XCircle className="w-5 h-5 text-red-400 shrink-0 mt-0.5" />
              <div className="text-sm">
                <p className="font-bold text-red-300">
                  {isUr ? 'KYC Dubara Jama Karein' : 'KYC Needs Resubmission'}
                </p>
                <p className="text-xs text-red-200 mt-0.5">
                  {existingKyc?.rejectReason ||
                    (isUr
                      ? 'Tasaveer wazeh nahi thin. Saaf photos dobara upload karein.'
                      : 'Photos were unclear. Please upload clear CNIC and Live Selfie.')}
                </p>
              </div>
            </div>
          )}

          {submittedOk && (
            <div className="rounded-xl bg-emerald-950/60 border border-emerald-500/45 p-4 text-sm text-emerald-200">
              {isUr
                ? 'Aapki KYC darkhwast save ho gayi! Admin tasdeeq ke baad Book Now khul jayega.'
                : 'KYC submitted successfully! Book Now unlocks as soon as Admin approves your verification.'}
            </div>
          )}

          {errorMsg && (
            <div className="rounded-xl bg-red-950/70 border border-red-500/45 p-3 text-xs text-red-200">
              {errorMsg}
            </div>
          )}

          {!isVerified && (
            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  {isUr ? 'Poora Naam (CNIC ke mutabiq)' : 'Full Name (as per CNIC)'} *
                </label>
                <input
                  type="text"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  maxLength={80}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#131620] border border-white/15 focus:border-[#D4AF37] text-sm text-white focus:outline-none"
                  placeholder={isUr ? 'Maslan Ayesha Khan' : 'e.g. Ayesha Khan'}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    {isUr ? 'CNIC Number (13 Hindse)' : 'CNIC Number (13 Digits)'} *
                  </label>
                  <input
                    type="text"
                    value={cnicNumber}
                    onChange={(e) => setCnicNumber(e.target.value)}
                    maxLength={20}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#131620] border border-white/15 focus:border-[#D4AF37] text-sm text-white tabular-nums focus:outline-none"
                    placeholder="35202-1234567-1"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    {isUr ? 'Mobile Number' : 'Phone Number'}
                  </label>
                  <input
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    maxLength={20}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#131620] border border-white/15 focus:border-[#D4AF37] text-sm text-white tabular-nums focus:outline-none"
                    placeholder="0300-1234567"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <label className="rounded-xl bg-[#131620] border border-dashed border-[#D4AF37]/45 p-3 text-center cursor-pointer hover:border-[#D4AF37] transition-colors">
                  <CreditCard className="w-5 h-5 text-[#D4AF37] mx-auto mb-1.5" />
                  <span className="block text-xs font-bold text-white">
                    {isUr ? 'CNIC Front' : 'CNIC Front'} *
                  </span>
                  <span className="block text-[11px] text-slate-400 mt-0.5 truncate">
                    {cnicFrontFile
                      ? cnicFrontFile.name
                      : existingKyc?.cnicFrontUrl
                      ? isUr
                        ? 'Upload Shuda ✓'
                        : 'Uploaded ✓'
                      : isUr
                      ? 'Tasveer Chunein'
                      : 'Choose Photo'}
                  </span>
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => setCnicFrontFile(e.target.files?.[0] || null)}
                  />
                </label>

                <label className="rounded-xl bg-[#131620] border border-dashed border-[#D4AF37]/45 p-3 text-center cursor-pointer hover:border-[#D4AF37] transition-colors">
                  <Upload className="w-5 h-5 text-[#D4AF37] mx-auto mb-1.5" />
                  <span className="block text-xs font-bold text-white">
                    {isUr ? 'CNIC Back' : 'CNIC Back'} *
                  </span>
                  <span className="block text-[11px] text-slate-400 mt-0.5 truncate">
                    {cnicBackFile
                      ? cnicBackFile.name
                      : existingKyc?.cnicBackUrl
                      ? isUr
                        ? 'Upload Shuda ✓'
                        : 'Uploaded ✓'
                      : isUr
                      ? 'Tasveer Chunein'
                      : 'Choose Photo'}
                  </span>
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => setCnicBackFile(e.target.files?.[0] || null)}
                  />
                </label>

                <label className="rounded-xl bg-[#131620] border border-dashed border-emerald-500/50 p-3 text-center cursor-pointer hover:border-emerald-400 transition-colors">
                  <Camera className="w-5 h-5 text-emerald-400 mx-auto mb-1.5" />
                  <span className="block text-xs font-bold text-white">
                    {isUr ? '1 Live Photo' : '1 Live Photo'} *
                  </span>
                  <span className="block text-[11px] text-slate-400 mt-0.5 truncate">
                    {liveSelfieFile
                      ? liveSelfieFile.name
                      : existingKyc?.liveSelfieUrl
                      ? isUr
                        ? 'Upload Shuda ✓'
                        : 'Uploaded ✓'
                      : isUr
                      ? 'Selfie Lein'
                      : 'Take Selfie'}
                  </span>
                  <input
                    type="file"
                    accept="image/*"
                    capture="user"
                    className="hidden"
                    onChange={(e) => setLiveSelfieFile(e.target.files?.[0] || null)}
                  />
                </label>
              </div>

              <button
                type="submit"
                disabled={isSubmitting}
                className="w-full min-h-[46px] rounded-xl bg-[#D4AF37] hover:bg-[#E5C76B] text-[#09090B] text-sm font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
              >
                {isSubmitting && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>
                  {isSubmitting
                    ? isUr
                      ? 'Upload aur Save Ho Raha Hai...'
                      : 'Uploading & Submitting...'
                    : existingKyc
                    ? isUr
                      ? 'KYC Update Karein'
                      : 'Update KYC Submission'
                    : isUr
                    ? 'KYC Tasdeeq Ke Liye Bhejein'
                    : 'Submit KYC for Verification'}
                </span>
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
