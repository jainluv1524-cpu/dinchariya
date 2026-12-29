import React, { useEffect } from 'react';
import { Monitor, MoreVertical, PlusSquare, Share, Smartphone, X } from 'lucide-react';

interface InstallAppModalProps {
  open: boolean;
  isIos: boolean;
  canNativeInstall: boolean;
  onNativeInstall: () => void;
  onClose: () => void;
}

export const InstallAppModal: React.FC<InstallAppModalProps> = ({
  open,
  isIos,
  canNativeInstall,
  onNativeInstall,
  onClose,
}) => {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        className="animate-pop ink-card w-full max-w-md p-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg border-2 border-ink bg-highlight">
              <Smartphone className="h-4 w-4 text-ink" />
            </div>
            <h3 className="font-hand text-2xl font-bold text-ink">
              Add to Home Screen
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border-2 border-ink p-1 hover:bg-coral"
            aria-label="Close install guide"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="mt-2 text-xs leading-relaxed text-muted">
          Launch <strong>DinChariya</strong> straight from your home screen like a native app —
          no app store download required.
        </p>

        {canNativeInstall && (
          <button
            type="button"
            onClick={() => {
              onNativeInstall();
              onClose();
            }}
            className="ink-btn mt-4 flex w-full items-center justify-center gap-2 bg-mint py-2.5 text-sm font-extrabold text-mint-deep"
          >
            <PlusSquare className="h-4 w-4" />
            Install DinChariya Now
          </button>
        )}

        <div className="mt-4 space-y-2.5">
          <div
            className={`rounded-xl border-2 p-3 text-xs ${
              isIos ? 'border-ink bg-highlight/30' : 'border-ink/20 bg-[#faf9f4]'
            }`}
          >
            <p className="flex items-center gap-1.5 font-extrabold text-ink">
              <Share className="h-3.5 w-3.5" />
              iPhone / iPad (Safari)
            </p>
            <ol className="mt-1.5 list-decimal space-y-1 pl-4 font-semibold text-muted">
              <li>
                Tap the <strong>Share</strong> icon in Safari&apos;s toolbar.
              </li>
              <li>
                Scroll down and tap <strong>Add to Home Screen</strong>.
              </li>
              <li>
                Tap <strong>Add</strong> in the top-right corner.
              </li>
            </ol>
          </div>

          <div
            className={`rounded-xl border-2 p-3 text-xs ${
              !isIos ? 'border-ink bg-mint-soft/70' : 'border-ink/20 bg-[#faf9f4]'
            }`}
          >
            <p className="flex items-center gap-1.5 font-extrabold text-ink">
              <MoreVertical className="h-3.5 w-3.5" />
              Android (Chrome / Edge)
            </p>
            <ol className="mt-1.5 list-decimal space-y-1 pl-4 font-semibold text-muted">
              <li>
                Tap the <strong>⋮ Menu</strong> button at the top-right.
              </li>
              <li>
                Tap <strong>Add to Home screen</strong> or <strong>Install app</strong>.
              </li>
              <li>
                Tap <strong>Add / Install</strong> to create the shortcut.
              </li>
            </ol>
          </div>

          <div className="rounded-xl border-2 border-ink/20 bg-[#faf9f4] p-3 text-xs">
            <p className="flex items-center gap-1.5 font-extrabold text-ink">
              <Monitor className="h-3.5 w-3.5" />
              Desktop (Chrome / Edge)
            </p>
            <p className="mt-1 font-semibold text-muted">
              Click the <strong>Install</strong> icon on the right side of the address bar.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onClose}
          className="ink-btn mt-4 w-full bg-white py-2 text-xs font-extrabold text-ink"
        >
          Got It
        </button>
      </div>
    </div>
  );
};
