import React, { useMemo, useState } from 'react';
import {
  Check,
  Download,
  Edit3,
  FileText,
  Minus,
  Plus,
  Trash2,
  X,
  TrendingUp,
  TrendingDown,
} from 'lucide-react';
import { AttendanceLog, AuthUser, Subject, SubjectColor } from '../types';
import {
  COLOR_STYLES,
  calcPercentage,
  calculateBunkVerdict,
  calculateMedicalOdTotals,
  formatPct,
} from '../utils/attendance';
import { downloadAttendanceCSV } from '../utils/csvExport';
import { printAttendanceReportPDF } from '../utils/pdfReport';
import { TargetCriteriaButton } from './TargetCriteriaButton';

interface SubjectsViewProps {
  subjects: Subject[];
  logs?: AttendanceLog[];
  user?: AuthUser | null;
  targetPercent: number;
  readOnly?: boolean;
  onChangeTarget: (nextTarget: number) => void;
  onAddSubject: (subject: Omit<Subject, 'id'>) => void;
  onUpdateSubject: (id: string, patch: Partial<Subject>) => void;
  onDeleteSubject: (id: string) => void;
  onQuickMark: (subjectId: string, status: 'present' | 'absent') => void;
}

const COLOR_OPTIONS: SubjectColor[] = [
  'sky',
  'peach',
  'mint',
  'lavender',
  'coral',
  'highlight',
];

export const SubjectsView: React.FC<SubjectsViewProps> = ({
  subjects,
  logs = [],
  user,
  targetPercent,
  readOnly = false,
  onChangeTarget,
  onAddSubject,
  onUpdateSubject,
  onDeleteSubject,
  onQuickMark,
}) => {
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Subject | null>(null);
  const [simOffsets, setSimOffsets] = useState<Record<string, { attend: number; bunk: number }>>({});

  // Form fields
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [type, setType] = useState<Subject['type']>('Lecture');
  const [color, setColor] = useState<SubjectColor>('sky');
  const [present, setPresent] = useState(0);
  const [total, setTotal] = useState(0);
  const [customTarget, setCustomTarget] = useState('');
  const [weight, setWeight] = useState(1);
  const [formError, setFormError] = useState<string | null>(null);

  const medOd = useMemo(() => calculateMedicalOdTotals(subjects, logs), [subjects, logs]);

  const summary = useMemo(() => {
    let safe = 0;
    let danger = 0;
    let totalBunkBuffer = 0;
    subjects.forEach((s) => {
      const v = calculateBunkVerdict(s.present, s.total, s.targetOverride ?? targetPercent);
      if (v.status === 'safe') {
        safe += 1;
        totalBunkBuffer += v.canBunk;
      } else if (v.status === 'danger') {
        danger += 1;
      }
    });
    return { safe, danger, totalBunkBuffer };
  }, [subjects, targetPercent]);

  const openAdd = () => {
    setEditing(null);
    setCode('');
    setName('');
    setType('Lecture');
    setColor(COLOR_OPTIONS[subjects.length % COLOR_OPTIONS.length]);
    setPresent(0);
    setTotal(0);
    setCustomTarget('');
    setWeight(1);
    setFormError(null);
    setModalOpen(true);
  };

  const openEdit = (s: Subject) => {
    setEditing(s);
    setCode(s.code);
    setName(s.name);
    setType(s.type);
    setColor(s.color);
    setPresent(s.present);
    setTotal(s.total);
    setCustomTarget(s.targetOverride ? String(s.targetOverride) : '');
    setWeight(Math.max(1, s.weight ?? 1));
    setFormError(null);
    setModalOpen(true);
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const cleanCode = code.trim().toUpperCase().slice(0, 8);
    if (!cleanCode) {
      setFormError('Subject code is required.');
      return;
    }
    if (total < present) {
      setFormError('Total classes cannot be less than present classes.');
      return;
    }
    const dup = subjects.find(
      (s) => s.code.toUpperCase() === cleanCode && s.id !== editing?.id
    );
    if (dup) {
      setFormError(`A subject with code "${cleanCode}" already exists.`);
      return;
    }
    const safePresent = Math.max(0, present);
    const safeTotal = Math.max(safePresent, total);
    const parsedTarget = customTarget.trim()
      ? Math.min(99, Math.max(1, Number(customTarget) || targetPercent))
      : undefined;

    if (editing) {
      onUpdateSubject(editing.id, {
        code: code.trim().toUpperCase().slice(0, 8),
        name: name.trim() || code.trim().toUpperCase(),
        type,
        color,
        present: safePresent,
        total: safeTotal,
        targetOverride: parsedTarget,
        weight: Math.min(4, Math.max(1, weight)),
      });
    } else {
      onAddSubject({
        code: code.trim().toUpperCase().slice(0, 8),
        name: name.trim() || code.trim().toUpperCase(),
        type,
        color,
        present: safePresent,
        total: safeTotal,
        targetOverride: parsedTarget,
        weight: Math.min(4, Math.max(1, weight)),
      });
    }
    setModalOpen(false);
  };

  const adjustSim = (id: string, kind: 'attend' | 'bunk', delta: number) => {
    setSimOffsets((prev) => {
      const curr = prev[id] ?? { attend: 0, bunk: 0 };
      const next = {
        ...curr,
        [kind]: Math.max(0, Math.min(20, curr[kind] + delta)),
      };
      return { ...prev, [id]: next };
    });
  };

  return (
    <div className="space-y-6">
      {/* Header row */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-hand text-3xl font-bold text-ink sm:text-4xl">
            Subjects
          </h1>
          <p className="text-xs font-semibold text-muted">
            Track attendance counts, thresholds, and safe skip margins per subject.
          </p>
        </div>
        {!readOnly && (
          <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
            <TargetCriteriaButton
              targetPercent={targetPercent}
              onChangeTarget={onChangeTarget}
              align="left"
            />
            {subjects.length > 0 && (
              <>
                <button
                  type="button"
                  onClick={() => downloadAttendanceCSV(subjects, targetPercent)}
                  className="ink-btn inline-flex items-center gap-1.5 bg-white px-3 py-2 text-xs font-extrabold text-ink"
                  title="Download CSV attendance report"
                >
                  <Download className="h-4 w-4" />
                  CSV
                </button>
                <button
                  type="button"
                  onClick={() => printAttendanceReportPDF({ user, subjects, logs, targetPercent })}
                  className="ink-btn inline-flex items-center gap-1.5 bg-sky px-3 py-2 text-xs font-extrabold text-sky-deep"
                  title="Print or save PDF attendance report"
                >
                  <FileText className="h-4 w-4" />
                  PDF
                </button>
              </>
            )}
            <button
              type="button"
              onClick={openAdd}
              className="ink-btn inline-flex items-center gap-1.5 bg-highlight px-4 py-2 text-sm font-extrabold text-ink"
            >
              <Plus className="h-4 w-4" />
              Add Subject
            </button>
          </div>
        )}
      </div>

      {/* Summary pills */}
      <div className="grid grid-cols-3 items-stretch gap-2 sm:gap-3">
        <div className="ink-card flex flex-col justify-center bg-mint-soft p-2.5 text-center sm:p-4">
          <p className="font-marker text-3xl font-bold leading-none text-mint-deep sm:text-4xl">
            {summary.safe}
          </p>
          <p className="mt-1 text-[10px] font-bold uppercase tracking-wide text-muted sm:text-[11px]">
            Safe
          </p>
        </div>
        <div className="ink-card flex flex-col justify-center bg-coral-soft p-2.5 text-center sm:p-4">
          <p className="font-marker text-3xl font-bold leading-none text-coral-deep sm:text-4xl">
            {summary.danger}
          </p>
          <p className="mt-1 text-[10px] font-bold uppercase tracking-wide text-muted sm:text-[11px]">
            Below Target
          </p>
        </div>
        <div className="ink-card flex flex-col justify-center bg-[#fdf8d7] p-2.5 text-center sm:p-4">
          <p className="font-marker text-3xl font-bold leading-none text-ink sm:text-4xl">
            {summary.totalBunkBuffer}
          </p>
          <p className="mt-1 text-[10px] font-bold uppercase tracking-wide text-muted sm:text-[11px]">
            Skips Left
          </p>
        </div>
      </div>

      {/* Subject cards grid */}
      {subjects.length === 0 ? (
        <div className="ink-card p-10 text-center">
          <p className="font-hand text-2xl font-bold text-ink">No subjects yet!</p>
          <p className="mt-1 text-sm text-muted">
            Add your subjects to calculate exact safe bunks & recovery classes.
          </p>
          <button
            type="button"
            onClick={openAdd}
            className="ink-btn mt-4 bg-highlight px-5 py-2 text-sm font-extrabold"
          >
            + Add First Subject
          </button>
        </div>
      ) : (
        <div className="grid gap-5 md:grid-cols-2">
          {subjects.map((subject) => {
            const target = subject.targetOverride ?? targetPercent;
            const c = COLOR_STYLES[subject.color];
            const sim = simOffsets[subject.id] ?? { attend: 0, bunk: 0 };
            const isSimulating = sim.attend > 0 || sim.bunk > 0;

            const effPresent = subject.present + sim.attend;
            const effTotal = subject.total + sim.attend + sim.bunk;
            const verdict = calculateBunkVerdict(effPresent, effTotal, target);
            const actualPct = calcPercentage(subject.present, subject.total);

            return (
              <article key={subject.id} className="ink-card flex flex-col justify-between p-5">
                <div>
                  {/* Card header */}
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-2.5">
                      <span
                        className={`mt-0.5 rounded-lg border-2 border-ink px-2.5 py-1 font-hand text-lg font-bold leading-none shadow-[1.5px_1.5px_0_#1d1f21] ${c.bg} ${c.text}`}
                      >
                        {subject.code}
                      </span>
                      <div>
                        <h3 className="text-sm font-extrabold leading-snug text-ink">
                          {subject.name}
                        </h3>
                        <p className="text-[11px] font-semibold text-muted">
                          {subject.type}
                          {(subject.weight ?? 1) > 1 ? ` · ${subject.weight}x units` : ''}
                          {` · Target ${target}%`}
                          {subject.targetOverride ? ' (custom)' : ''}
                          {(medOd.excusedBySubject.get(subject.id) ?? 0) > 0
                            ? ` · With Med/OD: ${formatPct(
                                calcPercentage(
                                  Math.min(
                                    subject.total,
                                    subject.present + (medOd.excusedBySubject.get(subject.id) ?? 0)
                                  ),
                                  subject.total
                                )
                              )}`
                            : ''}
                        </p>
                      </div>
                    </div>

                    {!readOnly && (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openEdit(subject)}
                          className="rounded-md p-1.5 text-muted hover:bg-black/5 hover:text-ink"
                          title="Edit subject"
                          aria-label={`Edit ${subject.code}`}
                        >
                          <Edit3 className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteSubject(subject.id)}
                          className="rounded-md p-1.5 text-muted hover:bg-coral-soft hover:text-coral-deep"
                          title="Delete subject"
                          aria-label={`Delete ${subject.code}`}
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Big number + count */}
                  <div className="mt-4 flex items-end justify-between">
                    <div>
                      <div className="flex items-baseline gap-2">
                        <span
                          className={`font-marker text-5xl font-bold leading-none ${
                            verdict.status === 'danger'
                              ? 'text-coral-deep'
                              : verdict.status === 'borderline'
                                ? 'text-amber-600'
                                : verdict.status === 'empty'
                                  ? 'text-muted'
                                  : 'text-mint-deep'
                          }`}
                        >
                          {formatPct(verdict.percent)}
                        </span>
                        {isSimulating && (
                          <span className="inline-flex items-center gap-0.5 rounded bg-highlight px-1.5 py-0.5 text-[10px] font-extrabold text-ink">
                            was {formatPct(actualPct)}
                          </span>
                        )}
                      </div>
                      <p className="mt-1 font-hand text-base font-bold text-muted">
                        {effPresent} / {effTotal} classes
                        {isSimulating && ' (simulated)'}
                      </p>
                    </div>

                    {/* 1-Tap real attendance buttons (faculty/admin only; students use What-If below) */}
                    {readOnly ? (
                      <span className="rounded-lg border border-ink/30 bg-[#f6f4e6] px-2.5 py-1 text-[10px] font-bold uppercase text-muted">
                        Missed: {Math.max(0, subject.total - subject.present)}
                      </span>
                    ) : (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => onQuickMark(subject.id, 'present')}
                          className="ink-btn flex items-center gap-1 bg-mint px-2.5 py-1.5 text-xs font-extrabold text-mint-deep"
                          title="Mark 1 Present"
                        >
                          <Check className="h-3.5 w-3.5 stroke-[3]" />
                          +P
                        </button>
                        <button
                          type="button"
                          onClick={() => onQuickMark(subject.id, 'absent')}
                          className="ink-btn flex items-center gap-1 bg-coral px-2.5 py-1.5 text-xs font-extrabold text-coral-deep"
                          title="Mark 1 Absent"
                        >
                          <X className="h-3.5 w-3.5 stroke-[3]" />
                          +A
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Progress bar with target tick */}
                  <div className="relative mt-3">
                    <div className="h-3.5 w-full overflow-hidden rounded-full border-2 border-ink bg-[#eceae0]">
                      <div
                        className={`h-full transition-all duration-300 ${
                          verdict.status === 'danger'
                            ? 'bg-[#e35449]'
                            : verdict.status === 'borderline'
                              ? 'bg-[#eab308]'
                              : 'bg-[#28a85c]'
                        }`}
                        style={{ width: `${Math.min(100, verdict.percent)}%` }}
                      />
                    </div>
                    <div
                      className="pointer-events-none absolute -top-1 bottom-[-4px] w-0.5 bg-ink"
                      style={{ left: `${target}%` }}
                    />
                  </div>

                  {/* Video-style verdict box */}
                  <div
                    className={`mt-4 flex items-center justify-between gap-3 rounded-xl border-2 border-ink px-3.5 py-2.5 ${
                      verdict.status === 'danger'
                        ? 'bg-coral text-coral-deep'
                        : verdict.status === 'borderline'
                          ? 'bg-highlight text-ink'
                          : verdict.status === 'empty'
                            ? 'bg-[#f6f4e6] text-muted'
                            : 'bg-mint text-mint-deep'
                    }`}
                  >
                    <div>
                      <p className="font-hand text-xl font-bold leading-none">
                        {verdict.status === 'safe'
                          ? 'Safe to skip'
                          : verdict.status === 'danger'
                            ? `Attend to reach ${target}%`
                            : verdict.status === 'borderline'
                              ? 'At threshold'
                              : 'No classes yet'}
                      </p>
                      <p className="mt-1 text-[11px] font-semibold opacity-90">
                        {verdict.subtext}
                      </p>
                    </div>
                    {(verdict.status === 'safe' || verdict.status === 'danger') && (
                      <div className="shrink-0 text-right">
                        <span className="font-marker text-4xl font-bold leading-none">
                          {verdict.status === 'safe'
                            ? verdict.canBunk
                            : verdict.mustAttend}
                        </span>
                        <span className="block text-[10px] font-extrabold uppercase">
                          class
                        </span>
                      </div>
                    )}
                  </div>
                </div>

                {/* Inline What-If Simulator */}
                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t-2 border-dashed border-ink/15 pt-3 text-xs">
                  <div className="flex items-center gap-1.5">
                    <TrendingUp className="h-3.5 w-3.5 text-mint-deep" />
                    <span className="font-bold text-muted">Attend:</span>
                    <button
                      type="button"
                      onClick={() => adjustSim(subject.id, 'attend', -1)}
                      className="rounded border border-ink/40 bg-white p-0.5 hover:bg-mint"
                    >
                      <Minus className="h-3 w-3" />
                    </button>
                    <span className="w-4 text-center font-extrabold">{sim.attend}</span>
                    <button
                      type="button"
                      onClick={() => adjustSim(subject.id, 'attend', 1)}
                      className="rounded border border-ink/40 bg-white p-0.5 hover:bg-mint"
                    >
                      <Plus className="h-3 w-3" />
                    </button>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <TrendingDown className="h-3.5 w-3.5 text-coral-deep" />
                    <span className="font-bold text-muted">Bunk:</span>
                    <button
                      type="button"
                      onClick={() => adjustSim(subject.id, 'bunk', -1)}
                      className="rounded border border-ink/40 bg-white p-0.5 hover:bg-coral"
                    >
                      <Minus className="h-3 w-3" />
                    </button>
                    <span className="w-4 text-center font-extrabold">{sim.bunk}</span>
                    <button
                      type="button"
                      onClick={() => adjustSim(subject.id, 'bunk', 1)}
                      className="rounded border border-ink/40 bg-white p-0.5 hover:bg-coral"
                    >
                      <Plus className="h-3 w-3" />
                    </button>
                  </div>

                  {isSimulating && (
                    <button
                      type="button"
                      onClick={() =>
                        setSimOffsets((prev) => ({
                          ...prev,
                          [subject.id]: { attend: 0, bunk: 0 },
                        }))
                      }
                      className="text-[11px] font-extrabold text-sky-deep underline"
                    >
                      Reset
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Add / Edit Subject Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[2px]"
          onClick={() => setModalOpen(false)}
        >
          <form
            onSubmit={handleSave}
            className="animate-pop ink-card w-full max-w-md p-6"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b-2 border-dashed border-ink/20 pb-3">
              <h2 className="font-hand text-2xl font-bold">
                {editing ? `Edit ${editing.code}` : 'Add New Subject'}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-lg border-2 border-ink p-1 hover:bg-coral"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-4">
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="text-xs font-bold uppercase text-muted">Short Code</label>
                  <input
                    type="text"
                    required
                    maxLength={8}
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    placeholder="Code"
                    className="mt-1 w-full rounded-lg border-2 border-ink bg-white px-3 py-2 text-sm font-extrabold uppercase"
                  />
                </div>
                <div className="col-span-2">
                  <label className="text-xs font-bold uppercase text-muted">Full Name</label>
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Subject name"
                    className="mt-1 w-full rounded-lg border-2 border-ink bg-white px-3 py-2 text-sm font-semibold"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="text-xs font-bold uppercase text-muted">Type</label>
                  <select
                    value={type}
                    onChange={(e) => setType(e.target.value as Subject['type'])}
                    className="mt-1 w-full rounded-lg border-2 border-ink bg-white px-2.5 py-2 text-sm font-bold"
                  >
                    <option value="Lecture">Lecture</option>
                    <option value="Lab">Lab</option>
                    <option value="Tutorial">Tutorial</option>
                  </select>
                </div>
                <div>
                  <label className="text-xs font-bold uppercase text-muted">Units</label>
                  <select
                    value={weight}
                    onChange={(e) => setWeight(Number(e.target.value) || 1)}
                    className="mt-1 w-full rounded-lg border-2 border-ink bg-white px-2.5 py-2 text-sm font-bold"
                    title="How many attendance units each class counts for (e.g. 2x for a 2-hour lab)"
                  >
                    <option value={1}>1x</option>
                    <option value={2}>2x Lab</option>
                    <option value={3}>3x Lab</option>
                    <option value={4}>4x</option>
                  </select>
                </div>
                <div>
                  <label className="text-xs font-bold uppercase text-muted">
                    Target %
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={99}
                    value={customTarget}
                    onChange={(e) => setCustomTarget(e.target.value)}
                    placeholder={`${targetPercent}`}
                    className="mt-1 w-full rounded-lg border-2 border-ink bg-white px-2.5 py-2 text-sm font-bold"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-bold uppercase text-muted">
                    Present Classes
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={present}
                    onChange={(e) => setPresent(Number(e.target.value) || 0)}
                    className="mt-1 w-full rounded-lg border-2 border-ink bg-white px-3 py-2 text-sm font-extrabold"
                  />
                </div>
                <div>
                  <label className="text-xs font-bold uppercase text-muted">
                    Total Classes
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={total}
                    onChange={(e) => setTotal(Number(e.target.value) || 0)}
                    className="mt-1 w-full rounded-lg border-2 border-ink bg-white px-3 py-2 text-sm font-extrabold"
                  />
                </div>
              </div>

              <div>
                <label className="text-xs font-bold uppercase text-muted">Sticky Color</label>
                <div className="mt-1.5 flex gap-2">
                  {COLOR_OPTIONS.map((opt) => (
                    <button
                      key={opt}
                      type="button"
                      onClick={() => setColor(opt)}
                      className={`h-8 w-8 rounded-lg border-2 transition-transform ${
                        COLOR_STYLES[opt].bg
                      } ${
                        color === opt
                          ? 'scale-110 border-ink shadow-ink-sm ring-2 ring-ink/30'
                          : 'border-ink/40'
                      }`}
                      aria-label={opt}
                    />
                  ))}
                </div>
              </div>

              {formError && (
                <div className="rounded-lg border-2 border-ink bg-coral-soft px-3 py-2 text-xs font-bold text-coral-deep">
                  {formError}
                </div>
              )}

              <div className="flex gap-2.5 pt-2">
                <button
                  type="submit"
                  className="ink-btn flex-1 bg-highlight py-2.5 text-sm font-extrabold"
                >
                  {editing ? 'Save Changes' : 'Add Subject'}
                </button>
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="ink-btn bg-white px-4 py-2.5 text-sm font-bold"
                >
                  Cancel
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
