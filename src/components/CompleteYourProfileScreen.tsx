import React, { useState } from 'react';
import { Check, Loader2, LogOut, Phone, ShieldCheck, User } from 'lucide-react';
import { LanguageMode, UserProfile } from '../types';
import { ActiveSessionRole, parseValidPkMobile03 } from '../utils/authSession';
import { playErrorBeep } from '../utils/sound';
import { BrandLogo } from './BrandLogo';

interface CompleteYourProfileScreenProps {
  user: UserProfile;
  googleDisplayName?: string;
  googleEmail?: string;
  googlePhotoUrl?: string;
  role: ActiveSessionRole;
  language?: LanguageMode;
  onSave: (payload: { fullName: string; phone: string }) => Promise<void>;
  onSignOut: () => Promise<void>;
}

export const CompleteYourProfileScreen: React.FC<CompleteYourProfileScreenProps> = ({
  user,
  googleDisplayName = '',
  googleEmail = '',
  googlePhotoUrl = '',
  role,
  language = 'en',
  onSave,
  onSignOut,
}) => {
  const isUr = language === 'ur';
  const initialName = (user.fullName || googleDisplayName || '').trim();
  const displayEmail = (user.email || googleEmail || '').trim();
  const displayPhoto = (user.avatarUrl || googlePhotoUrl || '').trim();

  const [fullName, setFullName] = useState(initialName);
  const [mobileInput, setMobileInput] = useState('');
  const [fieldErrors, setFieldErrors] = useState<{
    name?: string;
    phone?: string;
  }>({});
  const [errorMsg, setErrorMsg] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving) return;
    setErrorMsg('');

    const cleanName = fullName.trim();
    const validPhone = parseValidPkMobile03(mobileInput);
    const errors: { name?: string; phone?: string } = {};

    if (cleanName.length < 2) {
      errors.name = isUr
        ? 'Apna poora naam likhein (kam az kam 2 huroof).'
        : 'Please enter your full name (at least 2 characters).';
    }

    if (!validPhone) {
      errors.phone = isUr
        ? 'Sahi Pakistani mobile number 03XXXXXXXXX format mein likhein (maslan 03001234567).'
        : 'Please enter a valid 11-digit Pakistani mobile number in 03XXXXXXXXX format (e.g. 03001234567).';
    }

    if (errors.name || errors.phone || !validPhone) {
      setFieldErrors(errors);
      setErrorMsg(
        errors.name ||
          errors.phone ||
          (isUr ? 'Barah-e-karam apna naam aur mobile number check karein.' : 'Please check your name and mobile number.')
      );
      playErrorBeep();
      return;
    }

    setFieldErrors({});
    setIsSaving(true);
    try {
      await onSave({
        fullName: cleanName,
        phone: validPhone,
      });
    } catch (err: unknown) {
      const msg =
        err instanceof Error && err.message
          ? err.message
          : isUr
          ? 'Profile save nahi ho saki. Dobara koshish karein.'
          : 'Unable to save profile right now. Please try again.';
      setErrorMsg(msg);
      playErrorBeep();
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#06070A] text-white flex flex-col">
      <header className="sticky top-0 z-30 bg-[#06070A]/95 backdrop-blur-md border-b border-[#D4AF37]/40">
        <div className="max-w-3xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <BrandLogo size="sm" />
            <span className="font-display text-base sm:text-lg font-extrabold text-[#D4AF37] truncate">
              LahoreTask
            </span>
          </div>
          <button
            type="button"
            disabled={isSaving}
            onClick={() => void onSignOut()}
            className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-[#131620] hover:bg-[#1A1F2E] border border-[#D4AF37]/45 text-xs font-bold text-[#F4E4B0] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <LogOut className="w-3.5 h-3.5 text-[#D4AF37]" />
            <span>{isUr ? 'Logout Karein' : 'Sign Out'}</span>
          </button>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center p-4 sm:p-8">
        <div className="w-full max-w-md rounded-3xl p-[1px] bg-gradient-to-br from-[#D4AF37]/75 via-[#F4E4B0]/35 to-[#D4AF37]/15 shadow-[0_24px_64px_rgba(0,0,0,0.72),0_12px_36px_rgba(212,175,55,0.12)]">
          <form
            onSubmit={handleSubmit}
            noValidate
            className="rounded-[23px] bg-gradient-to-b from-[#0F1422] via-[#0B0D13] to-[#090B10] p-6 sm:p-8 space-y-5"
          >
            <div className="space-y-2">
              <div className="flex items-center gap-3">
                {displayPhoto ? (
                  <img
                    src={displayPhoto}
                    alt={initialName || 'Google account'}
                    referrerPolicy="no-referrer"
                    className="w-12 h-12 rounded-full border-2 border-[#D4AF37] object-cover shrink-0 bg-[#131620]"
                  />
                ) : (
                  <div className="w-12 h-12 rounded-full border-2 border-[#D4AF37]/60 bg-[#D4AF37]/15 flex items-center justify-center shrink-0">
                    <User className="w-6 h-6 text-[#D4AF37]" />
                  </div>
                )}
                <div className="min-w-0">
                  <span className="inline-block text-[11px] font-bold uppercase tracking-widest text-[#D4AF37]">
                    {role === 'partner'
                      ? isUr
                        ? 'Partner Account'
                        : 'Partner Account'
                      : isUr
                      ? 'Customer Account'
                      : 'Customer Account'}
                  </span>
                  {displayEmail && (
                    <p className="text-xs font-medium text-slate-300 truncate">
                      {displayEmail}
                    </p>
                  )}
                </div>
              </div>

              <h1 className="font-display text-2xl sm:text-3xl font-bold text-white pt-1">
                {isUr ? 'Apni Profile Mukammal Karein' : 'Complete Your Profile'}
              </h1>
              <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                {isUr
                  ? 'Sirf aik dafa apna naam check karein aur apna Pakistani mobile number likhein.'
                  : 'Confirm your name and enter your Pakistani mobile number once to continue.'}
              </p>
            </div>

            <div className="space-y-4">
              <div>
                <label
                  htmlFor="complete-profile-name"
                  className="block text-xs font-bold text-[#F4E4B0] mb-1.5"
                >
                  {isUr ? 'Poora Naam *' : 'Full Name *'}
                </label>
                <div
                  className={`flex items-center rounded-xl border bg-[#131620] overflow-hidden transition-colors ${
                    fieldErrors.name
                      ? 'border-red-500 ring-1 ring-red-500/60'
                      : 'border-white/20 focus-within:border-[#D4AF37]'
                  }`}
                >
                  <User className="w-4 h-4 text-[#D4AF37] ml-3.5 shrink-0" />
                  <input
                    id="complete-profile-name"
                    type="text"
                    autoComplete="name"
                    maxLength={80}
                    placeholder={isUr ? 'Apna poora naam likhein' : 'Enter your full name'}
                    value={fullName}
                    onChange={(e) => {
                      setFullName(e.target.value);
                      if (fieldErrors.name) {
                        setFieldErrors((prev) => ({ ...prev, name: undefined }));
                      }
                      if (errorMsg) setErrorMsg('');
                    }}
                    className="flex-1 min-w-0 min-h-[48px] px-3 py-2.5 bg-transparent text-base text-white placeholder:text-slate-500 focus:outline-none"
                    required
                  />
                </div>
                {fieldErrors.name && (
                  <p role="alert" className="mt-1.5 text-xs font-bold text-red-400">
                    {fieldErrors.name}
                  </p>
                )}
              </div>

              <div>
                <label
                  htmlFor="complete-profile-mobile"
                  className="block text-xs font-bold text-[#F4E4B0] mb-1.5"
                >
                  {isUr ? 'Mobile Number (03XXXXXXXXX) *' : 'Mobile Number (03XXXXXXXXX) *'}
                </label>
                <div
                  className={`flex items-center rounded-xl border bg-[#131620] overflow-hidden transition-colors ${
                    fieldErrors.phone
                      ? 'border-red-500 ring-1 ring-red-500/60'
                      : 'border-white/20 focus-within:border-[#D4AF37]'
                  }`}
                >
                  <Phone className="w-4 h-4 text-[#D4AF37] ml-3.5 shrink-0" />
                  <input
                    id="complete-profile-mobile"
                    type="tel"
                    inputMode="numeric"
                    autoComplete="tel"
                    maxLength={13}
                    placeholder="03001234567"
                    value={mobileInput}
                    onChange={(e) => {
                      const sanitized = e.target.value.replace(/[^\d\s-]/g, '').slice(0, 13);
                      setMobileInput(sanitized);
                      if (fieldErrors.phone) {
                        setFieldErrors((prev) => ({ ...prev, phone: undefined }));
                      }
                      if (errorMsg) setErrorMsg('');
                    }}
                    className="flex-1 min-w-0 min-h-[48px] px-3 py-2.5 bg-transparent text-base text-white placeholder:text-slate-500 focus:outline-none tabular-nums"
                    required
                  />
                </div>
                <p className="mt-1 text-[11px] text-slate-400">
                  {isUr ? 'Format: 03XXXXXXXXX (maslan 03001234567)' : 'Required format: 03XXXXXXXXX (e.g. 03001234567)'}
                </p>
                {fieldErrors.phone && (
                  <p role="alert" className="mt-1 text-xs font-bold text-red-400">
                    {fieldErrors.phone}
                  </p>
                )}
              </div>
            </div>

            {errorMsg && (
              <div
                role="alert"
                className="text-sm font-semibold text-red-100 bg-red-950/75 border border-red-500/60 rounded-xl px-3.5 py-2.5"
              >
                {errorMsg}
              </div>
            )}

            <button
              type="submit"
              disabled={isSaving}
              className="w-full min-h-[52px] px-5 py-3 rounded-xl bg-[#D4AF37] hover:bg-[#E5C76B] active:scale-[0.99] text-[#09090B] text-base font-extrabold flex items-center justify-center gap-2 cursor-pointer transition-all disabled:opacity-60 shadow-[0_8px_24px_rgba(212,175,55,0.28)]"
            >
              {isSaving ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Check className="w-4 h-4" />
              )}
              <span>
                {isSaving ? (isUr ? 'Save Ho Raha Hai...' : 'Saving...') : isUr ? 'Save Karein' : 'Save'}
              </span>
            </button>

            <div className="pt-2 border-t border-white/10 flex items-start gap-2.5 text-xs text-slate-400">
              <ShieldCheck className="w-4 h-4 text-[#D4AF37] shrink-0 mt-0.5" />
              <span>
                {isUr
                  ? 'Aapka number bookings aur partner updates ke liye mehfooz rakha jayega.'
                  : 'Your mobile number is saved securely to your LahoreTask profile for bookings and updates.'}
              </span>
            </div>
          </form>
        </div>
      </main>
    </div>
  );
};
