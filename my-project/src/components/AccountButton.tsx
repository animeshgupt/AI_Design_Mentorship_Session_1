'use client';

import { UserRound } from 'lucide-react';
import { useTheme } from 'next-themes';
import { ProfileForm, inputClass } from '@/components/ProfileForm';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Switch } from '@/components/ui/switch';
import { usePracticeDays } from '@/components/usePracticeDays';
import type { Person } from '@/lib/people';
import { cn } from '@/lib/utils';

/** The account menu: your profile (saved with Save), settings that change at once, and Log out. */
export function AccountButton({ person }: { person: Person }) {
  return (
    <Popover>
      <PopoverTrigger render={<Button variant="ghost" size="icon-sm" aria-label="Account" />}>
        <UserRound />
      </PopoverTrigger>
      <PopoverContent align="end" aria-label="Account" className="flex w-80 max-w-[calc(100vw-2rem)] flex-col gap-4">
        <ProfileForm person={person} />
        <Settings />
        <form action="/auth/signout" method="post" className="border-t border-border pt-4">
          <Button type="submit" variant="outline" size="lg" className="w-full pointer-coarse:h-11">
            Log out
          </Button>
        </form>
      </PopoverContent>
    </Popover>
  );
}

// Only drawn once the menu is open, so the theme is always known
function Settings() {
  const { resolvedTheme, setTheme } = useTheme();
  const [days, setDays] = usePracticeDays();
  const row = 'flex min-h-9 items-center justify-between gap-3 text-sm font-medium pointer-coarse:min-h-11';
  return (
    <div className="flex flex-col gap-1 border-t border-border pt-3">
      <label className={row}>
        Practice days a week
        <select className={cn(inputClass, 'w-16')} value={days} onChange={e => setDays(Number(e.target.value))}>
          {[1, 2, 3, 4, 5, 6, 7].map(n => (
            <option key={n}>{n}</option>
          ))}
        </select>
      </label>
      <label className={row}>
        Dark mode
        <Switch checked={resolvedTheme === 'dark'} onCheckedChange={on => setTheme(on ? 'dark' : 'light')} />
      </label>
    </div>
  );
}
