import { LanguageMode } from '../types';

export const LANGUAGE_STORAGE_KEY = 'lahoretask_language';

export function getStoredLanguage(): LanguageMode {
  if (typeof window === 'undefined') return 'en';
  try {
    const saved = window.localStorage.getItem(LANGUAGE_STORAGE_KEY);
    return saved === 'ur' ? 'ur' : 'en';
  } catch {
    return 'en';
  }
}

export function saveStoredLanguage(lang: LanguageMode): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LANGUAGE_STORAGE_KEY, lang);
  } catch {
    // Ignore storage quota / private mode errors
  }
  try {
    document.documentElement.lang = lang === 'ur' ? 'ur-Latn' : 'en';
  } catch {
    // Ignore DOM errors
  }
}

export function getRequiredFieldError(lang: LanguageMode = getStoredLanguage()): string {
  return lang === 'ur' ? 'Ye likhna zaroori hai' : 'This field is required';
}

export type EscrowAdvanceDisplayState = 'pending' | 'submitted' | 'confirmed';

export interface EscrowBreakdownLabels {
  totalRate: string;
  advanceTitle: string;
  advanceSub: string;
  afterWorkTitle: string;
  afterWorkSub: string;
}

export function getEscrowBreakdownLabels(
  lang: LanguageMode,
  advanceState: EscrowAdvanceDisplayState = 'pending',
  audience: 'customer' | 'partner' = 'customer',
  isPaymentReleased = false
): EscrowBreakdownLabels {
  if (lang === 'ur') {
    if (audience === 'partner') {
      const afterWorkTitle = isPaymentReleased
        ? 'Cash Mil Gaya / Payment Clear (80%):'
        : 'Cash Customer Se Lena Hai (80%):';
      const afterWorkSub = isPaymentReleased
        ? '(payment clear ho gayi)'
        : '(kaam mukammal hone par customer se naqad)';
      if (advanceState === 'submitted') {
        return {
          totalRate: 'Kul Rate:',
          advanceTitle: 'Company 20% Advance:',
          advanceSub: '(TID bheja gaya hai, admin tasdeeq baqi hai)',
          afterWorkTitle,
          afterWorkSub,
        };
      }
      if (advanceState === 'confirmed') {
        return {
          totalRate: 'Kul Rate:',
          advanceTitle: 'Company 20% Advance Ada ✓',
          advanceSub: '(company ke paas confirm ho gaya)',
          afterWorkTitle,
          afterWorkSub,
        };
      }
      return {
        totalRate: 'Kul Rate:',
        advanceTitle: 'Company 20% Advance:',
        advanceSub: '(admin tasdeeq baqi hai)',
        afterWorkTitle,
        afterWorkSub,
      };
    }
    if (advanceState === 'submitted') {
      return {
        totalRate: 'Kul Rate:',
        advanceTitle: 'Company Ko Advance Jama (20%):',
        advanceSub: '(admin tasdeeq ka intezar hai)',
        afterWorkTitle: 'Partner Ko Cash Dein (80%):',
        afterWorkSub: '(kaam mukammal hone par naqad)',
      };
    }
    if (advanceState === 'confirmed') {
      return {
        totalRate: 'Kul Rate:',
        advanceTitle: 'Company Ko Advance Ada (20%) ✓',
        advanceSub: '(confirm ho gaya)',
        afterWorkTitle: 'Partner Ko Cash Dein (80%):',
        afterWorkSub: '(kaam mukammal hone par naqad)',
      };
    }
    return {
      totalRate: 'Kul Rate:',
      advanceTitle: 'Company Ko Advance (20%):',
      advanceSub: '(booking pakki karne ke liye)',
      afterWorkTitle: 'Partner Ko Cash Dein (80%):',
      afterWorkSub: '(kaam mukammal hone par naqad)',
    };
  }
  if (audience === 'partner') {
    const afterWorkTitle = isPaymentReleased
      ? 'Cash Received / Payment Cleared (80%):'
      : 'Collect Cash from Customer (80%):';
    const afterWorkSub = isPaymentReleased
      ? '(payment cleared)'
      : '(cash from customer after work finishes)';
    if (advanceState === 'submitted') {
      return {
        totalRate: 'Total Rate:',
        advanceTitle: 'Advance Paid to Company (20%):',
        advanceSub: '(TID submitted, Admin verification pending)',
        afterWorkTitle,
        afterWorkSub,
      };
    }
    if (advanceState === 'confirmed') {
      return {
        totalRate: 'Total Rate:',
        advanceTitle: 'Advance Paid to Company (20%) ✓',
        advanceSub: '(company 20% confirmed)',
        afterWorkTitle,
        afterWorkSub,
      };
    }
    return {
      totalRate: 'Total Rate:',
      advanceTitle: 'Advance Paid to Company (20%):',
      advanceSub: '(company 20% — Admin verification pending)',
      afterWorkTitle,
      afterWorkSub,
    };
  }
  if (advanceState === 'submitted') {
    return {
      totalRate: 'Total Rate:',
      advanceTitle: 'Advance Submitted to Company (20%):',
      advanceSub: '(awaiting Admin verification)',
      afterWorkTitle: 'Pay Cash to Partner (80%):',
      afterWorkSub: '(cash after work finishes)',
    };
  }
  if (advanceState === 'confirmed') {
    return {
      totalRate: 'Total Rate:',
      advanceTitle: 'Advance Paid to Company (20%) ✓',
      advanceSub: '(confirmed)',
      afterWorkTitle: 'Pay Cash to Partner (80%):',
      afterWorkSub: '(cash after work finishes)',
    };
  }
  return {
    totalRate: 'Total Rate:',
    advanceTitle: 'Advance Paid to Company (20%):',
    advanceSub: '(pay now to confirm your booking)',
    afterWorkTitle: 'Pay Cash to Partner (80%):',
    afterWorkSub: '(cash after work finishes)',
  };
}

export function getAdvancePayButtonLabel(
  lang: LanguageMode,
  formattedAmount?: string
): string {
  if (lang === 'ur') {
    return formattedAmount
      ? `Advance Bhej Dein: ${formattedAmount}`
      : 'Advance Bhej Dein';
  }
  return formattedAmount ? `Send Advance: ${formattedAmount}` : 'Send Advance';
}

export function getPaymentVerificationReassurance(
  lang: LanguageMode,
  referenceCode: string
): string {
  return lang === 'ur'
    ? `Aap ki payment details mil gayi hain. Aam tor par 15-30 minute mein tasdeeq ho jati hai. Booking ID: ${referenceCode}`
    : `Your payment details have been received. It is usually verified within 15-30 minutes. Booking ID: ${referenceCode}`;
}

export function getPaymentSupportWhatsAppMessage(
  lang: LanguageMode,
  referenceCode: string,
  txnId?: string
): string {
  const cleanTxn = (txnId || '').trim() || 'N/A';
  return lang === 'ur'
    ? `Assalam o Alaikum, meri booking ${referenceCode} ki payment confirm nahi hui, TXN ID ${cleanTxn} hai.`
    : `Assalam o Alaikum, my payment for booking ${referenceCode} has not been confirmed yet, TXN ID is ${cleanTxn}.`;
}

export function getPaymentReminderWhatsAppMessage(
  lang: LanguageMode,
  referenceCode: string,
  txnId?: string
): string {
  const cleanTxn = (txnId || '').trim() || 'N/A';
  return lang === 'ur'
    ? `Assalam o Alaikum, yaad-dihani: meri booking ${referenceCode} ki payment abhi tak confirm nahi hui, TXN ID ${cleanTxn} hai. Barah-e-karam check kar dein.`
    : `Assalam o Alaikum, reminder: my payment for booking ${referenceCode} is still pending verification, TXN ID is ${cleanTxn}. Please check and confirm.`;
}

export function getPartnerAwaitingVerificationLabel(lang: LanguageMode): string {
  return lang === 'ur'
    ? 'Customer ne Transaction ID (TID) bhej diya hai, admin tasdeeq ka intezar hai.'
    : 'Customer has submitted the Transaction ID (TID). Waiting for Admin verification.';
}

export const LAST_REMINDER_STORAGE_KEY = 'lastReminderAt';
export const ADMIN_REMINDER_COOLDOWN_MS = 30 * 60 * 1000;

export function getLastReminderTimestamp(jobKey: string): number {
  if (typeof window === 'undefined' || !jobKey) return 0;
  try {
    const raw = window.localStorage.getItem(LAST_REMINDER_STORAGE_KEY);
    if (!raw) return 0;
    const parsed = JSON.parse(raw) as unknown;
    if (typeof parsed === 'number' && Number.isFinite(parsed)) {
      return parsed;
    }
    if (parsed && typeof parsed === 'object') {
      const val = (parsed as Record<string, unknown>)[jobKey];
      return typeof val === 'number' && Number.isFinite(val) ? val : 0;
    }
    return 0;
  } catch {
    return 0;
  }
}

export function recordReminderTimestamp(jobKey: string, nowMs: number = Date.now()): void {
  if (typeof window === 'undefined' || !jobKey) return;
  try {
    let map: Record<string, number> = {};
    const raw = window.localStorage.getItem(LAST_REMINDER_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as unknown;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        map = { ...(parsed as Record<string, number>) };
      }
    }
    map[jobKey] = nowMs;
    window.localStorage.setItem(LAST_REMINDER_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors
  }
}

const WEEKDAY_EN_TO_UR: Record<string, string> = {
  monday: 'Peer',
  tuesday: 'Mangal',
  wednesday: 'Budh',
  thursday: 'Jumerat',
  friday: 'Jummah',
  saturday: 'Hafta',
  sunday: 'Itwar',
  mon: 'Peer',
  tue: 'Mangal',
  wed: 'Budh',
  thu: 'Jumerat',
  fri: 'Jummah',
  sat: 'Hafta',
  sun: 'Itwar',
};

const WEEKDAY_UR_TO_EN: Record<string, string> = {
  peer: 'Monday',
  mangal: 'Tuesday',
  budh: 'Wednesday',
  jumerat: 'Thursday',
  jummah: 'Friday',
  hafta: 'Saturday',
  itwar: 'Sunday',
};

export const PK_TIME_ZONE = 'Asia/Karachi';

export function getKarachiYmd(date: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: PK_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const year = parts.find((p) => p.type === 'year')?.value || '0000';
  const month = parts.find((p) => p.type === 'month')?.value || '01';
  const day = parts.find((p) => p.type === 'day')?.value || '01';
  return `${year}-${month}-${day}`;
}

export function getKarachiTimeParts(date: Date = new Date()): {
  ymd: string;
  hours: number;
  minutes: number;
} {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: PK_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date);
  const year = parts.find((p) => p.type === 'year')?.value || '0000';
  const month = parts.find((p) => p.type === 'month')?.value || '01';
  const day = parts.find((p) => p.type === 'day')?.value || '01';
  const rawHour = Number(parts.find((p) => p.type === 'hour')?.value || '0');
  const hours = rawHour === 24 ? 0 : rawHour;
  const minutes = Number(parts.find((p) => p.type === 'minute')?.value || '0');
  return { ymd: `${year}-${month}-${day}`, hours, minutes };
}

export function formatPkDateTime(
  iso: string | undefined | null,
  options?: Intl.DateTimeFormatOptions
): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString('en-PK', {
    timeZone: PK_TIME_ZONE,
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    ...(options || {}),
  });
}

function getKarachiRelativeYmds(now: Date = new Date()): {
  today: string;
  yesterday: string;
} {
  const today = getKarachiYmd(now);
  const [y, m, d] = today.split('-').map(Number);
  const yesterdayDate = new Date(Date.UTC(y, m - 1, d, 12, 0, 0) - 24 * 60 * 60 * 1000);
  const yesterday = yesterdayDate.toISOString().slice(0, 10);
  return { today, yesterday };
}

function formatYmdDateText(ymd: string): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const safeDate = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  return safeDate.toLocaleDateString('en-PK', {
    timeZone: PK_TIME_ZONE,
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

function parseRawDateToKarachiYmd(raw: string): string | null {
  const trimmed = raw.trim();
  const pureYmd = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (pureYmd) {
    return `${pureYmd[1]}-${pureYmd[2]}-${pureYmd[3]}`;
  }
  const isoMatch = trimmed.match(/^\d{4}-\d{2}-\d{2}T/);
  if (isoMatch) {
    const parsed = new Date(trimmed);
    if (!Number.isNaN(parsed.getTime())) {
      return getKarachiYmd(parsed);
    }
  }
  const embeddedYmd = trimmed.match(/\b(\d{4})-(\d{2})-(\d{2})\b/);
  if (embeddedYmd) {
    return `${embeddedYmd[1]}-${embeddedYmd[2]}-${embeddedYmd[3]}`;
  }
  const parsed = new Date(trimmed);
  if (!Number.isNaN(parsed.getTime()) && /\d{4}/.test(trimmed)) {
    return getKarachiYmd(parsed);
  }
  return null;
}

export function isScheduledDateBeforeTodayPK(
  rawDate: string | undefined | null,
  now: Date = new Date()
): boolean {
  if (!rawDate) return false;
  const trimmed = rawDate.trim();
  if (!trimmed) return false;
  const targetYmd = parseRawDateToKarachiYmd(trimmed);
  if (targetYmd) {
    const { today } = getKarachiRelativeYmds(now);
    return targetYmd < today;
  }
  if (/\b(yesterday|guzishta\s+kal)\b/i.test(trimmed)) {
    return true;
  }
  return false;
}

export function formatPreferredDateDisplay(
  rawDate: string | undefined | null,
  lang: LanguageMode
): string {
  if (!rawDate) return '';
  const trimmed = rawDate.trim();
  const targetYmd = parseRawDateToKarachiYmd(trimmed);
  if (targetYmd) {
    const { today, yesterday } = getKarachiRelativeYmds();
    if (targetYmd === today) {
      return lang === 'ur' ? 'Aaj' : 'Today';
    }
    if (targetYmd === yesterday) {
      return lang === 'ur' ? 'Kal' : 'Yesterday';
    }
    return formatYmdDateText(targetYmd);
  }
  let out = trimmed;
  if (lang === 'ur') {
    out = out
      .replace(/\bToday\b/gi, 'Aaj')
      .replace(/\bTomorrow\b/gi, 'Kal')
      .replace(/\bYesterday\b/gi, 'Kal')
      .replace(
        /\b(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday|Mon|Tue|Wed|Thu|Fri|Sat|Sun)\b/gi,
        (m) => WEEKDAY_EN_TO_UR[m.toLowerCase()] || m
      );
  } else {
    out = out
      .replace(/\bGuzishta Kal\b/gi, 'Yesterday')
      .replace(/\bAaj\b/gi, 'Today')
      .replace(/\bKal\b/gi, 'Tomorrow')
      .replace(
        /\b(Peer|Mangal|Budh|Jumerat|Jummah|Hafta|Itwar)\b/gi,
        (m) => WEEKDAY_UR_TO_EN[m.toLowerCase()] || m
      );
  }
  return out;
}

const TIME_SLOT_MAPPINGS: Array<{ en: string; ur: string; match: RegExp }> = [
  {
    en: 'Within 2 Hours (Urgent)',
    ur: '2 Ghantay Ke Andar (Fori)',
    match: /(within\s*2\s*hours|2\s*ghant[ae]y?\s*(mein|ke\s*andar)|urgent|jaldi|fori)/i,
  },
  {
    en: '08:00 AM - 10:00 AM',
    ur: 'Subah 08:00 - 10:00',
    match: /(0?8:00\s*am\s*[-–]\s*10:00\s*am|subah\s*0?8:00\s*[-–]\s*10:00)/i,
  },
  {
    en: '10:00 AM - 12:00 PM',
    ur: 'Subah 10:00 - 12:00',
    match: /(10:00\s*am\s*[-–]\s*12:00\s*pm|subah\s*10:00\s*[-–]\s*12:00)/i,
  },
  {
    en: '12:00 PM - 02:00 PM',
    ur: 'Dopehar 12:00 - 02:00',
    match: /(12:00\s*pm\s*[-–]\s*0?2:00\s*pm|dopehar\s*12:00\s*[-–]\s*0?2:00)/i,
  },
  {
    en: '02:00 PM - 04:00 PM',
    ur: 'Dopehar 02:00 - 04:00',
    match: /(0?2:00\s*pm\s*[-–]\s*0?4:00\s*pm|dopehar\s*0?2:00\s*[-–]\s*0?4:00)/i,
  },
  {
    en: '04:00 PM - 06:00 PM',
    ur: 'Shaam 04:00 - 06:00',
    match: /(0?4:00\s*pm\s*[-–]\s*0?6:00\s*pm|shaam\s*0?4:00\s*[-–]\s*0?6:00)/i,
  },
  {
    en: '06:00 PM - 08:00 PM',
    ur: 'Shaam 06:00 - 08:00',
    match: /(0?6:00\s*pm\s*[-–]\s*0?8:00\s*pm|shaam\s*0?6:00\s*[-–]\s*0?8:00)/i,
  },
  {
    en: '08:00 PM - 10:00 PM',
    ur: 'Raat 08:00 - 10:00',
    match: /(0?8:00\s*pm\s*[-–]\s*10:00\s*pm|raat\s*0?8:00\s*[-–]\s*10:00)/i,
  },
];

export function formatPreferredTimeDisplay(
  rawTime: string | undefined | null,
  lang: LanguageMode
): string {
  if (!rawTime) return '';
  const trimmed = rawTime.trim();
  const matched = TIME_SLOT_MAPPINGS.find((entry) => entry.match.test(trimmed));
  if (matched) return lang === 'ur' ? matched.ur : matched.en;
  return trimmed;
}

export interface JobStatusDisplayInput {
  status?: string;
  isExpired?: boolean;
  isEscrowActive?: boolean;
  isOfferAcceptedAwaitingPayment?: boolean;
  isAwaitingVerification?: boolean;
  hasPartnerRateOffer?: boolean;
}

export function formatJobDisplayStatusLabel(
  input: JobStatusDisplayInput,
  lang: LanguageMode
): string {
  const isUr = lang === 'ur';
  if (input.isExpired) {
    return isUr ? 'Waqt Guzar Gaya' : 'Expired / Time Passed';
  }
  if (input.isAwaitingVerification) {
    return isUr ? 'Payment Tasdeeq Baqi Hai' : 'Payment Verification Pending';
  }
  if (input.isOfferAcceptedAwaitingPayment) {
    return isUr ? 'Advance Payment Baqi Hai' : 'Payment Pending (Advance Due)';
  }
  if (input.status === 'Rate Sent' || input.hasPartnerRateOffer) {
    return isUr ? 'Rate Bheja Gaya' : 'Rate Sent';
  }
  if (input.status === 'open_for_bids' || input.status === 'Pending') {
    return isUr ? 'Intezar Mein' : 'Pending';
  }
  if (
    input.status === 'escrow_confirmed' ||
    (input.status === 'Confirmed' && input.isEscrowActive)
  ) {
    return isUr ? 'Confirm Ho Gayi' : 'Confirmed';
  }
  if (input.status === 'in_progress') {
    return isUr ? 'Kaam Jaari Hai' : 'In Progress';
  }
  if (input.status === 'completed_awaiting_release') {
    return isUr ? 'Mukammal · Release Intezar' : 'Completed · Awaiting Release';
  }
  if (input.status === 'released' || (input.status || '').toLowerCase() === 'completed') {
    return isUr ? 'Mukammal' : 'Completed';
  }
  if (input.status === 'disputed') {
    return isUr ? 'Review Mein Hai' : 'Under Review';
  }
  if (input.status === 'cancelled') {
    return isUr ? 'Mansookh' : 'Cancelled';
  }
  return input.status ? input.status.replace(/_/g, ' ') : isUr ? 'Intezar Mein' : 'Pending';
}

export function formatCompletedDateDisplay(
  iso: string | undefined | null,
  lang: LanguageMode
): string {
  if (!iso) return '';
  const trimmed = iso.trim();
  const pureYmd = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (pureYmd) {
    const targetYmd = `${pureYmd[1]}-${pureYmd[2]}-${pureYmd[3]}`;
    const { today, yesterday } = getKarachiRelativeYmds();
    if (targetYmd === today) return lang === 'ur' ? 'Aaj' : 'Today';
    if (targetYmd === yesterday) return lang === 'ur' ? 'Kal' : 'Yesterday';
    return formatYmdDateText(targetYmd);
  }
  const date = new Date(trimmed);
  if (Number.isNaN(date.getTime())) return '';
  const { today, yesterday } = getKarachiRelativeYmds();
  const targetYmd = getKarachiYmd(date);
  const timeText = date.toLocaleTimeString('en-PK', {
    timeZone: PK_TIME_ZONE,
    hour: 'numeric',
    minute: '2-digit',
  });
  if (targetYmd === today) {
    return lang === 'ur' ? `Aaj, ${timeText}` : `Today, ${timeText}`;
  }
  if (targetYmd === yesterday) {
    return lang === 'ur' ? `Kal, ${timeText}` : `Yesterday, ${timeText}`;
  }
  const dateText = date.toLocaleDateString('en-PK', {
    timeZone: PK_TIME_ZONE,
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
  return `${dateText}, ${timeText}`;
}

