'use client';

import { useState, useRef, useEffect } from 'react';
import type { PracticeLogEntry } from '@/lib/notion';

type Message = { role: 'user' | 'assistant'; content: string };

export default function ChatInterface({
  log,
  plan,
}: {
  log: PracticeLogEntry[];
  plan: string;
}) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState('');
  const [streaming, setStreaming] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  async function send() {
    const text = input.trim();
    if (!text || streaming) return;

    const next: Message[] = [...messages, { role: 'user', content: text }];
    setMessages(next);
    setInput('');
    setStreaming(true);

    // Placeholder for streaming response
    setMessages(m => [...m, { role: 'assistant', content: '' }]);

    try {
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages: next, log, plan }),
      });

      if (!res.body) throw new Error('No response body');

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let accumulated = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        accumulated += decoder.decode(value, { stream: true });
        setMessages(m => [
          ...m.slice(0, -1),
          { role: 'assistant', content: accumulated },
        ]);
      }
    } catch {
      setMessages(m => [
        ...m.slice(0, -1),
        { role: 'assistant', content: 'Something went wrong. Try again.' },
      ]);
    } finally {
      setStreaming(false);
    }
  }

  function handleKey(e: React.KeyboardEvent) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      send();
    }
  }

  return (
    <div style={{ marginTop: '2rem', fontFamily: 'monospace' }}>
      <h2>Session Chat</h2>
      <p style={{ fontSize: '0.85rem', color: '#6b7280', marginTop: 0 }}>
        Ask questions, adjust the plan, or add items mid-session.
      </p>

      <div
        style={{
          border: '1px solid #e5e7eb',
          borderRadius: '8px',
          padding: '1rem',
          minHeight: '200px',
          maxHeight: '400px',
          overflowY: 'auto',
          background: '#fafafa',
          marginBottom: '0.75rem',
        }}
      >
        {messages.length === 0 && (
          <p style={{ color: '#9ca3af', fontSize: '0.85rem' }}>
            Your coach is here. Ask anything about today's plan.
          </p>
        )}
        {messages.map((m, i) => (
          <div
            key={i}
            style={{
              marginBottom: '1rem',
              display: 'flex',
              flexDirection: 'column',
              alignItems: m.role === 'user' ? 'flex-end' : 'flex-start',
            }}
          >
            <span
              style={{
                fontSize: '0.75rem',
                color: '#9ca3af',
                marginBottom: '2px',
              }}
            >
              {m.role === 'user' ? 'You' : 'Coach'}
            </span>
            <div
              style={{
                background: m.role === 'user' ? '#1d4ed8' : '#f3f4f6',
                color: m.role === 'user' ? 'white' : 'black',
                padding: '0.5rem 0.75rem',
                borderRadius: '8px',
                maxWidth: '80%',
                whiteSpace: 'pre-wrap',
                fontSize: '0.9rem',
                lineHeight: '1.5',
              }}
            >
              {m.content || (streaming && i === messages.length - 1 ? '…' : '')}
            </div>
          </div>
        ))}
        <div ref={bottomRef} />
      </div>

      <div style={{ display: 'flex', gap: '0.5rem' }}>
        <textarea
          value={input}
          onChange={e => setInput(e.target.value)}
          onKeyDown={handleKey}
          placeholder="Ask your coach… (Enter to send)"
          disabled={streaming}
          rows={2}
          style={{
            flex: 1,
            padding: '0.6rem',
            fontFamily: 'monospace',
            fontSize: '0.9rem',
            border: '1px solid #e5e7eb',
            borderRadius: '6px',
            resize: 'none',
          }}
        />
        <button
          onClick={send}
          disabled={!input.trim() || streaming}
          style={{
            padding: '0 1.25rem',
            background: input.trim() && !streaming ? '#1d4ed8' : '#9ca3af',
            color: 'white',
            border: 'none',
            borderRadius: '6px',
            cursor: input.trim() && !streaming ? 'pointer' : 'default',
            fontFamily: 'monospace',
          }}
        >
          Send
        </button>
      </div>
    </div>
  );
}
