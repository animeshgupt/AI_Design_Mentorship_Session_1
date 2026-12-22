'use client';

// Pattern coach: today's pattern for a practice item, key by key.
// - The staff shows today's key in WRITTEN pitch (Eb alto); "Hear it" plays it at CONCERT
//   pitch (written minus a major 6th), so it sounds in tune with the horn, with a soft click.
// - Tempo ladder: two clean runs in a row step up 4 BPM, a miss steps down 4. A key is learned
//   when it's played clean at the pattern's target tempo.
// - Keys go round the circle of 4ths from where you left off: a short recap in a learned key,
//   then up to 3 new keys (4 a day at most, with an override). All 12 learned = the rung is
//   learned, and the item moves up its pattern ladder when the session is logged.
// - Play: a bar of count-in clicks, then the click carries on while you play the line; the mic
//   listens and scores the run (notes right, tempo held). 9 of 10 notes with the tempo held is a
//   clean run, anything else a miss. Clean and Missed stay as buttons for when the mic can't hear.
// Space = Clean, Enter = Next key (when no button or field has focus).

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronRight, Headphones, Mic, MicOff, PartyPopper, Play, Plus, Repeat, Square, Check, X } from 'lucide-react';
import { useMicNotes } from '@/components/useMicNotes';
import { scoreRun, scoreText, type HeardNote, type RunScore } from '@/lib/runScore';
import { usePracticeData } from '@/components/PracticeData';
import { CoachSuggestion, useAfterRung } from '@/components/CoachNotes';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import MusicNotation from '@/components/MusicNotation';
import { getPattern } from '@/lib/library';
import {
  KEYS_TOTAL,
  NEW_KEYS_PER_DAY,
  START_BPM,
  TEMPO_STEP,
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
import { loadSax, playSaxNote } from '@/lib/saxSampler';

// ─── Playback: alto sax samples and a click, scheduled with Web Audio ─────────────

function usePatternAudio() {
  const ctxRef = useRef<AudioContext | null>(null);
  const nodes = useRef<AudioScheduledSourceNode[]>([]);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [playing, setPlaying] = useState(false);

  const stop = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    for (const n of nodes.current) {
      try {
        n.stop();
      } catch {
        /* already stopped */
      }
    }
    nodes.current = [];
    setPlaying(false);
  }, []);

  useEffect(() => {
    // Fetch the samples as soon as the coach opens, so the first Hear it is the sax
    void loadSax((ctxRef.current ??= new AudioContext()));
    return () => {
      stop();
      void ctxRef.current?.close();
      ctxRef.current = null;
    };
  }, [stop]);

  const play = useCallback(
    (midi: number[], bpm: number, feel: 'eighths' | 'quarters', loop: boolean) => {
      stop();
      const ctx = (ctxRef.current ??= new AudioContext());
      void ctx.resume();
      const beat = 60 / bpm;
      const step = feel === 'eighths' ? beat / 2 : beat;
      const out = ctx.createGain();
      out.gain.value = 0.8;
      out.connect(ctx.destination);

      const schedule = (t0: number) => {
        midi.forEach((m, i) => {
          const t = t0 + i * step;
          // Slightly detached, like tonguing each note
          nodes.current.push(playSaxNote(ctx, out, m, t, step * 0.92));
        });
        // Click on every beat, accent on the bar
        const beats = Math.ceil((midi.length * step) / beat);
        for (let b = 0; b < beats; b++) {
          const t = t0 + b * beat;
          const o = ctx.createOscillator();
          o.frequency.value = b % 4 === 0 ? 1500 : 1000;
          const g = ctx.createGain();
          g.gain.setValueAtTime(0.25, t);
          g.gain.exponentialRampToValueAtTime(0.001, t + 0.04);
          o.connect(g).connect(ctx.destination);
          o.start(t);
          o.stop(t + 0.05);
          nodes.current.push(o);
        }
        return beats * beat;
      };

      setPlaying(true);
      let t0 = ctx.currentTime + 0.1;
      const run = () => {
        const length = schedule(t0);
        t0 += length;
        timer.current = setTimeout(
          () => {
            if (loop) {
              nodes.current = [];
              run();
            } else setPlaying(false);
          },
          (t0 - ctx.currentTime - 0.15) * 1000
        );
      };
      run();
    },
    [stop]
  );

  /**
   * Clicks only, for you to play along: a bar of count-in, then `beats` more. Calls `onEnd` after
   * the last one. Returns when the first beat after the count-in sounds, in performance.now() ms.
   */
  const countIn = useCallback(
    (bpm: number, beats: number, onEnd: () => void): number => {
      stop();
      const ctx = (ctxRef.current ??= new AudioContext());
      void ctx.resume();
      const beat = 60 / bpm;
      const t0 = ctx.currentTime + 0.15;
      const all = COUNT_IN + beats;
      for (let b = 0; b < all; b++) {
        const t = t0 + b * beat;
        const o = ctx.createOscillator();
        // The count-in is higher, so you hear where the line starts
        o.frequency.value = b < COUNT_IN ? 1800 : b % 4 === 0 ? 1500 : 1000;
        const g = ctx.createGain();
        g.gain.setValueAtTime(b < COUNT_IN ? 0.3 : 0.18, t);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.04);
        o.connect(g).connect(ctx.destination);
        o.start(t);
        o.stop(t + 0.05);
        nodes.current.push(o);
      }
      setPlaying(true);
      const first = performance.now() + (t0 + COUNT_IN * beat - ctx.currentTime) * 1000;
      timer.current = setTimeout(
        () => {
          nodes.current = [];
          setPlaying(false);
          onEnd();
        },
        (t0 + all * beat - ctx.currentTime) * 1000 + 300
      );
      return first;
    },
    [stop]
  );

  return { play, countIn, stop, playing };
}

const COUNT_IN = 4;

// ─── Progress: the server table, or this device until the table exists ────────

const localKey = (itemId: string) => `pattern-progress:${itemId}`;

function readLocal(itemId: string): PatternKeyRow[] {
  try {
    return JSON.parse(localStorage.getItem(localKey(itemId)) ?? '[]');
  } catch {
    return [];
  }
}

export default function PatternCoach({
  itemId,
  conceptId,
  patternId,
  startBpm,
  fixedKeys,
}: {
  itemId: string;
  conceptId: string;
  patternId: string;
  startBpm?: number | null; // the item's tempo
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
  const [bpm, setBpm] = useState(baseBpm);

  // Progress is in: plan today's keys and start the first one a little under its best
  function loaded(all: PatternKeyRow[], db: boolean) {
    setRows(all);
    setInDb(db);
    const forPattern = all.filter(r => r.pattern === patternId);
    const live = patternSession(forPattern, { pattern: patternId });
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
          if (local.length) localStorage.removeItem(localKey(itemId));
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
  const session = useMemo(() => patternSession(mine, { pattern: patternId }), [mine, patternId]);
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

  // Play with the mic: the notes heard since the line started, and the last run's score
  const [micOn, setMicOn] = useState(false); // asked for on the first Play, then kept for this card
  const [running, setRunning] = useState(false);
  const [lastScore, setLastScore] = useState<RunScore | null>(null);
  const heard = useRef<HeardNote[]>([]);
  const runStart = useRef(0);
  const mic = useMicNotes(
    useCallback((midi: number) => {
      const at = (performance.now() - runStart.current) / 1000;
      if (at > -0.3) heard.current.push({ midi, at }); // the count-in doesn't count
    }, []),
    { enabled: micOn, paused: !running }
  );

  // A new key starts a little under its best (or at the item's tempo)
  const startFor = useCallback(
    (k: string) => {
      const best = mine.find(r => r.writtenKey === storedKey(k))?.bestBpm ?? 0;
      return Math.max(baseBpm, best ? best - 2 * TEMPO_STEP : 0);
    },
    [mine, baseBpm]
  );

  function goToKey(i: number) {
    audio.stop();
    setRunning(false);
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
      localStorage.setItem(localKey(itemId), JSON.stringify([...local, next]));
    }
  }

  const status = keyStatus(keyRow, target.bpm);
  const reached = status === 'learned';
  const clean = useCallback(() => {
    const best = Math.max(bestToday ?? 0, bpm);
    setBestToday(best);
    const hitTarget = bpm >= target.bpm;
    // Two-day rule: the first clean run at target makes a key "almost"; clean at target again on
    // a later day makes it learned
    const almostBefore = keyStatus(keyRow, target.bpm) === 'almost' && !!keyRow && dayOf(keyRow.updatedAt) < dayOf(new Date().toISOString());
    const nowLearned = hitTarget && almostBefore;
    if (best > (keyRow?.bestBpm ?? 0) || nowLearned) {
      void save({
        itemId,
        pattern: patternId,
        writtenKey: stored,
        bestBpm: Math.max(best, keyRow?.bestBpm ?? 0),
        reachedTarget: !!keyRow?.reachedTarget || nowLearned,
        updatedAt: new Date().toISOString(),
      });
    }
    setMisses(0);
    if (streak + 1 >= 2) {
      setStreak(0);
      setBpm(b => Math.min(target.bpm + 40, b + TEMPO_STEP));
    } else setStreak(s => s + 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- save only reads state it's given
  }, [bestToday, bpm, target.bpm, keyRow, itemId, patternId, stored, streak]);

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
    audio.stop();
    setMicOn(true);
    setLastScore(null);
    heard.current = [];
    const perBeat = line.feel === 'eighths' ? 2 : 1;
    const beats = Math.ceil(line.midi.length / perBeat);
    const runBpm = bpm;
    setRunning(true);
    runStart.current = audio.countIn(runBpm, beats, () => {
      setRunning(false);
      const score = scoreRun(line.midi, heard.current, runBpm, perBeat);
      setLastScore(score);
      if (!score.played) return;
      if (score.clean) handlersForRun.current.clean();
      else handlersForRun.current.missed();
    });
  }
  function stopRun() {
    audio.stop();
    setRunning(false);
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
    return <p className="text-center text-sm text-muted-foreground">No written pattern for {pattern.name} on {concept.name} yet.</p>;
  }

  const keyNames = writtenNames(keys, minor);
  const newIndex = isRecap ? null : index - (today.recap ? 1 : 0) + 1;

  return (
    <section aria-label="Pattern coach" className="flex flex-col gap-5">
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
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-col gap-0.5">
          <h3 className="flex items-center gap-2">
            {isRecap ? <Badge variant="secondary">Recap · about 2 min</Badge> : <Badge>New key</Badge>}
            {pattern.name}
            <span className="font-normal text-muted-foreground">in {line.writtenKey}</span>
          </h3>
          <small>
            {isRecap
              ? `Once through in a key you've learned, then on to new keys.`
              : `Key ${fixedKeys?.of ? fixedKeys.of.index + 1 : newIndex} of ${fixedKeys?.of?.total ?? today.newKeys.length} today · ${learnedKeys}/${KEYS_TOTAL} keys learned`}
            {!inDb && ' · saved on this device'}
          </small>
        </div>
        <ol className="flex flex-wrap gap-1" aria-label="Today's keys">
          {keyNames.map((name, i) => (
            <li key={`${name}-${i}`}>
              <button
                type="button"
                onClick={() => goToKey(i)}
                aria-current={i === index ? 'step' : undefined}
                className={cn(
                  'rounded-control px-2 py-1 text-sm tabular-nums outline-none transition focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:min-h-11',
                  i === index ? 'bg-primary text-primary-foreground' : 'bg-secondary text-secondary-foreground hover:bg-muted',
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
      </div>

      {/* The staff, big enough to read from a stand */}
      <div className="rounded-inset border border-border bg-background p-2 [&_svg]:max-w-full">
        <MusicNotation data={line.notation} />
      </div>

      {/* Tempo ladder */}
      <div className="flex flex-wrap items-center gap-4">
        <div className="flex flex-col items-center">
          <span className="font-heading text-5xl font-bold tracking-tight tabular-nums">{bpm}</span>
          <small>BPM · {target.feel}</small>
        </div>
        <div className="flex flex-col gap-1 text-sm">
          <span>
            Target <span className="font-medium tabular-nums">{target.bpm}</span>
            {reached && <span className="ml-1 text-success">· learned</span>}
            {status === 'almost' && <span className="ml-1 text-success">· almost: clean again on another day to learn it</span>}
          </span>
          <span className="text-muted-foreground">
            Best today <span className="tabular-nums">{bestToday ?? '—'}</span>
            {keyRow?.bestBpm ? ` · best ever ${keyRow.bestBpm}` : ''}
          </span>
          <span className="text-muted-foreground" aria-live="polite">
            {streak === 1 ? 'One more clean run steps up' : 'Two clean runs in a row step up 4'}
          </span>
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {running ? (
            <Button size="lg" onClick={stopRun}>
              <Square aria-hidden />
              Stop
            </Button>
          ) : (
            <Button size="lg" onClick={playRun}>
              <Play aria-hidden />
              Play
            </Button>
          )}
          <Button size="lg" variant="secondary" onClick={clean} aria-keyshortcuts="Space">
            <Check aria-hidden />
            Clean
          </Button>
          <Button size="lg" variant="ghost" onClick={missed}>
            <X aria-hidden />
            Missed
          </Button>
        </div>
      </div>

      {/* What the mic heard on the last run */}
      {(running || lastScore || mic.status === 'denied' || mic.status === 'unsupported') && (
        <p className="flex items-center gap-2 text-sm" aria-live="polite">
          {mic.status === 'denied' || mic.status === 'unsupported' ? (
            <>
              <MicOff aria-hidden className="size-4 text-muted-foreground" />
              <span className="text-muted-foreground">
                {mic.status === 'denied' ? 'The mic is blocked for this site.' : "This browser can't use the mic."} Tap Clean or Missed yourself.
              </span>
            </>
          ) : running ? (
            <>
              <Mic aria-hidden className="size-4 text-primary" />
              <span className="text-muted-foreground">Listening… play the line after the count-in.</span>
              <span className="h-1.5 w-16 overflow-hidden rounded-full bg-muted" aria-hidden>
                <span className="block h-full bg-primary transition-[width]" style={{ width: `${Math.round(mic.level * 100)}%` }} />
              </span>
            </>
          ) : lastScore ? (
            <>
              <Mic aria-hidden className={cn('size-4', lastScore.clean ? 'text-success' : 'text-muted-foreground')} />
              <span className={cn(lastScore.clean ? 'text-success' : 'text-foreground')}>
                {scoreText(lastScore)}
                {lastScore.played && (lastScore.clean ? ' · clean' : ' · counted as a miss')}
              </span>
            </>
          ) : null}
        </p>
      )}

      {/* Hear it, and move on */}
      <div className="flex flex-wrap items-center gap-2 border-t border-border pt-4">
        {audio.playing ? (
          <Button variant="secondary" onClick={audio.stop}>
            <Square aria-hidden />
            Stop
          </Button>
        ) : (
          <Button variant="secondary" onClick={() => audio.play(line.midi, bpm, line.feel, loop)}>
            <Headphones aria-hidden />
            Hear it
          </Button>
        )}
        <Button
          variant={loop ? 'secondary' : 'ghost'}
          size="sm"
          aria-pressed={loop}
          onClick={() => setLoop(l => !l)}
          className={cn(!loop && 'text-muted-foreground')}
        >
          <Repeat aria-hidden />
          Loop
        </Button>
        <small className="hidden sm:inline">Sounds at concert pitch, so it matches your alto.</small>
        <div className="ml-auto flex items-center gap-2">
          {atEnd ? (
            today.done || session.done ? (
              <small className="text-success">All 12 keys at target.</small>
            ) : fixedKeys ? (
              <small>{isRecap ? 'Recap done. On to the next item.' : "That's today's keys. Next time picks up from here."}</small>
            ) : capped ? (
              <>
                <small>{NEW_KEYS_PER_DAY} new keys today. Letting them settle helps them stick.</small>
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
            <Button onClick={nextKey} aria-keyshortcuts="Enter">
              Next key: {keyNames[index + 1]}
              <ChevronRight aria-hidden />
            </Button>
          )}
        </div>
      </div>
      <small className="pointer-coarse:hidden">Play listens and scores the run (9 of 10 notes, tempo held) · Space = Clean · Enter = Next key</small>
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
