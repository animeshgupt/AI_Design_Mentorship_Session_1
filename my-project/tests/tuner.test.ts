// The warm-up's tuner: cents exact enough to trust, and a reading steady enough to read.
// Runs on made-up sax-like waves; no mic.

import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { detectPitch, hzToMidi, refinePitch } from '@/lib/pitch';
import { setPlayer, player } from '@/lib/player';
import { routine, routineId } from '@/lib/routine';
import { hasTuner, isInTune, Tuner, tuningText } from '@/lib/tuner';

afterEach(() => setPlayer(null));

const RATE = 48000;
const hz = (m: number) => 440 * 2 ** ((m - 69) / 12);

function saxWave(freq: number, amp = 0.3, noise = 0.01, n = 4096): Float32Array {
  const partials = [0.5, 1, 0.8, 0.6, 0.4, 0.3];
  let seed = 7;
  return Float32Array.from({ length: n }, (_, i) => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    const v = partials.reduce((sum, a, k) => sum + a * Math.sin((2 * Math.PI * freq * (k + 1) * i) / RATE + k), 0);
    return (amp * v) / 3 + noise * (seed / 0x7fffffff - 0.5);
  });
}

/** Feeds the tuner `ms` of a pitch (or silence) at 30 frames a second; returns what it shows. */
function player30() {
  const tuner = new Tuner();
  let now = 1000;
  return (midi: number | null, ms: number) => {
    let shown = null;
    for (const end = now + ms; now < end; now += 33) shown = tuner.push(midi === null ? null : hz(midi), now);
    return shown;
  };
}

test('cents are right to within 1 across the alto range, loud and very quiet', () => {
  for (let m = 49; m <= 81; m++) {
    for (const off of [-30, -7, 0, 4, 22]) {
      for (const [amp, noise] of [[0.3, 0.01], [0.02, 0.001]]) {
        const buf = saxWave(hz(m + off / 100), amp, noise);
        const f = detectPitch(buf, RATE, { minRms: 0.003, clarity: 0.85 });
        assert.ok(f, `heard nothing at MIDI ${m}, level ${amp}`);
        const cents = (hzToMidi(refinePitch(buf, RATE, f)) - m) * 100;
        assert.ok(Math.abs(cents - off) < 1, `MIDI ${m} ${off} cents: heard ${cents.toFixed(2)}`);
      }
    }
  }
});

test('names the written note for the horn you play', () => {
  assert.equal(player30()(69, 300)!.note, 'F#'); // concert A on alto
  setPlayer({ ...player(), instrument: 'tenor' });
  assert.equal(player30()(69, 300)!.note, 'B');
});

test('says flat, sharp or in tune', () => {
  assert.equal(tuningText(player30()(69.12, 600)!), '12 cents sharp');
  assert.equal(tuningText(player30()(68.8, 600)!), '20 cents flat');
  assert.equal(tuningText(player30()(69.04, 600)!), 'In tune');
  assert.ok(!isInTune({ note: 'A', cents: 5.6 }));
});

test('stays steady: short sounds, dropouts and octave slips change nothing', () => {
  const play = player30();
  assert.equal(play(83, 66), null); // a metronome click in silence
  assert.equal(play(69, 300)!.note, 'F#');
  assert.equal(play(83, 66)!.note, 'F#'); // and one during a note
  assert.equal(play(null, 200)!.note, 'F#');
  assert.equal(play(81, 300)!.note, 'F#');
  assert.equal(play(69.55, 300)!.note, 'F#'); // bent just past halfway
  assert.equal(play(71, 300)!.note, 'Ab');
  assert.equal(play(null, 600), null);
});

test('every warm-up gets the tuner, and so do long tones of your own; nothing else does', () => {
  const item = (topic: string, notionId = 'n1', isTechnique = true) => ({ topic, notionId, isTechnique });
  for (const ex of routine.warmup.pool) assert.ok(hasTuner(item(ex.name, routineId(ex.id), false)), ex.name);
  assert.ok(hasTuner(item('Long tones on low Bb')) && hasTuner(item('long-tone study')));
  assert.ok(!hasTuner(item('Major scales')) && !hasTuner(item('Autumn Leaves', 'n2', false)));
  assert.ok(!hasTuner({ ...item('1 b3 5', 'routine:assignment:a1:set'), part: 'technique' }));
});
