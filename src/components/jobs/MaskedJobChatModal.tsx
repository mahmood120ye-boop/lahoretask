import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Loader2,
  MessageCircle,
  Send,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  sendJobChatMessage,
  subscribeJobChatMessages,
} from '../../services/jobsService';
import { buildOfficialWhatsappSupportUrl } from '../../services/rentalService';
import { ServiceJobChatMessage, ServiceJobRequest } from '../../types/jobs';
import { LanguageMode } from '../../types';
import {
  CHAT_ANTI_BYPASS_WARNING_EN,
  CHAT_ANTI_BYPASS_WARNING_UR,
  SERVICE_QUICK_CHAT_BUTTONS,
} from '../../utils/chatFilter';

interface MaskedJobChatModalProps {
  isOpen: boolean;
  job: ServiceJobRequest;
  currentUserUid: string;
  currentUserRole: 'customer' | 'partner' | 'admin';
  currentUserDisplayName: string;
  language?: LanguageMode;
  onClose: () => void;
}

export const MaskedJobChatModal: React.FC<MaskedJobChatModalProps> = ({
  isOpen,
  job,
  currentUserUid,
  currentUserRole,
  currentUserDisplayName,
  language = 'en',
  onClose,
}) => {
  const isUr = language === 'ur';
  const [messages, setMessages] = useState<ServiceJobChatMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [warning, setWarning] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState('');
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const unsub = subscribeJobChatMessages(job.jobId, (list) => {
      setMessages(list);
      window.setTimeout(() => {
        bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
      }, 60);
    });
    return () => unsub();
  }, [isOpen, job.jobId]);

  if (!isOpen) return null;

  const isEscrowActive =
    job.escrowStatus === 'held_in_escrow' ||
    job.escrowStatus === 'released' ||
    job.escrowStatus === 'disputed';

  const handleSend = async (textOverride?: string, isQuickReply = false) => {
    const textToSend = (textOverride ?? draft).trim();
    if (!textToSend || sending || !isEscrowActive) return;
    setErrorMsg('');
    setWarning(null);
    setSending(true);
    try {
      const result = await sendJobChatMessage({
        jobId: job.jobId,
        senderUid: currentUserUid,
        senderRole: currentUserRole,
        senderDisplayName: currentUserDisplayName,
        rawText: textToSend,
        isQuickReply,
      });
      if (!textOverride) setDraft('');
      if (result.wasRedacted && result.warningMessage) {
        setWarning(result.warningMessage);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to send message.');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-3 sm:p-5">
      <div className="w-full max-w-lg max-h-[88vh] flex flex-col rounded-2xl bg-[#0B0D13] border border-[#D4AF37]/45 shadow-2xl overflow-hidden">
        {/* Header — NO real phone call button, Official LahoreTask WhatsApp Support ONLY */}
        <div className="px-4 py-3.5 bg-[#131620] border-b border-[#D4AF37]/25 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <h3 className="font-display text-sm sm:text-base font-bold text-white truncate">
              Masked Chat · {job.referenceCode}
            </h3>
            <p className="text-[11px] text-slate-400 truncate">
              {currentUserRole === 'partner'
                ? `Customer: ${job.customerFirstName} (Phone Hidden)`
                : `Partner: ${job.acceptedPartnerName || 'Verified Partner'} (Phone Hidden)`}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <a
              href={buildOfficialWhatsappSupportUrl(
                `Salam LahoreTask Support, help needed for Job ${job.referenceCode}.`
              )}
              target="_blank"
              rel="noreferrer"
              className="min-h-[34px] px-2.5 py-1 rounded-lg bg-emerald-600/20 border border-emerald-500/45 text-[11px] font-bold text-emerald-300 inline-flex items-center gap-1"
            >
              <MessageCircle className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Support</span>
            </a>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close chat"
              className="w-9 h-9 rounded-lg bg-[#0B0D13] border border-white/15 hover:border-[#D4AF37]/60 flex items-center justify-center text-slate-300 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Mandatory Anti-Bypass Warning Banner */}
        <div className="px-4 py-2.5 bg-amber-500/15 border-b border-amber-400/35 flex items-start gap-2 text-[11px] font-semibold text-amber-200 leading-snug">
          <AlertTriangle className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
          <span>{isUr ? CHAT_ANTI_BYPASS_WARNING_UR : CHAT_ANTI_BYPASS_WARNING_EN}</span>
        </div>

        {/* Messages */}
        <div className="flex-1 overflow-y-auto p-4 space-y-3 min-h-[240px]">
          {!isEscrowActive ? (
            <div className="rounded-xl bg-[#131620] border border-white/10 p-5 text-center text-xs text-slate-300">
              <ShieldCheck className="w-6 h-6 text-[#D4AF37] mx-auto mb-2" />
              Masked chat unlocks ONLY after Escrow payment is confirmed in app.
            </div>
          ) : messages.length === 0 ? (
            <p className="text-center text-xs text-slate-400 py-8">
              Start with a Quick Button below or send a safe in-app message. Phone numbers, links, WhatsApp, and outside payments are auto-blocked.
            </p>
          ) : (
            messages.map((msg) => {
              const isMine = msg.senderUid === currentUserUid;
              return (
                <div
                  key={msg.messageId}
                  className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}
                >
                  <span className="text-[10px] text-slate-400 mb-0.5 px-1">
                    {msg.senderDisplayName}
                    {msg.senderRole === 'admin' ? ' · Admin' : ''}
                  </span>
                  <div
                    className={`max-w-[85%] rounded-2xl px-3.5 py-2 text-xs sm:text-sm leading-relaxed ${
                      isMine
                        ? 'bg-[#D4AF37] text-[#09090B] font-medium'
                        : msg.senderRole === 'admin'
                        ? 'bg-emerald-950/70 border border-emerald-500/45 text-emerald-100'
                        : 'bg-[#131620] border border-white/10 text-slate-100'
                    }`}
                  >
                    {msg.text}
                    {msg.wasRedacted && (
                      <span
                        className={`block mt-1 text-[10px] font-bold ${
                          isMine ? 'text-red-900' : 'text-amber-300'
                        }`}
                      >
                        Filtered for Escrow Safety
                      </span>
                    )}
                  </div>
                </div>
              );
            })
          )}
          <div ref={bottomRef} />
        </div>

        {/* Quick Buttons */}
        <div className="px-4 py-2 bg-[#131620]/70 border-t border-white/10 flex flex-wrap gap-1.5">
          {SERVICE_QUICK_CHAT_BUTTONS.map((q) => {
            const btnText = isUr ? q.labelUr : q.labelEn;
            return (
              <button
                key={q.id}
                type="button"
                disabled={!isEscrowActive || sending}
                onClick={() => void handleSend(btnText, true)}
                className="px-3 py-1.5 rounded-lg bg-[#0B0D13] border border-[#D4AF37]/35 hover:border-[#D4AF37] text-[11px] font-bold text-[#F4E4B0] cursor-pointer disabled:opacity-40"
              >
                {btnText}
              </button>
            );
          })}
        </div>

        {warning && (
          <div className="px-4 py-2 bg-red-950/70 border-t border-red-500/40 text-[11px] font-semibold text-red-200">
            {isUr ? CHAT_ANTI_BYPASS_WARNING_UR : CHAT_ANTI_BYPASS_WARNING_EN}
          </div>
        )}
        {errorMsg && (
          <div className="px-4 py-2 bg-red-950/70 border-t border-red-500/40 text-[11px] font-semibold text-red-200">
            {errorMsg}
          </div>
        )}

        {/* Composer */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleSend();
          }}
          className="p-3 bg-[#131620] border-t border-[#D4AF37]/25 flex items-center gap-2"
        >
          <input
            type="text"
            value={draft}
            disabled={!isEscrowActive || sending}
            onChange={(e) => setDraft(e.target.value)}
            placeholder={
              isUr
                ? 'Safe message likhein (number ya link mana hai)...'
                : 'Write a safe message (no numbers or links)...'
            }
            className="flex-1 min-h-[42px] px-3.5 py-2 rounded-xl bg-[#0B0D13] border border-white/15 focus:border-[#D4AF37] focus:outline-none text-xs sm:text-sm text-white placeholder:text-slate-500"
          />
          <button
            type="submit"
            disabled={!isEscrowActive || sending || !draft.trim()}
            className="min-h-[42px] px-4 rounded-xl bg-[#D4AF37] hover:bg-[#E5C76B] disabled:opacity-40 text-[#09090B] text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
          >
            {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
          </button>
        </form>
      </div>
    </div>
  );
};
