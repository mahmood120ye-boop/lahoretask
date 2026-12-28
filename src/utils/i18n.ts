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

export interface EscrowBreakdownLabels {
  totalRate: string;
  advanceTitle: string;
  advanceSub: string;
  afterWorkTitle: string;
  afterWorkSub: string;
}

export function getEscrowBreakdownLabels(lang: LanguageMode): EscrowBreakdownLabels {
  if (lang === 'ur') {
    return {
      totalRate: 'Kul Rate:',
      advanceTitle: 'Abhi advance dein:',
      advanceSub: '(20%, booking pakki karne ke liye)',
      afterWorkTitle: 'Kaam ke baad dein:',
      afterWorkSub: '(80%, partner ko kaam khatam honay par)',
    };
  }
  return {
    totalRate: 'Total Rate:',
    advanceTitle: 'Pay Advance Now:',
    advanceSub: '(20%, to confirm your booking)',
    afterWorkTitle: 'Pay After Work:',
    afterWorkSub: '(80%, to partner when work finishes)',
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

