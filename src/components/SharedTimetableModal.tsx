import React, { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  RefreshCw,
  Share2,
  ShieldCheck,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import {
  SharedTimetableInfo,
  SharedTimetablePreview,
  StudentDashboardResponse,
} from '../types';
import { api, ApiError } from '../api/client';
import { COLOR_STYLES, DAYS, formatTime12h } from '../utils/attendance';

interface SharedTimetableModalProps {
  open: boolean;
  initialTab?: 'share' | 'join';
  hasOwnTimetable: boolean;
  defaultTitle: string;
  onClose: () => void;
  onJoined: (dashboard: StudentDashboardResponse, title: string) => void;
}

export const SharedTimetableModal: React.FC<SharedTimetableModalProps> = ({
  open,
  initialTab = 'join',
  hasOwnTimetable,
  defaultTitle,
  onClose,
  onJoined,
}) => {
  const [tab, setTab] = useState<'share' | 'join'>(initialTab);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<'code' | 'msg' | null>(null);

  // Share tab state
  const [shared, setShared] = useState<SharedTimetableInfo | null>(null);
  const [titleInput, setTitleInput] = useState(defaultTitle);

  // Join tab state
  const [codeInput, setCodeInput] = useState('');
  const [preview, setPreview] = useState<SharedTimetablePreview | null>(null);
  const [replaceExisting, setReplaceExisting] = useState(true);
  const [joining, setJoining] = useState(false);

  useEffect(() => {
    if (!open) return;
    setTab(initialTab);
    setError(null);
    setPreview(null);
    setCodeInput('');
    setTitleInput(defaultTitle);
    setCopied(null);

    api
      .getMySharedTimetable()
      .then((res) => {
        setShared(res.shared);
        if (res.shared?.title) setTitleInput(res.shared.title);
      })
      .catch(() => {});
  }, [open, initialTab, defaultTitle]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const handlePublish = async () => {
    setError(null);
    setLoading(true);
    try {
      const res = await api.publishSharedTimetable(titleInput.trim() || undefined);
      setShared(res.shared);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not publish section code.');
    } finally {
      setLoading(false);
    }
  };

  const handleRevoke = async () => {
    setError(null);
    setLoading(true);
    try {
      await api.deleteSharedTimetable();
      setShared(null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not revoke share code.');
    } finally {
      setLoading(false);
    }
  };

  const handleCopy = async (kind: 'code' | 'msg') => {
    if (!shared) return;
    const text =
      kind === 'code'
        ? shared.code
        : `Join our ${shared.title} timetable on DinChariya!\n\n1. Open ${window.location.origin}\n2. Go to Timetable → Section Code → Join\n3. Enter code: ${shared.code}`;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(kind);
      window.setTimeout(() => setCopied(null), 2000);
    } catch {
      // clipboard fallback ignored
    }
  };

  const handleLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setPreview(null);
    const cleaned = codeInput.trim().toUpperCase();
    if (cleaned.length < 4) {
      setError('Enter the 6-character section code.');
      return;
    }
    setLoading(true);
    try {
      const res = await api.previewSharedTimetable(cleaned);
      setPreview(res.preview);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not find that section code.');
    } finally {
      setLoading(false);
    }
  };

  const handleJoin = async () => {
    if (!preview) return;
    setError(null);
    setJoining(true);
    try {
      const dash = await api.joinSharedTimetable(preview.code, replaceExisting);
      onJoined(dash, preview.title);
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not import section timetable.');
    } finally {
      setJoining(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        className="animate-pop ink-card max-h-[90vh] w-full max-w-md overflow-y-auto p-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg border-2 border-ink bg-highlight">
              <Users className="h-4 w-4 text-ink" />
            </div>
            <h3 className="font-hand text-2xl font-bold text-ink">
              Shared Section Timetable
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border-2 border-ink p-1 hover:bg-coral"
            aria-label="Close section sharing modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-1.5 rounded-xl border-2 border-ink bg-[#f3f2ea] p-1">
          <button
            type="button"
            onClick={() => {
              setTab('join');
              setError(null);
            }}
            className={`rounded-lg py-1.5 text-xs font-extrabold transition-all ${
              tab === 'join'
                ? 'border-2 border-ink bg-highlight text-ink shadow-ink-sm'
                : 'border-2 border-transparent text-muted'
            }`}
          >
            Join with Code
          </button>
          <button
            type="button"
            onClick={() => {
              setTab('share');
              setError(null);
            }}
            className={`rounded-lg py-1.5 text-xs font-extrabold transition-all ${
              tab === 'share'
                ? 'border-2 border-ink bg-highlight text-ink shadow-ink-sm'
                : 'border-2 border-transparent text-muted'
            }`}
          >
            Share My Section
          </button>
        </div>

        {error && (
          <div className="mt-3 rounded-lg border-2 border-ink bg-coral-soft px-3 py-2 text-xs font-bold text-coral-deep">
            {error}
          </div>
        )}

        {tab === 'join' ? (
          <div className="mt-4 space-y-3">
            <form onSubmit={handleLookup} className="flex gap-2">
              <input
                type="text"
                value={codeInput}
                onChange={(e) => setCodeInput(e.target.value.toUpperCase().slice(0, 8))}
                placeholder="Enter code (e.g. K7P4M2)"
                className="min-w-0 flex-1 rounded-lg border-2 border-ink bg-white px-3 py-2 font-mono text-sm font-extrabold uppercase tracking-widest focus:outline-none focus:ring-2 focus:ring-highlight"
              />
              <button
                type="submit"
                disabled={loading}
                className="ink-btn shrink-0 bg-sky px-3.5 py-2 text-xs font-extrabold text-sky-deep disabled:opacity-60"
              >
                {loading ? '...' : 'Find'}
              </button>
            </form>

            {preview && (
              <div className="space-y-3 rounded-xl border-2 border-ink bg-[#faf9f4] p-3.5">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-hand text-xl font-bold text-ink">{preview.title}</p>
                    <p className="text-[11px] font-semibold text-muted">
                      {preview.subjectCount} subjects · {preview.classCount} classes/week ·{' '}
                      {preview.joinCount} {preview.joinCount === 1 ? 'classmate' : 'classmates'} joined
                    </p>
                  </div>
                  <span className="rounded border-2 border-ink bg-highlight px-2 py-0.5 font-mono text-xs font-extrabold text-ink">
                    {preview.code}
                  </span>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {preview.subjects.map((s) => {
                    const c = COLOR_STYLES[s.color];
                    return (
                      <span
                        key={s.code}
                        className={`rounded border border-ink/40 px-2 py-0.5 text-[11px] font-extrabold ${c.bg} ${c.text}`}
                      >
                        {s.code}
                      </span>
                    );
                  })}
                </div>

                <div className="max-h-36 space-y-1 overflow-y-auto rounded-lg border border-ink/20 bg-white p-2 text-[11px]">
                  {DAYS.map((d) => {
                    const rows = preview.timetable.filter((t) => t.day === d);
                    if (rows.length === 0) return null;
                    return (
                      <div key={d} className="flex gap-2">
                        <span className="w-9 shrink-0 font-extrabold text-ink">{d}</span>
                        <span className="text-muted">
                          {rows
                            .sort((a, b) => a.start.localeCompare(b.start))
                            .map((r) => `${r.subjectCode} (${formatTime12h(r.start)})`)
                            .join(', ')}
                        </span>
                      </div>
                    );
                  })}
                </div>

                <label className="flex cursor-pointer items-center gap-2 text-xs font-bold text-ink">
                  <input
                    type="checkbox"
                    checked={replaceExisting}
                    onChange={(e) => setReplaceExisting(e.target.checked)}
                    className="h-4 w-4 accent-[#1d1f21]"
                  />
                  <span>Replace my current weekly timetable</span>
                </label>

                <button
                  type="button"
                  disabled={joining}
                  onClick={handleJoin}
                  className="ink-btn w-full bg-mint py-2.5 text-sm font-extrabold text-mint-deep disabled:opacity-60"
                >
                  {joining ? 'Importing...' : 'Import to My Register'}
                </button>
              </div>
            )}

            <p className="flex items-center gap-1.5 text-[11px] font-semibold text-muted">
              <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-mint-deep" />
              Only subjects &amp; timings are copied — your own attendance counts stay private (existing matching subjects keep their counts).
            </p>
          </div>
        ) : (
          <div className="mt-4 space-y-3">
            <div>
              <label className="text-xs font-bold uppercase tracking-wider text-muted">
                Section Label
              </label>
              <input
                type="text"
                value={titleInput}
                onChange={(e) => setTitleInput(e.target.value)}
                placeholder="e.g. CSE-5A · Sem 5"
                maxLength={60}
                className="mt-1 w-full rounded-lg border-2 border-ink bg-white px-3 py-2 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-highlight"
              />
            </div>

            {shared ? (
              <div className="space-y-3 rounded-xl border-2 border-ink bg-[#f8f6e8] p-4">
                <div className="text-center">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-muted">
                    Section Share Code
                  </p>
                  <p className="mt-1 font-mono text-3xl font-extrabold tracking-[0.22em] text-ink">
                    {shared.code}
                  </p>
                  <p className="mt-1 text-[11px] font-semibold text-muted">
                    {shared.subjectCount} subjects · {shared.classCount} classes/week ·{' '}
                    {shared.joinCount} {shared.joinCount === 1 ? 'student' : 'students'} joined
                  </p>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => handleCopy('code')}
                    className="ink-btn inline-flex items-center justify-center gap-1.5 bg-white py-2 text-xs font-extrabold text-ink"
                  >
                    {copied === 'code' ? <Check className="h-3.5 w-3.5 text-mint-deep" /> : <Copy className="h-3.5 w-3.5" />}
                    {copied === 'code' ? 'Copied!' : 'Copy Code'}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleCopy('msg')}
                    className="ink-btn inline-flex items-center justify-center gap-1.5 bg-mint py-2 text-xs font-extrabold text-mint-deep"
                  >
                    {copied === 'msg' ? <Check className="h-3.5 w-3.5" /> : <Share2 className="h-3.5 w-3.5" />}
                    {copied === 'msg' ? 'Copied!' : 'Copy Invite'}
                  </button>
                </div>

                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={loading}
                    onClick={handlePublish}
                    className="ink-btn inline-flex flex-1 items-center justify-center gap-1.5 bg-highlight py-1.5 text-xs font-extrabold text-ink disabled:opacity-60"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    Update Snapshot
                  </button>
                  <button
                    type="button"
                    disabled={loading}
                    onClick={handleRevoke}
                    className="ink-btn inline-flex items-center justify-center gap-1 bg-white px-3 py-1.5 text-xs font-bold text-coral-deep hover:bg-coral-soft disabled:opacity-60"
                    title="Stop sharing this code"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Revoke
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                disabled={loading || !hasOwnTimetable}
                onClick={handlePublish}
                className="ink-btn flex w-full items-center justify-center gap-2 bg-mint py-2.5 text-sm font-extrabold text-mint-deep disabled:opacity-50"
              >
                <Share2 className="h-4 w-4" />
                {loading ? 'Generating code...' : 'Generate Share Code'}
              </button>
            )}

            {!hasOwnTimetable && !shared && (
              <p className="text-center text-xs font-semibold text-muted">
                Add at least one class to your timetable first to share your section.
              </p>
            )}

            <p className="flex items-center gap-1.5 text-[11px] font-semibold text-muted">
              <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-mint-deep" />
              Classmates only receive subject names, colors &amp; class timings — never your attendance, name, roll number, or email.
            </p>
          </div>
        )}
      </div>
    </div>
  );
};
