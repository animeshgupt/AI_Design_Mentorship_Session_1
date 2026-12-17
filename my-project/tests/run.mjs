// Runs the tests in tests/*.test.ts with Node's own test runner, no extra packages:
//   npm test                 every test file
//   npm test -- goals        only files whose name contains "goals"
// Nothing here can reach your real Supabase, Notion or Claude: the env points at fake hosts,
// and tests/fakes.ts serves every call from memory (any other network call throws).

import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(path.join(root, 'package.json'));

// Fake credentials and hosts: a call that slipped past the fakes would fail, not touch real data
Object.assign(process.env, {
  NEXT_PUBLIC_SUPABASE_URL: 'http://supabase.test',
  SUPABASE_SERVICE_ROLE_KEY: 'test',
  NOTION_API_KEY: 'test',
  NOTION_DATABASE_ID: 'test-db',
  ANTHROPIC_API_KEY: 'test',
  YOUTUBE_API_KEY: 'test',
});

// Tunes you add live in data/tunes/added.json under the working folder: run from a scratch
// folder with test tunes (one with no chords) so your own file is never read or written
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'jazz-coach-tests-'));
fs.mkdirSync(path.join(work, 'data/tunes'), { recursive: true });
fs.copyFileSync(path.join(root, 'tests/fixtures/added.json'), path.join(work, 'data/tunes/added.json'));
process.chdir(work);

const { createJiti } = await import(require.resolve('jiti'));
const jiti = createJiti(import.meta.url, { alias: { '@': path.join(root, 'src') } });

// The Notion client fetches with node-fetch: swap it for the fake before the client loads
const fakes = await jiti.import(path.join(root, 'tests/fakes.ts'));
const notionDir = path.dirname(require.resolve('@notionhq/client/package.json'));
const nodeFetchPath = createRequire(path.join(notionDir, 'package.json')).resolve('node-fetch');
require.cache[nodeFetchPath] = { id: nodeFetchPath, filename: nodeFetchPath, loaded: true, exports: Object.assign(fakes.notionFetch, { default: fakes.notionFetch }) };
fakes.installFakes();

const only = process.argv[2];
const files = fs
  .readdirSync(path.join(root, 'tests'))
  .filter(f => f.endsWith('.test.ts') && (!only || f.includes(only)))
  .sort();
for (const f of files) await jiti.import(path.join(root, 'tests', f));
