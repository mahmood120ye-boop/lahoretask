import React, { useEffect, useRef, useState } from 'react';
import {
  ConfirmationResult,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
} from 'firebase/auth';
import {
  ArrowLeft,
  ArrowRight,
  Briefcase,
  Check,
  Eye,
  EyeOff,
  Info,
  KeyRound,
  Loader2,
  Lock,
  Phone,
  ShieldCheck,
  User,
  UserPlus,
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
  ActiveSessionRole,
  buildDeterministicTestCredentials,
  parseValidMobileForAuth,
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

export type LoginScreenMode =
  | 'choice'
  | 'customer-login'
  | 'partner-login'
  | 'customer-signup'
  | 'partner-signup'
  | 'forgot-password'
  | 'phone-input'
  | 'otp-verify';

interface LoginScreenProps {
  language?: LanguageMode;
  loginOrigin?: 'customer' | 'partner';
  initialMode?: 'choice' | 'customer-login' | 'partner-login';
  openSignal?: number;
  onRoleAuthenticated?: (payload: {
    role: ActiveSessionRole;
    phone?: string;
    fullName?: string;
  }) => void;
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
  initialMode = 'choice',
  openSignal = 0,
  onRoleAuthenticated,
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
  const pkPhoneError = isUr
    ? 'Ghalat number. +92 ke baad sahi 10 hindson ka number likhein (maslan 305 1234567)'
    : 'Invalid phone number. Enter a valid 10-digit number after +92 (e.g. 305 1234567)';
  const pkPhoneLimitError = isUr
    ? '+92 ke baad sirf 10 hindse likhein (maslan 305 1234567)'
    : 'Only 10 digits allowed after +92 (e.g. 305 1234567)';
  const pkPhonePrefixError = isUr
    ? 'Ghalat number. +92 ke baad number 3 se shuru karein (maslan 305 1234567)'
    : 'Invalid phone number. Number after +92 must start with 3 (e.g. 305 1234567)';

  const [mode, setMode] = useState<LoginScreenMode>(initialMode);
  const [selectedRole, setSelectedRole] = useState<ActiveSessionRole>(
    initialMode === 'partner-login' || loginOrigin === 'partner' ? 'partner' : 'customer'
  );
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

  // Password Login / Sign Up state
  const [fullNameInput, setFullNameInput] = useState('');
  const [mobilePasswordPhone, setMobilePasswordPhone] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [forgotNotice, setForgotNotice] = useState('');

  // SMS OTP flow state
  const [countryCode, setCountryCode] = useState('+92');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [otpInput, setOtpInput] = useState('');
  const [confirmationResult, setConfirmationResult] = useState<ConfirmationResult | null>(null);
  const [isTestOtpMode, setIsTestOtpMode] = useState(true);
  const [fieldErrors, setFieldErrors] = useState<{
    name?: string;
    phone?: string;
    password?: string;
    otp?: string;
  }>({});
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
    setMode(initialMode);
    setSelectedRole(
      initialMode === 'partner-login' || loginOrigin === 'partner' ? 'partner' : 'customer'
    );
    setErrorMsg('');
    setSetupHint('');
    setForgotNotice('');
    setFieldErrors({});
    setPasswordInput('');
    setOtpInput('');
    setShowPassword(false);
  }, [initialMode, openSignal, loginOrigin]);

  useEffect(() => {
    if (mode !== 'otp-verify' || resendCooldown <= 0) return;
    const timer = window.setInterval(() => {
      setResendCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [mode, resendCooldown]);

  const handleGoogleSignIn = async (explicitRole?: ActiveSessionRole) => {
    if (isSubmitting) return;
    const effectiveRole = explicitRole || selectedRole;
    setErrorMsg('');
    setSetupHint('');
    setIsSubmitting(true);
    try {
      onRoleAuthenticated?.({ role: effectiveRole });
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

  const handlePasswordLoginSubmit = async (
    e: React.FormEvent,
    role: ActiveSessionRole
  ) => {
    e.preventDefault();
    if (isSubmitting) return;
    setErrorMsg('');
    setSetupHint('');
    setForgotNotice('');

    const parsed = parseValidMobileForAuth(mobilePasswordPhone);
    const errors: { phone?: string; password?: string } = {};
    if (!parsed) {
      errors.phone = isUr
        ? 'Sahi 11 hindson ka mobile number likhein (maslan 0300 1234567).'
        : 'Please enter a valid 11-digit mobile number (e.g. 0300 1234567).';
    }
    if (!passwordInput.trim()) {
      errors.password = isUr
        ? 'Apna password likhein.'
        : 'Please enter your password.';
    } else if (passwordInput.length < 6) {
      errors.password = isUr
        ? 'Password kam az kam 6 huroof ya hindson ka hona chahiye.'
        : 'Password must be at least 6 characters.';
    }

    if (errors.phone || errors.password || !parsed) {
      setFieldErrors(errors);
      setErrorMsg(errors.phone || errors.password || 'Invalid login details.');
      playErrorBeep();
      return;
    }

    if (!isFirebaseConfigured) {
      setErrorMsg(
        firebaseConfigError ||
          'Firebase is not configured properly. Cannot verify account.'
      );
      playErrorBeep();
      return;
    }

    setFieldErrors({});
    setIsSubmitting(true);
    try {
      if (auth.currentUser && auth.currentUser.isAnonymous) {
        await signOut(auth).catch(() => undefined);
      }

      onRoleAuthenticated?.({ role, phone: parsed.e164Phone });
      onTestOtpAuthenticated?.({
        phone: parsed.e164Phone,
        isPartnerLogin: role === 'partner',
      });

      const cred = await signInWithEmailAndPassword(auth, parsed.email, passwordInput);
      if (typeof auth.authStateReady === 'function') {
        await auth.authStateReady();
      }
      recordVerifiedTestOtpPhone(cred.user.uid, parsed.e164Phone);
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code || '';
      let msg = '';
      if (code === 'auth/user-not-found') {
        msg = isUr
          ? 'Is mobile number par koi account mojood nahi. Pehle Sign Up karein.'
          : 'No account found for this mobile number. Please Sign Up first.';
      } else if (
        code === 'auth/wrong-password' ||
        code === 'auth/invalid-credential' ||
        code === 'auth/invalid-login-credentials'
      ) {
        msg = isUr
          ? 'Ghalat mobile number ya password. Dobara check karein ya Sign Up karein.'
          : 'Wrong mobile number or password. Please check your details and try again.';
      } else if (code === 'auth/too-many-requests') {
        msg = isUr
          ? 'Bohat zyada ghalat koshishein. Thori dair baad dobara koshish karein.'
          : 'Too many failed attempts. Please wait a minute and try again.';
      } else if (code === 'auth/network-request-failed') {
        msg = isUr
          ? 'Internet connection check karein aur dobara koshish karein.'
          : 'Network error. Please check your internet connection and try again.';
      } else {
        msg =
          err instanceof Error && err.message
            ? err.message
            : isUr
            ? 'Login nahi ho saka. Dobara koshish karein.'
            : 'Unable to log in. Please verify your mobile number and password.';
      }
      setErrorMsg(msg);
      playErrorBeep();
    } finally {
      setIsSubmitting(false);
    }
  };

  const handlePasswordSignUpSubmit = async (
    e: React.FormEvent,
    role: ActiveSessionRole
  ) => {
    e.preventDefault();
    if (isSubmitting) return;
    setErrorMsg('');
    setSetupHint('');
    setForgotNotice('');

    const cleanName = fullNameInput.trim();
    const parsed = parseValidMobileForAuth(mobilePasswordPhone);
    const errors: { name?: string; phone?: string; password?: string } = {};

    if (cleanName.length < 2) {
      errors.name = isUr
        ? 'Apna poora naam likhein (kam az kam 2 huroof).'
        : 'Please enter your full name (at least 2 characters).';
    }
    if (!parsed) {
      errors.phone = isUr
        ? 'Sahi 11 hindson ka mobile number likhein (maslan 0300 1234567).'
        : 'Please enter a valid 11-digit mobile number (e.g. 0300 1234567).';
    }
    if (!passwordInput.trim() || passwordInput.length < 6) {
      errors.password = isUr
        ? 'Kam az kam 6 huroof ya hindson ka password rakhein.'
        : 'Please choose a password with at least 6 characters.';
    }

    if (errors.name || errors.phone || errors.password || !parsed) {
      setFieldErrors(errors);
      setErrorMsg(
        errors.name || errors.phone || errors.password || 'Please fill in all fields.'
      );
      playErrorBeep();
      return;
    }

    if (!isFirebaseConfigured) {
      setErrorMsg(
        firebaseConfigError ||
          'Firebase is not configured properly. Cannot create account.'
      );
      playErrorBeep();
      return;
    }

    setFieldErrors({});
    setIsSubmitting(true);
    try {
      if (auth.currentUser) {
        await signOut(auth).catch(() => undefined);
      }

      onRoleAuthenticated?.({
        role,
        phone: parsed.e164Phone,
        fullName: cleanName,
      });
      onTestOtpAuthenticated?.({
        phone: parsed.e164Phone,
        isPartnerLogin: role === 'partner',
      });

      const cred = await createUserWithEmailAndPassword(
        auth,
        parsed.email,
        passwordInput
      );
      await updateProfile(cred.user, { displayName: cleanName }).catch(
        () => undefined
      );
      if (typeof auth.authStateReady === 'function') {
        await auth.authStateReady();
      }
      recordVerifiedTestOtpPhone(cred.user.uid, parsed.e164Phone);
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code || '';
      let msg = '';
      if (code === 'auth/email-already-in-use') {
        msg = isUr
          ? 'Yeh mobile number pehle se register hai. Barah-e-karam Login karein.'
          : 'This mobile number is already registered. Please Login instead.';
      } else if (code === 'auth/weak-password') {
        msg = isUr
          ? 'Password kamzor hai. Kam az kam 6 huroof rakhein.'
          : 'Password is too weak. Please use at least 6 characters.';
      } else if (code === 'auth/network-request-failed') {
        msg = isUr
          ? 'Internet connection check karein aur dobara koshish karein.'
          : 'Network error. Please check your internet connection.';
      } else {
        msg =
          err instanceof Error && err.message
            ? err.message
            : isUr
            ? 'Account nahi ban saka. Dobara koshish karein.'
            : 'Unable to create account right now. Please try again.';
      }
      setErrorMsg(msg);
      playErrorBeep();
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
        onRoleAuthenticated?.({
          role: selectedRole,
          phone: e164Phone,
        });
        onTestOtpAuthenticated?.({
          phone: e164Phone,
          isPartnerLogin: selectedRole === 'partner',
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

                <div className="mb-6">
                  <p className="text-xs font-bold text-[#D4AF37] tracking-widest uppercase mb-1.5">
                    {isUr ? 'LahoreTask Khata' : 'LahoreTask Account'}
                  </p>
                  <h2 className="font-display text-2xl sm:text-3xl font-bold text-white tracking-tight">
                    {isUr ? 'Apna Khata Chunein' : 'Choose Login Type'}
                  </h2>
                  <p className="mt-1.5 text-sm text-slate-300 leading-relaxed">
                    {bookingPromptLabel
                      ? isUr
                        ? 'Booking pakki karne ke liye Customer Login chunein.'
                        : 'Choose Customer Login to confirm your booking.'
                      : isUr
                      ? 'Aage barhne ke liye Customer ya Partner chunein.'
                      : 'Select Customer or Partner to continue.'}
                  </p>
                </div>

                {/* 2 Big Choice Buttons */}
                <div className="space-y-3.5">
                  <button
                    type="button"
                    data-testid="choice-customer-login"
                    onClick={() => {
                      setSelectedRole('customer');
                      setErrorMsg('');
                      setSetupHint('');
                      setForgotNotice('');
                      setFieldErrors({});
                      setPasswordInput('');
                      setMode('customer-login');
                    }}
                    disabled={isSubmitting}
                    className="w-full min-h-[64px] px-5 py-3.5 rounded-2xl bg-[#D4AF37] hover:bg-[#E5C76B] active:scale-[0.99] shadow-[0_10px_28px_rgba(212,175,55,0.28)] transition-all flex items-center justify-between gap-3 text-left cursor-pointer disabled:opacity-60"
                  >
                    <div className="flex items-center gap-3.5">
                      <span className="w-10 h-10 rounded-xl bg-[#09090B]/15 flex items-center justify-center shrink-0">
                        <User className="w-5 h-5 text-[#09090B]" />
                      </span>
                      <div>
                        <span className="block text-base sm:text-lg font-extrabold text-[#09090B] leading-tight">
                          Customer Login
                        </span>
                        <span className="block text-xs font-semibold text-[#09090B]/80 mt-0.5">
                          {isUr
                            ? 'Khidmat book karein aur apni bookings dekhein'
                            : 'Book services & view My Jobs'}
                        </span>
                      </div>
                    </div>
                    <ArrowRight className="w-5 h-5 text-[#09090B] shrink-0" />
                  </button>

                  <button
                    type="button"
                    data-testid="choice-partner-login"
                    onClick={() => {
                      setSelectedRole('partner');
                      setErrorMsg('');
                      setSetupHint('');
                      setForgotNotice('');
                      setFieldErrors({});
                      setPasswordInput('');
                      setMode('partner-login');
                    }}
                    disabled={isSubmitting}
                    className="w-full min-h-[64px] px-5 py-3.5 rounded-2xl border-2 border-[#D4AF37]/65 bg-[#131620] hover:bg-[#1A1F2E] hover:border-[#D4AF37] active:scale-[0.99] shadow-[0_8px_24px_rgba(0,0,0,0.4)] transition-all flex items-center justify-between gap-3 text-left cursor-pointer disabled:opacity-60"
                  >
                    <div className="flex items-center gap-3.5">
                      <span className="w-10 h-10 rounded-xl bg-[#D4AF37]/15 border border-[#D4AF37]/40 flex items-center justify-center shrink-0">
                        <Briefcase className="w-5 h-5 text-[#D4AF37]" />
                      </span>
                      <div>
                        <span className="block text-base sm:text-lg font-extrabold text-white leading-tight">
                          Partner Login
                        </span>
                        <span className="block text-xs font-medium text-slate-300 mt-0.5">
                          {isUr
                            ? 'Kaam, offer aur kamai manage karein'
                            : 'Manage jobs, offers & payouts'}
                        </span>
                      </div>
                    </div>
                    <ArrowRight className="w-5 h-5 text-[#D4AF37] shrink-0" />
                  </button>
                </div>

                {/* New Customer / New Partner Sign Up */}
                <div className="mt-5 pt-4 border-t border-white/15 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    data-testid="choice-customer-signup"
                    onClick={() => {
                      setSelectedRole('customer');
                      setErrorMsg('');
                      setSetupHint('');
                      setForgotNotice('');
                      setFieldErrors({});
                      setPasswordInput('');
                      setMode('customer-signup');
                    }}
                    className="min-h-[44px] px-3.5 py-2.5 rounded-xl bg-[#131620] hover:bg-[#1A1F2E] border border-white/20 hover:border-[#D4AF37]/60 text-xs sm:text-sm font-bold text-[#F4E4B0] inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                  >
                    <UserPlus className="w-3.5 h-3.5 text-[#D4AF37] shrink-0" />
                    <span>New Customer? Sign Up</span>
                  </button>

                  <button
                    type="button"
                    data-testid="choice-partner-signup"
                    onClick={() => {
                      setSelectedRole('partner');
                      setErrorMsg('');
                      setSetupHint('');
                      setForgotNotice('');
                      setFieldErrors({});
                      setPasswordInput('');
                      setMode('partner-signup');
                    }}
                    className="min-h-[44px] px-3.5 py-2.5 rounded-xl bg-[#131620] hover:bg-[#1A1F2E] border border-white/20 hover:border-[#D4AF37]/60 text-xs sm:text-sm font-bold text-[#F4E4B0] inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                  >
                    <UserPlus className="w-3.5 h-3.5 text-[#D4AF37] shrink-0" />
                    <span>New Partner? Sign Up</span>
                  </button>
                </div>

                {errorMsg && (
                  <div
                    role="alert"
                    className="mt-4 text-sm font-medium text-red-200 bg-red-950/60 border border-red-500/40 rounded-lg px-3.5 py-2.5"
                  >
                    {errorMsg}
                  </div>
                )}

                {setupHint && (
                  <div className="mt-3 p-3.5 rounded-lg bg-[#131620] border border-[#D4AF37]/40 text-xs sm:text-sm text-slate-200 flex items-start gap-2">
                    <Info className="w-4 h-4 text-[#D4AF37] shrink-0 mt-0.5" />
                    <p className="leading-relaxed">{setupHint}</p>
                  </div>
                )}

                <div className="mt-6 pt-5 border-t border-white/10 flex items-start gap-3 text-xs sm:text-sm text-slate-400">
                  <ShieldCheck className="w-4 h-4 text-[#D4AF37] shrink-0 mt-0.5" />
                  <p className="leading-relaxed">
                    {isUr
                      ? 'Mehfooz LahoreTask login. Aapki bookings aur maloomat raazdari mein rehti hain.'
                      : 'Safe LahoreTask sign-in. Your bookings and details stay private.'}
                  </p>
                </div>
              </div>
            )}

            {(mode === 'customer-login' || mode === 'partner-login') && (() => {
              const roleForForm: ActiveSessionRole =
                mode === 'partner-login' ? 'partner' : 'customer';
              const isPartnerForm = roleForForm === 'partner';
              return (
                <form
                  key={mode}
                  onSubmit={(e) => void handlePasswordLoginSubmit(e, roleForForm)}
                  noValidate
                >
                  <button
                    type="button"
                    onClick={() => {
                      setErrorMsg('');
                      setSetupHint('');
                      setFieldErrors({});
                      setMode('choice');
                    }}
                    className="min-h-[44px] inline-flex items-center gap-1.5 text-sm font-bold text-[#D4AF37] hover:text-[#F4E4B0] mb-4 cursor-pointer"
                  >
                    <ArrowLeft className="w-4 h-4" />
                    <span>{isUr ? 'Wapis Jayein' : 'Back'}</span>
                  </button>

                  <div className="mb-5">
                    <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#D4AF37] mb-1">
                      {isPartnerForm ? (
                        <Briefcase className="w-3.5 h-3.5" />
                      ) : (
                        <User className="w-3.5 h-3.5" />
                      )}
                      <span>
                        {isPartnerForm ? 'LahoreTask Partner' : 'LahoreTask Customer'}
                      </span>
                    </span>
                    <h2 className="font-display text-2xl sm:text-3xl font-bold text-white">
                      {isPartnerForm ? 'Partner Login' : 'Customer Login'}
                    </h2>
                    <p className="mt-1 text-sm text-slate-300">
                      {isPartnerForm
                        ? isUr
                          ? 'Apna Partner mobile number aur password likhein.'
                          : 'Enter your registered Partner mobile number and password.'
                        : isUr
                        ? 'Apna Customer mobile number aur password likhein.'
                        : 'Enter your registered Customer mobile number and password.'}
                    </p>
                  </div>

                  <div className="space-y-4">
                    <div>
                      <label
                        htmlFor="login-mobile"
                        className="block text-xs font-bold text-[#F4E4B0] mb-1.5"
                      >
                        {isUr ? 'Mobile Number *' : 'Mobile Number *'}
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
                          id="login-mobile"
                          type="tel"
                          inputMode="tel"
                          autoComplete="tel"
                          placeholder="0300 1234567"
                          value={mobilePasswordPhone}
                          onChange={(e) => {
                            setMobilePasswordPhone(e.target.value);
                            if (fieldErrors.phone) {
                              setFieldErrors((prev) => ({ ...prev, phone: undefined }));
                            }
                            if (errorMsg) setErrorMsg('');
                          }}
                          className="flex-1 min-w-0 min-h-[46px] px-3 py-2.5 bg-transparent text-base text-white placeholder:text-slate-500 focus:outline-none tabular-nums"
                          required
                        />
                      </div>
                      {fieldErrors.phone && (
                        <p className="mt-1.5 text-xs font-bold text-red-400">
                          {fieldErrors.phone}
                        </p>
                      )}
                    </div>

                    <div>
                      <div className="flex items-center justify-between gap-2 mb-1.5">
                        <label
                          htmlFor="login-password"
                          className="block text-xs font-bold text-[#F4E4B0]"
                        >
                          {isUr ? 'Password *' : 'Password *'}
                        </label>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedRole(roleForForm);
                            setErrorMsg('');
                            setFieldErrors({});
                            setForgotNotice('');
                            setMode('forgot-password');
                          }}
                          className="text-xs font-bold text-[#D4AF37] hover:text-[#F4E4B0] underline underline-offset-4 cursor-pointer"
                        >
                          Forgot password?
                        </button>
                      </div>
                      <div
                        className={`flex items-center rounded-xl border bg-[#131620] overflow-hidden transition-colors ${
                          fieldErrors.password
                            ? 'border-red-500 ring-1 ring-red-500/60'
                            : 'border-white/20 focus-within:border-[#D4AF37]'
                        }`}
                      >
                        <Lock className="w-4 h-4 text-[#D4AF37] ml-3.5 shrink-0" />
                        <input
                          id="login-password"
                          type={showPassword ? 'text' : 'password'}
                          autoComplete="current-password"
                          placeholder={isUr ? 'Apna password likhein' : 'Enter password'}
                          value={passwordInput}
                          onChange={(e) => {
                            setPasswordInput(e.target.value);
                            if (fieldErrors.password) {
                              setFieldErrors((prev) => ({
                                ...prev,
                                password: undefined,
                              }));
                            }
                            if (errorMsg) setErrorMsg('');
                          }}
                          className="flex-1 min-w-0 min-h-[46px] px-3 py-2.5 bg-transparent text-base text-white placeholder:text-slate-500 focus:outline-none"
                          required
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword((prev) => !prev)}
                          aria-label={showPassword ? 'Hide password' : 'Show password'}
                          className="px-3 py-2.5 text-slate-400 hover:text-[#F4E4B0] cursor-pointer"
                        >
                          {showPassword ? (
                            <EyeOff className="w-4 h-4" />
                          ) : (
                            <Eye className="w-4 h-4" />
                          )}
                        </button>
                      </div>
                      {fieldErrors.password && (
                        <p className="mt-1.5 text-xs font-bold text-red-400">
                          {fieldErrors.password}
                        </p>
                      )}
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
                      disabled={isSubmitting}
                      className="w-full min-h-[50px] px-5 py-3 rounded-xl bg-[#D4AF37] hover:bg-[#E5C76B] active:scale-[0.99] text-[#09090B] text-base font-extrabold flex items-center justify-center gap-2 cursor-pointer transition-all disabled:opacity-60 shadow-[0_8px_24px_rgba(212,175,55,0.28)]"
                    >
                      {isSubmitting ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <ArrowRight className="w-4 h-4" />
                      )}
                      <span>{isSubmitting ? 'Logging in...' : 'Login'}</span>
                    </button>

                    <div className="pt-2 flex flex-col gap-2.5">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedRole(roleForForm);
                          setErrorMsg('');
                          setSetupHint('');
                          setFieldErrors({});
                          setPasswordInput('');
                          setMode(isPartnerForm ? 'partner-signup' : 'customer-signup');
                        }}
                        className="w-full min-h-[42px] px-4 py-2 rounded-xl border border-[#D4AF37]/40 bg-[#131620] hover:bg-[#1A1F2E] text-xs sm:text-sm font-bold text-[#F4E4B0] cursor-pointer transition-colors"
                      >
                        {isPartnerForm
                          ? 'New Partner? Sign Up'
                          : 'New Customer? Sign Up'}
                      </button>

                      <div className="relative py-1 flex items-center">
                        <div className="flex-grow border-t border-white/10" />
                        <span className="px-2.5 text-[11px] text-slate-400">
                          {isUr ? 'ya OTP / Google' : 'or sign in with OTP / Google'}
                        </span>
                        <div className="flex-grow border-t border-white/10" />
                      </div>

                      <div className="grid grid-cols-2 gap-2.5">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedRole(roleForForm);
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
                          className="min-h-[44px] px-3 py-2 rounded-xl border border-white/20 bg-[#131620] hover:border-[#D4AF37]/60 text-xs font-semibold text-white inline-flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <Phone className="w-3.5 h-3.5 text-[#D4AF37]" />
                          <span>SMS OTP</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => void handleGoogleSignIn(roleForForm)}
                          disabled={isSubmitting}
                          className="min-h-[44px] px-3 py-2 rounded-xl border border-white/20 bg-[#131620] hover:border-[#D4AF37]/60 text-xs font-semibold text-white inline-flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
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
                          <span>Google</span>
                        </button>
                      </div>
                    </div>
                  </div>
                </form>
              );
            })()}

            {(mode === 'customer-signup' || mode === 'partner-signup') && (() => {
              const roleForForm: ActiveSessionRole =
                mode === 'partner-signup' ? 'partner' : 'customer';
              const isPartnerForm = roleForForm === 'partner';
              return (
                <form
                  key={mode}
                  onSubmit={(e) => void handlePasswordSignUpSubmit(e, roleForForm)}
                  noValidate
                >
                  <button
                    type="button"
                    onClick={() => {
                      setErrorMsg('');
                      setSetupHint('');
                      setFieldErrors({});
                      setMode('choice');
                    }}
                    className="min-h-[44px] inline-flex items-center gap-1.5 text-sm font-bold text-[#D4AF37] hover:text-[#F4E4B0] mb-4 cursor-pointer"
                  >
                    <ArrowLeft className="w-4 h-4" />
                    <span>{isUr ? 'Wapis Jayein' : 'Back'}</span>
                  </button>

                  <div className="mb-5">
                    <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#D4AF37] mb-1">
                      <UserPlus className="w-3.5 h-3.5" />
                      <span>
                        {isPartnerForm ? 'New Partner Account' : 'New Customer Account'}
                      </span>
                    </span>
                    <h2 className="font-display text-2xl sm:text-3xl font-bold text-white">
                      {isPartnerForm ? 'Partner Sign Up' : 'Customer Sign Up'}
                    </h2>
                    <p className="mt-1 text-sm text-slate-300">
                      {isPartnerForm
                        ? isUr
                          ? 'Naya Partner account banayein aur Partner Portal mein jayein.'
                          : 'Create your Partner account with mobile number & password.'
                        : isUr
                        ? 'Naya Customer account banayein aur khidmat book karein.'
                        : 'Create your Customer account with mobile number & password.'}
                    </p>
                  </div>

                  <div className="space-y-4">
                    <div>
                      <label
                        htmlFor="signup-name"
                        className="block text-xs font-bold text-[#F4E4B0] mb-1.5"
                      >
                        {isUr ? 'Poora Naam *' : 'Full Name *'}
                      </label>
                      <input
                        id="signup-name"
                        type="text"
                        autoComplete="name"
                        placeholder={isUr ? 'e.g. Ali Raza' : 'e.g. Ali Raza'}
                        value={fullNameInput}
                        onChange={(e) => {
                          setFullNameInput(e.target.value);
                          if (fieldErrors.name) {
                            setFieldErrors((prev) => ({ ...prev, name: undefined }));
                          }
                          if (errorMsg) setErrorMsg('');
                        }}
                        className={`w-full min-h-[46px] px-3.5 py-2.5 rounded-xl border bg-[#131620] text-base text-white placeholder:text-slate-500 focus:outline-none ${
                          fieldErrors.name
                            ? 'border-red-500 ring-1 ring-red-500/60'
                            : 'border-white/20 focus:border-[#D4AF37]'
                        }`}
                        required
                      />
                      {fieldErrors.name && (
                        <p className="mt-1.5 text-xs font-bold text-red-400">
                          {fieldErrors.name}
                        </p>
                      )}
                    </div>

                    <div>
                      <label
                        htmlFor="signup-mobile"
                        className="block text-xs font-bold text-[#F4E4B0] mb-1.5"
                      >
                        {isUr ? 'Mobile Number *' : 'Mobile Number *'}
                      </label>
                      <div
                        className={`flex items-center rounded-xl border bg-[#131620] overflow-hidden ${
                          fieldErrors.phone
                            ? 'border-red-500 ring-1 ring-red-500/60'
                            : 'border-white/20 focus-within:border-[#D4AF37]'
                        }`}
                      >
                        <Phone className="w-4 h-4 text-[#D4AF37] ml-3.5 shrink-0" />
                        <input
                          id="signup-mobile"
                          type="tel"
                          inputMode="tel"
                          autoComplete="tel"
                          placeholder="0300 1234567"
                          value={mobilePasswordPhone}
                          onChange={(e) => {
                            setMobilePasswordPhone(e.target.value);
                            if (fieldErrors.phone) {
                              setFieldErrors((prev) => ({ ...prev, phone: undefined }));
                            }
                            if (errorMsg) setErrorMsg('');
                          }}
                          className="flex-1 min-w-0 min-h-[46px] px-3 py-2.5 bg-transparent text-base text-white placeholder:text-slate-500 focus:outline-none tabular-nums"
                          required
                        />
                      </div>
                      {fieldErrors.phone && (
                        <p className="mt-1.5 text-xs font-bold text-red-400">
                          {fieldErrors.phone}
                        </p>
                      )}
                    </div>

                    <div>
                      <label
                        htmlFor="signup-password"
                        className="block text-xs font-bold text-[#F4E4B0] mb-1.5"
                      >
                        {isUr ? 'Password (kam az kam 6 huroof) *' : 'Password (min 6 characters) *'}
                      </label>
                      <div
                        className={`flex items-center rounded-xl border bg-[#131620] overflow-hidden ${
                          fieldErrors.password
                            ? 'border-red-500 ring-1 ring-red-500/60'
                            : 'border-white/20 focus-within:border-[#D4AF37]'
                        }`}
                      >
                        <Lock className="w-4 h-4 text-[#D4AF37] ml-3.5 shrink-0" />
                        <input
                          id="signup-password"
                          type={showPassword ? 'text' : 'password'}
                          autoComplete="new-password"
                          placeholder={isUr ? 'Kam az kam 6 huroof' : 'At least 6 characters'}
                          value={passwordInput}
                          onChange={(e) => {
                            setPasswordInput(e.target.value);
                            if (fieldErrors.password) {
                              setFieldErrors((prev) => ({
                                ...prev,
                                password: undefined,
                              }));
                            }
                            if (errorMsg) setErrorMsg('');
                          }}
                          className="flex-1 min-w-0 min-h-[46px] px-3 py-2.5 bg-transparent text-base text-white placeholder:text-slate-500 focus:outline-none"
                          required
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword((prev) => !prev)}
                          aria-label={showPassword ? 'Hide password' : 'Show password'}
                          className="px-3 py-2.5 text-slate-400 hover:text-[#F4E4B0] cursor-pointer"
                        >
                          {showPassword ? (
                            <EyeOff className="w-4 h-4" />
                          ) : (
                            <Eye className="w-4 h-4" />
                          )}
                        </button>
                      </div>
                      {fieldErrors.password && (
                        <p className="mt-1.5 text-xs font-bold text-red-400">
                          {fieldErrors.password}
                        </p>
                      )}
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
                      disabled={isSubmitting}
                      className="w-full min-h-[50px] px-5 py-3 rounded-xl bg-[#D4AF37] hover:bg-[#E5C76B] active:scale-[0.99] text-[#09090B] text-base font-extrabold flex items-center justify-center gap-2 cursor-pointer transition-all disabled:opacity-60 shadow-[0_8px_24px_rgba(212,175,55,0.28)]"
                    >
                      {isSubmitting ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Check className="w-4 h-4" />
                      )}
                      <span>
                        {isSubmitting
                          ? 'Creating Account...'
                          : isPartnerForm
                          ? 'Sign Up as Partner'
                          : 'Sign Up'}
                      </span>
                    </button>

                    <div className="pt-1 flex flex-col gap-2 text-center">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedRole(roleForForm);
                          setErrorMsg('');
                          setFieldErrors({});
                          setMode(isPartnerForm ? 'partner-login' : 'customer-login');
                        }}
                        className="text-xs sm:text-sm font-bold text-[#D4AF37] hover:text-[#F4E4B0] underline underline-offset-4 cursor-pointer"
                      >
                        {isPartnerForm
                          ? 'Already a Partner? Partner Login'
                          : 'Already registered? Customer Login'}
                      </button>

                      {isPartnerForm && (
                        <button
                          type="button"
                          onClick={() => {
                            setErrorMsg('');
                            setSetupHint('');
                            onProviderAuthStepChange?.('form');
                            setProviderOpen(true);
                          }}
                          className="text-xs text-slate-300 hover:text-[#F4E4B0] underline underline-offset-4 cursor-pointer"
                        >
                          {isUr
                            ? 'Ya CNIC tasveeron ke sath Partner Form bharein'
                            : 'Or submit Partner CNIC application form directly'}
                        </button>
                      )}
                    </div>
                  </div>
                </form>
              );
            })()}

            {mode === 'forgot-password' && (
              <div>
                <button
                  type="button"
                  onClick={() => {
                    setErrorMsg('');
                    setFieldErrors({});
                    setForgotNotice('');
                    setMode(
                      selectedRole === 'partner' ? 'partner-login' : 'customer-login'
                    );
                  }}
                  className="min-h-[44px] inline-flex items-center gap-1.5 text-sm font-bold text-[#D4AF37] hover:text-[#F4E4B0] mb-4 cursor-pointer"
                >
                  <ArrowLeft className="w-4 h-4" />
                  <span>{isUr ? 'Wapis Jayein' : 'Back to Login'}</span>
                </button>

                <div className="mb-5">
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#D4AF37] mb-1">
                    <KeyRound className="w-3.5 h-3.5" />
                    <span>
                      {selectedRole === 'partner' ? 'Partner Account' : 'Customer Account'}
                    </span>
                  </span>
                  <h2 className="font-display text-2xl font-bold text-white">
                    Forgot Password
                  </h2>
                  <p className="mt-1.5 text-sm text-slate-300 leading-relaxed">
                    {isUr
                      ? 'Apna mobile number likhein. Aap SMS OTP se fori login kar sakte hain ya LahoreTask Helpline se password reset karwa sakte hain.'
                      : 'Enter your registered mobile number below. You can verify via SMS OTP or contact LahoreTask Support for password reset.'}
                  </p>
                </div>

                <div className="space-y-4">
                  <div>
                    <label
                      htmlFor="forgot-mobile"
                      className="block text-xs font-bold text-[#F4E4B0] mb-1.5"
                    >
                      Mobile Number *
                    </label>
                    <input
                      id="forgot-mobile"
                      type="tel"
                      inputMode="tel"
                      placeholder="0300 1234567"
                      value={mobilePasswordPhone}
                      onChange={(e) => {
                        setMobilePasswordPhone(e.target.value);
                        setErrorMsg('');
                        setForgotNotice('');
                      }}
                      className="w-full min-h-[46px] px-3.5 py-2.5 rounded-xl border border-white/20 bg-[#131620] text-base text-white placeholder:text-slate-500 focus:outline-none focus:border-[#D4AF37] tabular-nums"
                    />
                  </div>

                  {errorMsg && (
                    <div
                      role="alert"
                      className="text-sm font-semibold text-red-100 bg-red-950/75 border border-red-500/60 rounded-xl px-3.5 py-2.5"
                    >
                      {errorMsg}
                    </div>
                  )}

                  {forgotNotice && (
                    <div className="p-3.5 rounded-xl bg-[#131620] border border-[#D4AF37]/50 text-xs sm:text-sm text-slate-200 space-y-1.5">
                      <p className="font-bold text-[#F4E4B0]">{forgotNotice}</p>
                      <p className="text-slate-300">
                        {isUr
                          ? 'Agar aapne custom password rakha tha aur bhool gaye hain to LahoreTask Support 0321-8451920 par WhatsApp ya call karein.'
                          : 'For custom password reset assistance, message or call LahoreTask Support at 0321-8451920.'}
                      </p>
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      const parsed = parseValidMobileForAuth(mobilePasswordPhone);
                      if (!parsed) {
                        setErrorMsg(
                          isUr
                            ? 'Sahi 11 hindson ka mobile number likhein (maslan 0300 1234567).'
                            : 'Please enter a valid 11-digit mobile number (e.g. 0300 1234567).'
                        );
                        playErrorBeep();
                        return;
                      }
                      setErrorMsg('');
                      setForgotNotice(
                        isUr
                          ? `${parsed.e164Phone} ke liye recovery maloomat tayyar hain.`
                          : `Recovery instructions ready for ${parsed.e164Phone}.`
                      );
                    }}
                    className="w-full min-h-[48px] px-5 py-3 rounded-xl bg-[#D4AF37] hover:bg-[#E5C76B] text-[#09090B] text-sm font-extrabold cursor-pointer transition-colors"
                  >
                    {isUr ? 'Madad Haasil Karein' : 'Get Password Help'}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setErrorMsg('');
                      setSetupHint('');
                      setFieldErrors({});
                      setIsTestOtpMode(false);
                      setMode('phone-input');
                    }}
                    className="w-full min-h-[44px] px-4 py-2 rounded-xl border border-white/20 bg-[#131620] hover:border-[#D4AF37]/60 text-xs sm:text-sm font-semibold text-white cursor-pointer"
                  >
                    {isUr ? 'SMS OTP Se Login Karein' : 'Sign in with SMS OTP Instead'}
                  </button>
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
                    setMode(
                      selectedRole === 'partner' ? 'partner-login' : 'customer-login'
                    );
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
