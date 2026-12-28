import React from 'react';
import { CheckCircle2 } from 'lucide-react';
import { LanguageMode } from '../types';
import { getStoredLanguage } from '../utils/i18n';

interface VerifiedBadgeProps {
  className?: string;
  label?: string;
  language?: LanguageMode;
}

export const VerifiedBadge: React.FC<VerifiedBadgeProps> = ({
  className = '',
  label,
  language = getStoredLanguage(),
}) => {
  const isUr = language === 'ur';
  const resolvedLabel = label ?? (isUr ? 'CNIC Tasdeeq Shuda' : 'CNIC Verified');
  const resolvedTitle = isUr
    ? 'CNIC Tasdeeq Shuda aur Admin Manzoor Shuda'
    : 'CNIC Verified & Admin Approved';

  return (
    <span
      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-950/90 border border-emerald-500/50 text-emerald-300 text-[11px] font-semibold whitespace-nowrap ${className}`}
      title={resolvedTitle}
    >
      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
      <span>{resolvedLabel}</span>
    </span>
  );
};
