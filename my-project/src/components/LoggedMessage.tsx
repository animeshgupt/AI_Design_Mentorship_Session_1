'use client';

// Right after you log a session: Today says it was saved. It floats, so nothing moves when it goes.

import { useEffect } from 'react';
import { CircleCheck, X } from 'lucide-react';
import { Button } from '@/components/ui/button';

export default function LoggedMessage({ logged, onClose }: { logged: boolean; onClose: () => void }) {
  useEffect(() => {
    if (!logged) return;
    const timer = setTimeout(onClose, 7000);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one timer per message, not per render
  }, [logged]);

  return (
    // Always there, so a screen reader announces the message when it arrives
    <div role="status" className="pointer-events-none fixed inset-x-4 top-18 z-40 flex justify-center">
      {logged && (
        <div className="pointer-events-auto flex items-center gap-3 rounded-surface border border-border bg-popover py-2 pr-2 pl-4 shadow-lg animate-in fade-in slide-in-from-top-2">
          <CircleCheck className="size-5 shrink-0 text-success" aria-hidden />
          <p className="font-medium">Session logged</p>
          <Button variant="ghost" size="icon-sm" aria-label="Close" onClick={onClose}>
            <X aria-hidden />
          </Button>
        </div>
      )}
    </div>
  );
}
