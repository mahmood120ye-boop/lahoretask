import React, { useEffect, useRef, useState } from 'react';
import {
  signInWithPopup,
  signOut,
} from 'firebase/auth';
import {
  ArrowLeft,
  ArrowRight,
  Briefcase,
  Info,
  Loader2,
  ShieldCheck,
  User,
} from 'lucide-react';
import { getServiceAreasLahore, HERO_IMAGE } from '../data/services';
import {
  auth,
  firebaseConfigError,
  firebaseProjectId,
  googleProvider,
  isFirebaseConfigured,
} from '../firebase';
import { LanguageMode } from '../types';
import { ActiveSessionRole } from '../utils/authSession';
import { getStoredLanguage } from '../utils/i18n';
import { BrandLogo } from './BrandLogo';
import {
  ProviderAuthStep,
  ProviderDraft,
  ProviderRegistrationModal,
} from './ProviderRegistrationModal';
import { ResilientImage } from './ResilientImage';
import { playErrorBeep } from '../utils/sound';

export type LoginScreenMode =
  | 'choice'
  | 'customer-login'
  | 'partner-login';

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

const GoogleLogoSvg: React.FC = () => (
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
);

export const LoginScreen: React.FC<LoginScreenProps> = ({
  language = getStoredLanguage(),
  loginOrigin = 'customer',
  initialMode = 'choice',
  openSignal = 0,
  onRoleAuthenticated,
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

  const [errorMsg, setErrorMsg] = useState('');
  const [setupHint, setSetupHint] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isAwaitingRedirectSession, setIsAwaitingRedirectSession] = useState(false);

  useEffect(() => {
    if (!isAwaitingRedirectSession) return;
    const timerId = window.setTimeout(() => {
      setIsAwaitingRedirectSession(false);
      setIsSubmitting(false);
      setErrorMsg(
        isUr
          ? 'Login mein zyada waqt lag raha hai. Meharbani kar ke dobara koshish karein.'
          : 'Sign-in is taking longer than expected. Please try again.'
      );
    }, 8000);
    return () => window.clearTimeout(timerId);
  }, [isAwaitingRedirectSession, isUr]);

  useEffect(() => {
    setMode(initialMode);
    setSelectedRole(
      initialMode === 'partner-login' || loginOrigin === 'partner' ? 'partner' : 'customer'
    );
    setErrorMsg('');
    setSetupHint('');
    setIsAwaitingRedirectSession(false);
  }, [initialMode, openSignal, loginOrigin]);

  const handleGoogleSignIn = async (explicitRole?: ActiveSessionRole) => {
    if (isSubmitting) return;
    if (!isFirebaseConfigured) {
      setErrorMsg(
        firebaseConfigError ||
          'Firebase is not configured properly. Cannot sign in with Google.'
      );
      playErrorBeep();
      return;
    }
    const effectiveRole = explicitRole || selectedRole;
    setErrorMsg('');
    setSetupHint('');
    setIsSubmitting(true);
    try {
      if (auth.currentUser && auth.currentUser.isAnonymous) {
        await signOut(auth).catch(() => undefined);
      }
      onRoleAuthenticated?.({ role: effectiveRole });
      googleProvider.setCustomParameters({ prompt: 'select_account' });
      await signInWithPopup(auth, googleProvider);
      setIsAwaitingRedirectSession(true);
    } catch (err: unknown) {
      setIsAwaitingRedirectSession(false);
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
          `Firebase Console (${firebaseProjectId}) Setup: Authentication -> Sign-in method -> Enable Google & Email/Password, and add "${window.location.hostname}" and "lahoretask.com" under Authorized domains.`
        );
      } else if (code === 'auth/unauthorized-domain') {
        setErrorMsg(
          isUr
            ? 'Yeh domain abhi Firebase Auth mein shamil nahi hai.'
            : 'This domain is not yet allowed in Firebase Auth.'
        );
        setSetupHint(
          `Firebase Console (${firebaseProjectId}) -> Authentication -> Settings -> Authorized domains: Add "${window.location.hostname}" and "lahoretask.com".`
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
      playErrorBeep();
    } finally {
      setIsSubmitting(false);
    }
  };

  const renderGoogleButton = (roleForAction: ActiveSessionRole, testId: string) => (
    <button
      type="button"
      data-testid={testId}
      onClick={() => void handleGoogleSignIn(roleForAction)}
      disabled={isSubmitting}
      className="w-full min-h-[50px] px-4 py-3 rounded-xl bg-white hover:bg-slate-100 active:scale-[0.99] text-[#09090B] text-sm sm:text-base font-extrabold inline-flex items-center justify-center gap-2.5 cursor-pointer transition-all disabled:opacity-60 shadow-[0_8px_24px_rgba(255,255,255,0.12)]"
    >
      {isSubmitting ? <Loader2 className="w-4 h-4 animate-spin text-[#09090B]" /> : <GoogleLogoSvg />}
      <span>{isSubmitting ? 'Please wait...' : 'Continue with Google'}</span>
    </button>
  );

  if (isAwaitingRedirectSession) {
    return (
      <div className="min-h-screen bg-[#06070A] flex flex-col items-center justify-center p-6 text-white">
        <BrandLogo size="xl" className="mb-4 shadow-lg" />
        <p className="font-display text-xl tracking-wide text-white">LahoreTask</p>
        <div className="mt-3 flex items-center gap-2 text-sm font-medium text-[#E5C76B]">
          <Loader2 className="w-4 h-4 animate-spin" />
          <span>Please wait...</span>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#06070A] text-white flex flex-col lg:flex-row pb-24 md:pb-0">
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
                      : 'Select Customer or Partner to continue with Google.'}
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
                          Continue with Google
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
                          Continue with Google
                        </span>
                      </div>
                    </div>
                    <ArrowRight className="w-5 h-5 text-[#D4AF37] shrink-0" />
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
                <div key={mode}>
                  <button
                    type="button"
                    onClick={() => {
                      setErrorMsg('');
                      setSetupHint('');
                      if (mode === 'customer-login' && initialMode === 'customer-login' && onBackToHome) {
                        onBackToHome();
                      } else {
                        setMode('choice');
                      }
                    }}
                    className="min-h-[44px] inline-flex items-center gap-1.5 text-sm font-bold text-[#D4AF37] hover:text-[#F4E4B0] mb-4 cursor-pointer"
                  >
                    <ArrowLeft className="w-4 h-4" />
                    <span>
                      {mode === 'customer-login' && initialMode === 'customer-login' && onBackToHome
                        ? isUr
                          ? 'Khidmat Par Wapis Jayein'
                          : 'Back to Services'
                        : isUr
                        ? 'Wapis Jayein'
                        : 'Back'}
                    </span>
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
                      Continue with Google to continue.
                    </p>
                  </div>

                  <div className="space-y-4">
                    {renderGoogleButton(
                      roleForForm,
                      isPartnerForm ? 'partner-google-login' : 'customer-google-login'
                    )}

                    {errorMsg && (
                      <div
                        role="alert"
                        className="text-sm font-semibold text-red-100 bg-red-950/75 border border-red-500/60 rounded-xl px-3.5 py-2.5"
                      >
                        {errorMsg}
                      </div>
                    )}

                    {setupHint && (
                      <div className="p-3.5 rounded-lg bg-[#131620] border border-[#D4AF37]/40 text-xs sm:text-sm text-slate-200 flex items-start gap-2">
                        <Info className="w-4 h-4 text-[#D4AF37] shrink-0 mt-0.5" />
                        <p className="leading-relaxed">{setupHint}</p>
                      </div>
                    )}
                  </div>
                </div>
              );
            })()}

            <footer className="mt-6 pt-4 border-t border-white/10 flex flex-wrap items-center justify-end gap-4 text-xs text-slate-400">
              {onTriggerAdminLogin && mode !== 'customer-login' && (
                <button
                  type="button"
                  onClick={onTriggerAdminLogin}
                  className="text-slate-300 hover:text-[#F4E4B0] font-semibold underline underline-offset-4 cursor-pointer transition-colors"
                >
                  Admin Login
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
