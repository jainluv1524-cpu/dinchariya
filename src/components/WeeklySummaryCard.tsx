import React, { useMemo } from 'react';
import { ArrowDownRight, ArrowUpRight, CalendarClock, Minus, TrendingDown, TrendingUp } from 'lucide-react';
import { AttendanceLog, Holiday, Subject, TimetableEntry } from '../types';
import {
  COLOR_STYLES,
  calculateWeeklySummary,
  formatDateShort,
  formatPct,
} from '../utils/attendance';

interface WeeklySummaryCardProps {
  subjects: Subject[];
  logs: AttendanceLog[];
  timetable: TimetableEntry[];
  holidays?: Holiday[];
  targetPercent: number;
}

export const WeeklySummaryCard: React.FC<WeeklySummaryCardProps> = ({
  subjects,
  logs,
  timetable,
  holidays = [],
  targetPercent,
}) => {
  const summary = useMemo(
    () =>
      calculateWeeklySummary({
        subjects,
        logs,
        timetable,
        holidays,
        targetPercent,
      }),
    [subjects, logs, timetable, holidays, targetPercent]
  );

  const hasWeekActivity =
    summary.attendedThisWeek + summary.absentThisWeek + summary.cancelledThisWeek > 0;

  return (
    <div className="space-y-5">
      {/* Top 4 KPI Tiles */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="ink-card min-w-0 p-4 text-center">
          <p className="font-marker text-4xl font-bold text-mint-deep">
            {summary.attendedThisWeek}
          </p>
          <p className="mt-1 text-[11px] font-extrabold uppercase tracking-wider text-muted">
            Attended (7d)
          </p>
        </div>

        <div className="ink-card min-w-0 p-4 text-center">
          <p className="font-marker text-4xl font-bold text-coral-deep">
            {summary.absentThisWeek}
          </p>
          <p className="mt-1 text-[11px] font-extrabold uppercase tracking-wider text-muted">
            Missed (7d)
          </p>
        </div>

        <div className="ink-card min-w-0 p-4 text-center">
          <p
            className={`font-marker text-4xl font-bold ${
              summary.overallDeltaPct > 0
                ? 'text-mint-deep'
                : summary.overallDeltaPct < 0
                  ? 'text-coral-deep'
                  : 'text-ink'
            }`}
          >
            {summary.overallDeltaPct > 0
              ? `+${summary.overallDeltaPct}%`
              : `${summary.overallDeltaPct}%`}
          </p>
          <p className="mt-1 text-[11px] font-extrabold uppercase tracking-wider text-muted">
            Net Change
          </p>
        </div>

        <div className="ink-card min-w-0 bg-highlight/40 p-4 text-center">
          <p className="font-marker text-4xl font-bold text-ink">
            {summary.overallCanSkipNextWeek}
          </p>
          <p className="mt-1 text-[11px] font-extrabold uppercase tracking-wider text-ink/75">
            Skips Next Week
          </p>
        </div>
      </div>

      {/* Improved vs Dropped */}
      <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
        <section className="ink-card min-w-0 p-4 sm:p-5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="flex items-center gap-1.5 font-hand text-2xl font-bold text-mint-deep">
              <TrendingUp className="h-5 w-5" />
              Improved This Week
            </h3>
            <span className="rounded-md border border-ink/30 bg-mint px-2 py-0.5 text-[11px] font-extrabold text-mint-deep">
              {summary.improved.length}
            </span>
          </div>

          {summary.improved.length === 0 ? (
            <div className="mt-4 rounded-xl border-2 border-dashed border-ink/20 bg-[#faf9f4] px-4 py-6 text-center text-xs font-semibold text-muted">
              {hasWeekActivity
                ? 'No subjects gained percentage this week.'
                : 'Log classes this week to track improvements.'}
            </div>
          ) : (
            <div className="mt-3 space-y-2">
              {summary.improved.map((s) => {
                const c = COLOR_STYLES[s.subject.color];
                return (
                  <div
                    key={s.subject.id}
                    className="flex items-center justify-between gap-2 rounded-xl border-2 border-ink bg-mint-soft px-3 py-2.5"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span
                          className={`rounded border border-ink/40 px-1.5 py-0.5 font-hand text-xs font-bold ${c.bg} ${c.text}`}
                        >
                          {s.subject.code}
                        </span>
                        <span className="truncate text-xs font-bold text-ink">
                          {s.subject.name}
                        </span>
                      </div>
                      <p className="mt-0.5 text-[11px] font-semibold text-muted">
                        {formatPct(s.beforePct)} → {formatPct(s.currentPct)} · +{s.weekPresent}P / {s.weekAbsent}A
                      </p>
                    </div>
                    <span className="inline-flex shrink-0 items-center gap-0.5 rounded-lg border-2 border-ink bg-mint px-2 py-1 text-xs font-extrabold text-mint-deep">
                      <ArrowUpRight className="h-3.5 w-3.5" />+{s.deltaPct}%
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        <section className="ink-card min-w-0 p-4 sm:p-5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="flex items-center gap-1.5 font-hand text-2xl font-bold text-coral-deep">
              <TrendingDown className="h-5 w-5" />
              Dropped This Week
            </h3>
            <span className="rounded-md border border-ink/30 bg-coral px-2 py-0.5 text-[11px] font-extrabold text-coral-deep">
              {summary.dropped.length}
            </span>
          </div>

          {summary.dropped.length === 0 ? (
            <div className="mt-4 rounded-xl border-2 border-dashed border-ink/20 bg-[#faf9f4] px-4 py-6 text-center text-xs font-semibold text-muted">
              No subjects dropped in the last 7 days.
            </div>
          ) : (
            <div className="mt-3 space-y-2">
              {summary.dropped.map((s) => {
                const c = COLOR_STYLES[s.subject.color];
                return (
                  <div
                    key={s.subject.id}
                    className="flex items-center justify-between gap-2 rounded-xl border-2 border-ink bg-coral-soft px-3 py-2.5"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span
                          className={`rounded border border-ink/40 px-1.5 py-0.5 font-hand text-xs font-bold ${c.bg} ${c.text}`}
                        >
                          {s.subject.code}
                        </span>
                        <span className="truncate text-xs font-bold text-ink">
                          {s.subject.name}
                        </span>
                      </div>
                      <p className="mt-0.5 text-[11px] font-semibold text-muted">
                        {formatPct(s.beforePct)} → {formatPct(s.currentPct)} · +{s.weekPresent}P / {s.weekAbsent}A
                      </p>
                    </div>
                    <span className="inline-flex shrink-0 items-center gap-0.5 rounded-lg border-2 border-ink bg-coral px-2 py-1 text-xs font-extrabold text-coral-deep">
                      <ArrowDownRight className="h-3.5 w-3.5" />
                      {s.deltaPct}%
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* Next Week Skip Budget */}
      <section className="ink-card tape-strip min-w-0 p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="flex items-center gap-1.5 font-hand text-2xl font-bold text-ink">
              <CalendarClock className="h-5 w-5" />
              Next Week Skip Budget
            </h3>
            <p className="text-xs font-semibold text-muted">
              {formatDateShort(summary.nextWeekStartISO)} – {formatDateShort(summary.nextWeekEndISO)} ·{' '}
              {summary.nextWeekTotalClasses} scheduled{' '}
              {summary.nextWeekTotalClasses === 1 ? 'class' : 'classes'}
              {summary.nextWeekHolidaysExcluded > 0
                ? ` (${summary.nextWeekHolidaysExcluded} holiday${summary.nextWeekHolidaysExcluded === 1 ? '' : 's'} excluded)`
                : ''}
            </p>
          </div>
          <span className="rounded-lg border-2 border-ink bg-highlight px-3 py-1 text-xs font-extrabold text-ink shadow-ink-sm">
            Overall: can skip {summary.overallCanSkipNextWeek} / {summary.nextWeekTotalClasses}
          </span>
        </div>

        {summary.nextWeekBudget.length === 0 ? (
          <div className="mt-4 rounded-xl border-2 border-dashed border-ink/20 bg-[#faf9f4] px-4 py-6 text-center text-xs font-semibold text-muted">
            Add subjects and your timetable to see how many classes you can skip next week.
          </div>
        ) : (
          <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {summary.nextWeekBudget.map((s) => {
              const c = COLOR_STYLES[s.subject.color];
              const isDanger = s.totalMustAttend > 0;
              return (
                <div
                  key={s.subject.id}
                  className="flex items-center justify-between gap-3 rounded-xl border-2 border-ink bg-white px-3.5 py-3"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span
                        className={`rounded border border-ink/40 px-1.5 py-0.5 font-hand text-xs font-bold ${c.bg} ${c.text}`}
                      >
                        {s.subject.code}
                      </span>
                      <span className="truncate text-xs font-bold text-ink">
                        {formatPct(s.currentPct)}
                      </span>
                    </div>
                    <p className="mt-0.5 text-[11px] font-semibold text-muted">
                      {s.nextWeekClasses} next week · Target {s.targetPct}%
                    </p>
                  </div>

                  {s.nextWeekClasses === 0 ? (
                    <span className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-ink/25 bg-[#f3f2ea] px-2.5 py-1 text-[11px] font-bold text-muted">
                      <Minus className="h-3 w-3" />
                      No class
                    </span>
                  ) : isDanger ? (
                    <span className="shrink-0 rounded-lg border-2 border-ink bg-coral px-2.5 py-1 text-[11px] font-extrabold text-coral-deep">
                      Attend {s.mustAttendNextWeek}/{s.nextWeekClasses}
                    </span>
                  ) : (
                    <span className="shrink-0 rounded-lg border-2 border-ink bg-mint px-2.5 py-1 text-[11px] font-extrabold text-mint-deep">
                      Skip up to {s.canSkipNextWeek}
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
