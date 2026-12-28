import { DayOfWeek, Subject, TimetableEntry } from '../types';

const DAY_TO_INDEX: Record<DayOfWeek, number> = {
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

function nextOccurrence(day: DayOfWeek): Date {
  const now = new Date();
  const target = DAY_TO_INDEX[day];
  const diff = (target - now.getDay() + 7) % 7;
  const dt = new Date(now.getFullYear(), now.getMonth(), now.getDate() + diff);
  return dt;
}

function formatICSDateTime(date: Date, hhmm: string): string {
  const [hStr, mStr] = hhmm.split(':');
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  const hh = String(Number(hStr) || 0).padStart(2, '0');
  const mm = String(Number(mStr) || 0).padStart(2, '0');
  return `${y}${m}${d}T${hh}${mm}00`;
}

function escapeICS(text: string): string {
  return text.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,');
}

export function downloadTimetableICS(
  timetable: TimetableEntry[],
  subjects: Subject[],
  calendarName = 'DinChariya Timetable'
): void {
  const subMap = new Map(subjects.map((s) => [s.id, s]));
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//DinChariya//Attendance Register//EN',
    'CALSCALE:GREGORIAN',
    `X-WR-CALNAME:${escapeICS(calendarName)}`,
  ];

  timetable.forEach((entry, idx) => {
    const sub = subMap.get(entry.subjectId);
    if (!sub || !entry.start || !entry.end) return;
    const baseDate = nextOccurrence(entry.day);
    const dtStart = formatICSDateTime(baseDate, entry.start);
    const dtEnd = formatICSDateTime(baseDate, entry.end);
    const summary = sub.name && sub.name !== sub.code ? `${sub.code} — ${sub.name}` : sub.code;

    lines.push(
      'BEGIN:VEVENT',
      `UID:dinchariya-${entry.id}-${idx}@dinchariya.app`,
      `DTSTART:${dtStart}`,
      `DTEND:${dtEnd}`,
      'RRULE:FREQ=WEEKLY',
      `SUMMARY:${escapeICS(summary)}`,
      `DESCRIPTION:${escapeICS(`${sub.type} scheduled via DinChariya`)}`,
      'BEGIN:VALARM',
      'ACTION:DISPLAY',
      `DESCRIPTION:${escapeICS(`Mark attendance for ${sub.code}`)}`,
      'TRIGGER;RELATED=END:-PT5M',
      'END:VALARM',
      'END:VEVENT'
    );
  });

  lines.push('END:VCALENDAR');

  const blob = new Blob([lines.join('\r\n')], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'dinchariya-timetable.ics';
  a.click();
  URL.revokeObjectURL(url);
}
