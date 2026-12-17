// The foundations library: stable, key-agnostic music facts (scales, chords,
// progressions, intervals) and the practice patterns that apply to them.
// Source of truth is data/library/library.json, versioned in git and read
// directly — it rarely changes, so it needs no database table.

import raw from '../../data/library/library.json';

export type ConceptType = 'scale' | 'chord' | 'progression' | 'interval';

export type Relation = { id: string; note: string };

export type Concept = {
  id: string;
  name: string;
  type: ConceptType;
  family: string;
  tier: 1 | 2 | 3;
  formula?: string; // degrees relative to the root, e.g. "1 2 b3 4 5 6 b7"
  modeOf?: { id: string; degree: number };
  fits?: string[]; // chord concept ids this scale sounds good over
  chords?: { numeral: string; chord: string }[]; // progressions only
  semitones?: number; // intervals only
  notes?: string;
  related: Relation[];
};

export type Pattern = {
  id: string;
  name: string;
  appliesTo: ConceptType[];
  description: string;
  tier: 1 | 2 | 3;
  targetBpm?: number; // the pattern coach's target tempo for a key to count as learned
  feel?: 'eighths' | 'quarters'; // how the pattern coach plays and counts it
};

// Patterns per concept type, ordered simplest → most complex. Practice items climb this
// ladder one rung at a time (see src/lib/progression.ts).
export type Ladders = Partial<Record<ConceptType, string[]>>;

export type Library = {
  version: number;
  concepts: Concept[];
  patterns: Pattern[];
  ladders: Ladders;
  keyOrder?: { written: string[] }; // the pattern coach's key order, easiest → hardest (written pitch)
};

export const library = raw as Library;

const byId = new Map(library.concepts.map(c => [c.id, c]));

export function getConcept(id: string): Concept | undefined {
  return byId.get(id);
}

// A link between two concepts, as shown to the user. Includes links stored on
// the other concept (e.g. Dorian shows "Mixolydian" even if only one side
// declares it), so relations read the same from either end.
export type Link = { concept: Concept; label: string; note: string };

export function linksFor(id: string): Link[] {
  const c = byId.get(id);
  if (!c) return [];
  const links: Link[] = [];
  const seen = new Set<string>();
  const add = (other: Concept | undefined, label: string, note: string) => {
    if (!other || other.id === id) return;
    const key = `${label}:${other.id}`;
    if (seen.has(key)) return;
    seen.add(key);
    links.push({ concept: other, label, note });
  };

  if (c.modeOf && c.modeOf.id !== id) {
    add(byId.get(c.modeOf.id), 'Mode of', `Mode ${c.modeOf.degree} of ${byId.get(c.modeOf.id)?.name}`);
  }
  for (const f of c.fits ?? []) add(byId.get(f), 'Fits chord', '');
  for (const ch of c.chords ?? []) add(byId.get(ch.chord), 'Uses chord', ch.numeral);

  for (const other of library.concepts) {
    if (other.modeOf?.id === id && other.id !== id) add(other, 'Mode', `Mode ${other.modeOf.degree}`);
    if (other.fits?.includes(id)) add(other, 'Scale that fits', '');
    if (other.chords?.some(ch => ch.chord === id)) add(other, 'Used in', '');
  }

  // Declared relations: own first, then ones other concepts point back with.
  for (const r of c.related) add(byId.get(r.id), 'Related', r.note);
  for (const other of library.concepts) {
    const back = other.related.find(r => r.id === id);
    if (back) add(other, 'Related', back.note);
  }
  return links;
}

export function patternsFor(type: ConceptType): Pattern[] {
  return library.patterns.filter(p => p.appliesTo.includes(type));
}

export function getPattern(id: string | undefined): Pattern | undefined {
  return id ? library.patterns.find(p => p.id === id) : undefined;
}

export function ladderFor(type: ConceptType): string[] {
  return library.ladders[type] ?? [];
}
