import { Subject } from '../types';
import { calculateBunkVerdict, formatPct, getOverallTotals } from './attendance';

function csvEscape(value: string | number): string {
  let str = String(value);
  // Mitigate CSV formula injection in Excel/Sheets
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function downloadAttendanceCSV(
  subjects: Subject[],
  defaultTarget: number,
  studentLabel = 'student'
): void {
  const headers = [
    'Code',
    'Subject Name',
    'Type',
    'Present',
    'Absent',
    'Total',
    'Attendance %',
    'Target %',
    'Status',
    'Safe Skips / Classes Needed',
  ];

  const rows: (string | number)[][] = [headers];

  for (const s of subjects) {
    const target = s.targetOverride ?? defaultTarget;
    const v = calculateBunkVerdict(s.present, s.total, target);
    rows.push([
      s.code,
      s.name,
      s.type,
      s.present,
      Math.max(0, s.total - s.present),
      s.total,
      formatPct(v.percent),
      `${target}%`,
      v.status,
      v.headline,
    ]);
  }

  const overall = getOverallTotals(subjects);
  const ov = calculateBunkVerdict(overall.present, overall.total, defaultTarget);
  rows.push([]);
  rows.push([
    'OVERALL',
    'All Subjects',
    '-',
    overall.present,
    Math.max(0, overall.total - overall.present),
    overall.total,
    formatPct(ov.percent),
    `${defaultTarget}%`,
    ov.status,
    ov.headline,
  ]);

  const csv = rows.map((r) => r.map(csvEscape).join(',')).join('\r\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const safeName = studentLabel.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'student';
  a.href = url;
  a.download = `dinchariya-attendance-${safeName}-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}
