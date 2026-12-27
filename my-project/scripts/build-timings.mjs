// One-off: bar-level timings for every annotated recording in data/tunes/tunes.json, written
// to data/tunes/timings/<youtubeId>.json for the session player's tune tools (looping,
// chord chart in sync, call and response).
//
//   node scripts/build-timings.mjs <JSIR dir> <JAAH dir>
//
// Each file: { beatsPerBar, bars: [downbeat seconds…], end, chords: [per bar, concert Harte
// shorthand, "" = same chord continues], sections: [{ name, bar }] }.
// Sources: JSIR (beats/, chords/, structure/; CC BY-SA 4.0) and JAAH (annotations/; CC BY-NC-SA 4.0).

import fs from 'node:fs';
import path from 'node:path';

const [jsirDir, jaahDir] = process.argv.slice(2);
if (!jsirDir || !jaahDir) {
  console.error('usage: node scripts/build-timings.mjs <JSIR dir> <JAAH dir>');
  process.exit(1);
}
const OUT = path.resolve('data/tunes/timings');
fs.mkdirSync(OUT, { recursive: true });
const catalog = JSON.parse(fs.readFileSync('data/tunes/tunes.json', 'utf8'));
const round = t => Math.round(t * 100) / 100;

// The bar a time falls in (allowing a little slack before the downbeat).
function barAt(bars, t) {
  let lo = 0;
  let hi = bars.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (bars[mid] - 0.15 <= t) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

// Long sections split into choruses of the tune's form ("Horn solo 2").
function withChoruses(sections, totalBars, formBars) {
  const out = [];
  sections.forEach((s, i) => {
    const end = sections[i + 1]?.bar ?? totalBars;
    const length = end - s.bar;
    const choruses = formBars && length >= formBars * 1.5 ? Math.round(length / formBars) : 1;
    for (let c = 0; c < choruses; c++)
      out.push({ name: choruses > 1 ? `${s.name} ${c + 1}` : s.name, bar: s.bar + c * formBars });
  });
  return out;
}

const SECTION_NAME = {
  intro: 'Intro',
  outro: 'Outro',
  interlude: 'Interlude',
  head: 'Head',
  solo: 'Solo',
};
function jsirSectionName(raw) {
  const [kind, who] = raw.split(':');
  const base = SECTION_NAME[kind] ?? kind;
  if (kind === 'solo' && who) return `${who[0].toUpperCase()}${who.slice(1)} solo`;
  return base;
}

function fromJsir(rec, tune) {
  const beatsFile = path.join(jsirDir, 'beats', `${rec.youtubeId}.txt`);
  if (!fs.existsSync(beatsFile)) return null;
  const beatLines = fs
    .readFileSync(beatsFile, 'utf8')
    .trim()
    .split(/\r?\n/)
    .map(l => l.trim().split(/\s+/));
  const beats = beatLines.map(([t]) => Number(t));
  const bars = beatLines.filter(([, d]) => d === '1').map(([t]) => Number(t));
  if (bars.length < 4) return null;
  const beatsPerBar = Number((tune.timeSignature ?? '4/4').split('/')[0]) || 4;
  const gap = beats.at(-1) - beats.at(-2);

  const chords = bars.map(() => []);
  const chordRows = fs
    .readFileSync(path.join(jsirDir, 'chords', `${rec.youtubeId}.csv`), 'utf8')
    .trim()
    .split(/\r?\n/)
    .slice(1)
    .map(l => l.trim().split(','));
  let last = null;
  for (const [t, rawChord] of chordRows) {
    const chord = rawChord?.trim();
    if (!chord || chord === last) continue;
    last = chord;
    chords[barAt(bars, Number(t))].push(chord);
  }

  const structure = fs
    .readFileSync(path.join(jsirDir, 'structure', `${rec.youtubeId}.csv`), 'utf8')
    .trim()
    .split(/\r?\n/)
    .slice(1)
    .map(l => l.trim().split(','))
    .map(([t, name]) => ({ name: jsirSectionName(name), bar: barAt(bars, Number(t)) }));

  return {
    beatsPerBar,
    bars: bars.map(round),
    end: round(beats.at(-1) + gap),
    chords: chords.map(c => c.join(' ')),
    sections: withChoruses(structure, bars.length, tune.bars),
  };
}

function fromJaah(rec) {
  const file = path.join(jaahDir, 'annotations', `${rec.jaahId}.json`);
  if (!fs.existsSync(file)) return null;
  const a = JSON.parse(fs.readFileSync(file, 'utf8'));
  const beatsPerBar = Number((a.metre ?? '4/4').split('/')[0]) || 4;
  const bars = [];
  const chords = [];
  const sections = [];
  let lastChord = null;
  // One section per part ("Tenor Sax Solo - AABA" = one chorus); its chord strings are the
  // form's sections (A, A, B, A), so they're joined into the part's bars.
  for (const part of a.parts) {
    const beats = part.beats ?? [];
    const name = part.name.replace(/\s*-\s*.*$/, '').trim() || 'Section';
    let beatIndex = 0;
    const partBars = (part.chords ?? []).flatMap(c => c.split('|').map(b => b.trim()).filter(Boolean));
    if (!partBars.length || !beats.length) continue;
    sections.push({ name, bar: bars.length });
    {
      for (const bar of partBars) {
        if (beatIndex >= beats.length) break;
        bars.push(round(beats[beatIndex]));
        const tokens = bar.split(/\s+/).filter(t => t && t !== 'N');
        const fresh = tokens.filter((t, i) => (i === 0 ? t !== lastChord : t !== tokens[i - 1]));
        if (tokens.length) lastChord = tokens.at(-1);
        chords.push(fresh.join(' '));
        beatIndex += beatsPerBar;
      }
    }
  }
  if (bars.length < 4) return null;
  // Number repeated names ("Tenor Sax Solo 1", "Tenor Sax Solo 2")
  const counts = {};
  for (const s of sections) counts[s.name] = (counts[s.name] ?? 0) + 1;
  const seen = {};
  const named = sections.map(s => (counts[s.name] > 1 ? { ...s, name: `${s.name} ${(seen[s.name] = (seen[s.name] ?? 0) + 1)}` } : s));
  return { beatsPerBar, bars, end: round(a.duration ?? bars.at(-1) + 2), chords, sections: named };
}

// Recordings whose first bar has no downbeat in the data, so every bar was one out: the bar is
// put back one bar's length earlier, and takes its share of the chords that had piled up in the next.
const MISSING_FIRST_BAR = { C1mMsz2I1c8: 1, IRBxSrtwbuc: 1 }; // how many of those chords are its own
function withFirstBar(t, own) {
  const gaps = t.bars.slice(1, 9).map((b, i) => b - t.bars[i]).sort((a, b) => a - b);
  const [first, ...rest] = t.chords;
  const piled = first.split(' ');
  return {
    ...t,
    bars: [round(t.bars[0] - gaps[gaps.length >> 1]), ...t.bars],
    chords: [piled.slice(0, own).join(' '), piled.slice(own).join(' '), ...rest],
    sections: t.sections.map(s => ({ ...s, bar: s.bar ? s.bar + 1 : 0 })),
  };
}

let written = 0;
let skipped = [];
for (const tune of catalog.tunes) {
  for (const rec of tune.recordings) {
    if (!rec.annotated || !rec.youtubeId) continue;
    let timing = rec.source === 'jaah' ? fromJaah(rec) : fromJsir(rec, tune);
    if (!timing) {
      skipped.push(`${tune.title} / ${rec.artist}`);
      continue;
    }
    if (MISSING_FIRST_BAR[rec.youtubeId]) timing = withFirstBar(timing, MISSING_FIRST_BAR[rec.youtubeId]);
    fs.writeFileSync(path.join(OUT, `${rec.youtubeId}.json`), JSON.stringify({ tuneId: tune.id, ...timing }));
    written++;
  }
}
console.log(`timings written: ${written}`);
if (skipped.length) console.log('skipped:', skipped.join('; '));
