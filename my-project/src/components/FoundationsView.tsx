'use client';

import { useMemo, useRef, useState } from 'react';
import { PanelLeftOpen } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { GoalButton } from '@/components/Goals';
import { usePracticeData } from '@/components/PracticeData';
import { cn } from '@/lib/utils';
import MusicNotation from '@/components/MusicNotation';
import type { PracticeLogEntry } from '@/lib/notion';
import { library, getConcept, linksFor, patternsFor, type Concept, type ConceptType, type Link } from '@/lib/library';
import {
  CONCERT_KEYS,
  modeParentRoot,
  progressionRoots,
  spellFormula,
  type NotationData,
  type NotationNote,
} from '@/lib/notation';

const TYPES: { type: ConceptType; label: string }[] = [
  { type: 'scale', label: 'Scales' },
  { type: 'chord', label: 'Chords' },
  { type: 'progression', label: 'Progressions' },
  { type: 'interval', label: 'Intervals' },
];

// Short chord symbols for progressions, by chord concept id (e.g. D + "m7" → "Dm7").
const CHORD_SYMBOL: Record<string, string> = {
  'major-triad': '',
  'minor-triad': 'm',
  'diminished-triad': 'dim',
  'augmented-triad': 'aug',
  maj7: 'maj7',
  dom7: '7',
  m7: 'm7',
  m7b5: 'm7b5',
  dim7: 'dim7',
  mmaj7: 'm(maj7)',
  six: '6',
  m6: 'm6',
  sus7: '7sus4',
  dom7b9: '7b9',
  alt7: '7alt',
  aug7: '7#5',
};

const ORDINAL = ['', '1st', '2nd', '3rd', '4th', '5th', '6th', '7th'];

function octaveUp(n: NotationNote): NotationNote {
  return { ...n, chordSymbol: undefined, key: n.key.replace(/\/(\d+)$/, (_, o) => `/${Number(o) + 1}`) };
}

// Keys offered in the picker, as written for Eb alto (what you read and finger).
// The spelling helpers take a concert root, so convert: written is a major 6th
// above concert, i.e. concert = written key 3 steps further round this list.
const WRITTEN_KEYS = CONCERT_KEYS;
const concertFor = (writtenKey: string) => CONCERT_KEYS[(WRITTEN_KEYS.indexOf(writtenKey) + 3) % 12];

type KeyView = {
  keyLabel: string; // "A Dorian"
  names?: string[]; // scales, chords, intervals
  notation?: NotationData;
  parent?: string; // modes: "Same notes as G major, starting on its 2nd note"
  chords?: { numeral: string; symbol: string }[]; // progressions
};

// The concept's actual notes in the chosen key, in written alto pitch only.
function keyViewFor(c: Concept, writtenKey: string): KeyView | null {
  const concertKey = concertFor(writtenKey);
  const shortName = c.name.split(' (')[0];
  if (c.type === 'progression' && c.chords) {
    const numerals = c.chords.map(ch => ch.numeral);
    const spelled = progressionRoots(concertKey, numerals, numerals.includes('i'));
    if (!spelled) return null;
    return {
      keyLabel: `In ${spelled.writtenTonic}`,
      chords: c.chords.map((ch, i) => ({ numeral: ch.numeral, symbol: `${spelled.roots[i]}${CHORD_SYMBOL[ch.chord] ?? ''}` })),
    };
  }
  if (!c.formula) return null;
  const spelled = spellFormula(concertKey, c.formula);
  if (!spelled) return null;

  let staff = spelled.notes;
  if (c.type === 'scale') {
    // Up to the octave and back down.
    const up = [...staff, octaveUp(staff[0])];
    staff = [...up, ...[...up].reverse().slice(1)];
  } else if (c.type === 'chord') {
    // Formula order can list tensions out of pitch order (alt: … b9 #9 b5 #5): sort low to high.
    staff = staff.map((n, i) => ({ n, s: spelled.semitones[i] })).sort((a, b) => a.s - b.s).map(x => x.n);
  }

  let parent: string | undefined;
  if (c.modeOf && c.modeOf.degree > 1) {
    const parentConcept = getConcept(c.modeOf.id);
    const root = parentConcept?.formula && modeParentRoot(spelled.writtenRoot, c.modeOf.degree, parentConcept.formula);
    if (parentConcept && root) {
      const parentName = parentConcept.name.split(' (')[0].toLowerCase();
      parent = `Same notes as ${root.written} ${parentName}, starting on its ${ORDINAL[c.modeOf.degree]} note`;
    }
  }

  return {
    keyLabel: `${spelled.writtenRoot} ${shortName}`,
    names: spelled.names,
    notation: {
      lines: [{ notes: staff }],
      concertLabel: `${spelled.writtenRoot} ${shortName}`,
      writtenLabel: `${spelled.writtenRoot} ${shortName}${c.type === 'scale' ? ', up and down' : ''}`,
    },
    parent,
  };
}

const inputClass =
  'w-full rounded-control border border-input bg-background px-2.5 py-1.5 text-sm text-foreground placeholder:text-muted-foreground outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30';

// Read-only browser for the foundations library (data/library/library.json):
// pick a concept from the menu, see its formula, relations and patterns. On wide screens
// (1024px+) the menu sits on the left; below that it's a side panel, opened from the concept's card.
export default function FoundationsView({
  initialConceptId,
  onOpenItem,
}: {
  initialConceptId?: string;
  // Clicking a linked practice item shows it on Practice items
  onOpenItem?: (itemId: string) => void;
} = {}) {
  const [type, setType] = useState<ConceptType>(getConcept(initialConceptId ?? '')?.type ?? 'scale');
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState(getConcept(initialConceptId ?? '') ? initialConceptId! : 'dorian');
  const [writtenKey, setWrittenKey] = useState('C');
  const [menuOpen, setMenuOpen] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);
  // The practice log, to show which concepts you're working on. Optional: if the fetch
  // fails, Foundations still works as a plain reference, just without the links.
  const { log: sharedLog } = usePracticeData();
  const log = useMemo<PracticeLogEntry[]>(() => sharedLog ?? [], [sharedLog]);

  const itemsByConcept = useMemo(() => {
    const map = new Map<string, PracticeLogEntry[]>();
    for (const item of log) for (const id of item.concepts ?? []) map.set(id, [...(map.get(id) ?? []), item]);
    return map;
  }, [log]);

  const families = useMemo(() => {
    const q = query.trim().toLowerCase();
    const groups = new Map<string, typeof library.concepts>();
    for (const c of library.concepts) {
      if (q ? !c.name.toLowerCase().includes(q) : c.type !== type) continue;
      groups.set(c.family, [...(groups.get(c.family) ?? []), c]);
    }
    return [...groups.entries()];
  }, [type, query]);

  const selected = getConcept(selectedId);
  const keyView = useMemo(() => (selected ? keyViewFor(selected, writtenKey) : null), [selected, writtenKey]);
  const links = selected ? linksFor(selected.id) : [];
  const linkGroups = links.reduce<Record<string, Link[]>>((acc, l) => {
    (acc[l.label] ??= []).push(l);
    return acc;
  }, {});

  function openMenu() {
    // Always opens on the concept you're reading, not on an old search
    setQuery('');
    if (selected) setType(selected.type);
    setMenuOpen(true);
  }

  const menu = (
    <>
      <input
        type="search"
        value={query}
        onChange={e => setQuery(e.target.value)}
        placeholder="Search all…"
        aria-label="Search foundations"
        className={inputClass}
      />
      {!query && (
        <div className="flex flex-wrap gap-1" role="group" aria-label="Type">
          {TYPES.map(t => (
            <Button
              key={t.type}
              size="xs"
              variant={type === t.type ? 'secondary' : 'ghost'}
              aria-pressed={type === t.type}
              onClick={() => setType(t.type)}
            >
              {t.label}
            </Button>
          ))}
        </div>
      )}
      <nav aria-label="Concepts" className="flex flex-col gap-3">
        {families.length === 0 && <p className="text-sm text-muted-foreground">Nothing matches.</p>}
        {families.map(([family, concepts]) => (
          <div key={family}>
            <small className="text-muted-foreground">{family}</small>
            <ul className="mt-1 flex flex-col">
              {concepts.map(c => (
                <li key={c.id}>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedId(c.id);
                      setMenuOpen(false);
                    }}
                    aria-current={c.id === selectedId ? 'true' : undefined}
                    className={cn(
                      'w-full rounded-control px-2 py-1 text-left text-sm hover:bg-muted max-lg:pointer-coarse:min-h-11',
                      c.id === selectedId ? 'bg-secondary text-secondary-foreground' : 'text-foreground',
                    )}
                  >
                    <span className="flex items-center justify-between gap-2">
                      <span>
                        {c.name}
                        {c.tier === 1 && <span className="sr-only"> (core)</span>}
                      </span>
                      {itemsByConcept.has(c.id) && (
                        <span className="size-1.5 shrink-0 rounded-full bg-primary" title="In your practice log">
                          <span className="sr-only">(in your practice log)</span>
                        </span>
                      )}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </nav>
    </>
  );

  return (
    <div className="flex flex-col gap-4">
      <h2 className="sr-only">Foundations</h2>
      <Dialog open={menuOpen} onOpenChange={setMenuOpen}>
        <DialogContent
          ref={panelRef}
          initialFocus={() => panelRef.current?.querySelector<HTMLElement>('[aria-current]') ?? true}
          className={cn(
            'flex flex-col gap-3 bg-popover',
            // A panel on the left edge instead of the usual bottom sheet or centred card
            'inset-y-0 right-auto left-0 h-dvh max-h-none w-88 max-w-[85vw] rounded-none! border-y-0 border-l-0 pt-5 *:data-grabber:hidden',
            'data-starting-style:-translate-x-full data-starting-style:translate-y-0 data-ending-style:-translate-x-full data-ending-style:translate-y-0',
            'sm:inset-y-0 sm:left-0 sm:max-h-none sm:w-88 sm:translate-x-0 sm:translate-y-0',
            'sm:data-starting-style:-translate-x-full sm:data-starting-style:translate-y-0 sm:data-starting-style:scale-100 sm:data-starting-style:opacity-100',
            'sm:data-ending-style:-translate-x-full sm:data-ending-style:translate-y-0 sm:data-ending-style:scale-100 sm:data-ending-style:opacity-100',
          )}
        >
          <DialogTitle>Foundations</DialogTitle>
          {menu}
        </DialogContent>
      </Dialog>
      <div className="grid gap-4 lg:grid-cols-[18rem_1fr]">
        <Card className="hidden lg:flex">
          <CardContent className="flex flex-col gap-3">
            {menu}
          </CardContent>
        </Card>

        {selected && (
          <Card>
            <CardHeader>
              <Button
                variant="secondary"
                size="sm"
                className="mb-3 justify-self-start lg:hidden"
                aria-haspopup="dialog"
                aria-expanded={menuOpen}
                onClick={openMenu}
              >
                <PanelLeftOpen aria-hidden />
                Browse
              </Button>
              <CardTitle>{selected.name}</CardTitle>
              <CardDescription>
                {selected.family} · {selected.tier === 1 ? 'Core' : selected.tier === 2 ? 'Next step' : 'Later'}
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-5">
              {selected.type !== 'interval' && (
                <GoalButton key={selected.id} target={{ conceptId: selected.id }} />
              )}
              {keyView && (
                <section className="flex flex-col gap-2">
                  <h3>Notes to play</h3>
                  <div className="flex flex-wrap gap-1" role="group" aria-label="Key (Eb alto)">
                    {WRITTEN_KEYS.map(k => (
                      <Button
                        key={k}
                        size="xs"
                        variant={writtenKey === k ? 'secondary' : 'ghost'}
                        aria-pressed={writtenKey === k}
                        onClick={() => setWrittenKey(k)}
                      >
                        {k}
                      </Button>
                    ))}
                  </div>
                  {/* The staff has its own caption */}
                  {!keyView.notation && <small className="text-muted-foreground">{keyView.keyLabel}</small>}
                  {keyView.names && <p className="text-sm font-medium [word-spacing:0.5em]">{keyView.names.join('  ')}</p>}
                  {keyView.chords && (
                    <div className="flex flex-wrap gap-1">
                      {keyView.chords.map((ch, i) => (
                        <Badge key={i} variant="outline">
                          <span className="text-muted-foreground">{ch.numeral}</span> {ch.symbol}
                        </Badge>
                      ))}
                    </div>
                  )}
                  {keyView.parent && <p className="text-sm text-muted-foreground">{keyView.parent}</p>}
                  {keyView.notation && <MusicNotation data={keyView.notation} />}
                </section>
              )}
              {itemsByConcept.has(selected.id) && (
                <section>
                  <h3>Your practice items</h3>
                  <ul className="mt-1 flex flex-col gap-1">
                    {itemsByConcept.get(selected.id)!.map(item => {
                      const pattern = library.patterns.find(p => p.id === item.pattern)?.name;
                      return (
                        <li key={item.id} className="text-sm">
                          {onOpenItem ? (
                            <button
                              type="button"
                              onClick={() => onOpenItem(item.id)}
                              className="text-foreground underline underline-offset-4 hover:text-foreground/70"
                            >
                              {item.topic}
                            </button>
                          ) : (
                            <span className="text-foreground">{item.topic}</span>
                          )}
                          <span className="text-muted-foreground">
                            {pattern && ` · ${pattern}`}
                            {item.selfRating ? ` · rated ${item.selfRating}/5` : ''}
                            {` · ${item.lastPracticed ? `last practiced ${item.lastPracticed}` : 'not practiced yet'}`}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              )}
              {selected.formula && (
                <section>
                  <h3>Formula</h3>
                  <p className="text-sm font-medium">{selected.formula}</p>
                  {selected.semitones !== undefined && (
                    <p className="text-sm text-muted-foreground">{selected.semitones} semitones</p>
                  )}
                </section>
              )}
              {selected.chords && (
                <section>
                  <h3>Chords</h3>
                  <div className="mt-1 flex flex-wrap gap-1">
                    {selected.chords.map((ch, i) => (
                      <Badge key={i} variant="outline">
                        {ch.numeral} {getConcept(ch.chord)?.name.split(' (')[0]}
                      </Badge>
                    ))}
                  </div>
                </section>
              )}
              {selected.notes && <p className="text-sm text-muted-foreground">{selected.notes}</p>}

              {Object.entries(linkGroups).map(([label, items]) => (
                <section key={label}>
                  <h3>{label}</h3>
                  <ul className="mt-1 flex flex-col gap-1">
                    {items.map(l => (
                      <li key={l.concept.id} className="text-sm">
                        <button
                          type="button"
                          onClick={() => {
                            setQuery('');
                            setType(l.concept.type);
                            setSelectedId(l.concept.id);
                          }}
                          className="text-foreground underline underline-offset-4 hover:text-foreground/70"
                        >
                          {l.concept.name}
                        </button>
                        {l.note && <span className="text-muted-foreground"> — {l.note}</span>}
                      </li>
                    ))}
                  </ul>
                </section>
              ))}

              {patternsFor(selected.type).length > 0 && (
                <section>
                  <h3>Ways to practice it</h3>
                  <ul className="mt-1 flex flex-col gap-1">
                    {patternsFor(selected.type).map(p => (
                      <li key={p.id} className="text-sm">
                        <span className="text-foreground">{p.name}</span>
                        <span className="text-muted-foreground"> — {p.description}</span>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  );
}
