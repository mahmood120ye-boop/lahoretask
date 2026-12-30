import React from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  KeyRound,
  MessageCircle,
  ShieldCheck,
  Star,
  Truck,
  UserCheck,
  X,
} from 'lucide-react';
import { LanguageMode } from '../types';
import { CustomerActionItem } from '../utils/customerActionRequired';

interface CustomerActionRequiredCardProps {
  item: CustomerActionItem;
  remainingCount: number;
  language: LanguageMode;
  onPrimaryAction: (item: CustomerActionItem) => void;
  onViewAllBookings: () => void;
  onDismiss: (itemId: string) => void;
}

export const CustomerActionRequiredCard: React.FC<CustomerActionRequiredCardProps> = ({
  item,
  remainingCount,
  language,
  onPrimaryAction,
  onViewAllBookings,
  onDismiss,
}) => {
  const isUr = language === 'ur';

  const visual = (() => {
    switch (item.kind) {
      case 'release_payment':
        return {
          border: 'border-emerald-400/75',
          bg: 'from-emerald-950/55 via-[#0F1716] to-[#0B0D13]',
          iconWrap: 'bg-emerald-500/20 border-emerald-400/50 text-emerald-300',
          badge: 'bg-emerald-500/20 text-emerald-200 border-emerald-400/40',
          btn: 'bg-emerald-500 hover:bg-emerald-400 text-[#06070A]',
          label: isUr ? 'Ahem Karwai' : 'Action Required',
          Icon: ShieldCheck,
        };
      case 'payment_rejected':
        return {
          border: 'border-red-500/85',
          bg: 'from-red-950/75 via-[#1A0D10] to-[#0B0D13]',
          iconWrap: 'bg-red-500/20 border-red-400/60 text-red-300',
          badge: 'bg-red-500/25 text-red-200 border-red-400/50',
          btn: 'bg-red-600 hover:bg-red-500 text-white',
          label: isUr ? 'Payment Rejected' : 'Payment Rejected',
          Icon: AlertTriangle,
        };
      case 'booking_confirmed':
        return {
          border: 'border-emerald-400/75',
          bg: 'from-emerald-950/60 via-[#0F1716] to-[#0B0D13]',
          iconWrap: 'bg-emerald-500/20 border-emerald-400/50 text-emerald-300',
          badge: 'bg-emerald-500/20 text-emerald-200 border-emerald-400/40',
          btn: 'bg-emerald-500 hover:bg-emerald-400 text-[#06070A]',
          label: isUr ? 'BOOKING CONFIRM' : 'BOOKING CONFIRMED',
          Icon: CheckCircle2,
        };
      case 'start_otp':
        return {
          border: 'border-amber-400/75',
          bg: 'from-amber-950/45 via-[#15130E] to-[#0B0D13]',
          iconWrap: 'bg-amber-500/20 border-amber-400/50 text-amber-300',
          badge: 'bg-amber-500/20 text-amber-200 border-amber-400/40',
          btn: 'bg-[#D4AF37] hover:bg-[#E5C76B] text-[#09090B]',
          label: isUr ? 'Ahem Karwai' : 'Action Required',
          Icon: KeyRound,
        };
      case 'offers':
        return {
          border: 'border-[#D4AF37]/70',
          bg: 'from-[#1C180E] via-[#12131A] to-[#0B0D13]',
          iconWrap: 'bg-[#D4AF37]/20 border-[#D4AF37]/50 text-[#F4E4B0]',
          badge: 'bg-[#D4AF37]/15 text-[#F4E4B0] border-[#D4AF37]/40',
          btn: 'bg-[#D4AF37] hover:bg-[#E5C76B] text-[#09090B]',
          label: isUr ? 'Nayi Offer' : 'New Offer',
          Icon: MessageCircle,
        };
      case 'on_the_way':
        return {
          border: 'border-sky-400/65',
          bg: 'from-sky-950/45 via-[#0F141F] to-[#0B0D13]',
          iconWrap: 'bg-sky-500/20 border-sky-400/50 text-sky-300',
          badge: 'bg-sky-500/20 text-sky-200 border-sky-400/40',
          btn: 'bg-[#D4AF37] hover:bg-[#E5C76B] text-[#09090B]',
          label: isUr ? 'Live Update' : 'Action Required',
          Icon: Truck,
        };
      case 'rate':
      default:
        return {
          border: 'border-[#D4AF37]/55',
          bg: 'from-[#17150F] via-[#11131A] to-[#0B0D13]',
          iconWrap: 'bg-[#D4AF37]/15 border-[#D4AF37]/40 text-[#F4E4B0]',
          badge: 'bg-[#D4AF37]/15 text-[#F4E4B0] border-[#D4AF37]/35',
          btn: 'bg-[#D4AF37] hover:bg-[#E5C76B] text-[#09090B]',
          label: isUr ? 'Rating Baqi' : 'Action Required',
          Icon: Star,
        };
    }
  })();

  const { Icon } = visual;
  const primaryLabel =
    item.kind === 'release_payment'
      ? isUr
        ? 'Tasdeeq aur Release'
        : 'Confirm & Release'
      : item.buttonLabel;

  return (
    <section
      aria-label={isUr ? 'Ahem Karwai Darkar' : 'Action Required'}
      className={`rounded-2xl border ${visual.border} bg-gradient-to-r ${visual.bg} p-4 sm:p-5 shadow-[0_12px_36px_rgba(0,0,0,0.45)]`}
    >
      <div className="flex items-start gap-3.5">
        <div
          className={`w-11 h-11 rounded-xl border flex items-center justify-center shrink-0 ${visual.iconWrap}`}
        >
          <Icon className="w-5 h-5" />
        </div>

        <div className="flex-1 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <span
                className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[10px] font-extrabold uppercase tracking-wider ${visual.badge}`}
              >
                {visual.label}
              </span>
              <span className="text-xs font-extrabold text-[#F4E4B0] tabular-nums">
                {item.referenceCode}
              </span>
            </div>

            {item.dismissible && (
              <button
                type="button"
                onClick={() => onDismiss(item.id)}
                aria-label={isUr ? 'Abhi chhupayein' : 'Dismiss for now'}
                title={isUr ? 'Abhi chhupayein' : 'Dismiss for now'}
                className="w-7 h-7 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 inline-flex items-center justify-center cursor-pointer transition-colors shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          <h2 className="mt-1.5 text-sm sm:text-base font-bold text-white leading-snug break-words">
            {item.serviceTitle}
          </h2>

          {item.partnerName && (
            <p className="mt-0.5 text-xs font-medium text-slate-300 inline-flex items-center gap-1.5">
              <UserCheck className="w-3.5 h-3.5 text-[#D4AF37] shrink-0" />
              <span>
                {isUr ? 'Partner:' : 'Partner:'} {item.partnerName}
              </span>
            </p>
          )}

          <p className="mt-1 text-xs sm:text-sm text-slate-200 leading-relaxed">
            {item.statusLine}
          </p>

          <div className="mt-3.5 flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => onPrimaryAction(item)}
              className={`min-h-[42px] px-4 py-2 rounded-xl text-xs sm:text-sm font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-all active:scale-[0.98] shadow-md ${visual.btn}`}
            >
              <span>{primaryLabel}</span>
              <ArrowRight className="w-4 h-4" />
            </button>

            {remainingCount > 0 && (
              <button
                type="button"
                onClick={onViewAllBookings}
                className="min-h-[42px] px-3.5 py-2 rounded-xl border border-white/20 bg-white/5 hover:bg-white/10 text-xs font-bold text-[#F4E4B0] hover:text-white inline-flex items-center justify-center cursor-pointer transition-colors tabular-nums"
              >
                {isUr ? `+${remainingCount} mazeed` : `+${remainingCount} more`}
              </button>
            )}
          </div>
        </div>
      </div>
    </section>
  );
};
