import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  Check,
  CheckCircle2,
  KeyRound,
  Loader2,
  Play,
  RefreshCw,
  X,
} from 'lucide-react';
import {
  partnerSaveCompressedBeforeWorkPhoto,
  partnerVerifyStartOtp,
} from '../../services/jobsService';
import { LanguageMode } from '../../types';
import { ServiceJobRequest } from '../../types/jobs';
import { compressImageFileToBase64Jpeg } from '../../utils/imageCompression';

export interface StartJobSheetDraft {
  photoUrl?: string;
  otp?: string;
}

interface StartJobSheetProps {
  job: ServiceJobRequest | null;
  language: LanguageMode;
  initialDraft?: StartJobSheetDraft;
  onDraftChange?: (jobId: string, draft: StartJobSheetDraft) => void;
  onPartialSync?: (jobId: string, patch: Partial<ServiceJobRequest>) => void;
  onClose: () => void;
  onStarted: (jobId: string, patch: Partial<ServiceJobRequest>) => void;
}

const START_SUBMIT_TIMEOUT_MS = 60_000;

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

export const StartJobSheet: React.FC<StartJobSheetProps> = ({
  job,
  language,
  initialDraft,
  onDraftChange,
  onPartialSync,
  onClose,
  onStarted,
}) => {
  const isUr = language === 'ur';
  const [pickedPhotoUrl, setPickedPhotoUrl] = useState<string>('');
  const [isCompressing, setIsCompressing] = useState(false);
  const [photoError, setPhotoError] = useState<string>('');
  const [otpInput, setOtpInput] = useState<string>('');
  const [otpError, setOtpError] = useState<string>('');
  const [submitError, setSubmitError] = useState<string>('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [uploadStage, setUploadStage] = useState<'idle' | 'uploading_photo' | 'verifying_otp'>('idle');
  const savedPhotoInSessionRef = useRef<string>('');
  const submitAttemptIdRef = useRef<number>(0);
  const initialDraftRef = useRef<StartJobSheetDraft | undefined>(initialDraft);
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

  const existingPhotoUrl = job.beforeWorkPhotoUrl || savedPhotoInSessionRef.current || '';
  const activePhotoUrl = existingPhotoUrl || pickedPhotoUrl;
  const hasExistingPhoto = Boolean(existingPhotoUrl);
  const hasPhotoReady = Boolean(activePhotoUrl);
  const cleanOtp = otpInput.replace(/\D/g, '').slice(0, 4);
  const hasOtpReady = cleanOtp.length === 4;
  const canSubmit = hasPhotoReady && hasOtpReady && !isCompressing && !isSubmitting;

  const syncDraft = (nextPhoto: string, nextOtp: string) => {
    onDraftChange?.(job.jobId, {
      photoUrl: nextPhoto || undefined,
      otp: nextOtp || undefined,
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
      // Compress using the same settings as After Work Photo
      const compressed = await compressImageFileToBase64Jpeg(file, {
        maxDimension: 720,
        maxBytes: 75 * 1024,
        initialQuality: 0.65,
      });
      setPickedPhotoUrl(compressed.dataUrl);
      syncDraft(compressed.dataUrl, cleanOtp);
    } catch (err) {
      console.error('[StartJobSheet] Before-work photo compression failed:', err);
      setPhotoError(getFriendlyPhotoError(err, isUr));
    } finally {
      setIsCompressing(false);
      inputEl.value = '';
    }
  };

  const executeStart = async () => {
    if (!canSubmit) return;

    setOtpError('');
    setPhotoError('');
    setSubmitError('');

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setSubmitError(
        isUr
          ? 'Connection masla hai, dobara koshish karein.'
          : 'Connection issue. Please try again.'
      );
      return;
    }

    const attemptId = ++submitAttemptIdRef.current;
    const deadlineAt = Date.now() + START_SUBMIT_TIMEOUT_MS;
    const getRemainingMs = () => Math.max(0, deadlineAt - Date.now());

    setIsSubmitting(true);

    try {
      const nowIso = new Date().toISOString();
      let finalPhotoUrl = existingPhotoUrl;

      // Update 1 (FIRST): Save Before Work Photo in its own updateDoc
      // Matches Firestore rule: affectedKeys().hasOnly(['beforeWorkPhotoUrl', 'beforeWorkUploadedAt', 'updatedAt'])
      if (!hasExistingPhoto && pickedPhotoUrl) {
        setUploadStage('uploading_photo');
        try {
          await withDeadline(
            partnerSaveCompressedBeforeWorkPhoto(job.jobId, pickedPhotoUrl),
            getRemainingMs(),
            'UPLOAD_TIMEOUT'
          );
          if (submitAttemptIdRef.current !== attemptId) return;
          finalPhotoUrl = pickedPhotoUrl;
          savedPhotoInSessionRef.current = pickedPhotoUrl;
          onPartialSync?.(job.jobId, {
            beforeWorkPhotoUrl: pickedPhotoUrl,
            beforeWorkUploadedAt: job.beforeWorkUploadedAt || nowIso,
          });
        } catch (err) {
          if (submitAttemptIdRef.current !== attemptId) return;
          console.error('[StartJobSheet] Saving before-work photo failed:', err);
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

      // Update 2 (SECOND): Verify Start OTP and set status = 'in_progress' in its own updateDoc
      // Matches Firestore rule: affectedKeys().hasOnly(['startOtpAttempt', 'startOtpVerifiedAt', 'status', 'updatedAt'])
      setUploadStage('verifying_otp');
      try {
        await withDeadline(
          partnerVerifyStartOtp(job.jobId, cleanOtp),
          getRemainingMs(),
          'UPLOAD_TIMEOUT'
        );
        if (submitAttemptIdRef.current !== attemptId) return;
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

      onDraftChange?.(job.jobId, {});
      onStarted(job.jobId, {
        status: 'in_progress',
        startOtpAttempt: cleanOtp,
        startOtpVerifiedAt: new Date().toISOString(),
        ...(finalPhotoUrl
          ? {
              beforeWorkPhotoUrl: finalPhotoUrl,
              beforeWorkUploadedAt: job.beforeWorkUploadedAt || nowIso,
            }
          : {}),
      });
    } catch (err) {
      if (submitAttemptIdRef.current !== attemptId) return;
      console.error('[StartJobSheet] Start job failed:', err);
      setSubmitError(
        isConnectionOrTimeoutError(err)
          ? isUr
            ? 'Connection masla hai, dobara koshish karein.'
            : 'Connection issue. Please try again.'
          : isUr
          ? 'Kaam shuru nahi ho saka. Dobara koshish karein.'
          : 'Could not start the job. Please try again.'
      );
      setIsSubmitting(false);
      setUploadStage('idle');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await executeStart();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-xs p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="start-job-sheet-title"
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
              id="start-job-sheet-title"
              className="text-lg font-extrabold text-white tracking-tight"
            >
              {isUr ? 'Kaam Shuru Karein' : 'Start Job'}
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
          {/* Step 1: Before Work Photo (Required for ALL categories) */}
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
                  {isUr ? 'Kaam Se Pehle Photo *' : 'Before Work Photo *'}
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
                  alt={isUr ? 'Kaam se pehle photo' : 'Before work photo preview'}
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
                        ? 'Aap ki pehle ki photo pehle se upload hai. Ab sirf Start OTP darj karein.'
                        : 'Your before-work photo is already uploaded. Just enter the Start OTP below.'
                      : isUr
                      ? 'Photo choti kar ke tayyar kar di gayi hai.'
                      : 'Compressed and ready to submit with Start OTP.'}
                  </p>
                  {!hasExistingPhoto && !isSubmitting && (
                    <label className="inline-flex items-center gap-1 text-[11px] font-bold text-[#F4E4B0] hover:underline cursor-pointer pt-0.5">
                      <Camera className="w-3 h-3" />
                      <span>{isUr ? 'Photo badlein' : 'Change photo'}</span>
                      <input
                        type="file"
                        accept="image/*"
                        capture="environment"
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
                      {isUr ? 'Kaam Se Pehle Photo Lein' : 'Take Before Work Photo'}
                    </span>
                    <span className="text-[11px] text-slate-400">
                      {isUr
                        ? 'Kaam shuru karne se pehle camera se photo lena zaroori hai'
                        : 'Required before entering Start OTP — take a live photo'}
                    </span>
                  </>
                )}
                <input
                  type="file"
                  accept="image/*"
                  capture="environment"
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

          {/* Step 2: 4-Digit Customer Start OTP */}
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
                <label htmlFor="start-job-otp-input" className="text-sm font-bold text-white">
                  {isUr ? 'Customer Start OTP' : 'Customer Start OTP'}
                </label>
              </div>
              {hasOtpReady && !otpError && (
                <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-400">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>{isUr ? 'OTP darj' : 'OTP entered'}</span>
                </span>
              )}
            </div>

            <div className="relative">
              <KeyRound className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="start-job-otp-input"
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
                ? 'Customer se 4-digit Start OTP le kar yahan likhein'
                : 'Enter the 4-digit Start OTP from the customer'}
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

          {/* Upload progress indicator */}
          {isSubmitting && uploadStage === 'uploading_photo' && (
            <div
              role="status"
              aria-live="polite"
              className="rounded-xl bg-blue-950/55 border border-blue-400/50 px-3.5 py-2.5 flex items-center gap-2.5 text-xs font-bold text-blue-100"
            >
              <Loader2 className="w-4 h-4 text-blue-300 animate-spin shrink-0" />
              <span>
                {isUr
                  ? 'Before photo upload ho rahi hai, intezar karein...'
                  : 'Uploading before-work photo, please wait...'}
              </span>
            </div>
          )}

          {/* Connection / timeout error box with Retry button */}
          {submitError && (
            <div
              role="alert"
              className="rounded-xl bg-red-950/65 border border-red-400/60 px-3.5 py-3 flex flex-wrap items-center justify-between gap-2.5 text-xs text-red-100"
            >
              <span className="font-bold flex-1 min-w-[180px]">{submitError}</span>
              <button
                type="button"
                disabled={!canSubmit}
                onClick={() => void executeStart()}
                className="min-h-[36px] px-3.5 rounded-lg bg-[#D4AF37] hover:bg-[#E5C76B] text-[#09090B] text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 shrink-0"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>{isUr ? 'Dobara Koshish Karein' : 'Retry'}</span>
              </button>
            </div>
          )}

          {/* Final Action Button */}
          <div className="pt-1 pb-2 sm:pb-0">
            <button
              type="submit"
              disabled={!canSubmit}
              className={`w-full min-h-[50px] px-4 rounded-xl font-extrabold text-sm inline-flex items-center justify-center gap-2 transition-all ${
                canSubmit
                  ? 'bg-blue-600 hover:bg-blue-500 text-white cursor-pointer shadow-lg shadow-blue-950/50'
                  : 'bg-slate-700/70 text-slate-400 cursor-not-allowed'
              }`}
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>
                    {uploadStage === 'uploading_photo'
                      ? isUr
                        ? 'Photo save ho rahi hai...'
                        : 'Saving photo...'
                      : isUr
                      ? 'Kaam shuru ho raha hai...'
                      : 'Starting job...'}
                  </span>
                </>
              ) : (
                <>
                  <Play className="w-4 h-4" />
                  <span>{isUr ? 'Kaam Shuru Karein' : 'Start Job'}</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
