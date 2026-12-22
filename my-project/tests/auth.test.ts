// A. The password gate: the cookie holds a signed token (not the password), and repeated
// wrong guesses from one address get locked out.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clearFailures, isValidSession, lockedFor, recordFailure, safeEqual, sessionToken } from '@/lib/auth';

test('the session token is not the password and is stable for the same password', async () => {
  const t = await sessionToken('swing123');
  assert.notEqual(t, 'swing123');
  assert.match(t, /^[0-9a-f]{64}$/);
  assert.equal(t, await sessionToken('swing123'));
  assert.notEqual(t, await sessionToken('swing124'));
});

test('only the token for the current password opens the app', async () => {
  const t = await sessionToken('swing123');
  assert.equal(await isValidSession(t, 'swing123'), true);
  assert.equal(await isValidSession('swing123', 'swing123'), false, 'an old cookie holding the raw password no longer works');
  assert.equal(await isValidSession(t, 'changed'), false, 'changing APP_PASSWORD signs everyone out');
  assert.equal(await isValidSession(undefined, 'swing123'), false);
  assert.equal(await isValidSession(t, undefined), false);
});

test('safeEqual compares whole strings', () => {
  assert.equal(safeEqual('abc', 'abc'), true);
  assert.equal(safeEqual('abc', 'abd'), false);
  assert.equal(safeEqual('abc', 'abcd'), false);
  assert.equal(safeEqual('', ''), true);
});

test('five wrong guesses lock an address for the rest of 15 minutes, others unaffected', () => {
  const ip = '203.0.113.7';
  clearFailures(ip);
  const t0 = 1_000_000;
  for (let i = 0; i < 4; i++) recordFailure(ip, t0);
  assert.equal(lockedFor(ip, t0), 0);
  recordFailure(ip, t0);
  assert.equal(lockedFor(ip, t0 + 60_000), 14 * 60);
  assert.equal(lockedFor('198.51.100.1', t0), 0);
  assert.equal(lockedFor(ip, t0 + 15 * 60_000), 0, 'the lock ends with the window');
});
