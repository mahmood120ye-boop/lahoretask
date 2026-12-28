import React, { useEffect, useState } from 'react';
import { Bell, Clock, MessageCircle } from 'lucide-react';
import { buildOfficialWhatsappSupportUrl } from '../../services/rentalService';
import { LanguageMode } from '../../types';
import {
  ADMIN_REMINDER_COOLDOWN_MS,
  getLastReminderTimestamp,
  getPaymentReminderWhatsAppMessage,
  getPaymentSupportWhatsAppMessage,
  getPaymentVerificationReassurance,
  recordReminderTimestamp,
} from '../../utils/i18n';

interface PaymentVerificationActionsProps {
  jobKey: string;
  referenceCode: string;
  txnId?: string;
  language: LanguageMode;
}

export const PaymentVerificationActions: React.FC<PaymentVerificationActionsProps> = ({
  jobKey,
  referenceCode,
  txnId,
  language,
}) => {
  const isUr = language === 'ur';
  const [lastReminderAt, setLastReminderAt] = useState<number>(() =>
    getLastReminderTimestamp(jobKey)
  );
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [justSent, setJustSent] = useState(false);

  useEffect(() => {
    setLastReminderAt(getLastReminderTimestamp(jobKey));
  }, [jobKey]);

  const elapsedMs = nowMs - lastReminderAt;
  const remainingMs = lastReminderAt > 0 ? Math.max(0, ADMIN_REMINDER_COOLDOWN_MS - elapsedMs) : 0;
  const isCooldownActive = remainingMs > 0;
  const remainingMins = Math.max(1, Math.ceil(remainingMs / 60000));

  useEffect(() => {
    if (!isCooldownActive) return;
    const timer = window.setInterval(() => setNowMs(Date.now()), 30000);
    return () => window.clearInterval(timer);
  }, [isCooldownActive]);

  const reminderWaUrl = buildOfficialWhatsappSupportUrl(
    getPaymentReminderWhatsAppMessage(language, referenceCode, txnId)
  );
  const supportWaUrl = buildOfficialWhatsappSupportUrl(
    getPaymentSupportWhatsAppMessage(language, referenceCode, txnId)
  );

  const handleReminderTap = () => {
    const ts = Date.now();
    recordReminderTimestamp(jobKey, ts);
    setLastReminderAt(ts);
    setNowMs(ts);
    setJustSent(true);
  };

  return (
    <div className="space-y-2.5">
      <div className="rounded-xl bg-emerald-950/35 border border-emerald-500/40 p-3 flex items-start gap-2.5">
        <Clock className="w-4 h-4 text-emerald-300 shrink-0 mt-0.5" />
        <p className="text-xs font-semibold text-emerald-100 leading-relaxed">
          {getPaymentVerificationReassurance(language, referenceCode)}
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        {isCooldownActive ? (
          <button
            type="button"
            disabled
            className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-slate-800/90 border border-amber-500/35 text-amber-200/90 text-xs font-bold inline-flex items-center justify-center gap-1.5 opacity-80 cursor-not-allowed"
          >
            <Bell className="w-3.5 h-3.5 shrink-0" />
            <span>
              {isUr
                ? `Yaad-Dihani Bhej Di (${remainingMins} min baqi)`
                : `Reminder Sent (${remainingMins}m wait)`}
            </span>
          </button>
        ) : (
          <a
            href={reminderWaUrl}
            target="_blank"
            rel="noreferrer"
            onClick={handleReminderTap}
            className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/55 text-[#F4E4B0] text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
          >
            <Bell className="w-3.5 h-3.5 shrink-0" />
            <span>{isUr ? 'Admin Ko Yaad Dilayein' : 'Remind Admin'}</span>
          </a>
        )}

        <a
          href={supportWaUrl}
          target="_blank"
          rel="noreferrer"
          className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-[#25D366] hover:bg-[#20ba5a] text-[#09090B] text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
        >
          <MessageCircle className="w-3.5 h-3.5 shrink-0" />
          <span>{isUr ? 'WhatsApp Par Rabta Karein' : 'WhatsApp Support'}</span>
        </a>
      </div>

      {justSent && (
        <p role="status" className="text-[11px] font-semibold text-amber-200 text-center">
          {isUr
            ? 'WhatsApp admin reminder khul gaya hai. Agli yaad-dihani 30 minute baad bhej sakte hain.'
            : 'WhatsApp reminder to Admin opened. You can send another reminder after 30 minutes.'}
        </p>
      )}
    </div>
  );
};
