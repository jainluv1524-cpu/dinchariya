import React, { useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, GraduationCap } from 'lucide-react';
import { Holiday, Subject, TimetableEntry } from '../types';
import {
  COLOR_STYLES,
  addDaysISO,
  calculateExamEligibility,
  formatDateShort,
  formatPct,
  getTodayISO,
} from '../utils/attendance';
import { TargetCriteriaButton } from './TargetCriteriaButton';

interface ExamPredictorCardProps {
  subjects: Subject[];
  timetable: TimetableEntry[];
  holidays?: Holiday[];
  includeSaturday: boolean;
  targetPercent: number;
  onChangeTarget: (nextTarget: number) => void;
  onToggleSaturday: (val: boolean) => void;
}

export const ExamPredictorCard: React.FC<ExamPredictorCardProps> = ({
  subjects,
  timetable,
  holidays = [],
  includeSaturday,
  targetPercent,
  onChangeTarget,
  onToggleSaturday,
}) => {
  const today = getTodayISO();
  const [endDate, setEndDate] = useState<string>(() => {
    try {
      const saved = window.localStorage.getItem('dinchariya-exam-end-date');
      if (saved && saved >= today) return saved;
    } catch {
      // ignore
    }
    return addDaysISO(today, 30);
  });

  const handleDateChange = (val: string) => {
    setEndDate(val);
    try {
      window.localStorage.setItem('dinchariya-exam-end-date', val);
    } catch {
      // ignore
    }
  };

  const result = useMemo(
    () =>
      calculateExamEligibility({
        endDate: endDate >= today ? endDate : today,
        subjects,
        timetable,
        holidays,
        includeSaturday,
        defaultTargetPercent: targetPercent,
        todayISO: today,
      }),
    [endDate, subjects, timetable, holidays, includeSaturday, targetPercent, today]
  );

  const unreachableCount = result.subjects.filter((s) => !s.canReachTarget).length;

  return (
    <div className="space-y-5">
      <section className="ink-card tape-strip p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 font-hand text-2xl font-bold text-ink">
              <GraduationCap className="h-5 w-5" />
              Exam Eligibility Predictor
            </h2>
            <p className="text-xs font-semibold text-muted">
              Set your last working day to see max reachable % and total skips left this semester.
            </p>
          </div>
          <TargetCriteriaButton
            targetPercent={targetPercent}
            onChangeTarget={onChangeTarget}
            compact
          />
        </div>

        <div className="mt-4 flex flex-wrap items-end gap-3">
          <div>
            <label className="text-[11px] font-extrabold uppercase tracking-wider text-muted">
              Last Working Day
            </label>
            <input
              type="date"
              min={today}
              value={endDate}
              onChange={(e) => handleDateChange(e.target.value)}
              className="mt-1 block rounded-lg border-2 border-ink bg-white px-3 py-1.5 text-sm font-bold focus:outline-none focus:ring-2 focus:ring-highlight"
            />
          </div>
          <div className="flex flex-wrap gap-1.5">
            {[14, 30, 45, 60].map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => handleDateChange(addDaysISO(today, d))}
                className="rounded-lg border-2 border-ink/30 bg-white px-2.5 py-1.5 text-xs font-bold text-ink hover:border-ink hover:bg-highlight"
              >
                +{d}d
              </button>
            ))}
          </div>
          <label className="ml-auto flex cursor-pointer items-center gap-2 rounded-lg border-2 border-ink/30 bg-[#faf9f4] px-3 py-1.5 text-xs font-bold text-ink">
            <input
              type="checkbox"
              checked={includeSaturday}
              onChange={(e) => onToggleSaturday(e.target.checked)}
              className="h-4 w-4 accent-[#1d1f21]"
            />
            <span>Include Saturdays</span>
          </label>
        </div>

        {/* Summary banner */}
        <div
          className={`mt-4 flex flex-col gap-2 rounded-xl border-2 border-ink p-3.5 sm:flex-row sm:items-center sm:justify-between ${
            unreachableCount > 0 ? 'bg-coral-soft text-coral-deep' : 'bg-mint-soft text-mint-deep'
          }`}
        >
          <div className="flex items-start gap-2.5">
            {unreachableCount > 0 ? (
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" />
            ) : (
              <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0" />
            )}
            <div>
              <p className="font-hand text-xl font-bold leading-snug">
                {unreachableCount > 0
                  ? `${unreachableCount} subject${unreachableCount === 1 ? '' : 's'} cannot reach target even with 100% attendance`
                  : `All subjects can meet target by ${formatDateShort(result.endDate)}`}
              </p>
              <p className="text-xs font-semibold opacity-90">
                {result.workingDaysLeft} working days · {result.totalRemainingUnits} remaining units
                {result.holidaysExcluded > 0 ? ` (${result.holidaysExcluded} holidays excluded)` : ''}
              </p>
            </div>
          </div>
          <div className="shrink-0 rounded-lg border-2 border-ink bg-white px-3 py-1.5 text-center text-ink">
            <p className="font-marker text-2xl font-bold leading-none">
              {result.overallCanReach ? result.overallSkipsLeft : '0'}
            </p>
            <p className="text-[10px] font-extrabold uppercase tracking-wider text-muted">
              Sem Skips Left
            </p>
          </div>
        </div>
      </section>

      {/* Per-subject breakdown */}
      {result.subjects.length === 0 ? (
        <div className="ink-card p-8 text-center text-xs font-semibold text-muted">
          Add subjects and your weekly timetable to calculate exam eligibility.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {result.subjects.map((row) => {
            const c = COLOR_STYLES[row.subject.color];
            const w = Math.max(1, row.subject.weight ?? 1);
            return (
              <div
                key={row.subject.id}
                className={`ink-card min-w-0 p-4 ${
                  row.canReachTarget ? 'bg-white' : 'bg-coral-soft/60'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`rounded border border-ink/40 px-1.5 py-0.5 font-hand text-xs font-bold ${c.bg} ${c.text}`}
                      >
                        {row.subject.code}
                      </span>
                      {w > 1 && (
                        <span className="rounded border border-ink/40 bg-highlight px-1.5 py-0.5 text-[10px] font-extrabold text-ink">
                          {w}x
                        </span>
                      )}
                      <span className="truncate text-xs font-bold text-ink">
                        {row.subject.name}
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] font-semibold text-muted">
                      Now {formatPct(row.currentPct)} · {row.remainingUnits} units left · Target {row.targetPct}%
                    </p>
                  </div>

                  <div className="shrink-0 text-right">
                    <p
                      className={`font-marker text-2xl font-bold leading-none ${
                        row.canReachTarget ? 'text-mint-deep' : 'text-coral-deep'
                      }`}
                    >
                      {formatPct(row.maxFinalPct)}
                    </p>
                    <p className="text-[9px] font-bold uppercase text-muted">Max %</p>
                  </div>
                </div>

                <div className="mt-3 flex items-center justify-between border-t border-dashed border-ink/20 pt-2.5 text-xs font-bold">
                  {row.remainingUnits === 0 ? (
                    <span className="text-muted">No classes left before deadline</span>
                  ) : !row.canReachTarget ? (
                    <span className="text-coral-deep">
                      Max {formatPct(row.maxFinalPct)} — consider Medical/OD
                    </span>
                  ) : (
                    <>
                      <span className="text-ink">
                        Must attend: <span className="text-sky-deep">{row.mustAttendUnits}</span> / {row.remainingUnits}
                      </span>
                      <span className="rounded-md border border-ink bg-mint px-2 py-0.5 text-[11px] font-extrabold text-mint-deep">
                        {row.skipsLeftUnits} skips left
                      </span>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
