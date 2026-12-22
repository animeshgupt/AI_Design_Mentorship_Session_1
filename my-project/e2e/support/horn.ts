// A horn for the browser: replaces the mic with a synthesiser, so a scored run can be tested
// from the Play button to the score without a real instrument.

import type { Locator, Page } from '@playwright/test';

export async function installHorn(page: Page) {
  await page.addInitScript(() => {
    let ctx: AudioContext;
    let out: MediaStreamAudioDestinationNode;
    const ready = () => {
      ctx ??= new AudioContext();
      out ??= ctx.createMediaStreamDestination();
      void ctx.resume();
    };
    const w = window as unknown as { horn: (notes: { midi: number; at: number; length: number }[]) => void };
    w.horn = notes => {
      ready();
      const t0 = ctx.currentTime;
      for (const n of notes) {
        const o = ctx.createOscillator();
        const g = ctx.createGain();
        o.type = 'sawtooth';
        o.frequency.value = 440 * 2 ** ((n.midi - 69) / 12);
        g.gain.setValueAtTime(0, t0 + n.at);
        g.gain.linearRampToValueAtTime(0.3, t0 + n.at + 0.01);
        g.gain.setValueAtTime(0.3, t0 + n.at + n.length - 0.03);
        g.gain.linearRampToValueAtTime(0, t0 + n.at + n.length);
        o.connect(g).connect(out);
        o.start(t0 + n.at);
        o.stop(t0 + n.at + n.length);
      }
    };
    navigator.mediaDevices.getUserMedia = async () => {
      ready();
      return out.stream.clone();
    };
  });
}

/** Presses Play and plays along: `notes` in concert MIDI, timed in beats after a count-in. */
export async function playAlong(button: Locator, bpm: number, notes: { midi: number; beat: number; beats: number }[], countIn = 4) {
  const s = 60 / bpm;
  await button.evaluate(
    (el, timed) => {
      (el as HTMLButtonElement).click();
      (window as unknown as { horn: (n: typeof timed) => void }).horn(timed);
    },
    // The app's first click sounds 0.15 s after Play
    notes.map(n => ({ midi: n.midi, at: 0.15 + (countIn + n.beat) * s, length: n.beats * s * 0.9 }))
  );
}
