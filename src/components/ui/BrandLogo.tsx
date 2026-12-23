import React from 'react';

interface BrandLogoProps {
  size?: 'sm' | 'md';
  showWordmark?: boolean;
  inverted?: boolean;
}

export const BrandLogo: React.FC<BrandLogoProps> = ({
  size = 'md',
  showWordmark = true,
  inverted = false,
}) => {
  const circleDim = size === 'sm' ? 'h-8 w-8' : 'h-9 w-9';
  const iconDim = size === 'sm' ? 'h-4 w-4' : 'h-4.5 w-4.5';

  return (
    <span className="inline-flex items-center gap-2.5 whitespace-nowrap shrink-0 select-none">
      <span
        className={`inline-flex ${circleDim} items-center justify-center rounded-full shrink-0 transition-colors ${
          inverted
            ? 'bg-white text-[#0B0B0C]'
            : 'bg-[#0B0B0C] text-white dark:bg-white dark:text-[#0B0B0C]'
        }`}
        aria-hidden="true"
      >
        <svg
          viewBox="0 0 24 24"
          fill="currentColor"
          className={iconDim}
          xmlns="http://www.w3.org/2000/svg"
        >
          {/* Abstract 4-petal / voice waveform emblem */}
          <circle cx="12" cy="5.5" r="2.6" />
          <circle cx="12" cy="18.5" r="2.6" />
          <circle cx="5.5" cy="12" r="2.6" />
          <circle cx="18.5" cy="12" r="2.6" />
          <circle cx="12" cy="12" r="1.5" opacity="0.45" />
        </svg>
      </span>
      {showWordmark && (
        <span
          className={`font-display text-sm font-bold tracking-tight uppercase ${
            inverted ? 'text-white' : 'text-[#0B0B0C] dark:text-[#F5F5F7]'
          }`}
        >
          VAANIDIAL
        </span>
      )}
    </span>
  );
};
