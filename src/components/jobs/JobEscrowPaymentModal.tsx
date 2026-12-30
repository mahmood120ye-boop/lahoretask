import React, { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Clock, Loader2, ShieldCheck, X } from 'lucide-react';
import { formatPKR } from '../../data/services';
import {
  customerSubmitEscrowPayment,
  extractPaymentRejectionReason,
  getJobEscrowBreakdownAmounts,
  INVALID_TID_ERROR_EN,
  INVALID_TID_ERROR_UR,
  isJobAdvanceAwaitingVerification,
  isJobEscrowConfirmed,
  isJobPaymentRejected,
  isValidNumericTransactionId,
  normalizeTransactionIdInput,
  REJECTED_PAYMENT_BANNER_EN,
  REJECTED_PAYMENT_BANNER_UR,
  sanitizeCustomerPaymentError,
} from '../../services/jobsService';
import { LanguageMode } from '../../types';
import { ServiceJobRequest } from '../../types/jobs';
import {
  formatJobDisplayStatusLabel,
  getAdvancePayButtonLabel,
  getEscrowBreakdownLabels,
} from '../../utils/i18n';
import { ManualEscrowPaymentSection } from '../ManualEscrowPaymentSection';
import { PaymentVerificationActions } from './PaymentVerificationActions';

interface JobEscrowPaymentModalProps {
  isOpen: boolean;
  job: ServiceJobRequest | null;
  language: LanguageMode;
  onClose: () => void;
  onPaymentSubmitted: (updatedJob: ServiceJobRequest) => void;
}

export const JobEscrowPaymentModal: React.FC<JobEscrowPaymentModalProps> = ({
  isOpen,
  job,
  language,
  onClose,
  onPaymentSubmitted,
}) => {
  const isUr = language === 'ur';
  const [paymentMethod, setPaymentMethod] = useState<'JazzCash' | 'EasyPaisa' | ''>('');
  const [methodError, setMethodError] = useState('');
  const [transactionId, setTransactionId] = useState('');
  const [senderMobile, setSenderMobile] = useState('');
  const [txnError, setTxnError] = useState('');
  const [submitError, setSubmitError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submittedInSession, setSubmittedInSession] = useState(false);

  useEffect(() => {
    setTransactionId('');
    setSenderMobile('');
    setMethodError('');
    setTxnError('');
    setSubmitError('');
    setSubmitting(false);
    setSubmittedInSession(false);
    if (job?.paymentMethod === 'EasyPaisa' || job?.paymentMethod === 'JazzCash') {
      setPaymentMethod(job.paymentMethod);
    } else {
      setPaymentMethod('');
    }
  }, [job?.jobId, job?.paymentMethod, isOpen]);

  if (!isOpen || !job) return null;

  const breakdown = getJobEscrowBreakdownAmounts(job);
  const isConfirmed = isJobEscrowConfirmed(job);
  const isAwaitingVerification =
    isJobAdvanceAwaitingVerification(job) || submittedInSession;
  const isRejected = isJobPaymentRejected(job) && !submittedInSession;
  const rejectionReason = isRejected ? extractPaymentRejectionReason(job) : '';
  const isTidValid = isValidNumericTransactionId(normalizeTransactionIdInput(transactionId));
  const canSubmit = Boolean(paymentMethod) && isTidValid && !submitting && !isAwaitingVerification;
  const advanceState: 'pending' | 'submitted' | 'confirmed' = isConfirmed
    ? 'confirmed'
    : isAwaitingVerification
    ? 'submitted'
    : 'pending';
  const breakdownLabels = getEscrowBreakdownLabels(language, advanceState);
  const modalStatusLabel = formatJobDisplayStatusLabel(
    {
      status: job.status,
      isEscrowActive: isConfirmed,
      isOfferAcceptedAwaitingPayment: !isConfirmed,
      isAwaitingVerification,
    },
    language
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || isAwaitingVerification || isConfirmed) return;
    if (!paymentMethod) {
      setMethodError(
        isUr
          ? 'Pehle tareeqa select karein (JazzCash ya EasyPaisa).'
          : 'Please select a payment method first (JazzCash or EasyPaisa).'
      );
      return;
    }
    const cleanTid = normalizeTransactionIdInput(transactionId);
    if (!isValidNumericTransactionId(cleanTid)) {
      setTxnError(isUr ? INVALID_TID_ERROR_UR : INVALID_TID_ERROR_EN);
      return;
    }
    setMethodError('');
    setTxnError('');
    setSubmitError('');
    setSubmitting(true);
    try {
      const updated = await customerSubmitEscrowPayment({
        job,
        paymentMethod,
        transactionId: cleanTid,
      });
      setSubmittedInSession(true);
      onPaymentSubmitted(updated);
    } catch (err) {
      setSubmitError(sanitizeCustomerPaymentError(err, isUr));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={isUr ? 'Booking Pakki Karein (20% Advance)' : 'Confirm Booking (20% Advance)'}
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting) {
          onClose();
        }
      }}
      className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5 overflow-y-auto"
    >
      <div className="w-full max-w-lg max-h-[92vh] overflow-y-auto rounded-3xl bg-[#090B10] border-2 border-[#D4AF37]/60 shadow-[0_20px_50px_rgba(0,0,0,0.85)]">
        <header className="sticky top-0 z-10 bg-[#121622]/95 backdrop-blur border-b border-[#D4AF37]/25 px-5 py-4 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[11px] font-extrabold uppercase tracking-wider text-[#D4AF37]">
              {isUr ? 'Booking Pakki Karein (20% Advance)' : 'Confirm Booking (20% Advance)'}
            </p>
            <div className="flex flex-wrap items-center gap-2 text-xs mt-0.5">
              <span className="font-bold text-[#E5C76B] tabular-nums">{job.referenceCode}</span>
              <span className="text-slate-500">·</span>
              <span
                className={`font-bold ${
                  isConfirmed
                    ? 'text-emerald-400'
                    : isAwaitingVerification
                    ? 'text-amber-300'
                    : 'text-[#F4E4B0]'
                }`}
              >
                {modalStatusLabel}
              </span>
            </div>
            <h2 className="text-base sm:text-lg font-extrabold text-white mt-0.5 truncate">
              {job.issueTitle}
            </h2>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            aria-label={isUr ? 'Band karein' : 'Close payment page'}
            className="w-9 h-9 rounded-xl bg-[#090B10] border border-white/20 hover:border-[#D4AF37] text-slate-300 hover:text-white flex items-center justify-center shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </header>

        <div className="p-4 sm:p-5 space-y-4">
          {isConfirmed ? (
            <div className="rounded-2xl bg-emerald-950/50 border border-emerald-500/50 p-4 space-y-2 text-sm">
              <div className="flex items-center gap-2 text-emerald-300 font-extrabold">
                <ShieldCheck className="w-5 h-5" />
                <span>{isUr ? 'Booking Confirm Ho Gayi' : 'Confirmed'}</span>
              </div>
              <p className="text-xs text-slate-200">
                {isUr
                  ? `Rs. ${breakdown.advance20Online} advance mil gaya, baqi Rs. ${breakdown.remaining80AfterWork} kaam ke baad.`
                  : `Rs. ${breakdown.advance20Online} advance received; remaining Rs. ${breakdown.remaining80AfterWork} payable after work.`}
              </p>
              <button
                type="button"
                onClick={onClose}
                className="w-full min-h-[44px] rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold cursor-pointer"
              >
                {isUr ? 'Band Karein' : 'Close'}
              </button>
            </div>
          ) : isAwaitingVerification ? (
            <div
              role="status"
              className="rounded-2xl bg-[#131620] border border-amber-400/60 p-4 space-y-3"
            >
              <div className="flex items-start gap-2.5">
                <Clock className="w-5 h-5 text-amber-300 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <p className="text-sm font-extrabold text-amber-200">
                    {isUr ? 'Payment Tasdeeq Baqi Hai' : 'Payment Verification Pending'}
                  </p>
                  <p className="text-xs text-slate-300">
                    {isUr
                      ? 'Aap ka Transaction ID mil gaya hai. Admin tasdeeq ke baad booking confirm ho jayegi.'
                      : 'Your Transaction ID has been submitted. Booking will be confirmed after Admin verification.'}
                  </p>
                </div>
              </div>
              <div className="rounded-xl bg-[#06070A] border border-white/10 p-3 space-y-1.5 text-xs tabular-nums">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-300 font-semibold">{breakdownLabels.totalRate}</span>
                  <span className="text-white font-extrabold">{formatPKR(breakdown.totalAmount)}</span>
                </div>
                <div className="flex items-start justify-between gap-2 pt-1 border-t border-white/10">
                  <span className="text-[#F4E4B0] font-bold">
                    {breakdownLabels.advanceTitle}
                    <span className="block text-[10px] font-normal text-slate-400">
                      {breakdownLabels.advanceSub}
                    </span>
                  </span>
                  <span className="text-[#F4E4B0] font-extrabold shrink-0">
                    {formatPKR(breakdown.advance20Online)}
                  </span>
                </div>
                <div className="flex items-start justify-between gap-2 pt-1 border-t border-white/10">
                  <span className="text-emerald-300 font-bold">
                    {breakdownLabels.afterWorkTitle}
                    <span className="block text-[10px] font-normal text-slate-400">
                      {breakdownLabels.afterWorkSub}
                    </span>
                  </span>
                  <span className="text-emerald-400 font-extrabold shrink-0">
                    {formatPKR(breakdown.remaining80AfterWork)}
                  </span>
                </div>
              </div>
              <PaymentVerificationActions
                jobKey={job.jobId}
                referenceCode={job.referenceCode}
                txnId={job.escrowTransactionId}
                language={language}
              />
              <button
                type="button"
                onClick={onClose}
                className="w-full min-h-[46px] rounded-xl bg-[#1A2030] border border-[#D4AF37]/45 text-[#F4E4B0] text-xs font-extrabold cursor-pointer"
              >
                {isUr ? 'Theek Hai / Band Karein' : 'Done / Close'}
              </button>
            </div>
          ) : (
            <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
              {isRejected && (
                <div
                  role="alert"
                  className="rounded-2xl bg-red-950/85 border-2 border-red-500/80 p-3.5 flex items-start gap-2.5 text-red-100"
                >
                  <AlertTriangle className="w-5 h-5 text-red-400 shrink-0 mt-0.5" />
                  <div className="space-y-1 text-xs leading-relaxed">
                    <p className="font-extrabold text-red-200">
                      {isUr ? REJECTED_PAYMENT_BANNER_UR : REJECTED_PAYMENT_BANNER_EN}
                    </p>
                    {rejectionReason && (
                      <p className="text-red-100/95">
                        <strong>{isUr ? 'Wajah:' : 'Reason:'}</strong> {rejectionReason}
                      </p>
                    )}
                  </div>
                </div>
              )}

              <ManualEscrowPaymentSection
                language={language}
                totalPriceDisplay={formatPKR(breakdown.totalAmount)}
                advanceAmount={breakdown.advance20Online}
                remainingAmount={breakdown.remaining80AfterWork}
                transactionId={transactionId}
                onTransactionIdChange={(val) => {
                  const cleanTid = normalizeTransactionIdInput(val);
                  setTransactionId(cleanTid);
                  if (txnError && isValidNumericTransactionId(cleanTid)) setTxnError('');
                  if (submitError) setSubmitError('');
                }}
                onTransactionIdBlur={() => {
                  const cleanTid = normalizeTransactionIdInput(transactionId);
                  if (
                    cleanTid.length > 0 &&
                    !isValidNumericTransactionId(cleanTid)
                  ) {
                    setTxnError(isUr ? INVALID_TID_ERROR_UR : INVALID_TID_ERROR_EN);
                  }
                }}
                transactionIdError={txnError}
                senderMobile={senderMobile}
                onSenderMobileChange={setSenderMobile}
                onPaymentMethodSelect={(method) => {
                  setPaymentMethod(method);
                  if (methodError) setMethodError('');
                }}
                selectedMethod={paymentMethod}
                methodError={methodError}
                showMethodSelectionPrompt
                idPrefix={`modal-${job.jobId}`}
              />

              {submitError && (
                <div
                  role="alert"
                  className="p-3 rounded-xl bg-red-950/80 border border-red-500/60 text-xs font-semibold text-red-100"
                >
                  {submitError}
                </div>
              )}

              <button
                type="submit"
                disabled={!canSubmit}
                className="w-full min-h-[52px] px-5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:bg-slate-700 disabled:text-slate-300 disabled:opacity-80 disabled:cursor-not-allowed text-white text-sm font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer shadow-lg transition-all"
              >
                {submitting ? (
                  <Loader2 className="w-5 h-5 animate-spin" />
                ) : (
                  <CheckCircle2 className="w-5 h-5" />
                )}
                <span>
                  {submitting
                    ? isUr
                      ? 'Submit ho raha hai...'
                      : 'Submitting...'
                    : getAdvancePayButtonLabel(language, formatPKR(breakdown.advance20Online))}
                </span>
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
