'use client';

// "Write out the melody": the melody of the chosen chorus from an audio file you own, and your fixes to
// it. Saved as you go (tune_melodies), one per recording and chorus, so it's there on every device; only
// writing one out needs the transcriber.

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AudioLines } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { fixNote, type Fix, type MelodyNote } from '@/lib/heardMelody';
import { writeOut, type RecordingTiming } from '@/lib/writeOut';

type Held = { notes: MelodyNote[]; past: MelodyNote[][] };
export type Fixing = {
  change: (of: number, fix: Fix) => number | null; // the note to go on with
  undo?: () => void;
  /** Deletes the melody. False: it couldn't, and it's still there. */
  remove: () => Promise<boolean>;
};

async function send(method: 'PUT' | 'DELETE', body: object) {
  // keepalive: the last fix is still saved if you leave right after it
  const res = await fetch('/api/tunes/melody', { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), keepalive: true });
  if (!res.ok) throw new Error(String(res.status));
}

// Saves go one at a time and in order, across players: an older one can't land last, and opening the
// tune again waits for them
let saving: Promise<unknown> = Promise.resolve();
const inOrder = <T,>(work: () => Promise<T>): Promise<T> => {
  const next = saving.then(work);
  saving = next.catch(() => {});
  return next;
};

export function useHeardMelody({
  on,
  tuneId,
  youtubeId,
  timing,
  from,
  formBars,
}: {
  on: boolean; // the app's own sheet is showing
  tuneId: string;
  youtubeId?: string;
  timing: RecordingTiming | null; // only a recording whose bars are known can be written out
  from: number; // the bar of the recording the chorus starts on
  formBars: number;
}): { notes?: MelodyNote[]; fixing?: Fixing; button: ReactNode; problem: ReactNode } {
  const keyOf = (id: string, bar: number) => `${id}:${bar}`;
  const key = keyOf(youtubeId ?? '', from);
  const [all, setAll] = useState<Record<string, Held | undefined>>({});
  const [loaded, setLoaded] = useState<Record<string, 'yes' | 'failed' | undefined>>({}); // per recording
  const [available, setAvailable] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ key: string; text: string; retry?: () => void } | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const newest = useRef<Record<string, MelodyNote[]>>({}); // what's on screen, so a queue of fixes saves once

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

  const wanted = on && !!timing && !!youtubeId && !loaded[youtubeId];
  useEffect(() => {
    if (!wanted || !youtubeId) return;
    let left = false;
    saving
      .then(() => fetch(`/api/tunes/melody?youtubeId=${youtubeId}`))
      .then(r => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((a: { melodies: { startBar: number; notes: MelodyNote[] }[] }) => {
        if (left) return;
        setAll(now => ({ ...now, ...Object.fromEntries(a.melodies.map(m => [`${youtubeId}:${m.startBar}`, { notes: m.notes, past: [] }])) }));
        setLoaded(now => ({ ...now, [youtubeId]: 'yes' }));
      })
      .catch(() => !left && setLoaded(now => ({ ...now, [youtubeId]: 'failed' })));
    return () => {
      left = true;
    };
  }, [wanted, youtubeId]);

  function save(k: string, id: string, startBar: number, notes: MelodyNote[]) {
    newest.current[k] = notes;
    inOrder(async () => {
      if (newest.current[k] !== notes) return; // a later fix is waiting its turn
      await send('PUT', { tuneId, youtubeId: id, startBar, notes });
      setError(e => (e?.key === k ? null : e));
    }).catch(() => setError({ key: k, text: "Couldn't save the melody.", retry: () => save(k, id, startBar, newest.current[k]) }));
  }
  const keep = (next: Held) => {
    if (!youtubeId) return;
    setAll(a => ({ ...a, [key]: next }));
    save(key, youtubeId, from, next.notes);
  };

  async function write(file: File) {
    if (!timing) return;
    setBusy(true);
    setError(null);
    try {
      keep({ notes: await writeOut(file, timing, from, formBars), past: [] });
    } catch (err) {
      setError({ key, text: err instanceof Error ? err.message : 'Writing out the melody failed.' });
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!youtubeId) return false;
    try {
      delete newest.current[key]; // nothing waiting may bring it back
      await inOrder(() => send('DELETE', { youtubeId, startBar: from }));
    } catch {
      return false;
    }
    setAll(a => ({ ...a, [key]: undefined }));
    setError(null);
    return true;
  }

  const held = timing ? all[key] : undefined;
  const state = youtubeId ? loaded[youtubeId] : undefined;
  const shown =
    timing && state === 'failed'
      ? { text: "Couldn't load your saved melodies.", retry: () => setLoaded(now => ({ ...now, [youtubeId!]: undefined })) }
      : error?.key === key
        ? error
        : null;
  return {
    notes: held?.notes,
    fixing: held && {
      change: (of, fix) => {
        const next = fixNote(held.notes, of, fix);
        if (next.notes !== held.notes) keep({ notes: next.notes, past: [...held.past, held.notes] });
        return next.index;
      },
      undo: held.past.length ? () => keep({ notes: held.past[held.past.length - 1], past: held.past.slice(0, -1) }) : undefined,
      remove,
    },
    // Not until the saved ones are in: writing it out again would replace them
    button: available && timing && state === 'yes' && !held && (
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
      </>
    ),
    problem: shown && (
      <p role="alert" className="flex w-full flex-wrap items-center gap-2 text-sm text-destructive">
        {shown.text}
        {shown.retry && (
          <Button variant="outline" size="sm" onClick={shown.retry}>
            Try again
          </Button>
        )}
      </p>
    ),
  };
}
