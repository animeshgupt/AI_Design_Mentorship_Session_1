// Keeping the melodies you had written out: /api/tunes/melody and the tune_melodies table.

import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { NextRequest } from 'next/server';
import { DELETE, GET, PUT } from '@/app/api/tunes/melody/route';
import { resetDb, rows } from './fakes';

const url = 'http://app.test/api/tunes/melody';
const send = (method: string, body: unknown) => new NextRequest(url, { method, body: JSON.stringify(body) });
const load = async (id: string) => (await GET(new NextRequest(`${url}?youtubeId=${id}`))).json();
const notes = [{ at: -0.5, beats: 0.5, midi: 65 }, { at: 0, beats: 2, midi: 68 }];
const melody = { tuneId: 'airegin', youtubeId: 'abc_DEF-123', startBar: 0, notes };

beforeEach(() => resetDb());

test('TM1 · a melody is kept per recording and chorus, and saving again replaces it', async () => {
  assert.deepEqual(await load('abc_DEF-123'), { melodies: [] });
  assert.equal((await PUT(send('PUT', melody))).status, 200);
  assert.equal((await PUT(send('PUT', { ...melody, startBar: 36 }))).status, 200);
  assert.equal((await PUT(send('PUT', { ...melody, notes: notes.slice(1) }))).status, 200);
  assert.equal(rows('tune_melodies').length, 2);
  assert.deepEqual(await load('abc_DEF-123'), { melodies: [{ startBar: 0, notes: notes.slice(1) }, { startBar: 36, notes }] });
  assert.deepEqual(await load('another'), { melodies: [] });
});

test('TM2 · deleting takes only that chorus', async () => {
  await PUT(send('PUT', melody));
  await PUT(send('PUT', { ...melody, startBar: 36 }));
  assert.equal((await DELETE(send('DELETE', { youtubeId: melody.youtubeId, startBar: 0 }))).status, 200);
  assert.deepEqual((await load(melody.youtubeId)).melodies.map((m: { startBar: number }) => m.startBar), [36]);
});

test('TM3 · bad input is refused and nothing is saved', async () => {
  for (const bad of [{ youtubeId: 'a b' }, { startBar: -1 }, { startBar: 1.5 }, { tuneId: '' }, { notes: 'x' }, { notes: [null] }, { notes: [{ at: 0, beats: 0, midi: 60 }] }, { notes: [{ at: 0, beats: 1, midi: 200 }] }])
    assert.equal((await PUT(send('PUT', { ...melody, ...bad }))).status, 400, JSON.stringify(bad));
  assert.equal((await DELETE(send('DELETE', {}))).status, 400);
  assert.equal(rows('tune_melodies').length, 0);
});

test('TM4 · a database that fails is an error, not an empty list', async () => {
  resetDb({ missing: ['tune_melodies'] });
  assert.equal((await GET(new NextRequest(`${url}?youtubeId=abc`))).status, 500);
  assert.equal((await PUT(send('PUT', melody))).status, 500);
});
