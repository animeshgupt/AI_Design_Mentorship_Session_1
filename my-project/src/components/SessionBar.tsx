import { Check, ChevronUp, Play, RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

/** Where the session is: being planned, failed to plan, ready to start, or already played today. */
export type SessionBarState =
  | { kind: 'planning' }
  | { kind: 'failed'; error: boolean }
  | { kind: 'done'; minutes: number; count: number }
  | {
      kind: 'ready';
      count: number;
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
        detail: s.resume ? `Item ${s.resume.at} of ${s.resume.of}` : `${itemCount(s.count)}${s.goal ? ` · ${s.goal}` : ''}`,
      };
  }
}

/**
 * The session on a phone: the top row of the bottom bar on Today, above the tabs. The summary opens the whole plan in
 * a sheet; the round button starts (or resumes) right away. Wider screens show the Session tile.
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
    <section aria-label="Session bar" className="px-4 pt-1">
      {/* A floating capsule with round buttons at its ends */}
      <div className="relative flex h-15 items-center gap-3 rounded-full border border-border bg-card p-2 shadow-[0_2px_16px_rgb(0_0_0/0.08)]">
        {/* The whole capsule opens the details; the round button on the right sits above this */}
        <button
          type="button"
          onClick={onExpand}
          aria-haspopup="dialog"
          aria-label={`Session: ${title}${detail ? `, ${detail}` : ''}${notice ? `. ${notice.text}` : ''}. Show details`}
          className="absolute inset-0 rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring"
        />
        <span className="pointer-events-none flex size-11 shrink-0 items-center justify-center rounded-full bg-secondary" aria-hidden>
          {state.kind === 'done' ? <Check className="size-5 text-success" /> : <ChevronUp className="size-5" />}
        </span>
        <span className="pointer-events-none flex min-w-0 flex-1 flex-col">
          <span
            className={cn('truncate text-base leading-snug font-semibold tabular-nums', state.kind === 'planning' && 'animate-pulse')}
            role={state.kind === 'planning' ? 'status' : undefined}
          >
            {title}
          </span>
          {notice ? (
            <small className={cn('truncate font-medium', notice.error ? 'text-destructive' : 'text-primary')}>{notice.text}</small>
          ) : (
            detail && <small className="truncate">{detail}</small>
          )}
        </span>
        {state.kind === 'ready' && (
          <Button size="icon-lg" onClick={onStart} aria-label={state.resume ? 'Resume session' : 'Start session'} className="relative rounded-full">
            <Play className="size-5 translate-x-px fill-current" aria-hidden />
          </Button>
        )}
        {state.kind === 'failed' && (
          <Button size="icon-lg" onClick={onBuild} aria-label={state.error ? 'Try again' : 'Build plan'} className="relative rounded-full">
            <RotateCcw className="size-5" aria-hidden />
          </Button>
        )}
      </div>
    </section>
  );
}
