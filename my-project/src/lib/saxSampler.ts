// Alto sax samples, one per concert note (public/sounds/alto-sax, Musyng Kite, CC BY-SA 3.0).
// Shared by the quiz and the pattern coach. Loaded once per page; notes outside the set use the
// nearest sample pitched up or down, and a note not loaded yet falls back to a soft synth.
// Browser only: it uses fetch and Web Audio.

export const SAX_LOW = 46;
export const SAX_HIGH = 86;

const buffers = new Map<number, AudioBuffer>();
let loading: Promise<void> | null = null;

/** Start (or reuse) loading the samples. Decoded buffers work in any later AudioContext. */
export function loadSax(ctx: BaseAudioContext): Promise<void> {
  loading ??= Promise.all(
    Array.from({ length: SAX_HIGH - SAX_LOW + 1 }, (_, i) => SAX_LOW + i).map(m =>
      fetch(`/sounds/alto-sax/${m}.mp3`)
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
  const nearest = Math.max(SAX_LOW, Math.min(SAX_HIGH, Math.round(midi)));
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
