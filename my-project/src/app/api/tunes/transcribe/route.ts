// Hands a stretch of a recording you own to the transcriber (transcriber/README.md) and returns the
// notes it heard. Nothing is kept here or there. The transcriber runs beside the app, so where
// TRANSCRIBER_URL isn't set (the live site) the player doesn't offer it.

import { NextRequest, NextResponse } from 'next/server';

export const maxDuration = 300;

const MAX_BYTES = 40 * 1024 * 1024;

export function GET() {
  return NextResponse.json({ available: !!process.env.TRANSCRIBER_URL });
}

export async function POST(req: NextRequest) {
  const url = process.env.TRANSCRIBER_URL;
  if (!url) return NextResponse.json({ error: 'The transcriber is not set up here' }, { status: 501 });
  const wav = await req.arrayBuffer();
  if (!wav.byteLength || wav.byteLength > MAX_BYTES) return NextResponse.json({ error: 'That stretch is too long to write out' }, { status: 413 });
  let res: Response;
  try {
    res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'audio/wav' }, body: wav });
  } catch {
    return NextResponse.json({ error: "The transcriber isn't running" }, { status: 502 });
  }
  const answer = await res.json().catch(() => null);
  if (!res.ok || !Array.isArray(answer?.notes)) {
    return NextResponse.json({ error: answer?.error ?? 'The transcriber failed' }, { status: 502 });
  }
  return NextResponse.json({ notes: answer.notes });
}
