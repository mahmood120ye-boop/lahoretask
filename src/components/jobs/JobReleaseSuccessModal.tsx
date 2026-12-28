import React, { useEffect, useState } from 'react';
import { CheckCircle2, Loader2, Star, X } from 'lucide-react';
import { formatPKR } from '../../data/services';
import { extractFirestoreErrorMessage } from '../../firebase';
import { customerRateCompletedJob, getJobEscrowBreakdownAmounts } from '../../services/jobsService';
import { LanguageMode } from '../../types';
import { ServiceJobRequest } from '../../types/jobs';

interface JobReleaseSuccessModalProps {
  job: ServiceJobRequest | null;
  language: LanguageMode;
  onClose: () => void;
  onRated: (jobId: string, rating: number, review: string, submittedAt: string) => void;
}

export const JobReleaseSuccessModal: React.FC<JobReleaseSuccessModalProps> = ({
  job,
  language,
  onClose,
  onRated,
}) => {
  const isUr = language === 'ur';
  const [rating, setRating] = useState<number>(0);
  const [hoverStar, setHoverStar] = useState<number>(0);
  const [review, setReview] = useState<string>('');
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [submittedRating, setSubmittedRating] = useState<number | null>(null);

  useEffect(() => {
    setRating(job?.customerRating || 0);
    setHoverStar(0);
    setReview(job?.customerReview || '');
    setSubmitting(false);
    setErrorMsg('');
    setSubmittedRating(job?.customerRating ?? null);
  }, [job?.jobId, job?.customerRating, job?.customerReview]);

  useEffect(() => {
    if (!job) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [job]);

  if (!job) return null;

  const partnerName =
    (job.workerName || job.acceptedPartnerName || job.partnerName || '').trim() ||
    (isUr ? 'Partner' : 'Partner');
  const escrowSplit = getJobEscrowBreakdownAmounts(job);
  const activeStars = hoverStar || rating;

  const handleSubmitRating = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || rating < 1) return;
    setErrorMsg('');
    setSubmitting(true);
    try {
      const cleanReview = review.trim().slice(0, 400);
      await customerRateCompletedJob(job.jobId, rating, cleanReview);
      const submittedAt = new Date().toISOString();
      setSubmittedRating(rating);
      onRated(job.jobId, rating, cleanReview, submittedAt);
    } catch (err) {
      setErrorMsg(
        isUr
          ? `Rating save nahi ho saki: ${extractFirestoreErrorMessage(err)}`
          : `Could not save rating: ${extractFirestoreErrorMessage(err)}`
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="job-release-success-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting) onClose();
      }}
      className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto"
    >
      <div className="w-full max-w-md rounded-3xl bg-[#0B0D13] border-2 border-emerald-500/60 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 pt-4 pb-2">
          <span className="text-xs font-bold text-emerald-300 tabular-nums">
            {job.referenceCode}
          </span>
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            aria-label={isUr ? 'Band karein' : 'Close'}
            className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 text-slate-200 inline-flex items-center justify-center cursor-pointer disabled:opacity-50"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-6 pb-6 pt-2 text-center space-y-5">
          <div className="w-16 h-16 rounded-full bg-emerald-500/20 border-2 border-emerald-400 mx-auto flex items-center justify-center">
            <CheckCircle2 className="w-9 h-9 text-emerald-400" />
          </div>

          <div className="space-y-1.5">
            <h2
              id="job-release-success-title"
              className="text-xl sm:text-2xl font-extrabold text-white"
            >
              {isUr
                ? '✅ Job Completed Successfully'
                : '✅ Job Completed Successfully'}
            </h2>
            <p className="text-sm font-semibold text-[#F4E4B0]">
              {isUr
                ? 'Shukriya, partner ko rating dein'
                : 'Thank you, please rate the partner'}
            </p>
            <p className="text-xs text-slate-300">
              {partnerName}
              {escrowSplit.totalAmount > 0 ? ` · ${formatPKR(escrowSplit.totalAmount)}` : ''}
            </p>
          </div>

          {submittedRating ? (
            <div className="rounded-2xl bg-emerald-950/50 border border-emerald-500/50 p-4 space-y-3">
              <p className="text-sm font-extrabold text-emerald-300">
                {isUr
                  ? `Shukriya! Aap ne ★ ${submittedRating}/5 rating de di.`
                  : `Thank you! Rated ★ ${submittedRating}/5.`}
              </p>
              {review.trim() && (
                <p className="text-xs text-slate-200 italic">&ldquo;{review.trim()}&rdquo;</p>
              )}
              <button
                type="button"
                onClick={onClose}
                className="w-full min-h-[46px] rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-extrabold cursor-pointer transition-colors"
              >
                {isUr ? 'Mukammal / Band Karein' : 'Done'}
              </button>
            </div>
          ) : (
            <form onSubmit={(e) => void handleSubmitRating(e)} className="space-y-4 text-left">
              <div className="rounded-2xl bg-[#131620] border border-[#D4AF37]/30 p-4 space-y-3">
                <div className="flex items-center justify-center gap-1.5">
                  {[1, 2, 3, 4, 5].map((star) => (
                    <button
                      key={star}
                      type="button"
                      disabled={submitting}
                      onMouseEnter={() => setHoverStar(star)}
                      onMouseLeave={() => setHoverStar(0)}
                      onClick={() => setRating(star)}
                      aria-label={isUr ? `${star} star` : `Rate ${star} out of 5`}
                      className="p-2 rounded-xl hover:bg-white/5 cursor-pointer transition-transform active:scale-95"
                    >
                      <Star
                        className={`w-8 h-8 ${
                          activeStars >= star
                            ? 'text-[#D4AF37] fill-[#D4AF37]'
                            : 'text-slate-600'
                        }`}
                      />
                    </button>
                  ))}
                </div>

                <textarea
                  rows={2}
                  maxLength={400}
                  disabled={submitting}
                  placeholder={
                    isUr
                      ? 'Partner ke kaam ke baray mein likhein (optional)...'
                      : 'Write a short review about the partner (optional)...'
                  }
                  value={review}
                  onChange={(e) => setReview(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#0B0D13] border border-white/15 text-xs sm:text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-[#D4AF37]"
                />

                {errorMsg && (
                  <p
                    role="alert"
                    className="rounded-lg bg-red-950/75 border border-red-500/60 px-3 py-2 text-xs font-semibold text-red-100"
                  >
                    {errorMsg}
                  </p>
                )}
              </div>

              <div className="space-y-2">
                <button
                  type="submit"
                  disabled={rating < 1 || submitting}
                  className="w-full min-h-[48px] px-4 rounded-xl bg-[#D4AF37] hover:bg-[#E5C76B] disabled:opacity-45 text-[#09090B] text-sm font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer transition-colors"
                >
                  {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>{isUr ? 'Rating Jama Karein' : 'Submit Rating'}</span>
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={onClose}
                  className="w-full min-h-[40px] px-4 rounded-xl bg-transparent hover:bg-white/5 text-slate-400 hover:text-white text-xs font-semibold cursor-pointer transition-colors"
                >
                  {isUr ? 'Baad Mein / Band Karein' : 'Skip for Now'}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
