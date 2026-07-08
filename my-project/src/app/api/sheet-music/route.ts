import { NextRequest, NextResponse } from 'next/server';
import { updateSheetMusicUrl } from '@/lib/notion';

export async function POST(req: NextRequest) {
  const { id, url }: { id: string; url: string } = await req.json();

  if (!id || !url) {
    return NextResponse.json({ error: 'Missing id or url' }, { status: 400 });
  }

  try {
    await updateSheetMusicUrl(id, url);
    return NextResponse.json({ success: true });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
