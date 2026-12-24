import {
  ConfirmationResult,
  RecaptchaVerifier,
  signInWithPhoneNumber,
} from 'firebase/auth';
import { auth } from '../firebase';
import { LanguageMode } from '../types';
import { getStoredLanguage } from '../utils/i18n';

export function normalizeToE164(rawPhone: string, countryCode = '+92'): string {
  const cleaned = rawPhone.replace(/[^\d+]/g, '');
  if (cleaned.startsWith('+')) return cleaned;
  if (cleaned.startsWith('00')) return `+${cleaned.slice(2)}`;
  if (countryCode === '+92') {
    if (cleaned.startsWith('92') && cleaned.length >= 11) {
      return `+${cleaned}`;
    }
    if (cleaned.startsWith('0')) {
      return `+92${cleaned.slice(1)}`;
    }
    return `+92${cleaned}`;
  }
  return `${countryCode}${cleaned.replace(/^0+/, '')}`;
}

export class PhoneAuthRecaptchaSession {
  private verifier: RecaptchaVerifier | null = null;
  private hostElement: HTMLElement | null = null;

  attach(hostElement: HTMLElement | null): void {
    this.hostElement = hostElement;
  }

  clear(): void {
    if (this.verifier) {
      try {
        this.verifier.clear();
      } catch {
        // Ignore if DOM element was already detached
      }
      this.verifier = null;
    }
    if (this.hostElement) {
      this.hostElement.innerHTML = '';
    }
  }

  async sendVerificationCode(
    e164Phone: string,
    lang: LanguageMode = getStoredLanguage()
  ): Promise<ConfirmationResult> {
    if (!this.hostElement) {
      const isUr = lang === 'ur';
      throw new Error(isUr ? 'Code nahi bheja ja saka.' : 'Code could not be sent.');
    }

    this.clear();
    auth.useDeviceLanguage();

    // Fresh child mount ensures a clean reCAPTCHA widget without duplicate-render errors
    const widgetMount = document.createElement('div');
    this.hostElement.appendChild(widgetMount);

    const verifier = new RecaptchaVerifier(auth, widgetMount, {
      size: 'invisible',
      callback: () => {
        // Token generated prior to signInWithPhoneNumber
      },
      'expired-callback': () => {
        this.clear();
      },
    });

    this.verifier = verifier;
    let timeoutId: number | null = null;
    try {
      const timeoutPromise = new Promise<never>((_, reject) => {
        timeoutId = window.setTimeout(() => {
          reject(new Error('Phone verification timed out. Using Test OTP mode.'));
        }, 3500);
      });
      await Promise.race([verifier.render(), timeoutPromise]);
      return await Promise.race([
        signInWithPhoneNumber(auth, e164Phone, verifier),
        timeoutPromise,
      ]);
    } catch (err) {
      this.clear();
      throw err;
    } finally {
      if (timeoutId !== null) {
        window.clearTimeout(timeoutId);
      }
    }
  }
}

export function parsePhoneAuthError(
  _err: unknown,
  lang: LanguageMode = getStoredLanguage()
): {
  message: string;
  hint?: string;
} {
  const isUr = lang === 'ur';
  return {
    message: isUr ? 'Code nahi bheja ja saka.' : 'Code could not be sent.',
  };
}
