import { Minus, Plus, X } from 'lucide-react';
import { Button } from '@/components/ui/button';

type TimelineBriefItem = {
  notionId: string;
  topic: string;
  minutes: number;
  why: string;
  isTechnique: boolean;
  variation?: string;
};

function formatClock(totalMinutes: number): string {
  const h = Math.floor(totalMinutes / 60);
  const m = Math.round(totalMinutes % 60);
  return `${h}:${String(m).padStart(2, '0')}`;
}

export default function SessionTimeline({
  items,
  weakestTopic,
  youtube,
  onAdjustMinutes,
  onRemove,
}: {
  items: TimelineBriefItem[];
  weakestTopic: string;
  youtube: { url: string; title: string } | null;
  onAdjustMinutes?: (notionId: string, delta: number) => void;
  onRemove?: (notionId: string) => void;
}) {
  const editable = !!(onAdjustMinutes && onRemove);

  let cursor = 0;
  const timed = items.map(item => {
    const start = cursor;
    cursor += item.minutes;
    return { ...item, start, end: cursor };
  });

  return (
    <ol className="flex flex-col">
      {timed.map((item, i) => {
        const isLast = i === timed.length - 1;
        const isWeakest = item.topic === weakestTopic;
        return (
          <li key={item.notionId} className="flex gap-3">
            <div className="flex flex-col items-center">
              <span className="mt-1 size-2.5 shrink-0 rounded-full bg-primary" />
              {!isLast && <span className="w-px flex-1 bg-border" />}
            </div>
            <div className="flex flex-1 flex-col gap-1 pb-5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-baseline gap-2">
                  <span className="text-xs font-medium tabular-nums text-muted-foreground">
                    {formatClock(item.start)}–{formatClock(item.end)}
                  </span>
                  {!editable && <span className="text-xs text-muted-foreground">{item.minutes} min</span>}
                </div>

                {editable && (
                  <div className="flex items-center gap-2">
                    <div className="flex items-center overflow-hidden rounded-md border border-input">
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label="Decrease minutes"
                        disabled={item.minutes <= 1}
                        onClick={() => onAdjustMinutes!(item.notionId, -1)}
                        className="rounded-none"
                      >
                        <Minus />
                      </Button>
                      <span className="w-14 text-center text-xs font-medium tabular-nums text-foreground">
                        {item.minutes} min
                      </span>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label="Increase minutes"
                        onClick={() => onAdjustMinutes!(item.notionId, 1)}
                        className="rounded-none"
                      >
                        <Plus />
                      </Button>
                    </div>
                    <Button
                      variant="outline"
                      size="icon-sm"
                      aria-label={`Remove ${item.topic}`}
                      disabled={items.length <= 1}
                      onClick={() => onRemove!(item.notionId)}
                      className="rounded-md border-destructive/30 text-destructive hover:bg-destructive/10 hover:text-destructive"
                    >
                      <X />
                    </Button>
                  </div>
                )}
              </div>
              <span className="text-sm font-medium text-foreground">{item.topic}</span>
              <p className="text-xs text-muted-foreground">{item.why}</p>
              {item.isTechnique && item.variation && (
                <p className="text-xs text-primary">↳ {item.variation}</p>
              )}
              {isWeakest && youtube && (
                <a
                  href={youtube.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-xs text-primary hover:underline"
                >
                  ▶ {youtube.title}
                </a>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
