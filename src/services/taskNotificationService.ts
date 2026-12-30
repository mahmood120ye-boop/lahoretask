import { isOpenForBidsStatus, ServiceJobRequest } from '../types/jobs';
import {
  doesWorkerSkillMatchJob,
  getJobCategoryDisplayName,
  isPendingServiceJobExpired,
} from '../utils/handymanAutoDetect';
import { playNewWorkerSound } from '../utils/sound';
import { isScheduledDateBeforeTodayPK } from '../utils/i18n';

/**
 * Zero-cost start phase notification architecture for LahoreTask.
 *
 * PAID SMS / WHATSAPP API IS INTENTIONALLY DISABLED ($0 cost at launch).
 * Future paid WhatsApp Business API integration can plug directly into
 * `sendPaidWhatsAppNotificationIfEnabled()` once ready.
 */
export const WHATSAPP_BUSINESS_API_ENABLED = false;
export const WORKER_REMINDER_AFTER_MINUTES = 5;
export const FAR_AREA_ESCALATION_AFTER_MINUTES = 15;

export interface TaskNotificationDecision {
  shouldAlertNow: boolean;
  reason: 'near_match' | 'far_escalated_15m' | 'far_waiting' | 'skill_mismatch';
  isEscalatedFar: boolean;
}

/**
 * Determines whether a worker should receive a free in-app push/sound alert for a task:
 * 1) Skill match (any area in Lahore) -> Immediate alert.
 * 2) Different skill -> Never alert.
 */
export function evaluateTaskAlertForWorker(
  job: ServiceJobRequest,
  workerSpecialty: string | undefined,
  _workerArea: string | undefined,
  nowMs = Date.now()
): TaskNotificationDecision {
  if (
    isScheduledDateBeforeTodayPK(job.preferredDate, new Date(nowMs)) ||
    isPendingServiceJobExpired(job, nowMs)
  ) {
    return {
      shouldAlertNow: false,
      reason: 'skill_mismatch',
      isEscalatedFar: false,
    };
  }
  const skillMatches = doesWorkerSkillMatchJob(
    workerSpecialty,
    job.subCategoryId,
    job.categoryId
  );
  if (!skillMatches) {
    return {
      shouldAlertNow: false,
      reason: 'skill_mismatch',
      isEscalatedFar: false,
    };
  }

  return {
    shouldAlertNow: true,
    reason: 'near_match',
    isEscalatedFar: false,
  };
}

/**
 * Checks whether a 5-minute reminder should fire for an unviewed matching task.
 */
export function isTaskDueFor5MinReminder(
  job: ServiceJobRequest,
  alertedAtMs: number | undefined,
  seenJobIds: Set<string>,
  remindedJobIds: Set<string>,
  nowMs = Date.now()
): boolean {
  if (!alertedAtMs) return false;
  if (!isOpenForBidsStatus(job.status)) return false;
  if (
    isScheduledDateBeforeTodayPK(job.preferredDate, new Date(nowMs)) ||
    isPendingServiceJobExpired(job, nowMs)
  ) {
    return false;
  }
  if (seenJobIds.has(job.jobId) || remindedJobIds.has(job.jobId)) return false;
  return nowMs - alertedAtMs >= WORKER_REMINDER_AFTER_MINUTES * 60 * 1000;
}

/**
 * Fires a FREE browser push notification + chime sound for a matched worker.
 * Does NOT require any paid SMS or WhatsApp API.
 */
export async function triggerFreeWorkerAppAlert(input: {
  job: ServiceJobRequest;
  isReminder?: boolean;
  isUr?: boolean;
}): Promise<void> {
  const { job, isReminder = false, isUr = true } = input;
  const issueSnippet = (job.issueTitle || job.issueDescription || 'Home task').slice(0, 60);
  const title = isReminder
    ? isUr
      ? `Yaad-Dihani: Naya kaam intezar mein hai`
      : `Reminder: New task waiting for bid`
    : isUr
    ? `Naya kaam aaya hai`
    : `New Task Available`;
  const refPrefix = job.referenceCode ? `${job.referenceCode} · ` : '';
  const body = isUr
    ? `Naya kaam aaya hai (${refPrefix}${job.lahoreArea}), ${issueSnippet}`
    : `${refPrefix}${job.lahoreArea} — ${issueSnippet}`;

  // Play free local WebAudio chime (non-admin sound unlock safe)
  try {
    await playNewWorkerSound();
  } catch {
    // Browser autoplay policies may mute before first click
  }

  // Show free local Notification API alert if user granted permission
  if (
    typeof window !== 'undefined' &&
    'Notification' in window &&
    Notification.permission === 'granted'
  ) {
    try {
      const n = new Notification(title, {
        body,
        tag: `lt-task-${job.jobId}-${isReminder ? 'rem' : 'new'}`,
        icon: '/pwa-192x192.png',
      });
      n.onclick = () => {
        window.focus();
        window.location.hash = '#worker';
        n.close();
      };
    } catch {
      // Ignore notification errors inside restricted iframes
    }
  }
}

export async function triggerFreeWorkerPaymentReleasedAlert(input: {
  job: ServiceJobRequest;
  partnerCashRs: number;
  isUr?: boolean;
}): Promise<void> {
  const { job, partnerCashRs, isUr = true } = input;
  const title = isUr ? 'Payment Release Ho Gayi' : 'Payment Released';
  const body = isUr
    ? `${job.referenceCode} — Kaam Mukammal, cash mil gaya (Rs ${partnerCashRs.toLocaleString()}), advance release.`
    : `${job.referenceCode} — Job Completed, cash collected (Rs ${partnerCashRs.toLocaleString()}), advance released.`;

  try {
    await playNewWorkerSound();
  } catch {
    // ignore autoplay restriction
  }

  if (
    typeof window !== 'undefined' &&
    'Notification' in window &&
    Notification.permission === 'granted'
  ) {
    try {
      const n = new Notification(title, {
        body,
        tag: `lt-released-${job.jobId}`,
        icon: '/pwa-192x192.png',
      });
      n.onclick = () => {
        window.focus();
        window.location.hash = '#worker';
        n.close();
      };
    } catch {
      // ignore iframe restriction
    }
  }
}

export async function triggerFreeCustomerPaymentAlert(input: {
  jobId: string;
  title: string;
  body: string;
  tag?: string;
}): Promise<void> {
  if (
    typeof window !== 'undefined' &&
    'Notification' in window &&
    Notification.permission === 'granted'
  ) {
    try {
      const n = new Notification(input.title, {
        body: input.body,
        tag: input.tag || `lt-customer-pay-${input.jobId}`,
        icon: '/pwa-192x192.png',
      });
      n.onclick = () => {
        window.focus();
        window.location.hash = '#bookings';
        n.close();
      };
    } catch {
      // ignore iframe restriction
    }
  }
}

export async function triggerFreeWorkerJobCancelledAlert(input: {
  job: ServiceJobRequest;
  isUr?: boolean;
}): Promise<void> {
  const { job, isUr = true } = input;
  const title = isUr ? 'Booking Cancel Ho Gayi' : 'Booking Cancelled';
  const body = isUr
    ? `Booking ${job.referenceCode} cancel ho gayi kyun ke payment timer khatam ho gaya.`
    : `Booking ${job.referenceCode} was cancelled because the advance payment timer ended.`;

  if (
    typeof window !== 'undefined' &&
    'Notification' in window &&
    Notification.permission === 'granted'
  ) {
    try {
      const n = new Notification(title, {
        body,
        tag: `lt-cancelled-${job.jobId}`,
        icon: '/pwa-192x192.png',
      });
      n.onclick = () => {
        window.focus();
        window.location.hash = '#worker';
        n.close();
      };
    } catch {
      // ignore iframe restriction
    }
  }
}

/**
 * Requests browser Notification permission cleanly (free, optional).
 */
export async function requestFreeWorkerNotificationPermission(): Promise<NotificationPermission | 'unsupported'> {
  if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
  try {
    if (Notification.permission === 'default') {
      return await Notification.requestPermission();
    }
    return Notification.permission;
  } catch {
    return 'denied';
  }
}

/**
 * Builds the zero-cost Admin manual WhatsApp link (`wa.me`) to ping a worker about a new task.
 * PRIVACY RULE: Customer phone number and full house address are NEVER included!
 */
export function buildAdminWorkerWhatsappAlertUrl(input: {
  job: ServiceJobRequest;
  workerPhone?: string;
  isUr?: boolean;
}): string {
  const { job, workerPhone } = input;
  const appUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/#worker`
      : 'https://lahoretask.com/#worker';
  const categoryLabel = getJobCategoryDisplayName(job.subCategoryId, job.subCategoryTitle, true);
  const problemSummary = (job.issueDescription || job.issueTitle || 'Naya kaam')
    .replace(/\+?92[\s-]?3\d{2}[\s-]?\d{7}|03\d{2}[\s-]?\d{7}/g, '[hidden]')
    .slice(0, 140);

  const message = [
    `Salam! LahoreTask par naya kaam aaya hai.`,
    `Category: ${categoryLabel}`,
    `Area: ${job.lahoreArea}`,
    `Masla: ${problemSummary}`,
    job.preferredDate ? `Waqt: ${job.preferredDate} ${job.preferredTime || ''}`.trim() : '',
    `Apna rate dene ke liye app kholein:`,
    appUrl,
    `(Customer number sirf bid accept aur admin tasdeeq ke baad secure chat mein khulta hai.)`,
  ]
    .filter(Boolean)
    .join('\n');

  let digits = (workerPhone || '').replace(/\D/g, '');
  if (digits.startsWith('03') && digits.length === 11) {
    digits = `92${digits.slice(1)}`;
  } else if (digits.startsWith('3') && digits.length === 10) {
    digits = `92${digits}`;
  }

  const base = digits.length >= 11 ? `https://wa.me/${digits}` : 'https://wa.me/';
  return `${base}?text=${encodeURIComponent(message)}`;
}

/**
 * Future Extension Hook (NOT active during free launch phase).
 * When LahoreTask later enables paid WhatsApp Business API, implement the server call here.
 */
export async function sendPaidWhatsAppNotificationIfEnabled(_payload: {
  toPhoneE164: string;
  templateName: 'new_task_alert' | 'task_reminder_5m' | 'task_escalated_15m';
  variables: { area: string; problem: string; appLink: string };
}): Promise<{ sent: boolean; mode: 'disabled_free_launch' }> {
  if (!WHATSAPP_BUSINESS_API_ENABLED) {
    return { sent: false, mode: 'disabled_free_launch' };
  }
  return { sent: false, mode: 'disabled_free_launch' };
}
