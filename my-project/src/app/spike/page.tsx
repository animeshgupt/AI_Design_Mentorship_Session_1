export const dynamic = 'force-dynamic';

import Anthropic from '@anthropic-ai/sdk';
import { fetchPracticeLog, fetchRawNotionProperties } from '@/lib/notion';
import { buildCoachPrompt } from '@/lib/prompt';
import SessionFeedback from '@/components/SessionFeedback';
import ChatInterface from '@/components/ChatInterface';
import RecordingControls from '@/components/RecordingControls';

export default async function SpikePage() {
  const [log, rawProps] = await Promise.all([fetchPracticeLog(), fetchRawNotionProperties()]);
  const prompt = buildCoachPrompt(log);

  const client = new Anthropic();
  const message = await client.messages.create({
    model: 'claude-haiku-4-5-20251001',
    max_tokens: 1024,
    messages: [{ role: 'user', content: prompt }],
  });

  const plan = message.content[0].type === 'text' ? message.content[0].text : '';

  return (
    <main style={{ fontFamily: 'monospace', padding: '2rem', maxWidth: '800px', margin: '0 auto' }}>
      <h1>Jazz Coach — Spike</h1>

      <details style={{ marginBottom: '1rem' }}>
        <summary style={{ cursor: 'pointer', color: '#6b7280', fontSize: '0.85rem' }}>
          Debug: raw Notion property names (expand to diagnose blank values)
        </summary>
        <pre style={{ background: '#fef9c3', padding: '1rem', overflow: 'auto', fontSize: '0.8rem' }}>
          {JSON.stringify(Object.keys(rawProps), null, 2)}
        </pre>
      </details>

      <h2>Practice Log ({log.length} items from Notion)</h2>
      <pre style={{ background: '#f4f4f4', padding: '1rem', overflow: 'auto' }}>
        {JSON.stringify(log, null, 2)}
      </pre>

      <RecordingControls />

      <h2>Generated Plan</h2>
      <pre style={{ background: '#f4f4f4', padding: '1rem', whiteSpace: 'pre-wrap' }}>
        {plan}
      </pre>

      <ChatInterface log={log} plan={plan} />

      <SessionFeedback log={log} />
    </main>
  );
}
