// Smart Anti-Bypass Chat Filter for LahoreTask In-App Chat & Offer Model.
// Before payment verified, strictly blocks phone numbers, WhatsApp, off-app links,
// and phrases like 'call me', 'whatsapp', 'number bhejo'.

export const CHAT_ANTI_BYPASS_WARNING_EN =
  'Phone number sharing is not allowed before payment. Keep chat in app for safety.';
export const CHAT_ANTI_BYPASS_WARNING_UR =
  'Payment se pehle phone number share karna mana hai. Hifazat ke liye app ke andar baat karein.';

export interface ChatFilterResult {
  sanitizedText: string;
  wasRedacted: boolean;
  reasons: string[];
  warningMessage: string | null;
}

const NUMBER_WORDS =
  '(?:zero|sifar|one|ek|aik|two|do|three|teen|four|char|chaar|five|paanch|panch|six|chay|che|seven|saat|sat|eight|aath|ath|nine|nau|no|double|triple)';

// Matches 4+ consecutive number words separated by spaces/punctuation (e.g. "zero three zero zero" or "sifar teen do ek")
const PHONE_WORD_SEQUENCE_REGEX = new RegExp(
  `\\b${NUMBER_WORDS}(?:[\\s,./-]+${NUMBER_WORDS}){3,}\\b`,
  'gi'
);

// Matches Pakistani phone numbers like 03xx-xxxxxxx, +92 3xx xxxxxxx, 923xxxxxxxxx, or spaced digits
const PAK_PHONE_REGEX =
  /(?:\+?92[\s.-]?3\d{2}|0?3\d{2})[\s.-]?\d{3}[\s.-]?\d{4}/g;

// Matches spaced phone sequences like "0 3 0 0 1 2 3" or 7+ digits
const DIGIT_SEQUENCE_REGEX = /\b(?:\d[\s.-]*){7,}\b/g;

// Matches WhatsApp / messaging app bypass keywords and direct contact requests
const WHATSAPP_AND_DIRECT_CONTACT_REGEX =
  /\b(?:wh?[a@4]ts?\s*a?pp?|watsapp|wa\.me|wa\s+number|call\s+me|call\s+karo|rabta\s+karo|direct\s+call|number\s+bhejo|num\s+bhejo|apna\s+number|mera\s+number|phone\s+num|mobile\s+num|contact\s+num|signal|telegram|t\.me|imo\s+id|direct\s+rabta|bahar\s+rabta|phone\s+number|phon\s+number)\b/gi;

// Matches off-app payment apps & direct cash bypass keywords
const PAYMENT_BYPASS_REGEX =
  /\b(?:jazz\s*cash|easy\s*paisa|sada\s*pay|naya\s*pay|raast|iban|account\s+number|acc\s+no|bank\s+transfer|direct\s+payment|direct\s+cash|bahar\s+paise|bahar\s+payment|offline\s+pay|cash\s+de\s+dena)\b/gi;

// Matches URLs, domains, social handles, and email addresses
const LINKS_AND_EMAIL_REGEX =
  /(?:https?:\/\/\S+|www\.\S+|\b[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}\b|\b[a-zA-Z0-9-]+\.(?:com|pk|net|org|me|io|info|co)\b(?:\/\S*)?|@[a-zA-Z0-9_]{3,})/gi;

/**
 * Checks whether text contains direct contact attempts (phone numbers, WhatsApp keywords, links).
 * Used to block messages before payment is verified.
 */
export function checkDirectContactViolation(text: string): {
  isViolating: boolean;
  reasons: string[];
  warningBanner: string;
} {
  const input = text || '';
  const reasons: string[] = [];

  PAK_PHONE_REGEX.lastIndex = 0;
  if (PAK_PHONE_REGEX.test(input)) {
    reasons.push('Phone number detected');
  }

  DIGIT_SEQUENCE_REGEX.lastIndex = 0;
  if (DIGIT_SEQUENCE_REGEX.test(input)) {
    reasons.push('Digit sequence detected');
  }

  WHATSAPP_AND_DIRECT_CONTACT_REGEX.lastIndex = 0;
  if (WHATSAPP_AND_DIRECT_CONTACT_REGEX.test(input)) {
    reasons.push('Direct contact keyword detected');
  }

  LINKS_AND_EMAIL_REGEX.lastIndex = 0;
  if (LINKS_AND_EMAIL_REGEX.test(input)) {
    reasons.push('External link or email detected');
  }

  PHONE_WORD_SEQUENCE_REGEX.lastIndex = 0;
  if (PHONE_WORD_SEQUENCE_REGEX.test(input)) {
    reasons.push('Spelled phone pattern detected');
  }

  PAYMENT_BYPASS_REGEX.lastIndex = 0;
  if (PAYMENT_BYPASS_REGEX.test(input)) {
    reasons.push('Off-app payment keyword detected');
  }

  return {
    isViolating: reasons.length > 0,
    reasons,
    warningBanner: CHAT_ANTI_BYPASS_WARNING_EN,
  };
}

export function filterMaskedChatMessage(rawText: string): ChatFilterResult {
  const original = rawText || '';
  let text = original;
  const reasons: string[] = [];

  const applyRule = (regex: RegExp, replacement: string, reason: string) => {
    regex.lastIndex = 0;
    if (regex.test(text)) {
      reasons.push(reason);
      regex.lastIndex = 0;
      text = text.replace(regex, replacement);
    }
  };

  applyRule(PAK_PHONE_REGEX, '[Phone Hidden]', 'Phone number blocked');
  applyRule(LINKS_AND_EMAIL_REGEX, '[Link Hidden]', 'External link / email blocked');
  applyRule(WHATSAPP_AND_DIRECT_CONTACT_REGEX, '[Hidden]', 'Off-app contact blocked');
  applyRule(PAYMENT_BYPASS_REGEX, '[Escrow Only]', 'Off-app payment blocked');
  applyRule(PHONE_WORD_SEQUENCE_REGEX, '[Number Hidden]', 'Phone word pattern blocked');
  applyRule(DIGIT_SEQUENCE_REGEX, '[Digits Hidden]', 'Digit sequence blocked');

  const wasRedacted = reasons.length > 0;
  return {
    sanitizedText: text.trim(),
    wasRedacted,
    reasons,
    warningMessage: wasRedacted ? CHAT_ANTI_BYPASS_WARNING_EN : null,
  };
}

export const SERVICE_QUICK_CHAT_BUTTONS = [
  { id: 'scope', label: 'Kaam kya hai?', labelEn: 'What is the work?', labelUr: 'Kaam kya hai?' },
  { id: 'visit', label: 'Visit kab hogi?', labelEn: 'When will you visit?', labelUr: 'Visit kab hogi?' },
  { id: 'charges', label: 'Charges kitne hain?', labelEn: 'What are the charges?', labelUr: 'Charges kitne hain?' },
] as const;
