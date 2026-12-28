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
      {/* Top sticky header */}
      <header className="sticky top-0 z-30 border-b-2 border-ink bg-[#f3f2ea]/95 backdrop-blur-sm">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-2 px-3.5 py-2.5 sm:gap-3 sm:px-6">
          <button
            type="button"
            onClick={() => onSelectTab('today')}
            className="min-w-0 text-left focus:outline-none"
          >
            <BrandLogo />
          </button>

          {/* Desktop tab navigation */}
          <nav
            aria-label="Primary Navigation"
            className="hidden items-center gap-1.5 rounded-xl border-2 border-ink bg-note p-1 shadow-ink-sm md:flex"
          >
            {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
              const active = activeTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => onSelectTab(id)}
                  className={`relative flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-bold transition-all ${
                    active
                      ? 'bg-highlight text-ink border-2 border-ink shadow-[1.5px_1.5px_0_#1d1f21]'
                      : 'border-2 border-transparent text-muted hover:bg-black/5 hover:text-ink'
                  }`}
                >
                  <Icon className="h-4 w-4" />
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

          {/* Right action buttons */}
          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={onOpenShare}
              className="ink-btn flex h-9 items-center gap-1.5 bg-note px-2.5 text-xs font-bold text-ink hover:bg-highlight sm:px-3 sm:text-sm"
              title="Share attendance card"
            >
              <Share2 className="h-4 w-4" />
              <span className="hidden sm:inline">Share</span>
            </button>
            <button
              type="button"
              onClick={onOpenSettings}
              className="ink-btn flex h-9 w-9 items-center justify-center bg-note text-ink hover:bg-highlight"
              title="Settings"
              aria-label="Open settings"
            >
              <Settings className="h-4 w-4" />
            </button>
            {onLogout && (
              <button
                type="button"
                onClick={onLogout}
                className="ink-btn flex h-9 w-9 items-center justify-center bg-note text-ink hover:bg-coral-soft"
                title="Logout"
                aria-label="Logout"
              >
                <LogOut className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Mobile bottom tab bar */}
      <nav
        aria-label="Mobile Navigation"
        className="fixed bottom-0 left-0 right-0 z-30 border-t-2 border-ink bg-note px-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-1.5 shadow-[0_-4px_12px_rgba(29,31,33,0.08)] md:hidden"
      >
        <div className="mx-auto grid max-w-md grid-cols-4 gap-1">
          {NAV_ITEMS.map(({ id, shortLabel, icon: Icon }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => onSelectTab(id)}
                className={`relative flex min-h-[48px] flex-col items-center justify-center gap-1 rounded-xl border-2 px-1 py-1.5 text-[11px] font-bold transition-colors ${
                  active
                    ? 'border-ink bg-highlight text-ink shadow-ink-sm'
                    : 'border-transparent text-muted'
                }`}
              >
                <div className="relative">
                  <Icon className="h-4 w-4" />
                  {id === 'subjects' && dangerCount > 0 && (
                    <span className="absolute -right-2.5 -top-1.5 inline-flex h-4 min-w-[16px] items-center justify-center rounded-full border border-ink bg-coral px-1 text-[9px] font-extrabold text-coral-deep">
                      {dangerCount}
                    </span>
                  )}
                </div>
                <span className="leading-none">{shortLabel}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </>
  );
};
