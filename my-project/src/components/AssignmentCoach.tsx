'use client';

// Teacher's work (and your own breakdowns) in one key: the notes on the staff, played with a
// count-in and scored by the mic, with the pattern coach's rules. 9 of 10 notes with the tempo
// held is clean; two clean runs in a row step up 4 BPM, a miss steps down 4; clean at the
// target on two different days makes the key done.

import { useEffect, useMemo, useState } from 'react';
import { Check, Headphones, Play, Square, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import MusicNotation from '@/components/MusicNotation';
import RunFeedback from '@/components/RunFeedback';
import { usePatternAudio } from '@/components/usePatternAudio';
import { useScoredRun } from '@/components/useScoredRun';
import { ASSIGNMENT_PATTERN, ASSIGNMENT_TARGET_BPM, assignmentMidi, type AssignmentCard } from '@/lib/assignments';
import type { NotationData } from '@/lib/notation';
import { afterCleanRun, keyStatus, START_BPM, storedKey, TEMPO_STEP, type PatternKeyRow } from '@/lib/patternCoach';
import { scoreRun, scoreText, type RunScore } from '@/lib/runScore';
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

/** Mount with a `key` per assignment and key, so each key starts at its own tempo. */
export default function AssignmentCoach({ card, concertKey, notation }: { card: AssignmentCard; concertKey: string; notation: NotationData }) {
  const writtenKey = storedKey(concertKey);
  const [row, setRow] = useState<PatternKeyRow>();
  const [loaded, setLoaded] = useState(false);
  const [inDb, setInDb] = useState(true);
  const [bpm, setBpm] = useState(START_BPM);
  const [streak, setStreak] = useState(0);
  const [score, setScore] = useState<RunScore | null>(null);
  const audio = usePatternAudio();
  const run = useScoredRun(audio);
  const midi = useMemo(() => assignmentMidi(notation), [notation]);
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
  }, [card.id, writtenKey]);

  function clean(at = bpm) {
    const next = afterCleanRun(row, { itemId: card.id, pattern: ASSIGNMENT_PATTERN, writtenKey, bpm: at, targetBpm: ASSIGNMENT_TARGET_BPM });
    if (next) {
      setRow(next);
      void saveRow(next).then(ok => {
        setInDb(ok);
        writeLocal(card.id, writtenKey, ok ? null : next);
      });
    }
    if (streak + 1 >= 2) {
      setStreak(0);
      setBpm(Math.min(ASSIGNMENT_TARGET_BPM + 40, at + TEMPO_STEP));
    } else setStreak(streak + 1);
  }
  function missed(at = bpm) {
    setStreak(0);
    setBpm(Math.max(40, at - TEMPO_STEP));
  }

  function play() {
    setScore(null);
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
    <section aria-label="Play and score" className="flex flex-col gap-5">
      <MusicNotation data={notation} />
      <div className="flex flex-wrap items-center gap-4">
        <div className="flex flex-col items-center">
          <span className="font-heading text-5xl font-bold tabular-nums">{bpm}</span>
          <small>BPM · eighths</small>
        </div>
        <div className="flex flex-col gap-1 text-sm">
          <span>
            Target <span className="font-medium tabular-nums">{ASSIGNMENT_TARGET_BPM}</span>
            {status === 'learned' && <span className="ml-1 text-success">· done</span>}
            {status === 'almost' && <span className="ml-1 text-success">· almost: clean again another day</span>}
          </span>
          {!!row?.bestBpm && (
            <span className="text-muted-foreground">
              Best <span className="tabular-nums">{row.bestBpm}</span>
              {!inDb && ' · saved on this device'}
            </span>
          )}
          <span className="text-muted-foreground" aria-live="polite">
            {streak === 1 && 'One more clean run steps up'}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2 sm:ml-auto">
          {run.running || audio.playing ? (
            <Button size="lg" onClick={run.stop}>
              <Square aria-hidden />
              Stop
            </Button>
          ) : (
            <>
              <Button size="lg" onClick={play} disabled={!loaded}>
                <Play aria-hidden />
                Play
              </Button>
              <Button size="lg" variant="secondary" onClick={() => audio.play(midi, bpm, 'eighths', false)}>
                <Headphones aria-hidden />
                Hear it
              </Button>
              <Button size="lg" variant="ghost" disabled={!loaded} onClick={() => clean()}>
                <Check aria-hidden />
                Clean
              </Button>
              <Button size="lg" variant="ghost" disabled={!loaded} onClick={() => missed()}>
                <X aria-hidden />
                Missed
              </Button>
            </>
          )}
        </div>
      </div>
      <RunFeedback
        running={run.running}
        mic={run.mic}
        result={score && { clean: score.clean, text: `${scoreText(score)}${!score.played ? '' : score.clean ? ' · clean' : ' · counted as a miss'}` }}
        prompt="Listening… play the line after the count-in."
        fallback="Tap Clean or Missed yourself."
      />
    </section>
  );
}
