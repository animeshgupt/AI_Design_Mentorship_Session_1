'use client';

import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import ChatInterface from '@/components/ChatInterface';
import ChatOverlay from '@/components/ChatOverlay';
import InventoryTable from '@/components/InventoryTable';
import GoalsSummary from '@/components/GoalsSummary';
import SessionGoals from '@/components/SessionGoals';
import SessionTimeline from '@/components/SessionTimeline';
import SessionFeedback from '@/components/SessionFeedback';
import SessionPlayer from '@/components/SessionPlayer';
import StreakPanel from '@/components/StreakPanel';
import TodayRecap from '@/components/TodayRecap';
import type { PracticeLogEntry } from '@/lib/notion';
import type { PlanProposal } from '@/lib/planProposal';

type Mode = 'plan' | 'playing' | 'review';

type TodayItem = { topic: string; minutesPracticed: number; selfRating: number };

type BriefItem = {
  notionId: string;
  topic: string;
  minutes: number;
  why: string;
  isTechnique: boolean;
  variation?: string;
  sheetMusicUrl?: string;
};

type Brief = {
  items: BriefItem[];
  totalMinutes: number;
  weakestTopic: string;
  youtube: { url: string; title: string } | null;
  log: PracticeLogEntry[];
  repeatWarning?: boolean;
};

function briefAsPlanText(brief: Brief): string {
  return brief.items
    .map(
      (item, i) =>
        `${i + 1}. ${item.topic} (${item.minutes} min) — ${item.why}${item.variation ? `\n   Try: ${item.variation}` : ''}`
    )
    .join('\n');
}

export default function PracticeApp() {
  const [brief, setBrief] = useState<Brief | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [mode, setMode] = useState<Mode>('plan');
  const [actualMinutes, setActualMinutes] = useState<Record<string, number>>({});
  const [todayItems, setTodayItems] = useState<TodayItem[] | null>(null);
  const [showGenerator, setShowGenerator] = useState(false);

  useEffect(() => {
    if (mode !== 'plan') return;
    const todayKey = new Date().toISOString().split('T')[0];
    fetch('/api/session-log')
      .then(res => res.json())
      .then(json => {
        if (json.error || !json.configured) return;
        setTodayItems(
          json.recent.filter((r: { practicedAt: string }) => r.practicedAt === todayKey)
        );
      })
      .catch(() => {});
  }, [mode]);

  async function generateBrief() {
    setLoading(true);
    setError('');
    setMode('plan');
    try {
      const res = await fetch('/api/generate-brief');
      const data = await res.json();
      if (data.error) throw new Error(data.error);
      setBrief(data);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }

  function adjustItemMinutes(notionId: string, delta: number) {
    setBrief(prev => {
      if (!prev) return prev;
      const items = prev.items.map(i =>
        i.notionId === notionId ? { ...i, minutes: Math.max(1, i.minutes + delta) } : i
      );
      return { ...prev, items, totalMinutes: items.reduce((sum, i) => sum + i.minutes, 0) };
    });
  }

  function removeItem(notionId: string) {
    setBrief(prev => {
      if (!prev || prev.items.length <= 1) return prev;
      const items = prev.items.filter(i => i.notionId !== notionId);
      return { ...prev, items, totalMinutes: items.reduce((sum, i) => sum + i.minutes, 0) };
    });
  }

  function applyProposal(proposal: PlanProposal) {
    setBrief(prev => {
      if (!prev) return prev;
      let items = [...prev.items];

      const findInInventory = (topic?: string) =>
        topic ? prev.log.find(e => e.topic.toLowerCase() === topic.toLowerCase()) : undefined;

      if (proposal.action === 'remove') {
        items = items.filter(i => i.topic.toLowerCase() !== proposal.targetTopic?.toLowerCase());
      } else if (proposal.action === 'adjust_minutes') {
        items = items.map(i =>
          i.topic.toLowerCase() === proposal.targetTopic?.toLowerCase() && proposal.minutes
            ? { ...i, minutes: proposal.minutes }
            : i
        );
      } else if (proposal.action === 'add') {
        const entry = findInInventory(proposal.newTopic);
        if (entry) {
          items.push({
            notionId: entry.id,
            topic: entry.topic,
            minutes: proposal.minutes ?? 10,
            why: proposal.reason,
            isTechnique: false,
          });
        }
      } else if (proposal.action === 'swap') {
        const entry = findInInventory(proposal.newTopic);
        const targetIndex = items.findIndex(i => i.topic.toLowerCase() === proposal.targetTopic?.toLowerCase());
        if (entry && targetIndex !== -1) {
          items[targetIndex] = {
            notionId: entry.id,
            topic: entry.topic,
            minutes: proposal.minutes ?? items[targetIndex].minutes,
            why: proposal.reason,
            isTechnique: false,
          };
        }
      }

      const totalMinutes = items.reduce((sum, i) => sum + i.minutes, 0);
      return { ...prev, items, totalMinutes };
    });
  }

  if (mode === 'playing' && brief) {
    return (
      <SessionPlayer
        items={brief.items}
        log={brief.log}
        weakestTopic={brief.weakestTopic}
        youtube={brief.youtube}
        onComplete={actuals => {
          setActualMinutes(actuals);
          setMode('review');
        }}
        onExit={() => setMode('plan')}
      />
    );
  }

  if (mode === 'review' && brief) {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Log Today's Session</CardTitle>
          <CardDescription>Confirm minutes and rate how each item went</CardDescription>
        </CardHeader>
        <CardContent>
          <SessionFeedback
            log={brief.log}
            actualMinutes={actualMinutes}
            onLogged={() => {
              setBrief(null);
              setActualMinutes({});
              setShowGenerator(false);
              setMode('plan');
            }}
          />
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="flex flex-col gap-6 items-start lg:flex-row lg:pr-96 lg:pl-72">
      {/* Streak & recent items — pinned to the left edge on desktop, below the header, full remaining height */}
      <div className="flex w-full shrink-0 flex-col rounded-lg border border-border bg-card text-card-foreground order-2 lg:order-none lg:rounded-none lg:border-0 lg:fixed lg:top-16 lg:left-0 lg:z-10 lg:h-[calc(100vh-4rem)] lg:w-72 lg:border-r lg:border-border">
        <div className="flex flex-col gap-0.5 border-b border-border px-4 py-3">
          <span className="font-heading text-base font-semibold tracking-wider uppercase">
            Progress
          </span>
          <span className="text-sm text-muted-foreground">Your practice streak at a glance</span>
        </div>
        <div className="min-h-0 flex flex-col gap-4 p-4 lg:flex-1 lg:overflow-y-auto">
          <StreakPanel />
          <GoalsSummary />
        </div>
      </div>

      {/* Main area — Session / Inventory / Goals tabs */}
      <div className="w-full min-w-0 flex-1 order-1 lg:order-none">
        <Tabs defaultValue="session">
          <TabsList>
            <TabsTrigger value="session">Session</TabsTrigger>
            <TabsTrigger value="inventory">Inventory</TabsTrigger>
          </TabsList>

          <TabsContent value="session" className="mt-4 flex flex-col gap-4">
            <SessionGoals />
            {todayItems && todayItems.length > 0 && !showGenerator && !brief ? (
              <TodayRecap items={todayItems} onGenerateAnother={() => setShowGenerator(true)} />
            ) : (
              <Card>
                <CardHeader>
                  <div className="flex items-center justify-between">
                    <div>
                      <CardTitle className="text-base">Session Brief</CardTitle>
                      <CardDescription>Structured plan with timing and variations</CardDescription>
                    </div>
                    {brief && (
                      <Badge variant="outline">{brief.totalMinutes} min</Badge>
                    )}
                  </div>
                </CardHeader>
                <CardContent>
                  {!brief && !loading && (
                    <Button onClick={generateBrief}>Generate Today's Brief</Button>
                  )}
                  {loading && (
                    <p className="text-sm text-muted-foreground">Building your session brief…</p>
                  )}
                  {error && (
                    <p className="text-sm text-destructive">{error}</p>
                  )}
                  {brief && (
                    <div className="flex flex-col gap-4">
                      {brief.repeatWarning && (
                        <p className="rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-400">
                          This looks identical to your last session — same items. Consider regenerating or adjusting before you start.
                        </p>
                      )}
                      <SessionTimeline
                        items={brief.items}
                        weakestTopic={brief.weakestTopic}
                        youtube={brief.youtube}
                        onAdjustMinutes={adjustItemMinutes}
                        onRemove={removeItem}
                      />

                      <div className="flex gap-2">
                        <Button onClick={() => setMode('playing')}>Approve &amp; Start</Button>
                        <Button variant="outline" onClick={generateBrief}>
                          Regenerate
                        </Button>
                      </div>
                    </div>
                  )}
                </CardContent>
              </Card>
            )}
          </TabsContent>

          <TabsContent value="inventory" className="mt-4">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Inventory</CardTitle>
                <CardDescription>All practice items pulled from Notion — group any into a goal below</CardDescription>
              </CardHeader>
              <CardContent>
                <InventoryTable />
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>
      </div>

      {/* Coach Chat — desktop only, pinned to the right edge below the header, full remaining height */}
      <div className="hidden lg:fixed lg:top-16 lg:right-0 lg:z-10 lg:flex lg:h-[calc(100vh-4rem)] lg:w-96 lg:flex-col lg:border-l lg:border-border lg:bg-card lg:text-card-foreground">
        <div className="flex flex-col gap-0.5 border-b border-border px-4 py-3">
          <span className="font-heading text-base font-semibold tracking-wider uppercase">
            Practice Chat
          </span>
          <span className="text-sm text-muted-foreground">
            Build your inventory or get coaching mid-session
          </span>
        </div>
        <div className="min-h-0 flex-1 p-4">
          <ChatInterface
            log={brief?.log ?? []}
            plan={brief ? briefAsPlanText(brief) : ''}
            onApplyProposal={applyProposal}
          />
        </div>
      </div>

      {/* Coach Chat — mobile only, opened via FAB as a full-screen overlay */}
      <ChatOverlay
        log={brief?.log ?? []}
        plan={brief ? briefAsPlanText(brief) : ''}
        onApplyProposal={applyProposal}
        subtitle="Build your inventory or get coaching mid-session"
      />
    </div>
  );
}
