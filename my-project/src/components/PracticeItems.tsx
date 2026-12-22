'use client';

// The Practice items page (under Library): every item in the Practice Log, with only three
// actions — add, edit and delete. Goals live on their own page (Goals.tsx); nothing here
// sets or shows them. Delete archives the item (archived_at in practice_items), so it can be
// brought back.

import { useState } from 'react';
import { Disc3, ListChecks, Pencil, Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { ItemsTable } from '@/components/InventoryTable';
import { usePracticeData } from '@/components/PracticeData';
import { getConcept, library } from '@/lib/library';
import type { PracticeLogEntry } from '@/lib/notion';

const inputClass =
  'rounded-control border border-input bg-background px-2.5 py-1.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30';

// Teacher's work isn't added here: it goes through the Coach chat, which breaks it down by key
// and asks before saving. An older item already marked Teacher keeps that source when edited.
const SOURCES = ['Me', 'Coach'];

type Form = { topic: string; conceptId: string; pattern: string; source: string; tempo: string; notes: string };

const empty: Form = { topic: '', conceptId: '', pattern: '', source: 'Me', tempo: '', notes: '' };

function formOf(item: PracticeLogEntry): Form {
  return {
    topic: item.topic,
    conceptId: item.concepts?.find(c => getConcept(c)) ?? '',
    pattern: item.pattern ?? '',
    source: item.source ?? '',
    tempo: item.tempoBpm ? String(item.tempoBpm) : '',
    notes: item.notes ?? '',
  };
}

async function send(method: 'POST' | 'PATCH' | 'DELETE', body: object) {
  const res = await fetch('/api/inventory', {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? `Couldn't save (${res.status})`);
}

function ItemForm({
  item,
  open,
  onOpenChange,
}: {
  item: PracticeLogEntry | null; // null: a new item
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { refresh } = usePracticeData();
  const [form, setForm] = useState<Form>(empty);
  const [openedFor, setOpenedFor] = useState<string | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  // Fill the form each time the dialog opens, for the item it opened for
  const key = open ? item?.id ?? null : undefined;
  if (key !== openedFor) {
    setOpenedFor(key);
    setForm(item ? formOf(item) : empty);
    setError('');
  }

  const set = (k: keyof Form) => (e: { target: { value: string } }) => setForm(f => ({ ...f, [k]: e.target.value }));
  const concept = getConcept(form.conceptId);
  const patterns = concept ? library.patterns.filter(p => p.appliesTo.includes(concept.type)) : library.patterns;
  const concepts = [...library.concepts].sort((a, b) => a.name.localeCompare(b.name));

  async function save() {
    if (!form.topic.trim()) return setError('Give the item a name.');
    const tempo = form.tempo.trim() ? Number(form.tempo) : null;
    if (tempo !== null && !(tempo >= 20 && tempo <= 400)) return setError('Tempo should be 20–400 BPM.');
    setBusy(true);
    setError('');
    try {
      const fields = {
        topic: form.topic,
        notes: form.notes,
        conceptId: form.conceptId || null,
        pattern: patterns.some(p => p.id === form.pattern) ? form.pattern : null,
        source: form.source || null,
        tempoBpm: tempo,
      };
      await (item ? send('PATCH', { id: item.id, ...fields }) : send('POST', fields));
      await refresh();
      onOpenChange(false);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[85vh] flex-col gap-4 sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{item ? `Edit: ${item.topic}` : 'Add a practice item'}</DialogTitle>
          <DialogDescription>
            {item ? 'Its practice history stays as it is.' : 'It goes into your Practice Log, ready for sessions.'}
          </DialogDescription>
        </DialogHeader>
        <div className="-mx-1 flex min-h-0 flex-col gap-3 overflow-y-auto px-1">
          <label className="flex flex-col gap-1 text-sm">
            Topic
            <input className={inputClass} value={form.topic} onChange={set('topic')} placeholder="e.g. Bb blues heads" autoFocus />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            Concept (optional)
            <select className={inputClass} value={form.conceptId} onChange={set('conceptId')}>
              <option value="">None</option>
              {concepts.map(c => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="flex flex-col gap-1 text-sm sm:col-span-2">
              Pattern
              <select className={inputClass} value={form.pattern} onChange={set('pattern')}>
                <option value="">None</option>
                {patterns.map(p => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-sm">
              Source
              <select className={inputClass} value={form.source} onChange={set('source')}>
                <option value="">None</option>
                {[...SOURCES, ...(form.source && !SOURCES.includes(form.source) ? [form.source] : [])].map(s => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </label>
            <p className="text-xs text-muted-foreground sm:col-span-3">Teacher&rsquo;s work: add it in the Coach chat, so it&rsquo;s broken down by key.</p>
          </div>
          <label className="flex flex-col gap-1 text-sm">
            Tempo (BPM, optional)
            <input className={inputClass} type="number" inputMode="numeric" min={20} max={400} value={form.tempo} onChange={set('tempo')} />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            Notes
            <textarea className={`${inputClass} min-h-20`} value={form.notes} onChange={set('notes')} />
          </label>
          {error && (
            <p className="text-sm text-destructive" role="alert">
              {error}
            </p>
          )}
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={save} disabled={busy}>
            {busy ? 'Saving…' : item ? 'Save' : 'Add item'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function DeleteDialog({ item, onClose }: { item: PracticeLogEntry | null; onClose: () => void }) {
  const { refresh } = usePracticeData();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function confirm() {
    if (!item) return;
    setBusy(true);
    setError('');
    try {
      await send('DELETE', { id: item.id });
      await refresh();
      onClose();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={!!item} onOpenChange={o => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Delete {item?.topic}?</DialogTitle>
          <DialogDescription>
            It leaves your practice items and sessions. It’s archived, not erased, so it can be brought back if you
            change your mind.
          </DialogDescription>
        </DialogHeader>
        {error && (
          <p className="text-sm text-destructive" role="alert">
            {error}
          </p>
        )}
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="destructive" onClick={confirm} disabled={busy}>
            {busy ? 'Deleting…' : 'Delete'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function PracticeItemsPage({
  onOpenConcept,
  highlightId,
  onPickTune,
}: {
  onOpenConcept: (conceptId: string) => void;
  highlightId?: string;
  onPickTune?: () => void; // the empty state's "Pick a tune": go to Tunes
}) {
  const { log, logError } = usePracticeData();
  const [editing, setEditing] = useState<PracticeLogEntry | null>(null);
  const [adding, setAdding] = useState(false);
  const [deleting, setDeleting] = useState<PracticeLogEntry | null>(null);
  const items = [...(log ?? [])].sort((a, b) => a.topic.localeCompare(b.topic));

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-1.5">
          <CardTitle className="text-base">Practice items</CardTitle>
          <CardDescription>Everything in your Practice Log. Sessions are built from these.</CardDescription>
        </div>
        <Button size="sm" onClick={() => setAdding(true)}>
          <Plus aria-hidden />
          Add item
        </Button>
      </CardHeader>
      <CardContent>
        <h2 className="sr-only">Practice items</h2>
        {logError && <p className="text-sm text-destructive">{logError}</p>}
        {!log && !logError && <div className="h-40 animate-pulse rounded-inset bg-muted/60" aria-busy="true" />}
        {log && items.length === 0 && (
          // First run (or a fresh start): say where items come from, and offer both ways in
          <div className="flex flex-col items-center gap-3 rounded-inset border border-dashed border-border px-6 py-10 text-center">
            <ListChecks className="size-8 text-muted-foreground" aria-hidden />
            <h2 className="text-lg">No practice items yet</h2>
            <p className="max-w-md text-sm text-muted-foreground">
              Practice items are what your sessions are built from. The easiest way to get some is to pick a tune as a
              goal: the coach suggests items worked out from its chords. You can also add your own.
            </p>
            <div className="flex flex-wrap justify-center gap-2">
              {onPickTune && (
                <Button onClick={onPickTune} className="pointer-coarse:h-11">
                  <Disc3 aria-hidden />
                  Pick a tune
                </Button>
              )}
              <Button variant="outline" onClick={() => setAdding(true)} className="pointer-coarse:h-11">
                <Plus aria-hidden />
                Add item
              </Button>
            </div>
          </div>
        )}
        {log && items.length > 0 && (
          <ItemsTable
            items={items}
            onOpenConcept={onOpenConcept}
            highlightId={highlightId}
            rowActions={item => (
              <div className="flex gap-1">
                <Button size="icon-xs" variant="ghost" aria-label={`Edit ${item.topic}`} onClick={() => setEditing(item)}>
                  <Pencil aria-hidden />
                </Button>
                <Button size="icon-xs" variant="ghost" aria-label={`Delete ${item.topic}`} onClick={() => setDeleting(item)}>
                  <Trash2 aria-hidden />
                </Button>
              </div>
            )}
          />
        )}
      </CardContent>
      <ItemForm
        item={editing}
        open={adding || !!editing}
        onOpenChange={o => {
          if (!o) {
            setAdding(false);
            setEditing(null);
          }
        }}
      />
      <DeleteDialog item={deleting} onClose={() => setDeleting(null)} />
    </Card>
  );
}
