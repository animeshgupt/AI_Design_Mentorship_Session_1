'use client';

// Pattern coach: today's pattern for a practice item, key by key.
// - The staff shows today's key in WRITTEN pitch; "Hear it" plays it at CONCERT
//   pitch (written minus a major 6th), so it sounds in tune with the horn, with a soft click.
// - Tempo ladder: two clean runs in a row step up 4 BPM, a miss steps down 4. A key is learned
//   when it's played clean at the pattern's target tempo.
// - Keys go round the circle of 4ths from where you left off: a short recap in a learned key,
//   then up to 3 new keys (4 a day at most, with an override). All 12 learned = the rung is
//   learned, and the item moves up its pattern ladder when the session is logged.
// - Score me: a bar of count-in clicks, then the click carries on while you play the line; the mic
//   listens and scores the run (notes right, tempo held). 9 of 10 notes with the tempo held is a
//   clean run, anything else a miss. When the mic missed it, you can say how the run went yourself.
// Space = clean, while that question is showing; Enter = the next key (when no button or field has focus).

import { useCallback, useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { Check, CircleDashed, PartyPopper, Plus } from 'lucide-react';
import DrillHead from '@/components/DrillHead';
import DrillControls, { canMark, HearIt, type Marked } from '@/components/DrillControls';
import { AREA } from '@/components/itemLayout';
import { usePatternAudio } from '@/components/usePatternAudio';
import { useScoredRun } from '@/components/useScoredRun';
import { scoreRun, type RunScore } from '@/lib/runScore';
import { usePracticeData } from '@/components/PracticeData';
import { CoachSuggestion, useAfterRung } from '@/components/CoachNotes';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import MusicNotation from '@/components/MusicNotation';
import { getPattern } from '@/lib/library';
import { noteName } from '@/lib/notation';
import {
  KEYS_TOTAL,
  NEW_KEYS_PER_DAY,
  START_BPM,
  TEMPO_STEP,
  afterCleanRun,
  dayOf,
  drillContext,
  drillTitle,
  isMinor,
  keyStatus,
  patternLine,
  patternSession,
  patternTarget,
  storedKey,
  writtenNames,
  type PatternKeyRow,
} from '@/lib/patternCoach';
import { getConcept } from '@/lib/library';
import { personStorage } from '@/lib/personStorage';

// ─── Progress: the server table, or this device until the table exists ────────

const localKey = (itemId: string) => `pattern-progress:${itemId}`;

function readLocal(itemId: string): PatternKeyRow[] {
  try {
    return JSON.parse(personStorage.getItem(localKey(itemId)) ?? '[]');
  } catch {
    return [];
  }
}

export default function PatternCoach({
  topic,
  why,
  play,
  itemId,
  conceptId,
  patternId,
  startBpm,
  tuneKey,
  lastPlayed,
  todayKeys,
  onKey,
  bpm,
  setBpm,
  fixedKeys,
}: {
  topic: string; // the item's stored title
  why: string;
  play?: string; // how to play it today; the pattern's name when the plan doesn't say
  itemId: string;
  conceptId: string;
  patternId: string;
  startBpm?: number | null; // the item's tempo
  tuneKey?: string; // concert key to start in: the tune's own, for an item that prepares one
  lastPlayed?: Record<string, string>; // concert key → the day you last practiced it, before today
  todayKeys?: string[]; // the new keys the plan has room for today (concert)
  // The key on screen, and today's keys with the names you read: the session times each one
  onKey?: (key: string, keys: { key: string; name: string }[]) => void;
  // The tempo you're at, shared with the session's metronome
  bpm: number;
  setBpm: Dispatch<SetStateAction<number>>;
  // A session built in code names today's keys: a recap key only, or the new keys only
  fixedKeys?: { recap: string | null; newKeys: string[]; of?: { index: number; total: number } };
}) {
  const pattern = getPattern(patternId);
  const concept = getConcept(conceptId);
  const minor = isMinor(concept);
  const target = patternTarget(patternId);
  const [rows, setRows] = useState<PatternKeyRow[]>([]);
  const [inDb, setInDb] = useState(true);
  const [override, setOverride] = useState(false);
  // A key that finished a goal: the celebration, and the next pattern offered as a new goal
  const [finished, setFinished] = useState<Finished | null>(null);
  const [plan, setPlan] = useState<ReturnType<typeof patternSession> | null>(null);
  const baseBpm = Math.max(40, Math.round(startBpm ?? START_BPM));

  // Progress is in: plan today's keys and start the first one a little under its best
  function loaded(all: PatternKeyRow[], db: boolean) {
    setRows(all);
    setInDb(db);
    const forPattern = all.filter(r => r.pattern === patternId);
    const live = patternSession(forPattern, { pattern: patternId, first: tuneKey, lastPlayed });
    const p = fixedKeys ? { ...live, recap: fixedKeys.recap, newKeys: fixedKeys.newKeys } : todayKeys ? { ...live, newKeys: todayKeys } : live;
    setPlan(p);
    const first = p.recap ?? p.newKeys[0];
    const best = forPattern.find(r => first && r.writtenKey === storedKey(first))?.bestBpm ?? 0;
    setBpm(Math.max(baseBpm, best ? best - 2 * TEMPO_STEP : 0));
  }

  useEffect(() => {
    let live = true;
    fetch(`/api/patterns/progress?itemId=${encodeURIComponent(itemId)}`)
      .then(r => r.json())
      .then(async j => {
        if (!live) return;
        const local = readLocal(itemId);
        if (j.configured) {
          // Move anything saved on this device into the table
          for (const r of local) await fetch('/api/patterns/progress', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(r) });
          if (local.length) personStorage.removeItem(localKey(itemId));
          const merged = new Map<string, PatternKeyRow>();
          for (const r of [...(j.rows as PatternKeyRow[]), ...local]) merged.set(`${r.pattern}:${r.writtenKey}`, r);
          loaded([...merged.values()], true);
        } else loaded(local, false);
      })
      .catch(() => live && loaded(readLocal(itemId), false));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- loaded only sets state; reload per item
  }, [itemId]);

  const mine = useMemo(() => rows.filter(r => r.pattern === patternId), [rows, patternId]);
  // Today's keys are planned once, when progress loads, so the list doesn't reshuffle as keys
  // are learned mid-session; `session` stays live for the counts.
  const session = useMemo(() => {
    const s = patternSession(mine, { pattern: patternId, first: tuneKey, lastPlayed });
    return todayKeys && !plan ? { ...s, newKeys: todayKeys } : s;
  }, [mine, patternId, tuneKey, lastPlayed, todayKeys, plan]);
  const fixedRecap = fixedKeys?.recap ?? null;
  const fixedNew = fixedKeys?.newKeys.join(',');
  const today = useMemo(
    () => plan ?? (fixedNew !== undefined ? { ...session, recap: fixedRecap, newKeys: fixedNew ? fixedNew.split(',') : [] } : session),
    [plan, session, fixedRecap, fixedNew]
  );
  const keys = useMemo(() => [...(today.recap ? [today.recap] : []), ...today.newKeys], [today]);
  const [index, setIndex] = useState(0);
  const key = keys[Math.min(index, Math.max(0, keys.length - 1))] ?? today.order[0];
  const stored = storedKey(key);
  const keyRow = mine.find(r => r.writtenKey === stored);
  const learnedKeys = session.learned.length;

  // Only once today's keys are planned: before that the first key is a guess
  const report = useRef(onKey);
  useEffect(() => {
    report.current = onKey;
  });
  useEffect(() => {
    if (!plan) return;
    const all = keys.length ? keys : [key];
    report.current?.(key, writtenNames(all, minor).map((name, i) => ({ key: all[i], name })));
  }, [plan, key, keys, minor]);

  const line = useMemo(() => patternLine(conceptId, patternId, key), [conceptId, patternId, key]);
  const [streak, setStreak] = useState(0);
  const [newBest, setNewBest] = useState<number | null>(null);
  const [loop, setLoop] = useState(true);
  const audio = usePatternAudio();
  // Two misses in a row on a key: ask the adaptive coach once whether to change course
  const [misses, setMisses] = useState(0);
  const coachTip = useAfterRung();

  const run = useScoredRun(audio);
  const [lastScore, setLastScore] = useState<RunScore | null>(null);
  const [marked, setMarked] = useState<Marked>(null);
  // The run being scored: its tempo, and the streak and misses before it, so a wrong miss can be undone
  const [before, setBefore] = useState({ bpm, streak: 0, misses: 0 });

  // A new key starts a little under its best (or at the item's tempo)
  const startFor = useCallback(
    (k: string) => {
      const best = mine.find(r => r.writtenKey === storedKey(k))?.bestBpm ?? 0;
      return Math.max(baseBpm, best ? best - 2 * TEMPO_STEP : 0);
    },
    [mine, baseBpm]
  );

  function goToKey(i: number) {
    run.stop();
    setLastScore(null);
    setMarked(null);
    setMisses(0);
    setIndex(i);
    setStreak(0);
    setNewBest(null);
    setBpm(startFor(keys[i] ?? key));
  }

  const { refresh: refreshGoals } = usePracticeData();

  async function save(next: PatternKeyRow) {
    setRows(prev => [...prev.filter(r => !(r.pattern === next.pattern && r.writtenKey === next.writtenKey)), next]);
    try {
      const res = await fetch('/api/patterns/progress', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(next),
      });
      const j = await res.json();
      if (!res.ok || !j.configured) throw new Error();
      setInDb(true);
      if (j.finished) {
        setFinished(j.finished);
        void refreshGoals();
      }
    } catch {
      setInDb(false);
      const local = readLocal(itemId).filter(r => !(r.pattern === next.pattern && r.writtenKey === next.writtenKey));
      personStorage.setItem(localKey(itemId), JSON.stringify([...local, next]));
    }
  }

  const status = keyStatus(keyRow, target.bpm);
  const statusOf = (key: string) => keyStatus(mine.find(r => r.writtenKey === storedKey(key)), target.bpm);
  const reached = status === 'learned';
  function clean(at = bpm, from = streak) {
    const best = keyRow?.bestBpm ?? 0;
    setNewBest(best && at > best ? at : null); // a key's first clean run has nothing to beat
    const next = afterCleanRun(keyRow, { itemId, pattern: patternId, writtenKey: stored, bpm: at, targetBpm: target.bpm });
    if (next) void save(next);
    setMisses(0);
    if (from + 1 >= 2) {
      setStreak(0);
      setBpm(Math.min(target.bpm + 40, at + TEMPO_STEP));
    } else {
      setStreak(from + 1);
      setBpm(at);
    }
  }

  function missed() {
    setNewBest(null);
    setStreak(0);
    setBpm(b => Math.max(40, b - TEMPO_STEP));
    if (misses + 1 >= 2) coachTip.ask({ itemId, rating: 2, notes: `missed twice in a row at ${bpm} BPM` });
    setMisses(m => m + 1);
  }

  /** Your own word on the last run. One the mic called a miss is taken back first. */
  function mark(isClean: boolean) {
    setMarked(isClean ? 'clean' : 'missed');
    if (isClean) clean(before.bpm, before.streak);
    else missed();
  }

  // Play: count in, listen through the line, then score it.
  const handlersForRun = useRef({ clean, missed });
  useEffect(() => {
    handlersForRun.current = { clean, missed };
  });
  function playRun() {
    if (!line) return;
    setLastScore(null);
    setNewBest(null);
    setMarked(null);
    setBefore({ bpm, streak, misses });
    const perBeat = line.feel === 'eighths' ? 2 : 1;
    const runBpm = bpm;
    run.start({
      bpm: runBpm,
      beats: Math.ceil(line.midi.length / perBeat),
      onEnd: heard => {
        const score = scoreRun(line.midi, heard, runBpm, perBeat);
        setLastScore(score);
        if (!score.played) return;
        if (score.clean) handlersForRun.current.clean();
        else handlersForRun.current.missed();
      },
    });
  }

  const learnedToday = mine.filter(r => r.reachedTarget && dayOf(r.updatedAt) === dayOf(new Date().toISOString())).length;
  const capped = learnedToday >= NEW_KEYS_PER_DAY && !override;
  const atEnd = index >= keys.length - 1;
  const todayClean = keys.every(k => ['learned', 'almost'].includes(statusOf(k)));
  const extraKey = today.order.find(k => !keys.includes(k) && !session.learned.includes(k));
  const nextKey = () => {
    if (!atEnd) goToKey(index + 1);
  };

  // Keyboard on the stand
  const spaceMarks = !run.running && canMark(lastScore, marked);
  const handlers = useRef({ mark, nextKey, spaceMarks });
  useEffect(() => {
    handlers.current = { mark, nextKey, spaceMarks };
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && /^(INPUT|TEXTAREA|SELECT|BUTTON|A)$/.test(t.tagName)) return;
      if (t?.isContentEditable || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.code === 'Space') {
        e.preventDefault();
        if (handlers.current.spaceMarks) handlers.current.mark(true);
      } else if (e.key === 'Enter') {
        e.preventDefault();
        handlers.current.nextKey();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  if (!pattern || !concept) return null;
  if (!line) {
    return <p className={cn('text-sm text-muted-foreground', AREA.music)}>No written pattern for {pattern.name} on {concept.name} yet.</p>;
  }

  const keyNames = writtenNames(keys, minor);
  const runLine = {
    midi: line.midi,
    names: line.notation.lines.flatMap(l => l.notes.map(noteName)),
    perBeat: line.feel === 'eighths' ? 2 : 1,
    perBar: line.notation.lines[0].barEvery,
  };

  return (
    <section aria-label="Pattern coach" className="contents">
      <DrillHead
        title={drillTitle(conceptId, line.writtenKey)}
        sub={drillContext(topic, conceptId)}
        play={play || pattern.name}
        info={
          <>
            <p className="text-base">{why}</p>
            <small>
              {pattern.name} · {learnedKeys} of {KEYS_TOTAL} keys learned
            </small>
          </>
        }
      />
      {(finished || coachTip.suggestion) && (
        <div className={cn('flex flex-col gap-4 short:md:gap-2', AREA.now)}>
          {finished && <GoalFinished finished={finished} onClose={() => setFinished(null)} />}
          {coachTip.suggestion && (
            <CoachSuggestion
              label={coachTip.suggestion.label}
              reason={coachTip.suggestion.reason}
              onAccept={async () => {
                const s = await coachTip.accept();
                if (s?.proposal.kind === 'tempo' && typeof s.proposal.bpm === 'number') setBpm(s.proposal.bpm);
              }}
              onDismiss={coachTip.dismiss}
            />
          )}
        </div>
      )}

      <div className={AREA.music}>
        {/* The keys change the notes, so they sit right above them */}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          {keys.length > 1 && (
            <ol className="flex flex-wrap gap-1" aria-label="Today's keys">
              {keyNames.map((name, i) => (
                <li key={`${name}-${i}`}>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => goToKey(i)}
                    aria-current={i === index ? 'step' : undefined}
                    className={cn('tabular-nums', i !== index && statusOf(keys[i]) === 'learned' && 'text-success')}
                  >
                    {name}
                    {statusOf(keys[i]) === 'learned' && <Check aria-label="learned" />}
                    {/* Almost: clean once, one more to go */}
                    {statusOf(keys[i]) === 'almost' && <CircleDashed className="text-success" aria-label="clean once" />}
                  </Button>
                </li>
              ))}
            </ol>
          )}
          {today.done || session.done ? (
            <small className="text-success">All 12 keys at target.</small>
          ) : (
            // Today's keys are all there is, until they're clean and there's room for another
            todayClean && !fixedKeys && extraKey && (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  setOverride(true);
                  setPlan({ ...today, newKeys: [...today.newKeys, extraKey] });
                  goToKey(keys.length);
                }}
              >
                <Plus aria-hidden />
                {capped ? 'One more key anyway' : 'Add a key'}
              </Button>
            )
          )}
          <HearIt
            hearing={audio.playing && !run.running}
            onHear={() => audio.play(line.midi, bpm, line.feel, loop)}
            onStop={run.stop}
            disabled={run.running}
            loop={loop}
            onLoop={() => setLoop(l => !l)}
          />
        </div>
        <MusicNotation data={line.notation} caption={false} roomy />
      </div>

      <div className={AREA.side}>
        <DrillControls
          bpm={bpm}
          target={target.bpm}
          feel={target.feel === 'eighths' ? 'Eighths' : 'Quarters'}
          status={reached ? 'learned' : status === 'almost' ? 'almost: clean again another day' : undefined}
          newBest={newBest}
          onDevice={!inDb}
          streak={streak}
          run={run}
          score={lastScore}
          onScore={playRun}
          line={runLine}
          scoredBpm={before.bpm}
          marked={marked}
          onMark={mark}
        />
      </div>
    </section>
  );
}

type Finished = {
  goalId: string;
  label: string;
  next: { conceptId: string; pattern: string; patternName: string; conceptName: string } | null;
};

/** A goal just finished: say so, and offer the next pattern as a new goal (never added on its own). */
function GoalFinished({ finished, onClose }: { finished: Finished; onClose: () => void }) {
  const { goalAction } = usePracticeData();
  const [state, setState] = useState<'idle' | 'busy' | 'added'>('idle');
  const [error, setError] = useState('');
  const next = finished.next;
  const nextLabel = next ? `${next.conceptName}, ${next.patternName.toLowerCase()}, in all 12 keys` : '';

  async function add() {
    if (!next) return;
    setState('busy');
    setError('');
    try {
      await goalAction('POST', { conceptId: next.conceptId, label: nextLabel, finishPattern: next.pattern });
      setState('added');
    } catch (e) {
      setError((e as Error).message);
      setState('idle');
    }
  }

  return (
    <div role="status" className="flex flex-col gap-3 rounded-inset bg-success/10 px-4 py-3 animate-in fade-in zoom-in-95">
      <p className="flex items-center gap-2 font-medium">
        <PartyPopper aria-hidden className="size-5 text-success" />
        Goal done: {finished.label}. All 12 keys, clean at tempo.
      </p>
      {next && state !== 'added' && (
        <div className="flex flex-wrap items-center gap-2">
          <small>Next goal idea: {nextLabel}?</small>
          <Button size="sm" onClick={add} disabled={state === 'busy'}>
            <Plus aria-hidden />
            Add as a goal
          </Button>
          <Button size="sm" variant="ghost" onClick={onClose}>
            Not now
          </Button>
        </div>
      )}
      {state === 'added' && <small>Added. It&apos;s on Home with your other goals.</small>}
      {error && <small className="text-destructive">{error}</small>}
    </div>
  );
}
