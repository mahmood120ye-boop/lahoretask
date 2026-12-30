import React, { useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  CreditCard,
  Smartphone,
} from 'lucide-react';
import {
  ADMIN_CONTACT_PHONE,
  ADMIN_WALLET_NUMBER,
  formatPKR,
} from '../data/services';
import { LanguageMode } from '../types';
import { getEscrowBreakdownLabels } from '../utils/i18n';

async function copyTextSafely(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below
  }

  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

export interface ManualEscrowPaymentSectionProps {
  language: LanguageMode;
  totalPriceLabel?: string;
  totalPriceDisplay: string;
  showInspectionNote?: boolean;
  advanceAmount: number;
  remainingAmount: number;
  transactionId: string;
  onTransactionIdChange: (value: string) => void;
  transactionIdError?: string;
  onTransactionIdBlur?: () => void;
  senderMobile: string;
  onSenderMobileChange: (value: string) => void;
  onPaymentMethodSelect?: (method: 'JazzCash' | 'EasyPaisa') => void;
  selectedMethod?: 'JazzCash' | 'EasyPaisa' | '';
  methodError?: string;
  showMethodSelectionPrompt?: boolean;
  idPrefix?: string;
}

export const ManualEscrowPaymentSection: React.FC<ManualEscrowPaymentSectionProps> = ({
  language,
  totalPriceLabel,
  totalPriceDisplay,
  showInspectionNote = false,
  advanceAmount,
  remainingAmount,
  transactionId,
  onTransactionIdChange,
  transactionIdError,
  onTransactionIdBlur,
  senderMobile,
  onSenderMobileChange,
  onPaymentMethodSelect,
  selectedMethod,
  methodError,
  showMethodSelectionPrompt = false,
  idPrefix = 'booking',
}) => {
  const isUr = language === 'ur';
  const breakdownLabels = getEscrowBreakdownLabels(language);
  const [copiedSource, setCopiedSource] = useState<'jazzcash-num' | 'easypaisa-num' | null>(null);
  const [copyFeedback, setCopyFeedback] = useState<{ line1: string; line2: string } | null>(null);

  const triggerCopyFeedback = (
    source: 'jazzcash-num' | 'easypaisa-num',
    appLabel: 'JazzCash' | 'EasyPaisa'
  ) => {
    setCopiedSource(source);
    onPaymentMethodSelect?.(appLabel);
    setCopyFeedback(
      isUr
        ? {
            line1: 'Number Copy Ho Gaya!',
            line2: `Ab ${appLabel} Kholein Aur Bhejein`,
          }
        : {
            line1: 'Number Copied!',
            line2: `Now Open ${appLabel} & Send`,
          }
    );
    window.setTimeout(() => {
      setCopiedSource((prev) => (prev === source ? null : prev));
    }, 3000);
  };

  const handleCopyNumberOnly = async (source: 'jazzcash-num' | 'easypaisa-num') => {
    await copyTextSafely(ADMIN_WALLET_NUMBER);
    triggerCopyFeedback(source, source === 'jazzcash-num' ? 'JazzCash' : 'EasyPaisa');
  };

  const txnInputId = `${idPrefix}-txn-id`;
  const walletInputId = `${idPrefix}-wallet-account`;

  return (
    <section
      aria-label={isUr ? 'Adaigi Ki Tafseel' : 'Payment Summary'}
      className="rounded-2xl bg-[#06070A] border-2 border-[#D4AF37]/60 p-4 sm:p-5 space-y-4"
    >
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-bold text-[#F4E4B0]">
          {isUr ? 'Adaigi Ki Tafseel' : 'Payment Summary'}
        </h3>
        <span className="text-[11px] font-bold text-emerald-400">
          {isUr ? 'Paisa Mehfooz' : 'Money Safe'}
        </span>
      </div>

      <div className="space-y-2.5 rounded-xl bg-[#131620] border border-white/10 p-3.5 text-sm">
        <div className="flex items-center justify-between gap-3">
          <span className="text-slate-300 font-semibold">
            {totalPriceLabel &&
            totalPriceLabel !== 'Kul Qeemat' &&
            totalPriceLabel !== 'Total Price' &&
            totalPriceLabel !== 'Accepted Partner Rate' &&
            totalPriceLabel !== 'Manzoor Shuda Rate'
              ? isUr
                ? `Kul Rate (${totalPriceLabel}):`
                : `Total Rate (${totalPriceLabel}):`
              : breakdownLabels.totalRate}
          </span>
          <span className="text-base font-extrabold text-white tabular-nums">
            {totalPriceDisplay}
          </span>
        </div>
        {showInspectionNote && (
          <p className="text-[11px] font-semibold text-amber-300/95">
            {isUr ? 'Inspection ke baad final quote — ' : 'Final quote after inspection — '}
            <span className="font-normal text-slate-300">
              {isUr
                ? 'extra kaam/parts ka faisla aap ki manzoori ke baad hoga.'
                : 'any extra work/parts require your approval first.'}
            </span>
          </p>
        )}

        <div className="flex items-start justify-between gap-3 pt-2 border-t border-white/10">
          <div>
            <span className="block font-bold text-[#D4AF37]">
              {breakdownLabels.advanceTitle}
            </span>
            <span className="block text-[11px] text-slate-400">
              {breakdownLabels.advanceSub}
            </span>
          </div>
          <span className="text-base font-extrabold text-[#F4E4B0] tabular-nums shrink-0">
            {formatPKR(advanceAmount)}
          </span>
        </div>

        <div className="flex items-start justify-between gap-3 pt-2 border-t border-white/10">
          <div>
            <span className="block font-bold text-emerald-300">
              {breakdownLabels.afterWorkTitle}
            </span>
            <span className="block text-[11px] text-slate-400">
              {breakdownLabels.afterWorkSub}
            </span>
          </div>
          <span className="text-base font-extrabold text-emerald-400 tabular-nums shrink-0">
            {formatPKR(remainingAmount)}
          </span>
        </div>
      </div>

      {/* Single Mandatory Online Payment Method */}
      <div className="rounded-xl border border-[#D4AF37] bg-[#D4AF37] text-[#09090B] px-4 py-3">
        <span className="flex items-center gap-2 text-xs sm:text-sm font-extrabold leading-snug">
          <Smartphone className="w-4 h-4 shrink-0" />
          <span>
            {isUr
              ? 'JazzCash / EasyPaisa 20% Advance'
              : 'JazzCash / EasyPaisa Escrow Advance (20%)'}
          </span>
        </span>
        <span className="block text-[11px] mt-1 text-[#09090B]/85 font-semibold leading-snug">
          {isUr
            ? 'Abhi 20% advance bhej kar TXN ID submit karein. Admin tasdeeq ke baad booking confirm hogi, baqi 80% kaam ke baad dein.'
            : 'Send the 20% advance now and submit your Transaction ID (TID). Your booking confirms after Admin verification, and the remaining 80% is paid after work.'}
        </span>
      </div>

      {/* Manual Wallet Selection & Copy Number Cards */}
      <div className="rounded-xl bg-[#131620] border border-[#D4AF37]/35 p-3.5 space-y-3">
        <p className="text-xs font-bold text-[#F4E4B0] flex items-center gap-1.5">
          <CreditCard className="w-4 h-4 text-[#D4AF37]" />
          <span>
            {isUr
              ? `Tareeqa Chunein — Advance (${formatPKR(advanceAmount)})`
              : `Select Payment Method — Advance (${formatPKR(advanceAmount)})`}
          </span>
        </p>

        {(showMethodSelectionPrompt || selectedMethod !== undefined) && (
          <p
            className={`text-xs font-bold ${
              selectedMethod
                ? 'text-emerald-300'
                : methodError
                ? 'text-red-400'
                : 'text-amber-300'
            }`}
          >
            {selectedMethod
              ? isUr
                ? `Muntakhib tareeqa: ${selectedMethod} ✓`
                : `Selected method: ${selectedMethod} ✓`
              : isUr
              ? 'Pehle tareeqa select karein'
              : 'Select payment method first'}
          </p>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {/* JazzCash Branded Card */}
          <div
            className={`rounded-xl bg-[#06070A] p-2.5 space-y-2 transition-all ${
              selectedMethod === 'JazzCash'
                ? 'border-2 border-[#D4AF37] ring-2 ring-[#D4AF37]/40 shadow-[0_0_0_1px_rgba(212,175,55,0.4)]'
                : methodError && !selectedMethod
                ? 'border border-red-500/80'
                : 'border border-white/15'
            }`}
          >
            {selectedMethod === 'JazzCash' && (
              <div className="flex items-center justify-between text-[10px] font-extrabold text-[#F4E4B0] px-1">
                <span>{isUr ? 'Muntakhib' : 'Selected'}</span>
                <span className="inline-flex items-center gap-0.5 text-emerald-400">
                  <CheckCircle2 className="w-3 h-3" />
                  <span>✓</span>
                </span>
              </div>
            )}
            <button
              type="button"
              aria-pressed={selectedMethod !== undefined ? selectedMethod === 'JazzCash' : undefined}
              onClick={() => onPaymentMethodSelect?.('JazzCash')}
              className={`w-full min-h-[44px] px-3 py-2 rounded-xl active:scale-[0.98] text-sm font-extrabold flex items-center justify-center gap-2.5 cursor-pointer shadow-md transition-all ${
                selectedMethod !== undefined && selectedMethod !== 'JazzCash'
                  ? 'bg-white hover:bg-slate-100 text-slate-900 border border-slate-300'
                  : 'bg-gradient-to-r from-[#D91E18] to-[#F26522] hover:from-[#C41914] hover:to-[#DF5717] text-white'
              }`}
            >
              <svg
                className="w-7 h-7 shrink-0"
                viewBox="0 0 36 36"
                aria-hidden="true"
              >
                <rect width="36" height="36" rx="9" fill="#FFFFFF" stroke={selectedMethod !== undefined && selectedMethod !== 'JazzCash' ? '#CBD5E1' : 'none'} strokeWidth="1.5" />
                <path
                  d="M6 25c6-4 14-6 24-4"
                  stroke="#F26522"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  fill="none"
                />
                <text
                  x="18"
                  y="20"
                  textAnchor="middle"
                  fontSize="12"
                  fontWeight="900"
                  fontFamily="system-ui, sans-serif"
                  fill="#D91E18"
                >
                  JC
                </text>
              </svg>
              <span>JazzCash</span>
              {selectedMethod === 'JazzCash' && (
                <CheckCircle2 className="w-4 h-4 text-white shrink-0" aria-hidden="true" />
              )}
            </button>

            <button
              type="button"
              onClick={() => void handleCopyNumberOnly('jazzcash-num')}
              className="w-full min-h-[34px] px-2.5 py-1.5 rounded-lg bg-[#131620] hover:bg-[#1B2030] border border-white/15 text-[11px] font-bold text-[#F4E4B0] inline-flex items-center justify-center gap-1.5 cursor-pointer tabular-nums transition-colors"
            >
              {copiedSource === 'jazzcash-num' ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  <span className="text-emerald-300">
                    {isUr ? 'Number Copy Ho Gaya' : 'Number Copied'}
                  </span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5 text-[#D4AF37] shrink-0" />
                  <span>
                    {isUr
                      ? `Number Copy ${ADMIN_CONTACT_PHONE}`
                      : `Copy Number ${ADMIN_CONTACT_PHONE}`}
                  </span>
                </>
              )}
            </button>
          </div>

          {/* EasyPaisa Branded Card */}
          <div
            className={`rounded-xl bg-[#06070A] p-2.5 space-y-2 transition-all ${
              selectedMethod === 'EasyPaisa'
                ? 'border-2 border-[#D4AF37] ring-2 ring-[#D4AF37]/40 shadow-[0_0_0_1px_rgba(212,175,55,0.4)]'
                : methodError && !selectedMethod
                ? 'border border-red-500/80'
                : 'border border-white/15'
            }`}
          >
            {selectedMethod === 'EasyPaisa' && (
              <div className="flex items-center justify-between text-[10px] font-extrabold text-[#F4E4B0] px-1">
                <span>{isUr ? 'Muntakhib' : 'Selected'}</span>
                <span className="inline-flex items-center gap-0.5 text-emerald-400">
                  <CheckCircle2 className="w-3 h-3" />
                  <span>✓</span>
                </span>
              </div>
            )}
            <button
              type="button"
              aria-pressed={selectedMethod !== undefined ? selectedMethod === 'EasyPaisa' : undefined}
              onClick={() => onPaymentMethodSelect?.('EasyPaisa')}
              className={`w-full min-h-[44px] px-3 py-2 rounded-xl active:scale-[0.98] text-sm font-extrabold flex items-center justify-center gap-2.5 cursor-pointer shadow-md transition-all ${
                selectedMethod !== undefined && selectedMethod !== 'EasyPaisa'
                  ? 'bg-white hover:bg-slate-100 text-slate-900 border border-slate-300'
                  : 'bg-[#00A859] hover:bg-[#00944E] text-white'
              }`}
            >
              <svg
                className="w-7 h-7 shrink-0"
                viewBox="0 0 36 36"
                aria-hidden="true"
              >
                <rect width="36" height="36" rx="9" fill="#FFFFFF" stroke={selectedMethod !== undefined && selectedMethod !== 'EasyPaisa' ? '#CBD5E1' : 'none'} strokeWidth="1.5" />
                <path
                  d="M11 22c0-6 5-11 12-11-1 6-6 11-12 11Z"
                  fill="#00A859"
                />
                <circle cx="23.5" cy="22.5" r="3" fill="#7ED321" />
                <text
                  x="16"
                  y="29"
                  textAnchor="middle"
                  fontSize="8.5"
                  fontWeight="900"
                  fontFamily="system-ui, sans-serif"
                  fill="#065F46"
                >
                  ep
                </text>
              </svg>
              <span>EasyPaisa</span>
              {selectedMethod === 'EasyPaisa' && (
                <CheckCircle2 className="w-4 h-4 text-white shrink-0" aria-hidden="true" />
              )}
            </button>

            <button
              type="button"
              onClick={() => void handleCopyNumberOnly('easypaisa-num')}
              className="w-full min-h-[34px] px-2.5 py-1.5 rounded-lg bg-[#131620] hover:bg-[#1B2030] border border-white/15 text-[11px] font-bold text-[#F4E4B0] inline-flex items-center justify-center gap-1.5 cursor-pointer tabular-nums transition-colors"
            >
              {copiedSource === 'easypaisa-num' ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  <span className="text-emerald-300">
                    {isUr ? 'Number Copy Ho Gaya' : 'Number Copied'}
                  </span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5 text-[#D4AF37] shrink-0" />
                  <span>
                    {isUr
                      ? `Number Copy ${ADMIN_CONTACT_PHONE}`
                      : `Copy Number ${ADMIN_CONTACT_PHONE}`}
                  </span>
                </>
              )}
            </button>
          </div>
        </div>

        {methodError && (
          <p
            role="alert"
            className="rounded-xl bg-red-950/70 border border-red-500/60 px-3 py-2 text-xs font-bold text-red-200"
          >
            {methodError}
          </p>
        )}

        {copyFeedback && (
          <div
            role="status"
            className="rounded-xl bg-[#D4AF37] border border-[#F4E4B0] px-3.5 py-2.5 text-xs font-extrabold text-[#09090B] flex items-center gap-2.5 shadow-sm"
          >
            <CheckCircle2 className="w-4 h-4 text-[#09090B] shrink-0" />
            <div className="leading-snug">
              <p>{copyFeedback.line1}</p>
              <p className="font-bold opacity-95">{copyFeedback.line2}</p>
            </div>
          </div>
        )}

        {/* TXN ID Input */}
        <div className="pt-1 space-y-3">
          <div
            role="note"
            className="rounded-xl bg-[#0B0D13] border border-[#D4AF37]/40 px-3.5 py-2.5 text-xs font-semibold text-slate-200 leading-relaxed"
          >
            {isUr
              ? `JazzCash / EasyPaisa app khol kar is number (${ADMIN_CONTACT_PHONE}) par ${formatPKR(advanceAmount)} bhejein, phir Transaction ID (TID) neeche likhein.`
              : `Open your JazzCash / EasyPaisa app, send ${formatPKR(advanceAmount)} to this number (${ADMIN_CONTACT_PHONE}), then enter the Transaction ID (TID) below.`}
          </div>
          <div>
            <label
              htmlFor={txnInputId}
              className="block text-xs font-bold text-[#F4E4B0] mb-1.5"
            >
              {isUr ? 'TXN Code / TID *' : 'Transaction ID (TID) *'}
            </label>
            <input
              id={txnInputId}
              type="text"
              inputMode="numeric"
              pattern="[0-9]*"
              required
              maxLength={selectedMethod !== undefined ? 13 : 20}
              value={transactionId}
              onChange={(e) =>
                onTransactionIdChange(
                  selectedMethod !== undefined
                    ? e.target.value.replace(/\D/g, '').slice(0, 13)
                    : e.target.value
                )
              }
              onBlur={onTransactionIdBlur}
              placeholder={
                isUr
                  ? 'Apne JazzCash / EasyPaisa SMS se Transaction ID likhein'
                  : 'Enter the Transaction ID from your JazzCash / EasyPaisa SMS'
              }
              className={`w-full min-h-[46px] px-3.5 py-2.5 rounded-xl border bg-[#06070A] text-sm text-white placeholder:text-slate-500 tabular-nums focus:outline-none transition-colors ${
                transactionIdError
                  ? 'border-red-500 ring-1 ring-red-500/60 focus:border-red-500'
                  : 'border-white/20 focus:border-[#D4AF37]'
              }`}
            />
            {transactionIdError && (
              <p role="alert" className="mt-1.5 text-xs font-bold text-red-400">
                {transactionIdError}
              </p>
            )}
            <p className="mt-1 text-[11px] text-slate-400">
              {isUr
                ? 'Apne JazzCash / EasyPaisa SMS se Transaction ID yahan likhein.'
                : 'Enter the Transaction ID from your JazzCash / EasyPaisa SMS.'}
            </p>
          </div>

          <div>
            <label
              htmlFor={walletInputId}
              className="block text-xs font-bold text-slate-300 mb-1.5"
            >
              {isUr
                ? 'Bhejne Wale Ka Mobile Number (Ikhtiyari)'
                : 'Your Sender Mobile Number (Optional)'}
            </label>
            <input
              id={walletInputId}
              type="tel"
              inputMode="tel"
              value={senderMobile}
              onChange={(e) => onSenderMobileChange(e.target.value)}
              placeholder="03XX-XXXXXXX"
              className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-white/20 bg-[#06070A] text-sm text-white placeholder:text-slate-500 tabular-nums focus:outline-none focus:border-[#D4AF37]"
            />
          </div>
        </div>
      </div>
    </section>
  );
};
