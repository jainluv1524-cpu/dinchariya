import React, { useEffect, useRef, useState } from 'react';
import { SlidersHorizontal, Check } from 'lucide-react';

interface TargetCriteriaButtonProps {
  targetPercent: number;
  onChangeTarget: (next: number) => void;
  compact?: boolean;
  align?: 'left' | 'right';
}

const PRESETS = [60, 65, 70, 75, 80, 85, 90];

export const TargetCriteriaButton: React.FC<TargetCriteriaButtonProps> = ({
  targetPercent,
  onChangeTarget,
  compact = false,
  align = 'right',
}) => {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(String(targetPercent));
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setDraft(String(targetPercent));
  }, [targetPercent]);

  useEffect(() => {
    if (!open) return;
    const onDocClick = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [open]);

  const apply = (val: number) => {
    const clamped = Math.min(99, Math.max(1, Math.round(val)));
    onChangeTarget(clamped);
    setDraft(String(clamped));
    setOpen(false);
  };

  return (
    <div ref={ref} className="relative inline-block">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={`inline-flex items-center gap-1.5 rounded-md border border-ink/45 bg-[#f6f4e6] font-bold text-ink transition-colors hover:border-ink hover:bg-highlight/70 ${
          compact ? 'px-2 py-0.5 text-[11px]' : 'px-2.5 py-1.5 text-xs'
        }`}
        title="Change attendance requirement"
      >
        <SlidersHorizontal className="h-3 w-3" />
        <span>Target: {targetPercent}%</span>
      </button>

      {open && (
        <div
          className={`animate-pop ink-card absolute top-full z-40 mt-2 w-60 max-w-[calc(100vw-2rem)] p-3.5 text-left ${
            align === 'left' ? 'left-0 sm:left-auto sm:right-0' : 'right-0'
          }`}
        >
          <p className="text-[11px] font-extrabold uppercase tracking-wider text-muted">
            Attendance Requirement
          </p>

          <div className="mt-2 flex flex-wrap gap-1.5">
            {PRESETS.map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => apply(p)}
                className={`rounded-md border-2 border-ink px-2 py-1 text-xs font-extrabold transition-colors ${
                  targetPercent === p
                    ? 'bg-highlight text-ink shadow-[1px_1px_0_#1d1f21]'
                    : 'bg-white text-ink hover:bg-[#f3f2ea]'
                }`}
              >
                {p}%
              </button>
            ))}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              const parsed = Number(draft);
              if (Number.isFinite(parsed)) apply(parsed);
            }}
            className="mt-3 flex items-center gap-2 border-t border-dashed border-ink/20 pt-2.5"
          >
            <input
              type="number"
              min={1}
              max={99}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              className="w-full rounded-lg border-2 border-ink bg-white px-2.5 py-1.5 text-xs font-extrabold focus:outline-none focus:ring-2 focus:ring-highlight"
              aria-label="Custom target percentage"
            />
            <span className="text-xs font-extrabold text-muted">%</span>
            <button
              type="submit"
              className="ink-btn shrink-0 bg-mint px-2.5 py-1.5 text-xs font-extrabold text-mint-deep"
              title="Apply custom requirement"
            >
              <Check className="h-3.5 w-3.5 stroke-[3]" />
            </button>
          </form>
        </div>
      )}
    </div>
  );
};
