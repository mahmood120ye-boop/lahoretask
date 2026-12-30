import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  BadgeCheck,
  Check,
  CheckCircle2,
  Loader2,
  Lock,
  MapPin,
  MessageCircle,
  Phone,
  Send,
  ShieldAlert,
  ShieldCheck,
  Star,
  Users,
  Wallet,
  X,
  XCircle,
} from 'lucide-react';
import { ADMIN_CONTACT_PHONE, formatAreaOptionLabel, formatPKR } from '../../data/services';
import {
  customerAcceptJobChatOffer,
  customerRejectJobChatOffer,
  customerSubmitEscrowPayment,
  extractPaymentRejectionReason,
  getChatLastReadTime,
  getJobEscrowBreakdownAmounts,
  INVALID_TID_ERROR_EN,
  INVALID_TID_ERROR_UR,
  isJobAdvanceAwaitingVerification,
  isJobEscrowConfirmed,
  isJobEscrowUnpaid,
  isJobOfferAcceptedAwaitingPayment,
  isJobPaymentRejected,
  isValidNumericTransactionId,
  normalizeTransactionIdInput,
  REJECTED_PAYMENT_BANNER_EN,
  REJECTED_PAYMENT_BANNER_UR,
  sanitizeCustomerPaymentError,
  sendJobChatMessage,
  sendJobChatOffer,
  setChatLastReadTime,
  subscribeJobChatMessages,
} from '../../services/jobsService';
import { buildOfficialWhatsappSupportUrl } from '../../services/rentalService';
import { LanguageMode, WorkerProfile } from '../../types';
import {
  ChatOfferStatus,
  SERVICE_JOB_STATUS,
  ServiceJobChatMessage,
  ServiceJobRequest,
} from '../../types/jobs';
import {
  CHAT_ANTI_BYPASS_WARNING_EN,
  CHAT_ANTI_BYPASS_WARNING_UR,
  checkDirectContactViolation,
  SERVICE_QUICK_CHAT_BUTTONS,
} from '../../utils/chatFilter';
import { computeServiceCommissionSplit } from '../../utils/commission';
import {
  computeHandymanEscrowAdvance,
  getJobCategoryDisplayName,
  isPendingServiceJobExpired,
} from '../../utils/handymanAutoDetect';
import {
  formatJobDisplayStatusLabel,
  getAdvancePayButtonLabel,
  getEscrowBreakdownLabels,
  getPartnerAwaitingVerificationLabel,
  isScheduledDateBeforeTodayPK,
} from '../../utils/i18n';

interface MaskedJobChatModalProps {
  isOpen: boolean;
  job: ServiceJobRequest;
  currentUserUid: string;
  currentUserRole: 'customer' | 'partner' | 'admin';
  currentUserDisplayName: string;
  language?: LanguageMode;
  workerProfile?: WorkerProfile | null;
  onClose: () => void;
  onOpenPayment?: (job: ServiceJobRequest) => void;
  onJobUpdated?: (updatedJob: ServiceJobRequest) => void;
  onOfferSent?: (job: ServiceJobRequest, amount: number, offerId: string) => void;
  onMessagesRead?: (jobId: string) => void;
}

export const MaskedJobChatModal: React.FC<MaskedJobChatModalProps> = ({
  isOpen,
  job,
  currentUserUid,
  currentUserRole,
  currentUserDisplayName,
  language = 'en',
  workerProfile,
  onClose,
  onOpenPayment,
  onJobUpdated,
  onOfferSent,
  onMessagesRead,
}) => {
  const isUr = language === 'ur';
  const breakdownLabels = getEscrowBreakdownLabels(language);
  const [messages, setMessages] = useState<ServiceJobChatMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [warning, setWarning] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const bottomRef = useRef<HTMLDivElement | null>(null);

  // Worker Send Offer modal state
  const [isOfferModalOpen, setIsOfferModalOpen] = useState(false);
  const [offerAmountInput, setOfferAmountInput] = useState('');
  const [offerNoteInput, setOfferNoteInput] = useState('');
  const [pendingConfirmOffer, setPendingConfirmOffer] = useState<{
    amount: number;
    note?: string;
  } | null>(null);
  const [submittingOffer, setSubmittingOffer] = useState(false);
  const submittingOfferRef = useRef(false);
  const [offerSentInSession, setOfferSentInSession] = useState(false);

  // Customer selected worker thread (when multiple workers have messaged/offered)
  const [selectedPartnerThreadUid, setSelectedPartnerThreadUid] = useState<string | null>(null);

  // Action busy state for accept/reject
  const [actionBusyMessageId, setActionBusyMessageId] = useState<string | null>(null);

  // Inline 20% Escrow payment submission state inside chat (Admin verification required)
  const [inlinePayMethod, setInlinePayMethod] = useState<'JazzCash' | 'EasyPaisa' | ''>('');
  const [inlineTid, setInlineTid] = useState('');
  const [payingInline, setPayingInline] = useState(false);
  const [submittedTxnInSession, setSubmittedTxnInSession] = useState(false);
  const [copiedWallet, setCopiedWallet] = useState(false);

  const [showInlinePayFallback, setShowInlinePayFallback] = useState(false);

  useEffect(() => {
    setSubmittedTxnInSession(false);
    setShowInlinePayFallback(false);
    setInlinePayMethod('');
    setInlineTid('');
  }, [job.jobId]);

  useEffect(() => {
    if (isJobEscrowUnpaid(job)) {
      setSubmittedTxnInSession(false);
    }
  }, [job.escrowStatus]);

  const isAwaitingVerification =
    isJobAdvanceAwaitingVerification(job) || submittedTxnInSession;

  const isEscrowConfirmed = isJobEscrowConfirmed(job);
  const isOfferAcceptedJob = isJobOfferAcceptedAwaitingPayment(job) || isEscrowConfirmed;

  const partnerFilter = currentUserRole === 'partner' ? currentUserUid : undefined;

  const onMessagesReadRef = useRef(onMessagesRead);
  onMessagesReadRef.current = onMessagesRead;
  const latestMsgMsRef = useRef(0);

  // Subscribe to chat messages
  useEffect(() => {
    if (!isOpen || !job.jobId) return;
    setChatLastReadTime(job.jobId, currentUserUid);
    onMessagesReadRef.current?.(job.jobId);
    const unsub = subscribeJobChatMessages(
      job.jobId,
      (list) => {
        setMessages(list);
        const maxMsgMs = list.reduce((max, m) => {
          const parsed = m.createdAt ? Date.parse(m.createdAt) : 0;
          return Number.isFinite(parsed) && parsed > max ? parsed : max;
        }, 0);
        latestMsgMsRef.current = Math.max(latestMsgMsRef.current, maxMsgMs);
        setChatLastReadTime(job.jobId, currentUserUid, latestMsgMsRef.current);
        onMessagesReadRef.current?.(job.jobId);
        window.setTimeout(() => {
          bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
        }, 80);
      },
      partnerFilter
    );
    return () => {
      setChatLastReadTime(job.jobId, currentUserUid, latestMsgMsRef.current);
      onMessagesReadRef.current?.(job.jobId);
      unsub();
    };
  }, [isOpen, job.jobId, currentUserUid, partnerFilter]);

  // Extract unique worker participants for customer multi-worker chat view
  const workerThreads = useMemo(() => {
    if (currentUserRole !== 'customer') return [];
    const map = new Map<string, { uid: string; name: string; latestOffer?: number; unread?: boolean }>();
    messages.forEach((m) => {
      const pUid = m.partnerUid || (m.senderRole === 'partner' ? m.senderUid : null);
      if (pUid) {
        const existing = map.get(pUid);
        const name = m.workerName || m.senderDisplayName || 'Worker';
        const offer = m.type === 'offer' && m.offerAmount ? m.offerAmount : existing?.latestOffer;
        map.set(pUid, {
          uid: pUid,
          name: existing?.name || name,
          latestOffer: offer,
        });
      }
    });
    return Array.from(map.values());
  }, [messages, currentUserRole]);

  // Default selected thread for customer
  useEffect(() => {
    if (currentUserRole === 'customer') {
      const assignedThreadUid = job.workerId || job.acceptedPartnerUid;
      if (assignedThreadUid) {
        setSelectedPartnerThreadUid(assignedThreadUid);
      } else if (!selectedPartnerThreadUid && workerThreads.length > 0) {
        setSelectedPartnerThreadUid(workerThreads[0].uid);
      }
    }
  }, [currentUserRole, job.workerId, job.acceptedPartnerUid, workerThreads, selectedPartnerThreadUid]);

  if (!isOpen) return null;

  // Filter messages based on thread if customer is viewing multiple workers
  const visibleMessages =
    currentUserRole === 'customer' && workerThreads.length > 1 && selectedPartnerThreadUid
      ? messages.filter(
          (m) =>
            m.senderRole === 'system' ||
            !m.partnerUid ||
            m.partnerUid === selectedPartnerThreadUid ||
            m.senderUid === selectedPartnerThreadUid
        )
      : messages;

  const handleSend = async (textOverride?: string, isQuickReply = false) => {
    const rawToSend = (textOverride ?? draft).trim();
    if (!rawToSend || sending) return;
    setErrorMsg('');
    setWarning(null);

    // Pre-check anti-direct violation before payment is verified
    if (!isEscrowConfirmed && currentUserRole !== 'admin') {
      const violation = checkDirectContactViolation(rawToSend);
      if (violation.isViolating) {
        setWarning(isUr ? CHAT_ANTI_BYPASS_WARNING_UR : CHAT_ANTI_BYPASS_WARNING_EN);
        return;
      }
    }

    setSending(true);
    try {
      const targetPartnerUid =
        currentUserRole === 'partner'
          ? currentUserUid
          : selectedPartnerThreadUid || job.acceptedPartnerUid || undefined;

      const result = await sendJobChatMessage({
        jobId: job.jobId,
        senderUid: currentUserUid,
        senderRole: currentUserRole,
        senderDisplayName: currentUserDisplayName,
        rawText: rawToSend,
        partnerUid: targetPartnerUid,
        isQuickReply,
        isPaymentVerified: isEscrowConfirmed,
      });

      if (!textOverride) setDraft('');
      if (result.wasRedacted && result.warningMessage) {
        setWarning(isUr ? CHAT_ANTI_BYPASS_WARNING_UR : CHAT_ANTI_BYPASS_WARNING_EN);
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : isUr
          ? 'Message nahi bheja ja saka.'
          : 'Unable to send message.'
      );
    } finally {
      setSending(false);
    }
  };

  const hasActiveOfferForPartner = useMemo(() => {
    if (currentUserRole !== 'partner') return false;
    if (offerSentInSession) return true;
    return messages.some(
      (m) =>
        m.type === 'offer' &&
        (m.partnerUid === currentUserUid || m.senderUid === currentUserUid) &&
        (m.offerStatus === 'pending' || m.offerStatus === 'accepted')
    );
  }, [currentUserRole, offerSentInSession, messages, currentUserUid]);

  const offerAlreadySentText = isUr ? 'Offer pehle hi bhej di gayi hai' : 'Offer already sent';
  const expiredJobOfferText = isUr
    ? 'Is kaam ki date guzar chuki hai, offer nahi bheji ja sakti.'
    : 'This job’s scheduled date has passed, so an offer cannot be sent.';
  const isJobDateExpired =
    currentUserRole === 'partner' &&
    !isOfferAcceptedJob &&
    !isEscrowConfirmed &&
    !isAwaitingVerification &&
    job.status !== SERVICE_JOB_STATUS.BID_ACCEPTED_AWAITING_ESCROW &&
    job.status !== 'cancelled' &&
    job.status !== 'released' &&
    job.status !== 'completed_awaiting_release' &&
    (isScheduledDateBeforeTodayPK(job.preferredDate) ||
      isPendingServiceJobExpired(job));

  const handleOpenSendOffer = () => {
    setErrorMsg('');
    setWarning(null);
    if (isJobDateExpired) {
      setErrorMsg(expiredJobOfferText);
      return;
    }
    if (hasActiveOfferForPartner) {
      setErrorMsg(offerAlreadySentText);
      return;
    }
    setOfferAmountInput(job.agreedAmount || job.partnerRate ? String(job.agreedAmount || job.partnerRate) : '');
    setOfferNoteInput('');
    setPendingConfirmOffer(null);
    setIsOfferModalOpen(true);
  };

  const handleSubmitOffer = () => {
    if (submittingOfferRef.current) return;
    if (isJobDateExpired) {
      setPendingConfirmOffer(null);
      setIsOfferModalOpen(false);
      setErrorMsg(expiredJobOfferText);
      return;
    }
    if (hasActiveOfferForPartner) {
      setErrorMsg(offerAlreadySentText);
      return;
    }
    const amountNum = Math.round(Number(offerAmountInput) || 0);
    if (!amountNum || amountNum < 1) {
      setErrorMsg(
        isUr
          ? 'Barah-e-karam Rs. mein sahih offer raqam likhein.'
          : 'Please enter a valid offer amount in Rs.'
      );
      return;
    }
    setErrorMsg('');
    setPendingConfirmOffer({
      amount: amountNum,
      note: offerNoteInput.trim() || undefined,
    });
  };

  const handleConfirmSendOffer = async () => {
    if (!pendingConfirmOffer) return;
    if (submittingOfferRef.current) return;
    if (isJobDateExpired) {
      setPendingConfirmOffer(null);
      setIsOfferModalOpen(false);
      setErrorMsg(expiredJobOfferText);
      return;
    }
    if (hasActiveOfferForPartner) {
      setPendingConfirmOffer(null);
      setErrorMsg(offerAlreadySentText);
      return;
    }
    submittingOfferRef.current = true;
    setSubmittingOffer(true);
    setErrorMsg('');
    const { amount: amountNum, note } = pendingConfirmOffer;
    try {
      const offerId = await sendJobChatOffer({
        jobId: job.jobId,
        partnerUid: currentUserUid,
        partnerName: workerProfile?.name || currentUserDisplayName || 'Verified Partner',
        partnerPhone: workerProfile?.phone,
        partnerSpecialty: workerProfile?.specialty || job.subCategoryTitle,
        partnerArea: workerProfile?.area || job.lahoreArea,
        partnerRating: '5.0',
        amount: amountNum,
        note,
      });
      setOfferSentInSession(true);
      setPendingConfirmOffer(null);
      setIsOfferModalOpen(false);
      setSuccessMsg(isUr ? 'Offer bhej di gayi' : 'Offer sent');
      onOfferSent?.(job, amountNum, offerId);
      window.setTimeout(() => setSuccessMsg(''), 5000);
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : isUr
          ? 'Offer nahi bheji ja saki.'
          : 'Unable to submit offer.';
      setPendingConfirmOffer(null);
      if (msg === 'Offer already sent') {
        setOfferSentInSession(true);
        setErrorMsg(offerAlreadySentText);
      } else {
        setErrorMsg(msg);
      }
    } finally {
      submittingOfferRef.current = false;
      setSubmittingOffer(false);
    }
  };

  const handleCustomerAcceptOffer = async (msg: ServiceJobChatMessage) => {
    if (!msg.offerAmount || !msg.partnerUid) return;
    setActionBusyMessageId(msg.messageId);
    setErrorMsg('');
    try {
      await customerAcceptJobChatOffer({
        job,
        messageId: msg.messageId,
        partnerUid: msg.partnerUid,
        partnerName: msg.workerName || msg.senderDisplayName || 'Verified Partner',
        partnerPhone: msg.workerPhone,
        amount: msg.offerAmount,
      });

      const escrowSplit = computeHandymanEscrowAdvance(msg.offerAmount);
      const split = computeServiceCommissionSplit(msg.offerAmount);

      const updatedJob: ServiceJobRequest = {
        ...job,
        status: SERVICE_JOB_STATUS.BID_ACCEPTED_AWAITING_ESCROW,
        escrowStatus: 'not_funded',
        agreedAmount: msg.offerAmount,
        baseBidAmount: msg.offerAmount,
        partnerRate: msg.offerAmount,
        workerId: msg.partnerUid,
        workerName: msg.workerName || msg.senderDisplayName,
        workerPhone: msg.workerPhone,
        acceptedPartnerUid: msg.partnerUid,
        acceptedPartnerName: msg.workerName || msg.senderDisplayName,
        acceptedPartnerPhone: msg.workerPhone,
        partnerId: msg.partnerUid,
        partnerName: msg.workerName || msg.senderDisplayName,
        escrowAdvancePercent: 20,
        escrowAdvanceAmount: escrowSplit.advance20Online,
        remainingAfterWorkAmount: escrowSplit.remaining80AfterWork,
        platformFeeRate: 0.2,
        platformFeeAmount: split.platformFee,
        partnerPayoutAmount: split.partnerPayout,
      };

      onJobUpdated?.(updatedJob);
      setSuccessMsg(
        isUr
          ? 'Aap ne offer accept kar liya hai! Booking pakki karne ke liye 20% advance payment karein.'
          : 'You accepted the offer! Submit your 20% advance payment to proceed.'
      );
      if (onOpenPayment) {
        onOpenPayment(updatedJob);
      } else {
        setShowInlinePayFallback(true);
      }
      window.setTimeout(() => setSuccessMsg(''), 6000);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : isUr
          ? 'Offer qubool nahi ho saka.'
          : 'Unable to accept offer.'
      );
    } finally {
      setActionBusyMessageId(null);
    }
  };

  const handleInlineInstantPay = async () => {
    if (payingInline || isAwaitingVerification) return;
    if (!inlinePayMethod) {
      setErrorMsg(
        isUr
          ? 'Pehle tareeqa select karein (JazzCash ya EasyPaisa).'
          : 'Please select a payment method first (JazzCash or EasyPaisa).'
      );
      return;
    }
    const cleanTid = normalizeTransactionIdInput(inlineTid);
    if (!isValidNumericTransactionId(cleanTid)) {
      setErrorMsg(isUr ? INVALID_TID_ERROR_UR : INVALID_TID_ERROR_EN);
      return;
    }
    setPayingInline(true);
    setErrorMsg('');
    try {
      const updatedJob = await customerSubmitEscrowPayment({
        job,
        paymentMethod: inlinePayMethod,
        transactionId: cleanTid,
      });
      setSubmittedTxnInSession(true);
      onJobUpdated?.(updatedJob);
      setInlineTid('');
      setSuccessMsg(
        isUr
          ? 'Payment tasdeeq baqi hai! Admin TXN ID check karne ke baad booking confirm hogi.'
          : 'Payment Verification Pending! Booking will confirm after Admin verifies your TXN ID.'
      );
    } catch (err) {
      setErrorMsg(sanitizeCustomerPaymentError(err, isUr));
    } finally {
      setPayingInline(false);
    }
  };

  const handleCustomerRejectOffer = async (msg: ServiceJobChatMessage) => {
    setActionBusyMessageId(msg.messageId);
    setErrorMsg('');
    try {
      await customerRejectJobChatOffer(job.jobId, msg.messageId);
      setSuccessMsg(isUr ? 'Offer mustarad kar di gayi.' : 'Offer declined.');
      window.setTimeout(() => setSuccessMsg(''), 3000);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : isUr
          ? 'Offer mustarad nahi ho saki.'
          : 'Unable to decline offer.'
      );
    } finally {
      setActionBusyMessageId(null);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 backdrop-blur-md p-2 sm:p-4">
      <div className="w-full max-w-xl max-h-[92vh] flex flex-col rounded-3xl bg-[#090B10] border border-[#D4AF37]/50 shadow-[0_20px_50px_rgba(0,0,0,0.85)] overflow-hidden">
        {/* WhatsApp-Style Top Header */}
        <header className="px-3 sm:px-4 py-3 bg-[#121622] border-b border-[#D4AF37]/25 flex items-center justify-between gap-2 sm:gap-3 shrink-0">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <button
              type="button"
              onClick={onClose}
              aria-label={isUr ? 'Wapas jayein' : 'Go back'}
              className="min-h-[44px] px-3.5 py-2 rounded-xl bg-[#090B10] border border-[#D4AF37]/45 hover:border-[#D4AF37] hover:bg-[#1A2030] text-[#F4E4B0] hover:text-white text-xs sm:text-sm font-extrabold inline-flex items-center gap-1.5 shrink-0 cursor-pointer transition-all"
            >
              <ArrowLeft className="w-4 h-4 shrink-0" />
              <span>{isUr ? 'Wapas' : 'Back'}</span>
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <h3 className="font-display text-sm sm:text-base font-bold text-white truncate">
                  {job.referenceCode} ·{' '}
                  {getJobCategoryDisplayName(
                    job.subCategoryId,
                    job.subCategoryTitle || (isUr ? 'Service' : 'Service'),
                    isUr
                  )}
                </h3>
              </div>
              <p className="text-[11px] text-slate-400 truncate flex items-center gap-1">
                {isEscrowConfirmed ? (
                  <span className="text-emerald-400 font-bold inline-flex items-center gap-1">
                    <ShieldCheck className="w-3.5 h-3.5" />
                    {currentUserRole === 'partner'
                      ? isUr
                        ? `Customer: ${job.customerFirstName} (${job.phone || job.customerPhone || 'Khul Gaya'})`
                        : `Customer: ${job.customerFirstName} (${job.phone || job.customerPhone || 'Unlocked'})`
                      : isUr
                      ? `Partner: ${job.workerName || job.acceptedPartnerName || 'Muqarrar'} (${job.workerPhone || job.acceptedPartnerPhone || 'Khul Gaya'})`
                      : `Worker: ${job.workerName || job.acceptedPartnerName || 'Assigned'} (${job.workerPhone || job.acceptedPartnerPhone || 'Unlocked'})`}
                  </span>
                ) : (
                  <span className="text-amber-300 font-medium inline-flex items-center gap-1">
                    <Lock className="w-3 h-3 text-amber-400" />
                    {currentUserRole === 'partner'
                      ? isUr
                        ? `Customer: ${job.customerFirstName} · Seedha rabta band hai`
                        : `Customer: ${job.customerFirstName} · Direct contact locked`
                      : isUr
                      ? 'Rate par baat karein · Payment ke baad rabta khulega'
                      : 'Discuss & agree rate · Contact opens instantly after payment'}
                  </span>
                )}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <a
              href={buildOfficialWhatsappSupportUrl(
                isUr
                  ? `Assalam o Alaikum LahoreTask Support, job ${job.referenceCode} chat ke baray mein madad chahiye.`
                  : `Hello LahoreTask Support, I need help with job ${job.referenceCode} chat.`
              )}
              target="_blank"
              rel="noreferrer"
              className="min-h-[36px] px-2.5 py-1 rounded-xl bg-emerald-600/20 border border-emerald-500/45 text-[11px] font-bold text-emerald-300 inline-flex items-center gap-1 hover:bg-emerald-600/30 transition-colors"
            >
              <MessageCircle className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{isUr ? 'Madad' : 'Support'}</span>
            </a>
          </div>
        </header>

        {/* Customer Worker Thread Tabs (if multiple workers participated) */}
        {currentUserRole === 'customer' && workerThreads.length > 1 && (
          <div className="px-3 py-2 bg-[#121622]/80 border-b border-white/10 flex items-center gap-2 overflow-x-auto">
            <span className="text-[10px] uppercase tracking-wider text-slate-400 font-extrabold shrink-0 flex items-center gap-1">
              <Users className="w-3 h-3 text-[#D4AF37]" />
              {isUr ? 'Partners:' : 'Workers:'}
            </span>
            {workerThreads.map((w) => {
              const isSelected = selectedPartnerThreadUid === w.uid;
              return (
                <button
                  key={w.uid}
                  type="button"
                  onClick={() => setSelectedPartnerThreadUid(w.uid)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold shrink-0 transition-all cursor-pointer ${
                    isSelected
                      ? 'bg-[#D4AF37] text-black shadow-md'
                      : 'bg-[#181D2B] text-slate-300 border border-white/10 hover:border-white/25'
                  }`}
                >
                  <span>{w.name}</span>
                  {w.latestOffer ? (
                    <span className="ml-1.5 opacity-90 font-extrabold tabular-nums">
                      ({formatPKR(w.latestOffer)})
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>
        )}

        {/* Mandatory Anti-Bypass Warning Banner */}
        {!isEscrowConfirmed && (
          <div
            role="alert"
            className="px-4 py-2.5 bg-amber-500/15 border-b border-amber-400/40 flex items-start gap-2.5 text-xs font-semibold text-amber-200 leading-snug shrink-0"
          >
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
            <span>{isUr ? CHAT_ANTI_BYPASS_WARNING_UR : CHAT_ANTI_BYPASS_WARNING_EN}</span>
          </div>
        )}

        {/* Notification alerts */}
        {warning && (
          <div className="px-4 py-2 bg-red-950/80 border-b border-red-500/40 text-xs font-bold text-red-200 flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-red-400 shrink-0" />
            <span>{warning}</span>
          </div>
        )}
        {errorMsg && (
          <div className="px-4 py-2 bg-red-950/80 border-b border-red-500/40 text-xs font-semibold text-red-200">
            {errorMsg}
          </div>
        )}
        {successMsg && (
          <div className="px-4 py-2 bg-emerald-950/80 border-b border-emerald-500/40 text-xs font-bold text-emerald-200 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>{successMsg}</span>
          </div>
        )}

        {/* WhatsApp-Style Messages Container */}
        <div className="flex-1 overflow-y-auto p-4 space-y-3.5 min-h-[280px] bg-[#0A0D14]">
          {visibleMessages.length === 0 ? (
            <div className="rounded-2xl bg-[#121622] border border-white/10 p-6 text-center text-xs text-slate-300 space-y-2">
              <MessageCircle className="w-7 h-7 text-[#D4AF37] mx-auto opacity-70" />
              <p className="font-bold text-white text-sm">
                {isUr ? 'Baatcheet shuru karein' : 'Start Discussion'}
              </p>
              <p className="text-slate-400">
                {isEscrowConfirmed
                  ? isUr
                    ? 'Booking confirm aur rate locked hai. Kaam ki coordination ke liye yahan message karein.'
                    : 'Booking is confirmed and the rate is locked. Use this chat to coordinate work.'
                  : currentUserRole === 'partner'
                  ? isUr
                    ? 'Customer se kaam ki tafseel poochein aur [Offer Bhejein] se apna rate bhejein.'
                    : 'Ask details and tap [Send Offer] to send your offer rate.'
                  : isUr
                  ? 'Partner se kaam discuss karein. Offer aane par qubool karein aur advance se confirm karein.'
                  : 'Discuss work with verified workers. Accept an offer to lock the rate and proceed to payment.'}
              </p>
            </div>
          ) : (
            visibleMessages.map((msg) => {
              const isMine =
                msg.senderUid === currentUserUid ||
                (currentUserRole !== 'admin' && msg.senderRole === currentUserRole);

              // System message
              if (msg.senderRole === 'system' || msg.type === 'system') {
                const sysAmt = job.agreedAmount || job.partnerRate || job.baseBidAmount || 0;
                const sysAdv = computeHandymanEscrowAdvance(sysAmt);
                const rawSysText = msg.text || '';
                const lowerSys = rawSysText.toLowerCase();
                let displaySysText = rawSysText;

                const txnMatch = rawSysText.match(/\b(?:TXN\s*ID|TID)\b[:\s-]*([A-Za-z0-9-]+)/i);
                const extractedTxn = (txnMatch?.[1] || job.escrowTransactionId || '').trim();
                const methodMatch = rawSysText.match(/\((JazzCash|EasyPaisa)\)/i);
                const extractedMethod = methodMatch?.[1] || job.paymentMethod || '';

                if (
                  lowerSys.includes('payment verification pending') ||
                  lowerSys.includes('txn id') ||
                  lowerSys.includes('jama ho gaya hai') ||
                  lowerSys.includes('payment tasdeeq baqi hai')
                ) {
                  if (currentUserRole === 'partner') {
                    displaySysText = getPartnerAwaitingVerificationLabel(language);
                  } else if (isUr) {
                    displaySysText = `Payment Tasdeeq Baqi Hai${
                      extractedTxn ? ` — TXN ID ${extractedTxn}` : ''
                    }${extractedMethod ? ` (${extractedMethod})` : ''}${
                      sysAmt > 0 ? ` (${formatPKR(sysAdv.advance20Online)} advance)` : ''
                    }. Admin tasdeeq ke baad booking confirm hogi.`;
                  } else {
                    displaySysText = `Payment Verification Pending${
                      extractedTxn ? ` — TXN ID ${extractedTxn}` : ''
                    }${extractedMethod ? ` (${extractedMethod})` : ''}${
                      sysAmt > 0 ? ` (${formatPKR(sysAdv.advance20Online)} advance)` : ''
                    }. Booking will confirm after Admin verification.`;
                  }
                } else if (
                  lowerSys.includes('payment rejected') ||
                  lowerSys.includes('mustarad kar di')
                ) {
                  const reasonMatch = rawSysText.match(/Reason:\s*(.+?)(?:\.\s*Please resubmit|\.?$)/i);
                  const reasonText = reasonMatch ? reasonMatch[1].trim() : '';
                  if (currentUserRole === 'partner') {
                    displaySysText = isUr
                      ? 'Admin ne payment reject kar di hai. Customer ki dobara adaigi ka intezar hai.'
                      : 'Payment was rejected by Admin. Awaiting resubmission from customer.';
                  } else {
                    displaySysText = isUr
                      ? `${REJECTED_PAYMENT_BANNER_UR}${reasonText ? ` Wajah: ${reasonText}.` : ''}`
                      : `${REJECTED_PAYMENT_BANNER_EN}${reasonText ? ` Reason: ${reasonText}.` : ''}`;
                  }
                } else if (
                  rawSysText.includes('confirm instantly') ||
                  rawSysText.includes('20% advance') ||
                  lowerSys.includes('payment jama karein')
                ) {
                  if (isUr) {
                    displaySysText =
                      currentUserRole === 'customer'
                        ? sysAmt > 0
                          ? `Aap ne offer accept kar liya hai (${formatPKR(sysAmt)}) — 20% advance (${formatPKR(sysAdv.advance20Online)}) payment jama karein.`
                          : 'Aap ne offer accept kar liya hai.'
                        : sysAmt > 0
                        ? `Customer ne offer accept kar liya hai (${formatPKR(sysAmt)}) — 20% advance (${formatPKR(sysAdv.advance20Online)}) ka intezar hai.`
                        : 'Customer ne offer accept kar liya hai.';
                  } else {
                    displaySysText =
                      currentUserRole === 'customer'
                        ? sysAmt > 0
                          ? `You accepted the offer (${formatPKR(sysAmt)}) — Please submit 20% advance (${formatPKR(sysAdv.advance20Online)}).`
                          : 'You accepted the offer.'
                        : sysAmt > 0
                        ? `Customer accepted your offer (${formatPKR(sysAmt)}) — Awaiting 20% advance (${formatPKR(sysAdv.advance20Online)}).`
                        : 'Customer accepted your offer.';
                  }
                } else if (
                  rawSysText.includes('Customer accepted your rate') ||
                  rawSysText.includes('paid via escrow') ||
                  rawSysText.includes('Aap ne offer accept') ||
                  rawSysText.includes('Booking Confirmed')
                ) {
                  if (isEscrowConfirmed) {
                    if (isUr) {
                      displaySysText =
                        sysAmt > 0
                          ? `Booking Confirm Ho Gayi! Rs. ${sysAdv.advance20Online} advance mil gaya, baqi Rs. ${sysAdv.remaining80AfterWork} kaam ke baad.`
                          : 'Booking Confirm Ho Gayi!';
                    } else {
                      displaySysText =
                        sysAmt > 0
                          ? `Booking Confirmed! Rs. ${sysAdv.advance20Online} advance received; remaining Rs. ${sysAdv.remaining80AfterWork} payable after work.`
                          : 'Booking Confirmed!';
                    }
                  } else if (isAwaitingVerification) {
                    displaySysText =
                      currentUserRole === 'partner'
                        ? getPartnerAwaitingVerificationLabel(language)
                        : isUr
                        ? 'Payment tasdeeq baqi hai — Admin tasdeeq ke baad booking confirm hogi.'
                        : 'Payment Verification Pending — Booking will confirm after Admin verification.';
                  } else if (isUr) {
                    displaySysText =
                      currentUserRole === 'customer'
                        ? 'Aap ne offer accept kar liya hai — Advance payment baqi hai.'
                        : 'Customer ne offer accept kar liya hai — 20% advance payment ka intezar hai.';
                  } else {
                    displaySysText =
                      currentUserRole === 'customer'
                        ? 'You accepted the offer — Payment Pending (Advance Due).'
                        : 'Customer accepted your offer — Awaiting 20% advance payment.';
                  }
                }

                // Final display safeguard: never expose TXN ID / TID codes to partner in system messages
                const awaitingPartnerLabel = getPartnerAwaitingVerificationLabel(language);
                if (currentUserRole === 'partner' && displaySysText !== awaitingPartnerLabel) {
                  displaySysText = displaySysText
                    .replace(
                      /\s*[—–·:\-|]?\s*\b(?:TXN\s*ID|Transaction\s*ID|TID)\b\s*[:=\s-]*[A-Za-z0-9-]*/gi,
                      ''
                    )
                    .replace(/\(\s*\)/g, '')
                    .replace(/[ \t]{2,}/g, ' ')
                    .replace(/\n\s*\n+/g, '\n')
                    .replace(/^[—–·:\-,\s]+|[—–·:\-,\s]+$/g, '')
                    .trim();
                }

                return (
                  <div key={msg.messageId} className="flex justify-center my-2">
                    <div className="max-w-[90%] rounded-xl px-3 py-1.5 bg-[#171C2B] border border-white/10 text-center text-[11px] text-[#E5C76B] font-medium leading-relaxed">
                      {displaySysText}
                    </div>
                  </div>
                );
              }

              // Offer Card in Chat
              if (msg.type === 'offer') {
                const isAccepted =
                  msg.offerStatus === 'accepted' ||
                  (msg.offerStatus !== 'rejected' &&
                    Boolean(job.acceptedPartnerUid) &&
                    (msg.partnerUid === job.acceptedPartnerUid ||
                      msg.senderUid === job.acceptedPartnerUid) &&
                    isOfferAcceptedJob);
                const isRejected = !isAccepted && msg.offerStatus === 'rejected';
                const isPending = !isAccepted && !isRejected;

                return (
                  <div
                    key={msg.messageId}
                    className={`flex flex-col ${isMine ? 'items-end' : 'items-start'} my-2`}
                  >
                    <span className="text-[10px] text-slate-400 mb-1 px-1 font-semibold flex items-center gap-1">
                      {isMine ? (isUr ? 'Aap' : 'You') : msg.senderDisplayName} ·{' '}
                      {isUr ? 'Baqayda Offer' : 'Official Offer'}
                    </span>

                    <div className="w-full max-w-sm rounded-2xl bg-gradient-to-br from-[#141926] to-[#0E121D] border-2 border-[#D4AF37]/60 p-4 shadow-xl space-y-3">
                      {/* Offer Header: Worker info */}
                      <div className="flex items-start justify-between gap-2 border-b border-white/10 pb-2.5">
                        <div>
                          <div className="flex items-center gap-1.5">
                            <span className="text-white font-bold text-sm">
                              {msg.workerName || msg.senderDisplayName}
                            </span>
                            <BadgeCheck className="w-4 h-4 text-emerald-400 shrink-0" />
                          </div>
                          <p className="text-[11px] text-slate-400 flex items-center gap-2 mt-0.5">
                            <span>
                              {msg.workerSpecialty
                                ? getJobCategoryDisplayName(
                                    job.subCategoryId,
                                    msg.workerSpecialty,
                                    isUr
                                  )
                                : getJobCategoryDisplayName(
                                    job.subCategoryId,
                                    job.subCategoryTitle || 'Service',
                                    isUr
                                  )}
                            </span>
                            <span>·</span>
                            <span className="inline-flex items-center gap-0.5 text-amber-300">
                              <Star className="w-3 h-3 fill-amber-400 text-amber-400" />
                              {msg.workerRating || '5.0'}
                            </span>
                            <span>·</span>
                            <span className="inline-flex items-center gap-0.5">
                              <MapPin className="w-3 h-3 text-[#D4AF37]" />
                              {formatAreaOptionLabel(msg.workerArea || job.lahoreArea, language)}
                            </span>
                          </p>
                        </div>

                        {/* Status Badge */}
                        <span
                          className={`px-2.5 py-1 rounded-full text-[10px] font-extrabold uppercase tracking-wider ${
                            isAccepted
                              ? isEscrowConfirmed
                                ? 'bg-emerald-950 border border-emerald-500 text-emerald-300'
                                : 'bg-amber-950/90 border border-amber-400/60 text-amber-200'
                              : isRejected
                              ? 'bg-red-950 border border-red-500/50 text-red-300'
                              : 'bg-amber-950/80 border border-amber-500/50 text-amber-200'
                          }`}
                        >
                          {isAccepted
                            ? formatJobDisplayStatusLabel(
                                {
                                  status: job.status,
                                  isEscrowActive: isEscrowConfirmed,
                                  isOfferAcceptedAwaitingPayment: !isEscrowConfirmed,
                                  isAwaitingVerification,
                                },
                                language
                              )
                            : isRejected
                            ? isUr
                              ? 'Mustarad'
                              : 'Declined'
                            : isUr
                            ? 'Zair-e-Ghaur Offer'
                            : 'Pending Offer'}
                        </span>
                      </div>

                      {/* Offer Amount Big Display */}
                      <div className="rounded-xl bg-[#0A0D14] p-3 text-center border border-white/10">
                        <span className="text-[11px] uppercase tracking-wider text-slate-400 font-extrabold">
                          {isAccepted
                            ? isUr
                              ? 'Tay Shuda Rate'
                              : 'Agreed Rate'
                            : isUr
                            ? 'Offer Rate'
                            : 'Offer Rate'}
                        </span>
                        <div className="text-2xl sm:text-3xl font-extrabold text-[#E5C76B] tabular-nums mt-0.5">
                          {formatPKR(msg.offerAmount || 0)}
                        </div>
                        <p className="text-[10px] text-slate-400 mt-1">
                          {isUr
                            ? 'App 20% platform hifazat aur guarantee deti hai'
                            : 'App provides 20% platform protection & guarantee'}
                        </p>
                      </div>

                      {/* Payment Breakdown BEFORE customer accepts */}
                      {isPending && (() => {
                        const pendingAdv = computeHandymanEscrowAdvance(msg.offerAmount || 0);
                        return (
                          <div className="rounded-xl bg-[#131620] border border-white/10 p-2.5 space-y-1.5 text-xs tabular-nums">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-slate-300 font-semibold">
                                {breakdownLabels.totalRate}
                              </span>
                              <span className="text-white font-extrabold">
                                {formatPKR(pendingAdv.totalAmount)}
                              </span>
                            </div>
                            <div className="flex items-start justify-between gap-2 pt-1 border-t border-white/10">
                              <span className="text-[#F4E4B0] font-bold">
                                {breakdownLabels.advanceTitle}
                                <span className="block text-[10px] font-normal text-slate-400">
                                  {breakdownLabels.advanceSub}
                                </span>
                              </span>
                              <span className="text-[#F4E4B0] font-extrabold shrink-0">
                                {formatPKR(pendingAdv.advance20Online)}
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
                                {formatPKR(pendingAdv.remaining80AfterWork)}
                              </span>
                            </div>
                          </div>
                        );
                      })()}

                      {/* Customer Action Buttons on Offer */}
                      {currentUserRole === 'customer' && isPending && (
                        <div className="space-y-2 pt-1">
                          <button
                            type="button"
                            disabled={actionBusyMessageId === msg.messageId}
                            onClick={() => void handleCustomerAcceptOffer(msg)}
                            className="w-full min-h-[52px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white font-extrabold text-sm inline-flex items-center justify-center gap-2 cursor-pointer shadow-lg shadow-emerald-950/50 active:scale-[0.99] transition-all"
                          >
                            {actionBusyMessageId === msg.messageId ? (
                              <Loader2 className="w-5 h-5 animate-spin" />
                            ) : (
                              <CheckCircle2 className="w-5 h-5 text-white" />
                            )}
                            <span>{isUr ? 'Offer Qubool Karein' : 'Accept Offer'}</span>
                          </button>

                          <div className="grid grid-cols-2 gap-2">
                            <button
                              type="button"
                              disabled={actionBusyMessageId === msg.messageId}
                              onClick={() => void handleCustomerRejectOffer(msg)}
                              className="min-h-[48px] px-3 rounded-xl bg-[#121622] border border-red-500/40 hover:bg-red-950/40 text-red-300 font-bold text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                            >
                              <X className="w-4 h-4" />
                              <span>{isUr ? 'Mustarad' : 'Reject'}</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => {
                                setDraft(`@${msg.workerName || 'Worker'}: `);
                              }}
                              className="min-h-[48px] px-3 rounded-xl bg-[#121622] border border-[#D4AF37]/40 hover:bg-[#1A2030] text-[#F4E4B0] font-bold text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                            >
                              <MessageCircle className="w-4 h-4 text-[#D4AF37]" />
                              <span>{isUr ? 'Jawab Dein' : 'Reply'}</span>
                            </button>
                          </div>
                        </div>
                      )}

                      {/* Payment Breakdown & Persistent Payment Action under ACCEPTED offer (customer) */}
                      {currentUserRole === 'customer' && isAccepted && (() => {
                        const offerAdv = getJobEscrowBreakdownAmounts(job, msg.offerAmount || 0);
                        const offerAdvanceState: 'pending' | 'submitted' | 'confirmed' =
                          isEscrowConfirmed
                            ? 'confirmed'
                            : isAwaitingVerification
                            ? 'submitted'
                            : 'pending';
                        const offerBreakdownLabels = getEscrowBreakdownLabels(
                          language,
                          offerAdvanceState
                        );
                        return (
                          <div className="pt-1 space-y-2">
                            <div className="rounded-xl bg-[#0A0D14] border border-[#D4AF37]/40 p-3 space-y-2.5 text-xs">
                              <div className="rounded-lg bg-[#131620] border border-white/10 p-2.5 space-y-1.5 tabular-nums">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="text-slate-300 font-semibold">
                                    {offerBreakdownLabels.totalRate}
                                  </span>
                                  <span className="text-white font-extrabold">
                                    {formatPKR(offerAdv.totalAmount)}
                                  </span>
                                </div>
                                <div className="flex items-start justify-between gap-2 pt-1 border-t border-white/10">
                                  <span className="text-[#F4E4B0] font-bold">
                                    {offerBreakdownLabels.advanceTitle}
                                    <span className="block text-[10px] font-normal text-slate-400">
                                      {offerBreakdownLabels.advanceSub}
                                    </span>
                                  </span>
                                  <span className="text-[#F4E4B0] font-extrabold shrink-0">
                                    {formatPKR(offerAdv.advance20Online)}
                                  </span>
                                </div>
                                <div className="flex items-start justify-between gap-2 pt-1 border-t border-white/10">
                                  <span className="text-emerald-300 font-bold">
                                    {offerBreakdownLabels.afterWorkTitle}
                                    <span className="block text-[10px] font-normal text-slate-400">
                                      {offerBreakdownLabels.afterWorkSub}
                                    </span>
                                  </span>
                                  <span className="text-emerald-400 font-extrabold shrink-0">
                                    {formatPKR(offerAdv.remaining80AfterWork)}
                                  </span>
                                </div>
                              </div>

                                {isEscrowConfirmed ? (
                                  <div className="rounded-lg bg-emerald-950/50 border border-emerald-500/50 p-2.5 text-emerald-200 space-y-1">
                                    <p className="font-extrabold">
                                      {isUr
                                        ? 'Confirm Ho Gayi — Adaigi Tasdeeq Shuda'
                                        : 'Confirmed — Payment Verified'}
                                    </p>
                                    <p className="text-[11px] text-emerald-100/90">
                                      {isUr
                                        ? `Rs. ${offerAdv.advance20Online} advance mil gaya, baqi Rs. ${offerAdv.remaining80AfterWork} kaam ke baad.`
                                        : `Rs. ${offerAdv.advance20Online} advance received; remaining Rs. ${offerAdv.remaining80AfterWork} payable after work.`}
                                    </p>
                                  </div>
                                ) : isAwaitingVerification ? (
                                  <div className="space-y-2 pt-1">
                                    <div className="rounded-lg bg-amber-950/50 border border-amber-400/50 p-2.5 text-amber-200 space-y-1">
                                      <p className="font-extrabold">
                                        {isUr
                                          ? 'Payment Tasdeeq Baqi Hai'
                                          : 'Payment Verification Pending'}
                                      </p>
                                      <p className="text-[11px] text-amber-100/90">
                                        {isUr
                                          ? job.escrowTransactionId
                                            ? `TXN ID (${job.escrowTransactionId}) jama ho gayi hai. Admin tasdeeq ke baad booking confirm hogi.`
                                            : 'Aapki TXN ID jama ho gayi hai. Admin tasdeeq ke baad booking confirm hogi.'
                                          : job.escrowTransactionId
                                          ? `TXN ID (${job.escrowTransactionId}) submitted. Your booking will confirm after Admin verification.`
                                          : 'Your TXN ID has been submitted. Your booking will confirm after Admin verification.'}
                                      </p>
                                    </div>
                                  <button
                                    type="button"
                                    disabled
                                    className="w-full min-h-[46px] px-4 rounded-xl bg-slate-800 border border-amber-500/40 text-amber-200 font-extrabold text-xs inline-flex items-center justify-center gap-2 opacity-75 cursor-not-allowed"
                                  >
                                    <CheckCircle2 className="w-4 h-4 text-amber-300" />
                                    <span>
                                      {isUr
                                        ? 'Payment Tasdeeq Baqi Hai'
                                        : 'Payment Verification Pending'}
                                    </span>
                                  </button>
                                </div>
                              ) : (
                                <div className="space-y-2 pt-1">
                                  {isJobPaymentRejected(job) && !submittedTxnInSession ? (
                                    <div
                                      role="alert"
                                      className="rounded-lg bg-red-950/85 border border-red-500/80 p-2.5 text-red-100 space-y-1"
                                    >
                                      <p className="text-[11px] font-extrabold text-red-200 flex items-start gap-1.5">
                                        <AlertTriangle className="w-3.5 h-3.5 text-red-400 shrink-0 mt-0.5" />
                                        <span>
                                          {isUr ? REJECTED_PAYMENT_BANNER_UR : REJECTED_PAYMENT_BANNER_EN}
                                        </span>
                                      </p>
                                      {extractPaymentRejectionReason(job) && (
                                        <p className="text-[11px] text-red-100/90 pl-5">
                                          <strong>{isUr ? 'Wajah:' : 'Reason:'}</strong>{' '}
                                          {extractPaymentRejectionReason(job)}
                                        </p>
                                      )}
                                    </div>
                                  ) : (
                                    <p className="text-[11px] font-bold text-amber-200">
                                      {isUr
                                        ? 'Advance Payment Baqi Hai'
                                        : 'Payment Pending (Advance Due)'}
                                    </p>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => {
                                      if (onOpenPayment) {
                                        onOpenPayment(job);
                                      } else {
                                        setShowInlinePayFallback((v) => !v);
                                      }
                                    }}
                                    className="w-full min-h-[50px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-extrabold text-sm inline-flex items-center justify-center gap-2 cursor-pointer shadow-lg active:scale-[0.99] transition-all"
                                  >
                                    <Wallet className="w-4 h-4 shrink-0" />
                                    <span>
                                      {getAdvancePayButtonLabel(
                                        language,
                                        formatPKR(offerAdv.advance20Online)
                                      )}
                                    </span>
                                  </button>
                                  <p className="text-[11px] text-[#E5C76B] text-center font-medium">
                                    {isUr
                                      ? 'Payment yahan se kar dein, ya Bookings mein ja kar bhi kar sakte hain'
                                      : 'Pay from here now, or pay anytime later from Bookings'}
                                  </p>

                                  {!onOpenPayment && showInlinePayFallback && (
                                    <div className="space-y-2 pt-2 border-t border-white/10">
                                      <div className="flex items-center justify-between gap-2">
                                        <span className="font-bold text-[#F4E4B0]">
                                          {isUr
                                            ? `Abhi bhejein: ${formatPKR(offerAdv.advance20Online)}`
                                            : `Send now: ${formatPKR(offerAdv.advance20Online)}`}
                                        </span>
                                        <button
                                          type="button"
                                          onClick={() => {
                                            navigator.clipboard?.writeText(ADMIN_CONTACT_PHONE).catch(() => {});
                                            setCopiedWallet(true);
                                            window.setTimeout(() => setCopiedWallet(false), 2500);
                                          }}
                                          className="px-2 py-1 rounded-lg bg-[#181D2B] border border-[#D4AF37]/40 text-[#E5C76B] font-bold cursor-pointer"
                                        >
                                          {copiedWallet
                                            ? isUr
                                              ? 'Copy Ho Gaya!'
                                              : 'Copied!'
                                            : isUr
                                            ? `Copy ${ADMIN_CONTACT_PHONE}`
                                            : `Copy ${ADMIN_CONTACT_PHONE}`}
                                        </button>
                                      </div>
                                      <p
                                        className={`text-[11px] font-bold ${
                                          inlinePayMethod ? 'text-emerald-300' : 'text-amber-300'
                                        }`}
                                      >
                                        {inlinePayMethod
                                          ? isUr
                                            ? `Muntakhib tareeqa: ${inlinePayMethod} ✓`
                                            : `Selected method: ${inlinePayMethod} ✓`
                                          : isUr
                                          ? 'Pehle tareeqa select karein'
                                          : 'Select payment method first'}
                                      </p>
                                      <div className="grid grid-cols-2 gap-2">
                                        {(['JazzCash', 'EasyPaisa'] as const).map((method) => {
                                          const isSelected = inlinePayMethod === method;
                                          return (
                                            <button
                                              key={method}
                                              type="button"
                                              aria-pressed={isSelected}
                                              onClick={() => setInlinePayMethod(method)}
                                              className={`min-h-[38px] rounded-lg font-extrabold cursor-pointer border inline-flex items-center justify-center gap-1.5 transition-all ${
                                                isSelected
                                                  ? method === 'JazzCash'
                                                    ? 'bg-[#D91E18] text-white border-[#D4AF37]'
                                                    : 'bg-[#00A859] text-white border-[#D4AF37]'
                                                  : 'bg-white text-slate-900 border-slate-300 hover:bg-slate-100'
                                              }`}
                                            >
                                              <span>{method}</span>
                                              {isSelected && <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />}
                                            </button>
                                          );
                                        })}
                                      </div>
                                      <input
                                        type="text"
                                        inputMode="text"
                                        autoCapitalize="characters"
                                        autoCorrect="off"
                                        spellCheck={false}
                                        maxLength={30}
                                        value={inlineTid}
                                        onChange={(e) =>
                                          setInlineTid(normalizeTransactionIdInput(e.target.value))
                                        }
                                        placeholder={
                                          isUr
                                            ? 'JazzCash/EasyPaisa TXN ID likhein'
                                            : 'Enter JazzCash/EasyPaisa TXN ID'
                                        }
                                        className="w-full min-h-[42px] px-3 rounded-lg bg-[#121622] border border-white/20 text-white placeholder:text-slate-500 text-xs focus:outline-none focus:border-[#D4AF37]"
                                      />
                                      <button
                                        type="button"
                                        disabled={
                                          payingInline ||
                                          isAwaitingVerification ||
                                          !inlinePayMethod ||
                                          !isValidNumericTransactionId(normalizeTransactionIdInput(inlineTid))
                                        }
                                        onClick={() => void handleInlineInstantPay()}
                                        className="w-full min-h-[48px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:bg-slate-700 disabled:text-slate-300 disabled:opacity-80 disabled:cursor-not-allowed text-white font-extrabold text-sm inline-flex items-center justify-center gap-2 cursor-pointer"
                                      >
                                        {payingInline ? (
                                          <Loader2 className="w-5 h-5 animate-spin" />
                                        ) : (
                                          <CheckCircle2 className="w-5 h-5" />
                                        )}
                                        <span>
                                          {payingInline
                                            ? isUr
                                              ? 'Submit ho raha hai...'
                                              : 'Submitting...'
                                            : getAdvancePayButtonLabel(
                                                language,
                                                formatPKR(offerAdv.advance20Online)
                                              )}
                                        </span>
                                      </button>
                                    </div>
                                  )}
                                </div>
                              )}
                            </div>
                          </div>
                        );
                      })()}

                      {/* For partner viewing accepted offer: show same dynamic breakdown */}
                      {currentUserRole === 'partner' && isAccepted && (() => {
                        const offerAdv = getJobEscrowBreakdownAmounts(job, msg.offerAmount || 0);
                        const partnerAdvanceState: 'pending' | 'submitted' | 'confirmed' =
                          isEscrowConfirmed
                            ? 'confirmed'
                            : isAwaitingVerification
                            ? 'submitted'
                            : 'pending';
                        const partnerBreakdownLabels = getEscrowBreakdownLabels(
                          language,
                          partnerAdvanceState,
                          'partner'
                        );
                        return (
                          <div className="rounded-xl bg-[#0A0D14] border border-emerald-500/35 p-3 space-y-1.5 text-xs tabular-nums">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-slate-300 font-semibold">
                                {partnerBreakdownLabels.totalRate}
                              </span>
                              <span className="text-white font-extrabold">
                                {formatPKR(offerAdv.totalAmount)}
                              </span>
                            </div>
                            <div className="flex items-start justify-between gap-2 pt-1 border-t border-white/10">
                              <span className="text-[#F4E4B0] font-bold">
                                {partnerBreakdownLabels.advanceTitle}
                                <span className="block text-[10px] font-normal text-slate-400">
                                  {partnerBreakdownLabels.advanceSub}
                                </span>
                              </span>
                              <span className="text-[#F4E4B0] font-extrabold shrink-0">
                                {formatPKR(offerAdv.advance20Online)}
                              </span>
                            </div>
                            <div className="flex items-start justify-between gap-2 pt-1 border-t border-white/10">
                              <span className="text-emerald-300 font-bold">
                                {partnerBreakdownLabels.afterWorkTitle}
                                <span className="block text-[10px] font-normal text-slate-400">
                                  {partnerBreakdownLabels.afterWorkSub}
                                </span>
                              </span>
                              <span className="text-emerald-400 font-extrabold shrink-0">
                                {formatPKR(offerAdv.remaining80AfterWork)}
                              </span>
                            </div>
                            <p className="text-[11px] font-bold text-amber-200 pt-1">
                              {isEscrowConfirmed
                                ? isUr
                                  ? `Rs. ${offerAdv.advance20Online} advance mil gaya, baqi Rs. ${offerAdv.remaining80AfterWork} kaam ke baad.`
                                  : `Rs. ${offerAdv.advance20Online} advance received; remaining Rs. ${offerAdv.remaining80AfterWork} payable after work.`
                                : isAwaitingVerification
                                ? getPartnerAwaitingVerificationLabel(language)
                                : isUr
                                ? 'Advance payment baqi hai — Customer se 20% advance ka intezar hai.'
                                : 'Payment Pending — Awaiting 20% advance from customer.'}
                            </p>
                          </div>
                        );
                      })()}

                      {/* For worker viewing their pending offer */}
                      {currentUserRole === 'partner' && isPending && (
                        <div className="text-center text-xs text-amber-300/90 py-1 font-medium">
                          {isUr
                            ? 'Offer customer ko bhej di gayi hai. Qubool karne ka intezar hai.'
                            : 'Offer sent to customer. Awaiting customer acceptance.'}
                        </div>
                      )}
                    </div>
                  </div>
                );
              }

              // Standard Chat Bubble
              return (
                <div
                  key={msg.messageId}
                  className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}
                >
                  <span className="text-[10px] text-slate-400 mb-0.5 px-1 font-medium">
                    {isMine ? (isUr ? 'Aap' : 'You') : msg.senderDisplayName}
                    {!isMine && msg.senderRole === 'admin' ? ' · Admin' : ''}
                  </span>
                  <div
                    className={`max-w-[85%] rounded-2xl px-4 py-2.5 text-xs sm:text-sm leading-relaxed shadow-sm ${
                      isMine
                        ? 'bg-[#D4AF37] text-[#09090B] font-medium'
                        : msg.senderRole === 'admin'
                        ? 'bg-emerald-950/80 border border-emerald-500/50 text-emerald-100'
                        : 'bg-[#151A27] border border-white/10 text-slate-100'
                    }`}
                  >
                    {(() => {
                      const matchedChip = SERVICE_QUICK_CHAT_BUTTONS.find(
                        (q) => q.labelEn === msg.text || q.labelUr === msg.text
                      );
                      return matchedChip
                        ? isUr
                          ? matchedChip.labelUr
                          : matchedChip.labelEn
                        : msg.text;
                    })()}
                    {msg.wasRedacted && (
                      <span
                        className={`block mt-1 text-[10px] font-bold ${
                          isMine ? 'text-red-900' : 'text-amber-300'
                        }`}
                      >
                        {isUr ? 'Hifazat ke liye filter kiya gaya' : 'Filtered for safety'}
                      </span>
                    )}
                  </div>
                </div>
              );
            })
          )}
          <div ref={bottomRef} />
        </div>

        {/* Quick Question Buttons */}
        <div className="px-3 py-1.5 bg-[#101420] border-t border-white/10 flex items-center gap-1.5 overflow-x-auto shrink-0">
          {SERVICE_QUICK_CHAT_BUTTONS.map((q) => {
            const btnText = isUr ? q.labelUr : q.labelEn;
            return (
              <button
                key={q.id}
                type="button"
                disabled={sending}
                onClick={() => void handleSend(btnText, true)}
                className="px-3 py-1.5 rounded-lg bg-[#0A0D14] border border-[#D4AF37]/35 hover:border-[#D4AF37] text-[11px] font-bold text-[#F4E4B0] cursor-pointer whitespace-nowrap disabled:opacity-40"
              >
                {btnText}
              </button>
            );
          })}
        </div>

        {/* Worker Action Bar: [💰 Send Offer] Button */}
        {currentUserRole === 'partner' &&
          !isOfferAcceptedJob &&
          !isEscrowConfirmed &&
          !isAwaitingVerification &&
          job.status !== SERVICE_JOB_STATUS.BID_ACCEPTED_AWAITING_ESCROW &&
          job.status !== 'cancelled' &&
          job.status !== 'released' &&
          job.status !== 'completed_awaiting_release' &&
          (isJobDateExpired ? (
            <div className="px-4 py-2.5 bg-[#121622] border-t border-white/10 text-xs font-bold text-slate-400 text-center shrink-0">
              {expiredJobOfferText}
            </div>
          ) : (
          <div className="px-3 py-2 bg-[#121622] border-t border-[#D4AF37]/25 flex items-center justify-between gap-2 shrink-0">
            <button
              type="button"
              disabled={submittingOffer}
              onClick={handleOpenSendOffer}
              className={`w-full min-h-[52px] px-4 rounded-xl font-extrabold text-sm sm:text-base inline-flex items-center justify-center gap-2 shadow-md transition-all ${
                hasActiveOfferForPartner
                  ? 'bg-[#1A2030] border border-[#D4AF37]/40 text-[#F4E4B0] cursor-pointer'
                  : 'bg-gradient-to-r from-[#D4AF37] to-[#E5C76B] hover:opacity-95 text-[#09090B] cursor-pointer active:scale-[0.99]'
              }`}
            >
              <span className="inline-flex items-center justify-center px-1.5 py-0.5 rounded bg-black/15 text-xs font-extrabold leading-none">
                Rs.
              </span>
              <span>
                {hasActiveOfferForPartner
                  ? offerAlreadySentText
                  : isUr
                  ? 'Offer Bhejein'
                  : 'Send Offer'}
              </span>
            </button>
          </div>
          ))}

        {isEscrowConfirmed && (
          <div className="px-4 py-2 bg-emerald-950/50 border-t border-emerald-500/30 text-[11px] font-bold text-emerald-200 text-center shrink-0">
            {isUr
              ? 'Booking confirm hone ke baad rate lock hai. Chat sirf baatcheet ke liye khuli hai — rate, commission aur payout nahi badlega.'
              : 'Rate locked after Confirmed. Chat stays open to talk, while rate, commission & payout cannot change.'}
          </div>
        )}

        {/* Typing Box & Send Button */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleSend();
          }}
          className="p-3 bg-[#121622] border-t border-white/10 flex items-center gap-2 shrink-0"
        >
          <input
            type="text"
            value={draft}
            disabled={sending}
            onChange={(e) => {
              setDraft(e.target.value);
              if (warning) setWarning(null);
            }}
            placeholder={
              !isEscrowConfirmed
                ? isUr
                  ? 'Message likhein (Phone number ya link mana hai)...'
                  : 'Type a message (No phone numbers, links, or WhatsApp)...'
                : isUr
                ? 'Message likhein...'
                : 'Type a message...'
            }
            className="flex-1 min-h-[52px] px-4 rounded-2xl bg-[#090B10] border border-white/15 focus:border-[#D4AF37] focus:outline-none text-xs sm:text-sm text-white placeholder:text-slate-500 font-medium"
          />
          <button
            type="submit"
            disabled={sending || !draft.trim()}
            className="min-h-[52px] px-5 rounded-2xl bg-[#D4AF37] hover:bg-[#E5C76B] disabled:opacity-40 text-[#09090B] text-sm font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer shadow-md shrink-0 active:scale-[0.99] transition-all"
          >
            {sending ? <Loader2 className="w-5 h-5 animate-spin" /> : <Send className="w-5 h-5" />}
            <span className="hidden sm:inline">{isUr ? 'Bhejein' : 'Send'}</span>
          </button>
        </form>
      </div>

      {/* Worker Send Offer Popup Modal */}
      {isOfferModalOpen && (
        <div className="fixed inset-0 z-60 flex items-center justify-center bg-black/85 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-3xl bg-[#0C0F17] border-2 border-[#D4AF37] p-6 shadow-2xl space-y-4">
            <div className="flex items-start justify-between gap-2 border-b border-white/10 pb-3">
              <div>
                <h3 className="text-lg font-extrabold text-white flex items-center gap-2">
                  <span className="inline-flex items-center justify-center px-1.5 py-0.5 rounded-md bg-[#D4AF37]/20 border border-[#D4AF37]/50 text-[#E5C76B] text-xs font-extrabold leading-none">
                    Rs.
                  </span>
                  <span>{isUr ? 'Customer Ko Offer Bhejein' : 'Send Offer to Customer'}</span>
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  {isUr ? 'Kaam' : 'Job'} {job.referenceCode} ·{' '}
                  {getJobCategoryDisplayName(
                    job.subCategoryId,
                    job.subCategoryTitle || 'Service',
                    isUr
                  )}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsOfferModalOpen(false)}
                aria-label={isUr ? 'Band karein' : 'Close'}
                className="w-8 h-8 rounded-lg bg-[#141926] text-slate-300 hover:text-white flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-bold text-slate-300 mb-1.5">
                  {isUr ? 'Offer Raqam (Rs.) *' : 'Offer Amount (Rs.) *'}
                </label>
                <div className="relative">
                  <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-sm font-bold text-[#E5C76B]">
                    Rs.
                  </span>
                  <input
                    type="number"
                    min={1}
                    value={offerAmountInput}
                    onChange={(e) => setOfferAmountInput(e.target.value)}
                    placeholder={isUr ? 'Maslan: 2500' : 'e.g. 2500'}
                    className="w-full min-h-[52px] pl-12 pr-4 rounded-xl bg-[#141926] border border-[#D4AF37]/50 text-lg font-extrabold text-white focus:outline-none focus:border-[#D4AF37]"
                  />
                </div>
                <p className="text-[11px] text-slate-400 mt-1">
                  {isUr
                    ? 'Kaam mukammal hone par App commission (20%) khud kat jayegi. Aap ko 80% milega.'
                    : 'App commission (20%) is deducted automatically on completion. You receive 80%.'}
                </p>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-300 mb-1.5">
                  {isUr ? 'Koi Khaas Wazaahat (Optional)' : 'Note for Customer (Optional)'}
                </label>
                <input
                  type="text"
                  maxLength={160}
                  value={offerNoteInput}
                  onChange={(e) => setOfferNoteInput(e.target.value)}
                  placeholder={
                    isUr
                      ? 'Maslan: Saman shamil hai, kal 2 baje aayenge'
                      : 'e.g. Material included, visit tomorrow 2 PM'
                  }
                  className="w-full min-h-[48px] px-3.5 rounded-xl bg-[#141926] border border-white/15 text-xs text-white focus:outline-none focus:border-[#D4AF37]"
                />
              </div>

              {errorMsg && (
                <div className="p-3 rounded-xl bg-red-950/70 border border-red-500/40 text-xs font-semibold text-red-200">
                  {errorMsg}
                </div>
              )}

              <button
                type="button"
                disabled={submittingOffer || hasActiveOfferForPartner || isJobDateExpired}
                onClick={handleSubmitOffer}
                className="w-full min-h-[52px] px-5 rounded-2xl bg-[#D4AF37] hover:bg-[#E5C76B] disabled:opacity-50 text-[#09090B] font-extrabold text-base inline-flex items-center justify-center gap-2 shadow-lg cursor-pointer active:scale-[0.99] transition-all"
              >
                {submittingOffer ? (
                  <Loader2 className="w-5 h-5 animate-spin" />
                ) : (
                  <Check className="w-5 h-5" />
                )}
                <span>
                  {hasActiveOfferForPartner
                    ? offerAlreadySentText
                    : isUr
                    ? 'Offer Bhejein'
                    : 'Send Offer Card'}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirmation Popup before sending offer */}
      {isOfferModalOpen && pendingConfirmOffer && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={isUr ? 'Offer Bhejne Ki Tasdeeq' : 'Confirm Send Offer'}
          className="fixed inset-0 z-70 flex items-center justify-center bg-black/85 backdrop-blur-sm p-4"
        >
          <div className="w-full max-w-sm rounded-3xl bg-[#0C0F17] border-2 border-[#D4AF37] p-6 shadow-2xl space-y-4 text-center">
            <h4 className="text-lg font-extrabold text-white">
              {isUr
                ? `Rs. ${pendingConfirmOffer.amount.toLocaleString()} ki offer bhejein?`
                : `Send offer Rs. ${pendingConfirmOffer.amount.toLocaleString()}?`}
            </h4>
            {pendingConfirmOffer.note && (
              <p className="text-xs text-slate-300 bg-[#141926] border border-white/10 rounded-xl p-2.5">
                {pendingConfirmOffer.note}
              </p>
            )}
            <p className="text-xs text-slate-400">
              {isUr
                ? 'Tasdeeq dabane par offer customer ko bhej di jayegi.'
                : 'Your offer will be sent to the customer after you tap Confirm.'}
            </p>
            <div className="grid grid-cols-2 gap-3 pt-1">
              <button
                type="button"
                disabled={submittingOffer}
                onClick={() => setPendingConfirmOffer(null)}
                className="min-h-[48px] px-4 rounded-xl bg-[#141926] border border-white/20 hover:bg-[#1E2538] disabled:opacity-50 text-white font-bold text-sm cursor-pointer transition-colors"
              >
                {isUr ? 'Mansookh' : 'Cancel'}
              </button>
              <button
                type="button"
                disabled={submittingOffer}
                onClick={() => void handleConfirmSendOffer()}
                className="min-h-[48px] px-4 rounded-xl bg-[#D4AF37] hover:bg-[#E5C76B] disabled:opacity-60 text-[#09090B] font-extrabold text-sm inline-flex items-center justify-center gap-2 cursor-pointer transition-colors"
              >
                {submittingOffer && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>
                  {submittingOffer
                    ? isUr
                      ? 'Bheja ja raha hai...'
                      : 'Sending...'
                    : isUr
                    ? 'Tasdeeq Karein'
                    : 'Confirm'}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
