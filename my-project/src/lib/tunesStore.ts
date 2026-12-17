// Server-only: tunes you added yourself (e.g. from a YouTube link), kept in
// data/tunes/added.json and merged with the built-in catalog (tunes.json, never changed at
// runtime). A tune in added.json either is new (a full Tune) or adds recordings to a catalog
// tune (an "extra recordings" entry).
//
// Note: this writes to the local disk, so it works when the app runs on your Mac. A hosted
// deployment (e.g. Vercel) has a read-only disk, so additions there would need a database.

import fs from 'node:fs/promises';
import path from 'node:path';
import { tunes as catalogTunes, type Recording, type Tune } from './tunes';

const FILE = path.join(process.cwd(), 'data/tunes/added.json');

export type AddedTunes = {
  tunes: Tune[]; // new tunes
  recordings: Record<string, Recording[]>; // catalog tune id → recordings you added to it
  // Chords for a catalog tune that had none, drafted by the coach or entered by you
  changes?: Record<string, ChordOverride>;
};

export type ChordOverride = {
  chordChanges: string[]; // concert Harte, one string per bar
  labels: { bar: number; label: string }[]; // section labels as entered
  source: 'coach' | 'me';
};

export const CHORD_NOTE: Record<ChordOverride['source'], string> = {
  coach: 'Chords drafted by the coach: check them against a lead sheet.',
  me: 'Chords entered by you.',
};

export async function readAdded(): Promise<AddedTunes> {
  try {
    const raw = JSON.parse(await fs.readFile(FILE, 'utf8'));
    return { tunes: raw.tunes ?? [], recordings: raw.recordings ?? {}, changes: raw.changes ?? {} };
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return { tunes: [], recordings: {} };
    throw err;
  }
}

export async function writeAdded(added: AddedTunes): Promise<void> {
  await fs.writeFile(FILE, JSON.stringify(added, null, 1) + '\n');
}

/** Catalog + your additions, as one list. */
export async function allTunes(): Promise<Tune[]> {
  const added = await readAdded();
  const merged = catalogTunes.map(t => {
    const recordings = added.recordings[t.id] ? [...t.recordings, ...added.recordings[t.id]] : t.recordings;
    const own = !t.chordChanges.length ? added.changes?.[t.id] : undefined;
    return own
      ? { ...t, recordings, chordChanges: own.chordChanges, bars: own.chordChanges.length, note: [t.note, CHORD_NOTE[own.source]].filter(Boolean).join(' ') }
      : { ...t, recordings };
  });
  return [...merged, ...added.tunes].sort((a, b) => a.title.localeCompare(b.title, 'en', { sensitivity: 'base' }));
}

export async function findTune(id: string): Promise<Tune | undefined> {
  return (await allTunes()).find(t => t.id === id);
}

/** Title for matching: lower case, no accents or punctuation, no leading "The". */
export function normalizeTitle(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/['’.]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/^the /, '')
    .trim();
}
