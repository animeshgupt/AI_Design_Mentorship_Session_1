'use client';

// Practice items that prepare a tune: the coach's suggestions grouped by section, as checkboxes
// (used in the goal sheet), and, for a tune with no chords yet, ChordEntry to draft or type them.

import { useCallback, useEffect, useState } from 'react';
import { Check } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { getPattern } from '@/lib/library';
import type { PrepSuggestion } from '@/lib/tunePrep';
import { badBars, chordText, parseChordText, type ChordSheet } from '@/lib/chordEntry';
import { cn } from '@/lib/utils';

const inputClass =
  'rounded-control border border-input bg-background px-2.5 py-1.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/30';

export type PrepResponse = { suggestions: PrepSuggestion[]; existing: string[]; melody: string; error?: string };

/**
 * The coach's suggested practice items for a tune, as checkboxes: the melody first (it comes
 * with the tune itself), then 3–5 items in plain words. Controlled: the goal sheet owns what's
 * ticked. Items already in the Practice Log show ticked and fixed. A tune with no chords yet
 * gets ChordEntry instead.
 */
export function PrepPicker({
  tuneId,
  title,
  picked,
  onToggle,
  disabled,
  onLoaded,
}: {
  tuneId: string;
  title: string;
  picked: Set<string>;
  onToggle: (id: string) => void;
  disabled?: boolean;
  onLoaded?: (data: PrepResponse) => void;
}) {
  const [data, setData] = useState<PrepResponse | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(() => {
    return fetch(`/api/tunes/prep?tuneId=${encodeURIComponent(tuneId)}`)
      .then(r => r.json())
      .then((j: PrepResponse) => {
        if (j.error) throw new Error(j.error);
        setData(j);
        onLoaded?.(j);
      })
      .catch(e => setError(e.message || "Couldn't load the suggestions"));
    // onLoaded is a setup callback; reloading only when the tune changes is intended
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tuneId]);

  useEffect(() => {
    load();
  }, [load]);

  if (error && !data) return <p className="text-sm text-destructive" role="alert">{error}</p>;
  if (!data) return <div className="h-24 animate-pulse rounded-inset bg-muted/60" aria-busy="true" />;
  if (!data.suggestions.length) {
    return (
      <div className="flex flex-col gap-3">
        <p className="text-sm text-muted-foreground">
          {title} has no chord changes yet, so there&apos;s nothing to work out practice items from. Add them first:
        </p>
        <ChordEntry tuneId={tuneId} onSaved={load} />
      </div>
    );
  }

  const existing = new Set(data.existing);
  const row = 'flex items-start gap-3 rounded-inset border border-border px-3 py-2';
  return (
    <ul className="flex flex-col gap-1.5">
      {/* The melody: part of the tune itself, so always included */}
      <li className={cn(row, 'opacity-80')}>
        <input type="checkbox" className="mt-1" checked disabled aria-label="Melody, always included" />
        <span className="flex min-w-0 flex-col gap-0.5">
          <span className="text-sm font-medium">{data.melody}</span>
          <small className="text-muted-foreground">Comes with the goal: learn it before anything else.</small>
        </span>
      </li>
      {data.suggestions.map(s => {
        const inLog = existing.has(s.id);
        const pattern = getPattern(s.pattern)?.name;
        return (
          <li key={s.id}>
            <label className={cn(row, 'cursor-pointer has-[:disabled]:cursor-default has-[:disabled]:opacity-70')}>
              <input
                type="checkbox"
                className="mt-1"
                checked={inLog || picked.has(s.id)}
                disabled={inLog || disabled}
                onChange={() => onToggle(s.id)}
              />
              <span className="flex min-w-0 flex-1 flex-col gap-1">
                <span className="flex flex-wrap items-baseline gap-x-2 text-sm font-medium">
                  {s.title}
                  {s.chords && <small className="font-normal text-muted-foreground">{s.chords}</small>}
                </span>
                <small className="text-muted-foreground">
                  {s.why} <span className="text-foreground/80">{s.where[0].toUpperCase() + s.where.slice(1)}.</span>
                </small>
                <span className="flex flex-wrap gap-1">
                  {pattern && <Badge variant="outline">Start: {pattern}</Badge>}
                  {inLog && (
                    <Badge variant="secondary">
                      <Check aria-hidden />
                      In your practice items
                    </Badge>
                  )}
                </span>
              </span>
            </label>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * Chords for a tune that has none: the coach drafts them, or you type them in. Either way you
 * review every bar in a grid before anything is saved.
 */
export function ChordEntry({ tuneId, onSaved }: { tuneId: string; onSaved: () => void }) {
  const [mode, setMode] = useState<'choose' | 'text' | 'grid'>('choose');
  const [text, setText] = useState('');
  const [sheet, setSheet] = useState<ChordSheet>({ bars: [], labels: [] });
  const [source, setSource] = useState<'coach' | 'me'>('me');
  const [busy, setBusy] = useState<'' | 'draft' | 'save'>('');
  const [error, setError] = useState('');
  const bad = new Set(mode === 'grid' ? badBars(sheet) : []);

  async function post(body: object) {
    const res = await fetch('/api/tunes/chords', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tuneId, ...body }),
    });
    const j = await res.json();
    if (!res.ok) throw new Error(j.error || 'Something went wrong');
    return j;
  }

  async function draft() {
    setBusy('draft');
    setError('');
    try {
      const j = await post({ action: 'draft' });
      setSheet(j.sheet);
      setSource('coach');
      setMode('grid');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy('');
    }
  }

  async function save() {
    setBusy('save');
    setError('');
    try {
      await post({ action: 'save', sheet, source });
      onSaved();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy('');
    }
  }

  return (
    <div className="flex flex-col gap-3">
      {mode === 'choose' && (
        <div className="flex flex-wrap gap-2">
          <Button size="sm" onClick={draft} disabled={!!busy}>
            {busy === 'draft' ? 'Drafting…' : 'Coach drafts the chords'}
          </Button>
          <Button size="sm" variant="outline" onClick={() => setMode('text')} disabled={!!busy}>
            Enter chords
          </Button>
        </div>
      )}

      {mode === 'text' && (
        <div className="flex flex-col gap-2">
          <label htmlFor={`chords-${tuneId}`} className="text-sm">
            Concert pitch (as on a C lead sheet). One bar between each <code>|</code>, a section label in brackets
            where a section starts, two chords in a bar separated by a space.
          </label>
          <textarea
            id={`chords-${tuneId}`}
            rows={5}
            value={text}
            onChange={e => setText(e.target.value)}
            placeholder={'[A] Cm7 | Cm7 | Fm7 Bb7 | Ebmaj7 |\n[B] Am7b5 | D7b9 | Gm7 | Gm7 |'}
            className={cn(inputClass, 'font-mono')}
          />
          <div className="flex gap-2">
            <Button
              size="sm"
              disabled={!text.trim()}
              onClick={() => {
                setSheet(parseChordText(text));
                setSource('me');
                setMode('grid');
              }}
            >
              Review bars
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setMode('choose')}>
              Back
            </Button>
          </div>
        </div>
      )}

      {mode === 'grid' && (
        <div className="flex flex-col gap-3">
          <p className="text-sm text-muted-foreground">
            {source === 'coach'
              ? 'Drafted by the coach, in concert pitch: check every bar against a lead sheet before saving.'
              : 'Check every bar, in concert pitch.'}{' '}
            {sheet.bars.length} bars. Bars outlined in red can&apos;t be read.
          </p>
          <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
            {sheet.bars.map((bar, i) => {
              const label = sheet.labels.find(l => l.bar === i + 1)?.label;
              return (
                <label key={i} className="flex flex-col gap-0.5">
                  <small className="text-muted-foreground">
                    {label ? <span className="font-medium text-foreground">{label} · </span> : ''}
                    {i + 1}
                  </small>
                  <input
                    value={bar}
                    onChange={e => setSheet(s => ({ ...s, bars: s.bars.map((b, j) => (j === i ? e.target.value : b)) }))}
                    aria-invalid={bad.has(i + 1)}
                    className={cn(inputClass, 'font-mono', bad.has(i + 1) && 'border-destructive')}
                  />
                </label>
              );
            })}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" onClick={save} disabled={!!busy || bad.size > 0 || !sheet.bars.length}>
              {busy === 'save' ? 'Saving…' : 'Save chords'}
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setText(chordText(sheet));
                setMode('text');
              }}
            >
              Edit as text
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setMode('choose')}>
              Start over
            </Button>
          </div>
        </div>
      )}
      {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
    </div>
  );
}
