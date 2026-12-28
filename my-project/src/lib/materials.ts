// The pre-session check: what each planned item needs in front of you (notation, sheet music, a
// video or recording) and whether the app has it. The session player uses the same functions to
// decide what to show, so the check can't promise something the player doesn't have. No I/O here.

import { assignmentNotation, type AssignmentCard } from '@/lib/assignments';
import { generateNotation, parseTechniqueItem, shownTitle, type NotationData, type NotationLine } from '@/lib/notation';
import type { PracticeLogEntry } from '@/lib/notion';
import { horn } from '@/lib/player';
import { patternLine, type PatternCoachPlan } from '@/lib/patternCoach';
import { currentPattern } from '@/lib/progression';
import { isRoutineId, isVirtualId, warmupLines } from '@/lib/routine';
import type { Tune } from '@/lib/tunes';

export type MaterialItem = {
  notionId: string;
  topic: string;
  isTechnique: boolean;
  key?: string;
  sheetMusicUrl?: string;
  coach?: PatternCoachPlan;
  assignment?: AssignmentCard;
  notes?: NotationLine[]; // written out by the plan (a quiz weak spot)
};

/** What a tune has: sent with the plan, because tunes you added live on the server. */
export type TuneFacts = Record<string, { recording: boolean; chords: boolean }>;

export type MaterialKind = 'notation' | 'sheet' | 'video';
export type Material = { kind: MaterialKind; label: string; ready: boolean };

/** Something an item needs and doesn't have. `fix` is what you can do about it from the plan. */
export type MissingMaterial = {
  notionId: string;
  topic: string;
  kind: MaterialKind;
  message: string;
  fix: { type: 'upload' } | { type: 'tune'; tuneId: string } | { type: 'search'; url: string } | null;
};

/** The tune whose player this item opens, or ''. */
export function playerTuneId(item: { notionId: string }, entry?: PracticeLogEntry): string {
  return (
    entry?.tune ||
    (item.notionId.startsWith('starter:tune:') ? item.notionId.slice('starter:tune:'.length) : '') ||
    (/^routine:recap-tune:(.+)$/.exec(item.notionId)?.[1] ?? '')
  );
}

/** A tune's first look only asks you to listen: its tune, or ''. */
export function listenTuneId(item: { notionId: string }): string {
  return /^routine:first-look-tune:(.+)$/.exec(item.notionId)?.[1] ?? '';
}

/** A concept item with a pattern gets the pattern coach (the first concept it can write out). */
export function itemCoach(item: MaterialItem, entry?: PracticeLogEntry): (PatternCoachPlan & { fixed: boolean }) | null {
  // Sessions built in code name the item, pattern and keys outright
  if (item.coach) return { ...item.coach, fixed: true };
  if (!entry || entry.tune || !entry.concepts?.length) return null;
  const pattern = currentPattern(entry);
  if (!pattern) return null;
  const conceptId = entry.concepts.find(c => patternLine(c, pattern, item.key ?? 'C'));
  return conceptId ? { itemId: entry.id, conceptId, pattern, recap: null, newKeys: [], fixed: false } : null;
}

/** The notes the app can write out for an item (in `key` for a card that holds several). */
export function itemNotation(item: MaterialItem, key: string | undefined = item.assignment?.keys?.[0] ?? item.key): NotationData | null {
  // Teacher's work: the coach's reading of it, written out in this card's key
  if (item.assignment) {
    const { formula, shape } = item.assignment;
    return formula && key ? assignmentNotation(formula, key, shape) : null;
  }
  const lines = item.notes?.length ? item.notes : warmupLines(item.notionId);
  if (lines) return { lines, concertLabel: '', writtenLabel: '' };
  if (!item.isTechnique) return null;
  const parsed = parseTechniqueItem(item.topic, item.key);
  return parsed ? generateNotation(parsed) : null;
}

// Learned by watching or hearing someone do it: a page of notes wouldn't help
const NEEDS_VIDEO = /\b(vibrato|altissimo|growl\w*|multiphonics?|slap tongu\w*|flutter tongu\w*|circular breathing|embouchure|transcri\w+|by ear)\b/i;
// Sound, breath and free playing: nothing to read or watch
const NEEDS_NOTHING = /\b(long tones?|overtones?|subtones?|breath\w*|intonation|tuner|articulation|tongu\w+|improvis\w*|free play\w*|warm[- ]?up)\b/i;

/** Sheet music can be attached to a teacher's item, or to a song you added; the app writes the rest. */
export function canAttachSheet(entry?: Pick<PracticeLogEntry, 'id' | 'source' | 'tune'>): boolean {
  return !!entry && !isVirtualId(entry.id) && (entry.source === 'Teacher' || (!!entry.tune && entry.source !== 'Coach'));
}

type Context = { tunes?: TuneFacts; video?: boolean }; // video: the plan found one for this item

/** What an item needs, and whether it's there. Empty when there's nothing to read or watch. */
export function materialsFor(item: MaterialItem, entry?: PracticeLogEntry, ctx: Context = {}): Material[] {
  const sheet: Material[] = item.sheetMusicUrl || entry?.sheetMusicUrl ? [{ kind: 'sheet', label: 'Sheet music', ready: true }] : [];
  const video: Material[] = ctx.video ? [{ kind: 'video', label: 'Video', ready: true }] : [];

  const tuneId = playerTuneId(item, entry) || listenTuneId(item);
  if (tuneId) {
    // A plan from before this check carries no facts: say nothing rather than guess
    const facts = ctx.tunes?.[tuneId];
    if (!facts) return sheet;
    const chart: Material[] = sheet.length ? sheet : [{ kind: 'sheet', label: 'Chord chart', ready: facts.chords }];
    return [...(listenTuneId(item) ? [] : chart), { kind: 'video', label: 'Recording', ready: facts.recording }];
  }

  if (itemCoach(item, entry) || itemNotation(item)) return [{ kind: 'notation', label: 'Notation', ready: true }, ...sheet, ...video];
  if (item.assignment) return [{ kind: 'notation', label: 'Notation', ready: false }];
  if (isRoutineId(item.notionId)) return []; // the fun ending, a drill: the card says it all
  if (sheet.length || video.length) return [...sheet, ...video];
  if (NEEDS_VIDEO.test(item.topic)) return [{ kind: 'video', label: 'Video', ready: false }];
  if (NEEDS_NOTHING.test(item.topic)) return [];
  return canAttachSheet(entry) ? [{ kind: 'sheet', label: 'Sheet music', ready: false }] : [];
}

export type CheckedPlan = { byItem: Record<string, Material[]>; missing: MissingMaterial[] };

/** The key a "Not needed" is remembered under. */
export const materialKey = (m: { notionId: string; kind: MaterialKind }) => `${m.notionId}:${m.kind}`;

/** Checks every item in the plan. `notNeeded`: what you said an item can do without. */
export function checkPlan(
  plan: { items: MaterialItem[]; log: PracticeLogEntry[]; weakestTopic?: string; youtube?: unknown; tunes?: TuneFacts },
  notNeeded: string[] = []
): CheckedPlan {
  const entries = new Map(plan.log.map(e => [e.id, e]));
  const byItem: CheckedPlan['byItem'] = {};
  const missing: MissingMaterial[] = [];
  for (const item of plan.items) {
    const entry = entries.get(item.notionId);
    const all = materialsFor(item, entry, { tunes: plan.tunes, video: !!plan.youtube && item.topic === plan.weakestTopic });
    const kept = all.filter(m => m.ready || !notNeeded.includes(materialKey({ notionId: item.notionId, kind: m.kind })));
    byItem[item.notionId] = kept;
    const tuneId = playerTuneId(item, entry) || listenTuneId(item);
    for (const m of kept.filter(m => !m.ready)) {
      missing.push({
        notionId: item.notionId,
        topic: item.topic,
        kind: m.kind,
        message: item.assignment ? 'No notation. Have your own sheet ready.' : `No ${m.label.toLowerCase()}`,
        fix: tuneId
          ? { type: 'tune', tuneId }
          : m.kind === 'video'
            ? { type: 'search', url: `https://www.youtube.com/results?search_query=${encodeURIComponent(`${shownTitle(item.topic)} ${horn().short} saxophone`)}` }
            : m.kind === 'sheet'
              ? { type: 'upload' }
              : null,
      });
    }
  }
  return { byItem, missing };
}

/** What the check needs to know about each tune. */
export function tuneFacts(tunes: Pick<Tune, 'id' | 'recordings' | 'chordChanges'>[]): TuneFacts {
  return Object.fromEntries(tunes.map(t => [t.id, { recording: t.recordings.some(r => !!r.youtubeId), chords: t.chordChanges.length > 0 }]));
}
