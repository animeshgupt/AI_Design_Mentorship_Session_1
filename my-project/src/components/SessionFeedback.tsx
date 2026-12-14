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
  selfRating: number; // 0 = not rated yet: every practiced item needs a rating before logging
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
          { practiced: actualMinutes ? true : false, minutesPracticed: actual ?? 10, selfRating: 0 },
        ];
      })
    )
  );
  const [status, setStatus] = useState<'idle' | 'submitting' | 'done' | 'error'>('idle');
  // The two writes are tracked separately, so Retry redoes only the one that failed — redoing the
  // Notion write would count the session twice.
  const [notionSaved, setNotionSaved] = useState(false);
  const [historySaved, setHistorySaved] = useState(false);
  // Items that moved up their pattern ladder with this session
  const [advanced, setAdvanced] = useState<{ topic: string; from: string; to: string }[]>([]);

  useEffect(() => {
    if (status !== 'done' || !onLogged) return;
    // Long enough to read (longer with a pattern step-up); "Done" closes it sooner
    const timer = setTimeout(onLogged, advanced.length ? 10000 : 6000);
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

    if (!practiced.length || practiced.some(p => !p.selfRating)) return;

    setStatus('submitting');
    // Local date from the browser — the server runs in UTC and can't tell which day it is for you
    const practicedAt = localDateKey();
    const body = JSON.stringify({ items: practiced, practicedAt });
    const post = (url: string) =>
      fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body }).catch(() => null);

    // Notion (ratings, times practiced) and the session history (streak, week chart) — both must land
    const [notionRes, historyRes] = await Promise.all([
      notionSaved ? null : post('/api/log-session'),
      historySaved ? null : post('/api/session-log'),
    ]);
    const notionOk = notionSaved || !!notionRes?.ok;
    const historyOk = historySaved || !!historyRes?.ok;
    if (notionRes?.ok) {
      const json = await notionRes.json().catch(() => ({}));
      setAdvanced(Array.isArray(json.advancedPatterns) ? json.advancedPatterns : []);
    }
    setNotionSaved(notionOk);
    setHistorySaved(historyOk);
    setStatus(notionOk && historyOk ? 'done' : 'error');
  }

  if (status === 'done') {
    return (
      <div className="rounded-inset border border-border bg-muted p-3 text-sm text-foreground">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p role="status">Session saved.</p>
          {onLogged && (
            <Button size="sm" variant="outline" onClick={onLogged} className="pointer-coarse:h-11">
              Done
            </Button>
          )}
        </div>
        {advanced.map(a => (
          <p key={a.topic} className="mt-1 text-muted-foreground">
            Next time: {a.topic} moves to {a.to}
          </p>
        ))}
      </div>
    );
  }

  const anyPracticed = visibleLog.some(e => items[e.id].practiced);
  const unrated = visibleLog.filter(e => items[e.id].practiced && !items[e.id].selfRating).length;

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm font-medium text-foreground">Log Today&apos;s Session</p>
      <Table>
        <TableHeader>
          <TableRow>
            {showCheckbox && <TableHead>Done</TableHead>}
            <TableHead>Topic</TableHead>
            <TableHead>Minutes</TableHead>
            <TableHead>How did it go? (1–5)</TableHead>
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
                  <div className="flex gap-1" role="group" aria-label={`Rate ${entry.topic}`}>
                    {[1, 2, 3, 4, 5].map(n => (
                      <button
                        key={n}
                        type="button"
                        disabled={!state.practiced}
                        onClick={() => update(entry.id, { selfRating: n })}
                        aria-pressed={state.selfRating === n}
                        aria-label={`${n} of 5`}
                        className={`min-h-9 min-w-9 rounded-control px-2 py-1 text-sm pointer-coarse:min-h-11 pointer-coarse:min-w-11 ${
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

      <div className="flex flex-wrap items-center gap-3">
        <Button
          onClick={submit}
          disabled={!anyPracticed || unrated > 0 || status === 'submitting'}
          className="w-fit pointer-coarse:h-11"
        >
          {status === 'submitting' ? 'Saving…' : status === 'error' ? 'Retry' : 'Log session'}
        </Button>
        {unrated > 0 && status !== 'submitting' && (
          <small className="text-muted-foreground">
            Rate {unrated === 1 ? 'the last item' : `${unrated} more items`} to log the session.
          </small>
        )}
      </div>

      {status === 'error' && (
        <p className="text-sm text-destructive" role="alert">
          {notionSaved
            ? "Your practice items were updated, but the streak and week chart didn't save. Retry saves just that part."
            : historySaved
              ? "The streak was saved, but your practice items in Notion weren't updated. Retry saves just that part."
              : "Couldn't save the session. Check your connection and retry."}
        </p>
      )}
    </div>
  );
}
