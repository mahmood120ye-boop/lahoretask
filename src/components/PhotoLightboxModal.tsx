import React, { useEffect } from 'react';
import { X } from 'lucide-react';

interface PhotoLightboxModalProps {
  imageUrl: string | null;
  caption?: string;
  onClose: () => void;
}

export const PhotoLightboxModal: React.FC<PhotoLightboxModalProps> = ({
  imageUrl,
  caption,
  onClose,
}) => {
  useEffect(() => {
    if (!imageUrl) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [imageUrl, onClose]);

  if (!imageUrl) return null;

  return (
    <div
      className="fixed inset-0 z-[120] bg-black/92 backdrop-blur-sm flex flex-col items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label={caption || 'Photo preview'}
      onClick={onClose}
    >
      <button
        type="button"
        onClick={onClose}
        aria-label="Close preview"
        className="absolute top-4 right-4 w-11 h-11 rounded-full bg-[#131620] border border-[#D4AF37]/60 text-white hover:bg-[#D4AF37] hover:text-[#09090B] flex items-center justify-center cursor-pointer transition-colors shadow-xl"
      >
        <X className="w-5 h-5" />
      </button>

      <div
        className="max-w-4xl max-h-[84vh] w-full flex flex-col items-center gap-3"
        onClick={(e) => e.stopPropagation()}
      >
        <img
          src={imageUrl}
          alt={caption || 'Full screen preview'}
          referrerPolicy="no-referrer"
          className="max-h-[78vh] w-auto max-w-full rounded-2xl border border-[#D4AF37]/35 object-contain shadow-2xl"
        />
        {caption && (
          <p className="text-xs sm:text-sm font-semibold text-[#F4E4B0] text-center">
            {caption}
          </p>
        )}
      </div>
    </div>
  );
};
