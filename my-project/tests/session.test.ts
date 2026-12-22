// Accounts: reading the session cookie, staying on this site after sign-in, and scheduled work
// being limited to one person. The database's own rules are in supabase/migrations/20261224_people.sql.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stringToBase64URL } from '@supabase/ssr';
import { accessTokenFrom, safeEqual, safeNext, SESSION_COOKIE } from '@/lib/session';
import { limitToPerson } from '@/lib/supabase';

const ME = '00000000-0000-4000-8000-00000000000a';

test('the access token is read from the cookie, whole or split in parts', async () => {
  const value = 'base64-' + stringToBase64URL(JSON.stringify({ access_token: 'tok', refresh_token: 'r' }));
  const from = (jar: Record<string, string>) => accessTokenFrom(n => jar[n]);
  assert.equal(await from({ [SESSION_COOKIE]: value }), 'tok');
  assert.equal(await from({ [`${SESSION_COOKIE}.0`]: value.slice(0, 20), [`${SESSION_COOKIE}.1`]: value.slice(20) }), 'tok');
  assert.equal(await from({}), null);
  assert.equal(await from({ [SESSION_COOKIE]: 'nonsense' }), null);
  assert.equal(await from({ [SESSION_COOKIE]: 'base64-' + stringToBase64URL('{}') }), null);
});

test('after sign-in you only ever go to a page on this site', () => {
  assert.equal(safeNext('/?view=tunes'), '/?view=tunes');
  for (const bad of ['https://example.com', '//example.com', '/\\example.com', '/\t/example.com', '', null, undefined]) assert.equal(safeNext(bad), '/');
});

test('safeEqual compares whole strings', () => {
  assert.equal(safeEqual('abc', 'abc'), true);
  assert.equal(safeEqual('abc', 'abd'), false);
  assert.equal(safeEqual('abc', 'abcd'), false);
});

test('scheduled work reads, changes and deletes only one person\'s rows', () => {
  for (const method of [undefined, 'GET', 'HEAD', 'PATCH', 'DELETE']) {
    const { url } = limitToPerson(new URL('http://db.test/rest/v1/goals?select=*&status=eq.active'), { method }, ME);
    assert.equal(url.searchParams.get('owner'), `eq.${ME}`, method);
    assert.equal(url.searchParams.get('status'), 'eq.active');
  }
});

test('scheduled work adds rows as that person, whatever the row says', () => {
  const one = limitToPerson(new URL('http://db.test/rest/v1/weekly_reviews'), { method: 'POST', body: '{"id":"x","owner":"someone-else"}' }, ME);
  assert.deepEqual(JSON.parse(String(one.init.body)), { id: 'x', owner: ME });
  const many = limitToPerson(new URL('http://db.test/rest/v1/coach_decisions?columns=%22id%22'), { method: 'POST', body: '[{"id":"x"},{"id":"y"}]' }, ME);
  assert.deepEqual(JSON.parse(String(many.init.body)), [{ id: 'x', owner: ME }, { id: 'y', owner: ME }]);
  assert.equal(many.url.searchParams.get('columns'), '"id","owner"');
});

test('scheduled work refuses what it cannot limit', () => {
  const refuse = (path: string, init: RequestInit) => assert.throws(() => limitToPerson(new URL(`http://db.test${path}`), init, ME));
  refuse('/rest/v1/rpc/anything', { method: 'POST', body: '{}' });
  refuse('/storage/v1/object/Recordings/x', { method: 'GET' });
  refuse('/rest/v1/goals', { method: 'POST', body: '{}', headers: { Prefer: 'resolution=merge-duplicates' } });
});
