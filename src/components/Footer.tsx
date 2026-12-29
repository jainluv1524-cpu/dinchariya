import React from 'react';
import { TabId } from '../types';
import { BrandLogo } from './BrandLogo';

interface FooterProps {
  onSelectTab: (tab: TabId) => void;
  onOpenSettings: () => void;
  onOpenShare: () => void;
  onInstallApp?: () => void;
  isAppInstalled?: boolean;
  onLogout: () => void;
  studentName?: string;
}

const NAV_LINKS: { id: TabId; label: string }[] = [
  { id: 'today', label: 'Today' },
  { id: 'subjects', label: 'Subjects' },
  { id: 'timetable', label: 'Timetable' },
  { id: 'trip', label: 'Trip Simulator' },
];

export const Footer: React.FC<FooterProps> = ({
  onSelectTab,
  onOpenSettings,
  onOpenShare,
  onInstallApp,
  isAppInstalled = false,
  onLogout,
  studentName,
}) => {
  const year = new Date().getFullYear();

  const handleNav = (id: TabId) => {
    onSelectTab(id);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <footer className="mt-12 border-t-2 border-ink bg-note">
      <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6 sm:py-10">
        <div className="grid gap-8 sm:grid-cols-2 lg:grid-cols-12">
          {/* Brand column */}
          <div className="lg:col-span-5">
            <BrandLogo />
            <p className="mt-3 max-w-xs text-xs leading-relaxed text-muted">
              Personal attendance register, day-wise timetable manager, and threshold
              calculator built for students. Each account is strictly private and
              isolated.
            </p>
          </div>

          {/* Navigation column */}
          <div className="lg:col-span-3">
            <h4 className="text-[11px] font-extrabold uppercase tracking-wider text-ink">
              Navigation
            </h4>
            <ul className="mt-3 space-y-2 text-xs font-semibold text-muted">
              {NAV_LINKS.map((link) => (
                <li key={link.id}>
                  <button
                    type="button"
                    onClick={() => handleNav(link.id)}
                    className="transition-colors hover:text-ink hover:underline"
                  >
                    {link.label}
                  </button>
                </li>
              ))}
            </ul>
          </div>

          {/* Account & Resources column */}
          <div className="lg:col-span-4">
            <h4 className="text-[11px] font-extrabold uppercase tracking-wider text-ink">
              Account
            </h4>
            <ul className="mt-3 space-y-2 text-xs font-semibold text-muted">
              <li>
                <button
                  type="button"
                  onClick={onOpenSettings}
                  className="transition-colors hover:text-ink hover:underline"
                >
                  Profile &amp; Settings
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={onOpenShare}
                  className="transition-colors hover:text-ink hover:underline"
                >
                  Share Attendance Summary
                </button>
              </li>
              {onInstallApp && !isAppInstalled && (
                <li>
                  <button
                    type="button"
                    onClick={onInstallApp}
                    className="transition-colors hover:text-ink hover:underline"
                  >
                    Add to Home Screen
                  </button>
                </li>
              )}
              <li>
                <button
                  type="button"
                  onClick={onLogout}
                  className="text-coral-deep transition-colors hover:underline"
                >
                  Sign Out{studentName ? ` (${studentName})` : ''}
                </button>
              </li>
            </ul>
          </div>
        </div>

        {/* Bottom legal & copyright row */}
        <div className="mt-8 flex flex-col gap-2 border-t-2 border-dashed border-ink/15 pt-5 text-[11px] font-semibold text-muted sm:flex-row sm:items-center sm:justify-between">
          <p>© {year} DinChariya. All rights reserved.</p>
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <a href="/privacy.html" className="hover:text-ink hover:underline">
              Privacy Policy
            </a>
            <span aria-hidden="true">·</span>
            <a href="/terms.html" className="hover:text-ink hover:underline">
              Terms of Service
            </a>
            <span aria-hidden="true">·</span>
            <span>Built by Luv Jain</span>
          </p>
        </div>
      </div>
    </footer>
  );
};
