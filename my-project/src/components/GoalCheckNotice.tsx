'use client';

// The goal check's result on today's plan: goals left out because their tune, skill or practice
// item was deleted or archived. You decide: remove the goal, or put its practice item back.
// Either one rebuilds the plan (through goalAction). Nothing is removed without you.

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { usePracticeData } from '@/components/PracticeData';
import type { StaleGoal } from '@/lib/goalCheck';

export function GoalCheckNotice({ stale }: { stale: StaleGoal[] }) {
  const { goalAction } = usePracticeData();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [hidden, setHidden] = useState<string[]>([]);
  const shown = stale.filter(s => !hidden.includes(s.id));
  if (!shown.length) return null;

  async function act(s: StaleGoal, how: 'remove' | 'restore') {
    setBusy(s.id);
    setError('');
    try {
      if (how === 'remove') await goalAction('DELETE', { id: s.id });
      else await goalAction('PATCH', { id: s.id, action: 'restore' });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="flex flex-col gap-2" aria-label="Goal check">
      {shown.map(s => (
        <div key={s.id} className="flex flex-wrap items-center justify-between gap-2 rounded-inset bg-muted px-3 py-2 text-sm">
          <span>
            {s.message} It&apos;s left out of today&apos;s plan. {s.canRestore ? 'Put the item back, or remove the goal?' : 'Remove the goal?'}
          </span>
          <span className="flex gap-1">
            {s.canRestore && (
              <Button size="xs" disabled={!!busy} onClick={() => act(s, 'restore')} className="pointer-coarse:h-11">
                Put item back
              </Button>
            )}
            <Button size="xs" variant={s.canRestore ? 'ghost' : 'default'} disabled={!!busy} onClick={() => act(s, 'remove')} className="pointer-coarse:h-11">
              Remove goal
            </Button>
            <Button size="xs" variant="ghost" disabled={!!busy} onClick={() => setHidden(h => [...h, s.id])} className="pointer-coarse:h-11">
              Not now
            </Button>
          </span>
        </div>
      ))}
      {error && <p className="text-xs text-destructive">{error}</p>}
    </div>
  );
}
