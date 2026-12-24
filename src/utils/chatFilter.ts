// Smart Anti-Bypass Chat Filter for LahoreTask Masked In-App Chat.
// Blocks/redacts phone numbers, 4+ digit sequences, 03xx numbers, WhatsApp,
// JazzCash/Easypaisa mentions, links, and phone-like number patterns.
// Carefully preserves normal Roman Urdu words like "do" (give/two) unless part of a number pattern.

export const CHAT_ANTI_BYPASS_WARNING_EN =
  'Off-app contact or direct payment is not allowed. Your money is safe only in LahoreTask Escrow.';
export const CHAT_ANTI_BYPASS_WARNING_UR =
  'App ke bahar rabta ya direct payment mana hai. Aap ka paisa sirf LahoreTask Escrow mein safe hai.';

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

// Matches any sequence of 4+ digits (including digits separated by spaces/dashes/dots like "0 3 0 0" or "12-34")
const FOUR_PLUS_DIGITS_REGEX = /\b(?:\d[\s.-]*){4,}\b/g;

// Matches WhatsApp / messaging app bypass keywords
const WHATSAPP_REGEX =
  /\b(?:wh?[a@4]ts?\s*a?pp?|watsapp|wa\.me|wa\s+number|call\s+me\s+on|my\s+number|mera\s+number|phone\s+num|mobile\s+num|contact\s+num|signal|telegram|t\.me|imo\s+id|direct\s+call|bahar\s+rabta)\b/gi;

// Matches off-app payment apps & direct cash bypass keywords
const PAYMENT_BYPASS_REGEX =
  /\b(?:jazz\s*cash|easy\s*paisa|sada\s*pay|naya\s*pay|raast|iban|account\s+number|acc\s+no|bank\s+transfer|direct\s+payment|direct\s+cash|bahar\s+paise|bahar\s+payment|offline\s+pay|cash\s+de\s+dena)\b/gi;

// Matches URLs, domains, social handles, and email addresses
const LINKS_AND_EMAIL_REGEX =
  /(?:https?:\/\/\S+|www\.\S+|\b[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}\b|\b[a-zA-Z0-9-]+\.(?:com|pk|net|org|me|io|info|co)\b(?:\/\S*)?|@[a-zA-Z0-9_]{3,})/gi;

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
  applyRule(WHATSAPP_REGEX, '[Hidden]', 'Off-app contact blocked');
  applyRule(PAYMENT_BYPASS_REGEX, '[Escrow Only]', 'Off-app payment blocked');
  applyRule(PHONE_WORD_SEQUENCE_REGEX, '[Number Hidden]', 'Phone word pattern blocked');
  applyRule(FOUR_PLUS_DIGITS_REGEX, '[Digits Hidden]', '4+ digit sequence blocked');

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
