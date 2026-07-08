'use client';

import { useState } from 'react';

const PRESETS: Record<string, object[]> = {
  REP_STUCK_01: [
    { id: 'a', topic: 'Test 2 — Bridge passage', timesPracticed: 7, totalMinutes: 210, lastPracticed: '2026-06-16', selfRating: 2, notes: 'still not working' },
    { id: 'b', topic: 'Major scales', timesPracticed: 5, totalMinutes: 75, lastPracticed: '2026-06-15', selfRating: 4, notes: '' },
    { id: 'c', topic: 'ii-V-I in C', timesPracticed: 3, totalMinutes: 45, lastPracticed: '2026-06-14', selfRating: 3, notes: '' },
  ],
  REP_POOL_02: [
    { id: 'a', topic: 'Major scales', timesPracticed: 3, totalMinutes: 45, lastPracticed: '2026-06-16', selfRating: 3, notes: '' },
    { id: 'b', topic: 'ii-V-I in C', timesPracticed: 3, totalMinutes: 45, lastPracticed: '2026-06-16', selfRating: 3, notes: '' },
    { id: 'c', topic: 'Long tones', timesPracticed: 3, totalMinutes: 30, lastPracticed: '2026-06-16', selfRating: 3, notes: '' },
  ],
  REP_DOMINANT_03: [
    { id: 'a', topic: 'Chord tones — Dm7', timesPracticed: 4, totalMinutes: 60, lastPracticed: '2026-06-15', selfRating: 1, notes: 'completely lost' },
    { id: 'b', topic: 'Major scales', timesPracticed: 5, totalMinutes: 75, lastPracticed: '2026-06-16', selfRating: 4, notes: '' },
    { id: 'c', topic: 'ii-V-I in C', timesPracticed: 4, totalMinutes: 60, lastPracticed: '2026-06-15', selfRating: 4, notes: '' },
    { id: 'd', topic: 'Long tones', timesPracticed: 3, totalMinutes: 45, lastPracticed: '2026-06-14', selfRating: 4, notes: '' },
    { id: 'e', topic: 'Autumn Leaves head', timesPracticed: 3, totalMinutes: 45, lastPracticed: '2026-06-13', selfRating: 4, notes: '' },
  ],
  REP_FROZEN_04: [
    { id: 'a', topic: 'Major scales', timesPracticed: 7, totalMinutes: 105, lastPracticed: '2026-06-16', selfRating: 3, notes: '' },
    { id: 'b', topic: 'ii-V-I in C', timesPracticed: 7, totalMinutes: 105, lastPracticed: '2026-06-16', selfRating: 3, notes: '' },
    { id: 'c', topic: 'Long tones', timesPracticed: 7, totalMinutes: 70, lastPracticed: '2026-06-16', selfRating: 3, notes: '' },
    { id: 'd', topic: 'Chord tones', timesPracticed: 7, totalMinutes: 105, lastPracticed: '2026-06-16', selfRating: 3, notes: '' },
    { id: 'e', topic: 'Autumn Leaves head', timesPracticed: 7, totalMinutes: 70, lastPracticed: '2026-06-16', selfRating: 3, notes: '' },
  ],
  REP_FLOOD_05: [
    { id: 'a', topic: 'Major scales', timesPracticed: 5, totalMinutes: 75, lastPracticed: '2026-06-10', selfRating: 3, notes: '' },
    { id: 'b', topic: 'ii-V-I in C', timesPracticed: 4, totalMinutes: 60, lastPracticed: '2026-06-09', selfRating: 3, notes: '' },
    { id: 'c', topic: 'Long tones', timesPracticed: 3, totalMinutes: 45, lastPracticed: '2026-06-08', selfRating: 3, notes: '' },
    { id: 'd', topic: 'Chord tones', timesPracticed: 4, totalMinutes: 60, lastPracticed: '2026-06-09', selfRating: 3, notes: '' },
    { id: 'e', topic: 'Autumn Leaves head', timesPracticed: 3, totalMinutes: 45, lastPracticed: '2026-06-08', selfRating: 3, notes: '' },
  ],
};

export default function TestPage() {
  const [selected, setSelected] = useState('REP_STUCK_01');
  const [plan, setPlan] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function run() {
    setLoading(true);
    setPlan('');
    setError('');
    try {
      const res = await fetch('/api/test-plan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ log: PRESETS[selected] }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      setPlan(data.plan);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <main style={{ fontFamily: 'monospace', padding: '2rem', maxWidth: '800px', margin: '0 auto' }}>
      <h1>Evaluation Test Runner</h1>
      <p style={{ color: '#6b7280', fontSize: '0.85rem' }}>Runs the coach prompt against mock log data — no Notion required.</p>

      <div style={{ marginBottom: '1rem' }}>
        <label style={{ fontWeight: 'bold', display: 'block', marginBottom: '0.5rem' }}>Test Case:</label>
        <select
          value={selected}
          onChange={e => { setSelected(e.target.value); setPlan(''); }}
          style={{ padding: '0.5rem', fontFamily: 'monospace', fontSize: '0.9rem', width: '100%' }}
        >
          {Object.keys(PRESETS).map(k => (
            <option key={k} value={k}>{k}</option>
          ))}
        </select>
      </div>

      <details style={{ marginBottom: '1rem' }}>
        <summary style={{ cursor: 'pointer', color: '#6b7280', fontSize: '0.85rem' }}>Mock log data for {selected}</summary>
        <pre style={{ background: '#f4f4f4', padding: '1rem', fontSize: '0.8rem', overflow: 'auto' }}>
          {JSON.stringify(PRESETS[selected], null, 2)}
        </pre>
      </details>

      <button
        onClick={run}
        disabled={loading}
        style={{
          padding: '0.6rem 1.5rem',
          background: loading ? '#9ca3af' : '#1d4ed8',
          color: 'white',
          border: 'none',
          borderRadius: '6px',
          cursor: loading ? 'default' : 'pointer',
          fontFamily: 'monospace',
          marginBottom: '1.5rem',
        }}
      >
        {loading ? 'Generating…' : 'Run Test'}
      </button>

      {error && <p style={{ color: '#dc2626' }}>{error}</p>}

      {plan && (
        <>
          <h2>Generated Plan</h2>
          <pre style={{ background: '#f4f4f4', padding: '1rem', whiteSpace: 'pre-wrap' }}>{plan}</pre>
        </>
      )}
    </main>
  );
}
