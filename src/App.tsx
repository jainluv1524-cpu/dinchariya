import { useCallback, useEffect, useMemo, useState } from 'react';
import { Lock, RotateCcw, ShieldAlert, Smartphone, WifiOff, X } from 'lucide-react';
import {
  AbsenceReason,
  AppState,
  AttendanceStatus,
  AuthUser,
  DayOfWeek,
  StudentDashboardResponse,
  Subject,
  TabId,
  TimeSlot,
  TimetableEntry,
} from './types';
import {
  clearUserOfflineData,
  enqueueAttendanceMark,
  getQueuedMarks,
  loadCachedDashboard,
  saveCachedDashboard,
  setQueuedMarks,
} from './utils/offlineStore';
import { api, ApiError } from './api/client';
import { calculateBunkVerdict } from './utils/attendance';
import { Header } from './components/Header';
import { TodayDashboard } from './components/TodayDashboard';
import { SubjectsView } from './components/SubjectsView';
import { TimetableView } from './components/TimetableView';
import { TripSimulatorView } from './components/TripSimulatorView';
import { SettingsModal } from './components/SettingsModal';
import { ShareCardModal } from './components/ShareCardModal';
import { AuthGate } from './components/AuthGate';
import { Footer } from './components/Footer';
import { InstallAppModal } from './components/InstallAppModal';
import { useInstallPrompt } from './hooks/useInstallPrompt';

const EMPTY_STATE: AppState = {
  subjects: [],
  timeSlots: [],
  timetable: [],
  logs: [],
  settings: {
    studentName: '',
    targetPercent: 75,
    notificationsEnabled: false,
    includeSaturdayInTrip: false,
  },
};

export function App() {
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [dashboard, setDashboard] = useState<StudentDashboardResponse | null>(null);
  const [dataError, setDataError] = useState<{ status?: number; message: string } | null>(null);
  const [isOffline, setIsOffline] = useState(() =>
    typeof navigator !== 'undefined' ? !navigator.onLine : false
  );
  const [queuedCount, setQueuedCount] = useState(0);

  const [activeTab, setActiveTab] = useState<TabId>('today');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [installGuideOpen, setInstallGuideOpen] = useState(false);
  const [installBannerDismissed, setInstallBannerDismissed] = useState(() => {
    try {
      return window.localStorage.getItem('dinchariya-install-dismissed') === '1';
    } catch {
      return false;
    }
  });
  const { canNativeInstall, isInstalled, isIos, promptInstall } = useInstallPrompt();

  const handleInstallClick = async () => {
    if (canNativeInstall) {
      const outcome = await promptInstall();
      if (outcome === 'accepted') {
        showToast('DinChariya shortcut added to your device!');
      }
      return;
    }
    setInstallGuideOpen(true);
  };

  const dismissInstallBanner = () => {
    setInstallBannerDismissed(true);
    try {
      window.localStorage.setItem('dinchariya-install-dismissed', '1');
    } catch {
      // ignore storage failure
    }
  };
  const [toast, setToast] = useState<{ message: string; undoLogId?: string } | null>(null);

  const [includeSaturday, setIncludeSaturday] = useState(false);
  const [notificationsEnabled, setNotificationsEnabled] = useState(false);
  const [geminiApiKey, setGeminiApiKey] = useState('');

  // Onboarding form state for brand-new Google Sign-Up users
  const [obRoll, setObRoll] = useState('');
  const [obClass, setObClass] = useState('');
  const [obBranch, setObBranch] = useState('');
  const [obSem, setObSem] = useState('');
  const [obSaving, setObSaving] = useState(false);
  const [obError, setObError] = useState<string | null>(null);
  const [obSkipped, setObSkipped] = useState(false);

  const showToast = useCallback((message: string, undoLogId?: string) => {
    setToast({ message, undoLogId });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3500);
    return () => clearTimeout(t);
  }, [toast]);

  const loadDashboard = useCallback(async (user: AuthUser) => {
    setDataError(null);
    try {
      const params = new URLSearchParams(window.location.search);
      const urlStudentId = params.get('studentId') || params.get('userId');
      const pathMatch = window.location.pathname.match(/^\/students\/([^/]+)/);
      const requestedId = pathMatch ? decodeURIComponent(pathMatch[1]) : urlStudentId;

      const res =
        requestedId && requestedId !== user.id
          ? await api.getStudentAttendance(requestedId)
          : await api.getMyDashboard(window.location.search);

      setDashboard(res);
      setAuthUser(res.user);
      saveCachedDashboard(res.user.id, res);
      setQueuedCount(getQueuedMarks(res.user.id).length);
      setIsOffline(false);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        clearUserOfflineData(user.id);
        setAuthUser(null);
        setDashboard(null);
        return;
      }
      // Offline / weak-signal fallback: load this user's own cached dashboard
      const cached = loadCachedDashboard(user.id);
      if (cached && !(err instanceof ApiError && err.status >= 400 && err.status < 500)) {
        setDashboard(cached);
        setQueuedCount(getQueuedMarks(user.id).length);
        setIsOffline(true);
        return;
      }
      setDataError({
        status: err instanceof ApiError ? err.status : undefined,
        message: err instanceof ApiError ? err.message : 'Failed to load your register.',
      });
    }
  }, []);

  const verifySession = useCallback(async () => {
    setAuthLoading(true);
    try {
      const res = await api.me();
      setAuthUser(res.user);
      await loadDashboard(res.user);
    } catch {
      setAuthUser(null);
      setDashboard(null);
    } finally {
      setAuthLoading(false);
    }
  }, [loadDashboard]);

  useEffect(() => {
    verifySession();
    const onPageShow = (e: PageTransitionEvent) => {
      if (e.persisted) verifySession();
    };
    const onPopState = () => {
      verifySession();
    };
    window.addEventListener('pageshow', onPageShow);
    window.addEventListener('popstate', onPopState);
    return () => {
      window.removeEventListener('pageshow', onPageShow);
      window.removeEventListener('popstate', onPopState);
    };
  }, [verifySession]);

  const handleAuthenticated = async (user: AuthUser) => {
    setAuthUser(user);
    setDataError(null);
    setActiveTab('today');
    if (window.location.search || window.location.pathname !== '/') {
      window.history.replaceState({}, '', '/');
    }
    await loadDashboard(user);
  };

  const handleLogout = async () => {
    try {
      await api.logout();
    } catch {
      // Clear local state regardless
    }
    if (authUser) clearUserOfflineData(authUser.id);
    setAuthUser(null);
    setDashboard(null);
    setQueuedCount(0);
    setIsOffline(false);
    setDataError(null);
    setSettingsOpen(false);
    setShareOpen(false);
    setGeminiApiKey('');
    setObSkipped(false);
    setObError(null);
    window.history.replaceState({}, '', '/');
  };

  const refreshAfterError = (err: unknown) => {
    if (err instanceof ApiError && err.status === 401) {
      setAuthUser(null);
      setDashboard(null);
      return;
    }
    showToast(err instanceof ApiError ? err.message : 'Something went wrong.');
  };

  const flushOfflineQueue = useCallback(async (userId: string) => {
    const queue = getQueuedMarks(userId);
    if (queue.length === 0) return;
    let latestDash: StudentDashboardResponse | null = null;
    const remaining = [];
    for (const item of queue) {
      try {
        latestDash = await api.markAttendance({
          subjectId: item.subjectId,
          slotId: item.slotId,
          date: item.date,
          status: item.status,
          reason: item.reason,
          note: item.note,
        });
      } catch (err) {
        if (err instanceof ApiError && err.status >= 400 && err.status < 500) {
          continue; // drop invalid/stale item
        }
        remaining.push(item);
      }
    }
    setQueuedMarks(userId, remaining);
    setQueuedCount(remaining.length);
    if (latestDash) {
      setDashboard(latestDash);
      saveCachedDashboard(userId, latestDash);
      setIsOffline(false);
      showToast(`Synced ${queue.length - remaining.length} offline mark(s)`);
    }
  }, [showToast]);

  useEffect(() => {
    const onOnline = () => {
      setIsOffline(false);
      if (authUser) flushOfflineQueue(authUser.id);
    };
    const onOffline = () => setIsOffline(true);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [authUser, flushOfflineQueue]);

  useEffect(() => {
    if (authUser && dashboard) {
      saveCachedDashboard(authUser.id, dashboard);
    }
  }, [authUser, dashboard]);

  // Attendance marking & undo (persisted to student's private SQLite/Postgres rows, with offline queue!)
  const handleMarkClass = async ({
    subjectId,
    slotId,
    date,
    status,
    reason,
    note,
  }: {
    subjectId: string;
    slotId: string;
    date: string;
    status: AttendanceStatus;
    reason?: AbsenceReason | null;
    note?: string | null;
  }) => {
    try {
      const res = await api.markAttendance({ subjectId, slotId, date, status, reason, note });
      setDashboard(res);
      setIsOffline(false);
      const code = res.subjects.find((s) => s.id === subjectId)?.code ?? 'Class';
      const label =
        status === 'present'
          ? 'Present'
          : status === 'absent'
            ? reason === 'medical'
              ? 'Absent (Medical)'
              : reason === 'od'
                ? 'Absent (OD)'
                : reason === 'personal'
                  ? 'Absent (Personal)'
                  : 'Absent'
            : 'Cancelled';
      showToast(`${code} marked ${label}`, res.logId);
    } catch (err) {
      // Queue mutation offline if network error (never queue 4xx auth/validation errors!)
      if (authUser && (!(err instanceof ApiError) || err.status >= 500 || err.status === 0)) {
        const nextQueue = enqueueAttendanceMark(authUser.id, {
          subjectId,
          slotId,
          date,
          status,
          reason,
          note,
        });
        setQueuedCount(nextQueue.length);
        setIsOffline(true);
        showToast('Saved offline — will sync when online');
        return;
      }
      refreshAfterError(err);
    }
  };

  const handleUndoLog = async (logId: string) => {
    try {
      const res = await api.undoAttendance(logId);
      setDashboard(res);
      showToast('Entry undone');
    } catch (err) {
      refreshAfterError(err);
    }
  };

  const handleMarkDayBulk = async (
    date: string,
    status: AttendanceStatus,
    entries: { subjectId: string; slotId: string }[]
  ) => {
    if (entries.length === 0) return;
    try {
      const res = await api.markAttendanceBulk({ date, status, entries });
      setDashboard(res);
      const label =
        status === 'present' ? 'Present' : status === 'absent' ? 'Absent' : 'Cancelled';
      showToast(`All ${entries.length} classes marked ${label}`);
    } catch (err) {
      refreshAfterError(err);
    }
  };

  const handleClearDay = async (date: string, slotIds?: string[]) => {
    try {
      const res = await api.clearDayAttendance(date, slotIds);
      setDashboard(res);
      showToast('Cleared attendance marks for the day');
    } catch (err) {
      refreshAfterError(err);
    }
  };

  const handleQuickMarkSubject = (subjectId: string, status: 'present' | 'absent') => {
    const now = new Date();
    const todayISO = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(
      2,
      '0'
    )}-${String(now.getDate()).padStart(2, '0')}`;
    handleMarkClass({
      subjectId,
      slotId: `extra-${Date.now()}`,
      date: todayISO,
      status,
    });
  };

  // Subject CRUD
  const handleAddSubject = async (subject: Omit<Subject, 'id'>): Promise<Subject | null> => {
    try {
      const res = await api.addSubject(subject);
      setDashboard((prev) =>
        prev ? { ...prev, subjects: [...prev.subjects, res.subject] } : prev
      );
      showToast(`${res.subject.code} added to your register`);
      return res.subject;
    } catch (err) {
      refreshAfterError(err);
      return null;
    }
  };

  const handleUpdateSubject = async (id: string, patch: Partial<Subject>) => {
    try {
      const res = await api.updateSubject(id, patch);
      setDashboard((prev) =>
        prev
          ? {
              ...prev,
              subjects: prev.subjects.map((s) => (s.id === id ? res.subject : s)),
            }
          : prev
      );
      showToast('Subject updated');
    } catch (err) {
      refreshAfterError(err);
    }
  };

  const handleDeleteSubject = async (id: string) => {
    try {
      await api.deleteSubject(id);
      setDashboard((prev) =>
        prev
          ? {
              ...prev,
              subjects: prev.subjects.filter((s) => s.id !== id),
              timetable: prev.timetable.filter((t) => t.subjectId !== id),
              logs: prev.logs.filter((l) => l.subjectId !== id),
            }
          : prev
      );
      showToast('Subject removed');
    } catch (err) {
      refreshAfterError(err);
    }
  };

  // Day-wise Timetable CRUD
  const handleAddDayClass = async (payload: {
    day: DayOfWeek;
    subjectId: string;
    start: string;
    end: string;
  }) => {
    try {
      const res = await api.addDayClass(payload);
      setDashboard(res);
      showToast(`Class added to ${payload.day}`);
    } catch (err) {
      refreshAfterError(err);
    }
  };

  const handleUpdateDayClass = async (
    entryId: string,
    payload: { day: DayOfWeek; subjectId: string; start: string; end: string }
  ) => {
    try {
      const res = await api.updateDayClass(entryId, payload);
      setDashboard(res);
      showToast('Class updated');
    } catch (err) {
      refreshAfterError(err);
    }
  };

  const handleDeleteDayClass = async (entryId: string) => {
    try {
      const res = await api.deleteDayClass(entryId);
      setDashboard(res);
      showToast('Class removed');
    } catch (err) {
      refreshAfterError(err);
    }
  };

  const handleCopyDayClasses = async (
    sourceDay: DayOfWeek,
    targetDays: DayOfWeek[],
    replace: boolean
  ) => {
    try {
      const res = await api.copyDayClasses(sourceDay, targetDays, replace);
      setDashboard(res);
      showToast(`Copied ${sourceDay} to ${targetDays.join(', ')}`);
    } catch (err) {
      refreshAfterError(err);
    }
  };

  const handleBulkImport = async (data: {
    subjects: Subject[];
    timeSlots: TimeSlot[];
    timetable: TimetableEntry[];
  }) => {
    try {
      const res = await api.bulkImportTimetable(data);
      setDashboard(res);
      showToast('Timetable imported to your account!');
    } catch (err) {
      refreshAfterError(err);
    }
  };

  const handleUpdateProfile = async (patch: {
    fullName?: string;
    rollNumber?: string;
    className?: string;
    branch?: string;
    semester?: number;
    targetPercent?: number;
    geminiApiKey?: string;
    notificationsEnabled?: boolean;
  }) => {
    if (patch.geminiApiKey !== undefined) setGeminiApiKey(patch.geminiApiKey);
    if (patch.notificationsEnabled !== undefined) {
      setNotificationsEnabled(patch.notificationsEnabled);
    }

    const serverPatch = {
      fullName: patch.fullName,
      rollNumber: patch.rollNumber,
      className: patch.className,
      branch: patch.branch,
      semester: patch.semester,
      targetPercent: patch.targetPercent,
    };
    if (Object.values(serverPatch).some((v) => v !== undefined)) {
      try {
        const res = await api.updateMySettings(serverPatch);
        setAuthUser(res.user);
        setDashboard((prev) =>
          prev
            ? {
                ...prev,
                user: res.user,
                settings: {
                  ...prev.settings,
                  studentName: res.user.fullName,
                  targetPercent: res.user.targetPercent,
                },
              }
            : prev
        );
      } catch (err) {
        refreshAfterError(err);
      }
    }
  };

  const handleChangeTarget = (nextTarget: number) => {
    const clamped = Math.min(99, Math.max(1, Math.round(nextTarget)));
    handleUpdateProfile({ targetPercent: clamped });
    showToast(`Attendance requirement updated to ${clamped}%`);
  };

  const handleAddHoliday = async (date: string, label: string) => {
    try {
      const res = await api.addHoliday(date, label);
      setDashboard(res);
      showToast(`Holiday added: ${label}`);
    } catch (err) {
      refreshAfterError(err);
    }
  };

  const handleDeleteHoliday = async (holidayId: string) => {
    try {
      const res = await api.deleteHoliday(holidayId);
      setDashboard(res);
      showToast('Holiday removed');
    } catch (err) {
      refreshAfterError(err);
    }
  };

  const handleChangePassword = async (currentPassword: string, newPassword: string) => {
    await api.changePassword(currentPassword, newPassword);
    showToast('Password updated');
  };

  const handleDeleteAccount = async (payload: { password?: string; confirmText?: string }) => {
    await api.deleteAccount(payload);
    if (authUser) clearUserOfflineData(authUser.id);
    setAuthUser(null);
    setDashboard(null);
    setQueuedCount(0);
    setIsOffline(false);
    setSettingsOpen(false);
    setShareOpen(false);
    window.history.replaceState({}, '', '/');
  };

  const handleReset = async () => {
    try {
      const res = await api.resetAccount();
      setDashboard(res);
      showToast('Register cleared');
    } catch (err) {
      refreshAfterError(err);
    }
  };

  const state: AppState = useMemo(() => {
    if (!dashboard) return EMPTY_STATE;
    return {
      subjects: dashboard.subjects,
      timeSlots: dashboard.timeSlots,
      timetable: dashboard.timetable,
      logs: dashboard.logs,
      settings: {
        ...dashboard.settings,
        notificationsEnabled,
        includeSaturdayInTrip: includeSaturday,
        geminiApiKey,
      },
    };
  }, [dashboard, notificationsEnabled, includeSaturday, geminiApiKey]);

  const dangerCount = useMemo(
    () =>
      state.subjects.filter((s) => {
        const v = calculateBunkVerdict(
          s.present,
          s.total,
          s.targetOverride ?? state.settings.targetPercent
        );
        return v.status === 'danger';
      }).length,
    [state.subjects, state.settings.targetPercent]
  );

  if (authLoading) {
    return (
      <div className="register-margin flex min-h-screen items-center justify-center p-4">
        <div className="ink-card flex items-center gap-3 px-6 py-4">
          <Lock className="h-5 w-5 animate-pulse text-ink" />
          <span className="font-hand text-xl font-bold text-ink">
            Checking your session...
          </span>
        </div>
      </div>
    );
  }

  if (!authUser) {
    return <AuthGate onAuthenticated={handleAuthenticated} />;
  }

  // 1-step profile completion for brand-new Google Sign-Up users (with inline error + Skip option!)
  if (authUser.needsOnboarding && !obSkipped) {
    return (
      <div className="register-margin flex min-h-screen flex-col items-center px-4 py-8 sm:justify-center sm:py-12">
        <div className="ink-card tape-strip w-full max-w-md p-6 sm:p-7">
          <h1 className="font-hand text-3xl font-bold text-ink">Complete Your Profile</h1>
          <p className="mt-1 text-xs font-semibold text-muted">
            Signed in as {authUser.fullName} ({authUser.email}). Add your academic details or
            skip and fill them later in Settings.
          </p>
          {obError && (
            <div className="mt-3 rounded-lg border-2 border-ink bg-coral-soft px-3 py-2 text-xs font-bold text-coral-deep">
              {obError}
            </div>
          )}
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setObError(null);
              setObSaving(true);
              try {
                const res = await api.updateMySettings({
                  rollNumber: obRoll,
                  className: obClass,
                  branch: obBranch,
                  semester: Number(obSem) || 1,
                });
                setAuthUser(res.user);
                await loadDashboard(res.user);
              } catch (err) {
                setObError(err instanceof ApiError ? err.message : 'Could not save profile.');
              } finally {
                setObSaving(false);
              }
            }}
            className="mt-4 space-y-3.5"
          >
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-bold uppercase tracking-wider text-muted">
                  Roll Number
                </label>
                <input
                  type="text"
                  required
                  value={obRoll}
                  onChange={(e) => setObRoll(e.target.value)}
                  placeholder="Roll number"
                  className="mt-1 w-full rounded-lg border-2 border-ink bg-white px-3 py-2 text-sm font-bold uppercase"
                />
              </div>
              <div>
                <label className="text-xs font-bold uppercase tracking-wider text-muted">
                  Class / Section
                </label>
                <input
                  type="text"
                  required
                  value={obClass}
                  onChange={(e) => setObClass(e.target.value)}
                  placeholder="Class / section"
                  className="mt-1 w-full rounded-lg border-2 border-ink bg-white px-3 py-2 text-sm font-bold"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-bold uppercase tracking-wider text-muted">
                  Branch
                </label>
                <input
                  type="text"
                  value={obBranch}
                  onChange={(e) => setObBranch(e.target.value)}
                  placeholder="Branch"
                  className="mt-1 w-full rounded-lg border-2 border-ink bg-white px-3 py-2 text-sm font-bold uppercase"
                />
              </div>
              <div>
                <label className="text-xs font-bold uppercase tracking-wider text-muted">
                  Semester
                </label>
                <input
                  type="number"
                  min={1}
                  max={12}
                  required
                  value={obSem}
                  onChange={(e) => setObSem(e.target.value)}
                  placeholder="e.g. 3"
                  className="mt-1 w-full rounded-lg border-2 border-ink bg-white px-3 py-2 text-sm font-bold"
                />
              </div>
            </div>
            <div className="flex flex-col gap-2 pt-1 sm:flex-row">
              <button
                type="submit"
                disabled={obSaving}
                className="ink-btn flex-1 bg-mint py-2.5 text-sm font-extrabold text-mint-deep disabled:opacity-60"
              >
                {obSaving ? 'Saving...' : 'Continue to Dashboard'}
              </button>
              <button
                type="button"
                onClick={async () => {
                  setObSkipped(true);
                  await loadDashboard(authUser);
                }}
                className="ink-btn bg-white px-4 py-2.5 text-xs font-bold text-ink"
              >
                Skip for now
              </button>
            </div>
            <button
              type="button"
              onClick={handleLogout}
              className="w-full text-center text-[11px] font-bold text-muted underline hover:text-coral-deep"
            >
              Sign Out
            </button>
          </form>
        </div>
      </div>
    );
  }

  if (dataError) {
    return (
      <div className="register-margin min-h-screen pb-16">
        <Header
          activeTab={activeTab}
          onSelectTab={setActiveTab}
          onOpenSettings={() => setSettingsOpen(true)}
          onOpenShare={() => setShareOpen(true)}
          onLogout={handleLogout}
          dangerCount={0}
        />
        <main className="mx-auto max-w-lg px-4 pt-16">
          <div className="ink-card tape-strip bg-coral-soft p-6 text-center">
            <ShieldAlert className="mx-auto h-10 w-10 text-coral-deep" />
            <h1 className="mt-3 font-hand text-3xl font-bold text-coral-deep">
              {dataError.status === 403 ? '403 — Access Denied' : 'Could Not Load Register'}
            </h1>
            <p className="mt-2 text-sm font-semibold text-ink">{dataError.message}</p>
            <div className="mt-5 flex justify-center gap-2.5">
              <button
                type="button"
                onClick={() => {
                  window.history.replaceState({}, '', '/');
                  loadDashboard(authUser);
                }}
                className="ink-btn bg-highlight px-4 py-2 text-xs font-extrabold text-ink"
              >
                Go to My Register
              </button>
              <button
                type="button"
                onClick={handleLogout}
                className="ink-btn bg-white px-4 py-2 text-xs font-bold text-ink"
              >
                Logout
              </button>
            </div>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="register-margin flex min-h-screen flex-col overflow-x-clip pb-[calc(64px+env(safe-area-inset-bottom))] lg:pb-0">
      <Header
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        onOpenSettings={() => setSettingsOpen(true)}
        onOpenShare={() => setShareOpen(true)}
        onLogout={handleLogout}
        dangerCount={dangerCount}
      />

      <main className="relative z-10 mx-auto w-full max-w-5xl flex-1 px-3.5 pt-5 sm:px-6 sm:pt-8">
        {(isOffline || queuedCount > 0) && (
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border-2 border-ink bg-[#fdf8d7] px-3.5 py-2 text-xs font-bold text-amber-900 shadow-ink-sm">
            <span className="inline-flex items-center gap-2">
              <WifiOff className="h-4 w-4 shrink-0" />
              {isOffline
                ? `Offline mode — showing saved copy${queuedCount > 0 ? ` (${queuedCount} pending sync)` : ''}`
                : `${queuedCount} pending attendance update(s) ready to sync`}
            </span>
            {queuedCount > 0 && authUser && (
              <button
                type="button"
                onClick={() => flushOfflineQueue(authUser.id)}
                className="ink-btn bg-white px-2.5 py-1 text-[11px] font-extrabold text-ink"
              >
                Sync now
              </button>
            )}
          </div>
        )}
        {activeTab === 'today' && (
          <TodayDashboard
            subjects={state.subjects}
            timeSlots={state.timeSlots}
            timetable={state.timetable}
            logs={state.logs}
            holidays={dashboard?.holidays ?? []}
            targetPercent={state.settings.targetPercent}
            studentName={authUser.fullName}
            user={authUser}
            onMarkClass={handleMarkClass}
            onUndoLog={handleUndoLog}
            onMarkDayBulk={handleMarkDayBulk}
            onClearDay={handleClearDay}
            onChangeTarget={handleChangeTarget}
            onNavigate={setActiveTab}
            onOpenShare={() => setShareOpen(true)}
          />
        )}

        {activeTab === 'subjects' && (
          <SubjectsView
            subjects={state.subjects}
            logs={state.logs}
            user={authUser}
            targetPercent={state.settings.targetPercent}
            onChangeTarget={handleChangeTarget}
            onAddSubject={handleAddSubject}
            onUpdateSubject={handleUpdateSubject}
            onDeleteSubject={handleDeleteSubject}
            onQuickMark={handleQuickMarkSubject}
          />
        )}

        {activeTab === 'timetable' && (
          <TimetableView
            subjects={state.subjects}
            timeSlots={state.timeSlots}
            timetable={state.timetable}
            geminiApiKey={geminiApiKey}
            onAddDayClass={handleAddDayClass}
            onUpdateDayClass={handleUpdateDayClass}
            onDeleteDayClass={handleDeleteDayClass}
            onCopyDayClasses={handleCopyDayClasses}
            onAddSubjectQuick={handleAddSubject}
            onBulkImport={handleBulkImport}
            onOpenSettings={() => setSettingsOpen(true)}
            defaultSectionTitle={[
              authUser.className,
              authUser.branch && authUser.semester ? `${authUser.branch} Sem ${authUser.semester}` : '',
            ]
              .filter(Boolean)
              .join(' · ')}
            onJoinedSharedSection={(nextDash, title) => {
              setDashboard(nextDash);
              showToast(`Imported section timetable: ${title}`);
            }}
          />
        )}

        {activeTab === 'trip' && (
          <TripSimulatorView
            subjects={state.subjects}
            timetable={state.timetable}
            holidays={dashboard?.holidays ?? []}
            targetPercent={state.settings.targetPercent}
            includeSaturday={state.settings.includeSaturdayInTrip}
            onChangeTarget={handleChangeTarget}
            onToggleSaturday={setIncludeSaturday}
            onAddHoliday={handleAddHoliday}
            onDeleteHoliday={handleDeleteHoliday}
          />
        )}
      </main>

      <Footer
        onSelectTab={setActiveTab}
        onOpenSettings={() => setSettingsOpen(true)}
        onOpenShare={() => setShareOpen(true)}
        onInstallApp={handleInstallClick}
        isAppInstalled={isInstalled}
        onLogout={handleLogout}
        studentName={authUser.fullName}
      />

      <SettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        user={authUser}
        settings={state.settings}
        state={state}
        onLogout={handleLogout}
        onUpdateProfile={handleUpdateProfile}
        onStartEmpty={() => handleReset()}
        onChangePassword={handleChangePassword}
        onDeleteAccount={handleDeleteAccount}
        isAppInstalled={isInstalled}
        onInstallApp={handleInstallClick}
      />

      <InstallAppModal
        open={installGuideOpen}
        isIos={isIos}
        canNativeInstall={canNativeInstall}
        onNativeInstall={handleInstallClick}
        onClose={() => setInstallGuideOpen(false)}
      />

      <ShareCardModal
        open={shareOpen}
        onClose={() => setShareOpen(false)}
        studentName={authUser.fullName}
        targetPercent={state.settings.targetPercent}
        subjects={state.subjects}
      />

      {canNativeInstall && !installBannerDismissed && !toast && (
        <div className="fixed bottom-[calc(74px+env(safe-area-inset-bottom))] left-1/2 z-40 w-[calc(100vw-1.5rem)] max-w-sm -translate-x-1/2 lg:bottom-6 lg:left-auto lg:right-6 lg:translate-x-0">
          <div className="animate-pop flex items-center gap-2.5 rounded-xl border-2 border-ink bg-note px-3 py-2.5 shadow-ink">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border-2 border-ink bg-highlight">
              <Smartphone className="h-4 w-4 text-ink" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs font-extrabold text-ink">Add shortcut</p>
              <p className="truncate text-[10px] font-semibold text-muted">
                Install DinChariya on your home screen
              </p>
            </div>
            <button
              type="button"
              onClick={handleInstallClick}
              className="ink-btn shrink-0 bg-mint px-2.5 py-1 text-[11px] font-extrabold text-mint-deep"
            >
              Add
            </button>
            <button
              type="button"
              onClick={dismissInstallBanner}
              className="rounded p-1 text-muted hover:text-ink"
              aria-label="Dismiss install prompt"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {toast && (
        <div className="fixed bottom-[calc(74px+env(safe-area-inset-bottom))] left-1/2 z-50 max-w-[calc(100vw-2rem)] -translate-x-1/2 lg:bottom-6">
          <div className="animate-pop flex items-center gap-3 rounded-xl border-2 border-ink bg-ink px-4 py-2.5 text-xs font-bold text-white shadow-ink">
            <span>{toast.message}</span>
            {toast.undoLogId && (
              <button
                type="button"
                onClick={() => {
                  const id = toast.undoLogId!;
                  setToast(null);
                  handleUndoLog(id);
                }}
                className="inline-flex items-center gap-1 rounded bg-highlight px-2 py-0.5 text-[11px] font-extrabold text-ink"
              >
                <RotateCcw className="h-3 w-3" />
                Undo
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export default App;
