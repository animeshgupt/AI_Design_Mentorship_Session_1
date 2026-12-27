// Titles, drills and the recording you play along with are all in one key.

import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fetchPracticeLog, updatePracticeItem } from '@/lib/notion';
import { shownTitle, writtenKeyName } from '@/lib/notation';
import { patternSession, tuneKeyOf } from '@/lib/patternCoach';
import { matchRecording } from '@/lib/recordingKey';
import { tunePrep } from '@/lib/tunePrep';
import { getTune, tunes, writtenKey, type Tune } from '@/lib/tunes';
import { itemById, practiceItem, resetDb } from './fakes';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
afterEach(() => resetDb());

/** How the recording the player opens with sits against the catalog, or null without timings. */
function match(tune: Tune) {
  const recording = tune.recordings.find(r => r.annotated);
  if (!recording || !tune.chordChanges.length) return null;
  const file = path.join(root, `data/tunes/timings/${recording.youtubeId}.json`);
  if (!fs.existsSync(file)) return null;
  const t = JSON.parse(fs.readFileSync(file, 'utf8')) as { sections: { name: string; bar: number }[]; chords: string[] };
  const from = (t.sections.find(s => /head/i.test(s.name)) ?? t.sections[0])?.bar ?? 0;
  return matchRecording(tune.chordChanges, tune.chordChanges.map((_, i) => t.chords[from + i] ?? ''));
}

// The chords line up too poorly to say which key these recordings are in: check them by ear
const UNSURE = ['alice-in-wonderland', 'desafinado', 'embraceable-you', 'i-gotta-right-to-sing-the-blues', 'polka-dots-and-moonbeams', 'wave'];

test('K1 · every tune is in the key of the recording the player opens with', () => {
  const off = tunes.filter(t => (match(t)?.shift ?? 0) !== 0).map(t => t.id);
  assert.deepEqual(off.sort(), UNSURE);
  for (const id of UNSURE) assert.ok(match(getTune(id)!)!.fit < 0.5, id);
});

test('K1b · the head starts on the right bar, so loops and the chart are not one bar late', () => {
  const off: string[] = [];
  for (const t of tunes.filter(x => x.chordChanges.length))
    for (const r of t.recordings.filter(x => x.annotated)) {
      const file = path.join(root, `data/tunes/timings/${r.youtubeId}.json`);
      if (!fs.existsSync(file)) continue;
      const d = JSON.parse(fs.readFileSync(file, 'utf8')) as { sections: { name: string; bar: number }[]; chords: string[] };
      const from = (d.sections.find(s => /head/i.test(s.name)) ?? d.sections[0])?.bar ?? 0;
      const m = matchRecording(t.chordChanges, t.chordChanges.map((_, i) => d.chords[from + i] ?? ''));
      if (m.offset && m.fit >= 0.7) off.push(`${t.id} ${r.youtubeId} ${m.offset} ${m.fit}`);
    }
  assert.deepEqual(off, []);
});

test('K2 · title, first drill key and recording agree', () => {
  const onAlto = { 'autumn-leaves': 'E minor', 'all-the-things-you-are': 'F major', recordame: 'F# minor' };
  for (const [id, key] of Object.entries(onAlto)) {
    const tune = getTune(id)!;
    const minor = key.endsWith('minor');
    assert.equal(writtenKey(tune.concertKey), key);
    assert.equal(match(tune)?.shift ?? 0, 0, id); // Recordame's recording has no timings
    const home = tunePrep(tune).suggestions.find(s => shownTitle(s.topic) === `${key} II–V–I – ${tune.title}`);
    assert.ok(home, `${id}: a II–V–I in the home key`);
    const guides = `Guide tones (3rds and 7ths) through the changes – ${tune.title}`;
    for (const topic of [home.topic, guides]) {
      const first = tuneKeyOf({ topic, forTune: id }, minor, tune);
      assert.equal(writtenKeyName(patternSession([], { pattern: 'chord-tones', first }).newKeys[0], minor), key.split(' ')[0], topic);
    }
  }
});

test('K3 · Autumn Leaves items made in the old key read in the new one, and their rows stay as they are', async () => {
  const old = ['E minor II–V–I', 'G major II–V–I', 'E aeolian scale', 'C major scale'].map(t => `${t} – Autumn Leaves`);
  const ids = old.map(topic => practiceItem({ topic, tune: 'for:autumn-leaves' }));
  const log = await fetchPracticeLog();
  assert.deepEqual(log.map(e => shownTitle(e.topic)), ['E minor II–V–I', 'G major II–V–I', 'E aeolian scale', 'C major scale'].map(t => `${t} – Autumn Leaves`));
  const suggested = tunePrep(getTune('autumn-leaves')!).suggestions.map(s => s.topic);
  for (const e of log) assert.ok(suggested.includes(e.topic), `${e.topic} is one of the tune's own suggestions`);
  await updatePracticeItem(ids[0], { topic: log[0].topic, notes: 'Slowly' });
  assert.deepEqual(ids.map(id => itemById(id)!.topic), old);
  assert.equal(itemById(ids[0])!.notes, 'Slowly');
  // A title you did change is saved
  await updatePracticeItem(ids[0], { topic: 'My II–V–I' });
  assert.equal(itemById(ids[0])!.topic, 'My II–V–I');
});
