'use client';

import { useEffect, useState } from 'react';
import { ChevronDown, Music, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import ChatInterface from '@/components/ChatInterface';
import type { PracticeLogEntry } from '@/lib/notion';
import type { PlanProposal } from '@/lib/planProposal';

// Floating chat: a sticky "Music Coach" button pinned bottom-right
// that expands/collapses the chat as an overlay panel above it. The chat stays mounted while
// collapsed so the conversation survives closing and reopening.
export default function ChatOverlay({
  log,
  plan,
  onApplyProposal,
  title = 'Practice Chat',
  subtitle,
  aboveBar = false,
}: {
  log: PracticeLogEntry[];
  plan: string;
  onApplyProposal?: (proposal: PlanProposal) => void;
  title?: string;
  subtitle?: string;
  /** On phones, sit above the session screen's fixed practice bar instead of on top of it. */
  aboveBar?: boolean;
}) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  // Other parts of the app can open the coach, e.g. from another page
  useEffect(() => {
    const onOpen = () => setOpen(true);
    window.addEventListener('open-coach-chat', onOpen);
    return () => window.removeEventListener('open-coach-chat', onOpen);
  }, []);

  return (
    <>
      <div
        id="practice-chat"
        role="dialog"
        aria-label={title}
        hidden={!open}
        className={cn(
          'fixed inset-x-4 bottom-20 z-40 flex h-[min(36rem,calc(100dvh-7rem))] flex-col overflow-hidden rounded-surface border border-border bg-card text-card-foreground shadow-xl data-[hidden]:hidden lg:left-auto lg:right-4 lg:w-[26rem]',
          aboveBar &&
            'bottom-[calc(var(--practice-bar-h,11rem)+4.5rem)] h-[min(36rem,calc(100dvh-var(--practice-bar-h,11rem)-6rem))] lg:bottom-[calc(var(--practice-bar-h,5rem)+0.75rem)] lg:h-[min(36rem,calc(100dvh-var(--practice-bar-h,5rem)-2rem))]'
        )}
        data-hidden={!open || undefined}
      >
        <div className="flex items-center justify-between border-b border-border px-4 py-3">
          <div className="flex flex-col gap-0.5">
            <span className="text-sm font-semibold tracking-wider uppercase">{title}</span>
            {subtitle && <span className="text-sm text-muted-foreground">{subtitle}</span>}
          </div>
          <Button variant="ghost" size="icon-sm" aria-label="Close chat" onClick={() => setOpen(false)}>
            <X />
          </Button>
        </div>
        <div className="min-h-0 flex-1 p-4">
          <ChatInterface log={log} plan={plan} onApplyProposal={onApplyProposal} />
        </div>
      </div>

      <Button
        onClick={() => setOpen(o => !o)}
        aria-expanded={open}
        aria-controls="practice-chat"
        className={cn('fixed bottom-4 right-4 z-40 h-12 gap-2 rounded-full px-5 shadow-lg', aboveBar && 'bottom-[calc(var(--practice-bar-h,11rem)+0.75rem)] lg:bottom-[calc((var(--practice-bar-h,5rem)-3rem)/2)]')}
      >
        {open ? <ChevronDown className="size-4" aria-hidden /> : <Music className="size-4" aria-hidden />}
        Music Coach
      </Button>
    </>
  );
}
