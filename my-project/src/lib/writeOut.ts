// From an audio file you own to the melody of one chorus. The file is read here in the browser, and only
// the chorus goes to the transcriber. Nothing is stored.

import { matchFile, placeNotes, type MelodyNote } from './heardMelody';

const RATE = 44100; // what the transcriber separates the horn at

export type RecordingTiming = { beatsPerBar: number; bars: number[]; end: number; chords: string[] };

/** The start of every bar of the chorus and its end, with one bar more in front for the pickup. */
export function chorusLines(timing: RecordingTiming, from: number, formBars: number): number[] {
  const all = [...timing.bars, timing.end];
  const length = (timing.end - timing.bars[0]) / timing.bars.length;
  const line = (i: number) => (i < 0 ? all[0] + i * length : i < all.length ? all[i] : timing.end + (i - all.length + 1) * length);
  return Array.from({ length: formBars + 2 }, (_, i) => line(from - 1 + i));
}

/** Mono 16-bit WAV. */
export function wav(samples: Float32Array, rate: number): Blob {
  const view = new DataView(new ArrayBuffer(44 + samples.length * 2));
  const text = (at: number, s: string) => [...s].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
  text(0, 'RIFF');
  view.setUint32(4, 36 + samples.length * 2, true);
  text(8, 'WAVEfmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  text(36, 'data');
  view.setUint32(40, samples.length * 2, true);
  samples.forEach((s, i) => view.setInt16(44 + i * 2, Math.max(-1, Math.min(1, s)) * 0x7fff, true));
  return new Blob([view.buffer], { type: 'audio/wav' });
}

async function mono(file: File): Promise<Float32Array> {
  let audio: AudioBuffer;
  try {
    audio = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(await file.arrayBuffer());
  } catch {
    throw new Error("Couldn't read that file. Try an MP3, M4A or WAV.");
  }
  const sides = Array.from({ length: audio.numberOfChannels }, (_, c) => audio.getChannelData(c));
  return sides[0].map((_, i) => sides.reduce((n, s) => n + s[i], 0) / sides.length);
}

export async function writeOut(file: File, timing: RecordingTiming, from: number, formBars: number): Promise<MelodyNote[]> {
  const samples = await mono(file);
  const match = matchFile(samples, RATE, timing);
  if (!match?.sure) throw new Error("That file doesn't sound like the recording in the video.");
  const lines = chorusLines(timing, from, formBars).map(t => t + match.offset);
  const start = Math.max(0, lines[0] - 0.5);
  const chorus = samples.slice(Math.round(start * RATE), Math.round((lines[lines.length - 1] + 0.5) * RATE));

  const res = await fetch('/api/tunes/transcribe', { method: 'POST', headers: { 'Content-Type': 'audio/wav' }, body: wav(chorus, RATE) });
  const answer = await res.json().catch(() => null);
  if (!res.ok || !answer) throw new Error(answer?.error ?? 'Writing out the melody failed.');
  const notes = placeNotes(answer.notes, lines.map(l => l - start), 1, timing.beatsPerBar);
  if (!notes.length) throw new Error('No saxophone melody heard in this chorus.');
  return notes;
}
