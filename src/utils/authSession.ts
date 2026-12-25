import type { User } from 'firebase/auth';

const VERIFIED_TEST_OTP_STORAGE_KEY = 'lahoretask_verified_otp_sessions_v1';
export const TEST_AUTH_EMAIL_DOMAIN = '@lahoretask.test';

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
 * Builds deterministic Firebase Email/Password credentials for Test OTP (123456)
 * so the SAME phone number always resolves to the SAME Firebase Auth UID across
 * Sign Out, page reloads, and future logins.
 */
export function buildDeterministicTestCredentials(rawPhone: string): {
  e164Phone: string;
  digits: string;
  email: string;
  password: string;
} {
  const e164Phone = normalizePkPhoneToE164(rawPhone);
  const digits = e164Phone.replace(/\D/g, '');
  if (!digits || digits.length < 7) {
    throw new Error('Please enter a valid mobile number before verifying Test Code 123456.');
  }
  return {
    e164Phone,
    digits,
    email: `${digits}${TEST_AUTH_EMAIL_DOMAIN}`,
    password: `LT-Test#${digits}!2026`,
  };
}

function readVerifiedMap(): Record<string, string> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(VERIFIED_TEST_OTP_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, string>;
    }
    return {};
  } catch {
    return {};
  }
}

function writeVerifiedMap(map: Record<string, string>): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(VERIFIED_TEST_OTP_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors
  }
}

export function recordVerifiedTestOtpPhone(uid: string, phone: string): void {
  const cleanUid = uid.trim();
  const cleanPhone = normalizePkPhoneToE164(phone) || phone.trim();
  if (!cleanUid || !cleanPhone) return;
  const map = readVerifiedMap();
  map[cleanUid] = cleanPhone;
  writeVerifiedMap(map);
}

export function getVerifiedTestOtpPhone(uid: string | undefined | null): string | null {
  if (!uid) return null;
  const map = readVerifiedMap();
  const phone = map[uid];
  return typeof phone === 'string' && phone.trim().length >= 7 ? phone.trim() : null;
}

export function clearVerifiedTestOtpPhone(uid?: string | null): void {
  if (typeof window === 'undefined') return;
  if (!uid) {
    try {
      window.localStorage.removeItem(VERIFIED_TEST_OTP_STORAGE_KEY);
    } catch {
      // ignore
    }
    return;
  }
  const map = readVerifiedMap();
  if (uid in map) {
    delete map[uid];
    writeVerifiedMap(map);
  }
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
  const fromVerifiedMap = normalizePkPhoneToE164(getVerifiedTestOtpPhone(firebaseUser?.uid));
  if (fromVerifiedMap) return fromVerifiedMap;
  return normalizePkPhoneToE164(fallbackPhone);
}

/**
 * Returns true for real Phone/Google sessions, deterministic synthetic Test OTP
 * Email/Password accounts (@lahoretask.test), or legacy verified OTP sessions.
 * Prevents stale unverified background anonymous sessions from bypassing Login/OTP.
 */
export function isVerifiedCustomerAuthUser(firebaseUser: User | null | undefined): boolean {
  if (!firebaseUser) return false;
  if (!firebaseUser.isAnonymous) {
    return Boolean(
      firebaseUser.phoneNumber ||
        firebaseUser.email ||
        (firebaseUser.providerData && firebaseUser.providerData.length > 0)
    );
  }
  return Boolean(getVerifiedTestOtpPhone(firebaseUser.uid));
}

export const TEST_PARTNER_BYPASS_E164 = '+923001234567';
const TEST_PARTNER_BYPASS_EMAIL = `923001234567${TEST_AUTH_EMAIL_DOMAIN}`;

/**
 * Matches only the deterministic Test OTP session for phone 03001234567
 * so it can open the Partner Dashboard directly without getting stuck on
 * "Partner Verification Pending" while keeping Firestore rules rule-driven.
 */
export function isTestPartnerBypassUser(
  firebaseUser: User | null | undefined,
  fallbackPhone?: string | null
): boolean {
  if (!firebaseUser) return false;
  const email = (firebaseUser.email || '').trim().toLowerCase();
  if (email === TEST_PARTNER_BYPASS_EMAIL) return true;
  if (normalizePkPhoneToE164(firebaseUser.phoneNumber) === TEST_PARTNER_BYPASS_E164) {
    return true;
  }
  return normalizePkPhoneToE164(fallbackPhone) === TEST_PARTNER_BYPASS_E164;
}


