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
    let stream: MediaStream | null = null;
    let ctx: AudioContext | null = null;
    // Turned on by itself (after a refresh), sound may wait for the first tap
    const wake = () => void ctx?.resume();
    window.addEventListener('pointerdown', wake);
    navigator.mediaDevices
      // The raw sound: echo cancelling and noise suppression smear a held note
      .getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } })
      .then(s => {
        if (stopped) return s.getTracks().forEach(t => t.stop());
        stream = s;
        ctx = new AudioContext();
        void ctx.resume();
        const analyser = ctx.createAnalyser();
        analyser.fftSize = size;
        ctx.createMediaStreamSource(s).connect(analyser);
        const buf = new Float32Array(analyser.fftSize);
        const rate = ctx.sampleRate;
        let last = -Infinity;
        setStatus('on');
        const tick = (now: number) => {
          if (stopped) return;
          raf = requestAnimationFrame(tick);
          if (now - last < 30) return; // 30 checks a second is plenty, on a 120 Hz screen too
          last = now;
          analyser.getFloatTimeDomainData(buf);
          onFrameRef.current(buf, rate);
        };
        tick(performance.now());
      })
      .catch(() => !stopped && setStatus('denied'));
    return () => {
      stopped = true;
      window.removeEventListener('pointerdown', wake);
      cancelAnimationFrame(raf);
      stream?.getTracks().forEach(t => t.stop());
      void ctx?.close();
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
