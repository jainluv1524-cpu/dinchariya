import React, { useMemo, useState } from 'react';
import { Check, ChevronLeft, ChevronRight, RotateCcw, CalendarCheck2, X } from 'lucide-react';
import {
  AbsenceReason,
  AttendanceLog,
  AttendanceStatus,
  Holiday,
  Subject,
  TimetableEntry,
} from '../types';
import {
  COLOR_STYLES,
  formatDateWithDay,
  formatTime12h,
  getDayOfWeekFromISO,
  getTodayISO,
} from '../utils/attendance';

interface AttendanceCalendarProps {
  subjects: Subject[];
  timetable: TimetableEntry[];
  logs: AttendanceLog[];
  holidays: Holiday[];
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
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function toISO(y: number, mZero: number, d: number): string {
  return `${y}-${String(mZero + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

export const AttendanceCalendar: React.FC<AttendanceCalendarProps> = ({
  subjects,
  timetable,
  logs,
  holidays,
  onMarkClass,
  onUndoLog,
  onMarkDayBulk,
  onClearDay,
}) => {
  const todayISO = getTodayISO();
  const [ty, tm] = todayISO.split('-').map(Number);
  const [year, setYear] = useState(ty);
  const [month, setMonth] = useState(tm - 1); // 0-indexed
  const [selectedDate, setSelectedDate] = useState(todayISO);

  const subjectMap = useMemo(
    () => new Map(subjects.map((s) => [s.id, s])),
    [subjects]
  );

  const holidayMap = useMemo(
    () => new Map(holidays.map((h) => [h.date, h.label])),
    [holidays]
  );

  const logsByDate = useMemo(() => {
    const map = new Map<string, AttendanceLog[]>();
    for (const l of logs) {
      const arr = map.get(l.date) ?? [];
      arr.push(l);
      map.set(l.date, arr);
    }
    return map;
  }, [logs]);

  const monthLabel = new Date(year, month, 1).toLocaleDateString('en-IN', {
    month: 'long',
    year: 'numeric',
  });

  const firstDayOfWeek = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();

  const shiftMonth = (delta: number) => {
    const dt = new Date(year, month + delta, 1);
    setYear(dt.getFullYear());
    setMonth(dt.getMonth());
  };

  // Classes scheduled on selectedDate
  const selectedDow = getDayOfWeekFromISO(selectedDate);
  const selectedHoliday = holidayMap.get(selectedDate);
  const selectedLogs = logsByDate.get(selectedDate) ?? [];
  const logBySlot = useMemo(() => {
    const map = new Map<string, AttendanceLog>();
    selectedLogs.forEach((l) => map.set(l.slotId, l));
    return map;
  }, [selectedLogs]);

  const scheduledEntries = useMemo(() => {
    if (!selectedDow) return [];
    return timetable
      .filter((e) => e.day === selectedDow)
      .sort((a, b) => (a.start ?? '09:00').localeCompare(b.start ?? '09:00'));
  }, [timetable, selectedDow]);

  const extraLogs = useMemo(
    () => selectedLogs.filter((l) => !scheduledEntries.some((e) => e.slotId === l.slotId)),
    [selectedLogs, scheduledEntries]
  );

  return (
    <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-12">
      {/* Monthly Grid */}
      <section className="ink-card min-w-0 p-4 sm:p-5 lg:col-span-7">
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-hand text-2xl font-bold text-ink">{monthLabel}</h3>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => shiftMonth(-1)}
              className="ink-btn flex h-8 w-8 items-center justify-center bg-white"
              aria-label="Previous month"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => {
                setYear(ty);
                setMonth(tm - 1);
                setSelectedDate(todayISO);
              }}
              className="ink-btn bg-highlight px-2.5 py-1 text-xs font-extrabold"
            >
              Today
            </button>
            <button
              type="button"
              onClick={() => shiftMonth(1)}
              className="ink-btn flex h-8 w-8 items-center justify-center bg-white"
              aria-label="Next month"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-7 gap-1 text-center text-[10px] font-extrabold uppercase tracking-wider text-muted">
          {WEEKDAYS.map((w) => (
            <div key={w} className="py-1">
              {w}
            </div>
          ))}
        </div>

        <div className="grid grid-cols-7 gap-1.5">
          {Array.from({ length: firstDayOfWeek }, (_, i) => (
            <div key={`pad-${i}`} className="h-12 sm:h-14" />
          ))}

          {Array.from({ length: daysInMonth }, (_, i) => {
            const dayNum = i + 1;
            const iso = toISO(year, month, dayNum);
            const dayLogs = logsByDate.get(iso) ?? [];
            const isSelected = iso === selectedDate;
            const isToday = iso === todayISO;
            const isHoliday = holidayMap.has(iso);
            const isSunday = new Date(year, month, dayNum).getDay() === 0;

            const hasP = dayLogs.some((l) => l.status === 'present');
            const hasA = dayLogs.some((l) => l.status === 'absent');
            const hasC = dayLogs.some((l) => l.status === 'cancelled');

            let cellColor = 'border-ink/15 bg-white text-ink hover:border-ink/60';
            let statusTag = '';
            if (hasP && hasA) {
              // Mixed day (some Present, some Absent) -> Purple
              cellColor = 'border-[#5227c7] bg-[#7c4dff] text-white';
              statusTag = 'Mix';
            } else if (hasP && !hasA) {
              // Entire day Present -> Green
              cellColor = 'border-[#177a42] bg-[#22a95c] text-white';
              statusTag = 'P';
            } else if (hasA && !hasP) {
              // Entire day Absent -> Red
              cellColor = 'border-[#9e251e] bg-[#dc4036] text-white';
              statusTag = 'A';
            } else if (isHoliday || isSunday || hasC) {
              // College off / Holiday / Sunday / All cancelled -> Grey
              cellColor = 'border-[#b6bac2] bg-[#dfe1e6] text-[#4b5057]';
              statusTag = isHoliday ? 'H' : 'Off';
            } else if (isToday) {
              cellColor = 'border-ink bg-sky/40 text-ink';
            }

            return (
              <button
                key={iso}
                type="button"
                onClick={() => setSelectedDate(iso)}
                title={
                  isHoliday
                    ? `Holiday: ${holidayMap.get(iso)}`
                    : statusTag === 'Mix'
                      ? 'Mixed attendance day'
                      : statusTag === 'P'
                        ? 'All present'
                        : statusTag === 'A'
                          ? 'Absent'
                          : statusTag === 'Off'
                            ? isSunday
                              ? 'Sunday (College Off)'
                              : 'College Off'
                            : undefined
                }
                className={`flex h-12 flex-col items-center justify-between rounded-lg border-2 p-1 text-xs font-extrabold transition-all sm:h-14 sm:p-1.5 ${cellColor} ${
                  isSelected
                    ? 'ring-2 ring-ink ring-offset-1 shadow-[2px_2px_0_#1d1f21]'
                    : ''
                }`}
              >
                <span className="leading-none">{dayNum}</span>
                {statusTag ? (
                  <span
                    className={`text-[9px] font-extrabold leading-none tracking-tight ${
                      hasP || hasA ? 'text-white/95' : 'text-[#555b64]'
                    }`}
                  >
                    {statusTag}
                  </span>
                ) : (
                  <span className="h-2" />
                )}
              </button>
            );
          })}
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-3 border-t border-dashed border-ink/20 pt-3 text-[11px] font-semibold text-muted">
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-3 w-3 rounded border border-[#177a42] bg-[#22a95c]" /> Present
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-3 w-3 rounded border border-[#9e251e] bg-[#dc4036]" /> Absent
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-3 w-3 rounded border border-[#5227c7] bg-[#7c4dff]" /> Mixed
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-3 w-3 rounded border border-[#b6bac2] bg-[#dfe1e6]" /> College Off
          </span>
        </div>
      </section>

      {/* Selected Day Panel */}
      <section className="ink-card min-w-0 p-4 sm:p-5 lg:col-span-5">
        <div className="flex items-center gap-2">
          <CalendarCheck2 className="h-4 w-4 text-ink" />
          <h3 className="font-hand text-2xl font-bold text-ink">
            {formatDateWithDay(selectedDate)}
          </h3>
        </div>

        {selectedHoliday && (
          <div className="mt-3 rounded-lg border-2 border-[#b6bac2] bg-[#dfe1e6] px-3 py-2 text-xs font-bold text-[#3f444c]">
            Holiday: {selectedHoliday}
          </div>
        )}

        {(scheduledEntries.length > 0 || selectedLogs.length > 0) && (
          <div className="mt-3 flex flex-wrap items-center gap-1.5 border-b border-dashed border-ink/20 pb-3">
            {scheduledEntries.length > 0 && (
              <>
                <button
                  type="button"
                  onClick={() =>
                    onMarkDayBulk(
                      selectedDate,
                      'present',
                      scheduledEntries
                        .filter((e) => subjectMap.has(e.subjectId))
                        .map((e) => ({ subjectId: e.subjectId, slotId: e.slotId }))
                    )
                  }
                  className="inline-flex items-center gap-1 rounded-lg border-2 border-ink bg-mint px-2.5 py-1 text-[11px] font-extrabold text-mint-deep shadow-[1px_1px_0_#1d1f21]"
                >
                  <Check className="h-3 w-3" />
                  All Present
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onMarkDayBulk(
                      selectedDate,
                      'absent',
                      scheduledEntries
                        .filter((e) => subjectMap.has(e.subjectId))
                        .map((e) => ({ subjectId: e.subjectId, slotId: e.slotId }))
                    )
                  }
                  className="inline-flex items-center gap-1 rounded-lg border-2 border-ink bg-coral px-2.5 py-1 text-[11px] font-extrabold text-coral-deep shadow-[1px_1px_0_#1d1f21]"
                >
                  <X className="h-3 w-3" />
                  All Absent
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onMarkDayBulk(
                      selectedDate,
                      'cancelled',
                      scheduledEntries
                        .filter((e) => subjectMap.has(e.subjectId))
                        .map((e) => ({ subjectId: e.subjectId, slotId: e.slotId }))
                    )
                  }
                  className="inline-flex items-center gap-1 rounded-lg border-2 border-ink/40 bg-[#dfe1e6] px-2.5 py-1 text-[11px] font-bold text-[#3f444c] hover:border-ink"
                >
                  Off
                </button>
              </>
            )}
            {selectedLogs.length > 0 && (
              <button
                type="button"
                onClick={() => onClearDay(selectedDate)}
                className="ml-auto inline-flex items-center gap-1 rounded-lg border-2 border-ink/30 bg-white px-2.5 py-1 text-[11px] font-bold text-muted hover:border-ink hover:text-coral-deep"
              >
                <RotateCcw className="h-3 w-3" />
                Clear All
              </button>
            )}
          </div>
        )}

        <div className="mt-4 space-y-2.5">
          {scheduledEntries.length === 0 && extraLogs.length === 0 ? (
            <div className="rounded-xl border-2 border-dashed border-ink/20 bg-[#faf9f2] px-4 py-8 text-center text-xs font-semibold text-muted">
              No scheduled classes or records on this date.
            </div>
          ) : (
            <>
              {scheduledEntries.map((entry) => {
                const sub = subjectMap.get(entry.subjectId);
                if (!sub) return null;
                const log = logBySlot.get(entry.slotId);
                const c = COLOR_STYLES[sub.color];
                return (
                  <div
                    key={entry.id}
                    className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border-2 border-ink p-3 ${
                      log?.status === 'present'
                        ? 'bg-mint-soft'
                        : log?.status === 'absent'
                          ? 'bg-coral-soft'
                          : log?.status === 'cancelled'
                            ? 'bg-black/5 opacity-80'
                            : 'bg-white'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span
                          className={`rounded border border-ink/40 px-1.5 py-0.5 font-hand text-sm font-bold leading-none ${c.bg} ${c.text}`}
                        >
                          {sub.code}
                        </span>
                        {entry.start && (
                          <span className="text-[10px] font-bold text-muted">
                            {formatTime12h(entry.start)}
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 truncate text-[11px] font-semibold text-muted">
                        {sub.name}
                      </p>
                    </div>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() =>
                          onMarkClass({
                            subjectId: sub.id,
                            slotId: entry.slotId,
                            date: selectedDate,
                            status: 'present',
                          })
                        }
                        className={`rounded-md border-2 border-ink px-2 py-1 text-[11px] font-extrabold ${
                          log?.status === 'present'
                            ? 'bg-[#1f9d55] text-white'
                            : 'bg-mint/60 text-mint-deep'
                        }`}
                      >
                        P
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onMarkClass({
                            subjectId: sub.id,
                            slotId: entry.slotId,
                            date: selectedDate,
                            status: 'absent',
                          })
                        }
                        className={`rounded-md border-2 border-ink px-2 py-1 text-[11px] font-extrabold ${
                          log?.status === 'absent'
                            ? 'bg-[#cf2f25] text-white'
                            : 'bg-coral/60 text-coral-deep'
                        }`}
                      >
                        A
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onMarkClass({
                            subjectId: sub.id,
                            slotId: entry.slotId,
                            date: selectedDate,
                            status: 'cancelled',
                          })
                        }
                        className={`rounded-md border-2 border-ink px-1.5 py-1 text-[11px] font-bold ${
                          log?.status === 'cancelled'
                            ? 'bg-ink text-white'
                            : 'bg-white text-muted'
                        }`}
                      >
                        Off
                      </button>
                      {log && (
                        <button
                          type="button"
                          onClick={() => onUndoLog(log.id)}
                          className="rounded p-1 text-muted hover:text-ink"
                          title="Undo"
                          aria-label="Undo mark"
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>

                    {log?.status === 'absent' && (
                      <div className="flex w-full flex-wrap items-center gap-1.5 border-t border-dashed border-ink/15 pt-2">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-muted">
                          Tag:
                        </span>
                        {(
                          [
                            { id: 'medical', label: 'Medical' },
                            { id: 'od', label: 'OD / Event' },
                            { id: 'personal', label: 'Personal' },
                          ] as { id: AbsenceReason; label: string }[]
                        ).map((opt) => {
                          const active = log.reason === opt.id;
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() =>
                                onMarkClass({
                                  subjectId: sub.id,
                                  slotId: entry.slotId,
                                  date: selectedDate,
                                  status: 'absent',
                                  reason: active ? null : opt.id,
                                })
                              }
                              className={`rounded-md border px-2 py-0.5 text-[10px] font-extrabold transition-colors ${
                                active
                                  ? opt.id === 'personal'
                                    ? 'border-ink bg-ink text-white'
                                    : 'border-sky-deep bg-sky text-sky-deep'
                                  : 'border-ink/25 bg-white text-muted hover:border-ink hover:text-ink'
                              }`}
                            >
                              {opt.label}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}

              {extraLogs.map((log) => {
                const sub = subjectMap.get(log.subjectId);
                return (
                  <div
                    key={log.id}
                    className="flex items-center justify-between gap-2 rounded-lg border border-ink/25 bg-white px-3 py-2 text-xs"
                  >
                    <span className="font-bold text-ink">
                      {sub?.code ?? 'Class'} <span className="font-normal text-muted">(extra)</span>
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
                        {log.status}
                      </span>
                      <button
                        type="button"
                        onClick={() => onUndoLog(log.id)}
                        className="text-muted hover:text-coral-deep"
                        aria-label="Undo extra mark"
                      >
                        <RotateCcw className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </>
          )}
        </div>
      </section>
    </div>
  );
};
