import React from 'react';
import {
  CalendarDays,
  CheckSquare,
  Calculator,
  Bus,
  Settings,
  Share2,
  LogOut,
} from 'lucide-react';
import { TabId } from '../types';
import { BrandLogo } from './BrandLogo';

interface HeaderProps {
  activeTab: TabId;
  onSelectTab: (tab: TabId) => void;
  onOpenSettings: () => void;
  onOpenShare: () => void;
  onLogout?: () => void;
  dangerCount: number;
}

const NAV_ITEMS: { id: TabId; label: string; shortLabel: string; icon: React.ElementType }[] = [
  { id: 'today', label: 'Today', shortLabel: 'Today', icon: CheckSquare },
  { id: 'subjects', label: 'Subjects', shortLabel: 'Subjects', icon: Calculator },
  { id: 'timetable', label: 'Timetable', shortLabel: 'Timetable', icon: CalendarDays },
  { id: 'trip', label: 'Trip Simulator', shortLabel: 'Trip Sim', icon: Bus },
];

export const Header: React.FC<HeaderProps> = ({
  activeTab,
  onSelectTab,
  onOpenSettings,
  onOpenShare,
  onLogout,
  dangerCount,
}) => {
  return (
    <>
      {/* Top sticky header — spacious across 320px phones, tablets, and desktop */}
      <header className="sticky top-0 z-30 border-b-2 border-ink bg-[#f3f2ea]/95 backdrop-blur-sm">
        <div className="mx-auto flex h-[56px] max-w-5xl items-center justify-between gap-2 px-3 sm:h-[62px] sm:gap-3 sm:px-6">
          <button
            type="button"
            onClick={() => onSelectTab('today')}
            className="min-w-0 shrink-0 text-left focus:outline-none"
          >
            <BrandLogo />
          </button>

          {/* Desktop tab navigation (shown at lg+ so tablets never crowd) */}
          <nav
            aria-label="Primary Navigation"
            className="hidden shrink-0 items-center gap-1 rounded-xl border-2 border-ink bg-note p-1 shadow-ink-sm lg:flex"
          >
            {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
              const active = activeTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => onSelectTab(id)}
                  className={`relative flex items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 text-sm font-bold transition-colors ${
                    active
                      ? 'border-2 border-ink bg-highlight text-ink shadow-[1.5px_1.5px_0_#1d1f21]'
                      : 'border-2 border-transparent text-muted hover:bg-black/5 hover:text-ink'
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span>{label}</span>
                  {id === 'subjects' && dangerCount > 0 && (
                    <span className="ml-0.5 inline-flex h-4 min-w-[16px] items-center justify-center rounded-full border border-ink bg-coral px-1 text-[10px] font-extrabold text-coral-deep">
                      {dangerCount}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          {/* Right action buttons (uniform compact touch targets on phones) */}
          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={onOpenShare}
              className="ink-btn flex h-8 w-8 items-center justify-center gap-1.5 bg-note text-xs font-bold text-ink hover:bg-highlight sm:h-9 sm:w-auto sm:px-3 sm:text-sm"
              title="Share attendance summary"
              aria-label="Share attendance summary"
            >
              <Share2 className="h-4 w-4 shrink-0" />
              <span className="hidden sm:inline">Share</span>
            </button>
            <button
              type="button"
              onClick={onOpenSettings}
              className="ink-btn flex h-8 w-8 items-center justify-center bg-note text-ink hover:bg-highlight sm:h-9 sm:w-9"
              title="Settings"
              aria-label="Open settings"
            >
              <Settings className="h-4 w-4 shrink-0" />
            </button>
            {onLogout && (
              <button
                type="button"
                onClick={onLogout}
                className="ink-btn flex h-8 w-8 items-center justify-center bg-note text-ink hover:bg-coral-soft sm:h-9 sm:w-9"
                title="Sign out"
                aria-label="Sign out"
              >
                <LogOut className="h-4 w-4 shrink-0" />
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Mobile & tablet bottom tab bar (native app style, clean icon pill indicator) */}
      <nav
        aria-label="Mobile Navigation"
        className="fixed bottom-0 left-0 right-0 z-30 border-t-2 border-ink bg-note pb-[env(safe-area-inset-bottom)] shadow-[0_-4px_16px_rgba(29,31,33,0.08)] lg:hidden"
      >
        <div className="mx-auto grid h-[62px] max-w-lg grid-cols-4 items-stretch px-1.5 sm:px-3">
          {NAV_ITEMS.map(({ id, shortLabel, icon: Icon }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => onSelectTab(id)}
                className={`group flex min-w-0 flex-col items-center justify-center gap-0.5 px-1 py-1.5 transition-colors focus:outline-none ${
                  active ? 'text-ink' : 'text-muted hover:text-ink'
                }`}
                aria-current={active ? 'page' : undefined}
              >
                <span
                  className={`relative flex h-7 w-12 items-center justify-center rounded-full border-2 transition-all sm:w-14 ${
                    active
                      ? 'border-ink bg-highlight shadow-[1.5px_1.5px_0_#1d1f21]'
                      : 'border-transparent bg-transparent group-hover:bg-black/5'
                  }`}
                >
                  <Icon className="h-[18px] w-[18px] shrink-0" strokeWidth={active ? 2.4 : 2} />
                  {id === 'subjects' && dangerCount > 0 && (
                    <span className="absolute -right-1 -top-1.5 inline-flex h-4 min-w-[16px] items-center justify-center rounded-full border border-ink bg-coral px-1 text-[9px] font-extrabold leading-none text-coral-deep">
                      {dangerCount}
                    </span>
                  )}
                </span>
                <span
                  className={`max-w-full truncate whitespace-nowrap text-[10px] leading-tight sm:text-[11px] ${
                    active ? 'font-extrabold text-ink' : 'font-semibold text-muted'
                  }`}
                >
                  {shortLabel}
                </span>
              </button>
            );
          })}
        </div>
      </nav>
    </>
  );
};
