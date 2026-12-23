'use client';

// "Write out the melody": the melody of the chosen chorus from an audio file you own, and your fixes to
// it. Kept only while the app is open (nothing is saved), one per recording and chorus.

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AudioLines } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { fixNote, type Fix, type MelodyNote } from '@/lib/heardMelody';
import { writeOut, type RecordingTiming } from '@/lib/writeOut';

type Held = { notes: MelodyNote[]; past: MelodyNote[][] };

// Outlives the player, which closes between session items
const kept = new Map<string, Held>();

export function useHeardMelody({
  on,
  youtubeId,
  timing,
  from,
  formBars,
}: {
  on: boolean; // the app's own sheet is showing
  youtubeId?: string;
  timing: RecordingTiming | null; // only a recording whose bars are known can be written out
  from: number; // the bar of the recording the chorus starts on
  formBars: number;
}): { notes?: MelodyNote[]; fixing?: { change: (of: number, fix: Fix) => number | null; undo?: () => void }; button: ReactNode } {
  const key = `${youtubeId}:${from}`;
  const [all, setAll] = useState<Record<string, Held>>(() => Object.fromEntries(kept));
  const [available, setAvailable] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ key: string; text: string } | null>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!on) return;
    let left = false;
    fetch('/api/tunes/transcribe')
      .then(r => (r.ok ? r.json() : null))
      .then(a => !left && setAvailable(!!a?.available))
      .catch(() => {}); // not offered
    return () => {
      left = true;
    };
  }, [on]);

  const keep = (k: string, next: Held) => {
    kept.set(k, next);
    setAll(a => ({ ...a, [k]: next }));
  };

  async function write(file: File) {
    if (!timing) return;
    setBusy(true);
    setError(null);
    try {
      keep(key, { notes: await writeOut(file, timing, from, formBars), past: [] });
    } catch (err) {
      setError({ key, text: err instanceof Error ? err.message : 'Writing out the melody failed.' });
    } finally {
      setBusy(false);
    }
  }

  const held = timing ? all[key] : undefined;
  return {
    notes: held?.notes,
    fixing: held && {
      change: (of, fix) => {
        const next = fixNote(held.notes, of, fix);
        if (next.notes !== held.notes) keep(key, { notes: next.notes, past: [...held.past, held.notes] });
        return next.index;
      },
      undo: held.past.length ? () => keep(key, { notes: held.past[held.past.length - 1], past: held.past.slice(0, -1) }) : undefined,
    },
    button: available && timing && !held && (
      <>
        <input
          ref={input}
          type="file"
          accept="audio/*"
          aria-label="Your audio file of this recording"
          className="hidden"
          onChange={e => {
            const file = e.target.files?.[0];
            e.target.value = ''; // the same file can be picked again
            if (file) write(file);
          }}
        />
        <Button variant="ghost" size="sm" onClick={() => input.current?.click()} disabled={busy}>
          <AudioLines aria-hidden className={busy ? 'motion-safe:animate-pulse' : undefined} />
          {busy ? 'Listening…' : 'Write out the melody'}
        </Button>
        {error?.key === key && (
          <p role="alert" className="w-full text-sm text-destructive">
            {error.text}
          </p>
        )}
      </>
    ),
  };
}
