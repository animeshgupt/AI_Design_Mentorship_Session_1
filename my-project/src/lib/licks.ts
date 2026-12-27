// The licks (data/licks.json): which one is up today and in which keys, and one written out and timed
// for the player's horn. A new one comes early in the session; it then closes the next few, since the
// ending is always something you know. That's worked out from session_log; nothing else is stored. Client-safe.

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
/** A lick closes this many sessions, counting the one it was new in, before the next one comes. */
const SESSIONS = 3;
const lickId = (l: Lick) => routineId(`lick:${l.id}`);

type Row = { notion_id: string; practiced_at: string; key?: string | null };

const daysOf = (l: Lick, rows: Row[], today: string) =>
  [...new Set(rows.filter(r => r.notion_id === lickId(l) && r.practiced_at < today).map(r => r.practiced_at))].sort();

function item(lick: Lick, keys: string[], part: 'new' | 'fun', minutes: number) {
  return {
    notionId: lickId(lick),
    topic: lick.artist ? `Lick: ${lick.name}` : lick.name,
    minutes,
    why: lick.about,
    isTechnique: false,
    routine: true,
    part,
    lick: { id: lick.id, keys } satisfies LickCard,
  };
}

/** The next lick to learn, in one key, once the last one has had its sessions. Null while it hasn't, or when all are learned. */
export function newLick(rows: Row[], today: string, minutes: number) {
  const days = licks.map(l => daysOf(l, rows, today).length);
  if (days.some(n => n > 0 && n < SESSIONS)) return null;
  const next = licks[days.indexOf(0)];
  return next ? item(next, keyOrder().slice(0, 1), 'new', minutes) : null;
}

/** The lick to end on: one you know, in the keys you've played. The one you're on, else the one you last played longest ago. */
export function knownLick(rows: Row[], today: string, minutes: number) {
  const known = licks.map(lick => ({ lick, days: daysOf(lick, rows, today) })).filter(k => k.days.length);
  if (!known.length) return null;
  const { lick } = known.find(k => k.days.length < SESSIONS) ?? known.reduce((a, b) => (b.days.at(-1)! < a.days.at(-1)! ? b : a));
  const played = new Set(rows.filter(r => r.notion_id === lickId(lick) && r.practiced_at < today && r.key).map(r => pcOfName(r.key!)));
  const keys = keyOrder().filter(k => played.has(pcOfName(lickChord(lick, k).key)));
  return item(lick, keys.length ? keys : keyOrder().slice(0, 1), 'fun', minutes);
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
