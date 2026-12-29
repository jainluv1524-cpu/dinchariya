import React, { useEffect, useRef, useState } from 'react';
import { Lock, LogIn, ShieldCheck, UserPlus, AlertCircle } from 'lucide-react';
import { api, ApiError } from '../api/client';
import { AuthUser } from '../types';
import { BrandLogo } from './BrandLogo';

declare global {
  interface Window {
    google?: {
      accounts: {
        id: {
          initialize: (opts: {
            client_id: string;
            callback: (res: { credential?: string }) => void;
          }) => void;
          renderButton: (el: HTMLElement, opts: Record<string, unknown>) => void;
        };
      };
    };
  }
}

interface AuthGateProps {
  onAuthenticated: (user: AuthUser) => void;
}

export const AuthGate: React.FC<AuthGateProps> = ({ onAuthenticated }) => {
  const [mode, setMode] = useState<'login' | 'register' | 'forgot' | 'reset'>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('resetToken') ? 'reset' : 'login';
  });
  const [resetToken] = useState(() =>
    new URLSearchParams(window.location.search).get('resetToken') || ''
  );
  const [googleClientId, setGoogleClientId] = useState('');
  const [googleReady, setGoogleReady] = useState(false);
  const googleBtnRef = useRef<HTMLDivElement>(null);
  const onAuthRef = useRef(onAuthenticated);
  onAuthRef.current = onAuthenticated;

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [rollNumber, setRollNumber] = useState('');
  const [className, setClassName] = useState('');
  const [branch, setBranch] = useState('');
  const [semester, setSemester] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  useEffect(() => {
    api
      .authConfig()
      .then((res) => setGoogleClientId(res.googleClientId || ''))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!googleClientId || !googleBtnRef.current) return;

    let attempts = 0;
    const timer = window.setInterval(() => {
      attempts += 1;
      if (window.google?.accounts?.id && googleBtnRef.current) {
        window.clearInterval(timer);
        window.google.accounts.id.initialize({
          client_id: googleClientId,
          callback: async (response) => {
            if (!response.credential) {
              setError('Google sign-in did not return a credential.');
              return;
            }
            setError(null);
            setSubmitting(true);
            try {
              const res = await api.loginWithGoogle(response.credential);
              onAuthRef.current(res.user);
            } catch (err) {
              setError(
                err instanceof ApiError ? err.message : 'Google sign-in failed.'
              );
            } finally {
              setSubmitting(false);
            }
          },
        });
        googleBtnRef.current.innerHTML = '';
        window.google.accounts.id.renderButton(googleBtnRef.current, {
          theme: 'outline',
          size: 'large',
          width: Math.min(340, Math.max(240, googleBtnRef.current.parentElement?.clientWidth || 320)),
          text: mode === 'register' ? 'signup_with' : 'signin_with',
          shape: 'rectangular',
        });
        setGoogleReady(true);
      } else if (attempts > 30) {
        window.clearInterval(timer);
      }
    }, 200);

    return () => window.clearInterval(timer);
  }, [googleClientId, mode]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfoMsg(null);
    setSubmitting(true);
    try {
      if (mode === 'login') {
        const res = await api.login(email, password);
        onAuthenticated(res.user);
      } else if (mode === 'register') {
        const res = await api.register({
          fullName,
          email,
          password,
          rollNumber,
          className,
          branch,
          semester: Number(semester) || 1,
        });
        onAuthenticated(res.user);
      } else if (mode === 'forgot') {
        const res = await api.forgotPassword(email);
        setInfoMsg(res.message);
      } else if (mode === 'reset') {
        await api.resetPassword(resetToken, password);
        window.history.replaceState({}, '', '/');
        setMode('login');
        setPassword('');
        setInfoMsg('Password updated. You can now sign in.');
      }
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError('Could not connect to authentication server.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="register-margin flex min-h-screen flex-col items-center px-4 py-8 sm:justify-center sm:py-12">
      <div className="w-full max-w-md">
        <div className="mb-6 flex justify-center">
          <BrandLogo />
        </div>

        <div className="ink-card tape-strip p-6 sm:p-7">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h1 className="font-hand text-3xl font-bold leading-tight text-ink">
                {mode === 'login' ? 'Sign In to Register' : 'Student Sign Up'}
              </h1>
              <p className="text-xs font-semibold text-muted">
                {mode === 'login'
                  ? 'Your private personal attendance register'
                  : 'Create your own account & add your classes'}
              </p>
            </div>
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border-2 border-ink bg-highlight shadow-ink-sm">
              <Lock className="h-5 w-5 text-ink" />
            </div>
          </div>

          <div className="mt-4 grid grid-cols-2 gap-1.5 rounded-xl border-2 border-ink bg-[#f3f2ea] p-1">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setError(null);
              }}
              className={`rounded-lg py-1.5 text-xs font-extrabold transition-all ${
                mode === 'login'
                  ? 'border-2 border-ink bg-highlight text-ink shadow-ink-sm'
                  : 'border-2 border-transparent text-muted'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('register');
                setError(null);
              }}
              className={`rounded-lg py-1.5 text-xs font-extrabold transition-all ${
                mode === 'register'
                  ? 'border-2 border-ink bg-highlight text-ink shadow-ink-sm'
                  : 'border-2 border-transparent text-muted'
              }`}
            >
              Create Account
            </button>
          </div>

          {error && (
            <div className="mt-4 flex items-start gap-2 rounded-lg border-2 border-ink bg-coral-soft px-3 py-2 text-xs font-bold text-coral-deep">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {infoMsg && (
            <div className="mt-4 rounded-lg border-2 border-ink bg-mint-soft px-3 py-2 text-xs font-bold text-mint-deep">
              {infoMsg}
            </div>
          )}

          <form onSubmit={handleSubmit} className="mt-4 space-y-3.5">
            {mode === 'register' && (
              <>
                <div>
                  <label className="text-xs font-bold uppercase tracking-wider text-muted">
                    Full Name
                  </label>
                  <input
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Your full name"
                    className="mt-1 w-full rounded-lg border-2 border-ink bg-white px-3 py-2 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-highlight"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs font-bold uppercase tracking-wider text-muted">
                      Roll Number
                    </label>
                    <input
                      type="text"
                      required
                      value={rollNumber}
                      onChange={(e) => setRollNumber(e.target.value)}
                      placeholder="Roll number"
                      className="mt-1 w-full rounded-lg border-2 border-ink bg-white px-3 py-2 text-sm font-bold uppercase focus:outline-none focus:ring-2 focus:ring-highlight"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-bold uppercase tracking-wider text-muted">
                      Class / Section
                    </label>
                    <input
                      type="text"
                      required
                      value={className}
                      onChange={(e) => setClassName(e.target.value)}
                      placeholder="Section / class"
                      className="mt-1 w-full rounded-lg border-2 border-ink bg-white px-3 py-2 text-sm font-bold focus:outline-none focus:ring-2 focus:ring-highlight"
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
                      value={branch}
                      onChange={(e) => setBranch(e.target.value)}
                      placeholder="Branch"
                      className="mt-1 w-full rounded-lg border-2 border-ink bg-white px-3 py-2 text-sm font-bold uppercase focus:outline-none focus:ring-2 focus:ring-highlight"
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
                      value={semester}
                      onChange={(e) => setSemester(e.target.value)}
                      placeholder="e.g. 3"
                      className="mt-1 w-full rounded-lg border-2 border-ink bg-white px-3 py-2 text-sm font-bold focus:outline-none focus:ring-2 focus:ring-highlight"
                    />
                  </div>
                </div>
              </>
            )}

            {mode !== 'reset' && (
              <div>
                <label className="text-xs font-bold uppercase tracking-wider text-muted">
                  Email
                </label>
                <input
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@college.edu"
                  className="mt-1 w-full rounded-lg border-2 border-ink bg-white px-3 py-2 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-highlight"
                />
              </div>
            )}

            {mode !== 'forgot' && (
              <div>
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold uppercase tracking-wider text-muted">
                    {mode === 'reset' ? 'New Password' : 'Password'}
                  </label>
                  {mode === 'login' && (
                    <button
                      type="button"
                      onClick={() => {
                        setMode('forgot');
                        setError(null);
                        setInfoMsg(null);
                      }}
                      className="text-[11px] font-bold text-sky-deep hover:underline"
                    >
                      Forgot password?
                    </button>
                  )}
                </div>
                <input
                  type="password"
                  required
                  minLength={mode === 'register' || mode === 'reset' ? 8 : 1}
                  autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={mode === 'register' || mode === 'reset' ? 'Min 8 characters' : '••••••••'}
                  className="mt-1 w-full rounded-lg border-2 border-ink bg-white px-3 py-2 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-highlight"
                />
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="ink-btn mt-2 flex w-full items-center justify-center gap-2 bg-mint py-2.5 font-hand text-xl font-bold text-mint-deep disabled:opacity-60"
            >
              {mode === 'login' ? (
                <>
                  <LogIn className="h-4 w-4" />
                  <span>{submitting ? 'Signing in...' : 'Sign In'}</span>
                </>
              ) : mode === 'register' ? (
                <>
                  <UserPlus className="h-4 w-4" />
                  <span>{submitting ? 'Creating account...' : 'Create My Register'}</span>
                </>
              ) : mode === 'forgot' ? (
                <span>{submitting ? 'Sending...' : 'Send Reset Link'}</span>
              ) : (
                <span>{submitting ? 'Updating...' : 'Set New Password'}</span>
              )}
            </button>

            {(mode === 'forgot' || mode === 'reset') && (
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setError(null);
                  setInfoMsg(null);
                  if (window.location.search) window.history.replaceState({}, '', '/');
                }}
                className="w-full text-center text-xs font-bold text-muted underline hover:text-ink"
              >
                Back to Sign In
              </button>
            )}
          </form>

          {googleClientId && (mode === 'login' || mode === 'register') && (
            <div className="mt-4">
              <div className="flex items-center gap-3 text-[11px] font-bold uppercase tracking-wider text-muted">
                <div className="h-px flex-1 bg-ink/20" />
                <span>or</span>
                <div className="h-px flex-1 bg-ink/20" />
              </div>
              <div className="mt-3 flex min-h-[44px] items-center justify-center">
                <div ref={googleBtnRef} />
                {!googleReady && (
                  <span className="text-xs font-semibold text-muted">
                    Loading Google Sign-In...
                  </span>
                )}
              </div>
            </div>
          )}

          <div className="mt-4 flex items-center gap-2 rounded-lg border border-dashed border-ink/25 bg-[#f9f7eb] px-3 py-2 text-[11px] font-semibold text-muted">
            <ShieldCheck className="h-4 w-4 shrink-0 text-mint-deep" />
            <span>
              Your classes, timetable &amp; attendance stay strictly private to your account.
            </span>
          </div>
        </div>

        <p className="mt-5 text-center text-[11px] font-semibold text-muted">
          © {new Date().getFullYear()} DinChariya · All rights reserved · Built by Luv Jain
        </p>
      </div>
    </div>
  );
};
