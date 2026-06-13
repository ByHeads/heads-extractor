import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import enCommon from './en/common.json';
import svCommon from './sv/common.json';
import nbCommon from './nb/common.json';

export const SUPPORTED_LOCALES = ['en', 'sv', 'nb'] as const;
export type Locale = (typeof SUPPORTED_LOCALES)[number];

const STORAGE_KEY = 'heads-extractor-lang';

function getStoredLocale(): Locale {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored && (SUPPORTED_LOCALES as readonly string[]).includes(stored))
      return stored as Locale;
  } catch {
    // localStorage unavailable
  }
  return 'en';
}

export function persistLocale(locale: Locale): void {
  try {
    localStorage.setItem(STORAGE_KEY, locale);
  } catch {
    // best-effort
  }
}

void i18n.use(initReactI18next).init({
  resources: {
    en: { common: enCommon },
    sv: { common: svCommon },
    nb: { common: nbCommon },
  },
  lng: getStoredLocale(),
  fallbackLng: 'en',
  defaultNS: 'common',
  interpolation: { escapeValue: false },
});

export default i18n;
