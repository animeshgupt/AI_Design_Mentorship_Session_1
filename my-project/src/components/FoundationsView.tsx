'use client';

import { useMemo, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button, textLink } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { GoalButton } from '@/components/Goals';
import { usePracticeData } from '@/components/PracticeData';
import { cn } from '@/lib/utils';
import MusicNotation from '@/components/MusicNotation';
import { concertPc, horn } from '@/lib/player';
import type { PracticeLogEntry } from '@/lib/notion';
import { library, getConcept, linksFor, patternsFor, type Concept, type ConceptType, type Link } from '@/lib/library';
import {
  CONCERT_KEYS,
  modeParentRoot,
  progressionRoots,
  spellFormula,
  type NotationData,
  type NotationNote, shownTitle } from '@/lib/notation';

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

// Keys offered in the picker, as written (what you read and finger). The spelling helpers take
// a concert root, so convert.
const WRITTEN_KEYS = CONCERT_KEYS;
const concertFor = (writtenKey: string) => CONCERT_KEYS[concertPc(WRITTEN_KEYS.indexOf(writtenKey))];

type KeyView = {
  keyLabel: string; // "A Dorian"
  names?: string[]; // scales, chords, intervals
  notation?: NotationData;
  parent?: string; // modes: "Same notes as G major, starting on its 2nd note"
  chords?: { numeral: string; symbol: string }[]; // progressions
};

// The concept's actual notes in the chosen key, in written pitch only.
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
// pick a concept from the menu (a section per type that expands and collapses), see its
// formula, relations and patterns. On wide screens (1024px+) the menu sits on the left; below that the concept's name is a dropdown that opens it.
export default function FoundationsView({
  initialConceptId,
  onOpenItem,
}: {
  initialConceptId?: string;
  // Clicking a linked practice item shows it on Practice items
  onOpenItem?: (itemId: string) => void;
} = {}) {
  const [openTypes, setOpenTypes] = useState<ConceptType[]>([getConcept(initialConceptId ?? '')?.type ?? 'scale']);
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState(getConcept(initialConceptId ?? '') ? initialConceptId! : 'dorian');
  const [writtenKey, setWrittenKey] = useState('C');
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  // The practice log, to show which concepts you're working on. Optional: if the fetch
  // fails, Foundations still works as a plain reference, just without the links.
  const { log: sharedLog } = usePracticeData();
  const log = useMemo<PracticeLogEntry[]>(() => sharedLog ?? [], [sharedLog]);

  const itemsByConcept = useMemo(() => {
    const map = new Map<string, PracticeLogEntry[]>();
    for (const item of log) for (const id of item.concepts ?? []) map.set(id, [...(map.get(id) ?? []), item]);
    return map;
  }, [log]);

  const q = query.trim().toLowerCase();
  const matches = q ? library.concepts.filter(c => c.name.toLowerCase().includes(q)) : [];

  const selected = getConcept(selectedId);
  const keyView = useMemo(() => (selected ? keyViewFor(selected, writtenKey) : null), [selected, writtenKey]);
  const links = selected ? linksFor(selected.id) : [];
  const linkGroups = links.reduce<Record<string, Link[]>>((acc, l) => {
    (acc[l.label] ??= []).push(l);
    return acc;
  }, {});

  function changeMenuOpen(open: boolean) {
    if (open) {
      // Always opens on the concept you're reading, not on an old search
      setQuery('');
      if (selected) setOpenTypes([selected.type]);
    }
    setMenuOpen(open);
  }

  // Concepts under their family names, leaving out a family that only repeats the section's name
  function conceptList(concepts: Concept[], section?: string) {
    const families = new Map<string, Concept[]>();
    for (const c of concepts) families.set(c.family, [...(families.get(c.family) ?? []), c]);
    return [...families].map(([family, concepts]) => (
      <div key={family}>
        {family !== section && <small className="px-2 text-muted-foreground">{family}</small>}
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
                  c.id === selectedId ? 'bg-primary/10 font-medium text-primary hover:bg-primary/15' : 'text-foreground',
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
    ));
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
      <nav aria-label="Concepts" className={cn('flex flex-col', q && 'gap-3')}>
        {q ? (
          <>
            {matches.length === 0 && <p className="text-sm text-muted-foreground">Nothing matches.</p>}
            {conceptList(matches)}
          </>
        ) : (
          TYPES.map(t => {
            const open = openTypes.includes(t.type);
            return (
              <section key={t.type} className="border-b last:border-b-0">
                <h3>
                  <button
                    type="button"
                    aria-expanded={open}
                    onClick={() => setOpenTypes(types => (open ? types.filter(x => x !== t.type) : [...types, t.type]))}
                    className="flex min-h-11 w-full items-center justify-between gap-2 rounded-control px-2 text-left outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring/30"
                  >
                    {t.label}
                    <ChevronDown
                      className={cn('size-5 shrink-0 text-muted-foreground transition-transform', open && 'rotate-180')}
                      aria-hidden
                    />
                  </button>
                </h3>
                {open && (
                  <div className="flex flex-col gap-3 pt-1 pb-3">
                    {conceptList(library.concepts.filter(c => c.type === t.type), t.label)}
                  </div>
                )}
              </section>
            );
          })
        )}
      </nav>
    </>
  );

  return (
    <div className="flex flex-col gap-4">
      <h2 className="sr-only">Foundations</h2>
      <div className="grid gap-4 lg:grid-cols-[18rem_1fr]">
        <Card className="hidden lg:flex">
          <CardContent className="flex flex-col gap-3">
            {menu}
          </CardContent>
        </Card>

        {selected && (
          <Card>
            <CardHeader>
              <Popover open={menuOpen} onOpenChange={changeMenuOpen}>
                <PopoverTrigger
                  aria-label={`Concept: ${selected.name}`}
                  className="flex min-h-11 w-full items-center justify-between gap-2 rounded-control border border-input bg-background px-3 py-1.5 text-left font-heading text-lg font-bold outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30 lg:hidden"
                >
                  {selected.name}
                  <ChevronDown className={cn('size-5 shrink-0 transition-transform', menuOpen && 'rotate-180')} aria-hidden />
                </PopoverTrigger>
                <PopoverContent
                  ref={menuRef}
                  aria-label="Choose a concept"
                  initialFocus={() => menuRef.current?.querySelector<HTMLElement>('[aria-current]') ?? true}
                  className="flex max-h-[min(60dvh,var(--available-height))] w-(--anchor-width) flex-col gap-3 lg:hidden"
                >
                  {menu}
                </PopoverContent>
              </Popover>
              <CardTitle className="hidden lg:block">{selected.name}</CardTitle>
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
                  <div className="flex flex-wrap gap-1" role="group" aria-label={`Key (${horn().key} ${horn().short})`}>
                    {WRITTEN_KEYS.map(k => (
                      <Button
                        key={k}
                        size="sm"
                        variant="outline"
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
                              className={textLink}
                            >
                              {shownTitle(item.topic)}
                            </button>
                          ) : (
                            <span className="text-foreground">{shownTitle(item.topic)}</span>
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
              {selected.id === horn().reads.interval && <p className="text-sm text-muted-foreground">{horn().reads.note}</p>}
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
                            setOpenTypes(open => (open.includes(l.concept.type) ? open : [...open, l.concept.type]));
                            setSelectedId(l.concept.id);
                          }}
                          className={textLink}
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
