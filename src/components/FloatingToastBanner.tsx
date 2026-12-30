import React, { useEffect } from 'react';
import { Bell, CheckCircle2, Sparkles, X } from 'lucide-react';
import { LanguageMode } from '../types';

export interface FloatingToastPayload {
  id: string;
  tone?: 'gold' | 'emerald' | 'sky';
  title?: string;
  message: string;
  actionLabel?: string;
  onAction?: () => void;
}

interface FloatingToastBannerProps {
  toast: FloatingToastPayload | null;
  onDismiss: () => void;
  language?: LanguageMode;
  autoHideMs?: number;
}

export const FloatingToastBanner: React.FC<FloatingToastBannerProps> = ({
  toast,
  onDismiss,
  language = 'en',
  autoHideMs = 5500,
}) => {
  const isUr = language === 'ur';

  useEffect(() => {
    if (!toast || autoHideMs <= 0) return;
    const timer = window.setTimeout(() => {
      onDismiss();
    }, autoHideMs);
    return () => window.clearTimeout(timer);
  }, [toast?.id, autoHideMs, onDismiss]);

  if (!toast) return null;

  const tone = toast.tone || 'gold';
  const borderClass =
    tone === 'emerald'
      ? 'border-emerald-400/75 ring-emerald-400/30'
      : tone === 'sky'
      ? 'border-sky-400/70 ring-sky-400/25'
      : 'border-[#D4AF37]/75 ring-[#D4AF37]/30';

  const iconWrapClass =
    tone === 'emerald'
      ? 'bg-emerald-500/20 text-emerald-300'
      : tone === 'sky'
      ? 'bg-sky-500/20 text-sky-300'
      : 'bg-[#D4AF37]/20 text-[#F4E4B0]';

  const actionBtnClass =
    tone === 'emerald'
      ? 'bg-emerald-500 hover:bg-emerald-400 text-[#06130E]'
      : tone === 'sky'
      ? 'bg-sky-400 hover:bg-sky-300 text-[#06131F]'
      : 'bg-[#D4AF37] hover:bg-[#E5C76B] text-[#09090B]';

  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="floating-one-time-toast"
      className={`fixed bottom-20 md:bottom-6 left-3 right-3 sm:left-auto sm:right-6 z-50 sm:w-full sm:max-w-md rounded-2xl bg-[#0B0D13]/95 backdrop-blur-md border ring-1 shadow-[0_16px_42px_rgba(0,0,0,0.75)] px-3.5 py-3 flex items-center gap-3 transition-all ${borderClass}`}
    >
      <div
        className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${iconWrapClass}`}
      >
        {tone === 'emerald' ? (
          <CheckCircle2 className="w-4 h-4" />
        ) : tone === 'sky' ? (
          <Sparkles className="w-4 h-4" />
        ) : (
          <Bell className="w-4 h-4" />
        )}
      </div>
      <div className="min-w-0 flex-1">
        {toast.title && (
          <p className="text-[11px] font-extrabold uppercase tracking-wider text-slate-300 truncate">
            {toast.title}
          </p>
        )}
        <p className="text-xs sm:text-sm font-bold text-white leading-snug break-words">
          {toast.message}
        </p>
      </div>
      {toast.onAction && toast.actionLabel && (
        <button
          type="button"
          onClick={() => {
            const fn = toast.onAction;
            onDismiss();
            fn?.();
          }}
          className={`min-h-[34px] px-3 py-1 rounded-xl text-xs font-extrabold shrink-0 cursor-pointer transition-colors ${actionBtnClass}`}
        >
          {toast.actionLabel}
        </button>
      )}
      <button
        type="button"
        onClick={onDismiss}
        aria-label={isUr ? 'Band karein' : 'Dismiss notification'}
        className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 shrink-0 cursor-pointer transition-colors"
      >
        <X className="w-4 h-4" />
      </button>
    </div>
  );
};
