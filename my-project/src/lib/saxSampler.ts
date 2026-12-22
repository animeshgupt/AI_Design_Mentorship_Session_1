// Alto and tenor sax samples, one per concert note (public/sounds, Musyng Kite, CC BY-SA 3.0).
// Shared by the quiz and the pattern coach. Loaded once per page; notes outside the set use the
// nearest sample pitched up or down, and a note not loaded yet falls back to a soft synth.
// Browser only: it uses fetch and Web Audio.

import { horn } from './player';

const buffers = new Map<number, AudioBuffer>();
let loading: Promise<void> | null = null;

/** Start (or reuse) loading the samples. Decoded buffers work in any later AudioContext. */
export function loadSax(ctx: BaseAudioContext): Promise<void> {
  const { folder, low, high } = horn().samples;
  loading ??= Promise.all(
    Array.from({ length: high - low + 1 }, (_, i) => low + i).map(m =>
      fetch(`/sounds/${folder}/${m}.mp3`)
        .then(r => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
        .then(b => ctx.decodeAudioData(b))
        .then(buf => void buffers.set(m, buf))
        .catch(() => {}) // that note uses the synth
    )
  ).then(() => {});
  return loading;
}

/**
 * Play one concert-pitch MIDI note at time t for len seconds into dest.
 * Returns the source node so a caller can stop it early.
 */
export function playSaxNote(
  ctx: BaseAudioContext,
  dest: AudioNode,
  midi: number,
  t: number,
  len: number,
  level = 1
): AudioScheduledSourceNode {
  const env = ctx.createGain();
  const { low, high } = horn().samples;
  const nearest = Math.max(low, Math.min(high, Math.round(midi)));
  const buf = buffers.get(nearest);
  if (buf) {
    // The sax: its own attack, held for the note's length, then a short release
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = 2 ** ((midi - nearest) / 12);
    const end = t + Math.min(len, buf.duration);
    const release = Math.min(0.08, len / 4);
    env.gain.setValueAtTime(level, t);
    env.gain.setValueAtTime(level, Math.max(t, end - release));
    env.gain.linearRampToValueAtTime(0.0001, end);
    src.connect(env).connect(dest);
    src.start(t);
    src.stop(end + 0.02);
    return src;
  }
  const o = ctx.createOscillator();
  o.type = 'triangle';
  o.frequency.value = 440 * 2 ** ((midi - 69) / 12);
  env.gain.setValueAtTime(0, t);
  env.gain.linearRampToValueAtTime(0.2 * level, t + 0.02);
  env.gain.exponentialRampToValueAtTime(0.001, t + len * 0.95);
  o.connect(env).connect(dest);
  o.start(t);
  o.stop(t + len);
  return o;
}
