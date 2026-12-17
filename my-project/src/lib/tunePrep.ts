// Practice items that prepare a tune, worked out from its chord changes (concert Harte, one
// string per bar). Progressions first — II–V–Is, dominants that pull a chord home — then a scale
// for each chord left over, matched to its quality; guide tones through the form when there's
// movement to hear. 3–5 suggestions, ranked by how much of the form they cover, each in plain
// words: a written-pitch title, a one-line why, and where in the form (section names, not
// bars). Arpeggios aren't their own items: they're a rung on each item's pattern ladder.
// The coach suggests; the player picks which ones become Practice Log items. Pure, client-safe.

import { getConcept, ladderFor } from './library';
import { keyAccidentals, spellFormula, writtenKeyName, type Accidentals } from './notation';
import { writtenChord } from './chords';
import { formParts } from './tuneStage';
import type { Tune } from './tunes';

type Cat = 'maj' | 'min' | 'dom' | 'hdim' | 'dim';

type ChordEvent = { harte: string; root: string; pc: number; cat: Cat; triad: boolean; asDominant?: boolean; bars: number[] };

export type PrepSuggestion = {
  id: string; // stable within the tune, e.g. "scale:A:dorian"
  title: string; // written pitch, e.g. "Minor II–V–I in D minor"
  chords: string; // written chord symbols it covers, e.g. "Eø7 → A7 → Dm"
  why: string; // one short line, e.g. "How the tune gets back home"
  where: string; // section names, e.g. "A section", "throughout"
  topic: string; // the Practice Log topic (concert, so the notation reads it)
  conceptId: string;
  pattern: string; // the first rung of the concept's ladder (or guide tones)
  bars: number[]; // internal: coverage and ranking only, never shown
};

export type TunePrep = { suggestions: PrepSuggestion[] };

const MAX_SUGGESTIONS = 5;
const NATURAL: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const MAJOR_NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
const MINOR_NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'G#', 'A', 'Bb', 'B'];

const pcOf = (name: string) => (NATURAL[name[0]] + (name[1] === '#' ? 1 : name[1] === 'b' ? -1 : 0) + 12) % 12;

function classify(harte: string): Omit<ChordEvent, 'bars'> | null {
  const m = /^([A-G])([#b]?)(?::([^/]*))?/.exec(harte.trim());
  if (!m) return null;
  const root = m[1] + m[2];
  const q = m[3] ?? 'maj';
  let cat: Cat;
  if (/^hdim/.test(q)) cat = 'hdim';
  else if (/^dim/.test(q)) cat = 'dim';
  else if (/^min/.test(q)) cat = 'min';
  else if (/^(maj|6|aug)/.test(q)) cat = 'maj';
  else if (/^\(/.test(q)) {
    const d = q.slice(1, -1).split(',').map(s => s.trim());
    cat = d.includes('b3') ? (d.includes('b5') ? 'hdim' : 'min') : d.includes('b7') ? 'dom' : 'maj';
  } else cat = 'dom'; // 7, 9, 13, sus4(b7), 7(b9)…
  // A plain triad (no 7th given): might really be a dominant, judged from where it goes
  const triad = m[3] === undefined || q === 'maj' || q === 'min';
  return { harte: harte.trim(), root, pc: pcOf(root), cat, triad };
}

/** The form as chord events in order; a chord held across bars is one event. */
function chordEvents(changes: string[]): ChordEvent[] {
  const events: ChordEvent[] = [];
  changes.forEach((bar, i) => {
    for (const token of bar.split(/\s+/).filter(Boolean)) {
      const last = events.at(-1);
      if (token === '%' || token === 'N') {
        if (last && !last.bars.includes(i + 1)) last.bars.push(i + 1);
        continue;
      }
      const c = classify(token);
      if (!c) continue;
      if (last && last.pc === c.pc && last.cat === c.cat) {
        if (!last.bars.includes(i + 1)) last.bars.push(i + 1);
      } else events.push({ ...c, bars: [i + 1] });
    }
  });
  return events;
}

/** A written key area's sharps-or-flats, from its concert pitch class and mode. */
function accidentalsOf(keyPc: number, minor: boolean): Accidentals | undefined {
  const name = writtenKeyName((minor ? MINOR_NAMES : MAJOR_NAMES)[keyPc], minor);
  return name ? keyAccidentals(name, minor) : undefined;
}

const writtenKey = (keyPc: number, minor: boolean) => {
  const concert = (minor ? MINOR_NAMES : MAJOR_NAMES)[keyPc];
  return writtenKeyName(concert, minor) ?? concert;
};

/** Written chord symbol; a plain triad heard as a dominant is shown with its 7. */
function symbol(e: ChordEvent, prefer?: Accidentals): string {
  const harte = e.asDominant ? `${e.root}:7` : e.harte;
  return (writtenChord(harte, prefer)?.symbol ?? harte).replace(/\(.*\)$/, '');
}

// One scale per chord quality (the plainest fit in the Foundations library)
const SCALE_FOR: Record<Cat, { conceptId: string; name: string; minor: boolean } | null> = {
  min: { conceptId: 'dorian', name: 'dorian', minor: true },
  dom: { conceptId: 'mixolydian', name: 'mixolydian', minor: false },
  maj: { conceptId: 'major', name: 'major', minor: false },
  hdim: { conceptId: 'locrian', name: 'locrian', minor: true },
  dim: null,
};

function firstRung(conceptId: string): string {
  const c = getConcept(conceptId);
  return c ? (ladderFor(c.type)[0] ?? '') : '';
}

const uniq = (bars: number[]) => [...new Set(bars)].sort((a, b) => a - b);
const listOf = (xs: string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`);

export function tunePrep(tune: Pick<Tune, 'id' | 'title' | 'chordChanges' | 'concertKey'>): TunePrep {
  const changes = tune.chordChanges ?? [];
  const events = chordEvents(changes);
  if (!events.length) return { suggestions: [] };
  const suffix = ` – ${tune.title}`;
  const home = /^([A-G][#b]?)\s*(minor|major)?/i.exec(tune.concertKey ?? '');
  const homePc = home ? pcOf(home[1]) : null;
  const homeMinor = /minor/i.test(home?.[2] ?? '');
  const homePrefer = homePc === null ? undefined : accidentalsOf(homePc, homeMinor);
  const totalBars = changes.length;

  // Where in the form: section names from the form's parts, never bar numbers
  const parts = formParts(changes);
  const lettered = parts.length > 1 && parts.every(p => /^[A-Z]$/.test(p.label));
  const isAABA = lettered && parts.map(p => p.label).join('') === 'AABA';
  function where(bars: number[]): string {
    const touched = parts.filter(p => bars.some(b => b >= p.startBar && b <= p.endBar));
    const letters = [...new Set(touched.map(p => p.label))];
    const all = [...new Set(parts.map(p => p.label))];
    if (!parts.length || letters.length === all.length) return 'throughout';
    if (!lettered) {
      return parts.length === 3 && touched.length === 1
        ? ['the first 4 bars', 'the middle 4 bars', 'the last 4 bars'][parts.indexOf(touched[0])]
        : 'part of the form';
    }
    if (isAABA && letters.length === 1 && letters[0] === 'B') return 'the bridge';
    return letters.length === 1 ? `${letters[0]} section` : `${listOf(letters)} sections`;
  }

  // 1. A plain major triad that falls a 5th into a minor chord, a dominant, or the home chord
  //    is a dominant (Work Song's "C" is C7 pulling back to Fm), not a major chord.
  //    Repeat until nothing changes, so chains work back from the end (G → C → Fm: both).
  for (let changed = true; changed; ) {
    changed = false;
    events.forEach((e, i) => {
      const next = events[(i + 1) % events.length];
      if (e.cat === 'maj' && e.triad && (next.pc - e.pc + 12) % 12 === 5 && (next.cat !== 'maj' || next.pc === homePc)) {
        e.cat = 'dom';
        e.asDominant = true;
        changed = true;
      }
    });
  }

  const claimed = new Set<ChordEvent>();
  const suggestions: PrepSuggestion[] = [];

  // 2. II–V(–I)s: a minor or half-diminished chord, a dominant a 4th up, maybe its I
  type Move = { keyPc: number; minor: boolean; kind: 'iivi' | 'vi'; bars: number[]; chords: string[] };
  const moves: Move[] = [];
  const addMove = (m: Omit<Move, 'bars' | 'chords'>, used: ChordEvent[], chords: string[]) => {
    const same = moves.find(x => x.keyPc === m.keyPc && x.minor === m.minor);
    const bars = used.flatMap(e => e.bars);
    if (same) {
      same.bars.push(...bars);
      if (m.kind === 'iivi' && same.kind === 'vi') Object.assign(same, { kind: 'iivi', chords });
      else if (m.kind === same.kind && chords.length > same.chords.length) same.chords = chords; // the longer chain
    } else moves.push({ ...m, bars, chords });
  };
  for (let i = 0; i + 1 < events.length; i++) {
    const [ii, v, one] = [events[i], events[i + 1], events[i + 2]];
    if (!(ii.cat === 'min' || ii.cat === 'hdim') || v.cat !== 'dom' || (v.pc - ii.pc + 12) % 12 !== 5) continue;
    const keyPc = (v.pc + 5) % 12;
    const resolved = !!one && one.pc === keyPc && (one.cat === 'maj' || one.cat === 'min');
    const minor = resolved ? one.cat === 'min' : ii.cat === 'hdim';
    const used = resolved ? [ii, v, one] : [ii, v];
    // The I is the home sound when it's the home chord: leave it for its own scale
    [ii, v].forEach(e => claimed.add(e));
    if (resolved && keyPc !== homePc) claimed.add(one);
    const prefer = accidentalsOf(keyPc, minor);
    addMove({ keyPc, minor, kind: 'iivi' }, used, used.map(e => symbol(e, prefer)));
  }

  // 3. Dominants that resolve a 4th up into a chord (V–i), with any dominants chained before
  //    them (E7 → A7 → Dm). A chain that never lands on a minor/major chord isn't a resolution.
  for (let i = 0; i < events.length; i++) {
    const e = events[i];
    if (claimed.has(e) || e.cat !== 'dom') continue;
    let j = i;
    while (
      events[j + 1] &&
      events[j + 1].cat === 'dom' &&
      (events[j + 1].pc - events[j].pc + 12) % 12 === 5 &&
      !claimed.has(events[j + 1])
    ) {
      j++;
    }
    const chain = events.slice(i, j + 1);
    const target = events[(j + 1) % events.length];
    if ((target.pc - events[j].pc + 12) % 12 !== 5 || (target.cat !== 'min' && target.cat !== 'maj')) continue;
    chain.forEach(c => claimed.add(c));
    const minor = target.cat === 'min';
    const prefer = accidentalsOf(target.pc, minor);
    addMove({ keyPc: target.pc, minor, kind: 'vi' }, chain, [...chain, target].map(c => symbol(c, prefer)));
    i = j;
  }

  for (const m of moves) {
    const concert = (m.minor ? MINOR_NAMES : MAJOR_NAMES)[m.keyPc];
    const key = `${writtenKey(m.keyPc, m.minor)} ${m.minor ? 'minor' : 'major'}`;
    const isHome = m.keyPc === homePc && m.minor === homeMinor;
    const conceptId = m.minor ? 'ii-v-i-minor' : 'ii-v-i-major';
    suggestions.push({
      id: `${m.kind}:${concert}:${m.minor ? 'minor' : 'major'}`,
      title: m.kind === 'iivi' ? `${m.minor ? 'Minor II–V–I' : 'II–V–I'} in ${key}` : `${m.minor ? 'V–i' : 'V–I'} in ${key}`,
      chords: m.chords.join(' → '),
      why: isHome
        ? m.kind === 'iivi'
          ? 'The main move: how the tune gets home.'
          : 'How the tune gets back home.'
        : `How the tune moves into ${key}.`,
      where: where(m.bars),
      // Practised as a full II–V–I in that key: a V–i is its last two chords
      topic: `${concert} ${m.minor ? 'minor' : 'major'} II–V–I${suffix}`,
      conceptId,
      pattern: firstRung(conceptId),
      bars: uniq(m.bars),
    });
  }

  // 4. Dominants that resolve nowhere (a blues bridge: D7, G7, Bb7): one item for all of them
  const loneDoms = events.filter(e => !claimed.has(e) && e.cat === 'dom');
  const domRoots = [...new Map(loneDoms.map(e => [e.pc, e])).values()];
  if (domRoots.length >= 2) {
    loneDoms.forEach(e => claimed.add(e));
    const bars = uniq(loneDoms.flatMap(e => e.bars));
    const w = where(bars);
    const names = domRoots.map(e => symbol(e, homePrefer));
    suggestions.push({
      id: `doms:${domRoots.map(e => e.root).join('-')}`,
      title: `Dominant 7ths: ${listOf(names)}`,
      chords: '', // already in the title
      why: `${w === 'the bridge' ? "The bridge's" : 'The'} bluesy chords, each with its mixolydian.`,
      where: w,
      topic: `${domRoots[0].root} mixolydian scale (then ${domRoots.slice(1).map(e => `${e.root}7`).join(', ')})${suffix}`,
      conceptId: 'mixolydian',
      pattern: firstRung('mixolydian'),
      bars,
    });
  }

  // 5. A scale for every chord left over, merged by root and quality. A minor home chord takes
  //    aeolian when the tune also uses its ♭VI major chord (Autumn Leaves), else dorian.
  const hasFlatSix = homePc !== null && homeMinor && events.some(e => e.cat === 'maj' && e.pc === (homePc + 8) % 12);
  const scales = new Map<string, { e: ChordEvent; bars: number[] }>();
  for (const e of events) {
    if (claimed.has(e) || !SCALE_FOR[e.cat]) continue;
    const key = `${e.pc}:${e.cat}`;
    const s = scales.get(key);
    if (s) s.bars.push(...e.bars);
    else scales.set(key, { e, bars: [...e.bars] });
  }
  for (const { e, bars } of scales.values()) {
    const isHomeChord = e.pc === homePc && (e.cat === 'min') === homeMinor;
    const scale = isHomeChord && homeMinor && hasFlatSix ? { conceptId: 'aeolian', name: 'aeolian', minor: true } : SCALE_FOR[e.cat]!;
    const writtenRoot = (homePrefer ? spellFormula(e.root, '1', homePrefer)?.writtenRoot : writtenKeyName(e.root, scale.minor)) ?? e.root;
    const share = uniq(bars).length / totalBars;
    suggestions.push({
      id: `scale:${e.root}:${scale.conceptId}`,
      title: `${writtenRoot} ${scale.name}`,
      chords: symbol(e, homePrefer),
      why: isHomeChord
        ? share >= 0.4
          ? 'The home sound, under most of the tune.'
          : 'The home chord.'
        : `The scale for ${symbol(e, homePrefer)}.`,
      where: where(bars),
      topic: `${e.root} ${scale.name} scale${suffix}`,
      conceptId: scale.conceptId,
      pattern: firstRung(scale.conceptId),
      bars: uniq(bars),
    });
  }

  // Rank by how much of the form each covers. Guide tones close the list when there's a
  // progression to hear move.
  const ranked = suggestions.sort((a, b) => b.bars.length - a.bars.length || a.bars[0] - b.bars[0]);
  const progression = moves.find(m => m.keyPc === homePc) ?? moves[0];
  const guide = !!progression && events.length >= 4;
  const picked = ranked.slice(0, guide ? MAX_SUGGESTIONS - 1 : MAX_SUGGESTIONS);
  if (guide) {
    const conceptId = progression.minor ? 'ii-v-i-minor' : 'ii-v-i-major';
    picked.push({
      id: 'guide-tones',
      title: 'Guide tones through the form',
      chords: '',
      why: "Each chord's 3rd and 7th: hear the changes move.",
      where: 'throughout',
      topic: `Guide tones (3rds and 7ths) through the changes${suffix}`,
      conceptId,
      pattern: 'guide-tones',
      bars: changes.map((_, i) => i + 1),
    });
  }
  return { suggestions: picked };
}
