'use client';

import { useState } from 'react';
import type { PracticeLogEntry } from '@/lib/notion';

type ItemState = {
  practiced: boolean;
  minutesPracticed: number;
  selfRating: number;
};

export default function SessionFeedback({ log }: { log: PracticeLogEntry[] }) {
  const [items, setItems] = useState<Record<string, ItemState>>(
    Object.fromEntries(
      log.map(e => [e.id, { practiced: false, minutesPracticed: 10, selfRating: 3 }])
    )
  );
  const [status, setStatus] = useState<'idle' | 'submitting' | 'done' | 'error'>('idle');

  function update(id: string, patch: Partial<ItemState>) {
    setItems(prev => ({ ...prev, [id]: { ...prev[id], ...patch } }));
  }

  async function submit() {
    const practiced = log
      .filter(e => items[e.id].practiced)
      .map(e => ({
        id: e.id,
        minutesPracticed: items[e.id].minutesPracticed,
        selfRating: items[e.id].selfRating,
      }));

    if (!practiced.length) return;

    setStatus('submitting');
    try {
      const res = await fetch('/api/log-session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items: practiced }),
      });
      setStatus(res.ok ? 'done' : 'error');
    } catch {
      setStatus('error');
    }
  }

  if (status === 'done') {
    return (
      <div style={{ marginTop: '2rem', padding: '1rem', background: '#f0fdf4', border: '1px solid #86efac', borderRadius: '6px' }}>
        Session logged. Notion updated.
      </div>
    );
  }

  const anyPracticed = log.some(e => items[e.id].practiced);

  return (
    <div style={{ marginTop: '2rem' }}>
      <h2>Log Today's Session</h2>
      <table style={{ width: '100%', borderCollapse: 'collapse', fontFamily: 'monospace', fontSize: '0.9rem' }}>
        <thead>
          <tr style={{ borderBottom: '1px solid #ccc', textAlign: 'left' }}>
            <th style={{ padding: '0.5rem' }}>Done</th>
            <th style={{ padding: '0.5rem' }}>Topic</th>
            <th style={{ padding: '0.5rem' }}>Minutes</th>
            <th style={{ padding: '0.5rem' }}>Rating (1–5)</th>
          </tr>
        </thead>
        <tbody>
          {log.map(entry => {
            const state = items[entry.id];
            return (
              <tr key={entry.id} style={{ borderBottom: '1px solid #eee', opacity: state.practiced ? 1 : 0.5 }}>
                <td style={{ padding: '0.5rem' }}>
                  <input
                    type="checkbox"
                    checked={state.practiced}
                    onChange={e => update(entry.id, { practiced: e.target.checked })}
                  />
                </td>
                <td style={{ padding: '0.5rem' }}>{entry.topic}</td>
                <td style={{ padding: '0.5rem' }}>
                  <input
                    type="number"
                    min={1}
                    max={120}
                    value={state.minutesPracticed}
                    disabled={!state.practiced}
                    onChange={e => update(entry.id, { minutesPracticed: Number(e.target.value) })}
                    style={{ width: '60px' }}
                  />
                </td>
                <td style={{ padding: '0.5rem' }}>
                  {[1, 2, 3, 4, 5].map(n => (
                    <button
                      key={n}
                      disabled={!state.practiced}
                      onClick={() => update(entry.id, { selfRating: n })}
                      style={{
                        marginRight: '4px',
                        padding: '2px 8px',
                        background: state.selfRating === n ? '#1d4ed8' : '#e5e7eb',
                        color: state.selfRating === n ? 'white' : 'black',
                        border: 'none',
                        borderRadius: '4px',
                        cursor: state.practiced ? 'pointer' : 'default',
                      }}
                    >
                      {n}
                    </button>
                  ))}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>

      <button
        onClick={submit}
        disabled={!anyPracticed || status === 'submitting'}
        style={{
          marginTop: '1rem',
          padding: '0.6rem 1.5rem',
          background: anyPracticed ? '#1d4ed8' : '#9ca3af',
          color: 'white',
          border: 'none',
          borderRadius: '6px',
          cursor: anyPracticed ? 'pointer' : 'default',
          fontFamily: 'monospace',
        }}
      >
        {status === 'submitting' ? 'Saving…' : 'Log Session'}
      </button>

      {status === 'error' && (
        <p style={{ color: 'red', marginTop: '0.5rem' }}>Something went wrong. Check your Notion connection.</p>
      )}
    </div>
  );
}
