import type { User } from 'firebase/auth';

const ACTIVE_ROLE_STORAGE_KEY = 'lahoretask_active_role_v1';
const VERIFIED_PARTNER_UID_KEY = 'lahoretask_verified_partner_uid_v1';
export const TEST_AUTH_EMAIL_DOMAIN = '@lahoretask.test';

export type ActiveSessionRole = 'customer' | 'partner';

export function getStoredActiveRole(): ActiveSessionRole | null {
  if (typeof window === 'undefined') return null;
  try {
    const val = window.localStorage.getItem(ACTIVE_ROLE_STORAGE_KEY);
    return val === 'customer' || val === 'partner' ? val : null;
  } catch {
    return null;
  }
}

export function setStoredActiveRole(role: ActiveSessionRole): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(ACTIVE_ROLE_STORAGE_KEY, role);
  } catch {
    // Ignore storage quota restrictions
  }
}

export function clearStoredActiveRole(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(ACTIVE_ROLE_STORAGE_KEY);
  } catch {
    // Ignore storage restrictions
  }
}

export function getCachedVerifiedPartnerUid(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const val = window.localStorage.getItem(VERIFIED_PARTNER_UID_KEY);
    return val && val.trim().length > 0 ? val.trim() : null;
  } catch {
    return null;
  }
}

export function setCachedVerifiedPartnerUid(uid: string | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (uid && uid.trim().length > 0) {
      window.localStorage.setItem(VERIFIED_PARTNER_UID_KEY, uid.trim());
    } else {
      window.localStorage.removeItem(VERIFIED_PARTNER_UID_KEY);
    }
  } catch {
    // Ignore storage restrictions
  }
}

export function isCachedVerifiedPartnerUid(uid: string | null | undefined): boolean {
  if (!uid || !uid.trim()) return false;
  return getCachedVerifiedPartnerUid() === uid.trim();
}

/**
 * Normalizes Pakistani phone numbers to 03XXXXXXXXX 11-digit local format when valid.
 */
export function normalizePkPhoneTo03(raw: string | undefined | null): string {
  if (!raw) return '';
  const digits = raw.trim().replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('0092') && digits.length === 14) {
    const local = `0${digits.slice(4)}`;
    return /^03\d{9}$/.test(local) ? local : '';
  }
  if (digits.startsWith('923') && digits.length === 12) {
    const local = `0${digits.slice(2)}`;
    return /^03\d{9}$/.test(local) ? local : '';
  }
  if (digits.startsWith('3') && digits.length === 10) {
    const local = `0${digits}`;
    return /^03\d{9}$/.test(local) ? local : '';
  }
  if (/^03\d{9}$/.test(digits)) {
    return digits;
  }
  return '';
}

/**
 * Validates strict user-entered Pakistani mobile numbers in 03XXXXXXXXX format.
 * Allows optional spaces or dashes (e.g. 0300 1234567 or 0300-1234567), returns clean 03XXXXXXXXX.
 */
export function parseValidPkMobile03(raw: string | undefined | null): string | null {
  if (!raw) return null;
  const compact = raw.trim().replace(/[\s-]/g, '');
  if (!/^03\d{9}$/.test(compact)) {
    return null;
  }
  return compact;
}

/**
 * Checks whether a user profile already has a saved valid Pakistani mobile number.
 */
export function hasValidSavedMobile(phone: string | undefined | null): boolean {
  return Boolean(normalizePkPhoneTo03(phone));
}

/**
 * Normalizes Pakistani and international phone numbers to E.164 format (e.g. +923001234567).
 */
export function normalizePkPhoneToE164(raw: string | undefined | null): string {
  if (!raw) return '';
  const trimmed = raw.trim();
  const digits = trimmed.replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('92') && digits.length === 12) {
    return `+${digits}`;
  }
  if (digits.startsWith('03') && digits.length === 11) {
    return `+92${digits.slice(1)}`;
  }
  if (digits.startsWith('3') && digits.length === 10) {
    return `+92${digits}`;
  }
  if (digits.startsWith('0092') && digits.length === 14) {
    return `+${digits.slice(2)}`;
  }
  if (digits.length >= 7 && digits.length <= 15) {
    return `+${digits}`;
  }
  return '';
}

/**
 * Validates and normalizes mobile number for password login/signup.
 * Enforces strict 03XXXXXXXXX / +923XXXXXXXXX rules for Pakistani numbers.
 */
export function parseValidMobileForAuth(raw: string | undefined | null): {
  e164Phone: string;
  digits: string;
  email: string;
} | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  const rawDigits = trimmed.replace(/\D/g, '');
  if (!rawDigits) return null;

  let nationalDigits = '';
  if (rawDigits.startsWith('0092')) {
    nationalDigits = rawDigits.slice(4);
  } else if (rawDigits.startsWith('92') && rawDigits.length >= 11) {
    nationalDigits = rawDigits.slice(2);
  } else if (rawDigits.startsWith('0')) {
    nationalDigits = rawDigits.slice(1);
  } else if (rawDigits.startsWith('3') && rawDigits.length === 10) {
    nationalDigits = rawDigits;
  } else if (trimmed.startsWith('+') && rawDigits.length >= 7 && rawDigits.length <= 15) {
    return {
      e164Phone: `+${rawDigits}`,
      digits: rawDigits,
      email: `${rawDigits}${TEST_AUTH_EMAIL_DOMAIN}`,
    };
  } else {
    return null;
  }

  if (!/^3\d{9}$/.test(nationalDigits)) {
    return null;
  }

  const digits = `92${nationalDigits}`;
  return {
    e164Phone: `+${digits}`,
    digits,
    email: `${digits}${TEST_AUTH_EMAIL_DOMAIN}`,
  };
}

export function isSyntheticTestEmail(email: string | undefined | null): boolean {
  if (!email) return false;
  return email.trim().toLowerCase().endsWith(TEST_AUTH_EMAIL_DOMAIN);
}

export function extractPhoneFromSyntheticEmail(email: string | undefined | null): string | null {
  if (!isSyntheticTestEmail(email)) return null;
  const localPart = email!.trim().toLowerCase().slice(0, -TEST_AUTH_EMAIL_DOMAIN.length);
  const normalized = normalizePkPhoneToE164(localPart);
  return normalized || null;
}

/**
 * Resolves the normalized E.164 phone associated with a signed-in Firebase user.
 */
export function getAuthenticatedCustomerPhone(
  firebaseUser: User | null | undefined,
  fallbackPhone?: string | null
): string {
  const fromAuthPhone = normalizePkPhoneToE164(firebaseUser?.phoneNumber);
  if (fromAuthPhone) return fromAuthPhone;
  const fromSyntheticEmail = extractPhoneFromSyntheticEmail(firebaseUser?.email);
  if (fromSyntheticEmail) return fromSyntheticEmail;
  return normalizePkPhoneToE164(fallbackPhone);
}

/**
 * Returns true only for signed-in non-anonymous Firebase users (Google or Email/Password).
 */
export function isVerifiedCustomerAuthUser(firebaseUser: User | null | undefined): boolean {
  if (!firebaseUser || firebaseUser.isAnonymous) return false;
  return Boolean(
    firebaseUser.email ||
      firebaseUser.phoneNumber ||
      (firebaseUser.providerData && firebaseUser.providerData.length > 0)
  );
}
