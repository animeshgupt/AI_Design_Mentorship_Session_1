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

export function useMicNotes(onNote: (concertMidi: number) => void, opts: { enabled: boolean; paused: boolean }) {
  const [status, setStatus] = useState<MicStatus>('starting');
  const supported = typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia;
  const [level, setLevel] = useState(0); // 0–1, for a small meter
  const onNoteRef = useRef(onNote);
  const pausedRef = useRef(opts.paused);
  const listener = useRef(new NoteListener(4));
  useEffect(() => {
    onNoteRef.current = onNote;
  }, [onNote]);
  useEffect(() => {
    pausedRef.current = opts.paused;
    listener.current.reset(); // a note held through the pause doesn't count afterwards
  }, [opts.paused]);

  useEffect(() => {
    if (!opts.enabled || !supported) return;
    let stopped = false;
    let raf = 0;
    let stream: MediaStream | null = null;
    let ctx: AudioContext | null = null;
    navigator.mediaDevices
      // The raw sound: echo cancelling and noise suppression smear a held note
      .getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } })
      .then(s => {
        if (stopped) return s.getTracks().forEach(t => t.stop());
        stream = s;
        ctx = new AudioContext();
        void ctx.resume();
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 2048;
        ctx.createMediaStreamSource(s).connect(analyser);
        const buf = new Float32Array(analyser.fftSize);
        const rate = ctx.sampleRate;
        let frame = 0;
        setStatus('on');
        const tick = () => {
          if (stopped) return;
          raf = requestAnimationFrame(tick);
          if (frame++ % 2) return; // about 30 checks a second is plenty
          analyser.getFloatTimeDomainData(buf);
          let sum = 0;
          for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
          setLevel(Math.min(1, Math.sqrt(sum / buf.length) * 8));
          if (pausedRef.current) return;
          const midi = listener.current.push(detectPitch(buf, rate));
          if (midi != null) onNoteRef.current(midi);
        };
        tick();
      })
      .catch(() => !stopped && setStatus('denied'));
    return () => {
      stopped = true;
      cancelAnimationFrame(raf);
      stream?.getTracks().forEach(t => t.stop());
      void ctx?.close();
      setLevel(0);
      setStatus('starting');
    };
  }, [opts.enabled, supported]);

  return { status: !opts.enabled ? 'off' : !supported ? 'unsupported' : status, level: opts.enabled ? level : 0 } as { status: MicStatus; level: number };
}
