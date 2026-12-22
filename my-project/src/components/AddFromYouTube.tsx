'use client';

import { useState } from 'react';
import { Link } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import type { TuneGuess } from '@/app/api/tunes/youtube/route';

const inputClass =
  'w-full rounded-control border border-input bg-background px-2.5 py-1.5 text-sm text-foreground placeholder:text-muted-foreground outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30';

type Video = { id: string; title: string; channel: string };
type Lookup = { video: Video; match?: { id: string; title: string; already: boolean }; guess?: TuneGuess; live?: boolean; studio?: Video | null };

const FIELDS: { key: Exclude<keyof TuneGuess, 'live'>; label: string; placeholder: string }[] = [
  { key: 'title', label: 'Tune', placeholder: 'e.g. Body and Soul' },
  { key: 'artist', label: 'Artist on this video', placeholder: 'e.g. Coleman Hawkins' },
  { key: 'composer', label: 'Composer', placeholder: 'e.g. Johnny Green' },
  { key: 'concertKey', label: 'Concert key', placeholder: 'e.g. Db major' },
  { key: 'feel', label: 'Feel', placeholder: 'e.g. SWING, BALLAD, LATIN' },
  { key: 'timeSignature', label: 'Time signature', placeholder: 'e.g. 4/4' },
];

// "Add from YouTube": paste a link → if the video is a tune already in the catalog, add it
// as another recording; otherwise the coach guesses the tune's details from the video title,
// you check and edit them, and it's saved as a new tune (no chord changes yet).
export default function AddFromYouTube({ onAdded }: { onAdded: (tuneId: string) => void }) {
  const [open, setOpen] = useState(false);
  const [url, setUrl] = useState('');
  const [lookup, setLookup] = useState<Lookup | null>(null);
  const [fields, setFields] = useState<TuneGuess | null>(null);
  const [busy, setBusy] = useState<'' | 'lookup' | 'save'>('');
  const [error, setError] = useState('');

  function reset() {
    setUrl('');
    setLookup(null);
    setFields(null);
    setError('');
    setBusy('');
  }

  async function call(body: object) {
    const res = await fetch('/api/tunes/youtube', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.error || `Request failed (${res.status})`);
    return json;
  }

  function switchToStudio(v: Video) {
    const link = `https://www.youtube.com/watch?v=${v.id}`;
    setUrl(link);
    find(false, link);
  }

  async function find(asNew = false, link = url) {
    setBusy('lookup');
    setError('');
    try {
      const result: Lookup = await call({ action: 'lookup', url: link, asNew });
      setLookup(result);
      setFields(result.guess ?? null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Lookup failed');
    } finally {
      setBusy('');
    }
  }

  async function save() {
    if (!lookup) return;
    setBusy('save');
    setError('');
    try {
      const { video, match, guess } = lookup;
      const base = { action: 'save', videoId: video.id, videoTitle: video.title, channel: video.channel };
      const body = match
        ? { ...base, tuneId: match.id }
        : {
            ...base,
            tune: fields,
            // Fields still as the coach guessed them (not edited) stay marked as guesses
            guessed: FIELDS.map(f => f.key).filter(k => k !== 'title' && k !== 'artist' && guess && fields && guess[k] && guess[k] === fields[k]),
          };
      const { tuneId } = await call(body);
      onAdded(tuneId);
      setOpen(false);
      reset();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save');
      setBusy('');
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={next => {
        setOpen(next);
        if (!next) reset();
      }}
    >
      <DialogTrigger render={<Button size="sm" variant="outline" />}>
        <Link aria-hidden />
        Add from YouTube
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Add from YouTube</DialogTitle>
          <DialogDescription>Paste a link to a performance. It&apos;s added as a recording, or as a new tune.</DialogDescription>
        </DialogHeader>

        <form
          className="flex gap-2"
          onSubmit={e => {
            e.preventDefault();
            if (url.trim()) find();
          }}
        >
          <input
            type="url"
            value={url}
            onChange={e => {
              setUrl(e.target.value);
              setLookup(null);
            }}
            placeholder="https://www.youtube.com/watch?v=…"
            aria-label="YouTube link"
            autoFocus
            className={inputClass}
          />
          <Button type="submit" size="sm" disabled={!url.trim() || busy !== ''}>
            {busy === 'lookup' ? 'Looking…' : 'Look up'}
          </Button>
        </form>

        {lookup && (
          <div className="flex flex-col gap-3">
            <p className="text-sm">
              <span className="text-foreground">{lookup.video.title}</span>
              <span className="text-muted-foreground"> · {lookup.video.channel}</span>
            </p>

            {(lookup.studio || lookup.live) && (
              // Learn from the studio recording: its key and form are the ones the coach knows
              <div className="flex flex-col gap-2 rounded-inset border border-border bg-muted p-3 text-sm">
                <p>
                  {lookup.live ? 'This looks like a live take, a cover or a lesson, so its key and form may differ from the record. ' : ''}
                  {lookup.studio ? (
                    <>
                      Studio recording found: <strong>{lookup.studio.title}</strong>
                      <span className="text-muted-foreground"> · {lookup.studio.channel}</span>
                    </>
                  ) : (
                    'No studio recording found on YouTube. Paste one if you have it.'
                  )}
                </p>
                {lookup.studio && (
                  <div>
                    <Button size="xs" variant="outline" onClick={() => switchToStudio(lookup.studio!)} disabled={busy !== ''}>
                      Use the studio recording
                    </Button>
                  </div>
                )}
              </div>
            )}

            {lookup.match ? (
              <div className="flex flex-col gap-2 rounded-inset border border-border p-3">
                <p className="text-sm">
                  {lookup.match.already ? (
                    <>
                      This video is already a recording of <strong>{lookup.match.title}</strong>.
                    </>
                  ) : (
                    <>
                      Looks like <strong>{lookup.match.title}</strong>, already in your tunes. Add this video as another
                      recording of it?
                    </>
                  )}
                </p>
                <div>
                  <Button size="xs" variant="ghost" onClick={() => find(true)} disabled={busy !== ''}>
                    No, it&apos;s a different tune
                  </Button>
                </div>
              </div>
            ) : (
              fields && (
                <fieldset className="flex flex-col gap-2">
                  <legend className="pb-1 text-sm text-muted-foreground">
                    The coach&apos;s guesses from the video title. Check and correct them.
                  </legend>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {FIELDS.map(f => (
                      <label key={f.key} className="flex flex-col gap-1">
                        <small className="text-muted-foreground">{f.label}</small>
                        <input
                          value={fields[f.key]}
                          onChange={e => setFields({ ...fields, [f.key]: e.target.value })}
                          placeholder={f.placeholder}
                          className={inputClass}
                        />
                      </label>
                    ))}
                  </div>
                </fieldset>
              )
            )}
          </div>
        )}

        {error && <p className="text-sm text-destructive">{error}</p>}

        {lookup && !lookup.match?.already && (
          <DialogFooter>
            <Button
              onClick={save}
              disabled={busy !== '' || (!lookup.match && !fields?.title.trim())}
            >
              {busy === 'save' ? 'Saving…' : lookup.match ? 'Add recording' : 'Add tune'}
            </Button>
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  );
}
