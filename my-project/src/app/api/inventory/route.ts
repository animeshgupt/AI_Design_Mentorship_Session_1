import { NextResponse } from 'next/server';
import { fetchPracticeLog } from '@/lib/notion';

export async function GET() {
  try {
    const log = await fetchPracticeLog();
    return NextResponse.json({ log });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
