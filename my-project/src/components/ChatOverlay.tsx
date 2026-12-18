'use client';

import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { GraduationCap, MessageCircle, Music, PanelRightClose } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { WeeklyReview, useAdaptiveCoach } from '@/components/CoachNotes';
import { openDailyQuiz } from '@/components/DailyQuiz';
import { cn } from '@/lib/utils';
import ChatInterface from '@/components/ChatInterface';
import type { PracticeLogEntry } from '@/lib/notion';
import type { PlanProposal } from '@/lib/planProposal';

// The Music Coach: a panel docked on the right. On wide screens (1024px+) the page makes room
// for it (main pads by --coach-w); below that it slides in over the page as a sheet. It stays
// mounted while closed so the conversation survives closing and reopening.
//
// Open/closed is shared between the panel and the Coach button in the top bar. On the main
// screens it's remembered on this device; in a session it starts closed so the music stays
// in view, and isn't remembered.

const PANEL_W = '23.75rem'; // ~380px
const MAIN_KEY = 'coach-open';
const CHANGE = 'coach-open-change';
let sessionOpen = false; // in a session: not remembered

function readOpen(session: boolean): boolean {
  if (session) return sessionOpen;
  try {
    return localStorage.getItem(MAIN_KEY) === '1';
  } catch {
    return false;
  }
}

function subscribe(cb: () => void) {
  window.addEventListener(CHANGE, cb);
  window.addEventListener('storage', cb);
  return () => {
    window.removeEventListener(CHANGE, cb);
    window.removeEventListener('storage', cb);
  };
}

/** Whether the coach panel is open, and a setter, shared by every caller on the page. */
export function useCoachOpen(session = false): [boolean, (open: boolean | ((was: boolean) => boolean)) => void] {
  const open = useSyncExternalStore(
    subscribe,
    () => readOpen(session),
    () => false
  );
  const setOpen = useCallback(
    (v: boolean | ((was: boolean) => boolean)) => {
      const next = typeof v === 'function' ? v(readOpen(session)) : v;
      if (session) sessionOpen = next;
      else localStorage.setItem(MAIN_KEY, next ? '1' : '0');
      window.dispatchEvent(new Event(CHANGE));
    },
    [session]
  );
  return [open, setOpen];
}

/** The Coach button for the top bar. */
export function CoachToggle({ session = false, className }: { session?: boolean; className?: string }) {
  const [open, setOpen] = useCoachOpen(session);
  return (
    <Button
      variant={open ? 'secondary' : 'ghost'}
      onClick={() => setOpen(o => !o)}
      aria-expanded={open}
      aria-controls="practice-chat"
      // The word is hidden on a phone, so the label keeps a name for screen readers
      aria-label="Coach"
      className={cn('gap-2 pointer-coarse:h-11', !open && 'text-muted-foreground', className)}
    >
      <MessageCircle className="size-4" aria-hidden />
      <span className="hidden sm:inline">Coach</span>
    </Button>
  );
}

export default function ChatOverlay({
  log,
  plan,
  onApplyProposal,
  title = 'Music Coach',
  subtitle,
  aboveBar = false,
}: {
  log: PracticeLogEntry[];
  plan: string;
  onApplyProposal?: (proposal: PlanProposal) => void;
  title?: string;
  subtitle?: string;
  /** In a session: starts closed, and its launcher sits above the fixed practice bar. */
  aboveBar?: boolean;
}) {
  // A session always starts with the coach closed
  useState(() => {
    if (aboveBar) sessionOpen = false;
    return null;
  });
  const [open, setOpen] = useCoachOpen(aboveBar);
  const adaptive = useAdaptiveCoach();

  // Make room for the panel on wide screens (main and fixed bars read --coach-w)
  useEffect(() => {
    const root = document.documentElement;
    root.style.setProperty('--coach-w', open ? PANEL_W : '0px');
    return () => {
      root.style.setProperty('--coach-w', '0px');
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, setOpen]);

  // Other parts of the app can open the coach, e.g. from another page
  useEffect(() => {
    const onOpen = () => setOpen(true);
    window.addEventListener('open-coach-chat', onOpen);
    return () => window.removeEventListener('open-coach-chat', onOpen);
  }, [setOpen]);

  return (
    <>
      {/* Below 1024px the panel is a sheet: dim the page behind it, tap to close */}
      <div
        aria-hidden
        onClick={() => setOpen(false)}
        className={cn(
          'fixed inset-0 z-40 bg-background/60 backdrop-blur-sm transition-opacity duration-200 lg:hidden',
          open ? 'opacity-100' : 'pointer-events-none opacity-0'
        )}
      />
      <aside
        id="practice-chat"
        aria-label={title}
        inert={!open}
        className={cn(
          'fixed inset-y-0 right-0 z-50 flex w-full max-w-95 flex-col border-l border-border bg-material text-card-foreground shadow-xl backdrop-blur-2xl backdrop-saturate-150',
          'transition-transform duration-200 ease-out motion-reduce:transition-none lg:z-30 lg:shadow-none',
          open ? 'translate-x-0' : 'translate-x-full'
        )}
      >
        <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-2">
          <div className="flex min-w-0 flex-col">
            <span className="flex items-center gap-2 text-sm font-semibold">
              <Music className="size-4 text-primary" aria-hidden />
              {title}
            </span>
            {subtitle && <small className="truncate text-muted-foreground">{subtitle}</small>}
          </div>
          <Button variant="ghost" size="icon-sm" aria-label="Close the coach" onClick={() => setOpen(false)}>
            <PanelRightClose />
          </Button>
        </div>
        {/* Weekly review: on the main screen only, and only with the adaptive coach on */}
        {!aboveBar && (
          <div className="flex flex-col gap-2 border-b border-border px-4 py-3">
            {adaptive && <WeeklyReview />}
            <Button variant="outline" size="sm" className="w-fit gap-1.5" onClick={() => openDailyQuiz()}>
              <GraduationCap aria-hidden />
              Quiz
            </Button>
          </div>
        )}
        <div className="min-h-0 flex-1 p-4">
          <ChatInterface log={log} plan={plan} onApplyProposal={onApplyProposal} />
        </div>
      </aside>

      {/* In a session there's no top bar: a small launcher above the practice bar opens it */}
      {aboveBar && !open && (
        <Button
          onClick={() => setOpen(true)}
          aria-expanded={false}
          aria-controls="practice-chat"
          className="fixed right-4 bottom-[calc(var(--practice-bar-h,11rem)+0.75rem)] z-40 h-11 gap-2 rounded-full px-4 shadow-lg lg:bottom-[calc(var(--practice-bar-h,5rem)+0.75rem)]"
        >
          <MessageCircle className="size-4" aria-hidden />
          Coach
        </Button>
      )}
    </>
  );
}
