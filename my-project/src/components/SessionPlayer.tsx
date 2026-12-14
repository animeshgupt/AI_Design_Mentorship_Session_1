'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Disc3, ImagePlus, ArrowLeft, CornerDownRight, Image as ImageIcon, Music, Video } from 'lucide-react';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import MusicNotation from '@/components/MusicNotation';
import Metronome from '@/components/Metronome';
import PracticeModule, { PRACTICE_BAR_HEIGHT } from '@/components/PracticeModule';
import ChatOverlay from '@/components/ChatOverlay';
import { parseTechniqueItem, generateNotation } from '@/lib/notation';
import type { PracticeLogEntry } from '@/lib/notion';
import type { PlanProposal } from '@/lib/planProposal';
import { isRoutineId, isVirtualId } from '@/lib/routine';
import TunePlayer from '@/components/TunePlayer';
import { stageOf } from '@/lib/tuneStage';

type BriefItem = {
  notionId: string;
  topic: string;
  minutes: number;
  why: string;
  isTechnique: boolean;
  variation?: string;
  sheetMusicUrl?: string;
  key?: string; // concert key the brief picked for today — used when the topic names none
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
  const [sessionItems, setSessionItems] = useState<BriefItem[]>(items);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [running, setRunning] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [sheetUrls, setSheetUrls] = useState<Record<string, string>>(() =>
    Object.fromEntries(items.filter(i => i.sheetMusicUrl).map(i => [i.notionId, i.sheetMusicUrl!]))
  );
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const [showExitConfirm, setShowExitConfirm] = useState(false);
  const actuals = useRef<Record<string, number>>({});
  // Tempos changed mid-session, by Notion ID — saved back to Notion on submit so next session starts there
  const [changedTempos, setChangedTempos] = useState<Record<string, number>>({});
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const current = sessionItems[currentIndex];
  const currentSheetUrl = sheetUrls[current.notionId];
  const currentEntry = log.find(e => e.id === current.notionId);
  // A tune item (added from Tunes, or the starter's suggested tune) gets the tune tools
  const currentTuneId =
    currentEntry?.tune ||
    (current.notionId.startsWith('starter:tune:') ? current.notionId.slice('starter:tune:'.length) : '');

  const notationData = useMemo(() => {
    if (!current.isTechnique) return null;
    const parsed = parseTechniqueItem(current.topic, current.key);
    return parsed ? generateNotation(parsed) : null;
  }, [current.topic, current.isTechnique, current.key]);

  const embedUrl = useMemo(() => {
    if (!youtube || current.topic !== weakestTopic) return null;
    return toEmbedUrl(youtube.url);
  }, [current.topic, weakestTopic, youtube]);

  async function handleSheetMusicSelect(file: File) {
    setUploading(true);
    setUploadError('');
    try {
      const ext = file.name.split('.').pop() || 'png';
      const fileName = `${current.notionId}-${Date.now()}.${ext}`;
      const form = new FormData();
      form.append('file', file, fileName);
      form.append('fileName', fileName);

      const uploadRes = await fetch('/api/upload-sheet-music', { method: 'POST', body: form });
      const uploadJson = await uploadRes.json();
      if (!uploadRes.ok) throw new Error(uploadJson.error);

      await fetch('/api/sheet-music', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: current.notionId, url: uploadJson.url }),
      });

      setSheetUrls(prev => ({ ...prev, [current.notionId]: uploadJson.url }));
    } catch (e: any) {
      setUploadError(e.message || 'Upload failed');
    } finally {
      setUploading(false);
    }
  }

  useEffect(() => {
    if (running) {
      intervalRef.current = setInterval(() => setElapsedSeconds(s => s + 1), 1000);
    }
    return () => {
      if (intervalRef.current) clearInterval(intervalRef.current);
    };
  }, [running]);

  function goBack() {
    if (currentIndex === 0) return;
    setRunning(false);
    setElapsedSeconds(0);
    setCurrentIndex(i => i - 1);
  }

  function markDone() {
    setRunning(false);
    actuals.current[current.notionId] = Math.max(1, Math.round(elapsedSeconds / 60));
    setElapsedSeconds(0);

    if (currentIndex + 1 < sessionItems.length) {
      setCurrentIndex(i => i + 1);
    } else {
      onComplete(actuals.current, changedTempos);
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
      setRunning(false);
      setElapsedSeconds(0);
    }
  }

  // Guardrail for silent partial-logging: exiting mid-session used to discard completed items
  // with no write-back and no confirmation. Anything already marked done gets a choice instead.
  function requestExit() {
    if (Object.keys(actuals.current).length > 0) {
      setShowExitConfirm(true);
    } else {
      onExit();
    }
  }

  // The practice bar's real height (it wraps to more rows on narrow phones) → a CSS variable used
  // for the page's bottom padding and for lifting the Music Coach button above the bar on phones.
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
    currentTuneId && { value: 'tune', label: 'Play along', icon: <Disc3 aria-hidden /> },
    notationData && { value: 'notation', label: 'Notation', icon: <Music aria-hidden /> },
    embedUrl && { value: 'video', label: 'Video', icon: <Video aria-hidden /> },
    // Sheet music is saved to the item's Notion page, so only items that have one get the tab
    !isVirtualId(current.notionId) && { value: 'sheet', label: 'Sheet music', icon: <ImageIcon aria-hidden /> },
  ].filter(Boolean) as { value: string; label: string; icon: React.ReactNode }[];
  const defaultTab = currentTuneId ? 'tune' : notationData ? 'notation' : currentSheetUrl ? 'sheet' : embedUrl ? 'video' : 'sheet';
  const isLast = currentIndex === sessionItems.length - 1;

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
      {currentSheetUrl ? (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={currentSheetUrl}
            alt={`Sheet music excerpt for ${current.topic}`}
            className="max-h-72 w-full rounded-inset border border-border bg-background object-contain"
          />
          <Button variant="ghost" size="sm" onClick={() => fileInputRef.current?.click()} disabled={uploading}>
            <ImagePlus />
            {uploading ? 'Uploading…' : 'Replace image'}
          </Button>
        </>
      ) : (
        // Empty state: say what goes here and give the one action
        <div className="flex w-full flex-col items-center gap-3 rounded-inset border border-dashed border-border px-4 py-8 text-center">
          <ImagePlus className="size-6 text-muted-foreground" aria-hidden />
          <p className="max-w-xs text-sm text-muted-foreground">
            Add a photo or screenshot of the part you&apos;re working on — it stays attached to this item.
          </p>
          <Button variant="outline" size="sm" onClick={() => fileInputRef.current?.click()} disabled={uploading}>
            {uploading ? 'Uploading…' : 'Upload image'}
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
    tune: currentTuneId && (
      <TunePlayer
        key={current.notionId}
        tuneId={currentTuneId}
        itemId={current.notionId}
        initialStage={stageOf(currentEntry?.pattern)}
      />
    ),
    notation: notationData && <MusicNotation data={notationData} />,
    video: embedUrl && (
      <div className="flex flex-col gap-2">
        {/* Guardrail (CLAUDE.md): the video is a candidate, not a confirmed match */}
        <p className="text-center text-xs text-muted-foreground">
          Suggested — verify it actually matches <span className="font-medium">{current.topic}</span>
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
        <p className="text-center text-xs text-muted-foreground">{youtube!.title}</p>
      </div>
    ),
    sheet: sheetPanel,
  };

  return (
    // Bottom padding clears the fixed practice bar so no content is ever hidden behind it
    <div className="flex flex-col items-start gap-6 pb-[calc(var(--practice-bar-h,13rem)+1.5rem)] lg:flex-row lg:pl-56">
      {/* Today's Session — pinned to the left edge on desktop, below the header, full remaining height */}
      <div className="flex w-full shrink-0 flex-col rounded-surface border border-border bg-card text-card-foreground order-2 lg:order-none lg:rounded-none lg:border-0 lg:fixed lg:inset-y-0 lg:left-0 lg:z-10 lg:w-56 lg:border-r lg:border-border">
        <div className="flex flex-col gap-0.5 border-b border-border px-4 py-3">
          <span className="text-sm font-semibold tracking-wider uppercase">
            Today&apos;s Session
          </span>
        </div>
        <div className="min-h-0 p-4 lg:flex-1 lg:overflow-y-auto">
          <ol className="flex flex-col gap-2">
            {sessionItems.map((item, i) => {
              const isDone = i < currentIndex;
              const isCurrent = i === currentIndex;
              return (
                <li
                  key={item.notionId}
                  className={`flex items-center justify-between gap-2 rounded-inset border px-3 py-2 text-sm ${
                    isCurrent
                      ? 'border-primary bg-muted'
                      : isDone
                        ? 'border-border opacity-50'
                        : 'border-border'
                  }`}
                >
                  <span className={isDone ? 'line-through' : ''}>{item.topic}</span>
                  {isDone ? (
                    <Check className="size-3.5 shrink-0 text-muted-foreground" />
                  ) : (
                    <span className="shrink-0 text-xs text-muted-foreground">{item.minutes} min</span>
                  )}
                </li>
              );
            })}
          </ol>
        </div>
      </div>

      <div className="order-1 min-w-0 flex-1 lg:order-none">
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
              You&apos;ve completed {Object.keys(actuals.current).length} of {sessionItems.length} items.
              Log what you&apos;ve done so far, or discard the whole session?
            </p>
            <div className="flex gap-2">
              <Button size="sm" onClick={() => onComplete(actuals.current, changedTempos)}>
                Log completed items
              </Button>
              <Button size="sm" variant="outline" onClick={onExit}>
                Discard entirely
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setShowExitConfirm(false)}>
                Keep practicing
              </Button>
            </div>
          </div>
        )}

        <div className="flex flex-col gap-6 rounded-surface border border-border bg-card px-4 py-6 sm:px-8 sm:py-8">
          {/* Item header — what to practice and why */}
          <div className="mx-auto flex max-w-2xl flex-col items-center gap-2 text-center">
            <span className="text-xs font-medium tracking-widest text-muted-foreground uppercase">
              {isRoutineId(current.notionId) ? 'Warm-up' : current.isTechnique ? 'Technique' : 'Repertoire'}
            </span>
            <h2 className="text-2xl tracking-tight text-balance text-foreground sm:text-4xl">{current.topic}</h2>
            <p className="max-w-xl text-base text-pretty text-foreground/80">{current.why}</p>
            {current.isTechnique && current.variation && (
              <p className="flex max-w-xl gap-1.5 text-left text-sm font-medium text-primary">
                <CornerDownRight className="mt-0.5 size-4 shrink-0" aria-hidden />
                {current.variation}
              </p>
            )}
          </div>

          {/* Reference material — one panel, one view at a time. Not for the warm-up: it has no
              Notion page, so there's nowhere to save sheet music for it. */}
          {!isRoutineId(current.notionId) && refTabs.length > 0 && (
            <div className="mx-auto w-full max-w-2xl border-t border-border pt-6">
              {refTabs.length > 1 ? (
                // Keyed per item so each item opens on its own best tab
                <Tabs key={current.notionId} defaultValue={defaultTab} className="flex flex-col items-center gap-4">
                  <TabsList aria-label="Reference material">
                    {refTabs.map(t => (
                      <TabsTrigger key={t.value} value={t.value}>
                        {t.icon}
                        {t.label}
                      </TabsTrigger>
                    ))}
                  </TabsList>
                  {refTabs.map(t => (
                    <TabsContent key={t.value} value={t.value} className="w-full">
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
          height (PRACTICE_BAR_HEIGHT). Starts right of the desktop sidebar; the right padding leaves the
          Music Coach button sitting inside the bar's right edge. */}
      <div
        ref={barRef}
        role="region"
        aria-label="Practice controls"
        className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-card/95 backdrop-blur supports-[backdrop-filter]:bg-card/80 lg:left-56"
      >
        <div className="flex flex-wrap items-center gap-3 px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] lg:flex-nowrap lg:px-6 lg:pr-56">
          <PracticeModule
            label="Timer"
            running={running}
            onToggle={() => setRunning(r => !r)}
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
              <span className={cn('text-lg font-semibold tabular-nums', overtime ? 'text-primary' : 'text-foreground')}>
                {formatTimer(elapsedSeconds)}
              </span>
              <span className="text-xs text-muted-foreground tabular-nums">
                {overtime ? `+${formatTimer(elapsedSeconds - targetSeconds)} over` : `of ${current.minutes} min`}
              </span>
            </div>
          </PracticeModule>

          {/* Keyed per item so it resets to that item's Notion settings (or this session's changed tempo) */}
          <Metronome
            key={current.notionId}
            className="min-w-56 flex-1 sm:flex-none"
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
            <Button onClick={markDone} className={cn(PRACTICE_BAR_HEIGHT, 'flex-1 px-6 lg:flex-none')}>
              <Check />
              {isLast ? 'Done — Finish' : 'Done — Next'}
            </Button>
          </div>
        </div>
      </div>

      {/* Coach Chat — floating Music Coach button that expands the chat as an overlay */}
      <ChatOverlay
        log={log}
        plan={briefAsPlanText(sessionItems)}
        onApplyProposal={applyProposal}
        subtitle="Edit today's plan on the fly"
        aboveBar
      />
    </div>
  );
}
