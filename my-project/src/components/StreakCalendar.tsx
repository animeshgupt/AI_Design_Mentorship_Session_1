'use client';

import { localDateKey } from '@/lib/dates';

const toDateKey = localDateKey;

function computeStreak(practicedSet: Set<string>): number {
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  // If today hasn't been practiced yet, the streak still counts up through yesterday.
  let cursor = new Date(today);
  if (!practicedSet.has(toDateKey(cursor))) {
    cursor.setDate(cursor.getDate() - 1);
  }

  let streak = 0;
  while (practicedSet.has(toDateKey(cursor))) {
    streak++;
    cursor.setDate(cursor.getDate() - 1);
  }
  return streak;
}

export default function StreakCalendar({
  practicedDates,
  configured,
}: {
  practicedDates: string[];
  configured: boolean;
}) {
  if (!configured) {
    return (
      <div className="rounded-inset border border-dashed border-border p-3 text-xs text-muted-foreground">
        Streak tracking needs a one-time Supabase setup — ask your coach to run the{' '}
        <code className="text-foreground">session_log</code> table migration.
      </div>
    );
  }

  const practicedSet = new Set(practicedDates);
  const streak = computeStreak(practicedSet);

  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth();
  const firstOfMonth = new Date(year, month, 1);
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const startWeekday = firstOfMonth.getDay(); // 0 = Sunday
  const todayKey = toDateKey(now);

  const cells: (number | null)[] = [
    ...Array(startWeekday).fill(null),
    ...Array.from({ length: daysInMonth }, (_, i) => i + 1),
  ];

  const monthLabel = now.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-baseline justify-between">
        <span className="text-sm font-medium text-foreground">{monthLabel}</span>
        {streak > 0 && (
          <span className="text-xs font-medium text-primary">
            🔥 {streak} day{streak === 1 ? '' : 's'}
          </span>
        )}
      </div>

      <div className="grid grid-cols-7 gap-1.5 text-center lg:gap-1">
        {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((d, i) => (
          <span key={i} className="text-xs text-muted-foreground lg:text-[0.65rem]">
            {d}
          </span>
        ))}
        {cells.map((day, i) => {
          if (day === null) return <span key={i} />;
          const dateKey = toDateKey(new Date(year, month, day));
          const practiced = practicedSet.has(dateKey);
          const isToday = dateKey === todayKey;
          const isFuture = dateKey > todayKey;
          return (
            <span
              key={i}
              className={`flex aspect-square items-center justify-center rounded-control text-sm lg:text-[0.7rem] ${
                practiced
                  ? 'bg-primary text-primary-foreground font-medium'
                  : isFuture
                    ? 'text-muted-foreground/40'
                    : 'text-muted-foreground'
              } ${isToday ? 'ring-2 ring-primary ring-offset-1 ring-offset-background' : ''}`}
            >
              {day}
            </span>
          );
        })}
      </div>
    </div>
  );
}
