// Canned data for the end-to-end tests. Shapes match what the real API routes return, and the
// quiz cards and tunes are built with the app's own code, so a change to a card or a tune breaks
// the test the same way it would break the app.

import { buildCard, generalKeys, type QuizCard } from '@/lib/quiz';
import { tunes as catalog, type Tune } from '@/lib/tunes';
import type { PracticeLogEntry } from '@/lib/notion';
import type { GoalProgress } from '@/lib/goals';
import { normalizeDraft, type AssignmentDraft } from '@/lib/assignments';

export function todayKey(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function daysAgoKey(n: number): string {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return todayKey(d);
}

export function logEntry(id: string, topic: string, extra: Partial<PracticeLogEntry> = {}): PracticeLogEntry {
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
    concepts: [],
    pattern: '',
    source: 'Me',
    tune: '',
    forTune: '',
    createdAt: new Date().toISOString(),
    ...extra,
  };
}

/** A few practice items, as the Notion Practice Log would hold them. */
export function sampleLog(): PracticeLogEntry[] {
  return [
    logEntry('item-long-tones', 'Long tones', { timesPracticed: 4, totalMinutes: 40, lastPracticed: daysAgoKey(2), selfRating: 3 }),
    logEntry('item-major-scales', 'Major scales – all 12 keys', { timesPracticed: 2, totalMinutes: 30, lastPracticed: daysAgoKey(3), selfRating: 2 }),
    logEntry('item-blues-licks', 'Blues licks in F', { timesPracticed: 1, totalMinutes: 10, lastPracticed: daysAgoKey(5), selfRating: 4 }),
  ];
}

export type BriefItem = {
  notionId: string;
  topic: string;
  minutes: number;
  why: string;
  isTechnique: boolean;
  part?: 'warmup' | 'technique' | 'new' | 'fun';
};

/** Today's plan, as /api/generate-brief returns it. */
export function sampleBrief(log: PracticeLogEntry[]) {
  const items: BriefItem[] = [
    { notionId: 'item-long-tones', topic: 'Long tones', minutes: 5, why: 'Warm up the sound', isTechnique: false, part: 'warmup' },
    { notionId: 'item-major-scales', topic: 'Major scales – all 12 keys', minutes: 10, why: 'Lowest rating lately', isTechnique: true, part: 'technique' },
    { notionId: 'item-blues-licks', topic: 'Blues licks in F', minutes: 5, why: 'Something fun to finish', isTechnique: false, part: 'fun' },
  ];
  return {
    items,
    totalMinutes: items.reduce((s, i) => s + i.minutes, 0),
    weakestTopic: 'Major scales – all 12 keys',
    youtube: null,
    log,
    repeatWarning: false,
    coach: null,
    goalCheck: [],
  };
}

export function sampleGoal(extra: Partial<GoalProgress> = {}): GoalProgress {
  return {
    id: 'goal-1',
    kind: 'skill',
    tuneId: null,
    conceptId: null,
    label: 'Major scales in all 12 keys',
    status: 'active',
    position: 0,
    targetDate: null,
    finishedAt: null,
    createdAt: new Date().toISOString(),
    finishPattern: null,
    newKeys: 2,
    rampStreak: 0,
    nextStep: null,
    stepsDone: 0,
    stepsTotal: 0,
    itemIds: ['item-major-scales'],
    sessionsInWindow: 2,
    windowDays: 14,
    avgRating: 2,
    lastPracticed: daysAgoKey(3),
    ...extra,
  };
}

/** Five quiz cards from the app's own card builder (notation questions: no audio needed). */
export function sampleQuizCards(n = 5): QuizCard[] {
  return generalKeys('notation')
    .filter(k => k.startsWith('note:'))
    .slice(0, n)
    .map(k => buildCard(k)!)
    .filter(Boolean);
}

/** A handful of real catalog tunes (no network art needed: tests block outside requests). */
export function sampleTunes(n = 6): Tune[] {
  return catalog.slice(0, n);
}

/** What the coach (Claude) hands back for "1 3 b5 6 b7 in all keys", put through the app's own checks. */
export function sampleDraft(raw = '1 3 b5 6 b7 in all keys'): AssignmentDraft {
  return normalizeDraft(
    { title: '1 3 b5 6 b7', understood: 'Play 1, 3, flat 5, 6 and flat 7 up and back down in every key.', formula: '1 3 b5 6 b7', allKeys: true, split: 'spread', minutesPerKey: 3, howTo: ['Slowly, with the metronome'] },
    raw,
    todayKey()
  );
}
