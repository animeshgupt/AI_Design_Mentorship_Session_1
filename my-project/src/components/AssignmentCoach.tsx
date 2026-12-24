'use client';

// Teacher's work (and your own breakdowns) in one key: the notes on the staff, played with a
// count-in and scored by the mic, with the pattern coach's rules. 9 of 10 notes with the tempo
// held is clean; two clean runs in a row step up 4 BPM, a miss steps down 4; clean at the
// target on two different days makes the key done.

import { useEffect, useMemo, useRef, useState, type Dispatch, type ReactNode, type SetStateAction } from 'react';
import MusicNotation from '@/components/MusicNotation';
import DrillControls, { HearIt, type Marked } from '@/components/DrillControls';
import { AREA } from '@/components/itemLayout';
import { usePatternAudio } from '@/components/usePatternAudio';
import { useScoredRun } from '@/components/useScoredRun';
import { ASSIGNMENT_PATTERN, ASSIGNMENT_TARGET_BPM, assignmentMidi, type AssignmentCard } from '@/lib/assignments';
import { noteName, type NotationData } from '@/lib/notation';
import { afterCleanRun, keyStatus, START_BPM, storedKey, TEMPO_STEP, type PatternKeyRow } from '@/lib/patternCoach';
import { scoreRun, type RunScore } from '@/lib/runScore';
import { personStorage } from '@/lib/personStorage';

// Saved with the pattern coach's keys; on this device when that fails, and moved over next time
const localKey = (id: string) => `pattern-progress:${ASSIGNMENT_PATTERN}:${id}`;
function readLocal(id: string): PatternKeyRow[] {
  try {
    return JSON.parse(personStorage.getItem(localKey(id)) ?? '[]');
  } catch {
    return [];
  }
}
function writeLocal(id: string, writtenKey: string, row: PatternKeyRow | null) {
  const rows = [...readLocal(id).filter(r => r.writtenKey !== writtenKey), ...(row ? [row] : [])];
  if (rows.length) personStorage.setItem(localKey(id), JSON.stringify(rows));
  else personStorage.removeItem(localKey(id));
}
async function saveRow(row: PatternKeyRow): Promise<boolean> {
  try {
    const res = await fetch('/api/patterns/progress', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(row),
    });
    return res.ok && !!(await res.json()).configured;
  } catch {
    return false;
  }
}
const startBpm = (row?: PatternKeyRow) => Math.max(START_BPM, (row?.bestBpm ?? 0) - 2 * TEMPO_STEP);

/** Mount with a `key` per assignment. Each of its keys starts afresh, at its own tempo. */
export default function AssignmentCoach({
  card,
  concertKey,
  notation,
  bpm,
  setBpm,
  keys,
}: {
  card: AssignmentCard;
  concertKey: string;
  notation: NotationData;
  // The tempo you're at, shared with the session's metronome
  bpm: number;
  setBpm: Dispatch<SetStateAction<number>>;
  keys?: ReactNode; // the key switcher, right above the notes it changes
}) {
  const writtenKey = storedKey(concertKey);
  const [row, setRow] = useState<PatternKeyRow>();
  const [loaded, setLoaded] = useState(false);
  const [inDb, setInDb] = useState(true);
  const [streak, setStreak] = useState(0);
  const [newBest, setNewBest] = useState<number | null>(null);
  const [score, setScore] = useState<RunScore | null>(null);
  const [marked, setMarked] = useState<Marked>(null);
  // The run being scored: its tempo and the streak before it, so a wrong miss can be undone
  const [before, setBefore] = useState({ bpm, streak: 0 });
  const audio = usePatternAudio();
  const run = useScoredRun(audio);
  const midi = useMemo(() => assignmentMidi(notation), [notation]);
  const line = useMemo(() => ({ midi, names: notation.lines.flatMap(l => l.notes.map(noteName)), perBeat: 2, perBar: notation.lines[0]?.barEvery ?? 8 }), [midi, notation]);
  // Another key: its own progress and score. The switcher stays mounted, so it keeps the focus
  const [forKey, setForKey] = useState(writtenKey);
  if (forKey !== writtenKey) {
    setForKey(writtenKey);
    setRow(undefined);
    setLoaded(false);
    setStreak(0);
    setNewBest(null);
    setScore(null);
  }
  const stop = useRef(run.stop);
  useEffect(() => {
    stop.current = run.stop;
  });
  useEffect(() => () => stop.current(), [writtenKey]);
  const status = keyStatus(row, ASSIGNMENT_TARGET_BPM);

  // Where this key got to, so it starts a little under its best
  useEffect(() => {
    let live = true;
    void (async () => {
      const kept = readLocal(card.id).find(r => r.writtenKey === writtenKey);
      let saved: PatternKeyRow | undefined;
      let ok = false;
      try {
        const res = await fetch(`/api/patterns/progress?itemId=${encodeURIComponent(card.id)}`);
        const j = await res.json();
        ok = res.ok && !!j.configured;
        saved = (j.rows as PatternKeyRow[] | undefined)?.find(r => r.pattern === ASSIGNMENT_PATTERN && r.writtenKey === writtenKey);
      } catch {
        // offline: this device's copy
      }
      // The copy kept here is newer when it's ahead (the last save didn't get through)
      const ahead = !!kept && (kept.bestBpm > (saved?.bestBpm ?? 0) || (kept.reachedTarget && !saved?.reachedTarget));
      if (kept && ok && (!ahead || (await saveRow(kept)))) writeLocal(card.id, writtenKey, null);
      if (!live) return;
      const now = ahead ? kept : saved;
      setRow(now);
      setBpm(startBpm(now));
      setInDb(ok);
      setLoaded(true);
    })();
    return () => {
      live = false;
    };
  }, [card.id, writtenKey, setBpm]);

  function clean(at = bpm, from = streak) {
    setNewBest(row?.bestBpm && at > row.bestBpm ? at : null); // a key's first clean run has nothing to beat
    const next = afterCleanRun(row, { itemId: card.id, pattern: ASSIGNMENT_PATTERN, writtenKey, bpm: at, targetBpm: ASSIGNMENT_TARGET_BPM });
    if (next) {
      setRow(next);
      void saveRow(next).then(ok => {
        setInDb(ok);
        writeLocal(card.id, writtenKey, ok ? null : next);
      });
    }
    if (from + 1 >= 2) {
      setStreak(0);
      setBpm(Math.min(ASSIGNMENT_TARGET_BPM + 40, at + TEMPO_STEP));
    } else {
      setStreak(from + 1);
      setBpm(at);
    }
  }
  function missed(at = bpm) {
    setNewBest(null);
    setStreak(0);
    setBpm(Math.max(40, at - TEMPO_STEP));
  }

  /** Your own word on the last run. One the mic called a miss is taken back first. */
  function mark(isClean: boolean) {
    setMarked(isClean ? 'clean' : 'missed');
    if (isClean) clean(before.bpm, before.streak);
    else missed();
  }

  function play() {
    setMarked(null);
    setBefore({ bpm, streak });
    setScore(null);
    setNewBest(null);
    run.start({
      bpm,
      beats: Math.ceil(midi.length / 2),
      onEnd: heard => {
        const s = scoreRun(midi, heard, bpm, 2);
        setScore(s);
        if (!s.played) return;
        if (s.clean) clean(bpm);
        else missed(bpm);
      },
    });
  }

  return (
    <section aria-label="Play and score" className="contents">
      <div className={AREA.music}>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          {keys}
          <HearIt hearing={audio.playing && !run.running} onHear={() => audio.play(midi, bpm, 'eighths', false)} onStop={run.stop} disabled={run.running} />
        </div>
        <MusicNotation data={notation} roomy />
      </div>
      <div className={AREA.side}>
        <DrillControls
          bpm={bpm}
          target={ASSIGNMENT_TARGET_BPM}
          feel="Eighths"
          status={status === 'learned' ? 'done' : status === 'almost' ? 'almost: clean again another day' : undefined}
          newBest={newBest}
          onDevice={!inDb}
          streak={streak}
          run={run}
          score={score}
          onScore={play}
          line={line}
          scoredBpm={before.bpm}
          marked={marked}
          onMark={mark}
          disabled={!loaded}
        />
      </div>
    </section>
  );
}
