// One-off import: merge the JAAH dataset (Jazz Audio-Aligned Harmony, MTG, CC BY-NC-SA 4.0,
// https://github.com/MTG/JAAH) into data/tunes/tunes.json.
//
//   node scripts/import-jaah.mjs <path to JAAH clone> <cache.json>
//
// For each JAAH recording it:
// - maps the per-bar chord annotations to the catalog's chord format and keeps the parts
//   (Intro, Head, solos…) as timed sections;
// - merges by title: a tune already in the catalog gets JAAH as an extra recording, and
//   several JAAH takes of one tune become one tune;
// - looks the recording up on MusicBrainz (year → era, release → Cover Art Archive cover,
//   iTunes as a fallback), 1 request per second;
// - finds the matching YouTube upload from YouTube's search page, preferring one whose length
//   is within 3 s of the annotated audio. Only those are marked annotated (timings line up).
// Network answers are cached in <cache.json>, so the script can be re-run cheaply.
// Run once, then check the printed report by hand; overrides go in COVER_OVERRIDES below.

import fs from 'node:fs';
import path from 'node:path';

const [jaahDir, cachePath] = process.argv.slice(2);
if (!jaahDir || !cachePath) {
  console.error('usage: node scripts/import-jaah.mjs <JAAH dir> <cache.json>');
  process.exit(1);
}
const TUNES = path.resolve('data/tunes/tunes.json');
const UA = 'jazz-practice-coach/0.1 (personal, non-commercial)';
const BROWSER_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131 Safari/537.36';
const DURATION_TOLERANCE = 3; // seconds

const cache = fs.existsSync(cachePath) ? JSON.parse(fs.readFileSync(cachePath, 'utf8')) : {};
const saveCache = () => fs.writeFileSync(cachePath, JSON.stringify(cache, null, 1));
const sleep = ms => new Promise(r => setTimeout(r, ms));

let lastCall = 0;
async function throttled(url, opts = {}, gapMs = 1100) {
  const wait = lastCall + gapMs - Date.now();
  if (wait > 0) await sleep(wait);
  lastCall = Date.now();
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const res = await fetch(url, opts);
      if (res.status === 503 || res.status === 429) {
        await sleep(2000 * (attempt + 1));
        continue;
      }
      return res;
    } catch {
      await sleep(2000 * (attempt + 1));
    }
  }
  return null;
}

async function cached(key, fn) {
  if (key in cache) return cache[key];
  const value = await fn();
  cache[key] = value;
  saveCache();
  return value;
}

// ---------- text helpers ----------
const fold = s => (s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const normTitle = s =>
  fold(s)
    .replace(/['’.]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/^the /, '')
    .trim();
const slug = s => fold(s).replace(/['’]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

// "Coleman Hawkins and His Orchestra" → "Coleman Hawkins"; "Stan Getz; João Gilberto" → "Stan Getz";
// "Thelonious Monk Quartet" → "Thelonious Monk"
const ARTIST_ALIAS = { 'quintette du hot club de france': 'Django Reinhardt' };
function leadArtist(artist) {
  const lead = artist
    .split(/;|,| & | with /)[0]
    .replace(/\s+(and|&) (his|her|the) .*$/i, '')
    .replace(/['’]s .*$/i, '')
    .replace(/\s+(trio|quartet|quintet|sextet|septet|octet|nonet|orchestra|band|all[- ]stars|jazzmen)$/i, '')
    .trim();
  return ARTIST_ALIAS[fold(lead)] ?? lead;
}

// JAAH titles sometimes carry take/credit notes: "Crazeology (take 4)", "… (feat. Charlie Christian)"
const cleanTitle = t =>
  t
    .replace(/\s*\((?:take|feat|composite|part|abridged|single|alternate|version)[^)]*\)/gi, '')
    .replace(/\s*\[[^\]]*\]/g, '')
    .trim();
const surname = artist => fold(leadArtist(artist)).split(/\s+/).filter(Boolean).at(-1) ?? '';

// ---------- chords ----------
// JAAH writes each chorus as "|F:7 |Bb:7 |…|", one or more chords per bar. The catalog keeps
// one string per bar with one token per beat ("A:min7 % D:7 %") where the split is even.
function barsOf(chorus) {
  return chorus
    .split('|')
    .map(b => b.trim())
    .filter(Boolean);
}
function toBeats(bar, beatsPerBar) {
  const tokens = bar.split(/\s+/).filter(Boolean);
  if (beatsPerBar % tokens.length !== 0) return tokens.join(' ');
  const span = beatsPerBar / tokens.length;
  const out = [];
  for (const t of tokens) {
    out.push(out.length && out.at(-1) !== '%' && lastChord(out) === t ? '%' : t);
    for (let i = 1; i < span; i++) out.push('%');
  }
  return out.join(' ');
}
function lastChord(out) {
  for (let i = out.length - 1; i >= 0; i--) if (out[i] !== '%') return out[i];
  return null;
}

// The tune's changes: one pass through the form, from the first head-like part (else the
// longest). JAAH splits a part into its form sections ("Head - AABA" = four 8-bar strings),
// so the whole part is one chorus.
function headChanges(file) {
  const beatsPerBar = Number((file.metre ?? '4/4').split('/')[0]) || 4;
  const length = p => (p.chords ?? []).flatMap(barsOf).length;
  // A part named Head, else the longest ensemble/theme part, else the longest part (never a coda)
  const usable = file.parts.filter(p => p.chords?.length && !/coda|intro|outro|interlude|break/i.test(p.name));
  const longest = list => [...list].sort((a, b) => length(b) - length(a))[0];
  const part =
    usable.find(p => /^head/i.test(p.name.trim())) ??
    longest(usable.filter(p => /^(theme|ensemble)/i.test(p.name.trim()))) ??
    longest(usable.length ? usable : file.parts);
  return (part?.chords ?? []).flatMap(barsOf).map(b => toBeats(b, beatsPerBar));
}

// Same detector as the JSIR import: ii–V–I in major and minor, from the chord sequence.
const PC = { C: 0, 'C#': 1, Db: 1, D: 2, 'D#': 3, Eb: 3, E: 4, Fb: 4, 'E#': 5, F: 5, 'F#': 6, Gb: 6, G: 7, 'G#': 8, Ab: 8, A: 9, 'A#': 10, Bb: 10, B: 11, Cb: 11, 'B#': 0 };
function parseChord(token) {
  const [root, quality = 'maj'] = token.split(':');
  return PC[root] === undefined ? null : [PC[root], quality];
}
function detectConcepts(changes, file) {
  const seq = [];
  for (const bar of changes)
    for (const t of bar.split(/\s+/)) {
      if (t === '%' || !t) continue;
      const p = parseChord(t);
      if (p && !(seq.length && seq.at(-1)[0] === p[0] && seq.at(-1)[1] === p[1])) seq.push(p);
    }
  const found = new Set();
  for (let i = 0; i + 2 < seq.length; i++) {
    const [a, b, c] = [seq[i], seq[i + 1], seq[i + 2]];
    if ((b[0] - a[0] + 12) % 12 === 5 && (c[0] - b[0] + 12) % 12 === 5 && b[1].startsWith('7')) {
      if (a[1].startsWith('min7') && /^(maj|6)/.test(c[1])) found.add('ii-v-i-major');
      if (a[1].startsWith('hdim') && c[1].startsWith('min')) found.add('ii-v-i-minor');
    }
  }
  if (file.parts.some(p => /blues/i.test(p.name))) found.add('jazz-blues');
  return [...found];
}

// Rhythm-changes tunes and other forms the chord detector can't name.
const EXTRA_CONCEPTS = {
  'lester-leaps-in': ['rhythm-changes-a'],
  'shaw-nuff': ['rhythm-changes-a'],
  crazeology: ['rhythm-changes-a'],
  'i-got-rhythm': ['rhythm-changes-a'],
};

function keyOf(raw) {
  const m = /^([A-G][#b]?)(?::| )?(maj|major|min|minor)?$/.exec((raw ?? '').trim());
  if (!m) return null;
  return `${m[1]} ${/^min/.test(m[2] ?? '') ? 'minor' : 'major'}`;
}

function tempoClass(file) {
  const beats = file.parts.flatMap(p => p.beats ?? []);
  const gaps = beats.slice(1).map((b, i) => b - beats[i]).filter(g => g > 0.1 && g < 2);
  if (!gaps.length) return null;
  gaps.sort((a, b) => a - b);
  const bpm = 60 / gaps[Math.floor(gaps.length / 2)];
  return bpm < 90 ? 'SLOW' : bpm < 140 ? 'MEDIUM' : bpm < 200 ? 'MEDIUM UP' : 'UP';
}

const FEEL = { 'girl from ipanema': 'BOSSA', manteca: 'LATIN', 'watermelon man': 'FUNK' };

// Era from the year: early jazz/ragtime, swing, or bebop and later.
const eraOf = year => (!year ? null : year < 1930 ? 'early' : year < 1945 ? 'swing' : 'bebop+');
// JSIR tunes: best estimate from when the tune entered the jazz repertoire.
// Tunes whose era isn't the year of their JAAH recording (a 1899 rag recorded in 1932)
const ERA_OVERRIDES = { 'maple-leaf-rag': 'early' };
const JSIR_ERA = {
  airegin: 'bebop+', 'alice-in-wonderland': 'bebop+', 'all-the-things-you-are': 'swing', 'autumn-leaves': 'bebop+',
  'bags-groove': 'bebop+', 'billies-bounce': 'bebop+', 'blue-bossa': 'bebop+', 'bye-bye-blackbird': 'swing',
  caravan: 'swing', cherokee: 'swing', confirmation: 'bebop+', desafinado: 'bebop+',
  'dont-get-around-much-anymore': 'swing', 'donna-lee': 'bebop+', 'embraceable-you': 'swing', 'giant-steps': 'bebop+',
  'honeysuckle-rose': 'swing', 'hot-house': 'bebop+', 'i-cant-get-started': 'swing', 'i-got-rhythm': 'swing',
  'i-mean-you': 'bebop+', 'ill-remember-april': 'swing', impressions: 'bebop+', 'joy-spring': 'bebop+',
  'just-friends': 'swing', 'lullaby-of-birdland': 'bebop+', 'maiden-voyage': 'bebop+', milestones: 'bebop+',
  'my-funny-valentine': 'swing', oleo: 'bebop+', 'on-green-dolphin-street': 'bebop+', ornithology: 'bebop+',
  perdido: 'swing', 'polka-dots-and-moonbeams': 'swing', recordame: 'bebop+', 'so-what': 'bebop+',
  'sophisticated-lady': 'swing', 'st-thomas': 'bebop+', 'star-eyes': 'swing', summertime: 'swing',
  'there-will-never-be-another-you': 'swing', 'wave': 'bebop+', 'whats-new': 'swing', 'yardbird-suite': 'bebop+',
  yesterdays: 'swing',
};

// Hand-checked fixes after reviewing the report. tuneId → albumArt fields.
const COVER_OVERRIDES = {
 "isfahan": {
  "url": "https://is1-ssl.mzstatic.com/image/thumb/Music111/v4/81/11/37/811137ae-0f51-89f5-6e20-3c6fe0eacb7b/886446371481.jpg/600x600bb.jpg",
  "artist": "Duke Ellington and His Famous Orchestra",
  "album": "Far East Suite",
  "source": "itunes",
  "confidence": "override",
  "recordingYoutubeId": "YQKAR8x-p5s"
 },
 "in-gloryland": {
  "url": "https://is1-ssl.mzstatic.com/image/thumb/Music4/v4/8a/3e/de/8a3eded9-e311-e8b4-4bf6-e5c6187242bd/762247100621.jpg/600x600bb.jpg",
  "artist": "Bunk Johnson",
  "album": "Bunk's Brass Band and 1945 Sessions",
  "source": "itunes",
  "confidence": "override",
  "recordingYoutubeId": "19xuVI30RVY"
 },
 "hotter-than-that": {
  "url": "https://is1-ssl.mzstatic.com/image/thumb/Features/v4/a6/37/90/a6379001-6d78-77af-64a8-2d370390d345/dj.xhneepwy.jpg/600x600bb.jpg",
  "artist": "Louis Armstrong",
  "album": "The Complete Hot Five & Hot Seven Recordings",
  "source": "itunes",
  "confidence": "override",
  "recordingYoutubeId": "UofL8pD69co"
 },
 "big-butter-and-egg-man-from-the-west": {
  "url": "https://is1-ssl.mzstatic.com/image/thumb/Music124/v4/72/a0/15/72a0150c-aae6-998b-a4bb-89e390822e4d/886447889183.jpg/600x600bb.jpg",
  "artist": "Louis Armstrong and His Hot Five",
  "album": "Portrait of the Artist As a Young Man 1923-1934",
  "source": "itunes",
  "recordingYoutubeId": "7yOM0N0R660",
  "confidence": "override"
 },
 "bikini": {
  "url": "https://is1-ssl.mzstatic.com/image/thumb/Music/e6/b7/e6/mzi.zoufdpfs.jpg/600x600bb.jpg",
  "artist": "Dexter Gordon",
  "album": "1943-1947",
  "source": "itunes",
  "recordingYoutubeId": "Xe5hxNZm1Ik",
  "confidence": "override"
 },
 "blue-horizon": {
  "url": "https://is1-ssl.mzstatic.com/image/thumb/Music/v4/bd/d9/7e/bdd97e80-69b7-4907-92ff-612a0593fe1b/cover.jpg/600x600bb.jpg",
  "artist": "Sidney Bechet & His Blue Note Jazzmen",
  "album": "After You've Gone (1941-1945)",
  "source": "itunes",
  "recordingYoutubeId": "tN2EurONieA",
  "confidence": "override"
 },
 "blues-in-the-closet": {
  "url": "https://is1-ssl.mzstatic.com/image/thumb/Music128/v4/ab/49/63/ab496382-edb6-f1da-7a86-cfad9dad4a65/00602567828877.rgb.jpg/600x600bb.jpg",
  "artist": "Stan Getz & J.J. Johnson",
  "album": "Stan Getz And J.J. Johnson At The Opera House (Live / 1957) [feat. Oscar Peterson, Herb Ellis, Ray Brown & Connie Kay]",
  "source": "itunes",
  "recordingYoutubeId": "4F7OpwESvbI",
  "confidence": "override"
 },
 "breakfast-feud": {
  "url": "https://is1-ssl.mzstatic.com/image/thumb/Music/d1/b0/72/mzi.gxayrzlt.jpg/600x600bb.jpg",
  "artist": "Benny Goodman Sextet, Benny Goodman & Charlie Christian",
  "album": "The Original Guitar Hero",
  "source": "itunes",
  "recordingYoutubeId": "Jpq3AxAbJPM",
  "confidence": "override"
 },
 "crazeology": {
  "url": "https://is1-ssl.mzstatic.com/image/thumb/Music115/v4/d2/da/e9/d2dae9ba-93e2-390f-7c76-08891d35386b/20CRGIM23230.rgb.jpg/600x600bb.jpg",
  "artist": "Charlie Parker",
  "album": "Best Of The Complete Savoy & Dial Studio Recordings",
  "source": "itunes",
  "recordingYoutubeId": "IrbLRvW_0W0",
  "confidence": "override"
 },
 "daahoud": {
  "url": "https://is1-ssl.mzstatic.com/image/thumb/Music115/v4/cd/2a/64/cd2a64bd-ddec-bf69-76cc-99852bdc1b56/00602567828495.rgb.jpg/600x600bb.jpg",
  "artist": "Clifford Brown & Max Roach Quintet",
  "album": "Clifford Brown And Max Roach",
  "source": "itunes",
  "recordingYoutubeId": "2y58eReK7Ok",
  "confidence": "override"
 },
 "everybody-loves-my-baby": {
  "url": "https://is1-ssl.mzstatic.com/image/thumb/Music/v4/1f/b0/94/1fb0947b-375a-b017-81a4-836418ded21b/SJ095_-_The_Dorsey_Brothers_Orchestra_v_The_Boswell_Sisters_-_Everybody_Loves_My_Baby_1932.jpg/600x600bb.jpg",
  "artist": "The Dorsey Brothers Orchestra & The Boswell Sisters",
  "album": "Everybody Loves My Baby - Single",
  "source": "itunes",
  "recordingYoutubeId": "wdbrQ2kqAog",
  "confidence": "override"
 },
 "haig-haig": {
  "url": "https://is1-ssl.mzstatic.com/image/thumb/Music/27/9b/13/mzi.jocefnvu.jpg/600x600bb.jpg",
  "artist": "Bob Brookmeyer & Clark Terry",
  "album": "Gingerbread",
  "source": "itunes",
  "recordingYoutubeId": "e9qkvmTcFJI",
  "confidence": "override"
 },
 "harlem-congo": {
  "url": "https://is1-ssl.mzstatic.com/image/thumb/Music124/v4/d0/34/cc/d034ccc7-538a-cd1d-e38d-1b226c4cdb39/00011105063524.rgb.jpg/600x600bb.jpg",
  "artist": "Chick Webb and His Orchestra",
  "album": "Spinnin' the Webb",
  "source": "itunes",
  "recordingYoutubeId": "AEkKebXTPeU",
  "confidence": "override"
 },
 "hes-funny-that-way": {
  "url": "https://is1-ssl.mzstatic.com/image/thumb/Music116/v4/23/59/6e/23596eff-5d78-8107-6113-7e5a0004ebe6/06UMGIM13397.rgb.jpg/600x600bb.jpg",
  "artist": "Billie Holiday",
  "album": "Billy Remembers Billie (Billy Crystal Selects His Favorite Billie Holiday Music)",
  "source": "itunes",
  "recordingYoutubeId": "2RLKPHSJQps",
  "confidence": "override"
 },
 "mean-to-me": {
  "url": "https://is1-ssl.mzstatic.com/image/thumb/Music124/v4/1a/a7/22/1aa7222d-f290-2a2f-f8bb-784d7fd71850/886445100075.jpg/600x600bb.jpg",
  "artist": "Billie Holiday",
  "album": "Lady Day: The Complete Billie Holiday On Columbia 1933-1944, Vol. 7",
  "source": "itunes",
  "recordingYoutubeId": "dCmmxlQB47w",
  "confidence": "override"
 },
 "moten-swing": {
  "url": "https://is1-ssl.mzstatic.com/image/thumb/Music126/v4/d1/89/1f/d1891f95-400e-7897-2822-80809d2bd169/197189192104.jpg/600x600bb.jpg",
  "artist": "Bennie Moten",
  "album": "1929-1932 · Band Box Shuffle",
  "source": "itunes",
  "recordingYoutubeId": "NObGoBDVMok",
  "confidence": "override"
 },
 "night-in-tunisia": {
  "url": "https://is1-ssl.mzstatic.com/image/thumb/Music221/v4/04/a0/30/04a030f3-aab5-53cb-eae1-9452cd3db6ab/14UMGIM07545.rgb.jpg/600x600bb.jpg",
  "artist": "Bud Powell",
  "album": "The Best of Blue Note",
  "source": "itunes",
  "recordingYoutubeId": "8n7c3VMFjfI",
  "confidence": "override"
 },
 "oh-lady-be-good": {
  "url": "https://is1-ssl.mzstatic.com/image/thumb/Music125/v4/9c/b4/2d/9cb42d40-c3d1-b249-9114-998919b7ab7e/00602567848738.rgb.jpg/600x600bb.jpg",
  "artist": "Charlie Parker",
  "album": "Bird: The Complete Charlie Parker On Verve",
  "source": "itunes",
  "confidence": "override"
 },
 "september-in-the-rain": {
  "url": "https://is1-ssl.mzstatic.com/image/thumb/Music126/v4/d5/f9/92/d5f99233-1340-cf1e-6f35-ce4be0d4fab9/06UMGIM09730.rgb.jpg/600x600bb.jpg",
  "artist": "George Shearing",
  "album": "The Definitive George Shearing",
  "source": "itunes",
  "recordingYoutubeId": "iUNml9KjJsI",
  "confidence": "override"
 },
 "struttin-with-some-barbecue": {
  "url": "https://is1-ssl.mzstatic.com/image/thumb/Music124/v4/72/a0/15/72a0150c-aae6-998b-a4bb-89e390822e4d/886447889183.jpg/600x600bb.jpg",
  "artist": "Louis Armstrong",
  "album": "Portrait of the Artist As a Young Man 1923-1934",
  "source": "itunes",
  "recordingYoutubeId": "3gXm_xZZ3vo",
  "confidence": "override"
 },
 "thats-a-serious-thing": {
  "url": "https://is1-ssl.mzstatic.com/image/thumb/Music114/v4/60/a4/de/60a4de3a-6907-ddcb-e5ce-d1d6ee3c9259/194491149673.jpg/600x600bb.jpg",
  "artist": "Eddie Condon & Eddie Condon & His Hot Shots",
  "album": "Eddie Condon 1928-1931",
  "source": "itunes",
  "recordingYoutubeId": "0LXQ_B6Oong",
  "confidence": "override"
 },
 "the-man-i-love": {
  "url": "https://is1-ssl.mzstatic.com/image/thumb/Music/60/13/4e/mzi.ibtwjkiv.jpg/600x600bb.jpg",
  "artist": "Coleman Hawkins",
  "album": "An Introduction to Coleman Hawkins",
  "source": "itunes",
  "recordingYoutubeId": "HgNXx0OjXmo",
  "confidence": "override"
 },
 "watermelon-man": {
  "url": "https://is1-ssl.mzstatic.com/image/thumb/Music114/v4/4f/e5/f5/4fe5f511-462e-e87b-0711-d4e42809fb17/dj.goshfswo.jpg/600x600bb.jpg",
  "artist": "Herbie Hancock",
  "album": "Head Hunters",
  "source": "itunes",
  "recordingYoutubeId": "ppJQKfqhFfE",
  "confidence": "override"
 },
 "west-coast-blues": {
  "url": "https://is1-ssl.mzstatic.com/image/thumb/Music211/v4/ff/03/f1/ff03f1a0-c279-cd70-f314-392500552068/24CRGIM45642.rgb.jpg/600x600bb.jpg",
  "artist": "Wes Montgomery",
  "album": "The Incredible Jazz Guitar Of Wes Montgomery (Remastered 2025)",
  "source": "itunes",
  "recordingYoutubeId": "WYDiZcAJY44",
  "confidence": "override"
 },
 "work-song": {
  "url": "https://is1-ssl.mzstatic.com/image/thumb/Music6/v4/94/9f/85/949f855b-1472-8a12-a256-7f15233913e2/00724349544758.jpg/600x600bb.jpg",
  "artist": "Cannonball Adderley Quintet",
  "album": "Them Dirty Blues",
  "source": "itunes",
  "recordingYoutubeId": "VlepuNi40M8",
  "confidence": "override"
 },
 "wrap-your-troubles-in-dreams": {
  "url": "https://is1-ssl.mzstatic.com/image/thumb/Music211/v4/0c/e2/ac/0ce2ac48-e098-d1b4-65a0-de26a4908eca/5099950482450.jpg/600x600bb.jpg",
  "artist": "Sarah Vaughan",
  "album": "The Divine One",
  "source": "itunes",
  "recordingYoutubeId": "7CDD2CCZJyo",
  "confidence": "override"
 },
 "wrappin-it-up": {
  "url": "https://is1-ssl.mzstatic.com/image/thumb/Music/76/fb/f5/mzi.rpxyhaps.tif/600x600bb.jpg",
  "artist": "Fletcher Henderson",
  "album": "Big Band Classics",
  "source": "itunes",
  "recordingYoutubeId": "w3Vgu000oPM",
  "confidence": "override"
 }
};

// Recordame isn't in either dataset: entered by hand (see its note).
const HAND_TUNES = {
 "recordame": {
  "id": "recordame",
  "title": "Recordame",
  "composer": "Joe Henderson",
  "concertKey": "A minor",
  "timeSignature": "4/4",
  "tempo": "MEDIUM UP",
  "feel": "LATIN",
  "bars": 16,
  "chordChanges": [
   "A:min7 % % %",
   "A:min7 % % %",
   "A:min7 % % %",
   "A:min7 % % %",
   "C:min7 % % %",
   "C:min7 % % %",
   "C:min7 % % %",
   "C:min7 % % %",
   "F:min7 % % %",
   "Bb:7 % % %",
   "Eb:maj7 % % %",
   "Eb:maj7 % % %",
   "B:min7 % % %",
   "E:7 % % %",
   "A:min7 % % %",
   "E:7 % % %"
  ],
  "concepts": [
   "ii-v-i-major",
   "ii-v-i-minor"
  ],
  "recordings": [
   {
    "youtubeId": "3c9zSAVWKEs",
    "artist": "Joe Henderson",
    "album": "Page One",
    "instrumentation": "quintet (tenor sax, trumpet, rhythm)",
    "bars": null,
    "annotated": false,
    "year": 1963
   }
  ],
  "source": "user",
  "albumArt": {
   "url": "https://coverartarchive.org/release-group/b8387a4b-fd1a-3b68-bdba-95ec30962428/front-500",
   "artist": "Joe Henderson",
   "album": "Page One",
   "source": "coverartarchive",
   "confidence": "override",
   "recordingYoutubeId": "3c9zSAVWKEs"
  },
  "era": "bebop+",
  "note": "Chord changes entered by hand from published descriptions of the tune (16-bar AB form) — check them against your lead sheet. The recording has no bar timings, so loops use your tempo and start point."
 }
};

// ---------- MusicBrainz / Cover Art Archive / iTunes ----------
async function mbRecording(mbid) {
  return cached(`mb:${mbid}`, async () => {
    const res = await throttled(
      `https://musicbrainz.org/ws/2/recording/${mbid}?inc=releases+release-groups+artist-credits&fmt=json`,
      { headers: { 'User-Agent': UA, Accept: 'application/json' } }
    );
    if (!res?.ok) return null;
    const j = await res.json();
    return {
      title: j.title,
      firstReleaseDate: j['first-release-date'] ?? null,
      releases: (j.releases ?? []).map(r => ({
        id: r.id,
        title: r.title,
        date: r.date ?? '',
        rg: r['release-group']?.id,
        rgType: r['release-group']?.['primary-type'] ?? null,
        rgTitle: r['release-group']?.title,
      })),
    };
  });
}

async function hasArt(url) {
  return cached(`head:${url}`, async () => {
    const res = await throttled(url, { method: 'HEAD', headers: { 'User-Agent': UA }, redirect: 'follow' }, 1000);
    return !!res?.ok;
  });
}

// Releases of a recording with their album artist, so the cover can be the artist's own
// album rather than a multi-artist anthology.
async function mbReleases(mbid) {
  return cached(`mbrel:${mbid}`, async () => {
    const res = await throttled(
      `https://musicbrainz.org/ws/2/release?recording=${mbid}&inc=release-groups+artist-credits&limit=100&fmt=json`,
      { headers: { 'User-Agent': UA, Accept: 'application/json' } }
    );
    if (!res?.ok) return null;
    const j = await res.json();
    return (j.releases ?? []).map(r => ({
      id: r.id,
      title: r.title,
      date: r.date ?? '',
      rg: r['release-group']?.id,
      rgType: r['release-group']?.['primary-type'] ?? null,
      rgTitle: r['release-group']?.title,
      albumArtist: (r['artist-credit'] ?? []).map(a => a.name).join(' '),
    }));
  });
}

const ANTHOLOGY =
  /smithsonian|anthology|collection of classic jazz|jazz masters|ultimate jazz archive|jazziz|basic library|big band jazz from|history of jazz/i;

// The artist's own album with this recording (not a various-artists anthology), earliest
// first; anthologies only if nothing else has a cover.
async function caaCover(mb, mbid, artist) {
  if (!mb) return null;
  const releases = (mbid && (await mbReleases(mbid))) || mb.releases;
  const own = r => !/various artists/i.test(r.albumArtist ?? '') && !ANTHOLOGY.test(r.rgTitle ?? r.title);
  const byArtist = r => fold(r.albumArtist ?? '').includes(surname(artist));
  const sorted = [...releases].sort(
    (a, b) =>
      (own(a) ? 0 : 1) - (own(b) ? 0 : 1) ||
      (byArtist(a) ? 0 : 1) - (byArtist(b) ? 0 : 1) ||
      (a.rgType === 'Album' ? 0 : 1) - (b.rgType === 'Album' ? 0 : 1) ||
      (a.date || '9999').localeCompare(b.date || '9999')
  );
  const seen = new Set();
  for (const r of sorted.slice(0, 10)) {
    if (r.rg && !seen.has(r.rg)) {
      seen.add(r.rg);
      const url = `https://coverartarchive.org/release-group/${r.rg}/front-500`;
      if (await hasArt(url)) return { url, album: r.rgTitle ?? r.title };
    }
    const url = `https://coverartarchive.org/release/${r.id}/front-500`;
    if (await hasArt(url)) return { url, album: r.title };
  }
  return null;
}

async function itunesCover(artist, title) {
  const term = `${leadArtist(artist)} ${title}`;
  const results = await cached(`itunes:${term}`, async () => {
    const res = await throttled(
      `https://itunes.apple.com/search?${new URLSearchParams({ term, entity: 'song', limit: '10' })}`,
      {},
      3000
    );
    if (!res?.ok) return [];
    return (await res.json()).results ?? [];
  });
  const want = surname(artist);
  const hit = results.find(
    r => fold(r.artistName).includes(want) && normTitle(r.trackName).includes(normTitle(title).split(' ')[0])
  );
  return hit
    ? { url: hit.artworkUrl100.replace('100x100bb', '600x600bb'), album: hit.collectionName, artist: hit.artistName }
    : null;
}

// ---------- YouTube ----------
const toSeconds = t => t.split(':').reduce((acc, n) => acc * 60 + Number(n), 0);

function videoRenderers(node, out = []) {
  if (Array.isArray(node)) node.forEach(n => videoRenderers(n, out));
  else if (node && typeof node === 'object') {
    if (node.videoRenderer) out.push(node.videoRenderer);
    else Object.values(node).forEach(v => videoRenderers(v, out));
  }
  return out;
}

async function youtubeSearch(query) {
  return cached(`yt:${query}`, async () => {
    const res = await throttled(
      `https://www.youtube.com/results?${new URLSearchParams({ search_query: query, hl: 'en', gl: 'US' })}`,
      { headers: { 'User-Agent': BROWSER_UA, 'Accept-Language': 'en-US,en;q=0.9' } },
      1500
    );
    if (!res?.ok) return [];
    const html = await res.text();
    const m = /var ytInitialData = (\{.*?\});<\/script>/s.exec(html);
    if (!m) return [];
    return videoRenderers(JSON.parse(m[1]))
      .slice(0, 10)
      .map(v => ({
        id: v.videoId,
        title: v.title?.runs?.map(r => r.text).join('') ?? '',
        channel: v.ownerText?.runs?.[0]?.text ?? '',
        seconds: v.lengthText?.simpleText ? toSeconds(v.lengthText.simpleText) : null,
      }));
  });
}

// The best upload of this recording: the artist named in the title or channel, the tune's
// title in the video title, and the length closest to the annotated audio.
async function findVideo(file) {
  const want = surname(file.artist);
  const titleWord = normTitle(file.title).split(' ').sort((a, b) => b.length - a.length)[0];
  const queries = [`${leadArtist(file.artist)} ${file.title}`, `${file.artist.replace(/;/g, ' ')} ${file.title}`];
  let best = null;
  for (const q of queries) {
    for (const v of await youtubeSearch(q)) {
      const hay = fold(`${v.title} ${v.channel}`);
      if (!v.seconds || !hay.includes(want) || !normTitle(v.title).includes(titleWord)) continue;
      const diff = Math.abs(v.seconds - file.duration);
      if (!best || diff < best.diff) best = { ...v, diff };
    }
    if (best && best.diff <= DURATION_TOLERANCE) break;
  }
  return best;
}

// ---------- main ----------
const catalog = JSON.parse(fs.readFileSync(TUNES, 'utf8'));
const byTitle = new Map(catalog.tunes.map(t => [normTitle(t.title), t]));
for (const t of catalog.tunes) t.era ??= JSIR_ERA[t.id] ?? null;

// Recording years, from the JAAH docs ("\"Potato Head Blues\" Louis Armstrong and His Hot Five/1927")
const YEARS = {};
const docsDir = path.join(jaahDir, 'docs/_sources/data');
for (const f of fs.existsSync(docsDir) ? fs.readdirSync(docsDir) : []) {
  const m = /\/(\d{4})\s*$/m.exec(fs.readFileSync(path.join(docsDir, f), 'utf8'));
  if (m) YEARS[f.replace(/\.rst\.txt$/, '')] = Number(m[1]);
}

const files = fs
  .readdirSync(path.join(jaahDir, 'annotations'))
  .filter(f => f.endsWith('.json'))
  .sort()
  .map(f => {
    const a = JSON.parse(fs.readFileSync(path.join(jaahDir, 'annotations', f), 'utf8'));
    return { ...a, jaahId: f.replace(/\.json$/, ''), title: cleanTitle(a.title) };
  });

const report = [];
let matchedVideos = 0;
for (const file of files) {
  const mb = file.mbid ? await mbRecording(file.mbid) : null;
  const year = YEARS[file.jaahId] ?? (Number((mb?.firstReleaseDate ?? '').slice(0, 4)) || null);
  const video = await findVideo(file);
  // Bar timings are only usable when every main part has its chords annotated
  const complete = file.parts.filter(p => !/intro|outro|coda/i.test(p.name)).every(p => p.chords?.length);
  const matched = !!video && video.diff <= DURATION_TOLERANCE && complete;
  if (matched) matchedVideos++;

  // Timed sections (Intro, Head, solos…) from the first beat of each part.
  const sections = file.parts
    .filter(p => p.beats?.length)
    .map((p, i, all) => ({
      name: p.name.trim(),
      start: Math.round(p.beats[0] * 100) / 100,
      end: Math.round((all[i + 1]?.beats[0] ?? file.duration) * 100) / 100,
    }));

  const recording = {
    youtubeId: video?.id ?? null,
    artist: file.artist.replace(/;\s*/g, ', '),
    album: null,
    instrumentation: null,
    bars: null,
    annotated: matched,
    source: 'jaah',
    jaahId: file.jaahId,
    year,
    duration: file.duration,
    ...(video ? { videoSeconds: video.seconds } : {}),
    ...(matched ? { sections } : {}), // timings only line up with a duration-matched video
  };

  const key = normTitle(file.title);
  let tune = byTitle.get(key);
  const isNew = !tune;
  if (!tune) {
    const changes = headChanges(file);
    const id = slug(file.title);
    tune = {
      id,
      title: file.title,
      composer: null,
      concertKey: keyOf(file.key),
      timeSignature: file.metre ?? null,
      tempo: tempoClass(file),
      feel: FEEL[key] ?? (eraOf(year) === 'early' ? null : 'SWING'),
      bars: changes.length || null,
      chordChanges: changes,
      concepts: [...new Set([...detectConcepts(changes, file), ...(EXTRA_CONCEPTS[id] ?? [])])].sort(),
      recordings: [],
      era: eraOf(year),
      source: 'jaah',
    };
    byTitle.set(key, tune);
    catalog.tunes.push(tune);
  } else if (tune.source === 'jaah' && tune.chordChanges.length < 12 && headChanges(file).length > tune.chordChanges.length) {
    // An earlier take had only partial chords; this one has the full form
    const changes = headChanges(file);
    Object.assign(tune, {
      chordChanges: changes,
      bars: changes.length,
      concepts: [...new Set([...detectConcepts(changes, file), ...(EXTRA_CONCEPTS[tune.id] ?? [])])].sort(),
    });
  }
  if (!isNew && tune.source === 'jaah' && year && (!tune.era || eraOf(year) < tune.era)) {
    // Several JAAH takes of one tune: the earliest decides the era.
    tune.era = [tune.era, eraOf(year)].filter(Boolean).sort((a, b) => ['early', 'swing', 'bebop+'].indexOf(a) - ['early', 'swing', 'bebop+'].indexOf(b))[0];
  }
  tune.recordings.push(recording);

  // Cover: keep an existing one; otherwise this recording's album, else iTunes, else nothing
  // (the tile then falls back to the video frame).
  if (!tune.albumArt) {
    const caa = await caaCover(mb, file.mbid, file.artist);
    const art = caa
      ? { url: caa.url, album: caa.album, artist: recording.artist, source: 'coverartarchive' }
      : await itunesCover(file.artist, file.title).then(h => h && { ...h, source: 'itunes' });
    if (art)
      tune.albumArt = {
        url: art.url,
        artist: art.artist,
        album: art.album,
        source: art.source,
        ...(recording.youtubeId ? { recordingYoutubeId: recording.youtubeId } : {}),
        confidence: art.source === 'coverartarchive' ? 'exact' : 'fuzzy',
      };
  }
  if (COVER_OVERRIDES[tune.id]) tune.albumArt = { ...tune.albumArt, ...COVER_OVERRIDES[tune.id], confidence: 'override' };

  report.push({
    jaah: file.jaahId,
    tune: tune.id + (isNew ? '' : ' (merged)'),
    year,
    video: video ? `${video.id} ${video.diff.toFixed(1)}s off — ${video.title.slice(0, 60)} [${video.channel}]` : 'NONE',
    cover: tune.albumArt ? `${tune.albumArt.source}: ${tune.albumArt.album}` : 'NONE',
  });
}

for (const [id, fields] of Object.entries(HAND_TUNES)) {
  const t = catalog.tunes.find(x => x.id === id);
  if (t) Object.assign(t, fields);
  else catalog.tunes.push(fields);
}
for (const [id, era] of Object.entries(ERA_OVERRIDES)) {
  const t = catalog.tunes.find(x => x.id === id);
  if (t) t.era = era;
}
for (const [id, art] of Object.entries(COVER_OVERRIDES)) {
  const t = catalog.tunes.find(x => x.id === id);
  if (t) t.albumArt = art;
}

// Recordings in the app need a video to be useful; keep the rest out of the list but report them.
for (const t of catalog.tunes) t.recordings = t.recordings.filter(r => r.youtubeId);
catalog.tunes.sort((a, b) => a.title.localeCompare(b.title, 'en', { sensitivity: 'base' }));
if (!catalog.attribution.includes('JAAH'))
  catalog.attribution +=
    ' Further tunes, recordings and timed sections from JAAH, Jazz Audio-Aligned Harmony (Eremenko, Demirel, Bozkurt, Serra; MTG, Universitat Pompeu Fabra), https://github.com/MTG/JAAH, licensed CC BY-NC-SA 4.0 (non-commercial).';
catalog.version = 2;
fs.writeFileSync(TUNES, JSON.stringify(catalog, null, 1) + '\n');

for (const r of report) console.log([r.jaah, r.tune, r.year ?? '?', r.video, r.cover].join(' | '));
console.log(`\ntunes: ${catalog.tunes.length}  JAAH recordings: ${files.length}  duration-matched videos: ${matchedVideos}`);
console.log('tunes without cover:', catalog.tunes.filter(t => !t.albumArt).map(t => t.title).join(', ') || 'none');
console.log('tunes without any video:', catalog.tunes.filter(t => !t.recordings.length).map(t => t.title).join(', ') || 'none');
