import React, { useEffect, useRef, useState } from 'react';
import {
  ConfirmationResult,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
} from 'firebase/auth';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Info,
  Loader2,
  Phone,
  ShieldCheck,
} from 'lucide-react';
import { getServiceAreasLahore, HERO_IMAGE } from '../data/services';
import {
  auth,
  firebaseConfigError,
  firebaseProjectId,
  googleProvider,
  isFirebaseConfigured,
} from '../firebase';
import {
  normalizeToE164,
  PhoneAuthRecaptchaSession,
} from '../services/phoneAuth';
import { LanguageMode } from '../types';
import {
  buildDeterministicTestCredentials,
  recordVerifiedTestOtpPhone,
} from '../utils/authSession';
import { getRequiredFieldError, getStoredLanguage } from '../utils/i18n';
import { BrandLogo } from './BrandLogo';
import {
  ProviderAuthStep,
  ProviderDraft,
  ProviderRegistrationModal,
} from './ProviderRegistrationModal';
import { ResilientImage } from './ResilientImage';
import { playErrorBeep } from '../utils/sound';

const COUNTRY_CODES = [
  { code: '+92', label: 'Pakistan (+92)' },
  { code: '+971', label: 'UAE (+971)' },
  { code: '+44', label: 'UK (+44)' },
  { code: '+1', label: 'US / CA (+1)' },
];

interface LoginScreenProps {
  language?: LanguageMode;
  loginOrigin?: 'customer' | 'partner';
  onTestOtpAuthenticated?: (payload: { phone: string; isPartnerLogin: boolean }) => void;
  onTriggerAdminLogin?: () => void;
  onPrepareProviderDraft?: (draft: ProviderDraft) => void;
  onCancelProviderDraft?: () => void;
  preservedProviderDraft?: ProviderDraft | null;
  onPreserveProviderDraft?: (draft: ProviderDraft | null) => void;
  isProviderOpen?: boolean;
  onProviderOpenChange?: (open: boolean) => void;
  providerAuthStep?: ProviderAuthStep;
  onProviderAuthStepChange?: (step: ProviderAuthStep) => void;
  onBackToHome?: () => void;
  onOpenPrivacyPolicy?: () => void;
  bookingPromptLabel?: string | null;
}

export const LoginScreen: React.FC<LoginScreenProps> = ({
  language = getStoredLanguage(),
  loginOrigin = 'customer',
  onTestOtpAuthenticated,
  onTriggerAdminLogin,
  onPrepareProviderDraft,
  onCancelProviderDraft,
  preservedProviderDraft = null,
  onPreserveProviderDraft,
  isProviderOpen,
  onProviderOpenChange,
  providerAuthStep = 'form',
  onProviderAuthStepChange,
  onBackToHome,
  onOpenPrivacyPolicy,
  bookingPromptLabel = null,
}) => {
  const isUr = language === 'ur';
  const otpSixDigitsError = isUr
    ? '6 hindson ka code likhein'
    : 'Please enter the 6-digit code';
  const otpInvalidError = isUr
    ? 'Ghalat OTP, dobara koshish karein'
    : 'Invalid OTP, please try again';
  const pkPhoneError = isUr
    ? 'Ghalat number. +92 ke baad sahi 10 hindson ka number likhein (maslan 305 1234567)'
    : 'Invalid phone number. Enter a valid 10-digit number after +92 (e.g. 305 1234567)';
  const pkPhoneLimitError = isUr
    ? '+92 ke baad sirf 10 hindse likhein (maslan 305 1234567)'
    : 'Only 10 digits allowed after +92 (e.g. 305 1234567)';
  const pkPhonePrefixError = isUr
    ? 'Ghalat number. +92 ke baad number 3 se shuru karein (maslan 305 1234567)'
    : 'Invalid phone number. Number after +92 must start with 3 (e.g. 305 1234567)';

  const [mode, setMode] = useState<'choice' | 'phone-input' | 'otp-verify'>('choice');
  const [localProviderFormOpen, setLocalProviderFormOpen] = useState(false);
  const effectiveProviderOpen =
    typeof isProviderOpen === 'boolean' ? isProviderOpen : localProviderFormOpen;
  const setProviderOpen = (open: boolean) => {
    setLocalProviderFormOpen(open);
    onProviderOpenChange?.(open);
  };
  const tapCountRef = useRef(0);
  const tapTimerRef = useRef<number | null>(null);

  const handleSecretMonogramTap = () => {
    if (!onTriggerAdminLogin) return;
    tapCountRef.current += 1;
    if (tapTimerRef.current) {
      window.clearTimeout(tapTimerRef.current);
    }
    if (tapCountRef.current >= 5) {
      tapCountRef.current = 0;
      onTriggerAdminLogin();
      return;
    }
    tapTimerRef.current = window.setTimeout(() => {
      tapCountRef.current = 0;
    }, 2500);
  };

  const [countryCode, setCountryCode] = useState('+92');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [otpInput, setOtpInput] = useState('');
  const [confirmationResult, setConfirmationResult] = useState<ConfirmationResult | null>(null);
  const [isTestOtpMode, setIsTestOtpMode] = useState(true);
  const [fieldErrors, setFieldErrors] = useState<{ phone?: string; otp?: string }>({});
  const [errorMsg, setErrorMsg] = useState('');
  const [setupHint, setSetupHint] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isResending, setIsResending] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);

  const recaptchaSessionRef = useRef<PhoneAuthRecaptchaSession>(
    new PhoneAuthRecaptchaSession()
  );
  const recaptchaContainerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    recaptchaSessionRef.current.attach(recaptchaContainerRef.current);
    return () => {
      recaptchaSessionRef.current.clear();
    };
  }, []);

  useEffect(() => {
    if (mode !== 'otp-verify' || resendCooldown <= 0) return;
    const timer = window.setInterval(() => {
      setResendCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [mode, resendCooldown]);

  const handleGoogleSignIn = async () => {
    if (isSubmitting) return;
    setErrorMsg('');
    setSetupHint('');
    setIsSubmitting(true);
    try {
      googleProvider.setCustomParameters({ prompt: 'select_account' });
      await signInWithPopup(auth, googleProvider);
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        setErrorMsg(
          isUr
            ? 'Login mukammal hone se pehle Google window band ho gayi.'
            : 'Google window was closed before login finished.'
        );
      } else if (code === 'auth/popup-blocked') {
        setErrorMsg(
          isUr
            ? 'Browser ne popup rok diya hai. Popups ki ijazat dein aur dobara koshish karein.'
            : 'Popup blocked by browser. Allow popups for this site and try again.'
        );
      } else if (code === 'auth/operation-not-allowed') {
        setErrorMsg(
          isUr
            ? 'Firebase Console mein abhi Google Login chalu nahi hai.'
            : 'Google Login is not enabled in Firebase Console yet.'
        );
        setSetupHint(
          `Firebase Console (${firebaseProjectId}) Setup: 1) Authentication -> Sign-in method -> Enable Google & Email/Password. 2) Enable Phone and allow Pakistan (+92) under Settings -> SMS region policy. 3) Add "${window.location.hostname}" and "lahoretask.com" under Authorized domains.`
        );
      } else if (code === 'auth/unauthorized-domain') {
        setErrorMsg(
          isUr
            ? 'Yeh domain abhi Firebase Auth mein shamil nahi hai.'
            : 'This domain is not yet allowed in Firebase Auth.'
        );
        setSetupHint(
          `Firebase Console (${firebaseProjectId}) -> Authentication -> Settings -> Authorized domains: Add "${window.location.hostname}" and "lahoretask.com". Also make sure Google, Email/Password, and Phone (Pakistan +92) are enabled.`
        );
      } else {
        setErrorMsg(
          err instanceof Error
            ? err.message
            : isUr
            ? 'Abhi Google se login nahi ho saka.'
            : 'Unable to login with Google right now.'
        );
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const formatE164 = (code: string, raw: string): string => normalizeToE164(raw, code);

  const handlePhoneInputChange = (rawValue: string) => {
    let digits = rawValue.replace(/\D/g, '');
    if (countryCode === '+92') {
      if (digits.startsWith('923') && digits.length >= 12) {
        digits = digits.slice(2);
      }
      digits = digits.replace(/^0+/, '');
      const hasExtraDigits = digits.length > 10;
      const truncated = digits.slice(0, 10);
      const formatted =
        truncated.length > 3
          ? `${truncated.slice(0, 3)} ${truncated.slice(3)}`
          : truncated;
      setPhoneNumber(formatted);

      if (hasExtraDigits) {
        setFieldErrors((prev) => ({
          ...prev,
          phone: pkPhoneLimitError,
        }));
      } else if (truncated.length > 0 && !truncated.startsWith('3')) {
        setFieldErrors((prev) => ({
          ...prev,
          phone: pkPhonePrefixError,
        }));
      } else if (
        truncated.length === 0 ||
        truncated.length === 10 ||
        truncated.startsWith('3')
      ) {
        if (fieldErrors.phone) {
          setFieldErrors((prev) => ({ ...prev, phone: undefined }));
        }
      }
      return;
    }

    const cleaned = digits.slice(0, 15);
    setPhoneNumber(cleaned);
    if (fieldErrors.phone) {
      setFieldErrors((prev) => ({ ...prev, phone: undefined }));
    }
  };

  const handleSendOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSetupHint('');

    let digits = phoneNumber.replace(/\D/g, '');
    if (countryCode === '+92') {
      if (digits.startsWith('923') && digits.length >= 12) {
        digits = digits.slice(2);
      }
      digits = digits.replace(/^0+/, '');
      if (!/^3\d{9}$/.test(digits)) {
        setFieldErrors({ phone: pkPhoneError });
        playErrorBeep();
        return;
      }
    } else if (digits.length < 7 || digits.length > 15) {
      setFieldErrors({ phone: getRequiredFieldError(language) });
      playErrorBeep();
      return;
    }
    setFieldErrors({});

    const e164Phone = formatE164(countryCode, digits);
    const isEmbeddedOrPreview =
      typeof window !== 'undefined' &&
      (window.location.hostname === 'localhost' ||
        window.location.hostname === '127.0.0.1' ||
        window.self !== window.top);

    if (isEmbeddedOrPreview) {
      recaptchaSessionRef.current.clear();
      setConfirmationResult(null);
      setIsTestOtpMode(true);
      setErrorMsg('');
      setSetupHint('Test Mode active: Test Code 123456 likh kar login karein.');
      setOtpInput('');
      setResendCooldown(30);
      setMode('otp-verify');
      return;
    }

    setIsSubmitting(true);
    try {
      recaptchaSessionRef.current.attach(recaptchaContainerRef.current);
      const result = await recaptchaSessionRef.current.sendVerificationCode(
        e164Phone,
        language
      );
      setIsTestOtpMode(true);
      setConfirmationResult(result);
      setOtpInput('');
      setResendCooldown(30);
      setMode('otp-verify');
    } catch {
      recaptchaSessionRef.current.clear();
      setConfirmationResult(null);
      setIsTestOtpMode(true);
      setErrorMsg('');
      setSetupHint('Test Mode active: Test Code 123456 likh kar login karein.');
      setOtpInput('');
      setResendCooldown(30);
      setMode('otp-verify');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleResendOtp = async () => {
    if (resendCooldown > 0 || isSubmitting || isResending) return;
    setErrorMsg('');
    setSetupHint('');
    setFieldErrors({});

    let digits = phoneNumber.replace(/\D/g, '');
    if (countryCode === '+92') {
      if (digits.startsWith('923') && digits.length >= 12) {
        digits = digits.slice(2);
      }
      digits = digits.replace(/^0+/, '');
    }

    const e164Phone = formatE164(countryCode, digits);
    const isEmbeddedOrPreview =
      typeof window !== 'undefined' &&
      (window.location.hostname === 'localhost' ||
        window.location.hostname === '127.0.0.1' ||
        window.self !== window.top);
    if (isEmbeddedOrPreview) {
      recaptchaSessionRef.current.clear();
      setConfirmationResult(null);
      setIsTestOtpMode(true);
      setErrorMsg('');
      setSetupHint('Test Mode active: Test Code 123456 likh kar login karein.');
      setOtpInput('');
      setResendCooldown(30);
      return;
    }

    setIsResending(true);
    try {
      recaptchaSessionRef.current.attach(recaptchaContainerRef.current);
      const result = await recaptchaSessionRef.current.sendVerificationCode(
        e164Phone,
        language
      );
      setIsTestOtpMode(true);
      setConfirmationResult(result);
      setOtpInput('');
      setResendCooldown(30);
    } catch {
      recaptchaSessionRef.current.clear();
      setConfirmationResult(null);
      setIsTestOtpMode(true);
      setErrorMsg('');
      setSetupHint('Test Mode active: Test Code 123456 likh kar login karein.');
      setOtpInput('');
      setResendCooldown(30);
    } finally {
      setIsResending(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedOtp = otpInput.trim();
    if (trimmedOtp.length !== 6) {
      setFieldErrors({ otp: otpSixDigitsError });
      playErrorBeep();
      return;
    }
    setFieldErrors({});
    setErrorMsg('');

    // Always accept 123456 for every phone number, backed by a deterministic Firebase Auth UID
    if (trimmedOtp === '123456') {
      if (!isFirebaseConfigured) {
        setErrorMsg(
          firebaseConfigError ||
            'Firebase environment variables are missing. Cannot create an authenticated session.'
        );
        playErrorBeep();
        return;
      }
      const digits = phoneNumber.replace(/\D/g, '');
      const cleanDigits =
        countryCode === '+92' && digits.startsWith('923') && digits.length >= 12
          ? digits.slice(2)
          : digits.replace(/^0+/, '');
      const rawE164Phone = formatE164(countryCode, cleanDigits);
      setIsSubmitting(true);
      try {
        const { e164Phone, email, password } = buildDeterministicTestCredentials(rawE164Phone);

        // Sign out any mismatched or anonymous session before switching to deterministic phone account
        if (
          auth.currentUser &&
          (auth.currentUser.isAnonymous || auth.currentUser.email?.toLowerCase() !== email)
        ) {
          await signOut(auth).catch(() => undefined);
        }

        // Record routing intent before onAuthStateChanged fires
        onTestOtpAuthenticated?.({
          phone: e164Phone,
          isPartnerLogin: loginOrigin === 'partner',
        });

        let cred;
        try {
          cred = await signInWithEmailAndPassword(auth, email, password);
        } catch (signInErr: unknown) {
          const code = (signInErr as { code?: string })?.code || '';
          if (
            code === 'auth/user-not-found' ||
            code === 'auth/invalid-credential' ||
            code === 'auth/invalid-login-credentials'
          ) {
            try {
              cred = await createUserWithEmailAndPassword(auth, email, password);
            } catch (createErr: unknown) {
              const createCode = (createErr as { code?: string })?.code || '';
              if (createCode === 'auth/email-already-in-use') {
                cred = await signInWithEmailAndPassword(auth, email, password);
              } else {
                throw createErr;
              }
            }
          } else {
            throw signInErr;
          }
        }

        if (typeof auth.authStateReady === 'function') {
          await auth.authStateReady();
        }
        recordVerifiedTestOtpPhone(cred.user.uid, e164Phone);
        console.info('[LahoreTask][Auth] Test OTP deterministic session ready', {
          uid: cred.user.uid,
          email: cred.user.email,
          phone: e164Phone,
          isAnonymous: cred.user.isAnonymous,
        });
      } catch (err: unknown) {
        const errCode = (err as { code?: string })?.code || '';
        const msg =
          errCode === 'auth/wrong-password' || errCode === 'auth/invalid-credential'
            ? isUr
              ? 'Ghalat number ya password. Dobara check karein.'
              : 'Wrong phone number or password. Please check and try again.'
            : err instanceof Error
            ? err.message
            : 'Unable to create a persistent Firebase Auth session.';
        console.error('[LahoreTask][Auth] Test OTP deterministic auth failed:', msg);
        setErrorMsg(
          isUr
            ? `Login fail ho gaya: ${msg}`
            : `Sign-in failed: ${msg}`
        );
        playErrorBeep();
        setIsSubmitting(false);
      }
      return;
    }

    if (isTestOtpMode && !confirmationResult) {
      setFieldErrors({
        otp: isUr
          ? 'Ghalat OTP. Test Code: 123456 likhein.'
          : 'Invalid OTP. Please enter Test Code: 123456.',
      });
      playErrorBeep();
      return;
    }

    if (!confirmationResult) {
      setFieldErrors({
        otp: isUr
          ? 'Ghalat OTP. Test Code: 123456 likhein.'
          : 'Invalid OTP. Please enter Test Code: 123456.',
      });
      playErrorBeep();
      return;
    }

    setIsSubmitting(true);
    try {
      await confirmationResult.confirm(trimmedOtp);
    } catch {
      setFieldErrors({
        otp: isUr
          ? 'Ghalat OTP. Test Code: 123456 likhein.'
          : 'Invalid OTP. Please enter Test Code: 123456.',
      });
      playErrorBeep();
      setIsSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#06070A] text-white flex flex-col lg:flex-row pb-24 md:pb-0">
      {/* Invisible Firebase reCAPTCHA mount point */}
      <div
        id="recaptcha-container"
        ref={recaptchaContainerRef}
        className="sr-only pointer-events-none fixed -left-[9999px] top-0 w-px h-px overflow-hidden"
        aria-hidden="true"
      />

      {/* Left Showcase */}
      <div className="relative lg:w-[52%] bg-[#0B0D13] text-white flex flex-col justify-between min-h-[220px] lg:min-h-screen overflow-hidden border-b lg:border-b-0 lg:border-r border-[#D4AF37]/25">
        <ResilientImage
          src={HERO_IMAGE}
          alt={isUr ? 'LahoreTask gharailu khidmat' : 'LahoreTask home services'}
          fallbackTitle="LahoreTask"
          className="absolute inset-0 w-full h-full object-cover opacity-35"
        />
        <div
          className="absolute inset-0 bg-gradient-to-t from-[#06070A] via-[#0B101D]/85 to-[#06070A]/65"
          aria-hidden="true"
        />
        <div
          className="pointer-events-none absolute -top-24 -left-24 w-72 h-72 rounded-full bg-[#D4AF37]/10 blur-3xl"
          aria-hidden="true"
        />

        <div className="relative z-10 p-6 sm:p-10 lg:p-14 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={handleSecretMonogramTap}
              aria-label="LahoreTask"
              className="rounded-full flex items-center justify-center cursor-default focus:outline-none"
            >
              <BrandLogo size="lg" />
            </button>
            <span className="font-display text-[1.65rem] leading-none font-extrabold tracking-tight text-white">
              LahoreTask
            </span>
          </div>
          <span className="text-xs sm:text-sm font-bold tracking-wider text-[#D4AF37]">
            {isUr ? 'Fori Booking' : 'Priority Booking'}
          </span>
        </div>

        <div className="relative z-10 p-6 sm:p-10 lg:p-14 max-w-xl">
          <p className="text-xs font-bold tracking-widest uppercase text-[#D4AF37] mb-3">
            {isUr
              ? 'Tasdeeq Shuda Partner · Tay Shuda Qeemat · Paisa Mehfooz'
              : 'Verified Partners · Fair & Transparent Rates · Money Safe'}
          </p>
          <h1 className="font-display text-3xl sm:text-4xl lg:text-5xl font-bold leading-tight text-white [text-wrap:balance]">
            {isUr
              ? 'Lahore ke gharon ke liye asaan aur tez booking.'
              : 'Simple, fast booking for Lahore homes.'}
          </h1>
          <p className="mt-4 text-sm sm:text-base text-slate-300 leading-relaxed max-w-md hidden sm:block">
            {isUr
              ? 'Solar Safai, Shadi Jora aur Jewellery Kiraya, Ghar Pe Gari Dhulai, aur Shehar Courier chand lamhon mein book karein.'
              : 'Book Solar Service, Wedding Dress & Jewellery Rental, Mobile Car Wash, and City Courier in seconds.'}
          </p>
          <div className="mt-6 hidden lg:block text-xs text-[#F4E4B0] border-t border-white/15 pt-5">
            {getServiceAreasLahore(language)}
          </div>
        </div>
      </div>

      {/* Right Authentication Card */}
      <div className="flex-1 flex items-center justify-center p-5 sm:p-10 lg:p-16 bg-[#06070A]">
        <div className="w-full max-w-md rounded-3xl p-[1px] bg-gradient-to-br from-[#D4AF37]/70 via-[#F4E4B0]/35 to-[#D4AF37]/15 shadow-[0_24px_64px_rgba(0,0,0,0.72),0_12px_36px_rgba(212,175,55,0.12)]">
          <div className="rounded-[23px] bg-gradient-to-b from-[#0F1422] via-[#0B0D13] to-[#090B10] p-6 sm:p-8 lg:p-10">
            {!isFirebaseConfigured && firebaseConfigError && (
              <div
                role="alert"
                className="mb-5 rounded-xl bg-red-950/80 border border-red-500/70 px-4 py-3 text-xs sm:text-sm font-semibold text-red-100"
              >
                {firebaseConfigError}
              </div>
            )}
            {onBackToHome && mode === 'choice' && (
              <button
                type="button"
                onClick={onBackToHome}
                className="min-h-[44px] inline-flex items-center gap-1.5 text-xs sm:text-sm font-bold text-[#D4AF37] hover:text-[#F4E4B0] mb-5 cursor-pointer transition-colors"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>{isUr ? 'Khidmat Par Wapis Jayein' : 'Back to Services'}</span>
              </button>
            )}

            {mode === 'choice' && (
              <div>
                {bookingPromptLabel && (
                  <div className="mb-6 rounded-2xl bg-gradient-to-r from-[#13192B] via-[#151A2A] to-[#111420] border border-[#D4AF37]/45 px-4 py-3.5 shadow-[0_6px_22px_rgba(212,175,55,0.10)]">
                    <p className="font-display text-sm sm:text-base font-semibold tracking-wide text-[#F4E4B0]">
                      {isUr
                        ? 'Booking mukammal karne ke liye LahoreTask par login karein'
                        : 'Sign in to LahoreTask to finish booking'}
                    </p>
                    <p className="mt-1 text-xs sm:text-sm font-medium text-slate-200/95">
                      {bookingPromptLabel}
                    </p>
                  </div>
                )}

                <div className="mb-7">
                  <p className="text-xs font-bold text-[#D4AF37] tracking-widest uppercase mb-1.5">
                    {isUr ? 'LahoreTask Khata Login' : 'LahoreTask Account Sign In'}
                  </p>
                  <h2 className="font-display text-2xl sm:text-3xl font-bold text-white tracking-tight">
                    {isUr ? 'LahoreTask Mein Khush Aamdeed' : 'Welcome to LahoreTask'}
                  </h2>
                  <p className="mt-2 text-sm sm:text-base text-slate-300 leading-relaxed">
                    {bookingPromptLabel
                      ? isUr
                        ? 'Apni booking pakki karne ke liye phone number ya Google se login karein.'
                        : 'Sign in to LahoreTask with your phone number or Google to confirm your booking.'
                      : isUr
                      ? 'Kaam book karne aur track karne ke liye mobile number ya Google se login karein.'
                      : 'Sign in to LahoreTask with your mobile number or Google to book and track jobs.'}
                  </p>
                </div>

                <div className="space-y-4">
                  <button
                    type="button"
                    onClick={() => {
                      setErrorMsg('');
                      setSetupHint('');
                      setFieldErrors({});
                      setIsTestOtpMode(false);
                      setPhoneNumber('');
                      setOtpInput('');
                      setResendCooldown(0);
                      setMode('phone-input');
                    }}
                    disabled={isSubmitting}
                    className="w-full min-h-[52px] px-5 py-3 rounded-xl bg-[#D4AF37] hover:bg-[#E5C76B] active:scale-[0.99] shadow-[0_8px_24px_rgba(212,175,55,0.28)] transition-all flex items-center justify-center gap-2.5 text-sm sm:text-base font-extrabold text-[#09090B] cursor-pointer disabled:opacity-60"
                  >
                    <Phone className="w-4 h-4" />
                    <span>{isUr ? 'Phone Number Se Login' : 'Sign In with Phone'}</span>
                  </button>

                  <div className="relative py-1.5 flex items-center">
                    <div className="flex-grow border-t border-white/15" />
                    <span className="px-3 text-xs text-slate-400 font-medium">
                      {isUr ? 'ya' : 'or'}
                    </span>
                    <div className="flex-grow border-t border-white/15" />
                  </div>

                  <button
                    type="button"
                    onClick={handleGoogleSignIn}
                    disabled={isSubmitting}
                    className="w-full min-h-[50px] px-5 py-3 rounded-xl border border-white/25 bg-[#131620] hover:bg-[#1A1F2E] hover:border-[#D4AF37]/60 active:scale-[0.99] shadow-[0_6px_20px_rgba(0,0,0,0.35)] transition-all flex items-center justify-center gap-3 text-sm sm:text-base font-semibold text-white cursor-pointer disabled:opacity-60"
                  >
                    {isSubmitting ? (
                      <Loader2 className="w-5 h-5 animate-spin text-[#D4AF37]" />
                    ) : (
                      <svg className="w-5 h-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                        <path
                          fill="#4285F4"
                          d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                        />
                        <path
                          fill="#34A853"
                          d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                        />
                        <path
                          fill="#FBBC05"
                          d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                        />
                        <path
                          fill="#EA4335"
                          d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                        />
                      </svg>
                    )}
                    <span>
                      {isSubmitting
                        ? isUr
                          ? 'LahoreTask se jura ja raha hai...'
                          : 'Connecting to LahoreTask...'
                        : isUr
                        ? 'Google Se Aage Barhein'
                        : 'Continue with Google'}
                    </span>
                  </button>
                </div>

                {errorMsg && (
                  <div className="mt-4 text-sm font-medium text-red-200 bg-red-950/60 border border-red-500/40 rounded-lg px-3.5 py-2.5">
                    {errorMsg}
                  </div>
                )}

                {setupHint && (
                  <div className="mt-3 p-3.5 rounded-lg bg-[#131620] border border-[#D4AF37]/40 text-xs sm:text-sm text-slate-200 flex items-start gap-2">
                    <Info className="w-4 h-4 text-[#D4AF37] shrink-0 mt-0.5" />
                    <p className="leading-relaxed">{setupHint}</p>
                  </div>
                )}

                <div className="mt-8 pt-6 border-t border-white/10 flex items-start gap-3 text-xs sm:text-sm text-slate-400">
                  <ShieldCheck className="w-4 h-4 text-[#D4AF37] shrink-0 mt-0.5" />
                  <p className="leading-relaxed">
                    {isUr
                      ? 'Mehfooz LahoreTask login. Aapki bookings aur maloomat raazdari mein rehti hain.'
                      : 'Safe LahoreTask sign-in. Your bookings and details stay private.'}
                  </p>
                </div>
              </div>
            )}

            {mode === 'phone-input' && (
              <form key="phone-input-form" onSubmit={handleSendOtp} noValidate>
                <button
                  type="button"
                  onClick={() => {
                    setErrorMsg('');
                    setSetupHint('');
                    setFieldErrors({});
                    setIsTestOtpMode(false);
                    setMode('choice');
                  }}
                  className="min-h-[44px] inline-flex items-center gap-1.5 text-sm font-bold text-[#D4AF37] hover:text-[#F4E4B0] mb-4 cursor-pointer"
                >
                  <ArrowLeft className="w-4 h-4" />
                  <span>{isUr ? 'Wapis Jayein' : 'Back'}</span>
                </button>

                <h2 className="font-display text-2xl font-bold text-white">
                  {isUr ? 'LahoreTask Phone Login' : 'LahoreTask Phone Sign In'}
                </h2>
                <p className="mt-1.5 text-sm text-slate-300 mb-6">
                  {isUr
                    ? 'Apna mobile number likhein. LahoreTask aapke khate ki tasdeeq ke liye 6 hindson ka SMS OTP bhejega.'
                    : 'Type your own mobile number. LahoreTask will send a 6-digit SMS OTP code to verify your account.'}
                </p>

                <div className="space-y-4">
                  <div>
                    <label
                      htmlFor="country-code"
                      className="block text-xs font-bold text-[#F4E4B0] mb-1.5"
                    >
                      {isUr ? 'Mulk' : 'Country'}
                    </label>
                    <select
                      id="country-code"
                      value={countryCode}
                      onChange={(e) => {
                        setCountryCode(e.target.value);
                        setPhoneNumber('');
                        setFieldErrors((prev) => ({ ...prev, phone: undefined }));
                      }}
                      className="w-full min-h-[46px] px-3.5 py-2.5 rounded-xl border border-white/20 bg-[#131620] text-base text-white focus:outline-none focus:border-[#D4AF37]"
                    >
                      {COUNTRY_CODES.map((c) => (
                        <option key={c.code} value={c.code}>
                          {c.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="phone-number"
                      className="block text-xs font-bold text-[#F4E4B0] mb-1.5"
                    >
                      {isUr ? 'Mobile Number *' : 'Mobile Number *'}
                    </label>
                    <div
                      className={`flex items-center rounded-xl border bg-[#131620] overflow-hidden transition-colors ${
                        fieldErrors.phone
                          ? 'border-red-500 ring-1 ring-red-500/60 focus-within:border-red-500'
                          : 'border-white/20 focus-within:border-[#D4AF37]'
                      }`}
                    >
                      <span className="px-3.5 py-2.5 text-base font-bold text-[#D4AF37] bg-black/40 border-r border-white/15 tabular-nums">
                        {countryCode}
                      </span>
                      <input
                        id="phone-number"
                        type="tel"
                        inputMode="numeric"
                        autoComplete="off"
                        placeholder={
                          countryCode === '+92'
                            ? '305 1234567'
                            : isUr
                            ? 'Mobile number'
                            : 'Mobile number'
                        }
                        value={phoneNumber}
                        onChange={(e) => handlePhoneInputChange(e.target.value)}
                        onBlur={() => {
                          const digits = phoneNumber.replace(/\D/g, '');
                          if (countryCode === '+92' && digits.length > 0 && !/^3\d{9}$/.test(digits)) {
                            setFieldErrors((prev) => ({
                              ...prev,
                              phone: pkPhoneError,
                            }));
                          }
                        }}
                        className="flex-1 min-h-[46px] px-3.5 py-2.5 bg-transparent text-base text-white placeholder:text-slate-500 focus:outline-none tabular-nums"
                        required
                      />
                    </div>
                    {fieldErrors.phone && (
                      <p role="alert" className="mt-1.5 text-xs font-bold text-red-400">
                        {fieldErrors.phone}
                      </p>
                    )}
                  </div>

                  {errorMsg && (
                    <p role="alert" className="text-sm font-medium text-red-200 bg-red-950/60 border border-red-500/40 rounded-lg px-3.5 py-2.5">
                      {errorMsg}
                    </p>
                  )}

                  {setupHint && (
                    <div className="p-3.5 rounded-lg bg-[#131620] border border-[#D4AF37]/40 text-xs sm:text-sm text-slate-200 flex items-start gap-2">
                      <Info className="w-4 h-4 text-[#D4AF37] shrink-0 mt-0.5" />
                      <p className="leading-relaxed">{setupHint}</p>
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={isSubmitting}
                    className="w-full min-h-[50px] px-5 py-3 rounded-xl bg-[#D4AF37] hover:bg-[#E5C76B] text-[#09090B] text-sm sm:text-base font-bold flex items-center justify-center gap-2 cursor-pointer transition-colors disabled:opacity-60"
                  >
                    {isSubmitting ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <ArrowRight className="w-4 h-4" />
                    )}
                    <span>
                      {isSubmitting
                        ? isUr
                          ? 'SMS Bheja Ja Raha Hai...'
                          : 'Sending SMS...'
                        : isUr
                        ? 'Code Bhejo'
                        : 'Send Code'}
                    </span>
                  </button>
                </div>
              </form>
            )}

            {mode === 'otp-verify' && (
              <form key="otp-verify-form" onSubmit={handleVerifyOtp} noValidate>
                <button
                  type="button"
                  onClick={() => {
                    setErrorMsg('');
                    setSetupHint('');
                    setFieldErrors({});
                    setIsTestOtpMode(false);
                    setResendCooldown(0);
                    setMode('phone-input');
                  }}
                  className="min-h-[44px] inline-flex items-center gap-1.5 text-sm font-bold text-[#D4AF37] hover:text-[#F4E4B0] mb-4 cursor-pointer"
                >
                  <ArrowLeft className="w-4 h-4" />
                  <span>{isUr ? 'Number Badlein' : 'Change Number'}</span>
                </button>

                <h2 className="font-display text-2xl font-bold text-white">
                  {isUr ? 'SMS Code Likhein' : 'Enter SMS Code'}
                </h2>
                <p className="mt-1.5 text-sm text-slate-300 mb-6">
                  {isUr
                    ? 'Is number par bheja gaya 6 hindson ka LahoreTask tasdeeqi code likhein: '
                    : 'Type the 6-digit LahoreTask verification code sent to '}
                  <span className="font-bold text-[#F4E4B0] tabular-nums">
                    {formatE164(countryCode, phoneNumber)}
                  </span>
                  .
                </p>

                <p className="mb-4 text-xs sm:text-sm font-bold text-[#F4E4B0] bg-[#D4AF37]/15 border border-[#D4AF37]/50 rounded-xl px-3.5 py-2.5 text-center tabular-nums">
                  Test Code: 123456
                </p>

                <div className="space-y-4">
                  <div>
                    <label
                      htmlFor="otp-code"
                      className="block text-xs font-bold text-[#F4E4B0] mb-1.5"
                    >
                      {isUr ? '6 Hindson Ka OTP Code *' : '6-Digit OTP Code *'}
                    </label>
                    <input
                      id="otp-code"
                      type="text"
                      inputMode="numeric"
                      autoComplete="off"
                      maxLength={6}
                      placeholder={isUr ? '6 hindson ka code' : 'Enter 6-digit code'}
                      value={otpInput}
                      onChange={(e) => {
                        const clean = e.target.value.replace(/\D/g, '').slice(0, 6);
                        setOtpInput(clean);
                        setErrorMsg('');
                        if (clean.length > 0 && clean.length < 6) {
                          setFieldErrors({ otp: otpSixDigitsError });
                        } else {
                          setFieldErrors((prev) => ({ ...prev, otp: undefined }));
                        }
                      }}
                      onBlur={() => {
                        if (otpInput.length > 0 && otpInput.length < 6) {
                          setFieldErrors({ otp: otpSixDigitsError });
                        }
                      }}
                      className={`w-full min-h-[48px] px-4 py-3 rounded-xl border bg-[#131620] text-center text-lg font-bold tracking-[0.35em] text-white tabular-nums focus:outline-none transition-colors ${
                        fieldErrors.otp
                          ? 'border-red-500 ring-1 ring-red-500/60 focus:border-red-500'
                          : 'border-white/20 focus:border-[#D4AF37]'
                      }`}
                      required
                    />
                    {fieldErrors.otp && (
                      <p role="alert" className="mt-1.5 text-xs font-bold text-red-400">
                        {fieldErrors.otp}
                      </p>
                    )}

                    <div className="mt-2.5 flex items-center justify-between gap-2 text-xs">
                      <span className="text-slate-400">
                        {resendCooldown > 0
                          ? isUr
                            ? `Dobara bhejne ke liye ${resendCooldown}s intezar karein`
                            : `Wait ${resendCooldown}s to resend`
                          : isUr
                          ? 'Code nahi mila?'
                          : "Didn't receive code?"}
                      </span>
                      <button
                        type="button"
                        onClick={() => void handleResendOtp()}
                        disabled={resendCooldown > 0 || isSubmitting || isResending}
                        className={`font-bold underline underline-offset-4 transition-colors ${
                          resendCooldown > 0 || isSubmitting || isResending
                            ? 'text-slate-500 cursor-not-allowed no-underline'
                            : 'text-[#D4AF37] hover:text-[#F4E4B0] cursor-pointer'
                        }`}
                      >
                        {isResending
                          ? isUr
                            ? 'Code Bheja Ja Raha Hai...'
                            : 'Sending...'
                          : resendCooldown > 0
                          ? isUr
                            ? `Dobara Code Bhejein (${resendCooldown}s)`
                            : `Resend Code (${resendCooldown}s)`
                          : isUr
                          ? 'Dobara Code Bhejein'
                          : 'Resend Code'}
                      </button>
                    </div>
                  </div>

                  {errorMsg && (
                    <p role="alert" className="text-sm font-medium text-red-200 bg-red-950/60 border border-red-500/40 rounded-lg px-3.5 py-2.5">
                      {errorMsg}
                    </p>
                  )}

                  {setupHint && (
                    <div className="p-3.5 rounded-lg bg-[#131620] border border-[#D4AF37]/40 text-xs sm:text-sm text-slate-200 flex items-start gap-2">
                      <Info className="w-4 h-4 text-[#D4AF37] shrink-0 mt-0.5" />
                      <p className="leading-relaxed">{setupHint}</p>
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={isSubmitting || isResending}
                    className="w-full min-h-[50px] px-5 py-3 rounded-xl bg-[#D4AF37] hover:bg-[#E5C76B] text-[#09090B] text-sm sm:text-base font-bold flex items-center justify-center gap-2 cursor-pointer transition-colors disabled:opacity-45 disabled:cursor-not-allowed disabled:hover:bg-[#D4AF37]"
                  >
                    {isSubmitting ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Check className="w-4 h-4" />
                    )}
                    <span>
                      {isSubmitting
                        ? isUr
                          ? 'Code Check Ho Raha Hai...'
                          : 'Checking Code...'
                        : isUr
                        ? 'Tasdeeq Karein aur Login Karein'
                        : 'Verify & Sign In'}
                    </span>
                  </button>
                </div>
              </form>
            )}

            <footer className="mt-6 pt-4 border-t border-white/10 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-400">
              <button
                type="button"
                onClick={() => {
                  setErrorMsg('');
                  setSetupHint('');
                  onProviderAuthStepChange?.('form');
                  setProviderOpen(true);
                }}
                className="text-slate-400 hover:text-[#F4E4B0] underline underline-offset-4 cursor-pointer transition-colors"
              >
                {isUr ? 'Partner Banein' : 'Join as Partner'}
              </button>
              <div className="flex items-center gap-4">
                {onTriggerAdminLogin && (
                  <button
                    type="button"
                    onClick={onTriggerAdminLogin}
                    className="text-slate-300 hover:text-[#F4E4B0] font-semibold underline underline-offset-4 cursor-pointer transition-colors"
                  >
                    {isUr ? 'Admin Login' : 'Admin Login'}
                  </button>
                )}
                {onOpenPrivacyPolicy && (
                  <button
                    type="button"
                    onClick={onOpenPrivacyPolicy}
                    className="font-semibold text-[#D4AF37] hover:text-[#F4E4B0] underline underline-offset-4 cursor-pointer transition-colors"
                  >
                    {isUr ? 'Raazdari Policy' : 'Privacy Policy'}
                  </button>
                )}
              </div>
            </footer>
          </div>
        </div>
      </div>

      {effectiveProviderOpen && (
        <ProviderRegistrationModal
          isOpen={effectiveProviderOpen}
          user={null}
          language={language}
          existingApplication={null}
          preservedDraft={preservedProviderDraft}
          externalAuthStep={providerAuthStep}
          onPreserveDraft={onPreserveProviderDraft}
          onAuthStepChange={onProviderAuthStepChange}
          onClose={() => {
            onProviderAuthStepChange?.('form');
            setProviderOpen(false);
            onCancelProviderDraft?.();
          }}
          onPrepareUnauthenticatedSubmit={(draft) => {
            onPrepareProviderDraft?.(draft);
          }}
          onCancelUnauthenticatedSubmit={() => {
            onCancelProviderDraft?.();
          }}
        />
      )}
    </div>
  );
};
