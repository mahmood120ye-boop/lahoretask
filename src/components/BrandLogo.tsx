import React from 'react';

interface BrandLogoProps {
  size?: 'sm' | 'md' | 'lg' | 'brand' | 'xl';
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<BrandLogoProps['size']>, string> = {
  sm: 'w-8 h-8',
  md: 'w-10 h-10',
  lg: 'w-12 h-12',
  brand: 'w-12 h-12 sm:w-[60px] sm:h-[60px]',
  xl: 'w-16 h-16',
};

export const BrandLogo: React.FC<BrandLogoProps> = ({ size = 'md', className = '' }) => {
  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      role="img"
      aria-label="LahoreTask LT logo"
      className={`${SIZE_CLASSES[size]} shrink-0 ${className}`}
    >
      <defs>
        <radialGradient id="ltBlackGrad" cx="38%" cy="30%" r="72%">
          <stop offset="0%" stopColor="#1A1D28" />
          <stop offset="100%" stopColor="#06070A" />
        </radialGradient>
        <linearGradient id="ltGoldGrad" x1="12" y1="12" x2="52" y2="52" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#F4E4B0" />
          <stop offset="50%" stopColor="#D4AF37" />
          <stop offset="100%" stopColor="#A8841D" />
        </linearGradient>
      </defs>

      <circle cx="32" cy="32" r="30.5" fill="url(#ltBlackGrad)" stroke="url(#ltGoldGrad)" strokeWidth="2.5" />
      <circle cx="32" cy="32" r="26.5" stroke="#F4E4B0" strokeOpacity="0.28" strokeWidth="0.9" />

      <text
        x="32"
        y="40.5"
        textAnchor="middle"
        fill="url(#ltGoldGrad)"
        fontFamily="'Playfair Display', Georgia, serif"
        fontSize="24"
        fontWeight="800"
        letterSpacing="1"
      >
        LT
      </text>
    </svg>
  );
};
