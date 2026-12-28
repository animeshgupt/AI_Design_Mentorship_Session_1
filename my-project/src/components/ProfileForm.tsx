'use client';

// Your name, saxophone and lesson: asked once at first sign-in (Welcome), changed later from the
// account menu. Saving reloads the page, so every note is written again for the right horn.

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { clearTodaysPlan } from '@/lib/personStorage';
import { HORNS, WEEKDAYS, type Instrument } from '@/lib/player';
import type { Person } from '@/lib/people';
import { loadSession } from '@/lib/sessionProgress';
import { cn } from '@/lib/utils';

export const inputClass =
  'h-9 w-full rounded-control border border-input bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:h-11 pointer-coarse:text-base';
const MONDAY_FIRST = [1, 2, 3, 4, 5, 6, 0];

/** `start`: the first sign-in. Later the form is part of the account menu, and Save appears once something changed. */
export function ProfileForm({ person, start = false }: { person: Person; start?: boolean }) {
  const [name, setName] = useState(person.name);
  const [instrument, setInstrument] = useState<Instrument | null>(person.instrument);
  const [day, setDay] = useState(person.lessonDay === null ? '' : String(person.lessonDay));
  const [time, setTime] = useState(person.lessonTime ?? '17:00');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const newHorn = !start && instrument !== person.instrument;
  const changed =
    newHorn ||
    name !== person.name ||
    day !== (person.lessonDay === null ? '' : String(person.lessonDay)) ||
    (day !== '' && time !== person.lessonTime);

  async function save() {
    setBusy(true);
    setError('');
    try {
      const res = await fetch('/api/profile', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          name,
          instrument,
          lessonDay: day === '' ? null : Number(day),
          lessonTime: day === '' ? null : time,
          timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => null))?.error ?? "Couldn't save. Try again.");
      // Today's plan names keys for the old horn
      if (newHorn) clearTodaysPlan();
      window.location.reload();
    } catch (err) {
      setError(err instanceof TypeError ? "Couldn't save. Check your connection." : (err as Error).message);
      setBusy(false);
    }
  }

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={e => {
        e.preventDefault();
        if (instrument) void save();
        else setError('Choose your saxophone.');
      }}
    >
      <label className="flex flex-col gap-1.5 text-sm font-medium">
        Name
        <input className={inputClass} value={name} onChange={e => setName(e.target.value)} required maxLength={40} autoComplete="given-name" />
      </label>

      <fieldset className="flex flex-col gap-1.5">
        <legend className="mb-1.5 text-sm font-medium">Saxophone</legend>
        <div className="grid grid-cols-2 gap-2">
          {(Object.keys(HORNS) as Instrument[]).map(id => (
            <label
              key={id}
              className={cn(
                'flex h-10 cursor-pointer items-center justify-center rounded-control border border-input bg-card text-sm font-medium has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring pointer-coarse:h-11',
                instrument === id && 'border-primary bg-primary/10 text-primary'
              )}
            >
              <input type="radio" name="instrument" className="sr-only" checked={instrument === id} onChange={() => setInstrument(id)} />
              {id === 'alto' ? 'Alto' : 'Tenor'}
            </label>
          ))}
        </div>
      </fieldset>

      <div className="grid grid-cols-2 gap-2">
        <label className="flex flex-col gap-1.5 text-sm font-medium">
          Lesson day
          <select className={inputClass} value={day} onChange={e => setDay(e.target.value)}>
            <option value="">No lessons</option>
            {MONDAY_FIRST.map(d => (
              <option key={d} value={d}>
                {WEEKDAYS[d]}
              </option>
            ))}
          </select>
        </label>
        {day !== '' && (
          <label className="flex flex-col gap-1.5 text-sm font-medium">
            Time
            <input type="time" className={cn(inputClass, '[&::-webkit-calendar-picker-indicator]:hidden')} value={time} onChange={e => setTime(e.target.value)} required />
          </label>
        )}
      </div>

      {error && (
        <p className="text-sm text-destructive" role="alert">
          {error}
        </p>
      )}
      {newHorn && (
        <p className="text-sm text-muted-foreground">
          Saving makes a new plan for today{loadSession() ? ' and discards the session you started' : ''}. Pictures of sheet music you attached aren&apos;t transposed.
        </p>
      )}
      {(start || changed) && (
        <Button type="submit" size="lg" disabled={busy} className="w-full">
          {busy ? 'Saving…' : start ? 'Start' : 'Save'}
        </Button>
      )}
    </form>
  );
}

/** First sign-in, before the app opens. */
export function Welcome({ person }: { person: Person }) {
  return (
    <div className="flex min-h-screen items-center justify-center p-4">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <CardTitle>
            <h1>Welcome to Blue Bridge</h1>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <ProfileForm person={person} start />
        </CardContent>
      </Card>
    </div>
  );
}
