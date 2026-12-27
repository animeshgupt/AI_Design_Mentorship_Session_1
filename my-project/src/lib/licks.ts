// The licks that close a session (data/licks.json): which one is up today and in which keys, and one
// written out and timed for the player's horn. A lick stays for a few sessions, with more keys each
// time, then the next one comes. That's worked out from session_log; nothing else is stored. Client-safe.

import raw from '../../data/licks.json';
import { writtenChord } from './chords';
import { moverTo, parseBar, type LeadSheetData, type SheetNote } from './leadSheet';
import { notePosition, writtenKeyName } from './notation';
import { keyOrder } from './patternCoach';
import { pcOfName } from './pitch';
import { soundingMidi } from './player';
import { routineId } from './routine';
import { transposeChord } from './tuneLadder';

export type Lick = {
  id: string;
  name: string;
  about: string;
  artist?: string;
  tune?: string;
  listen?: string; // what to search for when there's no one recording
  key: string; // the major key it's spelled in (concert)
  on: string; // the chord it's named by
  chords: string[]; // per bar
  pickup?: string;
  bars: string[];
};
/** What the plan puts on the card: `keys` are the major keys to move it to (concert). */
export type LickCard = { id: string; keys: string[] };

export const licks = raw.licks as Lick[];
export const findLick = (id: string) => licks.find(l => l.id === id);

const BEATS = 4;
/** How many keys each session with a lick has; after the last one, the next lick. */
const KEYS_BY_SESSION = [1, 3, 5];
const lickId = (l: Lick) => routineId(`lick:${l.id}`);

/** Today's lick: the first one you haven't had enough sessions with, else the one you last played longest ago. */
export function lickItem(rows: { notion_id: string; practiced_at: string }[], today: string, minutes: number) {
  const days = (l: Lick) => [...new Set(rows.filter(r => r.notion_id === lickId(l) && r.practiced_at < today).map(r => r.practiced_at))].sort();
  const last = (l: Lick) => days(l).at(-1) ?? '';
  const lick = licks.find(l => days(l).length < KEYS_BY_SESSION.length) ?? licks.reduce((a, b) => (last(b) < last(a) ? b : a));
  const keys = KEYS_BY_SESSION[Math.min(days(lick).length, KEYS_BY_SESSION.length - 1)];
  const card: LickCard = { id: lick.id, keys: keyOrder().slice(0, keys) };
  return {
    notionId: lickId(lick),
    topic: lick.artist ? `Lick: ${lick.name}` : lick.name,
    minutes,
    why: lick.about,
    isTechnique: false,
    routine: true,
    part: 'fun' as const,
    lick: card,
  };
}

const shiftTo = (lick: Lick, key: string) => pcOfName(key)! - pcOfName(lick.key)!;

/** The chord a lick is named by, moved to a key: concert root for the log and the drone, and the name you read. */
export function lickChord(lick: Lick, key: string): { key: string; name: string } {
  const chord = transposeChord(lick.on, shiftTo(lick, key));
  return { key: chord.split(':')[0], name: writtenChord(chord)?.symbol ?? chord };
}

/** The lick in a key, at written pitch, for the same drawing as a tune's sheet. */
export function lickSheet(lick: Lick, key: string): LeadSheetData {
  const move = moverTo(lick.key, writtenKeyName(key)!, [lick.pickup ?? '', ...lick.bars]);
  const symbols = (bar: string) => {
    const names = bar.split(' ').filter(Boolean);
    return names.map((c, i) => ({ symbol: writtenChord(transposeChord(c, shiftTo(lick, key)))?.symbol ?? c, at: i / names.length }));
  };
  return {
    kind: 'melody',
    key: null,
    keySignature: 'C', // every accidental on its note: the same lick turns up over any key
    offset: 0,
    lined: false,
    pickup: lick.pickup ? { bar: 0, notes: parseBar(lick.pickup, move), chords: [] } : null,
    bars: lick.bars.map((b, i) => ({ bar: i + 1, notes: parseBar(b, move), chords: symbols(lick.chords[i]) })),
  };
}

const LENGTH: Record<string, number> = { w: 4, h: 2, q: 1, '8': 0.5, '16': 0.25 };
export const beatsOf = (n: SheetNote) => (LENGTH[n.duration] * (2 - 0.5 ** n.dots) * (n.triplet ? 2 : 3)) / 3;

/** The off-beat eighth comes late, as it's played; triplets already sit where they should. */
function swung(at: number): number {
  const beat = Math.floor(at + 0.001);
  return Math.abs(at - beat - 0.5) < 0.001 ? beat + 0.6 : at;
}

/** How a lick sounds: concert MIDI notes with their times in beats. A pickup ends a full bar of its own. */
export function lickSound(sheet: LeadSheetData): { midi: number[]; rhythm: { notes: { at: number; beats: number }[]; beats: number } } {
  const midi: number[] = [];
  const notes: { at: number; beats: number }[] = [];
  const pickup = sheet.pickup?.notes ?? [];
  let at = pickup.length ? BEATS - pickup.reduce((n, x) => n + beatsOf(x), 0) : 0;
  let held = false;
  for (const n of [...pickup, ...sheet.bars.flatMap(b => b.notes)]) {
    const end = at + beatsOf(n);
    if (n.note) {
      if (held) notes[notes.length - 1].beats = swung(end) - notes[notes.length - 1].at;
      else {
        midi.push(soundingMidi(notePosition(n.note).absolute));
        notes.push({ at: swung(at), beats: swung(end) - swung(at) });
      }
    }
    held = !!n.note && n.tied;
    at = end;
  }
  return { midi, rhythm: { notes, beats: BEATS * (sheet.bars.length + (pickup.length ? 1 : 0)) } };
}

/** Finds the original to listen to: a search, since the exact take isn't checked. */
export const listenUrl = (lick: Lick) => `https://www.youtube.com/results?search_query=${encodeURIComponent(lick.listen ?? `${lick.artist} ${lick.tune}`)}`;
