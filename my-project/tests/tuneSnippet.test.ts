// The snippet on a tune's cover: where in the recording it starts.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { snippetStart } from '@/lib/tuneSnippet';

test('snippet: starts just before the first head, past the intro', () => {
  const sections = [{ name: 'Intro', bar: 0 }, { name: 'Head 1', bar: 2 }, { name: 'Head 2', bar: 3 }];
  assert.equal(snippetStart({ bars: [10, 12, 14.6, 20], sections }), 13);
});

test('snippet: from the start when there is no head, or no timings', () => {
  assert.equal(snippetStart({ bars: [10, 12], sections: [{ name: 'Sax Solo', bar: 0 }] }), 0);
  assert.equal(snippetStart({ bars: [0.4], sections: [{ name: 'Head', bar: 0 }] }), 0);
  assert.equal(snippetStart({ bars: [10] }), 0);
  assert.equal(snippetStart(null), 0);
});
