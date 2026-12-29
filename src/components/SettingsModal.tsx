import React, { useEffect, useState } from 'react';
import {
  Bell,
  Download,
  Smartphone,
  Trash2,
  X,
  KeyRound,
  Check,
  LogOut,
} from 'lucide-react';
import { AppSettings, AppState, AuthUser } from '../types';

interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
  user: AuthUser;
  settings: AppSettings;
  state: AppState;
  onLogout: () => void;
  onUpdateProfile: (patch: {
    fullName?: string;
    rollNumber?: string;
    className?: string;
    branch?: string;
    semester?: number;
    targetPercent?: number;
    geminiApiKey?: string;
    notificationsEnabled?: boolean;
  }) => void;
  onStartEmpty: () => void;
  onChangePassword?: (currentPassword: string, newPassword: string) => Promise<void>;
  onDeleteAccount?: (payload: { password?: string; confirmText?: string }) => Promise<void>;
  isAppInstalled?: boolean;
  onInstallApp?: () => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  open,
  onClose,
  user,
  settings,
  state,
  onLogout,
  onUpdateProfile,
  onStartEmpty,
  onChangePassword,
  onDeleteAccount,
  isAppInstalled = false,
  onInstallApp,
}) => {
  const [notifMsg, setNotifMsg] = useState('');
  const [confirmClear, setConfirmClear] = useState(false);

  // Change password state
  const [curPwd, setCurPwd] = useState('');
  const [newPwd, setNewPwd] = useState('');
  const [pwdMsg, setPwdMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [pwdBusy, setPwdBusy] = useState(false);

  // Delete account state
  const [showDeleteBox, setShowDeleteBox] = useState(false);
  const [delPwd, setDelPwd] = useState('');
  const [delErr, setDelErr] = useState<string | null>(null);
  const [delBusy, setDelBusy] = useState(false);

  const [fullName, setFullName] = useState(user.fullName);
  const [rollNumber, setRollNumber] = useState(user.rollNumber);
  const [className, setClassName] = useState(user.className);
  const [branch, setBranch] = useState(user.branch);
  const [semester, setSemester] = useState(String(user.semester));
  const [targetPercent, setTargetPercent] = useState(settings.targetPercent);

  useEffect(() => {
    if (open) {
      setFullName(user.fullName);
      setRollNumber(user.rollNumber);
      setClassName(user.className);
      setBranch(user.branch);
      setSemester(String(user.semester));
      setTargetPercent(settings.targetPercent);
      setNotifMsg('');
      setConfirmClear(false);
      setCurPwd('');
      setNewPwd('');
      setPwdMsg(null);
      setShowDeleteBox(false);
      setDelPwd('');
      setDelErr(null);
    }
  }, [open, user, settings.targetPercent]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const handleSaveProfile = (e: React.FormEvent) => {
    e.preventDefault();
    onUpdateProfile({
      fullName: fullName.trim() || user.fullName,
      rollNumber: rollNumber.trim().toUpperCase() || user.rollNumber,
      className: className.trim() || user.className,
      branch: branch.trim().toUpperCase(),
      semester: Math.min(12, Math.max(1, Number(semester) || user.semester)),
      targetPercent: Math.min(99, Math.max(1, targetPercent)),
    });
    setNotifMsg('Profile & target saved to your account!');
  };

  const handleToggleNotifications = async () => {
    if (!('Notification' in window)) {
      setNotifMsg('Browser notifications are not supported on this device.');
      return;
    }
    if (settings.notificationsEnabled) {
      onUpdateProfile({ notificationsEnabled: false });
      setNotifMsg('Class reminders turned off.');
      return;
    }
    const permission = await Notification.requestPermission();
    if (permission === 'granted') {
      onUpdateProfile({ notificationsEnabled: true });
      setNotifMsg('Reminders on! We will ping you after class.');
    } else {
      setNotifMsg('Permission blocked. Allow notifications in browser settings.');
    }
  };

  const handleExport = () => {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `dinchariya-${user.rollNumber || 'backup'}-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        className="animate-pop ink-card max-h-[88vh] w-full max-w-lg overflow-y-auto p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b-2 border-dashed border-ink/20 pb-3">
          <div>
            <h2 className="font-hand text-2xl font-bold text-ink">Profile & Settings</h2>
            <p className="text-xs text-muted">{user.email} · Private student account</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border-2 border-ink bg-note p-1.5 hover:bg-coral"
            aria-label="Close settings"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSaveProfile} className="mt-5 space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="text-xs font-bold uppercase tracking-wider text-muted">
                Student Name
              </label>
              <input
                type="text"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="mt-1 w-full rounded-lg border-2 border-ink bg-white px-3 py-2 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-highlight"
              />
            </div>
            <div>
              <label className="text-xs font-bold uppercase tracking-wider text-muted">
                Roll Number
              </label>
              <input
                type="text"
                value={rollNumber}
                onChange={(e) => setRollNumber(e.target.value)}
                className="mt-1 w-full rounded-lg border-2 border-ink bg-white px-3 py-2 text-sm font-bold uppercase focus:outline-none focus:ring-2 focus:ring-highlight"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="text-xs font-bold uppercase tracking-wider text-muted">
                Class
              </label>
              <input
                type="text"
                value={className}
                onChange={(e) => setClassName(e.target.value)}
                placeholder="Class / section"
                className="mt-1 w-full rounded-lg border-2 border-ink bg-white px-2.5 py-2 text-sm font-bold focus:outline-none focus:ring-2 focus:ring-highlight"
              />
            </div>
            <div>
              <label className="text-xs font-bold uppercase tracking-wider text-muted">
                Branch
              </label>
              <input
                type="text"
                value={branch}
                onChange={(e) => setBranch(e.target.value)}
                placeholder="Branch"
                className="mt-1 w-full rounded-lg border-2 border-ink bg-white px-2.5 py-2 text-sm font-bold uppercase focus:outline-none focus:ring-2 focus:ring-highlight"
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
                value={semester}
                onChange={(e) => setSemester(e.target.value)}
                className="mt-1 w-full rounded-lg border-2 border-ink bg-white px-2.5 py-2 text-sm font-bold focus:outline-none focus:ring-2 focus:ring-highlight"
              />
            </div>
          </div>

          <div>
            <label className="text-xs font-bold uppercase tracking-wider text-muted">
              Target Attendance (%)
            </label>
            <div className="mt-1.5 flex flex-wrap items-center gap-2">
              <input
                type="number"
                min={1}
                max={99}
                value={targetPercent}
                onChange={(e) => setTargetPercent(Math.min(99, Math.max(1, Number(e.target.value) || 75)))}
                className="w-20 rounded-lg border-2 border-ink bg-white px-3 py-1.5 text-center text-sm font-extrabold"
              />
              {[65, 75, 80, 85].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setTargetPercent(preset)}
                  className={`rounded-md border-2 border-ink px-2.5 py-1 text-xs font-bold ${
                    targetPercent === preset ? 'bg-highlight' : 'bg-white'
                  }`}
                >
                  {preset}%
                </button>
              ))}
              <button
                type="submit"
                className="ink-btn ml-auto bg-mint px-4 py-1.5 text-xs font-extrabold text-mint-deep"
              >
                Save Profile
              </button>
            </div>
          </div>
        </form>

        <div className="mt-5 space-y-4">
          <div className="rounded-xl border-2 border-ink bg-[#f8f6e8] p-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <Bell className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
                <div>
                  <p className="text-sm font-bold text-ink">
                    Class Reminders
                  </p>
                  <p className="text-xs text-muted">
                    Browser notification reminders after scheduled lectures end.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={handleToggleNotifications}
                className={`ink-btn shrink-0 px-3 py-1.5 text-xs font-extrabold ${
                  settings.notificationsEnabled ? 'bg-mint text-mint-deep' : 'bg-white text-ink'
                }`}
              >
                {settings.notificationsEnabled ? 'ON' : 'Enable'}
              </button>
            </div>
            {notifMsg && (
              <p className="mt-2 flex items-center gap-1.5 text-xs font-semibold text-ink">
                <Check className="h-3.5 w-3.5 text-mint-deep" />
                {notifMsg}
              </p>
            )}
          </div>

          {onInstallApp && (
            <div className="rounded-xl border-2 border-ink bg-[#eef6ff] p-4">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-2.5">
                  <Smartphone className="mt-0.5 h-5 w-5 shrink-0 text-sky-deep" />
                  <div>
                    <p className="text-sm font-bold text-ink">Add to Home Screen</p>
                    <p className="text-xs text-muted">
                      {isAppInstalled
                        ? 'DinChariya is installed on this device.'
                        : 'Create a quick-launch shortcut on your phone or desktop.'}
                    </p>
                  </div>
                </div>
                {isAppInstalled ? (
                  <span className="inline-flex shrink-0 items-center gap-1 rounded-lg border-2 border-ink bg-mint px-2.5 py-1 text-[11px] font-extrabold text-mint-deep">
                    <Check className="h-3 w-3" />
                    Installed
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onInstallApp();
                    }}
                    className="ink-btn shrink-0 bg-highlight px-3 py-1.5 text-xs font-extrabold text-ink"
                  >
                    Install
                  </button>
                )}
              </div>
            </div>
          )}

          <div className="rounded-xl border-2 border-ink/25 bg-white p-4">
            <div className="flex items-center gap-2 text-sm font-bold text-ink">
              <KeyRound className="h-4 w-4 text-sky-deep" />
              Optional: Gemini API Key for Live Timetable OCR
            </div>
            <input
              type="password"
              value={settings.geminiApiKey ?? ''}
              onChange={(e) => onUpdateProfile({ geminiApiKey: e.target.value.trim() })}
              placeholder="AIza... (stored only in your browser)"
              className="mt-2 w-full rounded-lg border-2 border-ink/40 bg-[#faf9f4] px-3 py-2 font-mono text-xs focus:border-ink focus:outline-none"
            />
          </div>

          {onChangePassword && user.hasPassword !== false && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setPwdMsg(null);
                setPwdBusy(true);
                try {
                  await onChangePassword(curPwd, newPwd);
                  setCurPwd('');
                  setNewPwd('');
                  setPwdMsg({ kind: 'ok', text: 'Password updated. Other sessions signed out.' });
                } catch (err) {
                  setPwdMsg({
                    kind: 'err',
                    text: err instanceof Error ? err.message : 'Could not update password.',
                  });
                } finally {
                  setPwdBusy(false);
                }
              }}
              className="space-y-2.5 rounded-xl border-2 border-ink/25 bg-white p-4"
            >
              <p className="text-xs font-extrabold uppercase tracking-wider text-ink">
                Change Password
              </p>
              <div className="grid gap-2 sm:grid-cols-2">
                <input
                  type="password"
                  required
                  value={curPwd}
                  onChange={(e) => setCurPwd(e.target.value)}
                  placeholder="Current password"
                  className="rounded-lg border-2 border-ink/40 bg-[#faf9f4] px-3 py-1.5 text-xs font-semibold focus:border-ink focus:outline-none"
                />
                <input
                  type="password"
                  required
                  minLength={8}
                  value={newPwd}
                  onChange={(e) => setNewPwd(e.target.value)}
                  placeholder="New password (min 8)"
                  className="rounded-lg border-2 border-ink/40 bg-[#faf9f4] px-3 py-1.5 text-xs font-semibold focus:border-ink focus:outline-none"
                />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                {pwdMsg ? (
                  <p
                    className={`text-[11px] font-bold ${
                      pwdMsg.kind === 'ok' ? 'text-mint-deep' : 'text-coral-deep'
                    }`}
                  >
                    {pwdMsg.text}
                  </p>
                ) : (
                  <span />
                )}
                <button
                  type="submit"
                  disabled={pwdBusy}
                  className="ink-btn bg-sky px-3 py-1.5 text-xs font-extrabold text-sky-deep disabled:opacity-60"
                >
                  {pwdBusy ? 'Updating...' : 'Update Password'}
                </button>
              </div>
            </form>
          )}

          <div className="space-y-2.5 border-t-2 border-dashed border-ink/20 pt-4">
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={handleExport}
                className="ink-btn flex items-center justify-center gap-1.5 bg-white py-2 text-xs font-bold"
              >
                <Download className="h-3.5 w-3.5" />
                Export JSON
              </button>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onLogout();
                }}
                className="ink-btn flex items-center justify-center gap-1.5 bg-coral py-2 text-xs font-extrabold text-coral-deep"
              >
                <LogOut className="h-3.5 w-3.5" />
                Sign Out
              </button>
            </div>

            {!confirmClear ? (
              <button
                type="button"
                onClick={() => setConfirmClear(true)}
                className="ink-btn flex w-full items-center justify-center gap-1.5 bg-white py-2 text-xs font-bold text-coral-deep"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Clear My Register
              </button>
            ) : (
              <div className="rounded-lg border-2 border-ink bg-coral-soft p-3 text-xs">
                <p className="font-bold text-coral-deep">
                  Clear all your subjects, timetable, and logs?
                </p>
                <div className="mt-2 flex gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      onStartEmpty();
                      setConfirmClear(false);
                      onClose();
                    }}
                    className="ink-btn bg-coral px-3 py-1 font-extrabold text-coral-deep"
                  >
                    Yes, confirm
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClear(false)}
                    className="ink-btn bg-white px-3 py-1 font-bold"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}

            {onDeleteAccount && (
              !showDeleteBox ? (
                <button
                  type="button"
                  onClick={() => setShowDeleteBox(true)}
                  className="w-full pt-1 text-center text-[11px] font-bold text-coral-deep underline"
                >
                  Delete Account &amp; All Data
                </button>
              ) : (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    setDelErr(null);
                    setDelBusy(true);
                    try {
                      if (user.hasPassword === false) {
                        await onDeleteAccount({ confirmText: delPwd });
                      } else {
                        await onDeleteAccount({ password: delPwd });
                      }
                    } catch (err) {
                      setDelErr(err instanceof Error ? err.message : 'Could not delete account.');
                    } finally {
                      setDelBusy(false);
                    }
                  }}
                  className="space-y-2 rounded-lg border-2 border-coral-deep bg-coral-soft p-3 text-xs"
                >
                  <p className="font-bold text-coral-deep">
                    {user.hasPassword === false
                      ? 'Type DELETE to permanently delete your Google-linked account and all records:'
                      : 'Enter your password to permanently delete your account and all records:'}
                  </p>
                  <input
                    type={user.hasPassword === false ? 'text' : 'password'}
                    required
                    value={delPwd}
                    onChange={(e) => setDelPwd(e.target.value)}
                    placeholder={user.hasPassword === false ? 'Type DELETE' : 'Confirm password'}
                    className="w-full rounded-lg border-2 border-ink bg-white px-2.5 py-1.5 text-xs font-semibold"
                  />
                  {delErr && <p className="font-bold text-coral-deep">{delErr}</p>}
                  <div className="flex gap-2">
                    <button
                      type="submit"
                      disabled={delBusy}
                      className="ink-btn bg-[#cf2f25] px-3 py-1 font-extrabold text-white disabled:opacity-60"
                    >
                      {delBusy ? 'Deleting...' : 'Delete Permanently'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setShowDeleteBox(false);
                        setDelPwd('');
                        setDelErr(null);
                      }}
                      className="ink-btn bg-white px-3 py-1 font-bold"
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              )
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
