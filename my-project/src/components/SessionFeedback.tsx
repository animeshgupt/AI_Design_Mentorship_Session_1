'use client';

import { keysPracticed, playsPerKey, untimed, type KeyTimes } from '@/lib/keysPlayed';
import { Fragment, useEffect, useState } from 'react';
import { cn } from '@/lib/utils';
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
import { shownTitle } from '@/lib/notation';

type ItemState = {
  practiced: boolean;
  minutesPracticed: number;
  selfRating: number; // 0 = not rated: the rating is optional (the mic scores pattern keys)
  keys: string[]; // the keys you practiced (concert), on a card that has keys
  note: string; // optional one line on how it went; the coach reads it
};

// One tap for the notes that come up most; free text for the rest
const NOTE_CHIPS = ['tone thin', 'fingers tripped on the break', 'rushed', 'felt easy'];
const NOTE_MAX = 200;
const inputClass =
  'w-full rounded-md border border-input bg-background px-2.5 py-1.5 text-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/30';

export default function SessionFeedback({
  log,
  actualMinutes,
  changedTempos,
  itemMeta,
  keyTimes,
  onLogged,
}: {
  log: PracticeLogEntry[];
  actualMinutes?: Record<string, number>;
  changedTempos?: Record<string, number>;
  // Today's key and pattern per item (from the brief), saved with the session
  itemMeta?: Record<string, { key?: string; pattern?: string; keys?: string[] }>;
  // Seconds on each key, for the cards that have keys
  keyTimes?: Record<string, KeyTimes>;
  onLogged?: () => void;
}) {
  // When we know which items were actually practiced (post-session review),
  // only show those — otherwise fall back to the full inventory with checkboxes.
  const visibleLog = actualMinutes ? log.filter(e => e.id in actualMinutes) : log;
  const showCheckbox = !actualMinutes;

  // A card of several keys without times (a session from before they were taken) starts with none picked
  const keysOf = (id: string): KeyTimes | undefined => keyTimes?.[id] ?? (itemMeta?.[id]?.keys ? untimed(itemMeta[id].keys!) : undefined);

  const [items, setItems] = useState<Record<string, ItemState>>(
    Object.fromEntries(
      visibleLog.map(e => {
        const actual = actualMinutes?.[e.id];
        return [
          e.id,
          { practiced: actualMinutes ? true : false, minutesPracticed: actual ?? 10, selfRating: 0, keys: keysOf(e.id) ? keysPracticed(keysOf(e.id)!) : [], note: '' },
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
        key: items[e.id].keys[0] ?? itemMeta?.[e.id]?.key,
        pattern: itemMeta?.[e.id]?.pattern,
        notes: items[e.id].note.trim() || undefined,
      }));
    // The history gets one play per key you practiced. A pattern item's totals (times practiced, rating)
    // count it once, with its keys listed; teacher's work has an id per key in both.
    const plays = practiced.flatMap(p => playsPerKey(p, items[p.id].keys));
    const totals = practiced.flatMap(p => (itemMeta?.[p.id]?.keys ? playsPerKey(p, items[p.id].keys) : [{ ...p, keys: items[p.id].keys }]));

    if (!plays.length) return;

    setStatus('submitting');
    // Local date from the browser — the server runs in UTC and can't tell which day it is for you
    const practicedAt = localDateKey();
    const post = (url: string, items: unknown[]) =>
      fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ items, practicedAt }) }).catch(() => null);

    // Notion (ratings, times practiced) and the session history (streak, week chart) — both must land
    const [notionRes, historyRes] = await Promise.all([
      notionSaved ? null : post('/api/log-session', totals),
      historySaved ? null : post('/api/session-log', plays),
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
            <Button size="sm" variant="outline" onClick={onLogged}>
              Done
            </Button>
          )}
        </div>
        {advanced.map(a => (
          <p key={a.topic} className="mt-1 text-muted-foreground">
            Next time: {shownTitle(a.topic)} moves to {a.to}
          </p>
        ))}
      </div>
    );
  }

  // A card of several keys with none picked has nothing to log yet
  const noKeys = visibleLog.filter(e => items[e.id].practiced && (keysOf(e.id)?.keys.length ?? 0) > 1 && !items[e.id].keys.length);
  const anyPracticed = visibleLog.some(e => items[e.id].practiced);

  return (
    <div className="flex flex-col gap-3">
      {/* On a phone each item stacks: topic and minutes, the rating, then the note. A table row is too wide */}
      <Table className="max-sm:block">
        <TableHeader className="max-sm:hidden">
          <TableRow>
            {showCheckbox && <TableHead>Done</TableHead>}
            <TableHead>Topic</TableHead>
            <TableHead>Minutes</TableHead>
            <TableHead>How did it go?</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody className="max-sm:block">
          {visibleLog.map(entry => {
            const state = items[entry.id];
            const cardKeys = keysOf(entry.id)?.keys ?? [];
            return (
              <Fragment key={entry.id}>
              <TableRow className={cn('max-sm:flex max-sm:flex-wrap max-sm:items-center', state.practiced ? '' : 'opacity-50', state.practiced && 'border-b-0')}>
                {showCheckbox && (
                  <TableCell>
                    <input
                      type="checkbox"
                      checked={state.practiced}
                      onChange={e => update(entry.id, { practiced: e.target.checked })}
                    />
                  </TableCell>
                )}
                <TableCell className="whitespace-normal max-sm:min-w-0 max-sm:flex-1">{shownTitle(entry.topic)}</TableCell>
                <TableCell>
                  <input
                    type="number"
                    aria-label={`Minutes on ${shownTitle(entry.topic)}`}
                    min={1}
                    max={120}
                    value={state.minutesPracticed}
                    disabled={!state.practiced}
                    onChange={e => update(entry.id, { minutesPracticed: Number(e.target.value) })}
                    className="w-16 rounded-control border border-input bg-background px-2 py-1 text-sm"
                  />
                  <span className="ml-1.5 text-muted-foreground sm:hidden" aria-hidden>
                    min
                  </span>
                </TableCell>
                <TableCell className="max-sm:w-full">
                  <span className="mb-1.5 block text-muted-foreground sm:hidden" aria-hidden>
                    How did it go?
                  </span>
                  <div className="flex gap-1" role="group" aria-label={`Rate ${shownTitle(entry.topic)}`}>
                    {[1, 2, 3, 4, 5].map(n => (
                      <Button
                        key={n}
                        size="sm"
                        variant="outline"
                        className="max-sm:flex-1"
                        disabled={!state.practiced}
                        // Tap the same number again to take the rating off
                        onClick={() => update(entry.id, { selfRating: state.selfRating === n ? 0 : n })}
                        aria-pressed={state.selfRating === n}
                        aria-label={`${n} of 5`}
                      >
                        {n}
                      </Button>
                    ))}
                  </div>
                </TableCell>
              </TableRow>
              {/* An optional note, never required */}
              {state.practiced && (
                <TableRow className="hover:bg-transparent max-sm:block">
                  <TableCell colSpan={showCheckbox ? 4 : 3} className="whitespace-normal pt-0 max-sm:block">
                    {cardKeys.length > 1 && (
                      <div className="mb-3 flex flex-wrap items-center gap-1.5" role="group" aria-label={`Keys practiced on ${shownTitle(entry.topic)}`}>
                        <span className="mr-1.5 text-muted-foreground" aria-hidden>
                          Keys practiced
                        </span>
                        {cardKeys.map(k => (
                          <Button
                            key={k.key}
                            size="sm"
                            variant="outline"
                            aria-pressed={state.keys.includes(k.key)}
                            // Kept in the card's own order
                            onClick={() =>
                              update(entry.id, {
                                keys: cardKeys.map(c => c.key).filter(c => (c === k.key ? !state.keys.includes(c) : state.keys.includes(c))),
                              })
                            }
                          >
                            {k.name}
                          </Button>
                        ))}
                      </div>
                    )}
                    <NoteField topic={shownTitle(entry.topic)} value={state.note} onChange={note => update(entry.id, { note })} />
                  </TableCell>
                </TableRow>
              )}
              </Fragment>
            );
          })}
        </TableBody>
      </Table>

      <div className="flex flex-wrap items-center gap-3">
        <Button
          onClick={submit}
          disabled={!anyPracticed || noKeys.length > 0 || status === 'submitting'}
          className="w-fit"
        >
          {status === 'submitting' ? 'Saving…' : status === 'error' ? 'Retry' : 'Log session'}
        </Button>
        {noKeys.length > 0 && <p className="text-sm text-muted-foreground">Pick the keys you practiced on {noKeys.map(e => shownTitle(e.topic)).join(', ')}.</p>}
      </div>

      {status === 'error' && (
        <p className="text-sm text-destructive" role="alert">
          {notionSaved
            ? "Your practice items were updated, but the streak and week chart didn't save. Retry saves just that part."
            : historySaved
              ? "The streak was saved, but your practice items weren't updated. Retry saves just that part."
              : "Couldn't save the session. Check your connection and retry."}
        </p>
      )}
    </div>
  );
}

/** Quick chips plus a line of your own words. A chip adds its words to the note (tap again to take them out). */
function NoteField({ topic, value, onChange }: { topic: string; value: string; onChange: (v: string) => void }) {
  const parts = value.split(/\s*;\s*/).filter(Boolean);
  const toggle = (chip: string) => onChange((parts.includes(chip) ? parts.filter(p => p !== chip) : [...parts, chip]).join('; '));
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex flex-wrap gap-1.5" role="group" aria-label={`Quick notes for ${topic}`}>
        {NOTE_CHIPS.map(chip => (
          <Button
            key={chip}
            size="sm"
            variant="outline"
            aria-pressed={parts.includes(chip)}
            onClick={() => toggle(chip)}>
            {chip}
          </Button>
        ))}
      </div>
      <input
        type="text"
        value={value}
        maxLength={NOTE_MAX}
        onChange={e => onChange(e.target.value)}
        placeholder="Note"
        aria-label={`Note on ${topic}`}
        className={inputClass}
      />
    </div>
  );
}
