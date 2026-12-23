// A stand-in for Supabase, so `npm run e2e` works with no account, no network and no real data.
// It only knows what the tests need: signing in, the invite list, and the `people` and `goals`
// tables, handed out by the same rule as the real database (your own rows only).
// Playwright starts it next to the dev server (playwright.config.ts).

import { createServer } from 'node:http';
import { generateKeyPairSync, sign, randomUUID } from 'node:crypto';

const PORT = Number(process.env.FAKE_SUPABASE_PORT ?? 3101);
const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'fake', alg: 'ES256', use: 'sig' };

const PEOPLE = [
  { id: '00000000-0000-4000-8000-00000000000a', email: 'test@example.com', name: 'Test Player', is_owner: true },
  { id: '00000000-0000-4000-8000-00000000000b', email: 'friend@example.com', name: 'Friend Player', is_owner: false },
];
const PROFILE = { instrument: 'alto', lesson_day: 4, lesson_time: '17:00:00', time_zone: 'America/Chicago' };
PEOPLE.forEach(p => Object.assign(p, PROFILE));
// Signed in for the first time: no profile yet. Saving one lasts until this server stops, so each
// test that needs a newcomer uses its own
for (const n of [1, 2, 3, 4]) {
  PEOPLE.push({ id: `00000000-0000-4000-8000-0000000000f${n}`, email: `new${n}@example.com`, name: 'New Player', is_owner: false, instrument: null, lesson_day: null, lesson_time: null, time_zone: null });
}
const GOALS = [
  { id: 'g-a', owner: PEOPLE[0].id, title: '', topic_ids: [], target_date: null, created_at: '2026-01-01T00:00:00Z', kind: 'tune', tune_id: 'autumn-leaves', label: 'Only for Test Player', status: 'active', position: 0 },
];

const b64 = v => Buffer.from(typeof v === 'string' ? v : JSON.stringify(v)).toString('base64url');
function session(person, lifetime = 3600) {
  const now = Math.floor(Date.now() / 1000);
  const body = `${b64({ alg: 'ES256', typ: 'JWT', kid: 'fake' })}.${b64({ sub: person.id, email: person.email, role: 'authenticated', aud: 'authenticated', iat: now, exp: now + lifetime, session_id: randomUUID() })}`;
  const signature = sign('sha256', Buffer.from(body), { key: privateKey, dsaEncoding: 'ieee-p1363' }).toString('base64url');
  return {
    access_token: `${body}.${signature}`,
    refresh_token: `refresh-${person.id}`,
    token_type: 'bearer',
    expires_in: lifetime,
    expires_at: now + lifetime,
    user: { id: person.id, email: person.email, aud: 'authenticated', app_metadata: { provider: 'google' }, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' },
  };
}

createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : {};
  const json = (status, data) => res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(data));

  if (url.pathname === '/auth/v1/.well-known/jwks.json') return json(200, { keys: [jwk] });
  if (url.pathname === '/auth/v1/logout') return res.writeHead(204).end();

  // Google's account picker: two people, one who isn't invited, and Cancel
  if (url.pathname === '/auth/v1/authorize') {
    const back = url.searchParams.get('redirect_to');
    const link = (label, params) => `<p><a href="${back}?${new URLSearchParams(params)}">${label}</a></p>`;
    return res.writeHead(200, { 'Content-Type': 'text/html' }).end(
      `<title>Choose an account</title><h1>Choose an account</h1>` +
        PEOPLE.slice(0, 2).map(p => link(p.email, { code: p.email })).join('') +
        link('stranger@example.com', { error: 'server_error', error_code: 'unexpected_failure', error_description: 'Database error saving new user' }) +
        link('Cancel', { error: 'access_denied', error_description: 'The user denied the request' })
    );
  }
  if (url.pathname === '/auth/v1/token') {
    const grant = url.searchParams.get('grant_type');
    const person = PEOPLE.find(p => p.email === (body.email ?? body.auth_code) || body.refresh_token === `refresh-${p.id}`);
    if (!person || (grant === 'password' && !['e2e-password', 'e2e-expiring'].includes(body.password)) || (grant === 'pkce' && !body.code_verifier)) {
      return json(400, { code: 'invalid_credentials', message: 'Invalid login credentials' });
    }
    return json(200, session(person, body.password === 'e2e-expiring' ? 30 : 3600));
  }

  // Tables, as the signed-in person
  const claims = /^Bearer [^.]+\.([^.]+)\./.exec(req.headers.authorization ?? '');
  const me = claims ? JSON.parse(Buffer.from(claims[1], 'base64url').toString()).sub : null;
  if (url.pathname.startsWith('/rest/v1/')) {
    if (!me) return json(401, { code: '42501', message: 'permission denied' });
    const table = url.pathname.slice('/rest/v1/'.length);
    if (table === 'people') {
      const mine = PEOPLE.filter(p => p.id === me);
      if (req.method === 'PATCH') {
        mine.forEach(p => Object.assign(p, body));
        return res.writeHead(204).end();
      }
      return json(200, mine.map(({ email, ...row }) => row));
    }
    if (table === 'goals') return json(200, GOALS.filter(g => g.owner === me));
    return json(200, []);
  }
  json(404, { message: `The fake Supabase doesn't know ${req.method} ${url.pathname}` });
}).listen(PORT);
