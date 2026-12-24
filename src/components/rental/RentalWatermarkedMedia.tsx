import React from 'react';
import { ResilientImage } from '../ResilientImage';

interface WatermarkedPhotoProps {
  src: string;
  alt: string;
  badgeText?: string;
  className?: string;
  onClick?: () => void;
}

export const RentalWatermarkedPhoto: React.FC<WatermarkedPhotoProps> = ({
  src,
  alt,
  badgeText,
  className = 'w-full h-full object-cover',
  onClick,
}) => {
  return (
    <div
      onClick={onClick}
      className={`relative overflow-hidden select-none bg-[#131620] ${
        onClick ? 'cursor-pointer' : ''
      }`}
    >
      <ResilientImage src={src} alt={alt} fallbackTitle={alt} className={className} />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 flex items-center justify-center"
      >
        <span className="-rotate-12 px-2.5 py-1 rounded bg-black/40 border border-[#D4AF37]/30 text-[10px] sm:text-xs font-bold tracking-widest uppercase text-[#F4E4B0]/85 backdrop-blur-[1px]">
          LahoreTask Verified
        </span>
      </div>
      {badgeText && (
        <span className="pointer-events-none absolute bottom-2 left-2 px-2 py-0.5 rounded bg-black/75 border border-[#D4AF37]/40 text-[10px] font-semibold text-[#F4E4B0]">
          {badgeText}
        </span>
      )}
    </div>
  );
};

interface WatermarkedVideoPlayerProps {
  videoUrl: string;
  durationSec: number;
  label: string;
}

export const RentalWatermarkedVideo: React.FC<WatermarkedVideoPlayerProps> = ({
  videoUrl,
  durationSec,
  label,
}) => {
  return (
    <div className="relative rounded-xl overflow-hidden bg-black border border-[#D4AF37]/35">
      <video
        src={videoUrl}
        controls
        playsInline
        preload="metadata"
        controlsList="nodownload"
        className="w-full max-h-[320px] object-contain bg-black"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute top-2.5 left-2.5 right-2.5 flex items-center justify-between gap-2"
      >
        <span className="px-2 py-0.5 rounded bg-black/70 border border-[#D4AF37]/40 text-[10px] font-bold tracking-wider uppercase text-[#F4E4B0]">
          LahoreTask 360° · {label}
        </span>
        <span className="px-2 py-0.5 rounded bg-black/70 border border-white/15 text-[10px] font-bold text-white tabular-nums">
          {durationSec}s
        </span>
      </div>
    </div>
  );
};
