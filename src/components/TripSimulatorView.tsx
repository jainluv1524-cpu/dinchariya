import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  CalendarRange,
  Plus,
  Trash2,
} from 'lucide-react';
import { Holiday, Subject, TimetableEntry } from '../types';
import {
  COLOR_STYLES,
  addDaysISO,
  formatDateShort,
  formatDateWithDay,
  formatPct,
  getTodayISO,
  simulateTrip,
} from '../utils/attendance';
import { TargetCriteriaButton } from './TargetCriteriaButton';
import { ExamPredictorCard } from './ExamPredictorCard';

interface TripSimulatorViewProps {
  subjects: Subject[];
  timetable: TimetableEntry[];
  holidays?: Holiday[];
  targetPercent: number;
  includeSaturday: boolean;
  onChangeTarget: (nextTarget: number) => void;
  onToggleSaturday: (val: boolean) => void;
  onAddHoliday?: (date: string, label: string) => void;
  onDeleteHoliday?: (holidayId: string) => void;
}

export const TripSimulatorView: React.FC<TripSimulatorViewProps> = ({
  subjects,
  timetable,
  holidays = [],
  targetPercent,
  includeSaturday,
  onChangeTarget,
  onToggleSaturday,
  onAddHoliday,
  onDeleteHoliday,
}) => {
  const today = getTodayISO();
  const [startDate, setStartDate] = useState(today);
  const [endDate, setEndDate] = useState(() => addDaysISO(today, 3)); // default: 4 days
  const [subjectFilterId, setSubjectFilterId] = useState<string | 'ALL'>('ALL');
  const [excludedDates, setExcludedDates] = useState<Set<string>>(() => new Set());
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [holDate, setHolDate] = useState('');
  const [holLabel, setHolLabel] = useState('');
  const [subTab, setSubTab] = useState<'trip' | 'exam'>('trip');

  const holidayMap = useMemo(
    () => new Map(holidays.map((h) => [h.date, h.label])),
    [holidays]
  );

  const applyPreset = (numDays: number) => {
    setStartDate(today);
    setEndDate(addDaysISO(today, numDays - 1));
    setExcludedDates(new Set());
    setHoverIdx(null);
  };

  const toggleDate = (iso: string) => {
    setExcludedDates((prev) => {
      const next = new Set(prev);
      if (next.has(iso)) next.delete(iso);
      else next.add(iso);
      return next;
    });
  };

  const sim = useMemo(
    () =>
      simulateTrip({
        startDate,
        endDate: endDate >= startDate ? endDate : startDate,
        subjects,
        timetable,
        includeSaturday,
        excludedDates,
        holidayDates: holidayMap,
        subjectFilterId,
        defaultTargetPercent: targetPercent,
      }),
    [
      startDate,
      endDate,
      subjects,
      timetable,
      includeSaturday,
      excludedDates,
      holidayMap,
      subjectFilterId,
      targetPercent,
    ]
  );

  // Build chart data points: index 0 = "Before Trip", then each day
  const chartPoints = useMemo(() => {
    const pts = [
      {
        label: 'Now',
        dateLabel: 'Before Trip',
        pct: sim.startPct,
        missedToday: 0,
        ratio: `${sim.startPresent}/${sim.startTotal}`,
      },
    ];
    sim.days.forEach((d) => {
      pts.push({
        label: d.dayName,
        dateLabel: formatDateShort(d.date),
        pct: d.projectedPct,
        missedToday: d.isExcluded ? 0 : d.classCount,
        ratio: `${d.projectedPresent}/${d.projectedTotal}`,
      });
    });
    return pts;
  }, [sim]);

  // SVG chart dimensions
  const W = 680;
  const H = 250;
  const PAD = { top: 28, right: 28, bottom: 42, left: 46 };
  const plotW = W - PAD.left - PAD.right;
  const plotH = H - PAD.top - PAD.bottom;

  const allVals = [...chartPoints.map((p) => p.pct), targetPercent];
  const minY = Math.max(0, Math.floor((Math.min(...allVals) - 8) / 5) * 5);
  const maxY = Math.min(100, Math.ceil((Math.max(...allVals) + 6) / 5) * 5);
  const rangeY = Math.max(10, maxY - minY);

  const getX = (idx: number) =>
    chartPoints.length <= 1
      ? PAD.left + plotW / 2
      : PAD.left + (idx / (chartPoints.length - 1)) * plotW;

  const getY = (val: number) => PAD.top + ((maxY - val) / rangeY) * plotH;

  const targetY = getY(targetPercent);

  const pathD = chartPoints
    .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${getX(i).toFixed(1)} ${getY(pt.pct).toFixed(1)}`)
    .join(' ');

  const areaD = `${pathD} L ${getX(chartPoints.length - 1).toFixed(1)} ${(
    PAD.top + plotH
  ).toFixed(1)} L ${getX(0).toFixed(1)} ${(PAD.top + plotH).toFixed(1)} Z`;

  const yTicks = useMemo(() => {
    const step = rangeY > 35 ? 10 : 5;
    const ticks: number[] = [];
    for (let v = minY; v <= maxY; v += step) ticks.push(v);
    if (!ticks.includes(targetPercent) && targetPercent >= minY && targetPercent <= maxY) {
      ticks.push(targetPercent);
    }
    return ticks.sort((a, b) => a - b);
  }, [minY, maxY, rangeY, targetPercent]);

  const tripDaysCount = sim.days.length;
  const dropsBelowTarget = sim.endPct < targetPercent;
  const dropDelta = sim.endPct - sim.startPct;
  const activePoint = hoverIdx !== null ? chartPoints[hoverIdx] : null;
  const chartKey = `${startDate}-${endDate}-${subjectFilterId}-${sim.totalMissed}-${targetPercent}`;

  // Split curve coloring via SVG linearGradient aligned to targetY!
  const targetStopPct = Math.min(100, Math.max(0, ((targetY - PAD.top) / plotH) * 100));

  const subjectMap = useMemo(() => {
    const map = new Map<string, Subject>();
    subjects.forEach((s) => map.set(s.id, s));
    return map;
  }, [subjects]);

  return (
    <div className="space-y-6">
      {/* Dramatic Trip Simulator Banner (inspired by the video's "sabse khatarnak: TRIP SIMULATOR") */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex flex-col items-start">
          <h1 className="font-hand text-3xl font-bold text-ink sm:text-4xl">
            Trip Simulator
          </h1>
          <p className="text-xs font-semibold text-muted">
            Project attendance impact across a selected date range.
          </p>
        </div>

        {/* Mode switcher + Target + Preset pills */}
        <div className="flex flex-wrap items-center gap-1.5">
          <div className="inline-flex rounded-xl border-2 border-ink bg-note p-0.5 shadow-ink-sm">
            <button
              type="button"
              onClick={() => setSubTab('trip')}
              className={`rounded-lg px-3 py-1 text-xs font-extrabold transition-colors ${
                subTab === 'trip' ? 'bg-highlight text-ink' : 'text-muted hover:text-ink'
              }`}
            >
              Trip Planner
            </button>
            <button
              type="button"
              onClick={() => setSubTab('exam')}
              className={`rounded-lg px-3 py-1 text-xs font-extrabold transition-colors ${
                subTab === 'exam' ? 'bg-highlight text-ink' : 'text-muted hover:text-ink'
              }`}
            >
              Exam Predictor
            </button>
          </div>
          {subTab === 'trip' && (
            <>
              <TargetCriteriaButton
                targetPercent={targetPercent}
                onChangeTarget={onChangeTarget}
                align="left"
              />
              {[
                { label: '2 days', days: 2 },
                { label: '4 days', days: 4 },
                { label: '7 days', days: 7 },
                { label: '10 days', days: 10 },
              ].map((preset) => (
                <button
                  key={preset.days}
                  type="button"
                  onClick={() => applyPreset(preset.days)}
                  className={`ink-btn px-3 py-1.5 text-xs font-extrabold ${
                    tripDaysCount === preset.days && startDate === today
                      ? 'bg-highlight text-ink'
                      : 'bg-white text-ink'
                  }`}
                >
                  {preset.label}
                </button>
              ))}
            </>
          )}
        </div>
      </div>

      {subTab === 'exam' ? (
        <ExamPredictorCard
          subjects={subjects}
          timetable={timetable}
          holidays={holidays}
          includeSaturday={includeSaturday}
          targetPercent={targetPercent}
          onChangeTarget={onChangeTarget}
          onToggleSaturday={onToggleSaturday}
        />
      ) : (
        <>

      {/* Controls Card */}
      <section className="ink-card p-5">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label className="text-xs font-bold uppercase tracking-wider text-muted">
              From Date
            </label>
            <input
              type="date"
              value={startDate}
              onChange={(e) => {
                const next = e.target.value;
                setStartDate(next);
                if (endDate < next) setEndDate(next);
              }}
              className="mt-1 w-full rounded-lg border-2 border-ink bg-white px-3 py-2 text-sm font-bold"
            />
          </div>

          <div>
            <label className="text-xs font-bold uppercase tracking-wider text-muted">
              To Date
            </label>
            <input
              type="date"
              min={startDate}
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="mt-1 w-full rounded-lg border-2 border-ink bg-white px-3 py-2 text-sm font-bold"
            />
          </div>

          <div>
            <label className="text-xs font-bold uppercase tracking-wider text-muted">
              Inspect Subject
            </label>
            <select
              value={subjectFilterId}
              onChange={(e) => setSubjectFilterId(e.target.value)}
              className="mt-1 w-full rounded-lg border-2 border-ink bg-white px-3 py-2 text-sm font-bold"
            >
              <option value="ALL">All Subjects (Overall)</option>
              {subjects.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.code} — {s.name}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-col justify-end">
            <label className="flex cursor-pointer items-center gap-2.5 rounded-lg border-2 border-ink bg-[#f8f6e8] px-3 py-2 text-xs font-extrabold text-ink">
              <input
                type="checkbox"
                checked={includeSaturday}
                onChange={(e) => onToggleSaturday(e.target.checked)}
                className="h-4 w-4 accent-[#1d1f21]"
              />
              <span>Include Saturday classes</span>
            </label>
          </div>
        </div>
      </section>

      {/* Main Chart + Verdict Card (straight out of the video!) */}
      <section className="ink-card tape-strip p-5">
        {/* Big Before → After headline */}
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-muted">
              Projected impact ({tripDaysCount} {tripDaysCount === 1 ? 'day' : 'days'})
            </p>
            <div className="mt-1 flex flex-wrap items-baseline gap-x-2.5 gap-y-1 sm:gap-3">
              <span className="font-marker text-3xl font-bold text-muted sm:text-5xl">
                {formatPct(sim.startPct)}
              </span>
              <span className="font-hand text-xl font-bold text-ink sm:text-2xl">→</span>
              <span
                className={`font-marker text-5xl font-bold leading-none sm:text-7xl ${
                  dropsBelowTarget ? 'text-coral-deep' : 'text-mint-deep'
                }`}
              >
                {formatPct(sim.endPct)}
              </span>
              <span
                className={`rounded-full border-2 border-ink px-2.5 py-0.5 text-xs font-extrabold ${
                  dropsBelowTarget ? 'bg-coral text-coral-deep' : 'bg-mint text-mint-deep'
                }`}
              >
                {dropDelta.toFixed(1)}% drop
              </span>
            </div>
          </div>

          <div className="flex flex-col items-start gap-1 sm:items-end">
            <div
              className={`inline-flex items-center gap-1.5 rounded-lg border-2 border-ink px-3 py-1.5 text-xs font-extrabold ${
                dropsBelowTarget ? 'bg-coral text-coral-deep' : 'bg-mint text-mint-deep'
              }`}
            >
              {dropsBelowTarget ? (
                <>
                  <AlertTriangle className="h-4 w-4" />
                  <span>Drops below {targetPercent}% target</span>
                </>
              ) : (
                <>
                  <CheckCircle2 className="h-4 w-4" />
                  <span>Stays above {targetPercent}% target</span>
                </>
              )}
            </div>
            <p className="text-xs font-semibold text-muted">
              {sim.totalMissed} classes missed ({sim.startPresent}/{sim.startTotal} →{' '}
              {sim.endPresent}/{sim.endTotal})
            </p>
          </div>
        </div>

        {/* Custom Notebook-Style Animated SVG Graph */}
        <div className="relative mt-5 overflow-hidden rounded-xl border-2 border-ink/25 bg-[#fffef8] p-2 sm:p-4">
          {activePoint && (
            <div className="absolute right-3 top-3 z-10 rounded-lg border-2 border-ink bg-highlight px-3 py-1.5 text-xs shadow-ink-sm">
              <p className="font-extrabold text-ink">
                {activePoint.dateLabel} ({activePoint.label})
              </p>
              <p className="font-bold">
                {formatPct(activePoint.pct)} · {activePoint.ratio}
              </p>
              {activePoint.missedToday > 0 && (
                <p className="text-[10px] font-bold text-coral-deep">
                  -{activePoint.missedToday} classes missed
                </p>
              )}
            </div>
          )}

          <svg
            key={chartKey}
            viewBox={`0 0 ${W} ${H}`}
            className="h-auto w-full select-none"
            role="img"
            aria-label="Projected attendance line chart during trip"
          >
            <defs>
              <linearGradient
                id="tripStrokeGrad"
                x1="0"
                y1={PAD.top}
                x2="0"
                y2={PAD.top + plotH}
                gradientUnits="userSpaceOnUse"
              >
                <stop offset={`${targetStopPct}%`} stopColor="#16803c" />
                <stop offset={`${targetStopPct}%`} stopColor="#d13127" />
              </linearGradient>
              <linearGradient id="tripFillGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#16803c" stopOpacity="0.14" />
                <stop offset={`${targetStopPct}%`} stopColor="#d13127" stopOpacity="0.06" />
                <stop offset="100%" stopColor="#d13127" stopOpacity="0.16" />
              </linearGradient>
            </defs>

            {/* Horizontal ruled grid lines */}
            {yTicks.map((tick) => {
              const y = getY(tick);
              const isTarget = tick === targetPercent;
              return (
                <g key={tick}>
                  <line
                    x1={PAD.left}
                    y1={y}
                    x2={W - PAD.right}
                    y2={y}
                    stroke={isTarget ? '#1d1f21' : '#d8dacb'}
                    strokeWidth={isTarget ? 2.2 : 1}
                    strokeDasharray={isTarget ? '6 4' : undefined}
                  />
                  <text
                    x={PAD.left - 8}
                    y={y + 4}
                    textAnchor="end"
                    fontSize="11"
                    fontWeight={isTarget ? '800' : '600'}
                    fill={isTarget ? '#1d1f21' : '#6c7075'}
                  >
                    {tick}%
                  </text>
                </g>
              );
            })}

            {/* Target label tag on left side of the line */}
            {targetPercent >= minY && targetPercent <= maxY && (
              <g>
                <rect
                  x={PAD.left + 6}
                  y={targetY - 19}
                  width={68}
                  height={16}
                  rx={4}
                  fill="#1d1f21"
                />
                <text
                  x={PAD.left + 40}
                  y={targetY - 7.5}
                  textAnchor="middle"
                  fontSize="10"
                  fontWeight="700"
                  fill="#f7d84a"
                >
                  {targetPercent}% line
                </text>
              </g>
            )}

            {/* Shaded area */}
            <path d={areaD} fill="url(#tripFillGrad)" />

            {/* Animated pen curve */}
            <path
              d={pathD}
              fill="none"
              stroke="url(#tripStrokeGrad)"
              strokeWidth="4.5"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="animate-draw-curve"
            />

            {/* Data point markers */}
            {chartPoints.map((pt, idx) => {
              const cx = getX(idx);
              const cy = getY(pt.pct);
              const isDanger = pt.pct < targetPercent;
              const isHovered = hoverIdx === idx;
              return (
                <g
                  key={`${pt.dateLabel}-${idx}`}
                  className="cursor-pointer"
                  onMouseEnter={() => setHoverIdx(idx)}
                  onMouseLeave={() => setHoverIdx(null)}
                  onClick={() => setHoverIdx(hoverIdx === idx ? null : idx)}
                >
                  <circle cx={cx} cy={cy} r={14} fill="transparent" />
                  <circle
                    cx={cx}
                    cy={cy}
                    r={isHovered ? 7.5 : 5}
                    fill={isDanger ? '#d13127' : '#16803c'}
                    stroke="#fffef9"
                    strokeWidth="2.5"
                  />
                  {/* X axis labels */}
                  {(chartPoints.length <= 10 || idx % 2 === 0 || idx === chartPoints.length - 1) && (
                    <>
                      <text
                        x={cx}
                        y={H - 22}
                        textAnchor="middle"
                        fontSize="11"
                        fontWeight="700"
                        fill="#1d1f21"
                      >
                        {pt.label}
                      </text>
                      <text
                        x={cx}
                        y={H - 8}
                        textAnchor="middle"
                        fontSize="9.5"
                        fontWeight="600"
                        fill="#6c7075"
                      >
                        {idx === 0 ? 'Start' : pt.dateLabel}
                      </text>
                    </>
                  )}
                </g>
              );
            })}
          </svg>
        </div>
      </section>

      {/* Bottom split: Day-by-Day Toggle + Subject Recovery Plan */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Day-by-Day Breakdown */}
        <section className="ink-card min-w-0 p-4 sm:p-5 lg:col-span-6">
          <div className="flex items-center gap-2">
            <CalendarRange className="h-4 w-4 text-ink" />
            <h3 className="font-hand text-2xl font-bold text-ink">Day-by-Day Impact</h3>
          </div>
          <p className="text-xs text-muted">
            Uncheck a day if you&apos;ll attend it (e.g., catch an evening train instead).
          </p>

          <div className="mt-4 max-h-[360px] space-y-2 overflow-y-auto pr-1">
            {sim.days.map((day) => {
              const isSunday = day.dayName === 'Sun';
              const isSatOff = day.dayName === 'Sat' && !includeSaturday;
              const userSkipped = excludedDates.has(day.date);

              return (
                <div
                  key={day.date}
                  className={`flex items-center justify-between gap-3 rounded-xl border-2 p-3 transition-all ${
                    isSunday || isSatOff
                      ? 'border-dashed border-ink/20 bg-black/[0.03] opacity-70'
                      : userSkipped
                        ? 'border-ink/30 bg-mint-soft'
                        : 'border-ink bg-white'
                  }`}
                >
                  <div className="flex items-start gap-2.5">
                    {!isSunday && !isSatOff && day.entries.length > 0 && (
                      <input
                        type="checkbox"
                        checked={!userSkipped}
                        onChange={() => toggleDate(day.date)}
                        className="mt-1 h-4 w-4 cursor-pointer accent-[#cf2f25]"
                        title="Check if missing this day"
                      />
                    )}
                    <div>
                      <p className="text-sm font-extrabold text-ink">
                        {formatDateWithDay(day.date)}
                      </p>
                      <div className="mt-1 flex flex-wrap gap-1">
                        {isSunday ? (
                          <span className="text-[11px] font-bold text-muted">
                            Sunday — Holiday
                          </span>
                        ) : day.holidayLabel ? (
                          <span className="rounded bg-[#fdf8d7] px-1.5 py-0.5 text-[11px] font-bold text-amber-800 border border-amber-500/50">
                            Holiday: {day.holidayLabel}
                          </span>
                        ) : isSatOff ? (
                          <span className="text-[11px] font-bold text-muted">
                            Saturday excluded
                          </span>
                        ) : day.entries.length === 0 ? (
                          <span className="text-[11px] font-bold text-muted">
                            No scheduled classes
                          </span>
                        ) : (
                          day.entries.map((e) => {
                            const sub = subjectMap.get(e.subjectId);
                            if (!sub) return null;
                            const c = COLOR_STYLES[sub.color];
                            return (
                              <span
                                key={e.id}
                                className={`rounded border border-ink/40 px-1.5 py-0.5 text-[10px] font-extrabold ${
                                  c.bg
                                } ${c.text} ${userSkipped ? 'line-through opacity-60' : ''}`}
                              >
                                {sub.code}
                              </span>
                            );
                          })
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="shrink-0 text-right">
                    <p
                      className={`font-marker text-2xl font-bold leading-none ${
                        day.projectedPct < targetPercent
                          ? 'text-coral-deep'
                          : 'text-mint-deep'
                      }`}
                    >
                      {formatPct(day.projectedPct)}
                    </p>
                    <p className="text-[10px] font-bold text-muted">
                      {day.isExcluded ? '0 missed' : `-${day.classCount} class`}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Subject Recovery Plan */}
        <section className="ink-card min-w-0 p-4 sm:p-5 lg:col-span-6">
          <h3 className="font-hand text-2xl font-bold text-ink">
            Subject-by-Subject Recovery Plan
          </h3>
          <p className="text-xs text-muted">
            Estimated attendance after projected absences.
          </p>

          <div className="mt-4 space-y-2.5">
            {sim.subjectImpacts
              .filter((x) => subjectFilterId === 'ALL' || x.subject.id === subjectFilterId)
              .map(({ subject, missed, beforePct, afterPct, afterVerdict }) => {
                const c = COLOR_STYLES[subject.color];
                const isDanger = afterPct < (subject.targetOverride ?? targetPercent);
                return (
                  <div
                    key={subject.id}
                    className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border-2 border-ink p-3 ${
                      isDanger ? 'bg-coral-soft' : 'bg-white'
                    }`}
                  >
                    <div className="flex items-center gap-2.5">
                      <span
                        className={`rounded-md border-2 border-ink px-2 py-0.5 font-hand text-base font-bold ${c.bg} ${c.text}`}
                      >
                        {subject.code}
                      </span>
                      <div>
                        <p className="text-xs font-extrabold text-ink">
                          {formatPct(beforePct)} →{' '}
                          <span className={isDanger ? 'text-coral-deep' : 'text-mint-deep'}>
                            {formatPct(afterPct)}
                          </span>
                        </p>
                        <p className="text-[11px] font-semibold text-muted">
                          {missed === 0 ? 'No classes missed' : `${missed} class missed`}
                        </p>
                      </div>
                    </div>

                    <span
                      className={`rounded-lg border border-ink px-2.5 py-1 text-[11px] font-extrabold ${
                        isDanger
                          ? 'bg-coral text-coral-deep'
                          : 'bg-mint text-mint-deep'
                      }`}
                    >
                      {isDanger
                        ? `Attend ${afterVerdict.mustAttend} after trip`
                        : `Safe (${afterVerdict.canBunk} bunk left)`}
                    </span>
                  </div>
                );
              })}
          </div>
        </section>
      </div>

      {/* Declared Holidays / Exam Breaks Panel */}
      {onAddHoliday && onDeleteHoliday && (
        <section className="ink-card p-5">
          <h3 className="font-hand text-2xl font-bold text-ink">
            Holidays &amp; Exam Breaks
          </h3>
          <p className="text-xs text-muted">
            Dates listed here are automatically excluded from trip simulations.
          </p>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!holDate) return;
              onAddHoliday(holDate, holLabel.trim() || 'Holiday');
              setHolDate('');
              setHolLabel('');
            }}
            className="mt-3 flex flex-col gap-2 sm:flex-row"
          >
            <input
              type="date"
              required
              value={holDate}
              onChange={(e) => setHolDate(e.target.value)}
              className="rounded-lg border-2 border-ink bg-white px-3 py-2 text-xs font-bold"
            />
            <input
              type="text"
              value={holLabel}
              onChange={(e) => setHolLabel(e.target.value)}
              placeholder="Holiday or exam break name"
              className="flex-1 rounded-lg border-2 border-ink bg-white px-3 py-2 text-xs font-semibold"
            />
            <button
              type="submit"
              className="ink-btn inline-flex items-center justify-center gap-1.5 bg-highlight px-4 py-2 text-xs font-extrabold text-ink"
            >
              <Plus className="h-3.5 w-3.5" />
              Add Date
            </button>
          </form>

          {holidays.length > 0 && (
            <div className="mt-3 flex flex-wrap gap-2">
              {holidays.map((h) => (
                <div
                  key={h.id}
                  className="inline-flex items-center gap-2 rounded-lg border-2 border-ink bg-[#fdf8d7] px-2.5 py-1 text-xs font-bold text-ink"
                >
                  <span>
                    {formatDateShort(h.date)} · {h.label}
                  </span>
                  <button
                    type="button"
                    onClick={() => onDeleteHoliday(h.id)}
                    className="text-muted hover:text-coral-deep"
                    aria-label={`Remove ${h.label}`}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      )}
        </>
      )}
    </div>
  );
};
