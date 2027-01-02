import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  Calendar,
  Check,
  Clock,
  Minus,
  PenLine,
  Plus,
  RotateCcw,
  Sparkles,
  X,
  ArrowRight,
} from 'lucide-react';
import {
  AbsenceReason,
  AttendanceLog,
  AttendanceStatus,
  AuthUser,
  DayOfWeek,
  Holiday,
  Subject,
  TabId,
  TimeSlot,
  TimetableEntry,
} from '../types';
import {
  COLOR_STYLES,
  DAY_FULL,
  DAYS,
  addDaysISO,
  calcPercentage,
  calculateBunkVerdict,
  calculateMedicalOdTotals,
  calculateStreak,
  formatDateShort,
  formatPct,
  formatTime12h,
  getCurrentDayOrMon,
  getDayOfWeekFromISO,
  getOverallTotals,
  getTodayISO,
} from '../utils/attendance';
import { TargetCriteriaButton } from './TargetCriteriaButton';
import { AttendanceCalendar } from './AttendanceCalendar';
import { WeeklySummaryCard } from './WeeklySummaryCard';

interface TodayDashboardProps {
  subjects: Subject[];
  timeSlots: TimeSlot[];
  timetable: TimetableEntry[];
  logs: AttendanceLog[];
  holidays?: Holiday[];
  targetPercent: number;
  studentName: string;
  user?: AuthUser | null;
  onMarkClass: (params: {
    subjectId: string;
    slotId: string;
    date: string;
    status: AttendanceStatus;
    reason?: AbsenceReason | null;
  }) => void;
  onUndoLog: (logId: string) => void;
  onMarkDayBulk: (
    date: string,
    status: AttendanceStatus,
    entries: { subjectId: string; slotId: string }[]
  ) => void;
  onClearDay: (date: string, slotIds?: string[]) => void;
  onChangeTarget: (nextTarget: number) => void;
  onNavigate: (tab: TabId) => void;
  onOpenShare: () => void;
}

export const TodayDashboard: React.FC<TodayDashboardProps> = ({
  subjects,
  timeSlots,
  timetable,
  logs,
  holidays = [],
  targetPercent,
  studentName,
  user,
  onMarkClass,
  onUndoLog,
  onMarkDayBulk,
  onClearDay,
  onChangeTarget,
  onNavigate,
  onOpenShare,
}) => {
  const todayISO = getTodayISO();
  const [viewMode, setViewMode] = useState<'today' | 'calendar' | 'weekly'>('today');
  const [selectedDay, setSelectedDay] = useState<DayOfWeek>(() => getCurrentDayOrMon());
  const [extraModalOpen, setExtraModalOpen] = useState(false);
  const [extraSubjectId, setExtraSubjectId] = useState<string>(subjects[0]?.id ?? '');
  const [extraStatus, setExtraStatus] = useState<AttendanceStatus>('present');

  // Quick Bunk Ki Maths scratchpad state (starts empty at 0 — no prefilled dummy numbers)
  const [calcPresent, setCalcPresent] = useState(0);
  const [calcTotal, setCalcTotal] = useState(0);
  const [calcSkip, setCalcSkip] = useState(1);

  const subjectMap = useMemo(() => {
    const map = new Map<string, Subject>();
    subjects.forEach((s) => map.set(s.id, s));
    return map;
  }, [subjects]);

  const slotMap = useMemo(() => {
    const map = new Map<string, TimeSlot>();
    timeSlots.forEach((s) => map.set(s.id, s));
    return map;
  }, [timeSlots]);

  const overall = useMemo(() => getOverallTotals(subjects), [subjects]);
  const overallVerdict = useMemo(
    () => calculateBunkVerdict(overall.present, overall.total, targetPercent),
    [overall, targetPercent]
  );
  const streakDays = useMemo(() => calculateStreak(logs), [logs]);
  const medOd = useMemo(() => calculateMedicalOdTotals(subjects, logs), [subjects, logs]);

  // "Don't Miss Tomorrow" priority strip (lowest-% class tomorrow, skipping Sundays/holidays)
  const tomorrowPriority = useMemo(() => {
    const tomorrowISO = addDaysISO(todayISO, 1);
    const tomorrowDow = getDayOfWeekFromISO(tomorrowISO);
    if (!tomorrowDow) return null;
    if (holidays.some((h) => h.date === tomorrowISO)) return null;

    const entries = timetable
      .filter((e) => e.day === tomorrowDow)
      .map((e) => {
        const sub = subjectMap.get(e.subjectId);
        if (!sub) return null;
        const pct = calcPercentage(sub.present, sub.total);
        const w = Math.max(1, sub.weight ?? 1);
        const dropPct = calcPercentage(sub.present, sub.total + w);
        const target = sub.targetOverride ?? targetPercent;
        const atRisk = sub.total > 0 && (pct < target || dropPct < target);
        return { entry: e, subject: sub, pct, dropPct, target, atRisk, weight: w };
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x))
      .sort((a, b) => a.pct - b.pct);

    return entries[0] ?? null;
  }, [todayISO, holidays, timetable, subjectMap, targetPercent]);

  // Determine which subjects are at or below target
  const dangerSubjects = useMemo(
    () =>
      subjects
        .map((s) => ({
          subject: s,
          verdict: calculateBunkVerdict(
            s.present,
            s.total,
            s.targetOverride ?? targetPercent
          ),
        }))
        .filter((x) => x.verdict.status === 'danger' || x.verdict.status === 'borderline')
        .sort((a, b) => a.verdict.percent - b.verdict.percent),
    [subjects, targetPercent]
  );

  // Classes scheduled for selectedDay sorted by start time (supports independent day-wise timings!)
  const dayClasses = useMemo(() => {
    return timetable
      .filter((entry) => entry.day === selectedDay)
      .map((entry) => {
        const fallback = slotMap.get(entry.slotId);
        const slot: TimeSlot | undefined =
          entry.start && entry.end
            ? {
                id: entry.slotId,
                start: entry.start,
                end: entry.end,
                label: entry.label || formatTime12h(entry.start),
              }
            : fallback;
        return {
          entry,
          slot,
          subject: subjectMap.get(entry.subjectId),
        };
      })
      .filter((item): item is { entry: TimetableEntry; slot: TimeSlot; subject: Subject } =>
        Boolean(item.slot && item.subject)
      )
      .sort((a, b) => a.slot.start.localeCompare(b.slot.start));
  }, [timetable, selectedDay, slotMap, subjectMap]);

  // Map today's logs for quick lookup
  const todayLogBySlot = useMemo(() => {
    const map = new Map<string, AttendanceLog>();
    logs
      .filter((l) => l.date === todayISO)
      .forEach((l) => map.set(l.slotId, l));
    return map;
  }, [logs, todayISO]);

  // Pick the first unmarked class for the hero "Did You Attend?" prompt
  const promptTarget = useMemo(() => {
    const unmarked = dayClasses.find((item) => !todayLogBySlot.has(item.entry.slotId));
    return unmarked ?? dayClasses[0] ?? null;
  }, [dayClasses, todayLogBySlot]);

  const markedCount = dayClasses.filter((c) => todayLogBySlot.has(c.entry.slotId)).length;

  // Scratchpad calculations
  const scratchCurrentPct = calcPercentage(calcPresent, calcTotal);
  const scratchAfterPct = calcPercentage(calcPresent, calcTotal + calcSkip);
  const scratchVerdict = calculateBunkVerdict(calcPresent, calcTotal, targetPercent);

  // Recent 5 logs
  const recentLogs = useMemo(
    () => [...logs].sort((a, b) => b.timestamp - a.timestamp).slice(0, 5),
    [logs]
  );

  const loadOverallIntoScratchpad = () => {
    setCalcPresent(overall.present);
    setCalcTotal(Math.max(overall.total, 1));
    setCalcSkip(1);
  };

  return (
    <div className="space-y-6">
      {/* Top greeting + quick stats row */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-bold uppercase tracking-wider text-muted">
            {[
              formatDateShort(todayISO),
              user?.rollNumber,
              user?.className
                ? `${user.className}${user.branch ? ` (${user.branch} Sem ${user.semester})` : ` (Sem ${user.semester})`}`
                : '',
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
          <h1 className="font-hand text-3xl font-bold leading-tight text-ink sm:text-4xl">
            {studentName || 'Dashboard'}
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
          <div className="inline-flex rounded-xl border-2 border-ink bg-note p-0.5 shadow-ink-sm">
            <button
              type="button"
              onClick={() => setViewMode('today')}
              className={`rounded-lg px-3 py-1 text-xs font-extrabold transition-colors ${
                viewMode === 'today' ? 'bg-highlight text-ink' : 'text-muted hover:text-ink'
              }`}
            >
              Today
            </button>
            <button
              type="button"
              onClick={() => setViewMode('calendar')}
              className={`rounded-lg px-3 py-1 text-xs font-extrabold transition-colors ${
                viewMode === 'calendar' ? 'bg-highlight text-ink' : 'text-muted hover:text-ink'
              }`}
            >
              Calendar
            </button>
            <button
              type="button"
              onClick={() => setViewMode('weekly')}
              className={`rounded-lg px-3 py-1 text-xs font-extrabold transition-colors ${
                viewMode === 'weekly' ? 'bg-highlight text-ink' : 'text-muted hover:text-ink'
              }`}
            >
              Weekly
            </button>
          </div>

          <button
            type="button"
            onClick={() => onNavigate('trip')}
            className="ink-btn inline-flex items-center gap-2 bg-note px-3.5 py-2 text-xs font-extrabold text-ink hover:bg-highlight"
          >
            <span>Trip Simulator</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {viewMode === 'weekly' ? (
        <WeeklySummaryCard
          subjects={subjects}
          logs={logs}
          timetable={timetable}
          holidays={holidays}
          targetPercent={targetPercent}
        />
      ) : viewMode === 'calendar' ? (
        <AttendanceCalendar
          subjects={subjects}
          timetable={timetable}
          logs={logs}
          holidays={holidays}
          onMarkClass={onMarkClass}
          onUndoLog={onUndoLog}
          onMarkDayBulk={onMarkDayBulk}
          onClearDay={onClearDay}
        />
      ) : (
      <>

      {/* Main grid: Hero Overall + "Did You Attend?" prompt */}
      <div className="grid grid-cols-1 items-stretch gap-5 lg:grid-cols-12">
        {/* Left: Did You Attend? 1-Tap Prompt */}
        <section className="ink-card tape-strip flex min-w-0 flex-col justify-between p-4 sm:p-5 lg:col-span-7">
          <div>
            <div className="flex items-center justify-between gap-2">
              <div className="inline-flex items-center gap-1.5 rounded-full border-2 border-ink bg-highlight px-2.5 py-0.5 text-xs font-extrabold">
                <Bell className="h-3.5 w-3.5" />
                <span>
                  {promptTarget && !todayLogBySlot.has(promptTarget.entry.slotId)
                    ? 'After-Class Prompt'
                    : 'Today Check-In'}
                </span>
              </div>
              <span className="font-hand text-sm font-bold text-muted">
                {markedCount}/{dayClasses.length} marked
              </span>
            </div>

            {promptTarget ? (
              <div className="mt-4">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`rounded-md border-2 border-ink px-2.5 py-0.5 text-xs font-extrabold ${
                      COLOR_STYLES[promptTarget.subject.color].bg
                    } ${COLOR_STYLES[promptTarget.subject.color].text}`}
                  >
                    {promptTarget.subject.code}
                  </span>
                  <span className="flex items-center gap-1 text-xs font-bold text-muted">
                    <Clock className="h-3.5 w-3.5" />
                    {selectedDay} · {promptTarget.slot.label}
                  </span>
                </div>

                <h2 className="mt-2 font-hand text-3xl font-bold tracking-tight text-ink sm:text-[34px]">
                  Did you attend{' '}
                  <span className="underline decoration-highlight decoration-4 underline-offset-4">
                    {promptTarget.subject.code}
                  </span>
                  ?
                </h2>
                <p className="mt-1 text-sm text-muted">
                  {promptTarget.subject.name} · Currently{' '}
                  <strong className="text-ink">
                    {promptTarget.subject.present}/{promptTarget.subject.total} (
                    {formatPct(
                      calcPercentage(
                        promptTarget.subject.present,
                        promptTarget.subject.total
                      )
                    )}
                    )
                  </strong>
                </p>

                {/* Big 1-tap Present / Absent buttons */}
                <div className="mt-5 grid grid-cols-12 gap-2 sm:gap-2.5">
                  <button
                    type="button"
                    onClick={() =>
                      onMarkClass({
                        subjectId: promptTarget.subject.id,
                        slotId: promptTarget.entry.slotId,
                        date: todayISO,
                        status: 'present',
                      })
                    }
                    className="ink-btn col-span-5 flex items-center justify-center gap-1.5 bg-mint px-2 py-3 font-hand text-xl font-bold text-mint-deep hover:bg-[#b5e9c9] sm:gap-2 sm:py-3.5 sm:text-2xl"
                  >
                    <Check className="h-4 w-4 shrink-0 stroke-[3] sm:h-5 sm:w-5" />
                    <span>Present</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onMarkClass({
                        subjectId: promptTarget.subject.id,
                        slotId: promptTarget.entry.slotId,
                        date: todayISO,
                        status: 'absent',
                      })
                    }
                    className="ink-btn col-span-5 flex items-center justify-center gap-1.5 bg-coral px-2 py-3 font-hand text-xl font-bold text-coral-deep hover:bg-[#f8beba] sm:gap-2 sm:py-3.5 sm:text-2xl"
                  >
                    <X className="h-4 w-4 shrink-0 stroke-[3] sm:h-5 sm:w-5" />
                    <span>Absent</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onMarkClass({
                        subjectId: promptTarget.subject.id,
                        slotId: promptTarget.entry.slotId,
                        date: todayISO,
                        status: 'cancelled',
                      })
                    }
                    className="ink-btn col-span-2 flex flex-col items-center justify-center bg-white px-0.5 py-2 text-[10px] font-extrabold leading-tight text-muted hover:bg-highlight/50 hover:text-ink"
                    title="Class cancelled / holiday"
                  >
                    <span>No</span>
                    <span>Class</span>
                  </button>
                </div>

                {/* Live impact preview */}
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-dashed border-ink/30 bg-[#f9f7eb] px-3 py-2 text-xs">
                  <span>
                    If <strong>Present</strong>:{' '}
                    <span className="font-bold text-mint-deep">
                      {formatPct(
                        calcPercentage(
                          promptTarget.subject.present + 1,
                          promptTarget.subject.total + 1
                        )
                      )}
                    </span>
                  </span>
                  <span className="text-muted">•</span>
                  <span>
                    If <strong>Absent</strong>:{' '}
                    <span className="font-bold text-coral-deep">
                      {formatPct(
                        calcPercentage(
                          promptTarget.subject.present,
                          promptTarget.subject.total + 1
                        )
                      )}
                    </span>
                  </span>
                </div>
              </div>
            ) : (
              <div className="mt-6 rounded-xl border-2 border-dashed border-ink/25 bg-[#f9f7eb] p-6 text-center">
                <p className="font-hand text-xl font-bold text-ink">
                  No classes scheduled on {DAY_FULL[selectedDay]}!
                </p>
                <p className="mt-1 text-xs text-muted">
                  Add classes in the Timetable tab or pick another day below.
                </p>
                <button
                  type="button"
                  onClick={() => onNavigate('timetable')}
                  className="ink-btn mt-3 bg-highlight px-4 py-1.5 text-xs font-extrabold"
                >
                  Open Timetable
                </button>
              </div>
            )}
          </div>
        </section>

        {/* Right: Overall Register Card */}
        <section className="ink-card flex min-w-0 flex-col justify-between p-4 sm:p-5 lg:col-span-5">
          <div>
            <div className="flex items-center justify-between">
              <span className="text-xs font-extrabold uppercase tracking-wider text-muted">
                Overall Attendance
              </span>
              <TargetCriteriaButton
                targetPercent={targetPercent}
                onChangeTarget={onChangeTarget}
                compact
              />
            </div>

            <div className="mt-2 flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <span
                className={`font-marker text-5xl font-bold leading-none sm:text-6xl ${
                  overallVerdict.status === 'danger'
                    ? 'text-coral-deep'
                    : overallVerdict.status === 'borderline'
                      ? 'text-amber-600'
                      : 'text-mint-deep'
                }`}
              >
                {formatPct(overallVerdict.percent)}
              </span>
              <span className="font-hand text-lg font-bold text-muted">
                {overall.present} / {overall.total} classes
              </span>
            </div>

            {/* Register progress bar with threshold marker */}
            <div className="relative mt-4">
              <div className="h-5 w-full overflow-hidden rounded-full border-2 border-ink bg-[#eceae0]">
                <div
                  className={`h-full transition-all duration-500 ${
                    overallVerdict.status === 'danger'
                      ? 'bg-[#e35449]'
                      : overallVerdict.status === 'borderline'
                        ? 'bg-[#eab308]'
                        : 'bg-[#28a85c]'
                  }`}
                  style={{ width: `${Math.min(100, Math.max(0, overallVerdict.percent))}%` }}
                />
              </div>
              {/* Target % line */}
              <div
                className="pointer-events-none absolute -top-1.5 bottom-[-6px] w-0.5 bg-ink"
                style={{ left: `${targetPercent}%` }}
              >
                <span className="absolute -top-4 left-1/2 -translate-x-1/2 whitespace-nowrap rounded bg-ink px-1 py-0.2 text-[9px] font-bold text-white">
                  {targetPercent}%
                </span>
              </div>
            </div>

            {/* Verdict card */}
            <div
              className={`mt-5 rounded-xl border-2 border-ink p-3 ${
                overallVerdict.status === 'danger'
                  ? 'bg-coral text-coral-deep'
                  : overallVerdict.status === 'borderline'
                    ? 'bg-highlight text-ink'
                    : overallVerdict.status === 'empty'
                      ? 'bg-[#f6f4e6] text-muted'
                      : 'bg-mint text-mint-deep'
              }`}
            >
              <p className="font-hand text-xl font-bold leading-snug">
                {overallVerdict.headline}
              </p>
              <p className="mt-0.5 text-xs font-semibold opacity-90">
                {overallVerdict.subtext}
              </p>
            </div>
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-dashed border-ink/20 pt-3 text-xs">
            <span className="font-semibold text-muted">
              {subjects.length} subjects
              {streakDays > 0 ? ` · ${streakDays}-day streak` : ''}
              {medOd.totalExcused > 0 ? ` · Med/OD: ${formatPct(medOd.adjustedPct)}` : ''}
            </span>
            <button
              type="button"
              onClick={() => onNavigate('subjects')}
              className="font-extrabold text-ink underline decoration-highlight decoration-2 underline-offset-2 hover:text-sky-deep"
            >
              View subjects →
            </button>
          </div>
        </section>
      </div>

      {/* Don't Miss Tomorrow Priority Strip */}
      {tomorrowPriority && (
        <section
          className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border-2 border-ink px-4 py-2.5 text-xs shadow-ink-sm ${
            tomorrowPriority.atRisk ? 'bg-[#fdf8d7]' : 'bg-mint-soft'
          }`}
        >
          <div className="flex min-w-0 items-center gap-2">
            <Clock
              className={`h-4 w-4 shrink-0 ${
                tomorrowPriority.atRisk ? 'text-amber-700' : 'text-mint-deep'
              }`}
            />
            <span className="font-semibold text-ink">
              {tomorrowPriority.atRisk ? (
                <>
                  <strong>Don&apos;t miss tomorrow:</strong> {tomorrowPriority.subject.code} (
                  {formatPct(tomorrowPriority.pct)})
                  {tomorrowPriority.entry.start ? ` at ${formatTime12h(tomorrowPriority.entry.start)}` : ''} — skipping drops it to{' '}
                  <strong className="text-coral-deep">{formatPct(tomorrowPriority.dropPct)}</strong>
                </>
              ) : (
                <>
                  <strong>Tomorrow looks safe:</strong> lowest class is {tomorrowPriority.subject.code} (
                  {formatPct(tomorrowPriority.pct)})
                  {tomorrowPriority.entry.start ? ` at ${formatTime12h(tomorrowPriority.entry.start)}` : ''}
                </>
              )}
            </span>
          </div>
          {tomorrowPriority.weight > 1 && (
            <span className="shrink-0 rounded border border-ink bg-highlight px-1.5 py-0.5 text-[10px] font-extrabold text-ink">
              {tomorrowPriority.weight}x units
            </span>
          )}
        </section>
      )}

      {/* 74% Squad Alert Banner (only shown if any subject is in danger/borderline) */}
      {dangerSubjects.length > 0 && (
        <section className="flex flex-col gap-3 rounded-xl border-2 border-ink bg-coral-soft p-4 shadow-ink-sm sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border-2 border-ink bg-coral text-coral-deep">
              <AlertTriangle className="h-5 w-5" />
            </div>
            <div>
              <p className="font-hand text-lg font-bold leading-tight text-coral-deep">
                {dangerSubjects[0].subject.code} is below target (
                {formatPct(dangerSubjects[0].verdict.percent)})
                {dangerSubjects.length > 1
                  ? ` · +${dangerSubjects.length - 1} more`
                  : ''}
              </p>
              <p className="text-xs font-medium text-ink/80">
                {dangerSubjects[0].verdict.headline}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onOpenShare}
            className="ink-btn shrink-0 bg-note px-3 py-1.5 text-xs font-extrabold text-ink hover:bg-highlight"
          >
            Share
          </button>
        </section>
      )}

      {/* Lower grid: Today's Timetable Timeline + Attendance Calculator Scratchpad */}
      <div className="grid grid-cols-1 items-stretch gap-5 lg:grid-cols-12">
        {/* Today's Classes Timeline */}
        <section className="ink-card min-w-0 p-4 sm:p-5 lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <Calendar className="h-4 w-4 shrink-0 text-ink" />
              <h3 className="truncate font-hand text-2xl font-bold text-ink">
                {selectedDay === getCurrentDayOrMon()
                  ? "Today's Classes"
                  : `${DAY_FULL[selectedDay]} Classes`}
              </h3>
            </div>
            <button
              type="button"
              onClick={() => {
                setExtraSubjectId(subjects[0]?.id ?? '');
                setExtraModalOpen(true);
              }}
              className="ink-btn flex shrink-0 items-center gap-1 whitespace-nowrap bg-highlight px-2.5 py-1 text-xs font-extrabold text-ink"
            >
              <Plus className="h-3.5 w-3.5" />
              Extra Class
            </button>
          </div>

          {/* Day switcher pills */}
          <div className="no-scrollbar mt-3 flex gap-1.5 overflow-x-auto pb-1">
            {DAYS.map((day) => {
              const active = day === selectedDay;
              const isToday = day === getCurrentDayOrMon();
              return (
                <button
                  key={day}
                  type="button"
                  onClick={() => setSelectedDay(day)}
                  className={`flex shrink-0 items-center gap-1 rounded-lg border-2 px-3 py-1 text-xs font-bold transition-all ${
                    active
                      ? 'border-ink bg-ink text-highlight shadow-ink-sm'
                      : 'border-ink/25 bg-white text-muted hover:border-ink hover:text-ink'
                  }`}
                >
                  <span>{day}</span>
                  {isToday && (
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        active ? 'bg-highlight' : 'bg-mint-deep'
                      }`}
                    />
                  )}
                </button>
              );
            })}
          </div>

          {dayClasses.length > 0 && selectedDay === getCurrentDayOrMon() && (
            <div className="mt-3 flex flex-wrap items-center gap-1.5 border-b border-dashed border-ink/20 pb-3">
              <button
                type="button"
                onClick={() =>
                  onMarkDayBulk(
                    todayISO,
                    'present',
                    dayClasses.map((c) => ({ subjectId: c.subject.id, slotId: c.entry.slotId }))
                  )
                }
                className="inline-flex items-center gap-1 rounded-lg border-2 border-ink bg-mint px-2.5 py-1 text-[11px] font-extrabold text-mint-deep shadow-[1px_1px_0_#1d1f21] active:translate-x-[1px] active:translate-y-[1px] active:shadow-none"
              >
                <Check className="h-3 w-3" />
                All Present
              </button>
              <button
                type="button"
                onClick={() =>
                  onMarkDayBulk(
                    todayISO,
                    'absent',
                    dayClasses.map((c) => ({ subjectId: c.subject.id, slotId: c.entry.slotId }))
                  )
                }
                className="inline-flex items-center gap-1 rounded-lg border-2 border-ink bg-coral px-2.5 py-1 text-[11px] font-extrabold text-coral-deep shadow-[1px_1px_0_#1d1f21] active:translate-x-[1px] active:translate-y-[1px] active:shadow-none"
              >
                <X className="h-3 w-3" />
                All Absent
              </button>
              <button
                type="button"
                onClick={() =>
                  onMarkDayBulk(
                    todayISO,
                    'cancelled',
                    dayClasses.map((c) => ({ subjectId: c.subject.id, slotId: c.entry.slotId }))
                  )
                }
                className="inline-flex items-center gap-1 rounded-lg border-2 border-ink/40 bg-[#dfe1e6] px-2.5 py-1 text-[11px] font-bold text-[#3f444c] hover:border-ink"
              >
                College Off
              </button>
              {todayLogBySlot.size > 0 && (
                <button
                  type="button"
                  onClick={() => onClearDay(todayISO)}
                  className="ml-auto inline-flex items-center gap-1 rounded-lg border-2 border-ink/30 bg-white px-2.5 py-1 text-[11px] font-bold text-muted hover:border-ink hover:text-coral-deep"
                >
                  <RotateCcw className="h-3 w-3" />
                  Clear All
                </button>
              )}
            </div>
          )}

          <div className="mt-4 space-y-2.5">
            {dayClasses.length === 0 ? (
              <div className="rounded-xl border-2 border-dashed border-ink/25 py-8 text-center text-sm text-muted">
                No classes scheduled for {DAY_FULL[selectedDay]}.
              </div>
            ) : (
              dayClasses.map(({ entry, slot, subject }) => {
                const log = todayLogBySlot.get(entry.slotId);
                const c = COLOR_STYLES[subject.color];
                const pct = calcPercentage(subject.present, subject.total);
                const verdict = calculateBunkVerdict(
                  subject.present,
                  subject.total,
                  subject.targetOverride ?? targetPercent
                );

                return (
                  <div
                    key={entry.id}
                    className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border-2 border-ink p-3 transition-colors ${
                      log?.status === 'present'
                        ? 'bg-mint-soft'
                        : log?.status === 'absent'
                          ? 'bg-coral-soft'
                          : log?.status === 'cancelled'
                            ? 'bg-black/5 opacity-75'
                            : 'bg-white'
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
                      <div className="w-[64px] shrink-0 text-center sm:w-[70px]">
                        <p className="text-[11px] font-extrabold text-ink sm:text-xs">{slot.label}</p>
                        <p className="text-[10px] font-semibold text-muted">
                          {formatTime12h(slot.end)}
                        </p>
                      </div>
                      <div className={`h-9 w-1.5 shrink-0 rounded-full border border-ink/30 ${c.bg}`} />
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-hand text-lg font-bold leading-none text-ink">
                            {subject.code}
                          </span>
                          <span
                            className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                              verdict.status === 'danger'
                                ? 'bg-coral text-coral-deep'
                                : verdict.status === 'borderline'
                                  ? 'bg-highlight text-ink'
                                  : 'bg-mint text-mint-deep'
                            }`}
                          >
                            {formatPct(pct)}
                          </span>
                        </div>
                        <p className="truncate text-xs text-muted">{subject.name}</p>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          onMarkClass({
                            subjectId: subject.id,
                            slotId: entry.slotId,
                            date: todayISO,
                            status: 'present',
                          })
                        }
                        className={`min-h-[30px] min-w-[32px] rounded-lg border-2 border-ink px-2.5 py-1 text-xs font-extrabold transition-all ${
                          log?.status === 'present'
                            ? 'bg-[#1f9d55] text-white shadow-[1.5px_1.5px_0_#1d1f21]'
                            : 'bg-mint/60 text-mint-deep hover:bg-mint'
                        }`}
                      >
                        P
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onMarkClass({
                            subjectId: subject.id,
                            slotId: entry.slotId,
                            date: todayISO,
                            status: 'absent',
                          })
                        }
                        className={`min-h-[30px] min-w-[32px] rounded-lg border-2 border-ink px-2.5 py-1 text-xs font-extrabold transition-all ${
                          log?.status === 'absent'
                            ? 'bg-[#cf2f25] text-white shadow-[1.5px_1.5px_0_#1d1f21]'
                            : 'bg-coral/60 text-coral-deep hover:bg-coral'
                        }`}
                      >
                        A
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onMarkClass({
                            subjectId: subject.id,
                            slotId: entry.slotId,
                            date: todayISO,
                            status: 'cancelled',
                          })
                        }
                        className={`min-h-[30px] rounded-lg border-2 border-ink px-2 py-1 text-xs font-bold transition-all ${
                          log?.status === 'cancelled'
                            ? 'bg-ink text-white'
                            : 'bg-white text-muted hover:bg-black/5'
                        }`}
                        title="Cancelled"
                      >
                        Off
                      </button>
                      {log && (
                        <button
                          type="button"
                          onClick={() => onUndoLog(log.id)}
                          className="ml-0.5 rounded-md p-1 text-muted hover:bg-black/5 hover:text-ink"
                          title="Undo mark"
                          aria-label="Undo mark"
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </section>

        {/* Right: Quick Attendance Calculator Scratchpad */}
        <section className="ink-card tape-strip tape-strip-white flex min-w-0 flex-col justify-between bg-[#fffdf4] p-4 sm:p-5 lg:col-span-5">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-1.5">
                <PenLine className="h-4 w-4 shrink-0 text-sky-deep" />
                <h3 className="font-hand text-2xl font-bold leading-tight text-ink">
                  Attendance Calculator
                </h3>
              </div>
              <button
                type="button"
                onClick={loadOverallIntoScratchpad}
                className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md border border-ink/30 bg-sky/40 px-2 py-1 text-[11px] font-bold text-sky-deep hover:bg-sky"
              >
                <Sparkles className="h-3 w-3" />
                Use my data
              </button>
            </div>
            <p className="mt-1 text-xs text-muted">
              Simulate skipping upcoming classes against your {targetPercent}% target.
            </p>

            {/* Ruled scratchpad area */}
            <div className="mt-4 space-y-3 rounded-xl border-2 border-ink/20 bg-[repeating-linear-gradient(to_bottom,#fffef9_0px,#fffef9_31px,#d9dfd3_32px)] p-3 font-hand text-lg text-ink sm:p-4 sm:text-xl">
              <div className="flex items-center justify-between">
                <span>present:</span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setCalcPresent((v) => Math.max(0, v - 1))}
                      className="flex h-7 w-7 items-center justify-center rounded border border-ink bg-white hover:bg-highlight"
                      aria-label="Decrease present"
                    >
                      <Minus className="h-3.5 w-3.5" />
                    </button>
                    <span className="min-w-[32px] text-center font-bold">{calcPresent}</span>
                    <button
                      type="button"
                      onClick={() => {
                        const next = calcPresent + 1;
                        setCalcPresent(next);
                        if (next > calcTotal) setCalcTotal(next);
                      }}
                      className="flex h-7 w-7 items-center justify-center rounded border border-ink bg-white hover:bg-highlight"
                      aria-label="Increase present"
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                  </div>
              </div>

              <div className="flex items-center justify-between">
                <span>total:</span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        const next = Math.max(0, calcTotal - 1);
                        setCalcTotal(next);
                        if (calcPresent > next) setCalcPresent(next);
                      }}
                      className="flex h-7 w-7 items-center justify-center rounded border border-ink bg-white hover:bg-highlight"
                      aria-label="Decrease total"
                    >
                      <Minus className="h-3.5 w-3.5" />
                    </button>
                    <span className="min-w-[32px] text-center font-bold">{calcTotal}</span>
                    <button
                      type="button"
                      onClick={() => setCalcTotal((v) => v + 1)}
                      className="flex h-7 w-7 items-center justify-center rounded border border-ink bg-white hover:bg-highlight"
                      aria-label="Increase total"
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                  </div>
              </div>

              <div className="border-t-2 border-sky-deep pt-2">
                <div className="flex items-center justify-between">
                  <span>
                    {calcPresent}/{calcTotal} =
                  </span>
                  <span
                    className={`font-marker text-3xl font-bold ${
                      scratchCurrentPct < targetPercent
                        ? 'text-coral-deep'
                        : 'text-mint-deep'
                    }`}
                  >
                    {formatPct(scratchCurrentPct)}
                  </span>
                </div>

                <div className="mt-1 flex flex-wrap items-center justify-between gap-2">
                  <span className="flex flex-wrap items-center gap-1.5">
                    {calcPresent}/{calcTotal + calcSkip} =
                    <span className="inline-flex items-center rounded border border-ink/30 bg-white px-1.5 font-sans text-[11px] font-bold text-muted">
                      skip {calcSkip}
                    </span>
                  </span>
                  <span
                    className={`rounded-full border-2 px-2 py-0.5 font-marker text-xl font-bold sm:text-2xl ${
                      scratchAfterPct < targetPercent
                        ? 'border-coral-deep bg-coral/40 text-coral-deep'
                        : 'border-mint-deep bg-mint/40 text-mint-deep'
                    }`}
                  >
                    {formatPct(scratchAfterPct)}
                  </span>
                </div>
              </div>
            </div>

            {/* Skip stepper */}
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold text-muted">Simulate skipping:</span>
              <div className="flex flex-wrap gap-1">
                {[1, 2, 3, 5].map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => setCalcSkip(n)}
                    className={`rounded-md border-2 border-ink px-2.5 py-0.5 text-xs font-extrabold ${
                      calcSkip === n ? 'bg-highlight' : 'bg-white'
                    }`}
                  >
                    +{n}
                  </button>
                ))}
              </div>
            </div>

            <div className="mt-3 break-words rounded-lg border border-ink/20 bg-white px-3 py-2 text-xs font-semibold text-ink">
              {scratchVerdict.headline} —{' '}
              <span className="text-muted">{scratchVerdict.subtext}</span>
            </div>
          </div>

          {/* Recent Activity mini log */}
          {recentLogs.length > 0 && (
            <div className="mt-5 border-t-2 border-dashed border-ink/20 pt-3">
              <p className="text-[11px] font-extrabold uppercase tracking-wider text-muted">
                Recent Entries
              </p>
              <div className="mt-2 space-y-1.5">
                {recentLogs.slice(0, 3).map((log) => {
                  const sub = subjectMap.get(log.subjectId);
                  return (
                    <div
                      key={log.id}
                      className="flex items-center justify-between text-xs"
                    >
                      <span className="truncate font-semibold text-ink">
                        <span
                          className={`mr-1.5 inline-block h-2 w-2 rounded-full ${
                            log.status === 'present'
                              ? 'bg-[#1f9d55]'
                              : log.status === 'absent'
                                ? 'bg-[#cf2f25]'
                                : 'bg-muted'
                          }`}
                        />
                        {sub?.code ?? 'Class'} · {formatDateShort(log.date)}
                      </span>
                      <div className="flex items-center gap-2">
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-extrabold uppercase ${
                            log.status === 'present'
                              ? 'bg-mint text-mint-deep'
                              : log.status === 'absent'
                                ? 'bg-coral text-coral-deep'
                                : 'bg-black/10 text-muted'
                          }`}
                        >
                          {log.status === 'present'
                            ? 'Present'
                            : log.status === 'absent'
                              ? 'Absent'
                              : 'Off'}
                        </span>
                        <button
                          type="button"
                          onClick={() => onUndoLog(log.id)}
                          className="text-muted hover:text-coral-deep"
                          title="Remove entry"
                          aria-label="Remove entry"
                        >
                          <RotateCcw className="h-3 w-3" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </section>
      </div>
      </>
      )}

      {/* Extra Class Modal */}
      {extraModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[2px]"
          onClick={() => setExtraModalOpen(false)}
        >
          <div
            className="animate-pop ink-card w-full max-w-sm p-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="font-hand text-2xl font-bold">Add Extra Class</h3>
              <button
                type="button"
                onClick={() => setExtraModalOpen(false)}
                className="rounded-lg border-2 border-ink p-1 hover:bg-coral"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-4 space-y-3">
              <div>
                <label className="text-xs font-bold uppercase text-muted">Subject</label>
                <select
                  value={extraSubjectId}
                  onChange={(e) => setExtraSubjectId(e.target.value)}
                  className="mt-1 w-full rounded-lg border-2 border-ink bg-white px-3 py-2 text-sm font-bold"
                >
                  {subjects.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.code} — {s.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-xs font-bold uppercase text-muted">Status</label>
                <div className="mt-1 grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setExtraStatus('present')}
                    className={`ink-btn py-2 text-sm font-extrabold ${
                      extraStatus === 'present' ? 'bg-mint text-mint-deep' : 'bg-white'
                    }`}
                  >
                    Present
                  </button>
                  <button
                    type="button"
                    onClick={() => setExtraStatus('absent')}
                    className={`ink-btn py-2 text-sm font-extrabold ${
                      extraStatus === 'absent' ? 'bg-coral text-coral-deep' : 'bg-white'
                    }`}
                  >
                    Absent
                  </button>
                </div>
              </div>
              <button
                type="button"
                disabled={!extraSubjectId}
                onClick={() => {
                  onMarkClass({
                    subjectId: extraSubjectId,
                    slotId: `extra-${Date.now()}`,
                    date: todayISO,
                    status: extraStatus,
                  });
                  setExtraModalOpen(false);
                }}
                className="ink-btn w-full bg-highlight py-2.5 text-sm font-extrabold"
              >
                Log Extra Class
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
