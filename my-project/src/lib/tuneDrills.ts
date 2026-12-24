// The drills that prepare one tune: put in learning order in the plan, and shown as one card on
// Today. They stay separate items everywhere else (played, timed, rated and logged one by one).
// Pure, client-safe.

import { getConcept } from './library';
import { shownTitle, tuneOfTitle } from './notation';
import type { PracticeLogEntry } from './notion';
import { isMinor } from './patternCoach';
import { partOf, type SessionPart } from './sessionParts';

type Entry = Pick<PracticeLogEntry, 'id' | 'topic' | 'tune' | 'forTune' | 'concepts'>;
type PlanItem = { notionId: string; topic: string; minutes: number; isTechnique: boolean; part?: SessionPart };

/** The tune an item prepares, or '' (skill goals use the same field, with a prefix). */
const drillFor = (entry?: Entry): string => (entry?.forTune && !/^(skill|goal):/.test(entry.forTune) ? entry.forTune : '');

/** Familiar ground first: scales, chords, major then minor progressions, then the whole form. */
function step(entry?: Entry): number {
  if (/^guide tones/i.test(entry?.topic ?? '')) return 4;
  const concept = entry?.concepts.map(getConcept).find(c => !!c);
  if (concept?.type === 'progression') return isMinor(concept) ? 3 : 2;
  return concept?.type === 'chord' ? 1 : 0;
}

/** The plan with each tune's drills side by side, where its first one was, in learning order. */
export function orderTuneDrills<T extends { notionId: string }>(items: T[], log: Entry[]): T[] {
  const entries = new Map(log.map(e => [e.id, e]));
  const tuneOf = (i: T) => drillFor(entries.get(i.notionId));
  const placed = new Set<string>();
  return items.flatMap(item => {
    const tune = tuneOf(item);
    if (!tune) return [item];
    if (placed.has(tune)) return [];
    placed.add(tune);
    return items.filter(i => tuneOf(i) === tune).sort((a, b) => step(entries.get(a.notionId)) - step(entries.get(b.notionId)));
  });
}

/** An item's title as shown, without the tune it ends in: "E aeolian scale" and "Autumn Leaves". */
export function splitTitle(topic: string): { what: string; tune?: string } {
  const shown = shownTitle(topic);
  const tune = tuneOfTitle(topic);
  const end = ` – ${tune}`;
  return tune && shown.endsWith(end) ? { what: shown.slice(0, -end.length), tune } : { what: shown };
}

/** One card on Today: an item, or a tune's drills that follow each other (then `drillsFor` names the tune). */
export type PlanCard<T> = { id: string; part: SessionPart; items: T[]; minutes: number; drillsFor?: string };

export function planCards<T extends PlanItem>(items: T[], log: Entry[]): PlanCard<T>[] {
  const entries = new Map(log.map(e => [e.id, e]));
  // The tune's own practice item carries its name; so do the titles the app gave its drills
  const nameOf = (tune: string, drills: T[]) =>
    drills.map(d => tuneOfTitle(d.topic)).find(Boolean) ?? log.find(e => e.tune === tune)?.topic;

  const runs: { tune: string; part: SessionPart; items: T[] }[] = [];
  for (const item of items) {
    const tune = drillFor(entries.get(item.notionId));
    const part = partOf(item);
    const last = runs.at(-1);
    if (tune && last?.tune === tune && last.part === part) last.items.push(item);
    else runs.push({ tune, part, items: [item] });
  }
  const card = (part: SessionPart, of: T[], drillsFor?: string): PlanCard<T> => ({
    id: of[0].notionId,
    part,
    items: of,
    minutes: of.reduce((sum, i) => sum + i.minutes, 0),
    drillsFor,
  });
  return runs.flatMap(run => {
    const name = run.items.length > 1 ? nameOf(run.tune, run.items) : undefined;
    return name ? [card(run.part, run.items, name)] : run.items.map(i => card(run.part, [i]));
  });
}

/** Which of a card's items a minute goes to (the shortest) or comes from (the longest), so drills stay even. */
export function itemToAdjust(items: { notionId: string; minutes: number }[], delta: 1 | -1): string {
  return items.reduce((best, i) => ((i.minutes - best.minutes) * delta < 0 ? i : best)).notionId;
}
