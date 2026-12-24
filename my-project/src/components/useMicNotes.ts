'use client';

// Listening to the horn through the mic (iPhone, iPad or Mac): each steady note you play is
// reported once, as a concert MIDI number. The quiz turns it into the player's written note.
// Paused while the app itself is making sound, so it never answers with its own playback.

import { useCallback, useEffect, useRef, useState } from 'react';
import { detectPitch, NoteListener } from '@/lib/pitch';

export type MicStatus = 'off' | 'starting' | 'on' | 'denied' | 'unsupported';

const PREF = 'jazz-coach:answer-with-mic';

/** Whether you chose to answer by playing, remembered on this device. */
export function useMicPreference(): [boolean, (on: boolean) => void] {
  // Only drawn after you start a round (never on the server), so reading storage here is safe
  const [on, setOn] = useState(() => typeof window !== 'undefined' && localStorage.getItem(PREF) === '1');
  const set = useCallback((v: boolean) => {
    setOn(v);
    localStorage.setItem(PREF, v ? '1' : '0');
  }, []);
  return [on, set];
}

// One mic for the whole app: the practice bar's note, the warm-up tuner and Score me can all listen at
// once. A second getUserMedia would silence the first on iPhone and iPad, and may ask permission again.
type Mic = { stream: MediaStream; ctx: AudioContext; source: MediaStreamAudioSourceNode };
let shared: { mic: Promise<Mic>; users: number } | null = null;

async function openMic(): Promise<Mic> {
  // The raw sound: echo cancelling and noise suppression smear a held note
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
  const ctx = new AudioContext();
  void ctx.resume();
  return { stream, ctx, source: ctx.createMediaStreamSource(stream) };
}

/** Joins the open mic, or opens it. `leave` turns it off once nobody is listening. */
function joinMic(): { mic: Promise<Mic>; leave: () => void } {
  const line = (shared ??= { mic: openMic(), users: 0 });
  line.users++;
  // Blocked: the next try asks again
  line.mic.catch(() => {
    if (shared === line) shared = null;
  });
  return {
    mic: line.mic,
    leave: () => {
      if (--line.users > 0) return;
      if (shared === line) shared = null;
      line.mic.then(
        ({ stream, ctx }) => {
          stream.getTracks().forEach(t => t.stop());
          void ctx.close();
        },
        () => {}
      );
    },
  };
}

/**
 * The mic's sound, about 30 frames a second, while `enabled`. The frame is `size` samples, reused
 * from one call to the next.
 */
export function useMicFrames(onFrame: (buf: Float32Array, sampleRate: number) => void, enabled: boolean, size = 2048): MicStatus {
  const [status, setStatus] = useState<MicStatus>('starting');
  const supported = typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia;
  const onFrameRef = useRef(onFrame);
  useEffect(() => {
    onFrameRef.current = onFrame;
  }, [onFrame]);

  useEffect(() => {
    if (!enabled || !supported) return;
    let stopped = false;
    let raf = 0;
    let ctx: AudioContext | null = null;
    let analyser: AnalyserNode | null = null;
    let source: MediaStreamAudioSourceNode | null = null;
    // Turned on by itself (after a refresh), sound may wait for the first tap
    const wake = () => void ctx?.resume();
    window.addEventListener('pointerdown', wake);
    const { mic, leave } = joinMic();
    mic
      .then(m => {
        if (stopped) return;
        ctx = m.ctx;
        source = m.source;
        const ears = (analyser = ctx.createAnalyser());
        ears.fftSize = size;
        source.connect(ears);
        const buf = new Float32Array(size);
        const rate = ctx.sampleRate;
        let last = -Infinity;
        setStatus('on');
        const tick = (now: number) => {
          if (stopped) return;
          raf = requestAnimationFrame(tick);
          if (now - last < 30) return; // 30 checks a second is plenty, on a 120 Hz screen too
          last = now;
          ears.getFloatTimeDomainData(buf);
          onFrameRef.current(buf, rate);
        };
        tick(performance.now());
      })
      .catch(() => !stopped && setStatus('denied'));
    return () => {
      stopped = true;
      window.removeEventListener('pointerdown', wake);
      cancelAnimationFrame(raf);
      if (analyser) source?.disconnect(analyser);
      leave();
      setStatus('starting');
    };
  }, [enabled, supported, size]);

  return !enabled ? 'off' : !supported ? 'unsupported' : status;
}

export function useMicNotes(onNote: (concertMidi: number) => void, opts: { enabled: boolean; paused: boolean }) {
  const [level, setLevel] = useState(0); // 0–1, for a small meter
  const listener = useRef(new NoteListener(4));
  useEffect(() => {
    listener.current.reset(); // a note held through the pause doesn't count afterwards
  }, [opts.paused]);

  const status = useMicFrames((buf, rate) => {
    let sum = 0;
    for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
    setLevel(Math.min(1, Math.sqrt(sum / buf.length) * 8));
    if (opts.paused) return;
    const midi = listener.current.push(detectPitch(buf, rate));
    if (midi != null) onNote(midi);
  }, opts.enabled);

  return { status, level: status === 'on' ? level : 0 };
}
