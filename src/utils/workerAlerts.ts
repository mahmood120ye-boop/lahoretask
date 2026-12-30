import { formatAreaOptionLabel, formatPKR } from '../data/services';
import { LanguageMode } from '../types';
import { ServiceJobRequest } from '../types/jobs';
import { computeServiceCommissionSplit } from './commission';
import { computeHandymanEscrowAdvance } from './handymanAutoDetect';
import { parseTimeMs } from './bookingSorting';

export type WorkerAlertKind =
  | 'new_job'
  | 'offer_accepted'
  | 'booking_confirmed'
  | 'customer_message'
  | 'payment_released';

export interface WorkerAlertItem {
  id: string;
  kind: WorkerAlertKind;
  jobId: string;
  referenceCode: string;
  title: string;
  message: string;
  timestampIso?: string;
  timestampMs: number;
  targetTab: 'new_tasks' | 'my_bids' | 'my_jobs' | 'completed';
  openChat?: boolean;
}

export interface ChatUnreadMeta {
  unreadCount: number;
  totalMessagesCount: number;
  latestActivityAtMs?: number;
}

const ALERT_READ_STORAGE_PREFIX = 'lahoretask_worker_alerts_read_v1_';

export function readWorkerAlertReadIds(partnerUid: string): string[] {
  if (typeof window === 'undefined' || !partnerUid) return [];
  try {
    const raw = window.localStorage.getItem(`${ALERT_READ_STORAGE_PREFIX}${partnerUid}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((v): v is string => typeof v === 'string')
      : [];
  } catch {
    return [];
  }
}

export function saveWorkerAlertReadIds(partnerUid: string, ids: string[]): void {
  if (typeof window === 'undefined' || !partnerUid) return;
  try {
    const unique = Array.from(new Set(ids)).slice(-300);
    window.localStorage.setItem(
      `${ALERT_READ_STORAGE_PREFIX}${partnerUid}`,
      JSON.stringify(unique)
    );
  } catch {
    // ignore storage errors
  }
}

export function buildWorkerAlerts(params: {
  openJobs: ServiceJobRequest[];
  pendingVerificationJobs: ServiceJobRequest[];
  activeConfirmedJobs: ServiceJobRequest[];
  releasedJobs: ServiceJobRequest[];
  rateSentJobs?: ServiceJobRequest[];
  chatUnreadByJob: Record<string, ChatUnreadMeta>;
  language: LanguageMode;
}): WorkerAlertItem[] {
  const {
    openJobs,
    pendingVerificationJobs,
    activeConfirmedJobs,
    releasedJobs,
    rateSentJobs = [],
    chatUnreadByJob,
    language,
  } = params;
  const isUr = language === 'ur';
  const items: WorkerAlertItem[] = [];

  // 1. Customer unread chat messages
  const allKnownJobs = [
    ...activeConfirmedJobs,
    ...pendingVerificationJobs,
    ...rateSentJobs,
    ...openJobs,
    ...releasedJobs,
  ];
  const jobMap = new Map<string, ServiceJobRequest>();
  allKnownJobs.forEach((j) => {
    if (!jobMap.has(j.jobId)) jobMap.set(j.jobId, j);
  });

  const activeIds = new Set(activeConfirmedJobs.map((j) => j.jobId));
  const pendingVerifyIds = new Set(pendingVerificationJobs.map((j) => j.jobId));
  const releasedIds = new Set(releasedJobs.map((j) => j.jobId));
  const rateSentIds = new Set(rateSentJobs.map((j) => j.jobId));

  Object.entries(chatUnreadByJob).forEach(([jobId, summary]) => {
    if (!summary || summary.unreadCount <= 0) return;
    const job = jobMap.get(jobId);
    const ref = job?.referenceCode || jobId;
    const ts =
      summary.latestActivityAtMs ||
      parseTimeMs(job?.updatedAt || job?.createdAt) ||
      Date.now();
    const targetTab: WorkerAlertItem['targetTab'] =
      activeIds.has(jobId) || pendingVerifyIds.has(jobId)
        ? 'my_jobs'
        : releasedIds.has(jobId)
        ? 'completed'
        : rateSentIds.has(jobId)
        ? 'my_bids'
        : 'new_tasks';

    items.push({
      id: `customer_message:${jobId}:${summary.totalMessagesCount || summary.unreadCount}`,
      kind: 'customer_message',
      jobId,
      referenceCode: ref,
      title: isUr ? 'Customer Ka Paigham' : 'Customer Message',
      message: isUr
        ? `${ref} par customer ne ${summary.unreadCount} naya paigham bheja hai.`
        : `${ref} — ${summary.unreadCount} new message${summary.unreadCount === 1 ? '' : 's'} from customer.`,
      timestampIso: new Date(ts).toISOString(),
      timestampMs: ts,
      targetTab,
      openChat: true,
    });
  });

  // 2. Payment Released / Job Completed notifications
  releasedJobs.forEach((job) => {
    const ref = job.referenceCode || job.jobId;
    const amt = job.agreedAmount || job.partnerRate || job.baseBidAmount || 0;
    const split = computeServiceCommissionSplit(amt);
    const tsIso =
      job.releasedAt ||
      job.customerConfirmedAt ||
      job.completeOtpVerifiedAt ||
      job.updatedAt ||
      job.createdAt;
    const ts = parseTimeMs(tsIso);
    items.push({
      id: `payment_released:${job.jobId}`,
      kind: 'payment_released',
      jobId: job.jobId,
      referenceCode: ref,
      title: isUr ? 'Payment Release Ho Gayi' : 'Payment Released',
      message: isUr
        ? `${ref} — Kaam Mukammal, cash mil gaya (${formatPKR(split.partnerPayout)}), 20% advance release (${formatPKR(split.platformFee)}).`
        : `${ref} — Job Completed, cash collected (${formatPKR(split.partnerPayout)}), advance released (${formatPKR(split.platformFee)}).`,
      timestampIso: tsIso,
      timestampMs: ts,
      targetTab: 'completed',
    });
  });

  // 3. Booking Confirmed notifications
  activeConfirmedJobs.forEach((job) => {
    const ref = job.referenceCode || job.jobId;
    const amt = job.agreedAmount || job.partnerRate || job.baseBidAmount || 0;
    const adv = computeHandymanEscrowAdvance(amt);
    const tsIso = job.escrowPaidAt || job.updatedAt || job.createdAt;
    const ts = parseTimeMs(tsIso);
    items.push({
      id: `booking_confirmed:${job.jobId}`,
      kind: 'booking_confirmed',
      jobId: job.jobId,
      referenceCode: ref,
      title: isUr ? 'Booking Confirm Ho Gayi' : 'Booking Confirmed',
      message:
        amt > 0
          ? isUr
            ? `${ref} confirm ho gayi! ${formatPKR(adv.remaining80AfterWork)} cash kaam ke baad.`
            : `${ref} confirmed! ${formatPKR(adv.remaining80AfterWork)} cash to collect after work.`
          : isUr
          ? `${ref} confirm ho gayi!`
          : `${ref} confirmed!`,
      timestampIso: tsIso,
      timestampMs: ts,
      targetTab: 'my_jobs',
    });
  });

  // 4. Offer Accepted (awaiting customer advance verification)
  pendingVerificationJobs.forEach((job) => {
    const ref = job.referenceCode || job.jobId;
    const tsIso = job.updatedAt || job.createdAt;
    const ts = parseTimeMs(tsIso);
    items.push({
      id: `offer_accepted:${job.jobId}`,
      kind: 'offer_accepted',
      jobId: job.jobId,
      referenceCode: ref,
      title: isUr ? 'Offer Qabool Ho Gayi' : 'Offer Accepted',
      message: isUr
        ? `${ref} par customer ne aap ki offer qabool kar li. Advance tasdeeq ka intezar hai.`
        : `${ref} — Customer accepted your offer. Awaiting advance verification.`,
      timestampIso: tsIso,
      timestampMs: ts,
      targetTab: 'my_jobs',
    });
  });

  // 5. New Jobs in Category
  openJobs.forEach((job) => {
    const ref = job.referenceCode || job.jobId;
    const areaLabel = formatAreaOptionLabel(job.lahoreArea, language);
    const snippet = (job.issueTitle || job.issueDescription || 'New task').slice(0, 56);
    const tsIso = job.updatedAt || job.createdAt;
    const ts = parseTimeMs(tsIso);
    items.push({
      id: `new_job:${job.jobId}`,
      kind: 'new_job',
      jobId: job.jobId,
      referenceCode: ref,
      title: isUr ? 'Naya Kaam' : 'New Job',
      message: isUr
        ? `${ref} · ${areaLabel} — ${snippet}`
        : `${ref} · ${areaLabel} — ${snippet}`,
      timestampIso: tsIso,
      timestampMs: ts,
      targetTab: 'new_tasks',
    });
  });

  const priorityOrder: Record<WorkerAlertKind, number> = {
    customer_message: 0,
    booking_confirmed: 1,
    offer_accepted: 2,
    payment_released: 3,
    new_job: 4,
  };

  return items.sort((a, b) => {
    if (b.timestampMs !== a.timestampMs) return b.timestampMs - a.timestampMs;
    return priorityOrder[a.kind] - priorityOrder[b.kind];
  });
}
