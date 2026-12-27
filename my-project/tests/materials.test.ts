// The pre-session check: what each planned item needs, and what's missing.

import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { routine, routineId } from '@/lib/routine';
import { resetAll } from './fakes';
import { goals, plan } from './helpers';
import { canAttachSheet, checkPlan, materialKey, materialsFor, tuneFacts, type MaterialItem, type TuneFacts } from '@/lib/materials';
import { routineLogEntry } from '@/lib/routine';
import type { PracticeLogEntry } from '@/lib/notion';

beforeEach(() => resetAll());

const item = (topic: string, extra: Partial<MaterialItem> = {}): MaterialItem => ({ notionId: 'x', topic, isTechnique: true, ...extra });
const entry = (topic: string, extra: Partial<PracticeLogEntry> = {}): PracticeLogEntry => ({ ...routineLogEntry('x', topic), ...extra });
const show = (i: MaterialItem, e?: PracticeLogEntry, ctx?: Parameters<typeof materialsFor>[2]) =>
  materialsFor(i, e, ctx).map(m => `${m.label}: ${m.ready ? 'yes' : 'no'}`);

test('M1 · the app writes the notes: a concept item, a named scale, a teacher card', () => {
  assert.deepEqual(show(item('Major scale'), entry('Major scale', { concepts: ['major'], pattern: 'straight' })), ['Notation: yes']);
  assert.deepEqual(show(item('Dorian scale', { key: 'C' })), ['Notation: yes']);
  const card = { id: 'a', formula: '1 3 b5', shape: 'upDown' as const, howTo: [] };
  assert.deepEqual(show(item('Set', { notionId: 'routine:assignment:a:C', key: 'C', assignment: card })), ['Notation: yes']);
  assert.deepEqual(show(item('Etude', { notionId: 'routine:assignment:a:C', key: 'C', assignment: { ...card, formula: null } })), ['Notation: no']);
});

test("M2 · sheet music: asked for on a teacher's item only, and shown wherever there is one", () => {
  assert.deepEqual(show(item('Blues licks in F'), entry('Blues licks in F', { source: 'Teacher' })), ['Sheet music: no']);
  assert.deepEqual(show(item('Blues licks in F'), entry('Blues licks in F', { source: 'Me' })), []);
  assert.deepEqual(show(item('Guide tone exercise 4')), []);
  assert.deepEqual(show(item('Blues licks in F', { sheetMusicUrl: 'https://x/a.png' })), ['Sheet music: yes']);
  assert.deepEqual(show(item('Blues licks in F'), entry('Blues licks in F', { sheetMusicUrl: 'https://x/a.png' })), ['Sheet music: yes']);
});

test('M3 · video for what you learn by watching; nothing for sound work of your own; every warm-up has notes', () => {
  assert.deepEqual(show(item('Vibrato')), ['Video: no']);
  assert.deepEqual(show(item('Vibrato'), undefined, { video: true }), ['Video: yes']);
  assert.deepEqual(show(item('Long tones')), []);
  for (const ex of routine.warmup.pool) assert.deepEqual(show(item(ex.name, { notionId: routineId(ex.id), isTechnique: false })), ['Notation: yes']);
  assert.deepEqual(show(item('Fun ending: play something you know', { notionId: 'routine:fun-ending', isTechnique: false })), []);
});

test('M4 · tunes need a recording and chords; an old plan without the facts says nothing', () => {
  const e = entry('Airegin', { tune: 'airegin' });
  const facts = (recording: boolean, chords: boolean): TuneFacts => ({ airegin: { recording, chords } });
  assert.deepEqual(show(item('Airegin'), e, { tunes: facts(true, true) }), ['Chord chart: yes', 'Recording: yes']);
  assert.deepEqual(show(item('Airegin'), e, { tunes: facts(false, false) }), ['Chord chart: no', 'Recording: no']);
  assert.deepEqual(show(item('Airegin'), { ...e, sheetMusicUrl: 'https://x/a.png' }, { tunes: facts(true, false) }), ['Sheet music: yes', 'Recording: yes']);
  assert.deepEqual(show(item('Airegin'), e), []);
  assert.deepEqual(show(item('First look: Airegin', { notionId: 'routine:first-look-tune:airegin', isTechnique: false }), undefined, { tunes: facts(true, false) }), ['Recording: yes']);
});

test('M5 · each missing thing has its fix, and Not needed clears it', () => {
  const p = {
    items: [item('Blues licks', { notionId: 'a' }), item('Vibrato', { notionId: 'b' }), item('Airegin', { notionId: 'c' })],
    log: [entry('Blues licks', { id: 'a', source: 'Teacher' }), entry('Airegin', { id: 'c', tune: 'airegin' })],
    tunes: { airegin: { recording: false, chords: true } },
  };
  const { missing } = checkPlan(p);
  assert.deepEqual(missing.map(m => [m.notionId, m.message, m.fix?.type]), [
    ['a', 'No sheet music', 'upload'],
    ['b', 'No video', 'search'],
    ['c', 'No recording', 'tune'],
  ]);
  assert.deepEqual(checkPlan(p, [materialKey(missing[0])]).missing.map(m => m.notionId), ['b', 'c']);
});

test('M6 · tuneFacts reads recordings and chords', () => {
  assert.deepEqual(tuneFacts([{ id: 't', recordings: [], chordChanges: ['C:maj'] }]), { t: { recording: false, chords: true } });
});

test('M7 · real plans carry the tune facts, and an app-built skill session has nothing missing', async () => {
  await goals.add({ conceptId: 'major', label: 'Major scale in all 12 keys', finishPattern: 'straight' });
  const p = (await plan()) as unknown as Parameters<typeof checkPlan>[0] & { error?: string };
  assert.ok(p.tunes?.airegin.recording, p.error);
  assert.deepEqual(checkPlan(p).missing, []);
});

test('M8 · sheet music goes on a teacher\'s item or a song you added, nothing else', () => {
  const can = (extra: Partial<PracticeLogEntry>) => canAttachSheet(entry('x', extra));
  assert.equal(can({ source: 'Teacher' }), true);
  assert.equal(can({ source: 'Me', tune: 'airegin' }), true);
  assert.equal(can({ source: 'Me' }), false);
  assert.equal(can({ source: 'Coach', forTune: 'airegin' }), false);
  assert.equal(can({ id: 'starter:tune:airegin', source: 'Coach', tune: 'airegin' }), false);
  assert.equal(canAttachSheet(undefined), false);
});
