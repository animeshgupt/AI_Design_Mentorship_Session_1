'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronLeft, ChevronRight, Disc3, Gauge, ImagePlus, ArrowLeft, CornerDownRight, Image as ImageIcon, Music, Video, TimerOff } from 'lucide-react';
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import AssignmentCoach from '@/components/AssignmentCoach';
import MusicNotation from '@/components/MusicNotation';
import Metronome from '@/components/Metronome';
import PracticeModule, { PRACTICE_BAR_HEIGHT } from '@/components/PracticeModule';
import ChatOverlay from '@/components/ChatOverlay';
import Drone from '@/components/Drone';
import type { PracticeLogEntry } from '@/lib/notion';
import type { PlanProposal } from '@/lib/planProposal';
import { isRoutineId, isVirtualId } from '@/lib/routine';
import TunePlayer from '@/components/TunePlayer';
import TuneListen from '@/components/TuneListen';
import PatternCoach from '@/components/PatternCoach';
import { itemCoach, itemNotation, listenTuneId as listenTuneIdOf, playerTuneId } from '@/lib/materials';
import { uploadSheetMusic } from '@/lib/sheetUpload';
import { clearSession, loadSession, saveSession } from '@/lib/sessionProgress';
import { keyLabel, type AssignmentCard } from '@/lib/assignments';
import { PART_LABEL, partColor, partOf, type SessionPart } from '@/lib/sessionParts';
import type { PatternCoachPlan } from '@/lib/patternCoach';

// Under this many seconds on an item, Done asks first: it's usually a timer that never started
const SHORT_SECONDS = 30;
// Moves focus to something that just replaced the button you pressed (kept outside: runs once per mount)
const focusOnShow = (el: HTMLElement | null) => el?.focus({ preventScroll: true });

type BriefItem = {
  notionId: string;
  topic: string;
  minutes: number;
  why: string;
  isTechnique: boolean;
  variation?: string;
  sheetMusicUrl?: string;
  key?: string; // concert key the brief picked for today — used when the topic names none
  part?: SessionPart; // which of the four parts, when the brief sets it
  coach?: PatternCoachPlan; // pattern coach: which item's progress, and today's keys
  tuneStep?: { rung: string; part: { startBar: number; endBar: number } | null }; // the adaptive coach's step for a tune
  drone?: string; // fun ending: a concert key to drone in while you improvise
  assignment?: AssignmentCard; // teacher's work: its notes in today's key
};

function formatTimer(totalSeconds: number): string {
  const m = Math.floor(totalSeconds / 60);
  const s = totalSeconds % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function toEmbedUrl(url: string): string | null {
  try {
    const u = new URL(url);
    const id = u.hostname.includes('youtu.be') ? u.pathname.slice(1) : u.searchParams.get('v');
    return id ? `https://www.youtube.com/embed/${id}` : null;
  } catch {
    return null;
  }
}

function briefAsPlanText(items: BriefItem[]): string {
  return items
    .map(
      (item, i) =>
        `${i + 1}. ${item.topic} (${item.minutes} min) — ${item.why}${item.variation ? `\n   Try: ${item.variation}` : ''}`
    )
    .join('\n');
}

export default function SessionPlayer({
  items,
  log,
  weakestTopic,
  youtube,
  onComplete,
  onExit,
}: {
  items: BriefItem[];
  log: PracticeLogEntry[];
  weakestTopic?: string;
  youtube?: { url: string; title: string } | null;
  onComplete: (actualMinutes: Record<string, number>, changedTempos: Record<string, number>) => void;
  onExit: () => void;
}) {
  // A session saved earlier today (refresh, swipe back, crash) picks up where it left off, paused
  const [saved] = useState(() => loadSession<BriefItem>());
  const resumed = saved?.stage === 'playing' && saved.items.length > 0 ? saved : null;
  const [sessionItems, setSessionItems] = useState<BriefItem[]>(resumed?.items ?? items);
  const [currentIndex, setCurrentIndex] = useState(() =>
    resumed ? Math.min(resumed.currentIndex, resumed.items.length - 1) : 0
  );
  // Time is kept per item, so Previous and back again resumes the clock instead of resetting it.
  // The running stretch is measured from a timestamp (not counted ticks), so it stays right even
  // when the browser slows timers in a background tab.
  const [elapsedByItem, setElapsedByItem] = useState<Record<string, number>>(resumed?.elapsedByItem ?? {});
  const [runStartedAt, setRunStartedAt] = useState<number | null>(() => (resumed ? null : Date.now())); // a fresh start runs at once
  const [, setTick] = useState(0);
  const running = runStartedAt !== null;
  const [sheetUrls, setSheetUrls] = useState<Record<string, string>>(() =>
    Object.fromEntries(items.filter(i => i.sheetMusicUrl).map(i => [i.notionId, i.sheetMusicUrl!]))
  );
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const [showExitConfirm, setShowExitConfirm] = useState(false);
  // Done pressed with under SHORT_SECONDS on the clock: ask before logging (usually a missed timer tap)
  const [shortDone, setShortDone] = useState(false);
  const actuals = useRef<Record<string, number>>(resumed?.actuals ?? {});
  // Tempos changed mid-session, by Notion ID — saved back to Notion on submit so next session starts there
  const [changedTempos, setChangedTempos] = useState<Record<string, number>>(resumed?.changedTempos ?? {});
  const fileInputRef = useRef<HTMLInputElement>(null);
  // Which reference tab is open — the metronome steps back while you play along with a recording
  const [openTab, setOpenTab] = useState<string | null>(null);

  const current = sessionItems[currentIndex];
  // A card that holds several keys (teacher's work, your own breakdown): which one you're on
  const [keyIndex, setKeyIndex] = useState(0);
  const cardKeys = current.assignment?.keys ?? [];
  const playKey = cardKeys[Math.min(keyIndex, cardKeys.length - 1)] ?? current.key;

  function secondsOn(id: string): number {
    const base = elapsedByItem[id] ?? 0;
    return id === current.notionId && runStartedAt !== null ? base + (Date.now() - runStartedAt) / 1000 : base;
  }
  const elapsedSeconds = Math.floor(secondsOn(current.notionId));

  /** Stop the clock, folding the running stretch into the current item's total. */
  function pauseClock() {
    if (runStartedAt === null) return;
    setElapsedByItem(prev => ({ ...prev, [current.notionId]: secondsOn(current.notionId) }));
    setRunStartedAt(null);
  }

  function toggleClock() {
    if (running) pauseClock();
    else setRunStartedAt(Date.now());
  }

  /** Move to another item: bank this item's time, then start that item's clock. */
  function moveTo(index: number) {
    pauseClock();
    setShortDone(false);
    setOpenTab(null);
    setKeyIndex(0);
    setCurrentIndex(index);
    setRunStartedAt(Date.now());
  }
  const currentEntry = log.find(e => e.id === current.notionId);
  // Items added from the chat don't carry their sheet, so look on the practice item too
  const currentSheetUrl = sheetUrls[current.notionId] || currentEntry?.sheetMusicUrl;
  // A tune item (added from Tunes, or the starter's suggested tune) gets the tune tools
  // A tune item, a starter tune, or another goal's recap card opens the tune player
  const currentTuneId = playerTuneId(current, currentEntry);
  // A tune's first look only asks you to listen: a recording, not the whole ladder
  const listenTuneId = listenTuneIdOf(current);

  // What there is to read comes from lib/materials.ts, shared with the plan's pre-session check
  const notationData = useMemo(() => itemNotation(current, playKey), [current, playKey]);
  const coach = useMemo(() => itemCoach(current, currentEntry), [current, currentEntry]);

  const embedUrl = useMemo(() => {
    if (!youtube || current.topic !== weakestTopic) return null;
    return toEmbedUrl(youtube.url);
  }, [current.topic, weakestTopic, youtube]);

  async function handleSheetMusicSelect(file: File) {
    setUploading(true);
    setUploadError('');
    try {
      const url = await uploadSheetMusic(current.notionId, file);
      setSheetUrls(prev => ({ ...prev, [current.notionId]: url }));
    } catch (e: any) {
      setUploadError(e.message || 'Upload failed');
    } finally {
      setUploading(false);
    }
  }

  // Redraw the clock while it runs (the time itself comes from the timestamp)
  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => setTick(t => t + 1), 500);
    return () => clearInterval(id);
  }, [running]);

  // Keep the screen awake for the whole session: a phone or tablet on the stand would otherwise
  // dim and lock mid-tune. The browser drops the lock when the tab is hidden, so take it again
  // when you come back.
  useEffect(() => {
    if (!('wakeLock' in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    let cancelled = false;
    const acquire = () => {
      if (document.visibilityState !== 'visible') return;
      navigator.wakeLock
        .request('screen')
        .then(l => {
          if (cancelled) l.release().catch(() => {});
          else lock = l;
        })
        .catch(() => {}); // refused (low battery, unsupported): the session still works
    };
    acquire();
    document.addEventListener('visibilitychange', acquire);
    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', acquire);
      lock?.release().catch(() => {});
    };
  }, []);

  // Save progress as you go, so a refresh or crash resumes here (see sessionProgress.ts)
  const elapsedForSave = Math.floor(secondsOn(current.notionId) / 5); // re-save every 5 s while running
  useEffect(() => {
    saveSession<BriefItem>({
      items: sessionItems,
      currentIndex,
      elapsedByItem: { ...elapsedByItem, [current.notionId]: secondsOn(current.notionId) },
      actuals: actuals.current,
      changedTempos,
      stage: 'playing',
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionItems, currentIndex, elapsedByItem, changedTempos, elapsedForSave]);

  function goBack() {
    if (currentIndex === 0) return;
    moveTo(currentIndex - 1);
  }

  function finish(nextActuals: Record<string, number>) {
    if (Object.keys(nextActuals).length === 0) {
      // Everything was skipped: nothing to rate or log
      clearSession();
      onExit();
      return;
    }
    saveSession<BriefItem>({
      items: sessionItems,
      currentIndex,
      elapsedByItem,
      actuals: nextActuals,
      changedTempos,
      stage: 'review',
    });
    onComplete(nextActuals, changedTempos);
  }

  /** Done: log this item's time and move on. `minutes` overrides the clock; null skips the item. */
  function markDone(minutes?: number | null) {
    if (minutes === undefined && elapsedSeconds < SHORT_SECONDS) {
      pauseClock();
      setShortDone(true);
      return;
    }
    if (minutes === null) delete actuals.current[current.notionId];
    else actuals.current[current.notionId] = minutes ?? Math.max(1, Math.round(elapsedSeconds / 60));

    if (currentIndex + 1 < sessionItems.length) {
      moveTo(currentIndex + 1);
    } else {
      pauseClock();
      setShortDone(false);
      finish(actuals.current);
    }
  }

  // Mid-session plan edits from the coach chat apply here, not back on the main screen —
  // editing the item you're currently on resets the timer since it's now a different task.
  function applyProposal(proposal: PlanProposal) {
    const currentNotionId = sessionItems[currentIndex]?.notionId;
    let next = [...sessionItems];
    let currentAffected = false;
    let newIndex = currentIndex;

    const findInInventory = (topic?: string) =>
      topic ? log.find(e => e.topic.toLowerCase() === topic.toLowerCase()) : undefined;

    if (proposal.action === 'remove') {
      const idx = next.findIndex(i => i.topic.toLowerCase() === proposal.targetTopic?.toLowerCase());
      if (idx !== -1 && next.length > 1) {
        currentAffected = next[idx].notionId === currentNotionId;
        next.splice(idx, 1);
        if (idx < newIndex) newIndex -= 1;
        newIndex = Math.min(newIndex, next.length - 1);
      }
    } else if (proposal.action === 'adjust_minutes') {
      next = next.map(i =>
        i.topic.toLowerCase() === proposal.targetTopic?.toLowerCase() && proposal.minutes
          ? { ...i, minutes: proposal.minutes }
          : i
      );
    } else if (proposal.action === 'add') {
      const entry = findInInventory(proposal.newTopic);
      if (entry) {
        next.push({
          notionId: entry.id,
          topic: entry.topic,
          minutes: proposal.minutes ?? 10,
          why: proposal.reason,
          isTechnique: false,
        });
      }
    } else if (proposal.action === 'swap') {
      const entry = findInInventory(proposal.newTopic);
      const idx = next.findIndex(i => i.topic.toLowerCase() === proposal.targetTopic?.toLowerCase());
      if (entry && idx !== -1) {
        currentAffected = next[idx].notionId === currentNotionId;
        next[idx] = {
          notionId: entry.id,
          topic: entry.topic,
          minutes: proposal.minutes ?? next[idx].minutes,
          why: proposal.reason,
          isTechnique: false,
        };
      }
    }

    setSessionItems(next);
    if (newIndex !== currentIndex) setCurrentIndex(newIndex);
    if (currentAffected) {
      // A different task now: its own clock, started fresh
      setRunStartedAt(Date.now());
      setShortDone(false);
    }
  }

  // Guardrail for silent partial-logging: exiting mid-session used to discard completed items
  // with no write-back and no confirmation. Anything already marked done gets a choice instead.
  // The item you're on counts too once it has real time on it.
  const currentCounts = !(current.notionId in actuals.current) && elapsedSeconds >= SHORT_SECONDS;
  const doneSoFar = Object.keys(actuals.current).length + (currentCounts ? 1 : 0);

  function requestExit() {
    if (doneSoFar > 0) {
      setShowExitConfirm(true);
    } else {
      discard();
    }
  }

  function logSoFar() {
    pauseClock();
    const next = { ...actuals.current };
    if (currentCounts) next[current.notionId] = Math.max(1, Math.round(elapsedSeconds / 60));
    finish(next);
  }

  function discard() {
    clearSession();
    onExit();
  }

  // The practice bar's real height (it wraps to more rows on narrow phones) → a CSS variable used
  // for the page's bottom padding and for lifting the Music Coach button above the bar on phones.
  const [minutes, seconds] = formatTimer(elapsedSeconds).split(':');
  const barRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const bar = barRef.current;
    if (!bar) return;
    const root = document.documentElement;
    const observer = new ResizeObserver(([entry]) => {
      root.style.setProperty('--practice-bar-h', `${Math.ceil(entry.borderBoxSize[0].blockSize)}px`);
    });
    observer.observe(bar);
    return () => {
      observer.disconnect();
      root.style.removeProperty('--practice-bar-h');
    };
  }, []);

  const targetSeconds = current.minutes * 60;
  const progress = Math.min(elapsedSeconds / targetSeconds, 1) * 100;
  const overtime = elapsedSeconds > targetSeconds;

  // Reference material for this item, shown as tabs (only the ones that exist). Notation opens
  // first when there is one; only the open tab is mounted, so the video loads only when asked for.
  const refTabs = [
    listenTuneId && { value: 'listen', label: 'Listen', icon: <Video aria-hidden /> },
    currentTuneId && { value: 'tune', label: 'Play along', icon: <Disc3 aria-hidden /> },
    coach && { value: 'pattern', label: 'Pattern coach', icon: <Gauge aria-hidden /> },
    notationData && { value: 'notation', label: 'Notation', icon: <Music aria-hidden /> },
    embedUrl && { value: 'video', label: 'Video', icon: <Video aria-hidden /> },
    // Sheet music is saved to the item's Notion page, so only items that have one get the tab
    !isVirtualId(current.notionId) && { value: 'sheet', label: 'Sheet music', icon: <ImageIcon aria-hidden /> },
  ].filter(Boolean) as { value: string; label: string; icon: React.ReactNode }[];
  const defaultTab = listenTuneId ? 'listen' : currentTuneId ? 'tune' : coach ? 'pattern' : notationData ? 'notation' : currentSheetUrl ? 'sheet' : embedUrl ? 'video' : 'sheet';
  const isLast = currentIndex === sessionItems.length - 1;
  const activeTab = refTabs.length === 0 ? null : refTabs.length === 1 ? refTabs[0].value : openTab ?? defaultTab;
  // On a tune the title sits left, beside the tabs, to leave the chart room: it's read from the stand.
  // That holds for every tab, so nothing moves when you switch.
  const onTune = !!currentTuneId;
  // The sheet music takes the chart's place inside the tune player, so the recording keeps playing
  const sheetInTune = onTune && activeTab === 'sheet';

  const replaceSheet = (
    <Button variant="ghost" size="sm" onClick={() => fileInputRef.current?.click()} disabled={uploading}>
      <ImagePlus />
      {uploading ? 'Uploading…' : 'Replace image'}
    </Button>
  );
  const sheetPanel = (
    <div className="flex flex-col items-center gap-3">
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={e => {
          const file = e.target.files?.[0];
          if (file) handleSheetMusicSelect(file);
          e.target.value = '';
        }}
      />
      {onTune && (
        <div className="flex min-h-9 w-full items-center justify-between gap-3">
          <h3>Sheet music</h3>
          {currentSheetUrl && replaceSheet}
        </div>
      )}
      {currentSheetUrl ? (
        <>
          <Dialog>
            <DialogTrigger
              aria-label="Enlarge the sheet music"
              className="block w-full cursor-zoom-in overflow-hidden rounded-inset border border-border bg-background outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={currentSheetUrl}
                alt={`Sheet music excerpt for ${current.topic}`}
                className={cn('w-full', !onTune && 'max-h-72 object-contain')}
              />
            </DialogTrigger>
            {/* As wide as the screen, to read from the stand; a tall page scrolls */}
            <DialogContent className="max-h-dvh sm:max-h-[calc(100dvh-2rem)] sm:max-w-none">
              <DialogTitle>{current.topic}</DialogTitle>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={currentSheetUrl} alt={`Sheet music for ${current.topic}, enlarged`} className="w-full rounded-inset bg-background" />
            </DialogContent>
          </Dialog>
          {!onTune && replaceSheet}
        </>
      ) : (
        // Empty state: the one action says what goes here
        <div className={cn('flex w-full flex-col items-center justify-center gap-3 rounded-inset border border-dashed border-border px-4 py-8 text-center', onTune && 'min-h-52')}>
          <ImagePlus className="size-6 text-muted-foreground" aria-hidden />
          <Button variant="outline" size="sm" onClick={() => fileInputRef.current?.click()} disabled={uploading}>
            {uploading ? 'Uploading…' : 'Add sheet music'}
          </Button>
        </div>
      )}
      {uploadError && (
        <p className="text-xs text-destructive" role="alert">
          {uploadError}
        </p>
      )}
    </div>
  );

  const refPanels: Record<string, React.ReactNode> = {
    listen: listenTuneId && <TuneListen key={current.notionId} tuneId={listenTuneId} />,
    tune: currentTuneId && (
      <TunePlayer
        key={current.notionId}
        tuneId={currentTuneId}
        itemId={current.notionId}
        startStep={current.tuneStep}
        sheet={sheetInTune ? sheetPanel : undefined}
      />
    ),
    pattern: coach && (
      <PatternCoach
        key={current.notionId}
        itemId={coach.itemId}
        conceptId={coach.conceptId}
        patternId={coach.pattern}
        fixedKeys={coach.fixed ? { recap: coach.recap, newKeys: coach.newKeys, of: coach.of } : undefined}
        startBpm={changedTempos[current.notionId] ?? current.coach?.bpm ?? currentEntry?.tempoBpm}
      />
    ),
    notation: notationData &&
      (current.assignment && playKey ? (
        <AssignmentCoach key={`${current.notionId}:${playKey}`} card={current.assignment} concertKey={playKey} notation={notationData} />
      ) : (
        <MusicNotation data={notationData} />
      )),
    video: embedUrl && (
      <div className="flex flex-col gap-2">
        {/* Guardrail (CLAUDE.md): the video is a candidate, not a confirmed match */}
        <p className="text-center text-xs text-muted-foreground">
          Suggested: check it matches <span className="font-medium">{current.topic}</span>
        </p>
        <div className="aspect-video w-full overflow-hidden rounded-inset border border-border">
          <iframe
            src={embedUrl}
            title={youtube!.title}
            loading="lazy"
            className="h-full w-full"
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
            allowFullScreen
          />
        </div>
      </div>
    ),
    sheet: sheetPanel,
  };

  return (
    // Bottom padding clears the fixed practice bar so no content is ever hidden behind it
    <div className="flex flex-col gap-4 pb-[calc(var(--practice-bar-h,13rem)+1.5rem)]">
      {/* Today's session as a thin strip along the top: one segment per item, sized by its minutes.
          Replaces the old left rail, so the music gets the full width. */}
      <nav aria-label="Today's session">
        <ol className="flex w-full gap-1.5">
          {sessionItems.map((item, i) => {
            const isDone = i < currentIndex;
            const isCurrent = i === currentIndex;
            return (
              <li
                key={item.notionId}
                style={{ flexGrow: item.minutes, flexBasis: 0 }}
                className="flex min-w-0 flex-col gap-1"
                aria-current={isCurrent ? 'step' : undefined}
              >
                <span
                  className={cn('h-1.5 rounded-full', isCurrent ? 'ring-2 ring-ring' : !isDone && 'opacity-30')}
                  style={{ background: partColor(partOf(item)) }}
                  title={PART_LABEL[partOf(item)]}
                />
                <span
                  className={cn(
                    'flex items-center gap-1 truncate text-xs',
                    isCurrent ? 'font-medium text-foreground' : 'hidden text-muted-foreground sm:flex',
                    isDone && 'line-through'
                  )}
                  title={`${item.topic} · ${item.minutes} min`}
                >
                  {isDone && <Check className="size-3 shrink-0" aria-label="done" />}
                  <span className="truncate">{item.topic}</span>
                </span>
              </li>
            );
          })}
        </ol>
      </nav>

      <div className="min-w-0">
        <div className="mb-4 flex items-center justify-between">
          <Badge variant="outline">
            Item {currentIndex + 1} of {sessionItems.length}
          </Badge>
          <Button variant="ghost" size="sm" onClick={requestExit}>
            Exit session
          </Button>
        </div>

        {showExitConfirm && (
          <div className="mb-4 flex flex-col gap-3 rounded-inset border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm">
            <p className="text-foreground">
              You&apos;ve practiced {doneSoFar} of {sessionItems.length} items
              {currentCounts ? ', counting the one you\'re on' : ''}.
            </p>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" onClick={logSoFar} className="pointer-coarse:h-11">
                Log what I&apos;ve done
              </Button>
              <Button size="sm" variant="outline" onClick={discard} className="pointer-coarse:h-11">
                Discard entirely
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setShowExitConfirm(false)} className="pointer-coarse:h-11">
                Keep practicing
              </Button>
            </div>
          </div>
        )}

        <div className={cn('flex flex-col rounded-surface border border-border bg-card px-4 sm:px-8', onTune ? 'gap-5 py-5 sm:py-6' : 'gap-6 py-6 sm:py-8')}>
          {/* Item header — what to practice and why */}
          <div className={cn('flex flex-col', onTune ? 'gap-0.5' : 'mx-auto max-w-2xl items-center gap-2 text-center')}>
            <h2 className="text-2xl text-foreground sm:text-4xl">{current.topic}</h2>
            <p className="max-w-xl text-base text-pretty text-foreground/80">{current.why}</p>
            {!!current.assignment?.howTo.length && (
              <ol className="mt-1 flex max-w-xl list-decimal flex-col gap-1 pl-5 text-left text-base text-foreground/80">
                {current.assignment.howTo.map((step, i) => (
                  <li key={i}>{step}</li>
                ))}
              </ol>
            )}
            {current.drone && (
              <div className="mt-2">
                <Drone key={current.notionId} concertKey={current.drone} />
              </div>
            )}
            {current.isTechnique && current.variation && (
              <p className="flex max-w-xl gap-1.5 text-left text-sm font-medium text-primary">
                <CornerDownRight className="mt-0.5 size-4 shrink-0" aria-hidden />
                {current.variation}
              </p>
            )}
          </div>

          {/* Reference material — one panel, one view at a time. Not for the warm-up or other
              app-made cards with nothing to show; cards the app built with notes (the pattern coach's
              recap, related exercise and key cards, a tune's first look or recap) get theirs. */}
          {cardKeys.length > 1 && (
            // One card, many keys: step through them here instead of a card per key
            <div className="mx-auto flex w-full max-w-2xl flex-col items-center gap-3">
              <div className="flex items-center gap-3">
                <Button
                  variant="outline"
                  size="icon"
                  aria-label="Previous key"
                  disabled={keyIndex === 0}
                  onClick={() => setKeyIndex(i => Math.max(0, i - 1))}
                  className="pointer-coarse:size-11">
                  <ChevronLeft aria-hidden />
                </Button>
                <p className="min-w-40 text-center text-lg" aria-live="polite">
                  <span className="font-semibold">{keyLabel(playKey ?? '')}</span>
                  <span className="text-muted-foreground"> · key {keyIndex + 1} of {cardKeys.length}</span>
                </p>
                <Button
                  variant="outline"
                  size="icon"
                  aria-label="Next key"
                  disabled={keyIndex >= cardKeys.length - 1}
                  onClick={() => setKeyIndex(i => Math.min(cardKeys.length - 1, i + 1))}
                  className="pointer-coarse:size-11">
                  <ChevronRight aria-hidden />
                </Button>
              </div>
              <div className="flex flex-wrap justify-center gap-1.5" role="group" aria-label="Today's keys">
                {cardKeys.map((k, i) => (
                  <button
                    key={k}
                    type="button"
                    aria-pressed={i === keyIndex}
                    onClick={() => setKeyIndex(i)}
                    className={cn(
                      'min-w-9 rounded-control px-2 py-1 text-sm pointer-coarse:min-h-11',
                      i === keyIndex ? 'bg-primary text-primary-foreground' : i < keyIndex ? 'bg-secondary text-foreground' : 'text-muted-foreground'
                    )}>
                    {keyLabel(k)}
                  </button>
                ))}
              </div>
            </div>
          )}

          {(!isRoutineId(current.notionId) || coach || notationData || currentTuneId || listenTuneId || current.assignment) && refTabs.length > 0 && (
            // The tune player takes the full width (its chart is read from the stand); the rest stays narrow
            <div className={cn('mx-auto w-full', onTune ? 'max-w-none' : 'border-t border-border pt-6', !onTune && (activeTab === 'pattern' ? 'max-w-4xl' : 'max-w-2xl'))}>
              {refTabs.length > 1 ? (
                // Keyed per item so each item opens on its own best tab
                <Tabs
                  key={current.notionId}
                  value={openTab && refTabs.some(t => t.value === openTab) ? openTab : defaultTab}
                  onValueChange={v => setOpenTab(String(v))}
                  className={cn('flex flex-col gap-4', onTune ? 'items-start' : 'items-center')}>
                  <TabsList aria-label="Reference material" className={cn(onTune && 'md:-mt-18 md:self-end')}>
                    {refTabs.map(t => (
                      <TabsTrigger key={t.value} value={t.value}>
                        {t.icon}
                        {t.label}
                      </TabsTrigger>
                    ))}
                  </TabsList>
                  {onTune && (
                    // One panel for both tabs, so the player isn't restarted by switching
                    <TabsContent key="tune" value={sheetInTune ? 'sheet' : 'tune'} className="w-full">
                      {refPanels.tune}
                    </TabsContent>
                  )}
                  {refTabs
                    .filter(t => !onTune || (t.value !== 'tune' && t.value !== 'sheet'))
                    .map(t => (
                      <TabsContent key={t.value} value={t.value} className={cn('w-full', onTune && 'mx-auto max-w-2xl')}>
                        {refPanels[t.value]}
                      </TabsContent>
                    ))}
                </Tabs>
              ) : (
                refPanels[refTabs[0].value]
              )}
            </div>
          )}
        </div>
      </div>

      {/* Practice bar — fixed to the bottom so the timer, metronome and Previous / Done are always in reach.
          Left: the two tools, each with its own play toggle. Right: navigation. Every piece is the same
          height (PRACTICE_BAR_HEIGHT). Full width; the right padding leaves the
          Music Coach button sitting inside the bar's right edge. */}
      <div
        ref={barRef}
        role="region"
        aria-label="Practice controls"
        className="fixed inset-x-0 bottom-0 z-30 transition-[right] duration-200 ease-out lg:right-(--coach-w) border-t border-border bg-material backdrop-blur-xl backdrop-saturate-150"
      >
        <div className="flex flex-wrap items-center gap-3 px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] lg:flex-nowrap lg:px-6 lg:pr-48">
          {shortDone ? (
            // Done with almost nothing on the clock: the question takes the bar's place until it's
            // answered. Keep practicing sits where Done was, so a double tap can't log anything.
            <>
              <div
                ref={focusOnShow}
                tabIndex={-1}
                role="alert"
                className="flex w-full items-center gap-3 outline-none md:min-h-20 md:pr-32 lg:w-auto lg:pr-0"
              >
                <TimerOff className="size-6 shrink-0 text-warning" aria-hidden />
                <div>
                  <p className="text-lg font-semibold">Only {formatTimer(elapsedSeconds)} on the clock</p>
                  <p className="text-sm text-muted-foreground">Did the timer miss your practice?</p>
                </div>
              </div>
              <div className="flex w-full flex-wrap gap-2 sm:flex-nowrap lg:ml-auto lg:w-auto">
                <Button onClick={() => markDone(current.minutes)} className={cn(PRACTICE_BAR_HEIGHT, 'w-full sm:w-auto sm:flex-1 lg:flex-none')}>
                  <Check aria-hidden />
                  Log the planned {current.minutes} min
                </Button>
                <Button variant="outline" onClick={() => markDone(null)} className={cn(PRACTICE_BAR_HEIGHT, 'flex-1 lg:flex-none')}>
                  Skip this item
                </Button>
                <Button
                  variant="ghost"
                  onClick={() => {
                    setShortDone(false);
                    setRunStartedAt(Date.now());
                  }}
                  className={cn(PRACTICE_BAR_HEIGHT, 'flex-1 lg:flex-none')}
                >
                  Keep practicing
                </Button>
              </div>
            </>
          ) : (
            <>
              <PracticeModule
                label="Timer"
                running={running}
                onToggle={toggleClock}
                startLabel="Start timer"
                stopLabel="Pause timer"
                className="min-w-40 flex-1 sm:flex-none"
                footer={
                  // Progress along the bottom edge — fills toward this item's target time
                  <div
                    className="absolute inset-x-0 bottom-0 h-1 bg-muted"
                    role="progressbar"
                    aria-label="Time on this item"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={Math.round(progress)}
                  >
                    <div
                      className={cn('h-full transition-[width]', overtime ? 'bg-primary' : 'bg-primary/70')}
                      style={{ width: `${progress}%` }}
                    />
                  </div>
                }
              >
                <div className="flex items-baseline gap-1.5">
                  <span className={cn('text-2xl font-semibold tabular-nums', overtime ? 'text-primary' : 'text-foreground')}>
                    {/* Digits keep one width as they tick; the colon keeps its own narrow one */}
                    {minutes}
                    <span className="normal-nums">:</span>
                    {seconds}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {overtime ? `+${formatTimer(elapsedSeconds - targetSeconds)} over` : `of ${current.minutes} min`}
                  </span>
                </div>
              </PracticeModule>

              {/* Keyed per item so it resets to that item's Notion settings (or this session's changed tempo) */}
              <Metronome
                key={current.notionId}
                // Steps back (still usable) while a recording is the timekeeper
                className={cn(
                  'min-w-56 flex-1 sm:flex-none',
                  (activeTab === 'tune' || sheetInTune || activeTab === 'pattern' || (activeTab === 'notation' && !!current.assignment)) && 'opacity-50 transition-opacity focus-within:opacity-100 hover:opacity-100'
                )}
                initialBpm={changedTempos[current.notionId] ?? currentEntry?.tempoBpm}
                timeSignature={currentEntry?.timeSignature}
                subdivision={currentEntry?.subdivision}
                onBpmChange={bpm => setChangedTempos(prev => ({ ...prev, [current.notionId]: bpm }))}
              />

              {/* Navigation — Done is the one primary action. "Previous" (not "Back") so it can't be
                  mistaken for leaving the session. */}
              <div className="flex w-full gap-2 lg:ml-auto lg:w-auto">
                <Button
                  variant="outline"
                  onClick={goBack}
                  disabled={currentIndex === 0}
                  className={cn(PRACTICE_BAR_HEIGHT, 'px-5')}
                >
                  <ArrowLeft />
                  Previous
                </Button>
                <Button onClick={() => markDone()} className={cn(PRACTICE_BAR_HEIGHT, 'flex-1 px-6 lg:flex-none')}>
                  <Check />
                  {isLast ? 'Done — Finish' : 'Done — Next'}
                </Button>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Music Coach — right-hand panel, closed at the start of a session so the music stays in view */}
      <ChatOverlay
        log={log}
        plan={briefAsPlanText(sessionItems)}
        onApplyProposal={applyProposal}
        aboveBar
      />
    </div>
  );
}
