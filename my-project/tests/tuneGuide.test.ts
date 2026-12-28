// The guided stages of a tune step: what each asks for, over which bars, at which speed.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { guideStages } from '@/lib/tuneGuide';

const spans = (rung: string, startBar: number, endBar: number) =>
  guideStages(rung, { startBar, endBar }).map(s => `${s.bars.startBar}-${s.bars.endBar} ${s.rate}`);

test('G1 · Sing and Melody by ear go from the whole part, through its halves, back to the whole', () => {
  assert.deepEqual(spans('sing', 9, 16), ['9-16 1', '9-12 1', '13-16 1', '9-16 1']);
  assert.deepEqual(spans('melody', 1, 8), ['1-8 1', '1-4 1', '1-4 0.5', '5-8 0.5', '1-8 1']);
});

test('G2 · odd and very short parts, and steps that are one task already', () => {
  assert.deepEqual(spans('sing', 1, 5), ['1-5 1', '1-3 1', '4-5 1', '1-5 1']);
  assert.deepEqual(spans('sing', 1, 2), ['1-2 1', '1-2 1']);
  assert.deepEqual(spans('melody', 1, 2), ['1-2 1', '1-2 1', '1-2 0.5', '1-2 1']);
  assert.deepEqual(guideStages('roots', { startBar: 1, endBar: 8 }), []);
  assert.deepEqual(guideStages('sing', null), []);
});
