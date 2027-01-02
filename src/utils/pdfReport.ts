import { AttendanceLog, AuthUser, Subject } from '../types';
import {
  calcPercentage,
  calculateBunkVerdict,
  calculateMedicalOdTotals,
  formatPct,
  getOverallTotals,
} from './attendance';

function esc(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function printAttendanceReportPDF(params: {
  user?: AuthUser | null;
  subjects: Subject[];
  logs: AttendanceLog[];
  targetPercent: number;
}): void {
  const { user, subjects, logs, targetPercent } = params;
  const overall = getOverallTotals(subjects);
  const overallPct = calcPercentage(overall.present, overall.total);
  const medOd = calculateMedicalOdTotals(subjects, logs);
  const safeCount = subjects.filter(
    (s) => calculateBunkVerdict(s.present, s.total, s.targetOverride ?? targetPercent).status === 'safe'
  ).length;
  const belowCount = subjects.filter(
    (s) => calculateBunkVerdict(s.present, s.total, s.targetOverride ?? targetPercent).status === 'danger'
  ).length;

  const todayStr = new Date().toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });

  const rowsHtml = subjects
    .map((s) => {
      const target = s.targetOverride ?? targetPercent;
      const pct = calcPercentage(s.present, s.total);
      const v = calculateBunkVerdict(s.present, s.total, target);
      const exc = medOd.excusedBySubject.get(s.id) ?? 0;
      const adjPct = calcPercentage(Math.min(s.total, s.present + exc), s.total);
      const statusText =
        v.status === 'empty'
          ? 'No classes'
          : v.status === 'safe'
            ? `Safe (skip ${v.canBunk})`
            : v.status === 'borderline'
              ? 'Borderline (0 skips)'
              : `Attend next ${v.mustAttend}`;
      const badgeColor =
        v.status === 'danger'
          ? '#cf2f25'
          : v.status === 'borderline'
            ? '#a16207'
            : v.status === 'safe'
              ? '#157f3d'
              : '#5c6066';

      return `
        <tr>
          <td><strong>${esc(s.code)}</strong></td>
          <td>${esc(s.name)}</td>
          <td>${esc(s.type)}</td>
          <td style="text-align:center;">${Math.max(1, s.weight ?? 1)}x</td>
          <td style="text-align:center;">${s.present} / ${s.total}</td>
          <td style="text-align:right;font-weight:700;color:${badgeColor};">${formatPct(pct)}</td>
          <td style="text-align:right;">${exc > 0 ? `${formatPct(adjPct)} (+${exc})` : '—'}</td>
          <td style="color:${badgeColor};font-weight:600;">${esc(statusText)}</td>
        </tr>`;
    })
    .join('');

  const html = `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>DinChariya Attendance Report - ${esc(user?.fullName || 'Student')}</title>
  <style>
    * { box-sizing: border-box; }
    body { font-family: system-ui, -apple-system, 'Segoe UI', sans-serif; color: #1d1f21; margin: 0; padding: 28px; background: #fff; }
    .header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 3px solid #1d1f21; padding-bottom: 14px; margin-bottom: 20px; }
    .brand { font-size: 24px; font-weight: 800; letter-spacing: -0.5px; }
    .brand span { background: #f7d84a; padding: 1px 6px; border-radius: 4px; }
    .meta { font-size: 12px; color: #555; margin-top: 4px; }
    .kpis { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; margin-bottom: 20px; }
    .kpi { border: 2px solid #1d1f21; border-radius: 8px; padding: 10px 12px; background: #faf9f4; }
    .kpi .val { font-size: 22px; font-weight: 800; }
    .kpi .lbl { font-size: 10px; text-transform: uppercase; letter-spacing: 0.6px; color: #555; font-weight: 700; margin-top: 2px; }
    table { width: 100%; border-collapse: collapse; font-size: 12px; }
    th { text-align: left; background: #f3f2ea; border: 1.5px solid #1d1f21; padding: 8px; font-size: 10px; text-transform: uppercase; letter-spacing: 0.5px; }
    td { border: 1px solid #c9c7bd; padding: 8px; }
    .foot { margin-top: 22px; padding-top: 10px; border-top: 1px dashed #aaa; font-size: 11px; color: #666; display: flex; justify-content: space-between; }
    @media print {
      body { padding: 14px; }
      @page { margin: 12mm; }
    }
  </style>
</head>
<body>
  <div class="header">
    <div>
      <div class="brand">Din<span>Chariya</span> Attendance Report</div>
      <div class="meta">
        ${esc(user?.fullName || 'Student')}
        ${user?.rollNumber ? ` · Roll: ${esc(user.rollNumber)}` : ''}
        ${user?.className ? ` · ${esc(user.className)}` : ''}
        ${user?.branch ? ` (${esc(user.branch)} Sem ${esc(user.semester)})` : ''}
      </div>
    </div>
    <div style="text-align:right;font-size:12px;color:#555;">
      <div><strong>Generated:</strong> ${esc(todayStr)}</div>
      <div><strong>Target:</strong> ${targetPercent}%</div>
    </div>
  </div>

  <div class="kpis">
    <div class="kpi"><div class="val">${formatPct(overallPct)}</div><div class="lbl">Overall (${overall.present}/${overall.total})</div></div>
    <div class="kpi"><div class="val">${medOd.totalExcused > 0 ? formatPct(medOd.adjustedPct) : '—'}</div><div class="lbl">${medOd.totalExcused > 0 ? `With Med/OD (+${medOd.totalExcused})` : 'No Med/OD Tags'}</div></div>
    <div class="kpi"><div class="val" style="color:#157f3d;">${safeCount}</div><div class="lbl">Safe Subjects</div></div>
    <div class="kpi"><div class="val" style="color:#cf2f25;">${belowCount}</div><div class="lbl">Below Target</div></div>
  </div>

  <table>
    <thead>
      <tr>
        <th>Code</th>
        <th>Subject</th>
        <th>Type</th>
        <th style="text-align:center;">Wt</th>
        <th style="text-align:center;">Attended / Total</th>
        <th style="text-align:right;">Raw %</th>
        <th style="text-align:right;">With Med/OD</th>
        <th>Status</th>
      </tr>
    </thead>
    <tbody>
      ${rowsHtml || '<tr><td colspan="8" style="text-align:center;color:#777;padding:18px;">No subjects recorded yet.</td></tr>'}
    </tbody>
  </table>

  <div class="foot">
    <span>Generated by DinChariya (dinchariya.vercel.app)</span>
    <span>Private personal attendance summary</span>
  </div>
</body>
</html>`;

  // Hidden iframe print works cleanly on mobile & desktop without popup blockers
  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  document.body.appendChild(iframe);

  const doc = iframe.contentDocument || iframe.contentWindow?.document;
  if (!doc) {
    iframe.remove();
    return;
  }
  doc.open();
  doc.write(html);
  doc.close();

  window.setTimeout(() => {
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } finally {
      window.setTimeout(() => iframe.remove(), 2000);
    }
  }, 250);
}
