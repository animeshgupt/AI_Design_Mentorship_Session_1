'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { Play, Pause, Check, ImagePlus, ArrowLeft } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import MusicNotation from '@/components/MusicNotation';
import Metronome from '@/components/Metronome';
import ChatInterface from '@/components/ChatInterface';
import ChatOverlay from '@/components/ChatOverlay';
import { parseTechniqueItem, generateNotation } from '@/lib/notation';
import type { PracticeLogEntry } from '@/lib/notion';
import type { PlanProposal } from '@/lib/planProposal';

type BriefItem = {
  notionId: string;
  topic: string;
  minutes: number;
  why: string;
  isTechnique: boolean;
  variation?: string;
  sheetMusicUrl?: string;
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
  onComplete: (actualMinutes: Record<string, number>) => void;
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
  const [manualOverride, setManualOverride] = useState(false);
  const [showExitConfirm, setShowExitConfirm] = useState(false);
  const [actuals, setActuals] = useState<Record<string, number>>({});
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const current = sessionItems[currentIndex];
  const currentSheetUrl = sheetUrls[current.notionId];

  const notationData = useMemo(() => {
    if (!current.isTechnique) return null;
    const parsed = parseTechniqueItem(current.topic);
    return parsed ? generateNotation(parsed) : null;
  }, [current.notionId, current.topic, current.isTechnique]);

  const embedUrl = useMemo(() => {
    if (!youtube || current.topic !== weakestTopic) return null;
    return toEmbedUrl(youtube.url);
  }, [current.topic, weakestTopic, youtube]);

  useEffect(() => {
    setManualOverride(false);
  }, [current.notionId]);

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
    const next = { ...actuals, [current.notionId]: Math.max(1, Math.round(elapsedSeconds / 60)) };
    setActuals(next);
    setElapsedSeconds(0);

    if (currentIndex + 1 < sessionItems.length) {
      setCurrentIndex(i => i + 1);
    } else {
      onComplete(next);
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
  // with no write-back and no confirmation. Anything already marked done — or time on the item
  // still in progress — gets a choice instead.
  const completedCount = Object.keys(actuals).length;
  const partialMinutes =
    elapsedSeconds > 0 && !(current.notionId in actuals)
      ? Math.max(1, Math.round(elapsedSeconds / 60))
      : 0;
  const hasProgress = completedCount > 0 || partialMinutes > 0;

  function requestExit() {
    if (hasProgress) {
      setRunning(false);
      setShowExitConfirm(true);
    } else {
      onExit();
    }
  }

  function logProgressAndExit() {
    onComplete(
      partialMinutes > 0
        ? { ...actuals, [current.notionId]: partialMinutes }
        : actuals
    );
  }

  // Closing or reloading the tab bypasses requestExit(), so fall back to the browser's own
  // "Leave site?" prompt whenever there's progress that would otherwise be lost silently.
  useEffect(() => {
    if (!hasProgress) return;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [hasProgress]);

  const targetSeconds = current.minutes * 60;
  const progress = Math.min(elapsedSeconds / targetSeconds, 1) * 100;
  const overtime = elapsedSeconds > targetSeconds;

  return (
    <div className="flex flex-col gap-6 items-start lg:flex-row lg:pr-80 lg:pl-56">
      {/* Today's Session — pinned to the left edge on desktop, below the header, full remaining height */}
      <div className="flex w-full shrink-0 flex-col rounded-lg border border-border bg-card text-card-foreground order-2 lg:order-none lg:rounded-none lg:border-0 lg:fixed lg:top-16 lg:left-0 lg:z-10 lg:h-[calc(100vh-4rem)] lg:w-56 lg:border-r lg:border-border">
        <div className="flex flex-col gap-0.5 border-b border-border px-4 py-3">
          <span className="font-heading text-base font-semibold tracking-wider uppercase">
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
                  className={`flex items-center justify-between gap-2 rounded-md border px-3 py-2 text-sm ${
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

      <div className="flex-1 min-w-0 order-1 lg:order-none">
        <div className="mb-4 flex items-center justify-between">
          <Badge variant="outline">
            Item {currentIndex + 1} of {sessionItems.length}
          </Badge>
          <Button variant="ghost" size="sm" onClick={requestExit}>
            Exit session
          </Button>
        </div>

        {showExitConfirm && (
          <div className="mb-4 flex flex-col gap-3 rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm">
            <p className="text-foreground">
              You&apos;ve completed {completedCount} of {sessionItems.length} items
              {partialMinutes > 0 && (
                <>, plus {partialMinutes} min on {current.topic}</>
              )}
              . Log what you&apos;ve done so far, or discard the whole session?
            </p>
            <div className="flex gap-2">
              <Button size="sm" onClick={logProgressAndExit}>
                Log progress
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

        <div className="flex flex-col items-center gap-6 rounded-lg border border-border bg-card px-4 py-8 text-center sm:px-8 sm:py-10">
          {/* Hero — title and description are the focal point of this screen */}
          <div className="flex flex-col gap-2">
            <span className="text-xs font-medium tracking-widest text-muted-foreground uppercase">
              {current.isTechnique ? 'Technique' : 'Repertoire'}
            </span>
            <h2 className="text-2xl font-bold tracking-tight text-foreground sm:text-4xl">{current.topic}</h2>
            <p className="mx-auto max-w-md text-base text-foreground/80">{current.why}</p>
            {current.isTechnique && current.variation && (
              <p className="text-sm font-medium text-primary">↳ {current.variation}</p>
            )}
          </div>

          {/* Everything below is supporting material, visually separated from the hero */}
          <div className="flex w-full flex-col items-center gap-6 border-t border-border pt-6">
            {/* Reference material — grouped together: what to look at */}
            <div className="flex w-full flex-col items-center gap-3">
              {embedUrl && (
                <div className="mx-auto w-full max-w-sm">
                  <p className="mb-1 text-center text-xs text-muted-foreground">
                    Suggested — verify it actually matches <span className="font-medium">{current.topic}</span>
                  </p>
                  <div className="aspect-video w-full overflow-hidden rounded-md border border-border">
                    <iframe
                      src={embedUrl}
                      title={youtube!.title}
                      className="h-full w-full"
                      allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                      allowFullScreen
                    />
                  </div>
                  <p className="mt-1 text-center text-xs text-muted-foreground">{youtube!.title}</p>
                </div>
              )}

              <div className="mx-auto w-full max-w-sm">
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
                {notationData && !manualOverride ? (
                  <div className="flex flex-col gap-2">
                    <MusicNotation data={notationData} />
                    <Button
                      variant="ghost"
                      size="sm"
                      className="self-center"
                      onClick={() => setManualOverride(true)}
                    >
                      Use my own image instead
                    </Button>
                  </div>
                ) : currentSheetUrl ? (
                  <div className="flex flex-col gap-2">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={currentSheetUrl}
                      alt={`Sheet music excerpt for ${current.topic}`}
                      className="max-h-56 w-full rounded-md border border-border object-contain bg-background"
                    />
                    <div className="flex justify-center gap-2">
                      <Button variant="ghost" size="sm" onClick={() => fileInputRef.current?.click()} disabled={uploading}>
                        {uploading ? 'Uploading…' : 'Replace excerpt'}
                      </Button>
                      {notationData && (
                        <Button variant="ghost" size="sm" onClick={() => setManualOverride(false)}>
                          Use generated notation
                        </Button>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-col items-center gap-2">
                    <Button variant="outline" size="sm" onClick={() => fileInputRef.current?.click()} disabled={uploading}>
                      <ImagePlus />
                      {uploading ? 'Uploading…' : 'Attach sheet music excerpt'}
                    </Button>
                    {notationData && (
                      <Button variant="ghost" size="sm" onClick={() => setManualOverride(false)}>
                        Use generated notation instead
                      </Button>
                    )}
                  </div>
                )}
                {uploadError && <p className="mt-1 text-center text-xs text-destructive">{uploadError}</p>}
              </div>
            </div>

            {/* Practice aids — grouped together: what helps you play */}
            <div className="flex w-full max-w-md flex-col items-stretch justify-center gap-3 sm:flex-row">
              <div className="flex flex-1 flex-col items-center gap-2 rounded-md border border-border bg-background p-3">
                <div className="flex items-baseline gap-2">
                  <span className={`text-xl font-semibold tabular-nums ${overtime ? 'text-primary' : 'text-foreground'}`}>
                    {formatTimer(elapsedSeconds)}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    / {current.minutes} min{overtime ? ' — over time' : ''}
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                  <div
                    className={`h-full rounded-full transition-all ${overtime ? 'bg-primary' : 'bg-primary/70'}`}
                    style={{ width: `${progress}%` }}
                  />
                </div>
              </div>

              <Metronome />
            </div>

            {/* Actions */}
            <div className="flex gap-3">
              <Button size="lg" variant="outline" onClick={goBack} disabled={currentIndex === 0}>
                <ArrowLeft />
                Back
              </Button>
              <Button
                size="lg"
                variant="outline"
                onClick={() => setRunning(r => !r)}
                aria-label={running ? 'Pause' : 'Play'}
              >
                {running ? <Pause /> : <Play />}
                {running ? 'Pause' : 'Play'}
              </Button>
              <Button size="lg" onClick={markDone}>
                <Check />
                Done — Next
              </Button>
            </div>
          </div>
        </div>
      </div>

      {/* Coach Chat — desktop only, pinned to the right edge below the header, full remaining height */}
      <div className="hidden lg:fixed lg:top-16 lg:right-0 lg:z-10 lg:flex lg:h-[calc(100vh-4rem)] lg:w-80 lg:flex-col lg:border-l lg:border-border lg:bg-card lg:text-card-foreground">
        <div className="flex flex-col gap-0.5 border-b border-border px-4 py-3">
          <span className="font-heading text-base font-semibold tracking-wider uppercase">
            Practice Chat
          </span>
          <span className="text-sm text-muted-foreground">Edit today's plan on the fly</span>
        </div>
        <div className="min-h-0 flex-1 p-4">
          <ChatInterface
            log={log}
            plan={briefAsPlanText(sessionItems)}
            onApplyProposal={applyProposal}
          />
        </div>
      </div>

      {/* Coach Chat — mobile only, opened via FAB as a full-screen overlay */}
      <ChatOverlay
        log={log}
        plan={briefAsPlanText(sessionItems)}
        onApplyProposal={applyProposal}
        subtitle="Edit today's plan on the fly"
      />
    </div>
  );
}
