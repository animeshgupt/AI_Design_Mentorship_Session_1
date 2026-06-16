'use client';

import { useState, useRef, useEffect } from 'react';
import { supabase } from '@/lib/supabase';

type Recording = {
  name: string;
  url: string;
  duration: string;
};

export default function RecordingControls() {
  const [state, setState] = useState<'idle' | 'recording' | 'uploading'>('idle');
  const [seconds, setSeconds] = useState(0);
  const [recordings, setRecordings] = useState<Recording[]>([]);
  const [error, setError] = useState('');

  const mediaRecorder = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, []);

  function formatTime(s: number) {
    const m = Math.floor(s / 60).toString().padStart(2, '0');
    const sec = (s % 60).toString().padStart(2, '0');
    return `${m}:${sec}`;
  }

  async function startRecording() {
    setError('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });

      const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/mp4')
        ? 'audio/mp4'
        : '';

      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      chunks.current = [];

      recorder.ondataavailable = e => {
        if (e.data.size > 0) chunks.current.push(e.data);
      };

      recorder.onstop = () => {
        stream.getTracks().forEach(t => t.stop());
        uploadRecording(recorder.mimeType);
      };

      recorder.start(1000);
      mediaRecorder.current = recorder;
      setState('recording');
      setSeconds(0);
      timerRef.current = setInterval(() => setSeconds(s => s + 1), 1000);
    } catch {
      setError('Microphone access denied. Check your browser permissions.');
    }
  }

  function stopRecording() {
    if (timerRef.current) clearInterval(timerRef.current);
    mediaRecorder.current?.stop();
    setState('uploading');
  }

  async function uploadRecording(mimeType: string) {
    const ext = mimeType.includes('mp4') ? 'mp4' : mimeType.includes('ogg') ? 'ogg' : 'webm';
    const now = new Date();
    const dateStr = now.toISOString().split('T')[0];
    const timeStr = now.toTimeString().slice(0, 8).replace(/:/g, '-');
    const fileName = `${dateStr}/${timeStr}.${ext}`;
    const duration = formatTime(seconds);

    const blob = new Blob(chunks.current, { type: mimeType });

    const { error: uploadError } = await supabase.storage
      .from('Recordings')
      .upload(fileName, blob, { contentType: mimeType, upsert: false });

    if (uploadError) {
      setError(`Upload failed: ${uploadError.message}`);
      setState('idle');
      return;
    }

    const { data } = supabase.storage.from('Recordings').getPublicUrl(fileName);

    setRecordings(r => [...r, { name: fileName, url: data.publicUrl, duration }]);
    setState('idle');
    setSeconds(0);
  }

  return (
    <div style={{ fontFamily: 'monospace', marginBottom: '2rem' }}>
      <h2>Session Recording</h2>

      <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
        {state === 'idle' && (
          <button
            onClick={startRecording}
            style={{
              padding: '0.5rem 1.25rem',
              background: '#dc2626',
              color: 'white',
              border: 'none',
              borderRadius: '6px',
              cursor: 'pointer',
              fontFamily: 'monospace',
              display: 'flex',
              alignItems: 'center',
              gap: '0.5rem',
            }}
          >
            ● Start Recording
          </button>
        )}

        {state === 'recording' && (
          <>
            <span style={{ color: '#dc2626', fontWeight: 'bold' }}>
              ● REC {formatTime(seconds)}
            </span>
            <button
              onClick={stopRecording}
              style={{
                padding: '0.5rem 1.25rem',
                background: '#374151',
                color: 'white',
                border: 'none',
                borderRadius: '6px',
                cursor: 'pointer',
                fontFamily: 'monospace',
              }}
            >
              ■ Stop
            </button>
          </>
        )}

        {state === 'uploading' && (
          <span style={{ color: '#6b7280' }}>Uploading…</span>
        )}
      </div>

      {error && (
        <p style={{ color: '#dc2626', marginTop: '0.5rem', fontSize: '0.85rem' }}>{error}</p>
      )}

      {recordings.length > 0 && (
        <div style={{ marginTop: '1rem' }}>
          <p style={{ fontSize: '0.85rem', color: '#6b7280', margin: '0 0 0.5rem' }}>
            Recordings this session:
          </p>
          <ul style={{ listStyle: 'none', padding: 0, margin: 0 }}>
            {recordings.map((r, i) => (
              <li key={i} style={{ marginBottom: '0.4rem', fontSize: '0.875rem' }}>
                <a href={r.url} target="_blank" rel="noopener noreferrer"
                  style={{ color: '#1d4ed8' }}>
                  {r.name}
                </a>
                <span style={{ color: '#9ca3af', marginLeft: '0.5rem' }}>{r.duration}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
