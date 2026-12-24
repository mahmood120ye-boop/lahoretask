import React, { useEffect, useRef, useState } from 'react';
import {
  onAuthStateChanged,
  sendEmailVerification,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  User as FirebaseUser,
} from 'firebase/auth';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Info,
  KeyRound,
  Loader2,
  Lock,
  LogOut,
  MailCheck,
  RefreshCw,
  ShieldAlert,
  X,
} from 'lucide-react';
import { auth, firebaseProjectId, googleProvider } from '../firebase';
import {
  isOwnerAdminEmail,
  isVerifiedOwnerAdmin,
  OWNER_ADMIN_EMAIL,
} from '../services/firestoreService';
import { LanguageMode, UserProfile } from '../types';
import { getStoredLanguage } from '../utils/i18n';

const EMAIL_AUTH_DISABLED_KEY = 'lahoretask_email_auth_disabled';

interface AdminLoginScreenProps {
  currentUser: UserProfile | null;
  isAuthorizedAdmin: boolean;
  onExitAdmin: () => void;
  onAuthSuccess?: (firebaseUser?: FirebaseUser) => void;
  language?: LanguageMode;
}

export const AdminLoginScreen: React.FC<AdminLoginScreenProps> = ({
  currentUser,
  isAuthorizedAdmin,
  onExitAdmin,
  onAuthSuccess,
  language = getStoredLanguage(),
}) => {
  const isUr = language === 'ur';
  const [email, setEmail] = useState(OWNER_ADMIN_EMAIL);
  const [password, setPassword] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [toastMsg, setToastMsg] = useState('');
  const [verifyInfoMsg, setVerifyInfoMsg] = useState('');
  const [isSendingVerification, setIsSendingVerification] = useState(false);
  const [isCheckingVerification, setIsCheckingVerification] = useState(false);
  const [authUser, setAuthUser] = useState<FirebaseUser | null>(() => auth.currentUser);
  const [showConsoleGuide, setShowConsoleGuide] = useState(false);
  const [isEmailPasswordDisabled, setIsEmailPasswordDisabled] = useState<boolean>(() => {
    try {
      return window.sessionStorage.getItem(EMAIL_AUTH_DISABLED_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [isPasswordSubmitting, setIsPasswordSubmitting] = useState(false);
  const [isGoogleSubmitting, setIsGoogleSubmitting] = useState(false);

  const onAuthSuccessRef = useRef(onAuthSuccess);
  onAuthSuccessRef.current = onAuthSuccess;

  const showError = (message: string) => {
    setErrorMsg(message);
    setToastMsg(message);
  };

  // Auto-open Admin Panel ONLY when lahoretask@gmail.com is signed in AND email_verified is true
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (fbUser) => {
      setAuthUser(fbUser);
      if (fbUser && isVerifiedOwnerAdmin(fbUser)) {
        setErrorMsg('');
        setToastMsg('');
        setVerifyInfoMsg('');
        onAuthSuccessRef.current?.(fbUser);
      }
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    if (!toastMsg) return;
    const timer = window.setTimeout(() => setToastMsg(''), 7000);
    return () => window.clearTimeout(timer);
  }, [toastMsg]);

  const activeEmail = (authUser?.email || currentUser?.email || '').trim().toLowerCase();
  const isSignedInAsOwner = isOwnerAdminEmail(activeEmail);
  const isOwnerVerified = Boolean(authUser && isVerifiedOwnerAdmin(authUser));
  const isOwnerUnverified = Boolean(isSignedInAsOwner && !isOwnerVerified && !isAuthorizedAdmin);
  const hasDifferentAccountSignedIn = Boolean(
    (authUser || currentUser) && !isSignedInAsOwner && !isAuthorizedAdmin
  );

  const handleSignOut = async () => {
    setErrorMsg('');
    setToastMsg('');
    setVerifyInfoMsg('');
    try {
      await signOut(auth);
      setAuthUser(null);
    } catch (err: unknown) {
      showError(err instanceof Error ? err.message : 'Unable to sign out.');
    }
  };

  const handleSendVerificationEmail = async () => {
    const targetUser = auth.currentUser;
    if (!targetUser) return;
    setErrorMsg('');
    setToastMsg('');
    setVerifyInfoMsg('');
    setIsSendingVerification(true);
    try {
      await sendEmailVerification(targetUser);
      setVerifyInfoMsg(
        isUr
          ? `Verification email ${targetUser.email} par bhej di gayi hai. Inbox mein link par click kar ke wapis "Refresh Status" dabayein.`
          : `Verification email sent to ${targetUser.email}. Click the link in your inbox, then tap "Refresh Status" below.`
      );
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code || '';
      const rawMessage = err instanceof Error ? err.message : String(err || '');
      showError(
        `Could not send verification email${code ? ` (${code})` : ''}: ${rawMessage}`
      );
    } finally {
      setIsSendingVerification(false);
    }
  };

  const handleRefreshVerificationStatus = async () => {
    const targetUser = auth.currentUser;
    if (!targetUser) return;
    setErrorMsg('');
    setToastMsg('');
    setVerifyInfoMsg('');
    setIsCheckingVerification(true);
    try {
      await targetUser.reload();
      await targetUser.getIdToken(true);
      const refreshed = auth.currentUser;
      setAuthUser(refreshed);
      if (refreshed && isVerifiedOwnerAdmin(refreshed)) {
        onAuthSuccessRef.current?.(refreshed);
      } else {
        showError(
          isUr
            ? 'Email abhi tak verify nahi hui. Inbox/Spam check karein ya Google se login karein.'
            : 'Email is still not verified. Please click the verification link in your inbox/spam or sign in with Google instead.'
        );
      }
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code || '';
      const rawMessage = err instanceof Error ? err.message : String(err || '');
      showError(`Verification check failed${code ? ` (${code})` : ''}: ${rawMessage}`);
    } finally {
      setIsCheckingVerification(false);
    }
  };

  const handleEmailPasswordLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isPasswordSubmitting || isGoogleSubmitting) return;

    setErrorMsg('');
    setToastMsg('');
    setVerifyInfoMsg('');

    const trimmedEmail = email.trim();
    if (!trimmedEmail || !password) {
      showError(
        isUr
          ? 'Barah-e-karam Admin Email aur Password dono likhein.'
          : 'Please enter both admin email and password.'
      );
      return;
    }

    setIsPasswordSubmitting(true);
    try {
      const cred = await signInWithEmailAndPassword(auth, trimmedEmail, password);
      setAuthUser(cred.user);
      if (!isOwnerAdminEmail(cred.user.email)) {
        showError(
          isUr
            ? `"${cred.user.email || 'is khate'}" se login hua hai jo malik ka khata nahi hai. Barah-e-karam ${OWNER_ADMIN_EMAIL} se login karein.`
            : `Signed in as "${cred.user.email || 'this account'}", which is not the owner account. Please sign in with ${OWNER_ADMIN_EMAIL}.`
        );
        return;
      }
      if (!cred.user.emailVerified) {
        showError(
          isUr
            ? 'Email not verified — Admin Panel sirf verified email ke sath khulta hai.'
            : 'Email not verified. Please verify your email or sign in with Google instead.'
        );
        return;
      }
      onAuthSuccess?.(cred.user);
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code || '';
      const rawMessage = err instanceof Error ? err.message : String(err || '');
      if (code === 'auth/operation-not-allowed') {
        setIsEmailPasswordDisabled(true);
        try {
          window.sessionStorage.setItem(EMAIL_AUTH_DISABLED_KEY, '1');
        } catch {
          // Ignore storage errors
        }
        setShowConsoleGuide(true);
        showError(
          isUr
            ? `Email aur Password login Firebase mein band hai (${code}). Neeche "Malik Google Login" se ${OWNER_ADMIN_EMAIL} ke sath login karein.`
            : `Email/Password sign-in is OFF in Firebase Console (${code}). Use "Owner Google Login" with ${OWNER_ADMIN_EMAIL} below.`
        );
      } else if (
        code === 'auth/invalid-credential' ||
        code === 'auth/user-not-found' ||
        code === 'auth/wrong-password'
      ) {
        setShowConsoleGuide(true);
        showError(
          isUr
            ? `Admin Email ya Password ghalat hai (${code}).`
            : `Wrong admin email or password (${code}).`
        );
      } else {
        setShowConsoleGuide(true);
        showError(
          rawMessage
            ? isUr
              ? `Admin login nakaam (${code || 'error'}): ${rawMessage}`
              : `Admin login failed (${code || 'auth-error'}): ${rawMessage}`
            : isUr
            ? 'Admin ke taur par login nahi ho saka.'
            : 'Unable to login as admin.'
        );
      }
    } finally {
      setIsPasswordSubmitting(false);
    }
  };

  const handleGoogleOwnerSignIn = async () => {
    if (isGoogleSubmitting || isPasswordSubmitting) return;

    setErrorMsg('');
    setToastMsg('');
    setVerifyInfoMsg('');
    setIsGoogleSubmitting(true);
    try {
      googleProvider.setCustomParameters({ prompt: 'select_account' });
      const cred = await signInWithPopup(auth, googleProvider);
      setAuthUser(cred.user);
      if (!isOwnerAdminEmail(cred.user.email)) {
        showError(
          isUr
            ? `"${cred.user.email || 'is khate'}" se login hua hai jo malik ka khata nahi hai. Barah-e-karam ${OWNER_ADMIN_EMAIL} se login karein.`
            : `Signed in as "${cred.user.email || 'this account'}", which is not the owner account. Please sign in with ${OWNER_ADMIN_EMAIL}.`
        );
        return;
      }
      if (!cred.user.emailVerified) {
        showError('Email not verified. Please verify your email address before opening the Admin Panel.');
        return;
      }
      onAuthSuccess?.(cred.user);
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code || '';
      const rawMessage = err instanceof Error ? err.message : String(err || '');
      setShowConsoleGuide(true);
      if (code === 'auth/popup-blocked') {
        showError(
          isUr
            ? `Aapke browser ne Google khirki rok di hai (${code}). Popups ki ijazat dein aur dobara koshish karein.`
            : `Google popup was blocked by your browser (${code}). Please allow popups for this site and click "Owner Google Login" again.`
        );
      } else if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        showError(
          isUr
            ? `Google login khirki mukammal honay se pehle band ho gayi (${code}). Dobara ${OWNER_ADMIN_EMAIL} chunein.`
            : `Google sign-in popup closed before finishing (${code}). Click "Owner Google Login" and choose ${OWNER_ADMIN_EMAIL}.`
        );
      } else if (code === 'auth/operation-not-allowed') {
        showError(
          isUr
            ? `Firebase mein Google login abhi chalu nahi hai (${code}). Pehle Firebase mein Google chalu karein.`
            : `Google Sign-In is NOT enabled in Firebase Console yet (${code}). Enable Google under Authentication -> Sign-in method.`
        );
      } else if (code === 'auth/unauthorized-domain') {
        showError(
          isUr
            ? `Yeh website (${window.location.hostname}) Firebase mein shamil nahi hai (${code}). Ise Authorized domains mein shamil karein.`
            : `This domain (${window.location.hostname}) is not allowed in Firebase Auth (${code}). Add it under Authorized domains.`
        );
      } else {
        showError(
          rawMessage
            ? isUr
              ? `Google login nakaam (${code || 'error'}): ${rawMessage}`
              : `Google Login failed (${code || 'auth-error'}): ${rawMessage}`
            : isUr
            ? 'Google login nakaam raha. Neeche Firebase ki hidayat dekhein.'
            : 'Google sign-in failed. Please check Firebase Console settings below.'
        );
      }
    } finally {
      setIsGoogleSubmitting(false);
    }
  };

  const handleShowPasswordForm = () => {
    setIsEmailPasswordDisabled(false);
    setErrorMsg('');
    setToastMsg('');
    try {
      window.sessionStorage.removeItem(EMAIL_AUTH_DISABLED_KEY);
    } catch {
      // Ignore storage errors
    }
  };

  return (
    <div className="min-h-screen bg-[#06070A] flex items-center justify-center p-5 sm:p-8 text-white">
      {toastMsg && (
        <div
          role="alert"
          aria-live="assertive"
          className="fixed top-4 left-1/2 -translate-x-1/2 z-[100] w-[calc(100%-2rem)] max-w-md rounded-xl bg-red-950/95 border border-red-400/70 shadow-2xl px-4 py-3 text-xs sm:text-sm font-semibold text-red-50 flex items-start gap-2.5"
        >
          <AlertCircle className="w-4 h-4 text-red-300 shrink-0 mt-0.5" />
          <span className="flex-1 break-words leading-snug">{toastMsg}</span>
          <button
            type="button"
            aria-label="Dismiss error"
            onClick={() => setToastMsg('')}
            className="text-red-200 hover:text-white cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      <div className="w-full max-w-md bg-[#0B0D13] rounded-2xl border border-[#D4AF37]/35 shadow-2xl p-6 sm:p-9">
        <div className="flex items-center justify-between gap-2 mb-6">
          <button
            type="button"
            onClick={onExitAdmin}
            className="min-h-[44px] inline-flex items-center gap-1.5 text-xs font-bold text-[#D4AF37] hover:text-[#F4E4B0] cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>{isUr ? 'Wapis Jayein' : 'Back'}</span>
          </button>

          <div className="flex items-center gap-2">
            {(authUser || currentUser) && (
              <button
                type="button"
                onClick={() => void handleSignOut()}
                className="min-h-[36px] px-3 py-1.5 rounded-lg border border-white/20 hover:bg-white/10 text-xs font-bold text-slate-200 inline-flex items-center gap-1.5 cursor-pointer transition-colors"
              >
                <LogOut className="w-3.5 h-3.5 text-[#D4AF37]" />
                <span>{isUr ? 'Sign out' : 'Sign out'}</span>
              </button>
            )}
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#F4E4B0]">
              <Lock className="w-3.5 h-3.5 text-[#D4AF37]" />
              <span>{isUr ? 'Malik Panel' : 'Owner Panel'}</span>
            </span>
          </div>
        </div>

        <div className="mb-6">
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-white">
            {isUr ? 'Admin Login' : 'Admin Login'}
          </h1>
          <p className="mt-1.5 text-sm text-slate-300">
            {isOwnerUnverified
              ? isUr
                ? `${OWNER_ADMIN_EMAIL} ki tasdeeq zaroori hai. Verify karne ke baad hi Admin Panel khulay ga.`
                : `Verify ${OWNER_ADMIN_EMAIL} to unlock the Admin Panel, or sign in with Google instead.`
              : isOwnerVerified
              ? isUr
                ? `Aap ${OWNER_ADMIN_EMAIL} ke sath login hain.`
                : `You are signed in as ${OWNER_ADMIN_EMAIL}.`
              : isEmailPasswordDisabled
              ? isUr
                ? `Malik Panel kholnay ke liye ${OWNER_ADMIN_EMAIL} ke sath Google se login karein.`
                : `Sign in with Google using ${OWNER_ADMIN_EMAIL} to open the Owner Panel.`
              : isUr
              ? 'Bookings, partner aur kamai dekhne ke liye apna Admin Email aur Password likhein ya Google se login karein.'
              : 'Enter your owner email and password or use Owner Google Login to manage bookings, partners, and earnings.'}
          </p>
        </div>

        {isOwnerUnverified && (
          <div className="mb-5 p-4 rounded-xl bg-amber-950/45 border border-amber-400/55 space-y-3">
            <div className="flex items-start gap-2.5 text-xs text-amber-100 leading-relaxed">
              <MailCheck className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="text-sm font-extrabold text-amber-200">Email not verified</p>
                <p>
                  {isUr
                    ? `Aap ${OWNER_ADMIN_EMAIL} se login hain lekin aapka email verify nahi hai. Security rules ke mutabiq Admin Panel sirf verified email ke sath khulta hai.`
                    : `Signed in as ${OWNER_ADMIN_EMAIL}, but this email is not verified yet. The Admin Panel only opens when email_verified is true.`}
                </p>
              </div>
            </div>

            {verifyInfoMsg && (
              <p
                role="status"
                className="text-xs font-medium text-emerald-100 bg-emerald-950/60 border border-emerald-500/45 rounded-lg px-3 py-2"
              >
                {verifyInfoMsg}
              </p>
            )}

            <div className="flex flex-col gap-2">
              <button
                type="button"
                disabled={isSendingVerification}
                onClick={() => void handleSendVerificationEmail()}
                className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-[#D4AF37] hover:bg-[#E5C76B] text-[#09090B] text-xs sm:text-sm font-bold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60 transition-colors"
              >
                {isSendingVerification && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>
                  {isSendingVerification ? 'Sending...' : 'Send verification email'}
                </span>
              </button>

              <button
                type="button"
                disabled={isCheckingVerification}
                onClick={() => void handleRefreshVerificationStatus()}
                className="w-full min-h-[42px] px-4 py-2 rounded-xl bg-[#131620] hover:bg-[#1B2030] border border-[#D4AF37]/45 text-[#F4E4B0] text-xs font-bold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60 transition-colors"
              >
                {isCheckingVerification ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="w-3.5 h-3.5" />
                )}
                <span>{isCheckingVerification ? 'Checking...' : 'Refresh Status'}</span>
              </button>

              <button
                type="button"
                disabled={isGoogleSubmitting}
                onClick={() => void handleGoogleOwnerSignIn()}
                className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-white hover:bg-slate-100 text-[#09090B] text-xs sm:text-sm font-bold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60 transition-colors"
              >
                {isGoogleSubmitting && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>Sign in with Google instead</span>
              </button>
            </div>
          </div>
        )}

        {isOwnerVerified && (
          <div className="mb-5 p-4 rounded-xl bg-emerald-950/50 border border-emerald-500/45 space-y-3">
            <div className="flex items-start gap-2.5 text-xs text-emerald-100 leading-relaxed">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
              <p>
                {isUr ? 'Malik khata tasdeeq shuda hai: ' : 'Verified owner account: '}
                <span className="font-bold text-white">{OWNER_ADMIN_EMAIL}</span>
              </p>
            </div>
            <button
              type="button"
              onClick={() => onAuthSuccess?.(authUser || undefined)}
              className="w-full min-h-[46px] px-5 py-2.5 rounded-xl bg-[#D4AF37] hover:bg-[#E5C76B] text-[#09090B] text-sm font-bold flex items-center justify-center gap-2 cursor-pointer transition-colors"
            >
              <span>{isUr ? 'Admin Panel Kholein' : 'Open Admin Panel'}</span>
            </button>
          </div>
        )}

        {hasDifferentAccountSignedIn && (
          <div className="mb-5 p-3.5 rounded-xl bg-[#131620] border border-[#D4AF37]/40 flex items-start gap-2.5">
            <ShieldAlert className="w-4 h-4 text-[#D4AF37] shrink-0 mt-0.5" />
            <div className="text-xs text-slate-200 leading-relaxed">
              <p>
                {isUr ? 'Abhi aap ' : 'Signed in as '}
                <span className="font-bold text-white">
                  {authUser?.email || currentUser?.email || currentUser?.phone}
                </span>
                {isUr ? ' se login hain. Neeche ' : '. Sign in below with '}
                <span className="font-bold text-[#F4E4B0]">{OWNER_ADMIN_EMAIL}</span>
                {isUr ? ' ke sath login karein.' : '.'}
              </p>
              <button
                type="button"
                onClick={() => void handleSignOut()}
                className="mt-1.5 font-bold text-[#D4AF37] underline cursor-pointer"
              >
                {isUr ? 'Logout Karo' : 'Sign out'}
              </button>
            </div>
          </div>
        )}

        <form onSubmit={handleEmailPasswordLogin} className="space-y-4" noValidate>
          {!isEmailPasswordDisabled && !isOwnerUnverified && (
            <>
              <div>
                <label
                  htmlFor="admin-email"
                  className="block text-xs font-bold text-[#F4E4B0] mb-1.5"
                >
                  {isUr ? 'Admin Email' : 'Admin Email'}
                </label>
                <input
                  id="admin-email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder={OWNER_ADMIN_EMAIL}
                  className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-white/20 bg-[#131620] text-sm text-white focus:outline-none focus:border-[#D4AF37]"
                  required
                />
              </div>

              <div>
                <label
                  htmlFor="admin-password"
                  className="block text-xs font-bold text-[#F4E4B0] mb-1.5"
                >
                  {isUr ? 'Admin Password' : 'Admin Password'}
                </label>
                <input
                  id="admin-password"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={isUr ? 'Admin password likhein' : 'Enter admin password'}
                  className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-white/20 bg-[#131620] text-sm text-white focus:outline-none focus:border-[#D4AF37]"
                  required
                />
              </div>

              <button
                type="submit"
                className="w-full min-h-[48px] px-5 py-3 rounded-xl bg-[#D4AF37] hover:bg-[#E5C76B] text-[#09090B] text-sm font-bold flex items-center justify-center gap-2 cursor-pointer transition-colors"
              >
                {isPasswordSubmitting ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <KeyRound className="w-4 h-4" />
                )}
                <span>
                  {isPasswordSubmitting
                    ? isUr
                      ? 'Jaanch Jari Hai...'
                      : 'Checking...'
                    : isUr
                    ? 'Admin Login Karo'
                    : 'Admin Login'}
                </span>
              </button>

              <div className="relative py-2 flex items-center">
                <div className="flex-grow border-t border-white/15" />
                <span className="px-3 text-xs text-slate-400 font-medium">
                  {isUr ? 'ya' : 'or'}
                </span>
                <div className="flex-grow border-t border-white/15" />
              </div>
            </>
          )}

          {!isOwnerUnverified && (
            <button
              type="button"
              onClick={() => void handleGoogleOwnerSignIn()}
              className="w-full min-h-[48px] px-5 py-3 rounded-xl border border-white/20 bg-white hover:bg-slate-100 text-sm font-bold text-[#09090B] flex items-center justify-center gap-2.5 cursor-pointer transition-colors"
            >
              {isGoogleSubmitting ? (
                <Loader2 className="w-4 h-4 animate-spin text-[#09090B]" />
              ) : (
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
              )}
              <span>
                {isGoogleSubmitting
                  ? isUr
                    ? 'Google Khul Raha Hai...'
                    : 'Opening Google...'
                  : isUr
                  ? `Malik Google Login (${OWNER_ADMIN_EMAIL})`
                  : `Owner Google Login (${OWNER_ADMIN_EMAIL})`}
              </span>
            </button>
          )}

          {errorMsg && (
            <p
              role="alert"
              className="text-xs font-medium text-red-200 bg-red-950/60 border border-red-500/40 rounded-lg px-3 py-2.5 break-words"
            >
              {errorMsg}
            </p>
          )}

          {showConsoleGuide && (
            <div className="p-3.5 rounded-xl bg-[#131620] border border-[#D4AF37]/40 text-xs text-slate-200 space-y-2">
              <div className="flex items-start gap-2">
                <Info className="w-4 h-4 text-[#D4AF37] shrink-0 mt-0.5" />
                <div className="space-y-1.5 leading-relaxed">
                  <p className="font-bold text-[#F4E4B0]">
                    {isUr
                      ? `Firebase Login Hidayat (${firebaseProjectId}):`
                      : `Firebase Console Login Setup (${firebaseProjectId}):`}
                  </p>
                  {isUr ? (
                    <>
                      <p>
                        1. <span className="font-semibold text-white">Google Login:</span>{' '}
                        Authentication mein ja kar <span className="font-semibold">Google</span>{' '}
                        chalu karein aur{' '}
                        <span className="font-semibold">{window.location.hostname}</span> wa{' '}
                        <span className="font-semibold">lahoretask.com</span> ko Authorized domains mein shamil karein.
                      </p>
                      <p>
                        2. <span className="font-semibold text-white">Email aur Password:</span>{' '}
                        Sign-in method mein <span className="font-semibold">Email/Password</span>{' '}
                        chalu karein aur{' '}
                        <span className="font-semibold">{OWNER_ADMIN_EMAIL}</span> shamil karein.
                      </p>
                      <p>
                        3. <span className="font-semibold text-white">Pakistan (+92) SMS OTP:</span>{' '}
                        <span className="font-semibold">Phone</span> chalu karein aur SMS ilaqay mein{' '}
                        <span className="font-semibold">Pakistan (+92)</span> ki ijazat dein.
                      </p>
                    </>
                  ) : (
                    <>
                      <p>
                        1. <span className="font-semibold text-white">Google Login:</span> Authentication
                        -&gt; Sign-in method -&gt; Enable <span className="font-semibold">Google</span>,
                        and add <span className="font-semibold">{window.location.hostname}</span> &amp;{' '}
                        <span className="font-semibold">lahoretask.com</span> under Settings -&gt;
                        Authorized domains.
                      </p>
                      <p>
                        2. <span className="font-semibold text-white">Email / Password:</span>{' '}
                        Authentication -&gt; Sign-in method -&gt; Enable{' '}
                        <span className="font-semibold">Email/Password</span> (and add{' '}
                        <span className="font-semibold">{OWNER_ADMIN_EMAIL}</span> under Users).
                      </p>
                      <p>
                        3. <span className="font-semibold text-white">Pakistan (+92) SMS OTP:</span>{' '}
                        Authentication -&gt; Sign-in method -&gt; Enable{' '}
                        <span className="font-semibold">Phone</span>, and under Settings -&gt; SMS region
                        policy allow <span className="font-semibold">Pakistan (+92)</span>.
                      </p>
                    </>
                  )}
                </div>
              </div>
            </div>
          )}

          <div className="flex flex-col items-center gap-1.5 pt-1 text-center">
            <button
              type="button"
              onClick={() => setShowConsoleGuide((prev) => !prev)}
              className="text-xs font-semibold text-slate-400 hover:text-[#F4E4B0] underline cursor-pointer"
            >
              {showConsoleGuide
                ? isUr
                  ? 'Firebase hidayat chupayein'
                  : 'Hide Firebase Console setup instructions'
                : isUr
                ? 'Firebase Setup Hidayat Dekhein'
                : 'Firebase Console Setup Instructions (Google, Email & Pakistan SMS)'}
            </button>

            {isEmailPasswordDisabled && (
              <button
                type="button"
                onClick={handleShowPasswordForm}
                className="text-xs font-semibold text-[#D4AF37] hover:text-[#F4E4B0] underline cursor-pointer"
              >
                {isUr
                  ? 'Email aur Password chalu kar liya? Password login dikhayein'
                  : 'Enabled Email/Password in Firebase Console? Show password login'}
              </button>
            )}
          </div>
        </form>
      </div>
    </div>
  );
};
