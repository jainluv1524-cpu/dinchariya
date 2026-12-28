import React, { useMemo, useRef, useState } from 'react';
import {
  Camera,
  Check,
  Clock,
  FileSpreadsheet,
  Plus,
  ScanLine,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  DayOfWeek,
  Subject,
  SubjectColor,
  TimeSlot,
  TimetableEntry,
} from '../types';
import { COLOR_STYLES, DAYS, DAY_FULL, formatTime12h } from '../utils/attendance';

interface TimetableViewProps {
  subjects: Subject[];
  timeSlots: TimeSlot[];
  timetable: TimetableEntry[];
  geminiApiKey?: string;
  readOnly?: boolean;
  onSetCell: (day: DayOfWeek, slotId: string, subjectId: string | null) => void;
  onAddSlot: (start: string, end: string) => void;
  onGenerateSlots: (slots: { start: string; end: string }[], replaceExisting: boolean) => void;
  onDeleteSlot: (slotId: string) => void;
  onBulkImport: (data: {
    subjects: Subject[];
    timeSlots: TimeSlot[];
    timetable: TimetableEntry[];
  }) => void;
  onOpenSettings: () => void;
}

const PALETTE: SubjectColor[] = ['sky', 'peach', 'mint', 'lavender', 'coral', 'highlight'];

function formatTimeLabel(hhmm: string): string {
  const [hStr, mStr] = hhmm.split(':');
  let h = Number(hStr);
  const m = Number(mStr) || 0;
  if (!Number.isFinite(h)) return hhmm;
  const suffix = h >= 12 ? 'PM' : 'AM';
  h = h % 12 || 12;
  return `${h}:${String(m).padStart(2, '0')} ${suffix}`;
}

export const TimetableView: React.FC<TimetableViewProps> = ({
  subjects,
  timeSlots,
  timetable,
  geminiApiKey,
  readOnly = false,
  onSetCell,
  onAddSlot,
  onGenerateSlots,
  onDeleteSlot,
  onBulkImport,
  onOpenSettings,
}) => {
  const fileRef = useRef<HTMLInputElement>(null);
  const [mobileDay, setMobileDay] = useState<DayOfWeek>('Mon');
  const [pickerCell, setPickerCell] = useState<{ day: DayOfWeek; slotId: string } | null>(
    null
  );
  const [slotModalOpen, setSlotModalOpen] = useState(false);
  const [newStart, setNewStart] = useState('');
  const [newEnd, setNewEnd] = useState('');

  // Custom multi-slot generator (any number of classes per day!)
  const [genOpen, setGenOpen] = useState(false);
  const [genCount, setGenCount] = useState(6);
  const [genStart, setGenStart] = useState('09:00');
  const [genDuration, setGenDuration] = useState(60);
  const [genGap, setGenGap] = useState(0);
  const [genReplace, setGenReplace] = useState(false);

  const previewGeneratedSlots = useMemo(() => {
    const [hStr, mStr] = (genStart || '09:00').split(':');
    const startMin = (Number(hStr) || 0) * 60 + (Number(mStr) || 0);
    const count = Math.min(15, Math.max(1, Number(genCount) || 1));
    const dur = Math.min(240, Math.max(15, Number(genDuration) || 60));
    const gap = Math.min(120, Math.max(0, Number(genGap) || 0));

    const toHHMM = (mins: number) => {
      const wrapped = ((mins % 1440) + 1440) % 1440;
      const h = Math.floor(wrapped / 60);
      const m = wrapped % 60;
      return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
    };

    const list: { start: string; end: string }[] = [];
    for (let i = 0; i < count; i += 1) {
      const s = startMin + i * (dur + gap);
      const e = s + dur;
      list.push({ start: toHHMM(s), end: toHHMM(e) });
    }
    return list;
  }, [genCount, genStart, genDuration, genGap]);

  // Scanner state
  const [scanImage, setScanImage] = useState<string | null>(null);
  const [scanMime, setScanMime] = useState<string>('image/jpeg');
  const [isScanning, setIsScanning] = useState(false);
  const [scanStatus, setScanStatus] = useState<{
    kind: 'info' | 'success' | 'error';
    text: string;
  } | null>(null);

  // Quick paste modal
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteText, setPasteText] = useState('');

  const subjectMap = useMemo(() => {
    const map = new Map<string, Subject>();
    subjects.forEach((s) => map.set(s.id, s));
    return map;
  }, [subjects]);

  const entryMap = useMemo(() => {
    const map = new Map<string, TimetableEntry>();
    timetable.forEach((e) => map.set(`${e.day}|${e.slotId}`, e));
    return map;
  }, [timetable]);

  const sortedSlots = useMemo(
    () => [...timeSlots].sort((a, b) => a.start.localeCompare(b.start)),
    [timeSlots]
  );

  const handleFilePicked = (file: File) => {
    if (!file.type.startsWith('image/')) {
      setScanStatus({ kind: 'error', text: 'Please upload a PNG or JPG timetable photo.' });
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result);
      setScanImage(dataUrl);
      setScanMime(file.type || 'image/jpeg');
      setScanStatus({
        kind: 'info',
        text: geminiApiKey
          ? 'Photo loaded! Click "Auto-Scan with AI" or tap grid cells beside the photo.'
          : 'Photo pinned! Map slots directly below, or add an optional Gemini API key in Settings for auto-OCR.',
      });
    };
    reader.readAsDataURL(file);
  };

  const handleAutoScanWithGemini = async () => {
    if (!scanImage) return;
    if (!geminiApiKey) {
      setScanStatus({
        kind: 'info',
        text: 'Add your Gemini API key in Settings to enable auto-OCR, or use Paste / tap cells below.',
      });
      return;
    }

    setIsScanning(true);
    setScanStatus({ kind: 'info', text: 'Scanning timetable grid from photo...' });

    try {
      const base64 = scanImage.split(',')[1] ?? '';
      const prompt = `Extract the weekly college class timetable from this image.
Return ONLY valid JSON (no markdown fences) matching this schema:
{
  "slots": [{ "start": "09:00", "end": "10:00" }],
  "schedule": {
    "Mon": ["DBMS", "OS", null, "LAB"],
    "Tue": [], "Wed": [], "Thu": [], "Fri": [], "Sat": []
  }
}
Use short subject codes (max 8 chars, uppercase). Use null for free periods.`;

      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${encodeURIComponent(
          geminiApiKey
        )}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [
              {
                parts: [
                  { text: prompt },
                  { inline_data: { mime_type: scanMime, data: base64 } },
                ],
              },
            ],
          }),
        }
      );

      if (!res.ok) {
        throw new Error(`API returned ${res.status}`);
      }

      const json = await res.json();
      const rawText: string =
        json?.candidates?.[0]?.content?.parts?.[0]?.text ?? '';
      const cleaned = rawText
        .replace(/```json/gi, '')
        .replace(/```/g, '')
        .trim();
      const parsed = JSON.parse(cleaned) as {
        slots: { start: string; end: string }[];
        schedule: Record<string, (string | null)[]>;
      };

      const newSlots: TimeSlot[] = (parsed.slots ?? []).map((s, idx) => ({
        id: `scan-slot-${idx + 1}`,
        start: s.start,
        end: s.end,
        label: formatTimeLabel(s.start),
      }));

      const nextSubjectsMap = new Map<string, Subject>();
      subjects.forEach((s) => nextSubjectsMap.set(s.code.toUpperCase(), s));

      const nextEntries: TimetableEntry[] = [];
      DAYS.forEach((day) => {
        const row = parsed.schedule?.[day] ?? [];
        row.forEach((code, idx) => {
          if (!code || !newSlots[idx]) return;
          const cleanCode = code.trim().toUpperCase().slice(0, 8);
          if (!cleanCode) return;
          let existing = nextSubjectsMap.get(cleanCode);
          if (!existing) {
            existing = {
              id: `sub-${cleanCode.toLowerCase().replace(/[^a-z0-9]/g, '')}-${Date.now()}-${idx}`,
              code: cleanCode,
              name: cleanCode,
              type: cleanCode.includes('LAB') ? 'Lab' : 'Lecture',
              color: PALETTE[nextSubjectsMap.size % PALETTE.length],
              present: 0,
              total: 0,
            };
            nextSubjectsMap.set(cleanCode, existing);
          }
          nextEntries.push({
            id: `tt-${day}-${newSlots[idx].id}`,
            day,
            slotId: newSlots[idx].id,
            subjectId: existing.id,
          });
        });
      });

      if (newSlots.length === 0) {
        throw new Error('No time slots detected');
      }

      onBulkImport({
        subjects: Array.from(nextSubjectsMap.values()),
        timeSlots: newSlots,
        timetable: nextEntries,
      });

      setScanStatus({
        kind: 'success',
        text: `Puri classes set! Detected ${newSlots.length} slots and ${nextEntries.length} classes.`,
      });
    } catch (err) {
      setScanStatus({
        kind: 'error',
        text: `Auto-scan failed (${err instanceof Error ? err.message : 'check key/photo'}). You can map cells manually beside your pinned photo.`,
      });
    } finally {
      setIsScanning(false);
    }
  };

  const handlePasteImport = () => {
    const lines = pasteText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);

    const parsedRows = new Map<DayOfWeek, (string | null)[]>();
    let maxCols = 0;

    lines.forEach((line) => {
      const [dayPart, rest] = line.split(':');
      if (!dayPart || !rest) return;
      const key = dayPart.trim().slice(0, 3).toLowerCase();
      const matchedDay = DAYS.find((d) => d.toLowerCase() === key);
      if (!matchedDay) return;
      const cells = rest.split(',').map((c) => {
        const val = c.trim();
        if (!val || val === '-' || val.toLowerCase() === 'free') return null;
        return val.toUpperCase().slice(0, 8);
      });
      maxCols = Math.max(maxCols, cells.length);
      parsedRows.set(matchedDay, cells);
    });

    if (parsedRows.size === 0 || maxCols === 0) {
      setScanStatus({
        kind: 'error',
        text: 'Format: "Mon: DBMS, OS, CN, LAB" (one day per line).',
      });
      return;
    }

    const defaultStarts = ['09:00', '10:00', '11:15', '12:15', '14:00', '15:00', '16:00'];
    const defaultEnds = ['10:00', '11:00', '12:15', '13:15', '15:00', '16:00', '17:00'];

    const nextSlots: TimeSlot[] = Array.from({ length: maxCols }, (_, idx) => {
      if (sortedSlots[idx]) return sortedSlots[idx];
      const start = defaultStarts[idx] ?? `${9 + idx}:00`;
      const end = defaultEnds[idx] ?? `${10 + idx}:00`;
      return { id: `paste-slot-${idx + 1}`, start, end, label: formatTimeLabel(start) };
    });

    const nextSubjectsMap = new Map<string, Subject>();
    subjects.forEach((s) => nextSubjectsMap.set(s.code.toUpperCase(), s));

    const nextEntries: TimetableEntry[] = [];
    parsedRows.forEach((cells, day) => {
      cells.forEach((code, idx) => {
        if (!code || !nextSlots[idx]) return;
        let sub = nextSubjectsMap.get(code);
        if (!sub) {
          sub = {
            id: `sub-${code.toLowerCase().replace(/[^a-z0-9]/g, '')}-${idx}`,
            code,
            name: code,
            type: code.includes('LAB') ? 'Lab' : 'Lecture',
            color: PALETTE[nextSubjectsMap.size % PALETTE.length],
            present: 0,
            total: 0,
          };
          nextSubjectsMap.set(code, sub);
        }
        nextEntries.push({
          id: `tt-${day}-${nextSlots[idx].id}`,
          day,
          slotId: nextSlots[idx].id,
          subjectId: sub.id,
        });
      });
    });

    onBulkImport({
      subjects: Array.from(nextSubjectsMap.values()),
      timeSlots: nextSlots,
      timetable: nextEntries,
    });
    setPasteOpen(false);
    setScanStatus({
      kind: 'success',
      text: `Imported ${nextEntries.length} classes across ${parsedRows.size} days!`,
    });
  };

  const handleAddSlotSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newStart || !newEnd) return;
    onAddSlot(newStart, newEnd);
    setSlotModalOpen(false);
  };

  const activePickerEntry = pickerCell
    ? entryMap.get(`${pickerCell.day}|${pickerCell.slotId}`)
    : undefined;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="font-hand text-sm font-bold uppercase tracking-widest text-muted">
            Weekly Schedule Builder
          </p>
          <h1 className="font-hand text-3xl font-bold text-ink sm:text-4xl">
            Timetable ki photo <span className="highlighter">scan</span> karo, classes set!
          </h1>
        </div>
        {!readOnly && (
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setGenOpen(true)}
              className="ink-btn inline-flex items-center gap-1.5 bg-sky px-3 py-2 text-xs font-extrabold text-sky-deep"
            >
              <Clock className="h-4 w-4" />
              Setup Classes / Day
            </button>
            <button
              type="button"
              onClick={() => setPasteOpen(true)}
              className="ink-btn inline-flex items-center gap-1.5 bg-white px-3 py-2 text-xs font-extrabold text-ink"
            >
              <FileSpreadsheet className="h-4 w-4" />
              Quick Paste
            </button>
            <button
              type="button"
              onClick={() => {
                setNewStart('');
                setNewEnd('');
                setSlotModalOpen(true);
              }}
              className="ink-btn inline-flex items-center gap-1.5 bg-highlight px-3 py-2 text-xs font-extrabold text-ink"
            >
              <Plus className="h-4 w-4" />
              Add Time Slot
            </button>
          </div>
        )}
      </div>

      {/* Photo Scanner Banner Card */}
      <section className="ink-card tape-strip p-5">
        <div className="grid gap-5 md:grid-cols-12 md:items-center">
          <div className="md:col-span-5">
            <div className="inline-flex -rotate-1 items-center gap-1.5 rounded-md border-2 border-ink bg-[#15803d] px-2.5 py-0.5 font-hand text-base font-bold text-white shadow-ink-sm">
              <ScanLine className="h-4 w-4" />
              <span>SCAN!</span>
            </div>
            <h2 className="mt-2 font-hand text-2xl font-bold text-ink">
              Upload Timetable Photo
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-muted">
              Snap or drop your college timetable image. Pin it side-by-side to tap
              cells fast — or add an optional Gemini API key in Settings for 1-click AI
              OCR.
            </p>

            <div className="mt-4 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="ink-btn inline-flex items-center gap-1.5 bg-mint px-3.5 py-2 text-xs font-extrabold text-mint-deep"
              >
                <Camera className="h-4 w-4" />
                {scanImage ? 'Change Photo' : 'Upload / Capture Photo'}
              </button>

              {scanImage && (
                <button
                  type="button"
                  disabled={isScanning}
                  onClick={handleAutoScanWithGemini}
                  className="ink-btn inline-flex items-center gap-1.5 bg-sky px-3.5 py-2 text-xs font-extrabold text-sky-deep disabled:opacity-60"
                >
                  <Sparkles className="h-4 w-4" />
                  {isScanning ? 'Scanning...' : 'Auto-Scan with AI'}
                </button>
              )}

              {!geminiApiKey && (
                <button
                  type="button"
                  onClick={onOpenSettings}
                  className="self-center text-[11px] font-bold text-sky-deep underline"
                >
                  Add API key (optional)
                </button>
              )}

              <input
                ref={fileRef}
                type="file"
                accept="image/*"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) handleFilePicked(file);
                  e.target.value = '';
                }}
                className="hidden"
              />
            </div>

            {scanStatus && (
              <div
                className={`mt-3 flex items-start gap-2 rounded-lg border-2 border-ink px-3 py-2 text-xs font-semibold ${
                  scanStatus.kind === 'success'
                    ? 'bg-mint-soft text-mint-deep'
                    : scanStatus.kind === 'error'
                      ? 'bg-coral-soft text-coral-deep'
                      : 'bg-[#fdf8d7] text-ink'
                }`}
              >
                {scanStatus.kind === 'success' && <Check className="mt-0.5 h-3.5 w-3.5 shrink-0" />}
                <span>{scanStatus.text}</span>
              </div>
            )}
          </div>

          <div className="md:col-span-7">
            <div
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                const file = e.dataTransfer.files?.[0];
                if (file) handleFilePicked(file);
              }}
              onClick={() => !scanImage && fileRef.current?.click()}
              className={`relative flex min-h-[168px] items-center justify-center overflow-hidden rounded-xl border-2 border-dashed border-ink/50 bg-[#f7f5ea] p-3 transition-colors ${
                !scanImage ? 'cursor-pointer hover:bg-[#f1eee0]' : ''
              }`}
            >
              {scanImage ? (
                <>
                  <img
                    src={scanImage}
                    alt="Uploaded college timetable preview"
                    className="max-h-[240px] w-full rounded-lg border border-ink/20 object-contain"
                  />
                  {isScanning && (
                    <div className="pointer-events-none absolute inset-0 bg-mint/10">
                      <div className="animate-scan-beam absolute left-3 right-3 h-1 rounded-full bg-[#15803d] shadow-[0_0_16px_rgba(21,128,61,0.85)]" />
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setScanImage(null);
                      setScanStatus(null);
                    }}
                    className="absolute right-3 top-3 rounded-full border-2 border-ink bg-white p-1 shadow-ink-sm hover:bg-coral"
                    aria-label="Remove pinned photo"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </>
              ) : (
                <div className="text-center">
                  <Upload className="mx-auto h-7 w-7 text-muted" />
                  <p className="mt-2 font-hand text-lg font-bold text-ink">
                    Drop your timetable screenshot here
                  </p>
                  <p className="text-xs text-muted">PNG, JPG, or click to browse</p>
                </div>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Weekly Timetable Grid (Desktop) */}
      <section className="ink-card hidden overflow-hidden p-5 md:block">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-hand text-2xl font-bold uppercase tracking-wide text-ink">
              TIMETABLE
            </h3>
            <p className="text-xs font-semibold text-muted">
              {sortedSlots.length === 0
                ? 'No time slots added yet — create your own custom slots below.'
                : `${sortedSlots.length} slot${sortedSlots.length === 1 ? '' : 's'} per day · Click any cell to assign or clear a subject`}
            </p>
          </div>
        </div>

        {sortedSlots.length === 0 ? (
          <div className="rounded-xl border-2 border-dashed border-ink/30 bg-[#f9f7eb] px-6 py-10 text-center">
            <Clock className="mx-auto h-8 w-8 text-muted" />
            <p className="mt-2 font-hand text-2xl font-bold text-ink">
              Set up your daily class slots
            </p>
            <p className="mx-auto mt-1 max-w-md text-xs text-muted">
              Choose how many classes you have per day and generate custom timings — or add
              each time slot one by one with no limit.
            </p>
            <div className="mt-4 flex flex-wrap items-center justify-center gap-2.5">
              <button
                type="button"
                onClick={() => setGenOpen(true)}
                className="ink-btn bg-sky px-4 py-2 text-xs font-extrabold text-sky-deep"
              >
                Setup Classes / Day
              </button>
              <button
                type="button"
                onClick={() => {
                  setNewStart('');
                  setNewEnd('');
                  setSlotModalOpen(true);
                }}
                className="ink-btn bg-highlight px-4 py-2 text-xs font-extrabold text-ink"
              >
                + Add Single Slot
              </button>
            </div>
          </div>
        ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[680px] border-separate border-spacing-2">
            <thead>
              <tr>
                <th className="w-24 rounded-lg border-2 border-ink bg-[#f3f2ea] px-2 py-2 text-left text-xs font-extrabold uppercase text-muted">
                  Day / Time
                </th>
                {sortedSlots.map((slot) => (
                  <th
                    key={slot.id}
                    className="group relative rounded-lg border-2 border-ink bg-[#f3f2ea] px-2 py-2 text-center"
                  >
                    <div className="font-hand text-base font-bold leading-none text-ink">
                      {slot.label}
                    </div>
                    <div className="mt-0.5 text-[10px] font-semibold text-muted">
                      to {formatTime12h(slot.end)}
                    </div>
                    {!readOnly && (
                      <button
                        type="button"
                        onClick={() => onDeleteSlot(slot.id)}
                        className="absolute right-1 top-1 hidden rounded p-0.5 text-muted hover:bg-coral hover:text-coral-deep group-hover:block"
                        title="Remove time slot"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    )}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {DAYS.map((day) => (
                <tr key={day}>
                  <td className="rounded-lg border-2 border-ink bg-[#faf8ee] px-3 py-2 font-hand text-lg font-bold text-ink">
                    {day}
                  </td>
                  {sortedSlots.map((slot) => {
                    const entry = entryMap.get(`${day}|${slot.id}`);
                    const sub = entry ? subjectMap.get(entry.subjectId) : undefined;
                    const c = sub ? COLOR_STYLES[sub.color] : null;
                    return (
                      <td key={slot.id} className="p-0">
                        <button
                          type="button"
                          disabled={readOnly}
                          onClick={() => !readOnly && setPickerCell({ day, slotId: slot.id })}
                          className={`flex h-14 w-full flex-col items-center justify-center rounded-lg border-2 transition-transform ${
                            readOnly ? 'cursor-default' : 'hover:-translate-y-0.5'
                          } ${
                            sub && c
                              ? `${c.bg} ${c.text} border-ink shadow-ink-sm`
                              : 'border-dashed border-ink/25 bg-white/70 text-muted hover:border-ink hover:bg-highlight/20'
                          }`}
                        >
                          {sub ? (
                            <>
                              <span className="font-hand text-xl font-bold leading-none">
                                {sub.code}
                              </span>
                              <span className="mt-0.5 text-[10px] font-bold opacity-80">
                                {sub.type}
                              </span>
                            </>
                          ) : (
                            <span className="text-[11px] font-bold opacity-50">+ Free</span>
                          )}
                        </button>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        )}
      </section>

      {/* Mobile Day-by-Day Timetable */}
      <section className="ink-card p-4 md:hidden">
        <div className="no-scrollbar flex gap-1.5 overflow-x-auto pb-2">
          {DAYS.map((day) => (
            <button
              key={day}
              type="button"
              onClick={() => setMobileDay(day)}
              className={`shrink-0 rounded-lg border-2 px-3 py-1 text-xs font-extrabold ${
                mobileDay === day
                  ? 'border-ink bg-ink text-highlight'
                  : 'border-ink/25 bg-white text-muted'
              }`}
            >
              {day}
            </button>
          ))}
        </div>
        <div className="mt-2 space-y-2.5">
          {sortedSlots.length === 0 ? (
            <div className="rounded-xl border-2 border-dashed border-ink/30 bg-[#f9f7eb] px-4 py-6 text-center">
              <p className="font-hand text-lg font-bold text-ink">No time slots yet</p>
              <p className="mt-1 text-xs text-muted">
                Tap &ldquo;Setup Classes / Day&rdquo; or &ldquo;+ Add Time Slot&rdquo; above.
              </p>
            </div>
          ) : (
          sortedSlots.map((slot) => {
            const entry = entryMap.get(`${mobileDay}|${slot.id}`);
            const sub = entry ? subjectMap.get(entry.subjectId) : undefined;
            const c = sub ? COLOR_STYLES[sub.color] : null;
            return (
              <div key={slot.id} className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={readOnly}
                  onClick={() => !readOnly && setPickerCell({ day: mobileDay, slotId: slot.id })}
                  className={`flex flex-1 items-center justify-between rounded-xl border-2 px-3.5 py-3 text-left ${
                    sub && c
                      ? `${c.bg} border-ink shadow-ink-sm`
                      : 'border-dashed border-ink/30 bg-white'
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <div className="w-[74px] shrink-0 text-xs font-extrabold text-ink">
                      <Clock className="mb-0.5 mr-1 inline h-3 w-3" />
                      {slot.label}
                    </div>
                    <span
                      className={`font-hand text-xl font-bold ${
                        sub && c ? c.text : 'text-muted'
                      }`}
                    >
                      {sub ? sub.code : 'Free Period'}
                    </span>
                  </div>
                  <span className="text-[11px] font-bold text-ink/60">
                    {sub ? 'Change' : '+ Add'}
                  </span>
                </button>
                {!readOnly && (
                  <button
                    type="button"
                    onClick={() => onDeleteSlot(slot.id)}
                    className="rounded-lg border-2 border-ink/30 bg-white p-2 text-muted hover:bg-coral-soft hover:text-coral-deep"
                    title="Remove time slot"
                    aria-label="Remove time slot"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            );
          })
          )}
        </div>
      </section>

      {/* Cell Subject Picker Modal */}
      {pickerCell && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[2px]"
          onClick={() => setPickerCell(null)}
        >
          <div
            className="animate-pop ink-card w-full max-w-sm p-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <div>
                <p className="text-xs font-bold uppercase text-muted">
                  {DAY_FULL[pickerCell.day]}
                </p>
                <h3 className="font-hand text-2xl font-bold text-ink">
                  {sortedSlots.find((s) => s.id === pickerCell.slotId)?.label} Slot
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setPickerCell(null)}
                className="rounded-lg border-2 border-ink p-1 hover:bg-coral"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-2">
              {subjects.map((sub) => {
                const c = COLOR_STYLES[sub.color];
                const selected = activePickerEntry?.subjectId === sub.id;
                return (
                  <button
                    key={sub.id}
                    type="button"
                    onClick={() => {
                      onSetCell(pickerCell.day, pickerCell.slotId, sub.id);
                      setPickerCell(null);
                    }}
                    className={`ink-btn flex items-center justify-between px-3 py-2.5 text-left ${c.bg} ${c.text} ${
                      selected ? 'ring-2 ring-ink' : ''
                    }`}
                  >
                    <span className="font-hand text-lg font-bold">{sub.code}</span>
                    {selected && <Check className="h-4 w-4 stroke-[3]" />}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => {
                onSetCell(pickerCell.day, pickerCell.slotId, null);
                setPickerCell(null);
              }}
              className="ink-btn mt-3 w-full bg-white py-2 text-xs font-extrabold text-coral-deep hover:bg-coral-soft"
            >
              Clear Slot (Free Period)
            </button>
          </div>
        </div>
      )}

      {/* Add Time Slot Modal */}
      {slotModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[2px]"
          onClick={() => setSlotModalOpen(false)}
        >
          <form
            onSubmit={handleAddSlotSubmit}
            className="animate-pop ink-card w-full max-w-sm p-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="font-hand text-2xl font-bold">Add Time Slot</h3>
              <button
                type="button"
                onClick={() => setSlotModalOpen(false)}
                className="rounded-lg border-2 border-ink p-1 hover:bg-coral"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-4 grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-bold uppercase text-muted">Start</label>
                <input
                  type="time"
                  required
                  value={newStart}
                  onChange={(e) => setNewStart(e.target.value)}
                  className="mt-1 w-full rounded-lg border-2 border-ink bg-white px-2.5 py-2 text-sm font-bold"
                />
              </div>
              <div>
                <label className="text-xs font-bold uppercase text-muted">End</label>
                <input
                  type="time"
                  required
                  value={newEnd}
                  onChange={(e) => setNewEnd(e.target.value)}
                  className="mt-1 w-full rounded-lg border-2 border-ink bg-white px-2.5 py-2 text-sm font-bold"
                />
              </div>
            </div>
            <button
              type="submit"
              className="ink-btn mt-4 w-full bg-highlight py-2.5 text-sm font-extrabold"
            >
              Add Slot to Grid
            </button>
          </form>
        </div>
      )}

      {/* Generate Custom Classes-Per-Day Modal */}
      {genOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[2px]"
          onClick={() => setGenOpen(false)}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              onGenerateSlots(previewGeneratedSlots, genReplace);
              setGenOpen(false);
            }}
            className="animate-pop ink-card max-h-[88vh] w-full max-w-md overflow-y-auto p-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="font-hand text-2xl font-bold">Setup Classes Per Day</h3>
              <button
                type="button"
                onClick={() => setGenOpen(false)}
                className="rounded-lg border-2 border-ink p-1 hover:bg-coral"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-1 text-xs text-muted">
              Choose how many classes you have per day and auto-generate custom timings.
            </p>

            <div className="mt-4 grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-bold uppercase text-muted">
                  Classes Per Day
                </label>
                <input
                  type="number"
                  min={1}
                  max={15}
                  required
                  value={genCount}
                  onChange={(e) => setGenCount(Math.min(15, Math.max(1, Number(e.target.value) || 1)))}
                  className="mt-1 w-full rounded-lg border-2 border-ink bg-white px-3 py-2 text-sm font-extrabold"
                />
              </div>
              <div>
                <label className="text-xs font-bold uppercase text-muted">
                  First Class Start
                </label>
                <input
                  type="time"
                  required
                  value={genStart}
                  onChange={(e) => setGenStart(e.target.value)}
                  className="mt-1 w-full rounded-lg border-2 border-ink bg-white px-3 py-2 text-sm font-bold"
                />
              </div>
              <div>
                <label className="text-xs font-bold uppercase text-muted">
                  Duration (mins)
                </label>
                <input
                  type="number"
                  min={15}
                  max={240}
                  required
                  value={genDuration}
                  onChange={(e) => setGenDuration(Number(e.target.value) || 60)}
                  className="mt-1 w-full rounded-lg border-2 border-ink bg-white px-3 py-2 text-sm font-bold"
                />
              </div>
              <div>
                <label className="text-xs font-bold uppercase text-muted">
                  Break Between (mins)
                </label>
                <input
                  type="number"
                  min={0}
                  max={120}
                  required
                  value={genGap}
                  onChange={(e) => setGenGap(Math.max(0, Number(e.target.value) || 0))}
                  className="mt-1 w-full rounded-lg border-2 border-ink bg-white px-3 py-2 text-sm font-bold"
                />
              </div>
            </div>

            {sortedSlots.length > 0 && (
              <label className="mt-3 flex cursor-pointer items-center gap-2 rounded-lg border border-ink/25 bg-[#f8f6e8] px-3 py-2 text-xs font-bold text-ink">
                <input
                  type="checkbox"
                  checked={genReplace}
                  onChange={(e) => setGenReplace(e.target.checked)}
                  className="h-4 w-4 accent-[#1d1f21]"
                />
                <span>Replace my existing {sortedSlots.length} time slot(s)</span>
              </label>
            )}

            <div className="mt-4 rounded-xl border-2 border-dashed border-ink/25 bg-[#f9f7eb] p-3">
              <p className="text-[11px] font-extrabold uppercase tracking-wider text-muted">
                Preview ({previewGeneratedSlots.length} slots)
              </p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {previewGeneratedSlots.map((sl, idx) => (
                  <span
                    key={`${sl.start}-${idx}`}
                    className="rounded-md border border-ink/30 bg-white px-2 py-0.5 text-[11px] font-bold text-ink"
                  >
                    {formatTime12h(sl.start)} – {formatTime12h(sl.end)}
                  </span>
                ))}
              </div>
            </div>

            <button
              type="submit"
              className="ink-btn mt-4 w-full bg-mint py-2.5 text-sm font-extrabold text-mint-deep"
            >
              Create {previewGeneratedSlots.length} Time Slots
            </button>
          </form>
        </div>
      )}

      {/* Quick Paste Modal */}
      {pasteOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[2px]"
          onClick={() => setPasteOpen(false)}
        >
          <div
            className="animate-pop ink-card w-full max-w-md p-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="font-hand text-2xl font-bold">Quick Paste Timetable</h3>
              <button
                type="button"
                onClick={() => setPasteOpen(false)}
                className="rounded-lg border-2 border-ink p-1 hover:bg-coral"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-1 text-xs text-muted">
              One line per day, comma-separated subjects. Use <code>-</code> for free
              periods.
            </p>
            <textarea
              rows={7}
              value={pasteText}
              onChange={(e) => setPasteText(e.target.value)}
              placeholder={"Mon: SUB1, SUB2, SUB3, -\nTue: SUB2, SUB4, SUB1, SUB3"}
              className="mt-3 w-full rounded-xl border-2 border-ink bg-[#faf9f4] p-3 font-mono text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-highlight"
            />
            <div className="mt-3 flex gap-2">
              <button
                type="button"
                onClick={handlePasteImport}
                className="ink-btn flex-1 bg-mint py-2 text-sm font-extrabold text-mint-deep"
              >
                Import Timetable
              </button>
              <button
                type="button"
                onClick={() => setPasteOpen(false)}
                className="ink-btn bg-white px-4 py-2 text-sm font-bold"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
