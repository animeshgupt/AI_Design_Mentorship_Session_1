// Who the app is working for right now: their saxophone and their lesson. Everything that writes
// notes, plays sounds, listens or plans around the lesson asks here, so one place decides what an
// alto and a tenor player see. Client-safe.
//
// In the browser there is one person: PracticeApp calls setPlayer() before anything renders. On
// the server requests from several people run side by side, so each API route is wrapped in
// withPlayer() (playerServer.ts), which answers per request.
//
// The app stores keys and chords at CONCERT pitch and shows them WRITTEN for the player's horn.

export type Instrument = 'alto' | 'tenor';

type Horn = {
  name: string;
  short: string; // "written for alto"
  key: string; // the horn's own key
  above: number; // semitones the written note is above the one that sounds
  letters: number; // the same distance in letter names, within an octave
  reads: { interval: string; note: string }; // that distance, told on its Foundations interval
  minHz: number; // the mic listens from just under the lowest note (written Bb)
  samples: { folder: string; low: number; high: number }; // concert MIDI notes we have recordings of
};

export const HORNS: Record<Instrument, Horn> = {
  // Lowest note Db3 = 139 Hz
  alto: { name: 'Alto sax', short: 'alto', key: 'Eb', above: 9, letters: 5, reads: { interval: 'interval-M6', note: 'Alto sax reads a major 6th above concert pitch.' }, minHz: 100, samples: { folder: 'alto-sax', low: 46, high: 86 } },
  // A whole step and an octave. Lowest note Ab2 = 104 Hz
  tenor: { name: 'Tenor sax', short: 'tenor', key: 'Bb', above: 14, letters: 1, reads: { interval: 'interval-M2', note: 'Tenor sax reads a major 2nd plus an octave above concert pitch.' }, minHz: 90, samples: { folder: 'tenor-sax', low: 41, high: 81 } },
};

export type Player = {
  name: string;
  isOwner: boolean;
  instrument: Instrument;
  lessonDay: number | null; // 0 = Sunday; null = no lessons
  lessonTime: string | null; // "17:00", their local time
  timeZone: string | null;
};

const SOMEONE: Player = { name: 'the player', isOwner: false, instrument: 'alto', lessonDay: 4, lessonTime: '17:00', timeZone: null };

let current: Player = SOMEONE;
let perRequest: () => Player | undefined = () => undefined;

/** Browser (and tests): the one person using the app. */
export function setPlayer(p: Player | null) {
  current = p ?? SOMEONE;
}
/** Server: where to look up the person this request is for. */
export function readPlayerFrom(read: () => Player | undefined) {
  perRequest = read;
}

export const player = (): Player => perRequest() ?? current;
export const horn = (): Horn => HORNS[player().instrument];

const mod12 = (n: number) => ((n % 12) + 12) % 12;
/** Concert pitch class (C = 0) → the one the player reads. */
export const writtenPc = (concertPc: number) => mod12(concertPc + horn().above);
/** Written pitch class → the one that sounds. */
export const concertPc = (written: number) => mod12(written - horn().above);
/** A written pitch as the notation counts it (C4 = 48) → the concert MIDI note that sounds. */
export const soundingMidi = (writtenAbsolute: number) => writtenAbsolute + 12 - horn().above;

export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
