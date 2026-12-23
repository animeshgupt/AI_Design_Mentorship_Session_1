'use client';

import { shownTitle } from '@/lib/notation';

type RecentItem = {
  topic: string;
  minutesPracticed: number;
  selfRating: number;
  practicedAt: string;
};

function relativeDay(dateKey: string): string {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const date = new Date(dateKey + 'T00:00:00');
  const diffDays = Math.round((today.getTime() - date.getTime()) / 86_400_000);

  if (diffDays === 0) return 'Today';
  if (diffDays === 1) return 'Yesterday';
  if (diffDays < 7) return `${diffDays} days ago`;
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export default function RecentItems({
  items,
  configured,
}: {
  items: RecentItem[];
  configured: boolean;
}) {
  if (!configured) return null;

  if (!items.length) {
    return <p className="text-xs text-muted-foreground">No sessions logged yet.</p>;
  }

  return (
    <ol className="flex flex-col gap-2">
      {items.map((item, i) => (
        <li key={i} className="flex flex-col gap-0.5 border-b border-border pb-2 last:border-0 last:pb-0">
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm text-foreground truncate">{shownTitle(item.topic)}</span>
            <span className="shrink-0 text-xs text-muted-foreground">{item.minutesPracticed} min</span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-muted-foreground">{relativeDay(item.practicedAt)}</span>
            <span className="text-xs text-muted-foreground">{'★'.repeat(item.selfRating)}{'☆'.repeat(5 - item.selfRating)}</span>
          </div>
        </li>
      ))}
    </ol>
  );
}
