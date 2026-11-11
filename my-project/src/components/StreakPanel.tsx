'use client';

import { useEffect, useState } from 'react';
import StreakCalendar from '@/components/StreakCalendar';
import RecentItems from '@/components/RecentItems';

type SessionLogData = {
  configured: boolean;
  practicedDates: string[];
  recent: { topic: string; minutesPracticed: number; selfRating: number; practicedAt: string }[];
};

export default function StreakPanel() {
  const [data, setData] = useState<SessionLogData | null>(null);

  useEffect(() => {
    fetch('/api/session-log')
      .then(res => res.json())
      .then(json => {
        if (json.error) {
          setData({ configured: false, practicedDates: [], recent: [] });
        } else {
          setData(json);
        }
      })
      .catch(() => setData({ configured: false, practicedDates: [], recent: [] }));
  }, []);

  return (
    <div className="flex flex-col gap-4">
      <div className="rounded-inset border border-border p-3">
        <p className="mb-2 text-xs font-medium tracking-widest text-muted-foreground uppercase">Streak</p>
        <StreakCalendar
          practicedDates={data?.practicedDates ?? []}
          configured={data?.configured ?? true}
        />
      </div>

      {data?.configured !== false && (
        <div className="rounded-inset border border-border p-3">
          <p className="mb-2 text-xs font-medium tracking-widest text-muted-foreground uppercase">
            Recently Practiced
          </p>
          <RecentItems items={data?.recent ?? []} configured={data?.configured ?? true} />
        </div>
      )}
    </div>
  );
}
