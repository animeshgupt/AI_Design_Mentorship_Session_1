'use client';

import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import type { PracticeLogEntry } from '@/lib/notion';
import { localDateKey } from '@/lib/dates';

type ItemState = {
  practiced: boolean;
  minutesPracticed: number;
  selfRating: number;
};

export default function SessionFeedback({
  log,
  actualMinutes,
  changedTempos,
  itemMeta,
  onLogged,
}: {
  log: PracticeLogEntry[];
  actualMinutes?: Record<string, number>;
  changedTempos?: Record<string, number>;
  // Today's key and pattern per item (from the brief), saved with the session
  itemMeta?: Record<string, { key?: string; pattern?: string }>;
  onLogged?: () => void;
}) {
  // When we know which items were actually practiced (post-session review),
  // only show those — otherwise fall back to the full inventory with checkboxes.
  const visibleLog = actualMinutes ? log.filter(e => e.id in actualMinutes) : log;
  const showCheckbox = !actualMinutes;

  const [items, setItems] = useState<Record<string, ItemState>>(
    Object.fromEntries(
      visibleLog.map(e => {
        const actual = actualMinutes?.[e.id];
        return [
          e.id,
          { practiced: actualMinutes ? true : false, minutesPracticed: actual ?? 10, selfRating: 3 },
        ];
      })
    )
  );
  const [status, setStatus] = useState<'idle' | 'submitting' | 'done' | 'error'>('idle');
  // Items that moved up their pattern ladder with this session
  const [advanced, setAdvanced] = useState<{ topic: string; from: string; to: string }[]>([]);

  useEffect(() => {
    if (status !== 'done' || !onLogged) return;
    // Linger a little longer when there's a pattern step-up to read
    const timer = setTimeout(onLogged, advanced.length ? 5000 : 1200);
    return () => clearTimeout(timer);
  }, [status, onLogged, advanced.length]);

  function update(id: string, patch: Partial<ItemState>) {
    setItems(prev => ({ ...prev, [id]: { ...prev[id], ...patch } }));
  }

  async function submit() {
    const practiced = visibleLog
      .filter(e => items[e.id].practiced)
      .map(e => ({
        id: e.id,
        topic: e.topic,
        minutesPracticed: items[e.id].minutesPracticed,
        selfRating: items[e.id].selfRating,
        tempoBpm: changedTempos?.[e.id],
        key: itemMeta?.[e.id]?.key,
        pattern: itemMeta?.[e.id]?.pattern,
      }));

    if (!practiced.length) return;

    setStatus('submitting');
    // Local date from the browser — the server runs in UTC and can't tell which day it is for you
    const practicedAt = localDateKey();
    try {
      const res = await fetch('/api/log-session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items: practiced, practicedAt }),
      });
      // Best-effort — the streak/recent-items history is a nice-to-have,
      // it shouldn't block confirming the Notion write succeeded.
      fetch('/api/session-log', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items: practiced, practicedAt }),
      }).catch(() => {});
      if (res.ok) {
        const json = await res.json().catch(() => ({}));
        setAdvanced(Array.isArray(json.advancedPatterns) ? json.advancedPatterns : []);
      }
      setStatus(res.ok ? 'done' : 'error');
    } catch {
      setStatus('error');
    }
  }

  if (status === 'done') {
    return (
      <div className="rounded-inset border border-border bg-muted p-3 text-sm text-foreground">
        <p>Session logged. Notion updated.</p>
        {advanced.map(a => (
          <p key={a.topic} className="mt-1 text-muted-foreground">
            Next time: {a.topic} moves to {a.to}
          </p>
        ))}
      </div>
    );
  }

  const anyPracticed = visibleLog.some(e => items[e.id].practiced);

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm font-medium text-foreground">Log Today&apos;s Session</p>
      <Table>
        <TableHeader>
          <TableRow>
            {showCheckbox && <TableHead>Done</TableHead>}
            <TableHead>Topic</TableHead>
            <TableHead>Minutes</TableHead>
            <TableHead>Rating (1–5)</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {visibleLog.map(entry => {
            const state = items[entry.id];
            return (
              <TableRow key={entry.id} className={state.practiced ? '' : 'opacity-50'}>
                {showCheckbox && (
                  <TableCell>
                    <input
                      type="checkbox"
                      checked={state.practiced}
                      onChange={e => update(entry.id, { practiced: e.target.checked })}
                    />
                  </TableCell>
                )}
                <TableCell className="whitespace-normal">{entry.topic}</TableCell>
                <TableCell>
                  <input
                    type="number"
                    min={1}
                    max={120}
                    value={state.minutesPracticed}
                    disabled={!state.practiced}
                    onChange={e => update(entry.id, { minutesPracticed: Number(e.target.value) })}
                    className="w-16 rounded-control border border-input bg-background px-2 py-1 text-sm"
                  />
                </TableCell>
                <TableCell>
                  <div className="flex gap-1">
                    {[1, 2, 3, 4, 5].map(n => (
                      <button
                        key={n}
                        disabled={!state.practiced}
                        onClick={() => update(entry.id, { selfRating: n })}
                        className={`rounded-control px-2 py-1 text-xs ${
                          state.selfRating === n
                            ? 'bg-primary text-primary-foreground'
                            : 'bg-muted text-foreground'
                        } ${state.practiced ? 'cursor-pointer' : 'cursor-default'}`}
                      >
                        {n}
                      </button>
                    ))}
                  </div>
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>

      <Button onClick={submit} disabled={!anyPracticed || status === 'submitting'} className="w-fit">
        {status === 'submitting' ? 'Saving…' : 'Log Session'}
      </Button>

      {status === 'error' && (
        <p className="text-sm text-destructive">Something went wrong. Check your Notion connection.</p>
      )}
    </div>
  );
}
