// What to practice when the Notion Practice Log is empty (starting blank): a small set of
// core Foundations concepts plus one suggested tune, as stand-in practice items. They have
// no Notion page — ids start with "starter:" — so they're logged to session history only,
// like the warm-up. Once real items exist in Notion, these are no longer used.

import type { PracticeLogEntry } from './notion';
import { getConcept } from './library';
import { getTune } from './tunes';

export const STARTER_PREFIX = 'starter:';

// Topic text is what the player sees and what the notation parser reads
// (e.g. "Major scale", "Major II–V–I"), so keep it plain.
const STARTER_CONCEPTS: { conceptId: string; topic: string }[] = [
  { conceptId: 'major', topic: 'Major scale' },
  { conceptId: 'dorian', topic: 'Dorian mode' },
  { conceptId: 'mixolydian', topic: 'Mixolydian mode' },
  { conceptId: 'ii-v-i-major', topic: 'Major II–V–I' },
  { conceptId: 'jazz-blues', topic: '12-bar jazz blues' },
];

// A first standard built on the II–V–Is above.
const STARTER_TUNE = 'autumn-leaves';

export function entry(id: string, topic: string, concepts: string[], tune = ''): PracticeLogEntry {
  return {
    id,
    topic,
    timesPracticed: 0,
    totalMinutes: 0,
    lastPracticed: '',
    selfRating: 0,
    notes: '',
    sheetMusicUrl: '',
    timeSignature: '',
    subdivision: '',
    tempoBpm: null,
    concepts,
    pattern: '',
    source: 'Coach',
    tune,
    forTune: '',
  };
}

/** A stand-in item for the goal tune when it isn't in the Practice Log yet (no Notion page). */
export function virtualTuneEntry(tune: { id: string; title: string; concepts: string[] }): PracticeLogEntry {
  return entry(`${STARTER_PREFIX}tune:${tune.id}`, tune.title, tune.concepts.filter(c => getConcept(c)), tune.id);
}

export function starterInventory(): PracticeLogEntry[] {
  const items = STARTER_CONCEPTS.filter(s => getConcept(s.conceptId)).map(s =>
    entry(`${STARTER_PREFIX}concept:${s.conceptId}`, s.topic, [s.conceptId])
  );
  const tune = getTune(STARTER_TUNE);
  if (tune) {
    items.push(
      entry(`${STARTER_PREFIX}tune:${tune.id}`, `${tune.title} (suggested tune)`, tune.concepts.filter(c => getConcept(c)), tune.id)
    );
  }
  return items;
}
