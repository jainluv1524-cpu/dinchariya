import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  Check,
  Clock,
  Copy,
  Download,
  Edit3,
  FileSpreadsheet,
  Plus,
  Sparkles,
  Trash2,
  Upload,
  Users,
  X,
} from 'lucide-react';
import {
  DayOfWeek,
  StudentDashboardResponse,
  Subject,
  SubjectColor,
  TimeSlot,
  TimetableEntry,
} from '../types';
import { COLOR_STYLES, DAYS, DAY_FULL, formatTime12h } from '../utils/attendance';
import { downloadTimetableICS } from '../utils/ics';
import { runOnDeviceTimetableOcr } from '../utils/timetableOcr';
import { api, ApiError } from '../api/client';
import { SharedTimetableModal } from './SharedTimetableModal';

interface TimetableViewProps {
  subjects: Subject[];
  timeSlots: TimeSlot[];
  timetable: TimetableEntry[];
  geminiApiKey?: string;
  onAddDayClass: (payload: {
    day: DayOfWeek;
    subjectId: string;
    start: string;
    end: string;
  }) => void;
  onUpdateDayClass: (
    entryId: string,
    payload: { day: DayOfWeek; subjectId: string; start: string; end: string }
  ) => void;
  onDeleteDayClass: (entryId: string) => void;
  onCopyDayClasses: (sourceDay: DayOfWeek, targetDays: DayOfWeek[], replace: boolean) => void;
  onAddSubjectQuick: (subject: Omit<Subject, 'id'>) => Promise<Subject | null>;
  onBulkImport: (data: {
    subjects: Subject[];
    timeSlots: TimeSlot[];
    timetable: TimetableEntry[];
  }) => void;
  onOpenSettings: () => void;
  defaultSectionTitle?: string;
  onJoinedSharedSection?: (dashboard: StudentDashboardResponse, title: string) => void;
}

const PALETTE: SubjectColor[] = ['sky', 'peach', 'mint', 'lavender', 'coral', 'highlight'];

function addMinutesToHHMM(hhmm: string, minsToAdd: number): string {
  const [hStr, mStr] = (hhmm || '09:00').split(':');
  const total = ((Number(hStr) || 0) * 60 + (Number(mStr) || 0) + minsToAdd) % 1440;
  const h = Math.floor(total / 60);
  const m = total % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

async function compressImageForAi(dataUrl: string): Promise<{ base64: string; mimeType: string }> {
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Could not read uploaded image.'));
    el.src = dataUrl;
  });
  const srcW = img.naturalWidth || img.width;
  const srcH = img.naturalHeight || img.height;
  const maxDim = 1280;
  const scale = Math.min(1, maxDim / Math.max(srcW, srcH, 1));
  const w = Math.max(1, Math.round(srcW * scale));
  const h = Math.max(1, Math.round(srcH * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return { base64: dataUrl.split(',')[1] ?? '', mimeType: 'image/jpeg' };
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);
  const compressed = canvas.toDataURL('image/jpeg', 0.8);
  return { base64: compressed.split(',')[1] ?? '', mimeType: 'image/jpeg' };
}

export const TimetableView: React.FC<TimetableViewProps> = ({
  subjects,
  timeSlots,
  timetable,
  geminiApiKey,
  onAddDayClass,
  onUpdateDayClass,
  onDeleteDayClass,
  onCopyDayClasses,
  onAddSubjectQuick,
  onBulkImport,
  onOpenSettings,
  defaultSectionTitle = 'Section Timetable',
  onJoinedSharedSection,
}) => {
  const fileRef = useRef<HTMLInputElement>(null);
  const [mobileDay, setMobileDay] = useState<DayOfWeek>('Mon');

  // Day-wise Add / Edit Class modal
  const [classModalOpen, setClassModalOpen] = useState(false);
  const [editingEntry, setEditingEntry] = useState<TimetableEntry | null>(null);
  const [modalDay, setModalDay] = useState<DayOfWeek>('Mon');
  const [modalSubjectId, setModalSubjectId] = useState('');
  const [modalStart, setModalStart] = useState('');
  const [modalEnd, setModalEnd] = useState('');
  const [quickSubCode, setQuickSubCode] = useState('');
  const [quickSubName, setQuickSubName] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [savingClass, setSavingClass] = useState(false);

  // Copy Day modal
  const [copySource, setCopySource] = useState<DayOfWeek | null>(null);
  const [copyTargets, setCopyTargets] = useState<DayOfWeek[]>([]);
  const [copyReplace, setCopyReplace] = useState(true);

  // Scanner state
  const [serverAiEnabled, setServerAiEnabled] = useState(false);
  const [scanImage, setScanImage] = useState<string | null>(null);
  const [, setScanMime] = useState<string>('image/jpeg');
  const [isScanning, setIsScanning] = useState(false);
  const [scanStatus, setScanStatus] = useState<{
    kind: 'info' | 'success' | 'error';
    text: string;
  } | null>(null);

  useEffect(() => {
    api
      .authConfig()
      .then((cfg) => setServerAiEnabled(Boolean(cfg.aiScanEnabled)))
      .catch(() => {});
  }, []);

  const hasAiScan = Boolean(geminiApiKey || serverAiEnabled);

  // Quick paste modal
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteText, setPasteText] = useState('');

  // Shared section timetable modal
  const [shareModalOpen, setShareModalOpen] = useState(false);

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

  // Group entries per day sorted chronologically by start time
  const entriesByDay = useMemo(() => {
    const grouped: Record<DayOfWeek, (TimetableEntry & { effStart: string; effEnd: string })[]> = {
      Mon: [],
      Tue: [],
      Wed: [],
      Thu: [],
      Fri: [],
      Sat: [],
    };
    for (const e of timetable) {
      const fallback = slotMap.get(e.slotId);
      const effStart = e.start || fallback?.start || '09:00';
      const effEnd = e.end || fallback?.end || '10:00';
      grouped[e.day]?.push({ ...e, effStart, effEnd });
    }
    for (const d of DAYS) {
      grouped[d].sort((a, b) => a.effStart.localeCompare(b.effStart));
    }
    return grouped;
  }, [timetable, slotMap]);

  const totalWeeklyClasses = timetable.length;

  const openAddClass = (day: DayOfWeek) => {
    setEditingEntry(null);
    setModalDay(day);
    setModalSubjectId(subjects[0]?.id ?? '');
    // Suggest starting right after the last class of that day (if any), else leave empty for user to enter
    const dayRows = entriesByDay[day];
    if (dayRows.length > 0) {
      const lastEnd = dayRows[dayRows.length - 1].effEnd;
      setModalStart(lastEnd);
      setModalEnd(addMinutesToHHMM(lastEnd, 60));
    } else {
      setModalStart('');
      setModalEnd('');
    }
    setQuickSubCode('');
    setQuickSubName('');
    setFormError(null);
    setClassModalOpen(true);
  };

  const openEditClass = (entry: TimetableEntry & { effStart: string; effEnd: string }) => {
    setEditingEntry(entry);
    setModalDay(entry.day);
    setModalSubjectId(entry.subjectId);
    setModalStart(entry.effStart);
    setModalEnd(entry.effEnd);
    setQuickSubCode('');
    setQuickSubName('');
    setFormError(null);
    setClassModalOpen(true);
  };

  const handleSaveClass = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!modalStart || !modalEnd) {
      setFormError('Start and end times are required.');
      return;
    }
    if (modalEnd <= modalStart) {
      setFormError('End time must be after start time.');
      return;
    }

    setSavingClass(true);
    try {
      let chosenSubjectId = modalSubjectId;
      if (!chosenSubjectId && quickSubCode.trim()) {
        const created = await onAddSubjectQuick({
          code: quickSubCode.trim().toUpperCase().slice(0, 8),
          name: quickSubName.trim() || quickSubCode.trim().toUpperCase(),
          type: quickSubCode.toUpperCase().includes('LAB') ? 'Lab' : 'Lecture',
          color: PALETTE[subjects.length % PALETTE.length],
          present: 0,
          total: 0,
        });
        if (!created) return;
        chosenSubjectId = created.id;
      }
      if (!chosenSubjectId) {
        setFormError('Please select or create a subject.');
        return;
      }

      if (editingEntry) {
        await onUpdateDayClass(editingEntry.id, {
          day: modalDay,
          subjectId: chosenSubjectId,
          start: modalStart,
          end: modalEnd,
        });
      } else {
        await onAddDayClass({
          day: modalDay,
          subjectId: chosenSubjectId,
          start: modalStart,
          end: modalEnd,
        });
      }
      setClassModalOpen(false);
    } finally {
      setSavingClass(false);
    }
  };

  const handleOpenCopy = (day: DayOfWeek) => {
    setCopySource(day);
    setCopyTargets([]);
    setCopyReplace(true);
  };

  const toggleCopyTarget = (day: DayOfWeek) => {
    setCopyTargets((prev) =>
      prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day]
    );
  };

  const handleFilePicked = (file: File) => {
    if (!file.type.startsWith('image/')) {
      setScanStatus({ kind: 'error', text: 'Please upload a PNG or JPG timetable photo.' });
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setScanImage(String(reader.result));
      setScanMime(file.type || 'image/jpeg');
      setScanStatus({
        kind: 'info',
        text: hasAiScan
          ? 'Photo loaded! Click "Auto-Scan (AI)" to extract your timetable.'
          : 'Photo loaded! Click "Auto-Scan (Free OCR)" to scan on-device — no API key needed.',
      });
    };
    reader.readAsDataURL(file);
  };

  const handleAutoScanWithGemini = async () => {
    if (!scanImage) return;

    setIsScanning(true);
    setScanStatus({ kind: 'info', text: 'Scanning timetable from photo...' });

    try {
      const { base64, mimeType: compressedMime } = await compressImageForAi(scanImage);
      let parsed: {
        slots: { start: string; end: string }[];
        schedule: Record<string, (string | null)[]>;
      };

      if (geminiApiKey) {
        const prompt = `Extract the complete weekly college class timetable from this image.
- Supports BOTH Days-as-Rows and Days-as-Columns (transposed).
- Merged/multi-hour labs: repeat the lab code in EVERY time slot it spans.
- Ignore teacher initials, room numbers, and batch labels.
- Treat Lunch, Break, Recess, and free periods as null.
- Convert ALL times to 24-hour "HH:MM". Use short uppercase subject codes (max 8 chars).
Return ONLY valid JSON:
{
  "slots": [{ "start": "09:00", "end": "10:00" }],
  "schedule": { "Mon": ["SUB1", "SUB2", null], "Tue": [], "Wed": [], "Thu": [], "Fri": [], "Sat": [] }
}`;

        const res = await fetch(
          'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent',
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-goog-api-key': geminiApiKey,
            },
            body: JSON.stringify({
              contents: [
                {
                  parts: [
                    { text: prompt },
                    { inline_data: { mime_type: compressedMime, data: base64 } },
                  ],
                },
              ],
              generationConfig: {
                responseMimeType: 'application/json',
                temperature: 0.1,
              },
            }),
          }
        );

        if (!res.ok) {
          let detail = `HTTP ${res.status}`;
          try {
            const errJson = await res.json();
            detail = errJson?.error?.message || detail;
          } catch {
            // keep HTTP status
          }
          throw new Error(`Gemini AI: ${detail}`);
        }

        const json = await res.json();
        const rawText: string = json?.candidates?.[0]?.content?.parts?.[0]?.text ?? '';
        const cleaned = rawText.replace(/```json/gi, '').replace(/```/g, '').trim();
        const start = cleaned.indexOf('{');
        const end = cleaned.lastIndexOf('}');
        parsed = JSON.parse(start !== -1 && end > start ? cleaned.slice(start, end + 1) : cleaned);
      } else {
        // Try server-side AI OCR first; fall back automatically to FREE on-device Tesseract OCR
        let aiFailureNote = '';
        try {
          setScanStatus({
            kind: 'info',
            text: serverAiEnabled ? 'Analyzing timetable with AI...' : 'Scanning timetable from photo...',
          });
          parsed = await api.scanTimetableServer(base64, compressedMime);
        } catch (serverErr) {
          if (serverErr instanceof ApiError && serverErr.status !== 503) {
            aiFailureNote = ` (AI error: ${serverErr.message})`;
          }
          const ocr = await runOnDeviceTimetableOcr(scanImage, (_pct, label) => {
            setScanStatus({ kind: 'info', text: `${label}${aiFailureNote}` });
          });
          if (ocr.pasteText) {
            setPasteText(ocr.pasteText);
            setPasteOpen(true);
            setScanStatus({
              kind: 'success',
              text: `Detected ${ocr.detectedClasses} classes across ${ocr.detectedDays} day(s) on-device! Review & click Import.${aiFailureNote}`,
            });
          } else if (ocr.rawText.trim()) {
            const cleanLines = ocr.rawText
              .split(/\r?\n/)
              .map((l) => l.trim())
              .filter(Boolean)
              .join('\n');
            setPasteText(cleanLines);
            setPasteOpen(true);
            setScanStatus({
              kind: aiFailureNote ? 'error' : 'info',
              text: `Text scanned, but day/time columns were unclear. Edit lines & click Import.${aiFailureNote}`,
            });
          } else {
            setScanStatus({
              kind: 'error',
              text: `No readable text found in photo. Try cropping tightly to the timetable.${aiFailureNote}`,
            });
          }
          return;
        }
      }

      const newSlots: TimeSlot[] = (parsed.slots ?? []).map((s, idx) => ({
        id: `scan-slot-${idx + 1}`,
        start: s.start,
        end: s.end,
        label: formatTime12h(s.start),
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
            id: `tt-${day}-${idx}`,
            day,
            slotId: newSlots[idx].id,
            subjectId: existing.id,
            start: newSlots[idx].start,
            end: newSlots[idx].end,
            label: newSlots[idx].label,
          });
        });
      });

      if (newSlots.length === 0) throw new Error('No time slots detected');

      onBulkImport({
        subjects: Array.from(nextSubjectsMap.values()),
        timeSlots: newSlots,
        timetable: nextEntries,
      });

      setScanStatus({
        kind: 'success',
        text: `Imported ${nextEntries.length} classes from photo! You can edit each day freely below.`,
      });
    } catch (err) {
      setScanStatus({
        kind: 'error',
        text: `Auto-scan failed (${err instanceof Error ? err.message : 'check key/photo'}). Add classes day-wise below.`,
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

    const nextSubjectsMap = new Map<string, Subject>();
    subjects.forEach((s) => nextSubjectsMap.set(s.code.toUpperCase(), s));

    const slotByKey = new Map<string, TimeSlot>();
    const nextEntries: TimetableEntry[] = [];

    lines.forEach((line, lineIdx) => {
      const colonIdx = line.indexOf(':');
      if (colonIdx === -1) return;
      const dayPart = line.slice(0, colonIdx).trim().slice(0, 3).toLowerCase();
      const rest = line.slice(colonIdx + 1).trim();
      const matchedDay = DAYS.find((d) => d.toLowerCase() === dayPart);
      if (!matchedDay || !rest) return;

      const items = rest.split(',').map((c) => c.trim()).filter(Boolean);
      let cursorStart = '09:00';

      items.forEach((rawItem, idx) => {
        // Support optional inline time: e.g. "09:30-10:30 DBMS" OR plain "DBMS"
        const timeMatch = rawItem.match(/^(\d{1,2}:\d{2})\s*-\s*(\d{1,2}:\d{2})\s+(.+)$/);
        let start = cursorStart;
        let end = addMinutesToHHMM(cursorStart, 60);
        let codePart = rawItem;

        if (timeMatch) {
          start = timeMatch[1].padStart(5, '0');
          end = timeMatch[2].padStart(5, '0');
          codePart = timeMatch[3].trim();
        }
        cursorStart = end;

        if (!codePart || codePart === '-' || codePart.toLowerCase() === 'free') return;
        const code = codePart.toUpperCase().slice(0, 8);

        let sub = nextSubjectsMap.get(code);
        if (!sub) {
          sub = {
            id: `sub-${code.toLowerCase().replace(/[^a-z0-9]/g, '')}-${lineIdx}-${idx}`,
            code,
            name: code,
            type: code.includes('LAB') ? 'Lab' : 'Lecture',
            color: PALETTE[nextSubjectsMap.size % PALETTE.length],
            present: 0,
            total: 0,
          };
          nextSubjectsMap.set(code, sub);
        }

        const slotKey = `${start}-${end}`;
        let sl = slotByKey.get(slotKey);
        if (!sl) {
          sl = { id: `paste-slot-${slotByKey.size + 1}`, start, end, label: formatTime12h(start) };
          slotByKey.set(slotKey, sl);
        }

        nextEntries.push({
          id: `tt-${matchedDay}-${idx}`,
          day: matchedDay,
          slotId: sl.id,
          subjectId: sub.id,
          start,
          end,
          label: formatTime12h(start),
        });
      });
    });

    if (nextEntries.length === 0) {
      setScanStatus({
        kind: 'error',
        text: 'Use format "Mon: 09:00-10:00 SUB1, 10:15-11:15 SUB2" or "Mon: SUB1, SUB2".',
      });
      return;
    }

    onBulkImport({
      subjects: Array.from(nextSubjectsMap.values()),
      timeSlots: Array.from(slotByKey.values()),
      timetable: nextEntries,
    });
    setPasteOpen(false);
    setScanStatus({
      kind: 'success',
      text: `Imported ${nextEntries.length} day-wise classes! Edit any day freely below.`,
    });
  };

  const renderDayCard = (day: DayOfWeek) => {
    const classes = entriesByDay[day];
    return (
      <article key={day} className="ink-card flex flex-col justify-between p-4">
        <div>
          <div className="flex items-center justify-between gap-2 border-b-2 border-dashed border-ink/15 pb-2.5">
            <div className="flex items-center gap-2">
              <h3 className="font-hand text-2xl font-bold leading-none text-ink">
                {DAY_FULL[day]}
              </h3>
              <span className="rounded-full border border-ink/30 bg-[#f3f2ea] px-2 py-0.5 text-[11px] font-bold text-muted">
                {classes.length} {classes.length === 1 ? 'class' : 'classes'}
              </span>
            </div>
            {classes.length > 0 && (
              <button
                type="button"
                onClick={() => handleOpenCopy(day)}
                className="inline-flex items-center gap-1 rounded-md border border-ink/30 bg-white px-2 py-1 text-[11px] font-bold text-muted hover:border-ink hover:bg-highlight/50 hover:text-ink"
                title={`Copy ${DAY_FULL[day]} classes to other days`}
              >
                <Copy className="h-3 w-3" />
                Copy
              </button>
            )}
          </div>

          <div className="mt-3 space-y-2">
            {classes.length === 0 ? (
              <div className="rounded-xl border-2 border-dashed border-ink/20 bg-[#faf9f2] px-3 py-5 text-center text-xs font-semibold text-muted">
                No classes scheduled on {DAY_FULL[day]}
              </div>
            ) : (
              classes.map((entry) => {
                const sub = subjectMap.get(entry.subjectId);
                const c = sub ? COLOR_STYLES[sub.color] : COLOR_STYLES.sky;
                return (
                  <div
                    key={entry.id}
                    className={`flex items-center justify-between gap-2.5 rounded-xl border-2 border-ink px-3 py-2.5 shadow-[1.5px_1.5px_0_#1d1f21] ${c.bg}`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className={`font-hand text-xl font-bold leading-none ${c.text}`}>
                          {sub?.code ?? 'Class'}
                        </span>
                        <span className="rounded bg-white/80 px-1.5 py-0.5 text-[10px] font-extrabold text-ink">
                          {formatTime12h(entry.effStart)} – {formatTime12h(entry.effEnd)}
                        </span>
                      </div>
                      {sub && sub.name !== sub.code && (
                        <p className="mt-0.5 truncate text-[11px] font-semibold text-ink/75">
                          {sub.name}
                        </p>
                      )}
                    </div>

                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        onClick={() => openEditClass(entry)}
                        className="rounded-md border border-ink/30 bg-white/85 p-1.5 text-ink hover:bg-highlight"
                        title="Edit time or subject"
                        aria-label="Edit class"
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteDayClass(entry.id)}
                        className="rounded-md border border-ink/30 bg-white/85 p-1.5 text-coral-deep hover:bg-coral"
                        title="Remove class"
                        aria-label="Remove class"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={() => openAddClass(day)}
          className="ink-btn mt-3 flex w-full items-center justify-center gap-1.5 bg-note py-2 text-xs font-extrabold text-ink hover:bg-highlight"
        >
          <Plus className="h-3.5 w-3.5 stroke-[2.5]" />
          Add Class on {day}
        </button>
      </article>
    );
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-hand text-3xl font-bold text-ink sm:text-4xl">
            Timetable
          </h1>
          <p className="text-xs font-semibold text-muted">
            {totalWeeklyClasses} {totalWeeklyClasses === 1 ? 'class' : 'classes'} per week
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {totalWeeklyClasses > 0 && (
            <button
              type="button"
              onClick={() => downloadTimetableICS(timetable, subjects)}
              className="ink-btn inline-flex items-center gap-1.5 bg-white px-3 py-2 text-xs font-extrabold text-ink"
              title="Export weekly schedule to Google/Apple Calendar (.ics)"
            >
              <Download className="h-4 w-4" />
              Export .ics
            </button>
          )}
          <button
            type="button"
            onClick={() => setShareModalOpen(true)}
            className="ink-btn inline-flex items-center gap-1.5 bg-mint px-3 py-2 text-xs font-extrabold text-mint-deep"
            title="Share your timetable with classmates or join using a code"
          >
            <Users className="h-4 w-4" />
            Section Code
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
            onClick={() => openAddClass('Mon')}
            className="ink-btn inline-flex items-center gap-1.5 bg-highlight px-3.5 py-2 text-xs font-extrabold text-ink"
          >
            <Plus className="h-4 w-4" />
            Add Class
          </button>
        </div>
      </div>

      {/* Photo Scanner Banner Card */}
      <section className="ink-card tape-strip p-5">
        <div className="grid grid-cols-1 gap-5 md:grid-cols-12 md:items-center">
          <div className="min-w-0 md:col-span-5">
            <h2 className="font-hand text-2xl font-bold text-ink">
              Import from Photo
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-muted">
              {hasAiScan
                ? 'Upload a timetable photo and click Auto-Scan (AI) to extract classes automatically.'
                : 'Upload a timetable photo and click Auto-Scan (works free on-device, no API key needed) — or add an optional Gemini key in Settings.'}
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
                  {isScanning ? 'Scanning...' : hasAiScan ? 'Auto-Scan (AI)' : 'Auto-Scan (Free OCR)'}
                </button>
              )}

              {!hasAiScan && (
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
              className={`relative flex min-h-[160px] items-center justify-center overflow-hidden rounded-xl border-2 border-dashed border-ink/50 bg-[#f7f5ea] p-3 transition-colors ${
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

      {/* Day-Wise Independent Cards (Desktop 2-col grid) */}
      <section className="hidden gap-5 md:grid md:grid-cols-2">
        {DAYS.map((day) => renderDayCard(day))}
      </section>

      {/* Mobile Day Tabs + Single Day Card */}
      <section className="space-y-3 md:hidden">
        <div className="no-scrollbar flex gap-1.5 overflow-x-auto pb-1">
          {DAYS.map((day) => {
            const count = entriesByDay[day].length;
            return (
              <button
                key={day}
                type="button"
                onClick={() => setMobileDay(day)}
                className={`flex shrink-0 items-center gap-1 rounded-lg border-2 px-3 py-1.5 text-xs font-extrabold ${
                  mobileDay === day
                    ? 'border-ink bg-ink text-highlight shadow-ink-sm'
                    : 'border-ink/25 bg-white text-muted'
                }`}
              >
                <span>{day}</span>
                <span
                  className={`rounded-full px-1.5 text-[10px] ${
                    mobileDay === day ? 'bg-highlight text-ink' : 'bg-black/10 text-ink'
                  }`}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>
        {renderDayCard(mobileDay)}
      </section>

      {/* Add / Edit Day Class Modal */}
      {classModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[2px]"
          onClick={() => setClassModalOpen(false)}
        >
          <form
            onSubmit={handleSaveClass}
            className="animate-pop ink-card w-full max-w-md p-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-muted">
                  {editingEntry ? 'Edit Scheduled Class' : 'Add Day-Wise Class'}
                </p>
                <h3 className="font-hand text-2xl font-bold text-ink">
                  {DAY_FULL[modalDay]}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setClassModalOpen(false)}
                className="rounded-lg border-2 border-ink p-1 hover:bg-coral"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-3.5">
              <div>
                <label className="text-xs font-bold uppercase text-muted">Day</label>
                <select
                  value={modalDay}
                  onChange={(e) => setModalDay(e.target.value as DayOfWeek)}
                  className="mt-1 w-full rounded-lg border-2 border-ink bg-white px-3 py-2 text-sm font-bold"
                >
                  {DAYS.map((d) => (
                    <option key={d} value={d}>
                      {DAY_FULL[d]}
                    </option>
                  ))}
                </select>
              </div>

              {subjects.length > 0 ? (
                <div>
                  <label className="text-xs font-bold uppercase text-muted">Subject</label>
                  <select
                    value={modalSubjectId}
                    onChange={(e) => setModalSubjectId(e.target.value)}
                    className="mt-1 w-full rounded-lg border-2 border-ink bg-white px-3 py-2 text-sm font-bold"
                  >
                    {subjects.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.code} — {s.name}
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <div className="rounded-xl border-2 border-dashed border-ink/30 bg-[#f9f7eb] p-3">
                  <p className="text-xs font-bold text-ink">
                    Create your first subject right here:
                  </p>
                  <div className="mt-2 grid grid-cols-3 gap-2">
                    <input
                      type="text"
                      required
                      maxLength={8}
                      value={quickSubCode}
                      onChange={(e) => setQuickSubCode(e.target.value)}
                      placeholder="Code"
                      className="rounded-lg border-2 border-ink bg-white px-2.5 py-2 text-xs font-extrabold uppercase"
                    />
                    <input
                      type="text"
                      value={quickSubName}
                      onChange={(e) => setQuickSubName(e.target.value)}
                      placeholder="Subject name"
                      className="col-span-2 rounded-lg border-2 border-ink bg-white px-2.5 py-2 text-xs font-semibold"
                    />
                  </div>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-bold uppercase text-muted">
                    <Clock className="mb-0.5 mr-1 inline h-3 w-3" />
                    Start Time
                  </label>
                  <input
                    type="time"
                    required
                    value={modalStart}
                    onChange={(e) => {
                      const val = e.target.value;
                      setModalStart(val);
                      if (val && !modalEnd) {
                        setModalEnd(addMinutesToHHMM(val, 60));
                      }
                    }}
                    className="mt-1 w-full rounded-lg border-2 border-ink bg-white px-2.5 py-2 text-sm font-bold"
                  />
                </div>
                <div>
                  <label className="text-xs font-bold uppercase text-muted">
                    End Time
                  </label>
                  <input
                    type="time"
                    required
                    value={modalEnd}
                    onChange={(e) => setModalEnd(e.target.value)}
                    className="mt-1 w-full rounded-lg border-2 border-ink bg-white px-2.5 py-2 text-sm font-bold"
                  />
                </div>
              </div>

              {formError && (
                <div className="rounded-lg border-2 border-ink bg-coral-soft px-3 py-2 text-xs font-bold text-coral-deep">
                  {formError}
                </div>
              )}

              <div className="flex gap-2 pt-1">
                <button
                  type="submit"
                  disabled={savingClass}
                  className="ink-btn flex-1 bg-highlight py-2.5 text-sm font-extrabold text-ink disabled:opacity-60"
                >
                  {savingClass
                    ? 'Saving...'
                    : editingEntry
                      ? 'Save Changes'
                      : `Add to ${DAY_FULL[modalDay]}`}
                </button>
                <button
                  type="button"
                  onClick={() => setClassModalOpen(false)}
                  className="ink-btn bg-white px-4 py-2.5 text-sm font-bold"
                >
                  Cancel
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Copy Day Classes Modal */}
      {copySource && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[2px]"
          onClick={() => setCopySource(null)}
        >
          <div
            className="animate-pop ink-card w-full max-w-sm p-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="font-hand text-2xl font-bold">
                Copy {DAY_FULL[copySource]} to...
              </h3>
              <button
                type="button"
                onClick={() => setCopySource(null)}
                className="rounded-lg border-2 border-ink p-1 hover:bg-coral"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-1 text-xs text-muted">
              Quickly copy all {entriesByDay[copySource].length} class(es) &amp; timings to
              selected days.
            </p>
            <div className="mt-4 grid grid-cols-3 gap-2">
              {DAYS.filter((d) => d !== copySource).map((d) => {
                const selected = copyTargets.includes(d);
                return (
                  <button
                    key={d}
                    type="button"
                    onClick={() => toggleCopyTarget(d)}
                    className={`ink-btn py-2 text-xs font-extrabold ${
                      selected ? 'bg-highlight text-ink' : 'bg-white text-muted'
                    }`}
                  >
                    {d}
                  </button>
                );
              })}
            </div>
            <label className="mt-3 flex cursor-pointer items-center gap-2 text-xs font-bold text-ink">
              <input
                type="checkbox"
                checked={copyReplace}
                onChange={(e) => setCopyReplace(e.target.checked)}
                className="h-4 w-4 accent-[#1d1f21]"
              />
              <span>Replace existing classes on selected days</span>
            </label>
            <button
              type="button"
              disabled={copyTargets.length === 0}
              onClick={() => {
                onCopyDayClasses(copySource, copyTargets, copyReplace);
                setCopySource(null);
              }}
              className="ink-btn mt-4 w-full bg-mint py-2.5 text-sm font-extrabold text-mint-deep disabled:opacity-50"
            >
              Copy to {copyTargets.length || 0} Day{copyTargets.length === 1 ? '' : 's'}
            </button>
          </div>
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
              Each day can have different counts &amp; timings. Use inline times like{' '}
              <code>09:30-10:30 SUB1</code> or just codes.
            </p>
            <textarea
              rows={7}
              value={pasteText}
              onChange={(e) => setPasteText(e.target.value)}
              placeholder={
                'Mon: 09:00-10:00 SUB1, 10:15-11:15 SUB2\nTue: 11:00-12:00 SUB3\nWed: SUB1, SUB2, SUB4'
              }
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

      <SharedTimetableModal
        open={shareModalOpen}
        initialTab={totalWeeklyClasses > 0 ? 'share' : 'join'}
        hasOwnTimetable={totalWeeklyClasses > 0}
        defaultTitle={defaultSectionTitle}
        onClose={() => setShareModalOpen(false)}
        onJoined={(dash, title) => {
          onJoinedSharedSection?.(dash, title);
        }}
      />
    </div>
  );
};
