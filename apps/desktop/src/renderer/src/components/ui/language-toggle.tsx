import { useTranslation } from 'react-i18next';
import { persistLocale, SUPPORTED_LOCALES, type Locale } from '@/i18n';
import { cn } from '@/lib/utils';

const LABEL: Record<Locale, string> = {
  en: 'English',
  sv: 'Svenska',
  nb: 'Norsk',
};

export function LanguageToggle({ className }: { className?: string }): JSX.Element {
  const { i18n } = useTranslation();
  const current = (SUPPORTED_LOCALES as readonly string[]).includes(i18n.language)
    ? (i18n.language as Locale)
    : 'en';
  const next =
    SUPPORTED_LOCALES[(SUPPORTED_LOCALES.indexOf(current) + 1) % SUPPORTED_LOCALES.length]!;

  const cycle = (): void => {
    void i18n.changeLanguage(next);
    persistLocale(next);
  };

  return (
    <button
      type="button"
      onClick={cycle}
      title={`${LABEL[current]} → ${LABEL[next]}`}
      className={cn(
        'rounded-md p-1.5 opacity-80 transition-all hover:scale-110 hover:opacity-100 active:scale-95',
        className,
      )}
    >
      <Flag locale={current} />
    </button>
  );
}

function Flag({ locale, size = 22 }: { locale: Locale; size?: number }): JSX.Element {
  if (locale === 'sv') return <SwedenFlag size={size} />;
  if (locale === 'nb') return <NorwayFlag size={size} />;
  return <UKFlag size={size} />;
}

function SwedenFlag({ size }: { size: number }): JSX.Element {
  const h = Math.round(size * 0.7);
  return (
    <svg width={size} height={h} viewBox="0 0 22 15" xmlns="http://www.w3.org/2000/svg">
      <rect x="0.5" y="0.5" width="21" height="14" rx="3" fill="#1A6BC4" />
      <rect x="7" y="0" width="2.5" height="15" fill="#FCD34D" />
      <rect x="0" y="6" width="22" height="2.5" fill="#FCD34D" />
      <rect
        x="0.5"
        y="0.5"
        width="21"
        height="14"
        rx="3"
        fill="none"
        stroke="currentColor"
        strokeOpacity="0.12"
      />
    </svg>
  );
}

function NorwayFlag({ size }: { size: number }): JSX.Element {
  const h = Math.round(size * 0.7);
  return (
    <svg width={size} height={h} viewBox="0 0 22 15" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <clipPath id="no-clip">
          <rect width="22" height="15" rx="3" />
        </clipPath>
      </defs>
      <g clipPath="url(#no-clip)">
        <rect width="22" height="15" fill="#E8403A" />
        {/* white cross */}
        <rect x="6" y="0" width="4" height="15" fill="#fff" />
        <rect x="0" y="5.5" width="22" height="4" fill="#fff" />
        {/* blue cross */}
        <rect x="6.75" y="0" width="2.5" height="15" fill="#1A2E68" />
        <rect x="0" y="6.25" width="22" height="2.5" fill="#1A2E68" />
      </g>
      <rect
        x="0.5"
        y="0.5"
        width="21"
        height="14"
        rx="3"
        fill="none"
        stroke="currentColor"
        strokeOpacity="0.12"
      />
    </svg>
  );
}

function UKFlag({ size }: { size: number }): JSX.Element {
  const h = Math.round(size * 0.7);
  return (
    <svg width={size} height={h} viewBox="0 0 22 15" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <clipPath id="uk-clip-extractor">
          <rect width="22" height="15" rx="3" />
        </clipPath>
      </defs>
      <g clipPath="url(#uk-clip-extractor)">
        <rect width="22" height="15" fill="#2D3A8C" />
        <path d="M0,0 L22,15" stroke="#fff" strokeWidth="3" />
        <path d="M22,0 L0,15" stroke="#fff" strokeWidth="3" />
        <path d="M0,0 L22,15" stroke="#E8403A" strokeWidth="1" />
        <path d="M22,0 L0,15" stroke="#E8403A" strokeWidth="1" />
        <rect x="9" y="0" width="4" height="15" fill="#fff" />
        <rect x="0" y="5.5" width="22" height="4" fill="#fff" />
        <rect x="9.75" y="0" width="2.5" height="15" fill="#E8403A" />
        <rect x="0" y="6.25" width="22" height="2.5" fill="#E8403A" />
      </g>
      <rect
        x="0.5"
        y="0.5"
        width="21"
        height="14"
        rx="3"
        fill="none"
        stroke="currentColor"
        strokeOpacity="0.12"
      />
    </svg>
  );
}
