import test from 'node:test';
import assert from 'node:assert/strict';
import { tuneArtist, tunes, type Tune } from '../src/lib/tunes';

const rec = (artist: string) => ({ youtubeId: 'x', artist, annotated: false });
const art = { url: 'https://example.com/a.jpg', artist: 'Bill Evans Trio', album: 'Portrait in Jazz', source: 'itunes', confidence: 'exact' } as const;

test('a tune is listed under the artist on its cover, then its first recording with a name', () => {
  assert.equal(tuneArtist({ albumArt: art, recordings: [rec('Chet Baker')] }), 'Bill Evans Trio');
  assert.equal(tuneArtist({ recordings: [rec(''), rec('Chet Baker')] }), 'Chet Baker');
  assert.equal(tuneArtist({ recordings: [] }), 'Unknown artist');
});

test('every tune in the catalog has a cover and an artist', () => {
  const missing = tunes.filter((t: Tune) => !t.albumArt?.url || tuneArtist(t) === 'Unknown artist').map(t => t.id);
  assert.deepEqual(missing, []);
});
