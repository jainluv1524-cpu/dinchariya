import React from 'react';

interface BrandLogoProps {
  compact?: boolean;
}

export const BrandLogo: React.FC<BrandLogoProps> = ({ compact = false }) => {
  return (
    <div className="flex items-center gap-2.5 select-none">
      {/* Circular emblem inspired by the DinChariya end-card */}
      <div className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full border-2 border-ink bg-note shadow-ink-sm">
        <svg viewBox="0 0 40 40" className="h-9 w-9" aria-hidden="true">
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
          {/* Little pen nib accent */}
          <path d="M29 9 L33 13 L29 14 Z" fill="#1d1f21" />
        </svg>
      </div>
      {!compact && (
        <div className="leading-tight">
          <div className="flex items-baseline gap-0.5 text-lg font-extrabold tracking-tight text-ink">
            <span className="font-deva font-bold text-ink">दिन</span>
            <span className="font-hand text-[22px] font-bold tracking-wide">Chariya</span>
          </div>
          <p className="text-[10px] font-semibold uppercase tracking-wider leading-none text-muted">
            Attendance Register
          </p>
        </div>
      )}
    </div>
  );
};
