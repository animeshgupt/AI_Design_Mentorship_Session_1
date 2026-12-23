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
//   clean run, anything else a miss. Clean and Missed stay as buttons for when the mic can't hear.
// Space = Clean, Enter = Next key (when no button or field has focus).

import { useCallback, useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { ChevronRight, PartyPopper, Plus } from 'lucide-react';
import DrillControls from '@/components/DrillControls';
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
import {
  KEYS_TOTAL,
  NEW_KEYS_PER_DAY,
  START_BPM,
  TEMPO_STEP,
  afterCleanRun,
  dayOf,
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
  itemId,
  conceptId,
  patternId,
  startBpm,
  tuneKey,
  bpm,
  setBpm,
  fixedKeys,
}: {
  itemId: string;
  conceptId: string;
  patternId: string;
  startBpm?: number | null; // the item's tempo
  tuneKey?: string; // concert key to start in: the tune's own, for an item that prepares one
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
    const live = patternSession(forPattern, { pattern: patternId, first: tuneKey });
    const p = fixedKeys ? { ...live, recap: fixedKeys.recap, newKeys: fixedKeys.newKeys } : live;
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
  const session = useMemo(() => patternSession(mine, { pattern: patternId, first: tuneKey }), [mine, patternId, tuneKey]);
  const fixedRecap = fixedKeys?.recap ?? null;
  const fixedNew = fixedKeys?.newKeys.join(',');
  const today = useMemo(
    () => plan ?? (fixedNew !== undefined ? { ...session, recap: fixedRecap, newKeys: fixedNew ? fixedNew.split(',') : [] } : session),
    [plan, session, fixedRecap, fixedNew]
  );
  const keys = useMemo(() => [...(today.recap ? [today.recap] : []), ...today.newKeys], [today]);
  const [index, setIndex] = useState(0);
  const key = keys[Math.min(index, Math.max(0, keys.length - 1))] ?? today.order[0];
  const isRecap = !!today.recap && index === 0;
  const stored = storedKey(key);
  const keyRow = mine.find(r => r.writtenKey === stored);
  const learnedKeys = session.learned.length;

  const line = useMemo(() => patternLine(conceptId, patternId, key), [conceptId, patternId, key]);
  const [streak, setStreak] = useState(0);
  const [bestToday, setBestToday] = useState<number | null>(null);
  const [loop, setLoop] = useState(true);
  const audio = usePatternAudio();
  // Two misses in a row on a key: ask the adaptive coach once whether to change course
  const [misses, setMisses] = useState(0);
  const coachTip = useAfterRung();

  const run = useScoredRun(audio);
  const [lastScore, setLastScore] = useState<RunScore | null>(null);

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
    setMisses(0);
    setIndex(i);
    setStreak(0);
    setBestToday(null);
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
  const reached = status === 'learned';
  const clean = useCallback(() => {
    const best = Math.max(bestToday ?? 0, bpm);
    setBestToday(best);
    const next = afterCleanRun(keyRow, { itemId, pattern: patternId, writtenKey: stored, bpm, targetBpm: target.bpm });
    if (next) void save(next);
    setMisses(0);
    if (streak + 1 >= 2) {
      setStreak(0);
      setBpm(b => Math.min(target.bpm + 40, b + TEMPO_STEP));
    } else setStreak(s => s + 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- save only reads state it's given
  }, [bestToday, bpm, setBpm, target.bpm, keyRow, itemId, patternId, stored, streak]);

  function missed() {
    setStreak(0);
    setBpm(b => Math.max(40, b - TEMPO_STEP));
    if (misses + 1 >= 2) coachTip.ask({ itemId, rating: 2, notes: `missed twice in a row at ${bpm} BPM` });
    setMisses(m => m + 1);
  }

  // Play: count in, listen through the line, then score it. A clean run counts like tapping Clean.
  const handlersForRun = useRef({ clean, missed });
  useEffect(() => {
    handlersForRun.current = { clean, missed };
  });
  function playRun() {
    if (!line) return;
    setLastScore(null);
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
  const nextKey = () => {
    if (!atEnd) goToKey(index + 1);
  };

  // Keyboard on the stand: Space = Clean, Enter = Next key
  const handlers = useRef({ clean, nextKey });
  useEffect(() => {
    handlers.current = { clean, nextKey };
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && /^(INPUT|TEXTAREA|SELECT|BUTTON|A)$/.test(t.tagName)) return;
      if (t?.isContentEditable || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.code === 'Space') {
        e.preventDefault();
        handlers.current.clean();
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

  return (
    <section aria-label="Pattern coach" className="contents">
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
        {/* Where you are: recap or new key, and the count */}
        <div className="flex flex-col gap-0.5">
          <h3>
            {pattern.name} <span className="font-normal text-muted-foreground">in {line.writtenKey}</span>
          </h3>
          <small>
            {isRecap ? 'Recap' : 'New key'} · {learnedKeys}/{KEYS_TOTAL} keys learned
            {!inDb && ' · saved on this device'}
          </small>
        </div>
      </div>

      <div className={AREA.music}>
        {/* The keys change the notes, so they sit right above them */}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <ol className="flex flex-wrap gap-1" aria-label="Today's keys">
            {keyNames.map((name, i) => (
              <li key={`${name}-${i}`}>
                <button
                  type="button"
                  onClick={() => goToKey(i)}
                  aria-current={i === index ? 'step' : undefined}
                  className={cn(
                    'min-w-9 rounded-control px-2 py-1 text-sm tabular-nums outline-none transition focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:min-h-11',
                    i === index ? 'bg-foreground text-background' : 'bg-secondary text-secondary-foreground hover:bg-muted',
                    i !== index && keyStatus(mine.find(r => r.writtenKey === storedKey(keys[i])), target.bpm) === 'learned' && 'text-success',
                    // Almost (clean once): half filled
                    i !== index &&
                      keyStatus(mine.find(r => r.writtenKey === storedKey(keys[i])), target.bpm) === 'almost' &&
                      'bg-linear-to-r from-success/35 from-50% to-secondary to-50%'
                  )}
                >
                  {name}
                </button>
              </li>
            ))}
          </ol>
          {atEnd ? (
            today.done || session.done ? (
              <small className="text-success">All 12 keys at target.</small>
            ) : fixedKeys ? (
              <small>{isRecap ? 'Recap done. On to the next item.' : "That's today's keys. Next time picks up from here."}</small>
            ) : capped ? (
              <>
                <small>{NEW_KEYS_PER_DAY} new keys today.</small>
                <Button size="sm" variant="ghost" className="text-muted-foreground" onClick={() => setOverride(true)}>
                  One more key anyway
                </Button>
              </>
            ) : (
              <Button
                variant="outline"
                onClick={() => {
                  const extra = today.order.find(k => !keys.includes(k) && !session.learned.includes(k));
                  if (!extra) return;
                  setPlan({ ...today, newKeys: [...today.newKeys, extra] });
                  goToKey(keys.length);
                }}
              >
                Today&apos;s keys done · add the next one
                <ChevronRight aria-hidden />
              </Button>
            )
          ) : (
            <Button variant="outline" onClick={nextKey} aria-keyshortcuts="Enter" className="pointer-coarse:h-11">
              Next key: {keyNames[index + 1]}
              <ChevronRight aria-hidden />
            </Button>
          )}
        </div>
        <MusicNotation data={line.notation} caption={false} roomy />
      </div>

      <div className={AREA.side}>
        <DrillControls
          bpm={bpm}
          target={target.bpm}
          feel={target.feel === 'eighths' ? 'Eighths' : 'Quarters'}
          status={reached ? 'learned' : status === 'almost' ? 'almost: clean again another day' : undefined}
          best={[bestToday && `Best today ${bestToday}`, keyRow?.bestBpm && `best ever ${keyRow.bestBpm}`].filter(Boolean).join(' · ')}
          streak={streak}
          run={run}
          score={lastScore}
          onScore={playRun}
          onHear={() => audio.play(line.midi, bpm, line.feel, loop)}
          hearing={audio.playing && !run.running}
          loop={loop}
          onLoop={() => setLoop(l => !l)}
          onClean={clean}
          onMissed={missed}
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
          <Button size="sm" variant="ghost" className="text-muted-foreground" onClick={onClose}>
            Not now
          </Button>
        </div>
      )}
      {state === 'added' && <small>Added. It&apos;s on Home with your other goals.</small>}
      {error && <small className="text-destructive">{error}</small>}
    </div>
  );
}
