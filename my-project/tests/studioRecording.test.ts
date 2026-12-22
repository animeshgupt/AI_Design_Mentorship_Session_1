// Studio recordings: which YouTube result is the studio take of a tune, and when a video looks live.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { looksLive, pickStudio } from '@/lib/studioRecording';

const hit = (videoId: string, title: string, channelTitle: string) => ({ id: { videoId }, snippet: { title, channelTitle } });

test('S1 · the studio pick is a Topic upload naming the tune and the artist, never the same video', () => {
  const items = [
    hit('live0000001', 'Joe Henderson - Recordame (Live in Montreux)', 'Jazz Archive'),
    hit('same0000001', 'Recordame', 'Joe Henderson - Topic'),
    hit('other000001', 'Recordame', 'Some Big Band - Topic'),
    hit('studio00001', 'Recordame (Remastered)', 'Joe Henderson - Topic'),
  ];
  assert.equal(pickStudio(items, 'Recordame', 'Joe Henderson', 'same0000001')?.id, 'studio00001');
  assert.equal(pickStudio(items, 'Blue Bossa', 'Joe Henderson', ''), null, 'another tune is no match');
  assert.equal(pickStudio(items.slice(0, 1), 'Recordame', 'Joe Henderson', ''), null, 'only label uploads count');
});

test('S2 · live takes, lessons and play-alongs look live; a label upload never does', () => {
  assert.equal(looksLive({ id: 'x', title: 'Recordame - Live at the Village Vanguard', channel: 'JazzTV' }), true);
  assert.equal(looksLive({ id: 'x', title: 'Autumn Leaves play-along', channel: 'Aebersold' }), true);
  assert.equal(looksLive({ id: 'x', title: 'Recordame', channel: 'Joe Henderson - Topic' }), false);
  assert.equal(looksLive({ id: 'x', title: 'Joe Henderson - Recordame', channel: 'jazzfan' }), false);
});
