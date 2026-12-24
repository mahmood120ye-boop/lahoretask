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
