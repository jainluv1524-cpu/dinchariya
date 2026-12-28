import React, { useState } from 'react';
import { Check, Copy, X } from 'lucide-react';
import { Subject } from '../types';
import {
  calculateBunkVerdict,
  formatPct,
  getOverallTotals,
} from '../utils/attendance';

interface ShareCardModalProps {
  open: boolean;
  onClose: () => void;
  studentName: string;
  targetPercent: number;
  subjects: Subject[];
}

export const ShareCardModal: React.FC<ShareCardModalProps> = ({
  open,
  onClose,
  studentName,
  targetPercent,
  subjects,
}) => {
  const [copied, setCopied] = useState(false);
  if (!open) return null;

  const overall = getOverallTotals(subjects);
  const verdict = calculateBunkVerdict(overall.present, overall.total, targetPercent);
  const lowestSubject = [...subjects].sort((a, b) => {
    const ap = a.total > 0 ? a.present / a.total : 1;
    const bp = b.total > 0 ? b.present / b.total : 1;
    return ap - bp;
  })[0];

  const shareText = [
    `📓 DinChariya Attendance Report — ${studentName || 'Student'}`,
    `Overall: ${formatPct(verdict.percent)} (${overall.present}/${overall.total}) | Target: ${targetPercent}%`,
    verdict.status === 'safe'
      ? `✅ ${verdict.headline}`
      : verdict.status === 'danger'
        ? `🚨 ${verdict.headline}`
        : `⚠️ ${verdict.headline}`,
    lowestSubject
      ? `Lowest subject: ${lowestSubject.code} (${formatPct(
          lowestSubject.total > 0 ? (lowestSubject.present / lowestSubject.total) * 100 : 0
        )})`
      : '',
    '',
    'Track yours on DinChariya — path to your daily rhythm',
  ]
    .filter(Boolean)
    .join('\n');

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(shareText);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Fallback textarea copy
      const ta = document.createElement('textarea');
      ta.value = shareText;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        className="animate-pop relative w-full max-w-md"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="ink-card tape-strip p-6">
          <button
            type="button"
            onClick={onClose}
            className="absolute right-3 top-3 rounded-lg border-2 border-ink bg-note p-1 hover:bg-coral"
            aria-label="Close share modal"
          >
            <X className="h-4 w-4" />
          </button>

          <p className="font-hand text-sm font-bold uppercase tracking-wider text-muted">
            Us dost ko bhejo jiski attendance…
          </p>
          <div className="mt-1 inline-block -rotate-1 rounded-md border-2 border-ink bg-coral px-2.5 py-0.5 font-hand text-xl font-bold text-coral-deep shadow-ink-sm">
            {verdict.percent < targetPercent
              ? `Hamesha ${Math.floor(verdict.percent)}% pe atki rehti hai!`
              : 'Abhi bhi safe zone mein hai!'}
          </div>

          {/* Sticky note preview card */}
          <div className="mt-5 rounded-xl border-2 border-dashed border-ink/50 bg-[#f9f7ea] p-4">
            <div className="flex items-end justify-between">
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-muted">
                  {studentName || 'Student'}&apos;s Register
                </p>
                <p
                  className={`font-marker text-5xl font-bold leading-none ${
                    verdict.status === 'danger'
                      ? 'text-coral-deep'
                      : verdict.status === 'borderline'
                        ? 'text-amber-600'
                        : 'text-mint-deep'
                  }`}
                >
                  {formatPct(verdict.percent)}
                </p>
              </div>
              <div className="text-right">
                <p className="font-hand text-sm text-muted">
                  {overall.present} / {overall.total} classes
                </p>
                <p className="text-xs font-bold text-ink">Target: {targetPercent}%</p>
              </div>
            </div>

            <div
              className={`mt-3 rounded-lg border-2 border-ink px-3 py-2 text-sm font-bold ${
                verdict.status === 'danger'
                  ? 'bg-coral text-coral-deep'
                  : verdict.status === 'borderline'
                    ? 'bg-highlight text-ink'
                    : 'bg-mint text-mint-deep'
              }`}
            >
              {verdict.headline}
            </div>

            {lowestSubject && (
              <div className="mt-3 flex items-center justify-between text-xs font-semibold text-muted">
                <span>Most dangerous:</span>
                <span className="font-bold text-ink">
                  {lowestSubject.code} —{' '}
                  {formatPct(
                    lowestSubject.total > 0
                      ? (lowestSubject.present / lowestSubject.total) * 100
                      : 0
                  )}
                </span>
              </div>
            )}
          </div>

          <div className="mt-5 flex gap-2.5">
            <button
              type="button"
              onClick={handleCopy}
              className="ink-btn flex flex-1 items-center justify-center gap-2 bg-highlight py-2.5 text-sm font-extrabold text-ink"
            >
              {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
              {copied ? 'Copied for WhatsApp!' : 'Copy Report Text'}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="ink-btn bg-note px-4 py-2.5 text-sm font-bold text-ink"
            >
              Close
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
