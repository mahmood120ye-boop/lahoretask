import React from 'react';
import {
  Bell,
  Briefcase,
  CheckCircle2,
  MessageCircle,
  Sparkles,
  X,
} from 'lucide-react';
import { formatPKR } from '../data/services';
import { LanguageMode } from '../types';
import { ServiceJobRequest } from '../types/jobs';
import { computeServiceCommissionSplit } from '../utils/commission';
import { formatCompletedDateDisplay } from '../utils/i18n';
import { WorkerAlertItem } from '../utils/workerAlerts';

const ACK_STORAGE_PREFIX = 'lahoretask_partner_ack_released_v1_';

export function readPartnerAckReleasedIds(partnerUid: string): string[] {
  if (typeof window === 'undefined' || !partnerUid) return [];
  try {
    const raw = window.localStorage.getItem(`${ACK_STORAGE_PREFIX}${partnerUid}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : [];
  } catch {
    return [];
  }
}

export function savePartnerAckReleasedIds(partnerUid: string, ids: string[]): void {
  if (typeof window === 'undefined' || !partnerUid) return;
  try {
    window.localStorage.setItem(
      `${ACK_STORAGE_PREFIX}${partnerUid}`,
      JSON.stringify(Array.from(new Set(ids)))
    );
  } catch {
    // ignore storage errors
  }
}

export function isReleasedJobAcknowledged(
  job: ServiceJobRequest,
  ackIds: string[]
): boolean {
  if (ackIds.includes(job.jobId)) return true;
  if (job.referenceCode && ackIds.includes(job.referenceCode)) return true;
  return false;
}

export function collectAckKeysForJobs(jobs: ServiceJobRequest[]): string[] {
  const keys: string[] = [];
  jobs.forEach((j) => {
    if (j.jobId) keys.push(j.jobId);
    if (j.referenceCode) keys.push(j.referenceCode);
  });
  return Array.from(new Set(keys));
}

export function getPartnerReleasedJobs(jobs: ServiceJobRequest[]): ServiceJobRequest[] {
  const byKey = new Map<string, ServiceJobRequest>();
  jobs.forEach((j) => {
    const isReleased =
      j.status === 'released' || j.escrowStatus === 'released';
    if (!isReleased) return;
    const key = j.referenceCode || j.jobId;
    const prev = byKey.get(key);
    if (!prev || (j.releasedAt || j.updatedAt || '') > (prev.releasedAt || prev.updatedAt || '')) {
      byKey.set(key, j);
    }
  });
  return Array.from(byKey.values()).sort((a, b) =>
    (b.releasedAt || b.updatedAt || '') > (a.releasedAt || a.updatedAt || '') ? 1 : -1
  );
}

interface PartnerPaymentClearBannerProps {
  jobs: ServiceJobRequest[];
  language: LanguageMode;
  onAcknowledge: (jobIds: string[]) => void;
  onViewCompleted?: () => void;
}

export const PartnerPaymentClearBanner: React.FC<PartnerPaymentClearBannerProps> = ({
  jobs,
  language,
  onAcknowledge,
  onViewCompleted,
}) => {
  if (jobs.length === 0) return null;
  const isUr = language === 'ur';
  const latest = jobs[0];
  const amt = latest.agreedAmount || latest.partnerRate || latest.baseBidAmount || 0;
  const split = computeServiceCommissionSplit(amt);
  const completedAt =
    latest.releasedAt ||
    latest.completeOtpVerifiedAt ||
    latest.afterWorkUploadedAt ||
    latest.customerConfirmedAt ||
    latest.updatedAt;
  const dateText = formatCompletedDateDisplay(completedAt, language);
  const allAckKeys = collectAckKeysForJobs(jobs);

  return (
    <div
      role="alert"
      data-testid="partner-payment-clear-banner"
      className="relative rounded-2xl bg-gradient-to-r from-emerald-950 via-[#0F2A1F] to-emerald-950 border-2 border-emerald-400 p-4 sm:p-5 shadow-[0_8px_28px_rgba(16,185,129,0.22)] space-y-3"
    >
      <button
        type="button"
        onClick={() => onAcknowledge(allAckKeys)}
        aria-label={isUr ? 'Banner band karein' : 'Dismiss payment notification'}
        className="absolute top-3 right-3 w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 text-emerald-100 inline-flex items-center justify-center cursor-pointer transition-colors"
      >
        <X className="w-4 h-4" />
      </button>

      <div className="flex items-start gap-3 pr-9">
        <div className="w-10 h-10 rounded-full bg-emerald-500/20 border border-emerald-400/60 flex items-center justify-center shrink-0">
          <CheckCircle2 className="w-6 h-6 text-emerald-300" />
        </div>
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-base sm:text-lg font-extrabold text-emerald-200 leading-tight">
              {isUr ? 'Payment Release Ho Gayi' : 'Payment Released'}
            </span>
            <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-400/50 text-xs font-extrabold text-emerald-100 tabular-nums">
              {latest.referenceCode}
            </span>
          </div>
          <p className="text-sm sm:text-base font-extrabold text-white tabular-nums">
            {isUr
              ? `Kaam Mukammal, cash mil gaya (${formatPKR(split.partnerPayout)}), advance release ho gaya.`
              : `Job Completed, cash collected (${formatPKR(split.partnerPayout)}), advance released.`}
          </p>
          <p className="text-xs text-emerald-200/90 tabular-nums">
            {isUr
              ? `Kul: ${formatPKR(split.grossAmount)} · Company 20% Advance: ${formatPKR(split.platformFee)}`
              : `Total: ${formatPKR(split.grossAmount)} · Company 20% Advance: ${formatPKR(split.platformFee)}`}
            {dateText ? ` · ${dateText}` : ''}
          </p>
          {jobs.length > 1 && (
            <p className="text-xs font-bold text-[#F4E4B0]">
              {isUr
                ? `+${jobs.length - 1} aur payment release hui hain.`
                : `+${jobs.length - 1} more released payment(s).`}
            </p>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2.5">
        <button
          type="button"
          onClick={() => onAcknowledge(allAckKeys)}
          className="min-h-[44px] flex-1 sm:flex-none px-6 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-[#06130E] text-sm font-extrabold cursor-pointer transition-colors"
        >
          {isUr ? 'OK' : 'OK'}
        </button>
        {onViewCompleted && (
          <button
            type="button"
            onClick={onViewCompleted}
            className="min-h-[44px] px-4 py-2.5 rounded-xl bg-[#0B0D13] border border-emerald-400/50 hover:border-emerald-300 text-emerald-200 text-xs sm:text-sm font-bold cursor-pointer transition-colors"
          >
            {isUr ? 'Mukammal Kaam Dekhein' : 'View Completed Jobs'}
          </button>
        )}
      </div>
    </div>
  );
};

interface PartnerNotificationsDrawerProps {
  isOpen: boolean;
  releasedJobs: ServiceJobRequest[];
  alerts?: WorkerAlertItem[];
  highlightedUnreadIds?: Set<string>;
  language: LanguageMode;
  onClose: () => void;
  onOpenCompleted?: () => void;
  onSelectAlert?: (item: WorkerAlertItem) => void;
}

function getAlertVisualMeta(kind: WorkerAlertItem['kind']) {
  if (kind === 'payment_released') {
    return {
      Icon: CheckCircle2,
      cardClass: 'bg-emerald-950/45 border-emerald-500/35',
      titleClass: 'text-emerald-300',
    };
  }
  if (kind === 'booking_confirmed') {
    return {
      Icon: CheckCircle2,
      cardClass: 'bg-emerald-950/45 border-emerald-500/35',
      titleClass: 'text-emerald-300',
    };
  }
  if (kind === 'customer_message') {
    return {
      Icon: MessageCircle,
      cardClass: 'bg-sky-950/45 border-sky-400/40',
      titleClass: 'text-sky-300',
    };
  }
  if (kind === 'offer_accepted') {
    return {
      Icon: Sparkles,
      cardClass: 'bg-amber-950/45 border-amber-400/40',
      titleClass: 'text-amber-300',
    };
  }
  return {
    Icon: Briefcase,
    cardClass: 'bg-[#131620] border-[#D4AF37]/35',
    titleClass: 'text-[#F4E4B0]',
  };
}

export const PartnerNotificationsPanel: React.FC<PartnerNotificationsDrawerProps> = ({
  isOpen,
  releasedJobs,
  alerts,
  highlightedUnreadIds,
  language,
  onClose,
  onOpenCompleted,
  onSelectAlert,
}) => {
  if (!isOpen) return null;
  const isUr = language === 'ur';

  const items: WorkerAlertItem[] =
    alerts && alerts.length > 0
      ? alerts
      : releasedJobs.map((job) => {
          const amt = job.agreedAmount || job.partnerRate || job.baseBidAmount || 0;
          const split = computeServiceCommissionSplit(amt);
          const completedAt =
            job.releasedAt ||
            job.completeOtpVerifiedAt ||
            job.afterWorkUploadedAt ||
            job.customerConfirmedAt ||
            job.updatedAt;
          return {
            id: `payment_released:${job.jobId}`,
            kind: 'payment_released' as const,
            jobId: job.jobId,
            referenceCode: job.referenceCode,
            title: isUr ? 'Payment Release Ho Gayi' : 'Payment Released',
            message: isUr
              ? `${job.referenceCode} — Kaam Mukammal, cash mil gaya (${formatPKR(split.partnerPayout)}), advance release (${formatPKR(split.platformFee)}).`
              : `${job.referenceCode} — Job Completed, cash collected (${formatPKR(split.partnerPayout)}), advance released (${formatPKR(split.platformFee)}).`,
            timestampIso: completedAt,
            timestampMs: completedAt ? Date.parse(completedAt) || 0 : 0,
            targetTab: 'completed' as const,
          };
        });

  return (
    <div
      className="rounded-2xl bg-[#0B0D13] border border-[#D4AF37]/40 p-4 space-y-3 shadow-xl"
      role="region"
      aria-label={isUr ? 'Alerts aur Notifications' : 'Alerts & Notifications'}
    >
      <div className="flex items-center justify-between gap-2 pb-2 border-b border-white/10">
        <div className="flex items-center gap-2">
          <Bell className="w-4 h-4 text-[#D4AF37]" />
          <h3 className="text-sm font-extrabold text-white">
            {isUr ? 'Alerts aur Notifications' : 'Alerts & Notifications'}
          </h3>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="p-1 rounded-lg text-slate-400 hover:text-white cursor-pointer"
          aria-label={isUr ? 'Band karein' : 'Close'}
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {items.length === 0 ? (
        <p className="text-xs text-slate-400 py-3 text-center">
          {isUr ? 'Abhi koi naya alert nahi hai.' : 'No alerts or notifications yet.'}
        </p>
      ) : (
        <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
          {items.map((item) => {
            const meta = getAlertVisualMeta(item.kind);
            const isNew = highlightedUnreadIds?.has(item.id) ?? false;
            const dateText = formatCompletedDateDisplay(item.timestampIso, language);
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  onSelectAlert?.(item);
                  onClose();
                }}
                className={`w-full text-left rounded-xl border p-3 space-y-1 transition-colors cursor-pointer hover:brightness-110 ${
                  meta.cardClass
                } ${isNew ? 'ring-2 ring-[#D4AF37]/70' : ''}`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className={`inline-flex items-center gap-1.5 text-xs font-extrabold ${meta.titleClass}`}>
                    <meta.Icon className="w-3.5 h-3.5 shrink-0" />
                    <span>{item.title}</span>
                    {isNew && (
                      <span className="px-1.5 py-0.5 rounded-full bg-[#D4AF37] text-[#06070A] text-[9px] font-extrabold uppercase leading-none">
                        {isUr ? 'Naya' : 'New'}
                      </span>
                    )}
                  </span>
                  {dateText && (
                    <span className="text-[11px] text-slate-400 tabular-nums shrink-0">
                      {dateText}
                    </span>
                  )}
                </div>
                <p className="text-xs font-semibold text-white leading-snug">
                  {item.message}
                </p>
              </button>
            );
          })}
        </div>
      )}

      {onOpenCompleted && releasedJobs.length > 0 && (
        <button
          type="button"
          onClick={() => {
            onOpenCompleted();
            onClose();
          }}
          className="w-full min-h-[38px] px-3 py-2 rounded-xl bg-[#131620] border border-[#D4AF37]/40 text-xs font-bold text-[#F4E4B0] hover:border-[#D4AF37] cursor-pointer"
        >
          {isUr ? 'Sab Mukammal Kaam Dekhein' : 'View All Completed Jobs'}
        </button>
      )}
    </div>
  );
};
