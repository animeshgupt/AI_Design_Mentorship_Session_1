import { Check, ChevronUp, Play, RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { groupByPart, partColor, type SessionPart } from '@/lib/sessionParts';
import { cn } from '@/lib/utils';

type BarItem = { notionId: string; topic: string; minutes: number; isTechnique: boolean; part?: SessionPart };

/** Where the session is: being planned, failed to plan, ready to start, or already played today. */
export type SessionBarState =
  | { kind: 'planning' }
  | { kind: 'failed'; error: boolean }
  | { kind: 'done'; minutes: number; count: number }
  | {
      kind: 'ready';
      items: BarItem[];
      minutes: number;
      goal?: string;
      resume: { at: number; of: number } | null;
      notice?: { text: string; error?: boolean }; // something in the details needs an answer
    };

const itemCount = (n: number) => `${n} item${n === 1 ? '' : 's'}`;

function summary(s: SessionBarState): { title: string; detail?: string } {
  switch (s.kind) {
    case 'planning':
      return { title: 'Planning…' };
    case 'failed':
      return { title: s.error ? "Couldn't build today's plan" : 'Ready when you are' };
    case 'done':
      return { title: 'Nice work today', detail: `${s.minutes} min · ${itemCount(s.count)}` };
    case 'ready':
      return {
        title: `${s.minutes} min`,
        detail: s.resume ? `Item ${s.resume.at} of ${s.resume.of}` : `${itemCount(s.items.length)}${s.goal ? ` · ${s.goal}` : ''}`,
      };
  }
}

/**
 * The session on a phone: a bar pinned to the bottom of Today. The summary opens the whole plan in
 * a sheet; the button beside it starts (or resumes) right away. Wider screens show the Session tile.
 */
export default function SessionBar({
  state,
  onExpand,
  onStart,
  onBuild,
}: {
  state: SessionBarState;
  onExpand: () => void;
  onStart: () => void;
  onBuild: () => void;
}) {
  const { title, detail } = summary(state);
  const notice = state.kind === 'ready' ? state.notice : undefined;
  return (
    <section
      aria-label="Session bar"
      className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-material pb-[env(safe-area-inset-bottom)] shadow-[0_-4px_20px_rgb(0_0_0/0.08)] backdrop-blur-xl backdrop-saturate-150 sm:hidden"
    >
      {/* The time split by part, as the bar's top edge */}
      {state.kind === 'ready' && (
        <div className="flex h-1 gap-0.5" aria-hidden>
          {groupByPart(state.items).flatMap(g =>
            g.items.map(({ item }) => (
              <span key={item.notionId} className="h-full" style={{ flexGrow: item.minutes, background: partColor(g.part) }} />
            ))
          )}
        </div>
      )}
      <div className="flex items-center gap-2 py-2 pr-4 pl-2">
        <button
          type="button"
          onClick={onExpand}
          aria-haspopup="dialog"
          aria-label={`Session: ${title}${detail ? `, ${detail}` : ''}${notice ? `. ${notice.text}` : ''}. Show details`}
          className="flex min-h-13 min-w-0 flex-1 items-center gap-2 rounded-control px-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {state.kind === 'done' ? (
            <Check className="size-5 shrink-0 text-success" aria-hidden />
          ) : (
            <ChevronUp className="size-5 shrink-0 text-muted-foreground" aria-hidden />
          )}
          <span className="flex min-w-0 flex-col">
            <span className={cn('text-base leading-snug font-semibold tabular-nums', state.kind === 'planning' && 'animate-pulse')} role={state.kind === 'planning' ? 'status' : undefined}>
              {title}
            </span>
            {notice ? (
              <small className={cn('truncate font-medium', notice.error ? 'text-destructive' : 'text-primary')}>{notice.text}</small>
            ) : (
              detail && <small className="truncate">{detail}</small>
            )}
          </span>
        </button>
        {state.kind === 'ready' && (
          <Button size="lg" onClick={onStart} aria-label={state.resume ? 'Resume session' : 'Start session'} className="h-12 px-6 font-semibold">
            <Play className="size-4 fill-current" aria-hidden />
            {state.resume ? 'Resume' : 'Start'}
          </Button>
        )}
        {state.kind === 'failed' && (
          <Button size="lg" onClick={onBuild} className="h-12 px-5 font-semibold">
            {state.error && <RotateCcw className="size-4" aria-hidden />}
            {state.error ? 'Try again' : 'Build plan'}
          </Button>
        )}
      </div>
    </section>
  );
}
