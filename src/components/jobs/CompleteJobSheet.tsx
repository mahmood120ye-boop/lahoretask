import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  Check,
  CheckCircle2,
  KeyRound,
  Loader2,
  RefreshCw,
  X,
} from 'lucide-react';
import { formatPKR } from '../../data/services';
import {
  getJobEscrowBreakdownAmounts,
  partnerDirectCompleteJob,
  partnerSaveCompressedAfterWorkPhoto,
  partnerVerifyCompleteOtp,
} from '../../services/jobsService';
import { LanguageMode } from '../../types';
import { ServiceJobRequest } from '../../types/jobs';
import { compressImageFileToBase64Jpeg } from '../../utils/imageCompression';
import { isCompletedServiceJob } from '../../utils/workerMatching';

export interface CompleteJobSheetResult {
  patch: Partial<ServiceJobRequest>;
  split: {
    totalAmount: number;
    partnerPayout: number;
    platformFee: number;
  };
}

export interface CompleteJobSheetDraft {
  photoUrl?: string;
  otp?: string;
  otpVerified?: boolean;
}

interface CompleteJobSheetProps {
  job: ServiceJobRequest | null;
  language: LanguageMode;
  initialDraft?: CompleteJobSheetDraft;
  onDraftChange?: (jobId: string, draft: CompleteJobSheetDraft) => void;
  onPartialSync?: (jobId: string, patch: Partial<ServiceJobRequest>) => void;
  onClose: () => void;
  onCompleted: (jobId: string, result: CompleteJobSheetResult) => void;
}

const COMPLETE_SUBMIT_TIMEOUT_MS = 60_000;

function isConnectionOrTimeoutError(err: unknown): boolean {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return true;
  }
  const code = String((err as { code?: string })?.code || '').toLowerCase();
  const msg = (err instanceof Error ? err.message : String(err || '')).toLowerCase();
  return (
    msg === 'otp_network_error' ||
    msg === 'upload_timeout' ||
    code === 'unavailable' ||
    code === 'deadline-exceeded' ||
    msg.includes('unavailable') ||
    msg.includes('deadline-exceeded') ||
    msg.includes('network') ||
    msg.includes('offline') ||
    msg.includes('failed to fetch') ||
    msg.includes('timed out') ||
    msg.includes('timeout')
  );
}

function withDeadline<T>(promise: Promise<T>, ms: number, errorCode = 'UPLOAD_TIMEOUT'): Promise<T> {
  if (ms <= 0) {
    return Promise.reject(new Error(errorCode));
  }
  return new Promise<T>((resolve, reject) => {
    const timer = globalThis.setTimeout(() => {
      reject(new Error(errorCode));
    }, ms);
    promise.then(
      (val) => {
        globalThis.clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        globalThis.clearTimeout(timer);
        reject(err);
      }
    );
  });
}

function getFriendlyPhotoError(err: unknown, isUr: boolean): string {
  const code = err instanceof Error ? err.message : '';
  if (code === 'PHOTO_TOO_LARGE') {
    return isUr
      ? 'Photo bohat bari hai. Chhoti ya saaf photo dobara chunein.'
      : 'Photo is too large. Please try another photo.';
  }
  if (code === 'PHOTO_EMPTY' || code === 'PHOTO_UNREADABLE' || code === 'PHOTO_COMPRESS_FAILED') {
    return isUr
      ? 'Photo tayyar nahi ho saki. Dobara try karein ya doosri photo chunein.'
      : 'Photo could not be processed. Please try again or pick another photo.';
  }
  return isUr
    ? 'Connection masla hai, dobara koshish karein.'
    : 'Connection issue. Please try again.';
}

function getFriendlyOtpError(err: unknown, isUr: boolean): string {
  const code = err instanceof Error ? err.message : '';
  if (isConnectionOrTimeoutError(err)) {
    return isUr
      ? 'Connection masla hai, dobara koshish karein.'
      : 'Connection issue. Please try again.';
  }
  if (code === 'OTP_INVALID') {
    return isUr
      ? 'OTP ghalat hai, dobara check karein'
      : 'Incorrect OTP. Please check and try again.';
  }
  return isUr
    ? 'OTP check nahi ho saka. Dobara koshish karein.'
    : 'Could not verify OTP. Please try again.';
}

export const CompleteJobSheet: React.FC<CompleteJobSheetProps> = ({
  job,
  language,
  initialDraft,
  onDraftChange,
  onPartialSync,
  onClose,
  onCompleted,
}) => {
  const isUr = language === 'ur';
  const [pickedPhotoUrl, setPickedPhotoUrl] = useState<string>('');
  const [isCompressing, setIsCompressing] = useState(false);
  const [photoError, setPhotoError] = useState<string>('');
  const [otpInput, setOtpInput] = useState<string>('');
  const [otpError, setOtpError] = useState<string>('');
  const [submitError, setSubmitError] = useState<string>('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [uploadStage, setUploadStage] = useState<'idle' | 'verifying_otp' | 'uploading_photo' | 'completing'>('idle');
  const verifiedOtpForJobRef = useRef<string>('');
  const savedPhotoInSessionRef = useRef<string>('');
  const submitAttemptIdRef = useRef<number>(0);
  const initialDraftRef = useRef<CompleteJobSheetDraft | undefined>(initialDraft);
  initialDraftRef.current = initialDraft;

  // Restore draft state only when a different job is opened
  useEffect(() => {
    submitAttemptIdRef.current += 1;
    const draft = initialDraftRef.current;
    setPickedPhotoUrl(draft?.photoUrl || '');
    setIsCompressing(false);
    setPhotoError('');
    setOtpInput(draft?.otp || '');
    setOtpError('');
    setSubmitError('');
    setIsSubmitting(false);
    setUploadStage('idle');
    verifiedOtpForJobRef.current = draft?.otpVerified && draft?.otp ? draft.otp : '';
    savedPhotoInSessionRef.current = '';
  }, [job?.jobId]);

  // Prevent background scroll while open
  useEffect(() => {
    if (!job) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [job]);

  if (!job) return null;

  const escrowSplit = getJobEscrowBreakdownAmounts(job);
  const cash80Amount = escrowSplit.remaining80AfterWork;
  const cash80Label = cash80Amount > 0 ? formatPKR(cash80Amount) : '';
  const existingPhotoUrl = job.afterWorkPhotoUrl || savedPhotoInSessionRef.current || '';
  const activePhotoUrl = existingPhotoUrl || pickedPhotoUrl;
  const hasExistingPhoto = Boolean(existingPhotoUrl);
  const hasPhotoReady = Boolean(activePhotoUrl);
  const isAlreadyCompleted =
    isCompletedServiceJob(job.status) ||
    job.status === 'completed_awaiting_release' ||
    job.status === 'released' ||
    job.escrowStatus === 'released';
  const cleanOtp = otpInput.replace(/\D/g, '').slice(0, 4);
  const hasOtpReady = cleanOtp.length === 4;
  const canSubmit =
    hasPhotoReady && hasOtpReady && !isCompressing && !isSubmitting && !isAlreadyCompleted;

  const syncDraft = (nextPhoto: string, nextOtp: string, otpVerified?: boolean) => {
    onDraftChange?.(job.jobId, {
      photoUrl: nextPhoto || undefined,
      otp: nextOtp || undefined,
      otpVerified: Boolean(
        otpVerified ||
          job.completeOtpVerifiedAt ||
          (verifiedOtpForJobRef.current && verifiedOtpForJobRef.current === nextOtp)
      ),
    });
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const inputEl = e.currentTarget;
    const file = inputEl.files?.[0];
    if (!file) {
      inputEl.value = '';
      return;
    }

    setPhotoError('');
    setSubmitError('');
    setIsCompressing(true);
    try {
      // Aggressive compression for fast, reliable upload on slow mobile data
      const compressed = await compressImageFileToBase64Jpeg(file, {
        maxDimension: 720,
        maxBytes: 75 * 1024,
        initialQuality: 0.65,
      });
      setPickedPhotoUrl(compressed.dataUrl);
      syncDraft(compressed.dataUrl, cleanOtp);
    } catch (err) {
      console.error('[CompleteJobSheet] Photo compression failed:', err);
      setPhotoError(getFriendlyPhotoError(err, isUr));
    } finally {
      setIsCompressing(false);
      // Clear only after reading completes so mobile WebViews never revoke early
      inputEl.value = '';
    }
  };

  const executeCompletion = async () => {
    if (!canSubmit) return;

    setOtpError('');
    setPhotoError('');
    setSubmitError('');

    // Fail fast if offline so the partner keeps photo + OTP and sees Retry immediately
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setSubmitError(
        isUr
          ? 'Connection masla hai, dobara koshish karein.'
          : 'Connection issue. Please try again.'
      );
      return;
    }

    const attemptId = ++submitAttemptIdRef.current;
    const deadlineAt = Date.now() + COMPLETE_SUBMIT_TIMEOUT_MS;
    const getRemainingMs = () => Math.max(0, deadlineAt - Date.now());

    setIsSubmitting(true);

    try {
      // 1. Verify OTP first so an incorrect OTP never writes afterWorkPhotoUrl or changes status
      const alreadyVerifiedHere =
        Boolean(job.completeOtpVerifiedAt) || verifiedOtpForJobRef.current === cleanOtp;
      if (!alreadyVerifiedHere) {
        setUploadStage('verifying_otp');
        try {
          await withDeadline(
            partnerVerifyCompleteOtp(job.jobId, cleanOtp),
            getRemainingMs(),
            'UPLOAD_TIMEOUT'
          );
          if (submitAttemptIdRef.current !== attemptId) return;
          verifiedOtpForJobRef.current = cleanOtp;
          syncDraft(pickedPhotoUrl, cleanOtp, true);
          onPartialSync?.(job.jobId, {
            completeOtpAttempt: cleanOtp,
            completeOtpVerifiedAt: new Date().toISOString(),
          });
        } catch (err) {
          if (submitAttemptIdRef.current !== attemptId) return;
          if (isConnectionOrTimeoutError(err)) {
            setSubmitError(
              isUr
                ? 'Connection masla hai, dobara koshish karein.'
                : 'Connection issue. Please try again.'
            );
          } else {
            setOtpError(getFriendlyOtpError(err, isUr));
          }
          setIsSubmitting(false);
          setUploadStage('idle');
          return;
        }
      }

      // 2. Save newly picked compressed photo only if not already uploaded
      const nowIso = new Date().toISOString();
      let finalPhotoUrl = existingPhotoUrl;
      if (!hasExistingPhoto && pickedPhotoUrl) {
        setUploadStage('uploading_photo');
        try {
          await withDeadline(
            partnerSaveCompressedAfterWorkPhoto(job.jobId, pickedPhotoUrl),
            getRemainingMs(),
            'UPLOAD_TIMEOUT'
          );
          if (submitAttemptIdRef.current !== attemptId) return;
          finalPhotoUrl = pickedPhotoUrl;
          savedPhotoInSessionRef.current = pickedPhotoUrl;
          onPartialSync?.(job.jobId, {
            afterWorkPhotoUrl: pickedPhotoUrl,
            afterWorkUploadedAt: job.afterWorkUploadedAt || nowIso,
          });
        } catch (err) {
          if (submitAttemptIdRef.current !== attemptId) return;
          console.error('[CompleteJobSheet] Saving after-work photo failed:', err);
          if (isConnectionOrTimeoutError(err)) {
            setSubmitError(
              isUr
                ? 'Connection masla hai, dobara koshish karein.'
                : 'Connection issue. Please try again.'
            );
          } else {
            setPhotoError(getFriendlyPhotoError(err, isUr));
          }
          setIsSubmitting(false);
          setUploadStage('idle');
          return;
        }
      }

      // 3. Complete job & compute standard payout split
      setUploadStage('completing');
      const split = await withDeadline(
        partnerDirectCompleteJob(job),
        getRemainingMs(),
        'UPLOAD_TIMEOUT'
      );
      if (submitAttemptIdRef.current !== attemptId) return;

      onDraftChange?.(job.jobId, {});
      onCompleted(job.jobId, {
        patch: {
          status: 'completed_awaiting_release',
          completeOtpVerifiedAt: nowIso,
          ...(finalPhotoUrl
            ? {
                afterWorkPhotoUrl: finalPhotoUrl,
                afterWorkUploadedAt: job.afterWorkUploadedAt || nowIso,
              }
            : {}),
        },
        split,
      });
    } catch (err) {
      if (submitAttemptIdRef.current !== attemptId) return;
      console.error('[CompleteJobSheet] Completion failed:', err);
      setSubmitError(
        isConnectionOrTimeoutError(err)
          ? isUr
            ? 'Connection masla hai, dobara koshish karein.'
            : 'Connection issue. Please try again.'
          : isUr
          ? 'Kaam mukammal nahi ho saka. Dobara koshish karein.'
          : 'Could not complete the job. Please try again.'
      );
      setIsSubmitting(false);
      setUploadStage('idle');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await executeCompletion();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-xs p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="complete-job-sheet-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isSubmitting) onClose();
      }}
    >
      <div className="w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl bg-[#111520] border border-white/15 text-white shadow-2xl overflow-hidden max-h-[92vh] flex flex-col">
        {/* Mobile grab handle */}
        <div className="flex justify-center pt-2.5 sm:hidden">
          <div className="w-10 h-1 rounded-full bg-white/20" />
        </div>

        {/* Header */}
        <div className="flex items-start justify-between gap-3 px-5 pt-4 pb-3 border-b border-white/10">
          <div className="min-w-0">
            <h2
              id="complete-job-sheet-title"
              className="text-lg font-extrabold text-white tracking-tight"
            >
              {isUr ? 'Job Complete Karein' : 'Complete Job'}
            </h2>
            <p className="text-xs text-slate-400 truncate mt-0.5">
              {job.referenceCode}
              {job.subCategoryTitle ? ` · ${job.subCategoryTitle}` : ''}
            </p>
          </div>
          <button
            type="button"
            disabled={isSubmitting}
            onClick={onClose}
            aria-label={isUr ? 'Band karein' : 'Close'}
            className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 disabled:opacity-50 text-slate-200 inline-flex items-center justify-center shrink-0 cursor-pointer transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <form onSubmit={handleSubmit} className="overflow-y-auto px-5 py-4 space-y-5">
          {/* Step 1: After Work Photo */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span
                  className={`w-6 h-6 rounded-full text-xs font-extrabold inline-flex items-center justify-center ${
                    hasPhotoReady
                      ? 'bg-emerald-500 text-slate-950'
                      : 'bg-white/10 text-[#F4E4B0] border border-white/15'
                  }`}
                >
                  {hasPhotoReady ? <Check className="w-3.5 h-3.5 stroke-[3]" /> : '1'}
                </span>
                <span className="text-sm font-bold text-white">
                  {isUr ? 'Kaam Ke Baad Photo' : 'After Work Photo'}
                </span>
              </div>
              {hasPhotoReady && (
                <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-400">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>{isUr ? 'Photo tayyar hai' : 'Photo ready'}</span>
                </span>
              )}
            </div>

            {hasPhotoReady ? (
              <div className="rounded-xl bg-emerald-950/35 border border-emerald-500/40 p-3 flex items-center gap-3">
                <img
                  src={activePhotoUrl}
                  alt={isUr ? 'Kaam ke baad photo' : 'After work photo preview'}
                  className="w-16 h-16 rounded-lg object-cover border border-emerald-500/40 shrink-0 bg-black/40"
                />
                <div className="min-w-0 flex-1 space-y-1">
                  <p className="text-xs font-bold text-emerald-300 inline-flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>{isUr ? 'Photo tayyar hai' : 'Photo ready'}</span>
                  </p>
                  <p className="text-[11px] text-slate-300">
                    {hasExistingPhoto
                      ? isUr
                        ? 'Aap ki photo pehle se upload hai. Ab sirf OTP darj karein.'
                        : 'Your after-work photo is already uploaded. Just enter the OTP below.'
                      : isUr
                      ? 'Photo choti kar ke tayyar kar di gayi hai.'
                      : 'Compressed and ready to submit with OTP.'}
                  </p>
                  {!hasExistingPhoto && !isSubmitting && (
                    <label className="inline-flex items-center gap-1 text-[11px] font-bold text-[#F4E4B0] hover:underline cursor-pointer pt-0.5">
                      <Camera className="w-3 h-3" />
                      <span>{isUr ? 'Photo badlein' : 'Change photo'}</span>
                      <input
                        type="file"
                        accept="image/*"
                        disabled={isCompressing || isSubmitting}
                        className="sr-only"
                        onChange={handleFileChange}
                      />
                    </label>
                  )}
                </div>
              </div>
            ) : (
              <label
                className={`w-full min-h-[72px] px-4 py-3 rounded-2xl border-2 border-dashed flex flex-col items-center justify-center gap-1.5 text-center transition-colors ${
                  isCompressing
                    ? 'border-[#D4AF37]/50 bg-[#D4AF37]/10 cursor-wait'
                    : 'border-[#D4AF37]/60 bg-[#1A1F2E] hover:bg-[#22283A] cursor-pointer'
                }`}
              >
                {isCompressing ? (
                  <>
                    <Loader2 className="w-6 h-6 text-[#F4E4B0] animate-spin" />
                    <span className="text-sm font-bold text-[#F4E4B0]">
                      {isUr ? 'Photo tayyar ho rahi hai...' : 'Preparing photo...'}
                    </span>
                  </>
                ) : (
                  <>
                    <Camera className="w-6 h-6 text-[#F4E4B0]" />
                    <span className="text-sm font-extrabold text-white">
                      {isUr ? 'Photo Lein ya Gallery Se Chunein' : 'Take Photo or Choose from Gallery'}
                    </span>
                    <span className="text-[11px] text-slate-400">
                      {isUr
                        ? 'Kaam mukammal hone ke baad photo lagayein'
                        : 'Upload a photo showing completed work'}
                    </span>
                  </>
                )}
                <input
                  type="file"
                  accept="image/*"
                  disabled={isCompressing || isSubmitting}
                  className="sr-only"
                  onChange={handleFileChange}
                />
              </label>
            )}

            {photoError && (
              <p
                role="alert"
                className="text-xs font-semibold text-amber-200 bg-amber-950/50 border border-amber-500/40 rounded-xl px-3 py-2"
              >
                {photoError}
              </p>
            )}
          </div>

          {/* Step 2: 4-Digit Customer Complete OTP */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span
                  className={`w-6 h-6 rounded-full text-xs font-extrabold inline-flex items-center justify-center ${
                    hasOtpReady
                      ? 'bg-emerald-500 text-slate-950'
                      : 'bg-white/10 text-[#F4E4B0] border border-white/15'
                  }`}
                >
                  {hasOtpReady ? <Check className="w-3.5 h-3.5 stroke-[3]" /> : '2'}
                </span>
                <label htmlFor="complete-job-otp-input" className="text-sm font-bold text-white">
                  {isUr ? 'Customer OTP' : 'Customer Complete OTP'}
                </label>
              </div>
              {hasOtpReady && !otpError && (
                <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-400">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>{isUr ? 'OTP darj' : 'OTP entered'}</span>
                </span>
              )}
            </div>

            <div
              role="note"
              className="rounded-xl bg-amber-950/65 border border-amber-400/70 px-3.5 py-2.5 flex items-start gap-2.5 text-xs font-extrabold text-amber-100"
            >
              <AlertTriangle className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
              <span>
                {isUr
                  ? cash80Label
                    ? `Pehle customer se 80% cash (${cash80Label}) lein, phir OTP lagayein.`
                    : 'Pehle customer se 80% cash lein, phir OTP lagayein.'
                  : cash80Label
                  ? `Collect 80% cash (${cash80Label}) from the customer first, then enter OTP.`
                  : 'Collect 80% cash from the customer first, then enter OTP.'}
              </span>
            </div>

            <div className="relative">
              <KeyRound className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="complete-job-otp-input"
                type="tel"
                inputMode="numeric"
                pattern="[0-9]*"
                maxLength={4}
                autoComplete="one-time-code"
                disabled={isSubmitting}
                placeholder="• • • •"
                value={otpInput}
                onChange={(e) => {
                  const digits = e.target.value.replace(/\D/g, '').slice(0, 4);
                  setOtpInput(digits);
                  if (otpError) setOtpError('');
                  if (submitError) setSubmitError('');
                  syncDraft(pickedPhotoUrl, digits);
                }}
                className={`w-full min-h-[50px] pl-10 pr-4 rounded-xl bg-[#0B0D13] border text-lg font-extrabold text-white tracking-[0.55em] text-center tabular-nums placeholder:tracking-[0.4em] placeholder:text-slate-600 focus:outline-none transition-colors ${
                  otpError
                    ? 'border-amber-400/80 focus:border-amber-400'
                    : hasOtpReady
                    ? 'border-emerald-500/70 focus:border-emerald-400'
                    : 'border-white/20 focus:border-[#D4AF37]'
                }`}
              />
            </div>

            <p className="text-[11px] text-slate-400">
              {isUr
                ? 'Customer se 4-digit code le kar yahan likhein'
                : 'Enter the 4-digit code from the customer'}
            </p>

            {otpError && (
              <p
                role="alert"
                className="text-xs font-semibold text-amber-200 bg-amber-950/50 border border-amber-500/40 rounded-xl px-3 py-2"
              >
                {otpError}
              </p>
            )}
          </div>

          {/* Upload progress message so partner knows upload is active */}
          {isSubmitting && (uploadStage === 'uploading_photo' || (!hasExistingPhoto && pickedPhotoUrl)) && (
            <div
              role="status"
              aria-live="polite"
              className="rounded-xl bg-blue-950/55 border border-blue-400/50 px-3.5 py-2.5 flex items-center gap-2.5 text-xs font-bold text-blue-100"
            >
              <Loader2 className="w-4 h-4 text-blue-300 animate-spin shrink-0" />
              <span>
                {isUr
                  ? 'Photo upload ho rahi hai, intezar karein. Window band na karein.'
                  : 'Photo is uploading, please wait. Do not close this window.'}
              </span>
            </div>
          )}

          {/* Connection / timeout error box with Retry button (keeps photo + OTP intact) */}
          {submitError && (
            <div
              role="alert"
              className="rounded-xl bg-red-950/65 border border-red-400/60 px-3.5 py-3 flex flex-wrap items-center justify-between gap-2.5 text-xs text-red-100"
            >
              <span className="font-bold flex-1 min-w-[180px]">{submitError}</span>
              <button
                type="button"
                disabled={!canSubmit}
                onClick={() => void executeCompletion()}
                className="min-h-[36px] px-3.5 rounded-lg bg-[#D4AF37] hover:bg-[#E5C76B] text-[#09090B] text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 shrink-0"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>{isUr ? 'Dobara Koshish Karein' : 'Retry'}</span>
              </button>
            </div>
          )}

          {/* Final Action Button (hidden if job is already completed) */}
          {!isAlreadyCompleted && (
          <div className="pt-1 pb-2 sm:pb-0">
            <button
              type="submit"
              disabled={!canSubmit}
              className={`w-full min-h-[50px] px-4 rounded-xl font-extrabold text-sm inline-flex items-center justify-center gap-2 transition-all ${
                canSubmit
                  ? 'bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer shadow-lg shadow-emerald-950/50'
                  : 'bg-slate-700/70 text-slate-400 cursor-not-allowed'
              }`}
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>
                    {uploadStage === 'uploading_photo'
                      ? isUr
                        ? 'Photo upload ho rahi hai...'
                        : 'Uploading photo...'
                      : isUr
                      ? 'Mukammal ho raha hai...'
                      : 'Completing...'}
                  </span>
                </>
              ) : (
                <>
                  <CheckCircle2 className="w-4 h-4" />
                  <span>{isUr ? 'Job Complete Karein' : 'Complete Job'}</span>
                </>
              )}
            </button>
          </div>
          )}
        </form>
      </div>
    </div>
  );
};
