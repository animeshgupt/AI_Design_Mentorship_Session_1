'use client';

// Right after you log a session: Today says it was saved. It floats, so nothing moves when it goes.

import { useEffect } from 'react';
import { CircleCheck, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { LoggedSession } from '@/components/SessionFeedback';
import { shownTitle } from '@/lib/notation';

export default function LoggedMessage({ logged, onClose }: { logged: LoggedSession | null; onClose: () => void }) {
  useEffect(() => {
    if (!logged) return;
    // Long enough to read (longer with a pattern step-up)
    const timer = setTimeout(onClose, logged.advanced.length ? 12000 : 7000);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one timer per message, not per render
  }, [logged]);

  return (
    // Always there, so a screen reader announces the message when it arrives
    <div role="status" className="pointer-events-none fixed inset-x-4 top-18 z-40 flex justify-center">
      {logged && (
        <div className="pointer-events-auto flex max-w-lg items-start gap-3 rounded-surface border border-border bg-popover py-2 pr-2 pl-4 shadow-lg animate-in fade-in slide-in-from-top-2">
          <CircleCheck className="mt-2 size-5 shrink-0 text-success" aria-hidden />
          <div className="py-1">
            <p className="whitespace-nowrap">
              <span className="font-medium">Session logged</span>{' '}
              <span className="text-sm text-muted-foreground">
                {logged.items} item{logged.items === 1 ? '' : 's'}, {logged.minutes} min
              </span>
            </p>
            {logged.advanced.map(a => (
              <p key={a.topic} className="mt-1 text-sm text-muted-foreground">
                Next time: {shownTitle(a.topic)} moves to {a.to}
              </p>
            ))}
          </div>
          <Button variant="ghost" size="icon-sm" aria-label="Close" onClick={onClose}>
            <X aria-hidden />
          </Button>
        </div>
      )}
    </div>
  );
}
