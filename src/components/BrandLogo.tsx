import React from 'react';

interface BrandLogoProps {
  compact?: boolean;
}

export const BrandLogo: React.FC<BrandLogoProps> = ({ compact = false }) => {
  return (
    <div className="flex items-center gap-2 select-none sm:gap-2.5">
      {/* Circular emblem */}
      <div className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full border-2 border-ink bg-note shadow-ink-sm sm:h-10 sm:w-10">
        <svg viewBox="0 0 40 40" className="h-8 w-8 sm:h-9 sm:w-9" aria-hidden="true">
          <circle
            cx="20"
            cy="20"
            r="16.5"
            fill="none"
            stroke="#1d1f21"
            strokeWidth="1.4"
            strokeDasharray="78 10 8 8"
            strokeLinecap="round"
          />
          <circle cx="20" cy="20" r="13" fill="#f7d84a" fillOpacity="0.28" />
          <text
            x="20"
            y="24"
            textAnchor="middle"
            className="font-deva"
            fontSize="14.5"
            fontWeight="700"
            fill="#1d1f21"
          >
            दिन
          </text>
          <path d="M29 9 L33 13 L29 14 Z" fill="#1d1f21" />
        </svg>
      </div>
      {!compact && (
        <div className="min-w-0 leading-none">
          <div className="flex items-baseline gap-0.5 whitespace-nowrap text-base font-extrabold tracking-tight text-ink sm:text-lg">
            <span className="font-deva font-bold text-ink">दिन</span>
            <span className="font-hand text-[20px] font-bold tracking-wide sm:text-[22px]">
              Chariya
            </span>
          </div>
          <p className="mt-0.5 hidden whitespace-nowrap text-[10px] font-semibold uppercase tracking-wider leading-none text-muted sm:block">
            Attendance Register
          </p>
        </div>
      )}
    </div>
  );
};
