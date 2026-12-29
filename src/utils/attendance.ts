import { AttendanceLog, DayOfWeek, Subject, SubjectColor, TimetableEntry } from '../types';

export const DAYS: DayOfWeek[] = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export const DAY_FULL: Record<DayOfWeek, string> = {
  Mon: 'Monday',
  Tue: 'Tuesday',
  Wed: 'Wednesday',
  Thu: 'Thursday',
  Fri: 'Friday',
  Sat: 'Saturday',
};

export const COLOR_STYLES: Record<
  SubjectColor,
  { bg: string; soft: string; text: string; border: string; dot: string; label: string }
> = {
  sky: {
    bg: 'bg-[#d0e6fc]',
    soft: 'bg-[#edf5fe]',
    text: 'text-[#1c5ea8]',
    border: 'border-[#1d1f21]',
    dot: '#2b7de9',
    label: 'Sky',
  },
  peach: {
    bg: 'bg-[#fde0c5]',
    soft: 'bg-[#fef3e8]',
    text: 'text-[#b54f06]',
    border: 'border-[#1d1f21]',
    dot: '#ea7b24',
    label: 'Peach',
  },
  mint: {
    bg: 'bg-[#c9f0d8]',
    soft: 'bg-[#e8faef]',
    text: 'text-[#157f3d]',
    border: 'border-[#1d1f21]',
    dot: '#1f9d55',
    label: 'Mint',
  },
  lavender: {
    bg: 'bg-[#e3d8fb]',
    soft: 'bg-[#f4effe]',
    text: 'text-[#5b33b0]',
    border: 'border-[#1d1f21]',
    dot: '#7c52db',
    label: 'Lavender',
  },
  coral: {
    bg: 'bg-[#fbd2d0]',
    soft: 'bg-[#fef0ef]',
    text: 'text-[#cf2f25]',
    border: 'border-[#1d1f21]',
    dot: '#dc3d33',
    label: 'Coral',
  },
  highlight: {
    bg: 'bg-[#f7e78b]',
    soft: 'bg-[#fdf8d7]',
    text: 'text-[#876200]',
    border: 'border-[#1d1f21]',
    dot: '#e0b100',
    label: 'Yellow',
  },
};

export interface BunkVerdict {
  percent: number;
  target: number;
  status: 'safe' | 'borderline' | 'danger' | 'empty';
  canBunk: number;
  mustAttend: number;
  headline: string;
  subtext: string;
}

export function calcPercentage(present: number, total: number): number {
  if (total <= 0) return 0;
  return (present / total) * 100;
}

export function formatPct(val: number): string {
  if (!Number.isFinite(val)) return '0%';
  const rounded = Math.round(val * 10) / 10;
  return Number.isInteger(rounded) ? `${rounded}%` : `${rounded.toFixed(1)}%`;
}

export function formatTime12h(hhmm: string): string {
  const [hStr, mStr] = hhmm.split(':');
  let h = Number(hStr);
  const m = Number(mStr) || 0;
  if (!Number.isFinite(h)) return hhmm;
  const suffix = h >= 12 ? 'PM' : 'AM';
  h = h % 12 || 12;
  return `${h}:${String(m).padStart(2, '0')} ${suffix}`;
}

/**
 * Exact Bunk Ki Maths:
 *  - Safe (can bunk): max integer b such that present / (total + b) >= T
 *    => b = floor((present - T * total) / T)
 *  - Danger (must attend): min integer a such that (present + a) / (total + a) >= T
 *    => a = ceil((T * total - present) / (1 - T))
 */
export function calculateBunkVerdict(
  present: number,
  total: number,
  targetPercent: number
): BunkVerdict {
  const safeTarget = Math.min(99, Math.max(1, targetPercent));
  const t = safeTarget / 100;

  if (total <= 0) {
    return {
      percent: 0,
      target: safeTarget,
      status: 'empty',
      canBunk: 0,
      mustAttend: 0,
      headline: 'No classes yet',
      subtext: 'Log your first class to begin tracking',
    };
  }

  const percent = calcPercentage(present, total);
  const eps = 1e-9;

  if (present / total + eps >= t) {
    const canBunk = Math.max(0, Math.floor((present - t * total) / t + eps));
    if (canBunk === 0) {
      return {
        percent,
        target: safeTarget,
        status: 'borderline',
        canBunk: 0,
        mustAttend: 0,
        headline: 'At threshold (0 skips left)',
        subtext: `Skipping the next class drops this to ${formatPct(calcPercentage(present, total + 1))}`,
      };
    }
    return {
      percent,
      target: safeTarget,
      status: 'safe',
      canBunk,
      mustAttend: 0,
      headline: `Can skip ${canBunk} ${canBunk === 1 ? 'class' : 'classes'}`,
      subtext: `Remains at ${formatPct(calcPercentage(present, total + canBunk))}`,
    };
  }

  const mustAttend = Math.max(1, Math.ceil((t * total - present) / (1 - t) - eps));
  return {
    percent,
    target: safeTarget,
    status: 'danger',
    canBunk: 0,
    mustAttend,
    headline: `Attend next ${mustAttend} ${mustAttend === 1 ? 'class' : 'classes'}`,
    subtext: `Reaches ${formatPct(calcPercentage(present + mustAttend, total + mustAttend))}`,
  };
}

export function calculateStreak(logs: { date: string; status: string }[]): number {
  if (logs.length === 0) return 0;
  // Deduplicate by day: a day counts as "present streak" if it has >=1 present and 0 absent
  const dayStatus = new Map<string, { hasP: boolean; hasA: boolean }>();
  for (const l of logs) {
    if (l.status === 'cancelled') continue;
    const entry = dayStatus.get(l.date) ?? { hasP: false, hasA: false };
    if (l.status === 'present') entry.hasP = true;
    if (l.status === 'absent') entry.hasA = true;
    dayStatus.set(l.date, entry);
  }
  const sortedDates = Array.from(dayStatus.keys()).sort((a, b) => b.localeCompare(a));
  let streak = 0;
  for (const date of sortedDates) {
    const st = dayStatus.get(date)!;
    if (st.hasA) break;
    if (st.hasP) streak += 1;
  }
  return streak;
}

export function getOverallTotals(subjects: Subject[]): { present: number; total: number } {
  return subjects.reduce(
    (acc, s) => ({
      present: acc.present + s.present,
      total: acc.total + s.total,
    }),
    { present: 0, total: 0 }
  );
}

export interface SubjectWeeklyStat {
  subject: Subject;
  weekPresent: number;
  weekAbsent: number;
  weekCancelled: number;
  beforePct: number;
  currentPct: number;
  deltaPct: number;
  targetPct: number;
  nextWeekClasses: number;
  canSkipNextWeek: number;
  mustAttendNextWeek: number;
  totalSafeSkips: number;
  totalMustAttend: number;
}

export interface WeeklySummary {
  weekStartISO: string;
  weekEndISO: string;
  nextWeekStartISO: string;
  nextWeekEndISO: string;
  attendedThisWeek: number;
  absentThisWeek: number;
  cancelledThisWeek: number;
  overallBeforePct: number;
  overallCurrentPct: number;
  overallDeltaPct: number;
  nextWeekTotalClasses: number;
  nextWeekHolidaysExcluded: number;
  overallCanSkipNextWeek: number;
  improved: SubjectWeeklyStat[];
  dropped: SubjectWeeklyStat[];
  steady: SubjectWeeklyStat[];
  nextWeekBudget: SubjectWeeklyStat[];
}

export function calculateWeeklySummary(params: {
  subjects: Subject[];
  logs: AttendanceLog[];
  timetable: TimetableEntry[];
  holidays?: { date: string; label: string }[];
  targetPercent: number;
  todayISO?: string;
}): WeeklySummary {
  const { subjects, logs, timetable, holidays = [], targetPercent } = params;
  const todayISO = params.todayISO ?? getTodayISO();
  const weekStartISO = addDaysISO(todayISO, -6);
  const weekEndISO = todayISO;

  // Next week: upcoming Monday through Saturday
  const [ty, tm, td] = todayISO.split('-').map(Number);
  const todayDow = new Date(ty, tm - 1, td).getDay(); // 0=Sun..6=Sat
  const daysUntilNextMon = todayDow === 0 ? 1 : 8 - todayDow;
  const nextWeekStartISO = addDaysISO(todayISO, daysUntilNextMon);
  const nextWeekEndISO = addDaysISO(nextWeekStartISO, 5); // Mon..Sat

  const holidaySet = new Set(holidays.map((h) => h.date));

  // Count scheduled classes per subject for next week (Mon..Sat, skipping holidays)
  const nextWeekCountBySub = new Map<string, number>();
  let nextWeekTotalClasses = 0;
  let nextWeekHolidaysExcluded = 0;
  for (let i = 0; i < 6; i += 1) {
    const iso = addDaysISO(nextWeekStartISO, i);
    const dow = getDayOfWeekFromISO(iso);
    if (!dow) continue;
    const dayEntries = timetable.filter((t) => t.day === dow);
    if (holidaySet.has(iso)) {
      if (dayEntries.length > 0) nextWeekHolidaysExcluded += 1;
      continue;
    }
    for (const e of dayEntries) {
      nextWeekCountBySub.set(e.subjectId, (nextWeekCountBySub.get(e.subjectId) ?? 0) + 1);
      nextWeekTotalClasses += 1;
    }
  }

  // Group past-7-day logs by subject
  const weekLogsBySub = new Map<string, { p: number; a: number; c: number }>();
  let attendedThisWeek = 0;
  let absentThisWeek = 0;
  let cancelledThisWeek = 0;

  for (const log of logs) {
    if (log.date < weekStartISO || log.date > weekEndISO) continue;
    const bucket = weekLogsBySub.get(log.subjectId) ?? { p: 0, a: 0, c: 0 };
    if (log.status === 'present') {
      bucket.p += 1;
      attendedThisWeek += 1;
    } else if (log.status === 'absent') {
      bucket.a += 1;
      absentThisWeek += 1;
    } else {
      bucket.c += 1;
      cancelledThisWeek += 1;
    }
    weekLogsBySub.set(log.subjectId, bucket);
  }

  const stats: SubjectWeeklyStat[] = subjects.map((subject) => {
    const w = weekLogsBySub.get(subject.id) ?? { p: 0, a: 0, c: 0 };
    const beforePresent = Math.max(0, subject.present - w.p);
    const beforeTotal = Math.max(0, subject.total - (w.p + w.a));
    const currentPct = calcPercentage(subject.present, subject.total);
    const beforePct = beforeTotal > 0 ? calcPercentage(beforePresent, beforeTotal) : currentPct;
    const deltaPct =
      w.p + w.a > 0 && beforeTotal > 0
        ? Math.round((currentPct - beforePct) * 10) / 10
        : w.p > 0 && beforeTotal === 0
          ? 0
          : 0;

    const targetPct = subject.targetOverride ?? targetPercent;
    const verdict = calculateBunkVerdict(subject.present, subject.total, targetPct);
    const nextWeekClasses = nextWeekCountBySub.get(subject.id) ?? 0;
    const totalSafeSkips = verdict.status === 'safe' ? verdict.canBunk : 0;
    const totalMustAttend = verdict.status === 'danger' ? verdict.mustAttend : 0;

    return {
      subject,
      weekPresent: w.p,
      weekAbsent: w.a,
      weekCancelled: w.c,
      beforePct,
      currentPct,
      deltaPct,
      targetPct,
      nextWeekClasses,
      canSkipNextWeek: Math.min(nextWeekClasses, totalSafeSkips),
      mustAttendNextWeek: Math.min(nextWeekClasses, totalMustAttend),
      totalSafeSkips,
      totalMustAttend,
    };
  });

  const overall = getOverallTotals(subjects);
  const overallCurrentPct = calcPercentage(overall.present, overall.total);
  const overallBeforeTotal = Math.max(0, overall.total - (attendedThisWeek + absentThisWeek));
  const overallBeforePresent = Math.max(0, overall.present - attendedThisWeek);
  const overallBeforePct =
    overallBeforeTotal > 0 ? calcPercentage(overallBeforePresent, overallBeforeTotal) : overallCurrentPct;
  const overallDeltaPct =
    attendedThisWeek + absentThisWeek > 0 && overallBeforeTotal > 0
      ? Math.round((overallCurrentPct - overallBeforePct) * 10) / 10
      : 0;

  const overallVerdict = calculateBunkVerdict(overall.present, overall.total, targetPercent);
  const overallSafeSkips = overallVerdict.status === 'safe' ? overallVerdict.canBunk : 0;
  const overallCanSkipNextWeek = Math.min(nextWeekTotalClasses, overallSafeSkips);

  return {
    weekStartISO,
    weekEndISO,
    nextWeekStartISO,
    nextWeekEndISO,
    attendedThisWeek,
    absentThisWeek,
    cancelledThisWeek,
    overallBeforePct,
    overallCurrentPct,
    overallDeltaPct,
    nextWeekTotalClasses,
    nextWeekHolidaysExcluded,
    overallCanSkipNextWeek,
    improved: stats.filter((s) => s.deltaPct > 0).sort((a, b) => b.deltaPct - a.deltaPct),
    dropped: stats.filter((s) => s.deltaPct < 0).sort((a, b) => a.deltaPct - b.deltaPct),
    steady: stats.filter((s) => s.deltaPct === 0),
    nextWeekBudget: [...stats].sort((a, b) => b.nextWeekClasses - a.nextWeekClasses),
  };
}

export function getTodayISO(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDaysISO(baseISO: string, days: number): string {
  const [y, m, d] = baseISO.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + days);
  const yy = dt.getFullYear();
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  const dd = String(dt.getDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

export function getDayOfWeekFromISO(iso: string): DayOfWeek | null {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  const idx = dt.getDay(); // 0 = Sun, 1 = Mon...
  if (idx === 0) return null;
  return DAYS[idx - 1];
}

export function getCurrentDayOrMon(): DayOfWeek {
  return getDayOfWeekFromISO(getTodayISO()) ?? 'Mon';
}

export function formatDateShort(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return dt.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}

export function formatDateWithDay(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return dt.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });
}

export interface TripDayBreakdown {
  date: string;
  dayName: DayOfWeek | 'Sun';
  entries: TimetableEntry[];
  classCount: number;
  projectedPresent: number;
  projectedTotal: number;
  projectedPct: number;
  isExcluded: boolean;
  holidayLabel?: string;
}

export function simulateTrip(params: {
  startDate: string;
  endDate: string;
  subjects: Subject[];
  timetable: TimetableEntry[];
  includeSaturday: boolean;
  excludedDates: Set<string>;
  holidayDates?: Map<string, string>;
  subjectFilterId: string | 'ALL';
  defaultTargetPercent?: number;
}): {
  days: TripDayBreakdown[];
  startPresent: number;
  startTotal: number;
  startPct: number;
  endPresent: number;
  endTotal: number;
  endPct: number;
  totalMissed: number;
  subjectImpacts: {
    subject: Subject;
    missed: number;
    beforePct: number;
    afterPct: number;
    beforeVerdict: BunkVerdict;
    afterVerdict: BunkVerdict;
  }[];
} {
  const {
    startDate,
    endDate,
    subjects,
    timetable,
    includeSaturday,
    excludedDates,
    holidayDates,
    subjectFilterId,
    defaultTargetPercent = 75,
  } = params;

  const filteredSubjects =
    subjectFilterId === 'ALL'
      ? subjects
      : subjects.filter((s) => s.id === subjectFilterId);

  const startTotals = getOverallTotals(filteredSubjects);
  const startPct = calcPercentage(startTotals.present, startTotals.total);

  const days: TripDayBreakdown[] = [];
  const missedBySubject = new Map<string, number>();

  let runningTotal = startTotals.total;
  let totalMissed = 0;

  // Iterate safely up to 60 days max
  let cursor = startDate;
  let guard = 0;
  while (cursor <= endDate && guard < 60) {
    const dow = getDayOfWeekFromISO(cursor);
    const isSunday = dow === null;
    const isSatExcluded = dow === 'Sat' && !includeSaturday;
    const holidayLabel = holidayDates?.get(cursor);
    const isUserExcluded = excludedDates.has(cursor) || Boolean(holidayLabel);

    const dayEntries =
      isSunday || isSatExcluded
        ? []
        : timetable.filter((entry) => {
            if (entry.day !== dow) return false;
            if (subjectFilterId === 'ALL') return true;
            return entry.subjectId === subjectFilterId;
          });

    const effectiveMissed = isUserExcluded ? 0 : dayEntries.length;
    runningTotal += effectiveMissed;
    totalMissed += effectiveMissed;

    if (!isUserExcluded) {
      for (const e of dayEntries) {
        missedBySubject.set(e.subjectId, (missedBySubject.get(e.subjectId) ?? 0) + 1);
      }
    }

    days.push({
      date: cursor,
      dayName: dow ?? 'Sun',
      entries: dayEntries,
      classCount: dayEntries.length,
      projectedPresent: startTotals.present,
      projectedTotal: runningTotal,
      projectedPct: calcPercentage(startTotals.present, runningTotal),
      isExcluded: isUserExcluded || isSunday || isSatExcluded,
      holidayLabel,
    });

    cursor = addDaysISO(cursor, 1);
    guard += 1;
  }

  const subjectImpacts = subjects.map((subject) => {
    const missed = missedBySubject.get(subject.id) ?? 0;
    const beforePct = calcPercentage(subject.present, subject.total);
    const afterPct = calcPercentage(subject.present, subject.total + missed);
    return {
      subject,
      missed,
      beforePct,
      afterPct,
      beforeVerdict: calculateBunkVerdict(
        subject.present,
        subject.total,
        subject.targetOverride ?? defaultTargetPercent
      ),
      afterVerdict: calculateBunkVerdict(
        subject.present,
        subject.total + missed,
        subject.targetOverride ?? defaultTargetPercent
      ),
    };
  });

  return {
    days,
    startPresent: startTotals.present,
    startTotal: startTotals.total,
    startPct,
    endPresent: startTotals.present,
    endTotal: runningTotal,
    endPct: calcPercentage(startTotals.present, runningTotal),
    totalMissed,
    subjectImpacts,
  };
}
