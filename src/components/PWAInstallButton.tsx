import React, { useState } from 'react';
import { Download, Smartphone, WifiOff, X } from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { LanguageMode } from '../types';
import { getStoredLanguage } from '../utils/i18n';

interface PWAInstallButtonProps {
  variant?: 'default' | 'header' | 'settings';
  className?: string;
  language?: LanguageMode;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  variant = 'default',
  className = '',
  language = getStoredLanguage(),
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);
  const isUr = language === 'ur';

  if (isInstalled) {
    return null;
  }

  const handleClick = async () => {
    if (isInstallable) {
      const accepted = await install();
      if (accepted) return;
    }
    setShowGuide(true);
  };

  const buttonClasses =
    variant === 'header'
      ? `min-h-[38px] sm:min-h-[40px] px-2.5 sm:px-3 py-2 rounded-xl border border-[#D4AF37]/45 bg-[#131620] hover:bg-[#1B2030] text-[#F4E4B0] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap shrink-0 ${className}`
      : variant === 'settings'
      ? `min-h-[44px] px-4 py-2 rounded-xl bg-[#D4AF37] hover:bg-[#E5C76B] text-[#06070A] text-xs font-bold inline-flex items-center gap-2 cursor-pointer transition-colors whitespace-nowrap shrink-0 ${className}`
      : `min-h-[44px] px-4 py-2 rounded-xl bg-[#D4AF37] hover:bg-[#E5C76B] text-[#09090B] text-xs font-bold inline-flex items-center gap-2 cursor-pointer transition-colors whitespace-nowrap shrink-0 ${className}`;

  return (
    <>
      <button
        type="button"
        onClick={() => void handleClick()}
        className={buttonClasses}
      >
        <Download className={variant === 'header' ? 'w-3.5 h-3.5 text-[#D4AF37]' : 'w-4 h-4'} />
        {variant === 'header' ? (
          <>
            <span className="hidden sm:inline">
              {isUr ? 'App Install Karo' : 'Install App'}
            </span>
            <span className="sm:hidden">{isUr ? 'Install' : 'Install'}</span>
          </>
        ) : (
          <span>
            {isInstallable
              ? isUr
                ? 'App Install Karo'
                : 'Install App'
              : isUr
              ? 'Home Screen Par App Lagayein'
              : 'Install App on Home Screen'}
          </span>
        )}
      </button>

      {showGuide && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/80 backdrop-blur-sm sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="pwa-guide-title"
        >
          <div className="w-full sm:max-w-md bg-[#0B0D13] text-white rounded-t-3xl sm:rounded-2xl shadow-2xl p-6 border border-[#D4AF37]/30">
            <div className="flex items-start justify-between gap-4 mb-4">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-[#D4AF37]/15 border border-[#D4AF37]/40 text-[#D4AF37] flex items-center justify-center">
                  <Smartphone className="w-5 h-5" />
                </div>
                <div>
                  <h3
                    id="pwa-guide-title"
                    className="font-display text-lg font-bold text-white"
                  >
                    {isUr ? 'LahoreTask App Install Karein' : 'Install LahoreTask App'}
                  </h3>
                  <p className="text-xs text-slate-400">
                    {isUr ? 'Phone Home Screen aur Android APK' : 'Phone Home Screen & Android APK'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                aria-label={isUr ? 'Band karein' : 'Close install instructions'}
                className="min-h-[40px] min-w-[40px] -mr-2 flex items-center justify-center rounded-full text-slate-400 hover:text-white hover:bg-white/10 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {isIOS ? (
              <div className="space-y-2.5 text-sm text-slate-200 leading-relaxed">
                {isUr ? (
                  <>
                    <p>1. Ye link iPhone par Safari mein kholein.</p>
                    <p>
                      2. <strong className="text-[#D4AF37]">Share</strong> button par dabain.
                    </p>
                    <p>
                      3. <strong className="text-[#D4AF37]">Add to Home Screen</strong> chunein.
                    </p>
                  </>
                ) : (
                  <>
                    <p>1. Open this link in Safari on iPhone.</p>
                    <p>
                      2. Tap the <strong className="text-[#D4AF37]">Share</strong> button.
                    </p>
                    <p>
                      3. Tap <strong className="text-[#D4AF37]">Add to Home Screen</strong>.
                    </p>
                  </>
                )}
              </div>
            ) : (
              <div className="space-y-4 text-xs sm:text-sm text-slate-200 leading-relaxed">
                <div className="p-3.5 rounded-xl bg-[#131620] border border-white/10 space-y-1.5">
                  <p className="font-semibold text-[#F4E4B0]">
                    {isUr ? 'Tareeqa 1: Fori Android Install' : 'Option 1: Quick Android Install'}
                  </p>
                  <p className="text-xs text-slate-300">
                    {isUr ? (
                      <>
                        LahoreTask ko <strong>Google Chrome</strong> mein kholein,{' '}
                        <strong>⋮ Menu</strong> par dabain aur <strong>Install app</strong> ya{' '}
                        <strong>Add to Home screen</strong> chunein.
                      </>
                    ) : (
                      <>
                        Open LahoreTask in <strong>Google Chrome</strong>, tap <strong>⋮ Menu</strong>,
                        and pick <strong>Install app</strong> or <strong>Add to Home screen</strong>.
                      </>
                    )}
                  </p>
                </div>

                <div className="p-3.5 rounded-xl bg-[#131620] border border-[#D4AF37]/30 space-y-1.5">
                  <p className="font-semibold text-[#F4E4B0]">
                    {isUr ? 'Tareeqa 2: Downloadable .APK' : 'Option 2: Downloadable .APK'}
                  </p>
                  <p className="text-xs text-slate-300">
                    {isUr ? (
                      <>
                        Apni live website ka link <strong>pwabuilder.com</strong> par lagayein aur
                        Android ke liye <code>.apk</code> file tayyar karein.
                      </>
                    ) : (
                      <>
                        Paste your live site URL into <strong>pwabuilder.com</strong> and package for
                        Android to get a signed <code>.apk</code> file.
                      </>
                    )}
                  </p>
                </div>
              </div>
            )}

            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="mt-5 w-full min-h-[44px] px-5 py-2.5 rounded-xl bg-[#D4AF37] hover:bg-[#E5C76B] text-[#09090B] text-sm font-bold cursor-pointer transition-colors"
            >
              {isUr ? 'Samajh Aa Gaya' : 'Got It'}
            </button>
          </div>
        </div>
      )}
    </>
  );
};

interface OfflineIndicatorProps {
  language?: LanguageMode;
}

export const OfflineIndicator: React.FC<OfflineIndicatorProps> = ({
  language = getStoredLanguage(),
}) => {
  const isOnline = useOnlineStatus();
  const isUr = language === 'ur';

  if (isOnline) return null;

  return (
    <div className="fixed bottom-16 md:bottom-4 left-4 z-50 flex items-center gap-2 rounded-xl bg-[#0B0D13] border border-[#D4AF37] px-3.5 py-2 text-xs font-medium text-white shadow-lg">
      <WifiOff className="w-3.5 h-3.5 text-[#D4AF37]" />
      <span>
        {isUr
          ? 'Internet Band Hai — LahoreTask Se Dobara Rabta Ho Raha Hai'
          : 'Offline Mode — Reconnecting to LahoreTask'}
      </span>
    </div>
  );
};
